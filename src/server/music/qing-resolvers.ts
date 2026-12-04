import { TRPCError } from "@trpc/server";
import { asc } from "drizzle-orm";
import type { z } from "zod";

import { hasDatabase } from "@/db";
import { musicSearchSources } from "@/db/schema";
import {
  defaultMusicPluginDefinitions,
  type MusicPluginDefinition,
  type MusicPluginProvider,
  type MusicPluginResolveResult,
  type MusicSearchCandidate,
  resolveMusicPluginWithFallback,
  searchMusicPlugins,
} from "@/lib/music-plugins";
import {
  assertMusicPluginProvider,
  makeFallbackCandidate,
  resolveWithConfiguredSource,
  toProviderSchemaValue,
} from "@/server/music/mappers-and-r2";
import {
  type musicDownloadInput,
  pluginProviderSchema,
  providerSchema,
  QING_MUSIC_RESOLVE_TIMEOUT_MS,
  QING_MUSIC_RESOLVE_USER_AGENT,
  type qualitySchema,
  sourceProviderSchema,
} from "@/server/music/schemas";

export function toErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Unknown music source error.";
}

export function assertHttpAudioUrl(value: string) {
  const trimmed = value.trim();
  if (!trimmed || /[\u4e00-\u9fff]/.test(trimmed)) {
    return "";
  }
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return "";
    }
    if (!url.pathname || url.pathname === "/") {
      return "";
    }
    return trimmed;
  } catch {
    return "";
  }
}

export function normalizePlaybackAudioUrl(value: string) {
  const audioUrl = assertHttpAudioUrl(value);
  if (!audioUrl) return "";
  return audioUrl.replace(/^http:\/\//i, "https://");
}

export function extractAudioUrl(value: unknown): string {
  if (typeof value === "string") return assertHttpAudioUrl(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      const audioUrl = extractAudioUrl(item);
      if (audioUrl) return audioUrl;
    }
    return "";
  }
  if (typeof value !== "object" || value === null) {
    return "";
  }
  const record = value as Record<string, unknown>;
  for (const key of ["url", "musicUrl", "audioUrl", "playUrl", "data"]) {
    const candidate = record[key];
    const audioUrl = extractAudioUrl(candidate);
    if (audioUrl) return audioUrl;
  }
  return "";
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function getRecordText(record: Record<string, unknown>, key: string) {
  const value = record[key];
  return typeof value === "string" ? value.trim() : "";
}

export function getRecordValueText(record: Record<string, unknown>, key: string) {
  const value = record[key];
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

export function getRecordNumber(record: Record<string, unknown>, key: string) {
  const value = record[key];
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export function getNestedRecord(
  record: Record<string, unknown>,
  key: string,
): Record<string, unknown> | null {
  return asRecord(record[key]);
}

export function extractLyricText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return "";
  }
  const record = value as Record<string, unknown>;
  for (const key of ["lyric", "lrc", "content", "text", "data"]) {
    const candidate = record[key];
    const lyric = extractLyricText(candidate);
    if (lyric) return lyric;
  }
  return "";
}

function formatLrcTime(seconds: number) {
  const safeSeconds = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const minutes = Math.floor(safeSeconds / 60);
  const wholeSeconds = Math.floor(safeSeconds % 60);
  const hundredths = Math.floor((safeSeconds - Math.floor(safeSeconds)) * 100);
  const pad = (value: number) => value.toString().padStart(2, "0");
  return `${pad(minutes)}:${pad(wholeSeconds)}.${pad(hundredths)}`;
}

function decodeBase64Utf8(value: string) {
  const binary = globalThis.atob(value);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new TextDecoder().decode(bytes).trim();
}

export async function fetchJsonWithTimeout(
  url: URL,
  init: RequestInit,
  label: string,
) {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    QING_MUSIC_RESOLVE_TIMEOUT_MS,
  );

  try {
    const response = await fetch(url, {
      ...init,
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`${label} failed with ${response.status}.`);
    }
    return (await response.json()) as unknown;
  } finally {
    clearTimeout(timer);
  }
}

function toKuwoLrc(payload: unknown) {
  const root = asRecord(payload);
  const data = root ? getNestedRecord(root, "data") : null;
  const lyricRows = data?.lrclist;

  if (!Array.isArray(lyricRows)) return extractLyricText(payload);

  return lyricRows
    .map((row) => {
      const record = asRecord(row);
      if (!record) return "";
      const lineLyric = getRecordText(record, "lineLyric");
      const time = Number(getRecordText(record, "time"));
      if (!lineLyric) return "";
      return `[${formatLrcTime(time)}]${lineLyric}`;
    })
    .filter(Boolean)
    .join("\n");
}

async function resolveKuwoBuiltInLyric(songId: string) {
  const url = new URL("https://m.kuwo.cn/newh5/singles/songinfoandlrc");
  url.searchParams.set("musicId", songId);
  const payload = await fetchJsonWithTimeout(
    url,
    {
      headers: {
        accept: "application/json,text/plain,*/*",
        referer: "https://m.kuwo.cn/",
        "user-agent": QING_MUSIC_RESOLVE_USER_AGENT,
      },
    },
    "Kuwo built-in lyric resolver",
  );
  return toKuwoLrc(payload);
}

async function resolveKugouBuiltInLyric(songId: string) {
  const searchUrl = new URL("https://lyrics.kugou.com/search");
  searchUrl.searchParams.set("ver", "1");
  searchUrl.searchParams.set("man", "yes");
  searchUrl.searchParams.set("client", "pc");
  searchUrl.searchParams.set("hash", songId);

  const searchPayload = await fetchJsonWithTimeout(
    searchUrl,
    {
      headers: {
        accept: "application/json,text/plain,*/*",
        referer: "https://www.kugou.com/",
        "user-agent": QING_MUSIC_RESOLVE_USER_AGENT,
      },
    },
    "Kugou lyric search",
  );
  const searchRecord = asRecord(searchPayload);
  const candidates = Array.isArray(searchRecord?.candidates)
    ? searchRecord.candidates
    : [];
  const firstCandidate = asRecord(candidates[0]);
  const lyricId = firstCandidate ? getRecordText(firstCandidate, "id") : "";
  const accessKey = firstCandidate
    ? getRecordText(firstCandidate, "accesskey")
    : "";

  if (!lyricId || !accessKey) return "";

  const downloadUrl = new URL("https://lyrics.kugou.com/download");
  downloadUrl.searchParams.set("ver", "1");
  downloadUrl.searchParams.set("client", "pc");
  downloadUrl.searchParams.set("id", lyricId);
  downloadUrl.searchParams.set("accesskey", accessKey);
  downloadUrl.searchParams.set("fmt", "lrc");
  downloadUrl.searchParams.set("charset", "utf8");

  const downloadPayload = await fetchJsonWithTimeout(
    downloadUrl,
    {
      headers: {
        accept: "application/json,text/plain,*/*",
        referer: "https://www.kugou.com/",
        "user-agent": QING_MUSIC_RESOLVE_USER_AGENT,
      },
    },
    "Kugou lyric download",
  );
  const downloadRecord = asRecord(downloadPayload);
  const encodedContent = downloadRecord
    ? getRecordText(downloadRecord, "content")
    : "";

  return encodedContent ? decodeBase64Utf8(encodedContent) : "";
}

async function resolveNeteaseBuiltInLyric(songId: string) {
  const url = new URL("https://music.163.com/api/song/lyric");
  url.searchParams.set("id", songId);
  url.searchParams.set("lv", "-1");
  url.searchParams.set("kv", "-1");
  url.searchParams.set("tv", "-1");

  const payload = await fetchJsonWithTimeout(
    url,
    {
      headers: {
        accept: "application/json,text/plain,*/*",
        referer: "https://music.163.com/",
        "user-agent": QING_MUSIC_RESOLVE_USER_AGENT,
      },
    },
    "Netease lyric resolver",
  );
  return extractLyricText(payload);
}

function toQingMusicResolveLevel(quality: z.infer<typeof qualitySchema>) {
  if (quality === "flac") return "lossless";
  if (quality === "128k") return "standard";
  return "exhigh";
}

function toKuwoBitrate(quality: z.infer<typeof qualitySchema>) {
  if (quality === "flac") return "2000kflac";
  if (quality === "128k") return "128kmp3";
  return "320kmp3";
}

function hasBuiltInProviderResolver(
  provider: z.infer<typeof sourceProviderSchema>,
) {
  return (
    provider === "kw" ||
    provider === "kg" ||
    provider === "wy" ||
    provider === "tx"
  );
}

function hasBuiltInProviderLyricResolver(
  provider: z.infer<typeof sourceProviderSchema>,
) {
  return provider === "kw" || provider === "kg" || provider === "wy";
}

type BuiltInAudioResolveResult = {
  audioUrl: string;
  lyric?: string;
  sourceFileName: string;
  warnings: string[];
};

const QING_MUSIC_API_BASE_URL = "https://musicapi.haitangw.net";

async function resolveHaitangwAudio(input: {
  label: string;
  path: string;
  params: Record<string, string>;
  referer?: string;
  sourceFileName: string;
  warning: string;
}): Promise<BuiltInAudioResolveResult> {
  const url = new URL(input.path, QING_MUSIC_API_BASE_URL);
  for (const [key, value] of Object.entries(input.params)) {
    url.searchParams.set(key, value);
  }

  const payload = await fetchJsonWithTimeout(
    url,
    {
      headers: {
        accept: "application/json,text/plain,*/*",
        ...(input.referer ? { referer: input.referer } : {}),
        "user-agent": QING_MUSIC_RESOLVE_USER_AGENT,
      },
    },
    input.label,
  );
  const audioUrl = normalizePlaybackAudioUrl(extractAudioUrl(payload));
  if (!audioUrl) {
    throw new Error(`${input.label} did not return a playable audio URL.`);
  }

  const lyric = extractLyricText(payload);
  return {
    audioUrl,
    ...(lyric ? { lyric } : {}),
    sourceFileName: input.sourceFileName,
    warnings: [input.warning],
  };
}

async function resolveKuwoDirectMobiAudio(input: {
  quality: z.infer<typeof qualitySchema>;
  songId: string;
}): Promise<BuiltInAudioResolveResult> {
  const url = new URL("http://mobi.kuwo.cn/mobi.s");
  url.searchParams.set("f", "web");
  url.searchParams.set("user", "0");
  url.searchParams.set("source", "kwplayercar_ar_6.0.0.9_B_jiakong_vh.apk");
  url.searchParams.set("type", "convert_url_with_sign");
  url.searchParams.set("br", toKuwoBitrate(input.quality));
  url.searchParams.set("sig", "0");
  url.searchParams.set("rid", input.songId);

  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    QING_MUSIC_RESOLVE_TIMEOUT_MS,
  );

  try {
    const response = await fetch(url, {
      cache: "no-store",
      headers: {
        "user-agent": "Mozilla/5.0 (Windows NT 6.1) AppleWebKit/537.36",
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Kuwo direct mobi resolver failed with ${response.status}.`);
    }
    const contentType = response.headers.get("content-type") ?? "";
    const text = await response.text();
    const trimmedText = text.trim();
    const payload =
      contentType.includes("application/json") || trimmedText.startsWith("{")
        ? JSON.parse(trimmedText)
        : trimmedText;
    const audioUrl = normalizePlaybackAudioUrl(extractAudioUrl(payload));
    if (!audioUrl) {
      throw new Error("Kuwo direct mobi resolver did not return an audio URL.");
    }
    return {
      audioUrl,
      sourceFileName: "kuwo-mobi-built-in",
      warnings: ["Used built-in Kuwo car/mobile URL resolver."],
    };
  } finally {
    clearTimeout(timer);
  }
}

async function resolveKuwoBuiltInAudio(input: {
  quality: z.infer<typeof qualitySchema>;
  songId: string;
}): Promise<BuiltInAudioResolveResult> {
  const errors: string[] = [];
  try {
    return await resolveHaitangwAudio({
      label: "QingMusic Kuwo resolver",
      params: {
        id: input.songId,
        level: toQingMusicResolveLevel(input.quality),
      },
      path: "/music/kw.php",
      sourceFileName: "qingmusic-kuwo-built-in",
      warning: "Used QingMusic built-in Kuwo resolver.",
    });
  } catch (error) {
    errors.push(toErrorMessage(error));
  }
  try {
    return await resolveKuwoDirectMobiAudio(input);
  } catch (error) {
    errors.push(toErrorMessage(error));
  }
  throw new Error(errors.join(" | "));
}

async function resolveKugouBuiltInAudio(input: {
  quality: z.infer<typeof qualitySchema>;
  songId: string;
}): Promise<BuiltInAudioResolveResult> {
  return resolveHaitangwAudio({
    label: "QingMusic Kugou resolver",
    params: {
      id: input.songId,
      level: toQingMusicResolveLevel(input.quality),
      type: "json",
    },
    path: "/music/kg_song_kw.php",
    referer: "https://www.kugou.com/",
    sourceFileName: "qingmusic-kugou-built-in",
    warning: "Used QingMusic built-in Kugou resolver.",
  });
}

async function resolveNeteaseDirectAudio(input: {
  quality: z.infer<typeof qualitySchema>;
  songId: string;
}): Promise<BuiltInAudioResolveResult> {
  const url = new URL("https://music.163.com/api/song/enhance/player/url/v1");
  const numericSongId = Number(input.songId);
  const songId =
    Number.isFinite(numericSongId) && numericSongId > 0
      ? numericSongId
      : input.songId;

  url.searchParams.set("ids", JSON.stringify([songId]));
  url.searchParams.set("level", toQingMusicResolveLevel(input.quality));
  url.searchParams.set("encodeType", "mp3");

  const payload = await fetchJsonWithTimeout(
    url,
    {
      headers: {
        accept: "application/json,text/plain,*/*",
        origin: "https://music.163.com",
        referer: "https://music.163.com/",
        "user-agent": QING_MUSIC_RESOLVE_USER_AGENT,
      },
      method: "POST",
    },
    "Netease direct resolver",
  );
  const audioUrl = normalizePlaybackAudioUrl(extractAudioUrl(payload));
  if (!audioUrl) {
    throw new Error("Netease direct resolver did not return an audio URL.");
  }
  return {
    audioUrl,
    sourceFileName: "netease-player-url-built-in",
    warnings: ["Used built-in Netease player URL resolver."],
  };
}

async function resolveNeteaseBuiltInAudio(input: {
  quality: z.infer<typeof qualitySchema>;
  songId: string;
}): Promise<BuiltInAudioResolveResult> {
  const errors: string[] = [];
  try {
    return await resolveHaitangwAudio({
      label: "QingMusic Netease resolver",
      params: {
        id: input.songId,
        level: toQingMusicResolveLevel(input.quality),
      },
      path: "/wy/wy.php",
      referer: "https://music.163.com/",
      sourceFileName: "qingmusic-netease-built-in",
      warning: "Used QingMusic built-in Netease resolver.",
    });
  } catch (error) {
    errors.push(toErrorMessage(error));
  }
  try {
    return await resolveNeteaseDirectAudio(input);
  } catch (error) {
    errors.push(toErrorMessage(error));
  }
  throw new Error(errors.join(" | "));
}

async function resolveTencentBuiltInAudio(input: {
  quality: z.infer<typeof qualitySchema>;
  songId: string;
}): Promise<BuiltInAudioResolveResult> {
  const errors: string[] = [];
  try {
    return await resolveHaitangwAudio({
      label: "QingMusic QQ direct resolver",
      params: {
        id: input.songId,
        level: toQingMusicResolveLevel(input.quality),
        type: "json",
      },
      path: "/qq/qq.php",
      referer: "https://y.qq.com/",
      sourceFileName: "qingmusic-qq-direct-built-in",
      warning: "Used QingMusic built-in QQ resolver.",
    });
  } catch (error) {
    errors.push(toErrorMessage(error));
  }
  try {
    return await resolveHaitangwAudio({
      label: "QingMusic QQ matched resolver",
      params: {
        id: input.songId,
        level: toQingMusicResolveLevel(input.quality),
        type: "json",
      },
      path: "/music/qq_kw.php",
      referer: "https://y.qq.com/",
      sourceFileName: "qingmusic-qq-kw-built-in",
      warning: "Used QingMusic built-in QQ fallback resolver.",
    });
  } catch (error) {
    errors.push(toErrorMessage(error));
  }
  throw new Error(errors.join(" | "));
}

export async function resolveBuiltInProviderAudio(input: {
  provider: z.infer<typeof sourceProviderSchema>;
  quality: z.infer<typeof qualitySchema>;
  songId: string;
}) {
  const songId = input.songId.trim();
  if (!songId) return null;

  const result =
    input.provider === "kw"
      ? await resolveKuwoBuiltInAudio({ quality: input.quality, songId })
      : input.provider === "kg"
        ? await resolveKugouBuiltInAudio({ quality: input.quality, songId })
        : input.provider === "wy"
          ? await resolveNeteaseBuiltInAudio({ quality: input.quality, songId })
          : input.provider === "tx"
            ? await resolveTencentBuiltInAudio({
                quality: input.quality,
                songId,
              })
            : null;

  if (!result) return null;

  return {
    audioUrl: result.audioUrl,
    ...(result.lyric ? { lyric: result.lyric } : {}),
    provider: input.provider,
    quality: input.quality,
    sourceFileName: result.sourceFileName,
    warnings: result.warnings,
  };
}

export async function resolveBuiltInProviderLyric(input: {
  provider: z.infer<typeof sourceProviderSchema>;
  songId: string;
}) {
  const songId = input.songId.trim();
  if (!songId || !hasBuiltInProviderLyricResolver(input.provider)) return null;

  const lyric =
    input.provider === "kw"
      ? await resolveKuwoBuiltInLyric(songId)
      : input.provider === "kg"
        ? await resolveKugouBuiltInLyric(songId)
        : await resolveNeteaseBuiltInLyric(songId);

  if (!lyric.trim()) return null;
  return { lyric, source: input.provider };
}

export function makeBuiltInProviderResolveErrorMessage(input: {
  lastErrorMessage?: string;
  provider: z.infer<typeof sourceProviderSchema>;
}) {
  if (hasBuiltInProviderResolver(input.provider)) {
    return input.lastErrorMessage
      ? `QingMusic online resolver failed for ${input.provider}: ${input.lastErrorMessage}`
      : `QingMusic online resolver failed for ${input.provider}; try another provider or retry later.`;
  }
  return `Cloudflare production does not include a built-in online resolver for ${input.provider}; use an R2-cached track or switch to kw/kg/wy/tx.`;
}

export async function resolveBuiltInLyricWithFallback(input: {
  candidate?: MusicSearchCandidate;
  definitions: MusicPluginDefinition[];
  provider: z.infer<typeof sourceProviderSchema>;
  songId: string;
}) {
  const directLyric = await resolveBuiltInProviderLyric({
    provider: input.provider,
    songId: input.songId,
  }).catch(() => null);

  if (directLyric?.lyric.trim()) return directLyric;

  const keyword = [input.candidate?.title, input.candidate?.artist]
    .filter(Boolean)
    .join(" ")
    .trim();
  if (!keyword) return null;

  const fallbackProviders = (["kw", "wy", "kg"] as const).filter(
    (provider) => provider !== input.provider,
  );
  const candidates = await searchMusicPlugins({
    definitions: input.definitions,
    keyword,
    limit: 12,
    providers: fallbackProviders,
  }).catch(() => []);

  for (const provider of fallbackProviders) {
    const candidate = candidates.find((item) => item.source === provider);
    if (!candidate) continue;

    const lyric = await resolveBuiltInProviderLyric({
      provider,
      songId: candidate.id,
    }).catch(() => null);

    if (lyric?.lyric.trim()) return lyric;
  }
  return null;
}

export async function getConfiguredSearchDefinitions(ctx: {
  db: typeof import("@/db").db;
}) {
  if (!hasDatabase) return defaultMusicPluginDefinitions;

  const rows = await ctx.db
    .select()
    .from(musicSearchSources)
    .orderBy(asc(musicSearchSources.sortOrder), asc(musicSearchSources.provider))
    .catch(() => []);

  if (rows.length === 0) return defaultMusicPluginDefinitions;

  return rows
    .filter((source) => source.enabled)
    .map((source) => ({
      name: source.name,
      provider: assertMusicPluginProvider(source.provider),
      url: source.url,
      version: source.version,
    })) satisfies MusicPluginDefinition[];
}

export function filterSearchDefinitions(
  definitions: MusicPluginDefinition[],
  providers?: MusicPluginProvider[],
) {
  if (!providers || providers.length === 0) return definitions;
  const providerSet = new Set(providers);
  return definitions.filter((definition) => providerSet.has(definition.provider));
}

export async function resolveDownloadAudio(
  ctx: { db: typeof import("@/db").db },
  input: z.infer<typeof musicDownloadInput>,
) {
  if (input.audioUrl.trim() && input.provider === "manual") {
    return {
      audioUrl: input.audioUrl.trim(),
      lyric: input.lyric,
      warnings: [] as string[],
    };
  }

  const pluginProvider = pluginProviderSchema.safeParse(input.provider);

  if (pluginProvider.success) {
    const configuredErrorMessages: string[] = [];
    const sourceProvider = sourceProviderSchema.safeParse(pluginProvider.data);
    let builtInProviderErrorMessage = "";

    if (sourceProvider.success && input.sourceSongId.trim()) {
      const configuredResult = await resolveWithConfiguredSource(ctx, {
        provider: sourceProvider.data,
        quality: input.quality,
        songId: input.sourceSongId,
      }).catch((error: unknown) => {
        configuredErrorMessages.push(
          error instanceof Error
            ? error.message
            : "Configured music source resolve failed.",
        );
        return null;
      });

      if (configuredResult?.audioUrl) {
        return {
          audioUrl: configuredResult.audioUrl,
          lyric: input.lyric,
          warnings: configuredResult.warnings,
        };
      }
    }

    if (sourceProvider.success && input.sourceSongId.trim()) {
      const builtInResult = await resolveBuiltInProviderAudio({
        provider: sourceProvider.data,
        quality: input.quality,
        songId: input.sourceSongId,
      }).catch((error: unknown) => {
        builtInProviderErrorMessage = toErrorMessage(error);
        configuredErrorMessages.push(
          `Built-in provider resolver failed: ${builtInProviderErrorMessage}`,
        );
        return null;
      });

      if (builtInResult?.audioUrl) {
        return {
          audioUrl: builtInResult.audioUrl,
          lyric: input.lyric,
          warnings: builtInResult.warnings,
        };
      }

      if (!input.audioUrl.trim()) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: makeBuiltInProviderResolveErrorMessage({
            lastErrorMessage: builtInProviderErrorMessage,
            provider: sourceProvider.data,
          }),
        });
      }
    }

    const searchDefinitions = await getConfiguredSearchDefinitions(ctx);
    const candidate =
      input.candidate ??
      makeFallbackCandidate({
        album: input.album,
        artist: input.artist,
        coverUrl: input.coverUrl,
        provider: pluginProvider.data,
        songId: input.sourceSongId,
        title: input.title,
      });
    const resolved = await resolveMusicPluginWithFallback({
      candidate,
      definitions: searchDefinitions,
      provider: pluginProvider.data,
      quality: input.quality,
      songId: input.sourceSongId,
    }).catch((error: unknown) => {
      if (!input.audioUrl.trim()) {
        const pluginMessage = toErrorMessage(error);
        const configuredMessage = configuredErrorMessages.at(-1);

        throw new TRPCError({
          code: "BAD_REQUEST",
          message: configuredMessage
            ? `Download audio resolve failed: configured source failed (${configuredMessage}); remote source failed (${pluginMessage}).`
            : `Download audio resolve failed: ${pluginMessage}`,
        });
      }

      return {
        audioUrl: input.audioUrl.trim(),
        lyric: input.lyric,
        source: pluginProvider.data,
        title: input.title,
        warnings: ["服务端插件解析已禁用，已使用记录中的音频 URL。"],
      } satisfies MusicPluginResolveResult;
    });

    return {
      audioUrl: resolved.audioUrl,
      lyric: resolved.lyric ?? input.lyric,
      warnings: [
        ...configuredErrorMessages.map(
          (message) => `Configured music source failed; used remote source: ${message}`,
        ),
        ...resolved.warnings,
      ],
    };
  }

  const platformProvider = providerSchema.parse(
    toProviderSchemaValue(input.provider),
  );

  if (platformProvider === "manual") {
    if (!input.audioUrl.trim()) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "这首歌没有可下载的音频地址。",
      });
    }
    return {
      audioUrl: input.audioUrl.trim(),
      lyric: input.lyric,
      warnings: [] as string[],
    };
  }

  const configuredResult = await resolveWithConfiguredSource(ctx, {
    provider: platformProvider,
    quality: input.quality,
    songId: input.sourceSongId,
  }).catch(() => null);

  if (configuredResult?.audioUrl) {
    return {
      audioUrl: configuredResult.audioUrl,
      lyric: input.lyric,
      warnings: configuredResult.warnings,
    };
  }

  if (input.audioUrl.trim()) {
    return {
      audioUrl: input.audioUrl.trim(),
      lyric: input.lyric,
      warnings: ["音源解析兜底未返回地址，已使用记录中的音频 URL。"],
    };
  }

  throw new TRPCError({
    code: "BAD_REQUEST",
    message: "下载解析失败：没有可用音频地址。",
  });
}
