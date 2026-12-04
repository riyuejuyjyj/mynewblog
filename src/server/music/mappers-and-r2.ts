import { TRPCError } from "@trpc/server";
import { asc, desc, sql } from "drizzle-orm";
import type { z } from "zod";

import { hasDatabase } from "@/db";
import {
  type musicDownloads,
  type musicFavorites,
  type musicPlayHistory,
  type musicPlaylistItems,
  type musicPlaylists,
  type musicSearchSources,
  musicSources,
  type musicTracks,
} from "@/db/schema";
import { resolveLxSourceMusicUrl } from "@/lib/lx-source-lab";
import type { MusicPluginProvider, MusicSearchCandidate } from "@/lib/music-plugins";
import { getPublicR2Url, r2ObjectExists, uploadR2Object } from "@/lib/r2";
import {
  CHANGQING_MANIFEST_URL,
  type libraryItemProviderSchema,
  MAX_AUDIO_BYTES,
  MAX_COVER_BYTES,
  MAX_SOURCE_CODE_BYTES,
  type musicLibraryItemInput,
  pluginProviderSchema,
  type qualitySchema,
  type sourceProviderSchema,
} from "@/server/music/schemas";

export function toPublicTrack(track: typeof musicTracks.$inferSelect) {
  return {
    ...track,
    createdAt: track.createdAt.toISOString(),
    updatedAt: track.updatedAt.toISOString(),
  };
}

export function toPublicFavorite(favorite: typeof musicFavorites.$inferSelect) {
  return {
    album: favorite.album,
    artist: favorite.artist,
    audioUrl: favorite.audioUrl,
    coverUrl: favorite.coverUrl,
    createdAt: favorite.createdAt.toISOString(),
    id: favorite.id,
    itemKey: favorite.itemKey,
    itemKind: favorite.itemKind,
    lyric: favorite.lyric,
    provider: favorite.provider,
    quality: favorite.quality,
    sourceSongId: favorite.sourceSongId,
    title: favorite.title,
    trackId: favorite.trackId ?? undefined,
    updatedAt: favorite.updatedAt.toISOString(),
  };
}

export function toPublicPlayHistory(
  history: typeof musicPlayHistory.$inferSelect,
) {
  return {
    album: history.album,
    artist: history.artist,
    audioUrl: history.audioUrl,
    coverUrl: history.coverUrl,
    id: history.id,
    itemKey: history.itemKey,
    itemKind: history.itemKind,
    lyric: history.lyric,
    playedAt: history.playedAt.toISOString(),
    provider: history.provider,
    quality: history.quality,
    sourceSongId: history.sourceSongId,
    title: history.title,
    trackId: history.trackId ?? undefined,
  };
}

export function toPublicDownload(download: typeof musicDownloads.$inferSelect) {
  return {
    album: download.album,
    artist: download.artist,
    audioObjectKey: download.audioObjectKey,
    audioUrl: download.audioUrl,
    coverObjectKey: download.coverObjectKey,
    coverUrl: download.coverUrl,
    downloadedAt: download.downloadedAt.toISOString(),
    id: download.id,
    itemKey: download.itemKey,
    itemKind: download.itemKind,
    lyric: download.lyric,
    provider: download.provider,
    quality: download.quality,
    sourceSongId: download.sourceSongId,
    title: download.title,
    trackId: download.trackId ?? undefined,
  };
}

export function toPublicPlaylistItem(
  item: typeof musicPlaylistItems.$inferSelect,
) {
  return {
    album: item.album,
    artist: item.artist,
    audioUrl: item.audioUrl,
    coverUrl: item.coverUrl,
    createdAt: item.createdAt.toISOString(),
    id: item.id,
    itemKey: item.itemKey,
    itemKind: item.itemKind,
    lyric: item.lyric,
    playlistId: item.playlistId,
    provider: item.provider,
    quality: item.quality,
    sortOrder: item.sortOrder,
    sourceSongId: item.sourceSongId,
    title: item.title,
    trackId: item.trackId ?? undefined,
  };
}

export function toPublicPlaylist(
  playlist: typeof musicPlaylists.$inferSelect,
  items: Array<typeof musicPlaylistItems.$inferSelect>,
) {
  return {
    coverUrl: playlist.coverUrl,
    createdAt: playlist.createdAt.toISOString(),
    description: playlist.description,
    id: playlist.id,
    items: items.map(toPublicPlaylistItem),
    name: playlist.name,
    sortOrder: playlist.sortOrder,
    updatedAt: playlist.updatedAt.toISOString(),
  };
}

export async function toPublicDownloadWithStorage(
  download: typeof musicDownloads.$inferSelect,
) {
  const audioObjectKey = download.audioObjectKey.trim();
  const coverObjectKey = download.coverObjectKey.trim();
  const [audioExists, coverExists] = await Promise.all([
    audioObjectKey ? r2ObjectExists(audioObjectKey) : Promise.resolve(null),
    coverObjectKey ? r2ObjectExists(coverObjectKey) : Promise.resolve(null),
  ]);
  const storageStatus = !audioObjectKey
    ? "record-only"
    : audioExists === true
      ? "ready"
      : audioExists === false
        ? "missing"
        : "unknown";

  return {
    ...toPublicDownload(download),
    audioExists,
    coverExists,
    storageStatus,
  };
}

export function musicLibraryItemValues(
  input: z.infer<typeof musicLibraryItemInput>,
  userId: string,
) {
  return {
    album: input.album.trim(),
    artist: input.artist.trim() || "Unknown Artist",
    audioUrl: input.audioUrl.trim(),
    coverUrl: input.coverUrl.trim(),
    createdBy: userId,
    itemKey: input.itemKey.trim(),
    itemKind: input.itemKind,
    lyric: input.lyric,
    provider: input.provider,
    quality: input.quality,
    sourceSongId: input.sourceSongId.trim(),
    title: input.title.trim(),
    trackId: input.trackId?.trim() || null,
  };
}

export function musicPlaylistItemValues(
  playlistId: string,
  input: z.infer<typeof musicLibraryItemInput>,
  sortOrder = 0,
) {
  const item = musicLibraryItemValues(input, "__playlist__");

  return {
    album: item.album,
    artist: item.artist,
    audioUrl: item.audioUrl,
    coverUrl: item.coverUrl,
    itemKey: item.itemKey,
    itemKind: item.itemKind,
    lyric: item.lyric,
    playlistId,
    provider: item.provider,
    quality: item.quality,
    sortOrder,
    sourceSongId: item.sourceSongId,
    title: item.title,
    trackId: item.trackId,
  };
}

function safeR2FileName(title: string, extension: string) {
  return `${title || "cover"}.${extension}`
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

function extensionFromContentType(contentType: string) {
  if (contentType.includes("png")) return "png";
  if (contentType.includes("webp")) return "webp";
  if (contentType.includes("gif")) return "gif";
  if (contentType.includes("avif")) return "avif";
  return "jpg";
}

function extensionFromAudioContentType(contentType: string) {
  if (contentType.includes("flac")) return "flac";
  if (contentType.includes("mpeg") || contentType.includes("mp3")) return "mp3";
  if (contentType.includes("mp4") || contentType.includes("m4a")) return "m4a";
  if (contentType.includes("ogg")) return "ogg";
  if (contentType.includes("opus")) return "opus";
  if (contentType.includes("wav")) return "wav";
  return "mp3";
}

function isPublicR2Url(value: string) {
  const probeUrl = getPublicR2Url("__probe__");
  if (!probeUrl) return false;
  const baseUrl = probeUrl.replace(/\/__probe__$/, "");
  return value === baseUrl || value.startsWith(`${baseUrl}/`);
}

export async function cacheCoverToR2(input: {
  coverUrl: string;
  itemKey: string;
  title: string;
}) {
  const coverUrl = input.coverUrl.trim();

  if (!coverUrl || coverUrl.startsWith("data:") || isPublicR2Url(coverUrl)) {
    return {
      coverObjectKey: "",
      coverUrl,
      warnings: [] as string[],
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    let response: Response;

    try {
      response = await fetch(coverUrl, {
        cache: "no-store",
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      throw new Error(`cover fetch failed with ${response.status}`);
    }

    const contentType =
      response.headers.get("content-type")?.split(";")[0]?.trim() ||
      "image/jpeg";

    if (!contentType.startsWith("image/")) {
      throw new Error("cover is not an image");
    }

    const contentLength = Number(response.headers.get("content-length") ?? 0);
    if (contentLength > MAX_COVER_BYTES) {
      throw new Error("cover is larger than 6MB");
    }

    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > MAX_COVER_BYTES) {
      throw new Error("cover is larger than 6MB");
    }

    const extension = extensionFromContentType(contentType);
    const uploaded = await uploadR2Object({
      body: bytes,
      contentType,
      fileName: safeR2FileName(input.title, extension),
      folder: "covers",
      objectKey: `covers/music/${input.itemKey.replace(/[^a-zA-Z0-9._-]+/g, "-")}.${extension}`,
    });

    if (!uploaded?.publicUrl) {
      return {
        coverObjectKey: "",
        coverUrl,
        warnings: ["R2 未配置或上传失败，已保留原始封面地址。"],
      };
    }

    return {
      coverObjectKey: uploaded.objectKey,
      coverUrl: uploaded.publicUrl,
      warnings: [] as string[],
    };
  } catch (error) {
    return {
      coverObjectKey: "",
      coverUrl,
      warnings: [
        error instanceof Error
          ? `封面缓存到 R2 失败：${error.message}`
          : "封面缓存到 R2 失败。",
      ],
    };
  }
}

export async function cacheAudioToR2(input: {
  audioUrl: string;
  itemKey: string;
  title: string;
}) {
  const audioUrl = input.audioUrl.trim();

  if (!audioUrl || audioUrl.startsWith("data:") || isPublicR2Url(audioUrl)) {
    return {
      audioObjectKey: "",
      audioUrl,
      warnings: [] as string[],
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35_000);
    let response: Response;

    try {
      response = await fetch(audioUrl, {
        cache: "no-store",
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      throw new Error(`audio fetch failed with ${response.status}`);
    }

    const contentType =
      response.headers.get("content-type")?.split(";")[0]?.trim() ||
      "audio/mpeg";

    if (
      !contentType.startsWith("audio/") &&
      !contentType.includes("octet-stream")
    ) {
      throw new Error("download target is not an audio file");
    }

    const contentLength = Number(response.headers.get("content-length") ?? 0);
    if (contentLength > MAX_AUDIO_BYTES) {
      throw new Error("audio is larger than 80MB");
    }

    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > MAX_AUDIO_BYTES) {
      throw new Error("audio is larger than 80MB");
    }

    const extension = extensionFromAudioContentType(contentType);
    const uploaded = await uploadR2Object({
      body: bytes,
      contentType,
      fileName: safeR2FileName(input.title, extension),
      folder: "music",
      objectKey: `music/downloads/${input.itemKey.replace(/[^a-zA-Z0-9._-]+/g, "-")}.${extension}`,
    });

    if (!uploaded?.publicUrl) {
      return {
        audioObjectKey: "",
        audioUrl,
        warnings: ["R2 未配置或音频上传失败，已保留解析后的音频地址。"],
      };
    }

    return {
      audioObjectKey: uploaded.objectKey,
      audioUrl: uploaded.publicUrl,
      warnings: [] as string[],
    };
  } catch (error) {
    return {
      audioObjectKey: "",
      audioUrl,
      warnings: [
        error instanceof Error
          ? `音频保存到 R2 失败：${error.message}`
          : "音频保存到 R2 失败。",
      ],
    };
  }
}

export function toPublicSource(source: typeof musicSources.$inferSelect) {
  return {
    id: source.id,
    name: source.name,
    kind: source.kind,
    providerKeys: source.providerKeys,
    sourcePath: source.sourcePath,
    version: source.version,
    enabled: source.enabled,
    sortOrder: source.sortOrder,
    createdAt: source.createdAt.toISOString(),
    updatedAt: source.updatedAt.toISOString(),
  };
}

export function toPublicSearchSource(
  source: typeof musicSearchSources.$inferSelect,
) {
  return {
    id: source.id,
    name: source.name,
    provider: source.provider,
    url: source.url,
    version: source.version,
    enabled: source.enabled,
    sortOrder: source.sortOrder,
    lastTestedAt: source.lastTestedAt?.toISOString() ?? null,
    lastTestKeyword: source.lastTestKeyword,
    lastTestOk: source.lastTestOk,
    lastTestSearchable: source.lastTestSearchable,
    lastTestPlayable: source.lastTestPlayable,
    lastTestLyric: source.lastTestLyric,
    lastTestResultCount: source.lastTestResultCount,
    lastTestElapsedMs: source.lastTestElapsedMs,
    lastTestError: source.lastTestError,
    createdAt: source.createdAt.toISOString(),
    updatedAt: source.updatedAt.toISOString(),
  };
}

export function assertMusicPluginProvider(value: string): MusicPluginProvider {
  const parsed = pluginProviderSchema.safeParse(value);
  if (!parsed.success) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "不支持的远程搜索源 provider。",
    });
  }
  return parsed.data;
}

export function assertPluginUrl(value: string) {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      throw new Error("unsupported protocol");
    }
    return url.toString();
  } catch {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "远程搜索源 URL 必须是 HTTP/HTTPS 地址。",
    });
  }
}

export function assertSafeSourceCode(sourceCode: string) {
  const trimmedCode = sourceCode.trim();
  if (!trimmedCode.endsWith(";") && !trimmedCode.includes("lx.")) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "请粘贴完整的 LX 音源 JS 内容。",
    });
  }
  if (trimmedCode.length > MAX_SOURCE_CODE_BYTES) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "音源脚本超过 512KB，已停止写入。",
    });
  }
  return trimmedCode;
}

export function compareVersions(currentVersion: string, nextVersion: string) {
  const currentParts = currentVersion
    .split(".")
    .map((part) => Number(part) || 0);
  const nextParts = nextVersion.split(".").map((part) => Number(part) || 0);
  const length = Math.max(currentParts.length, nextParts.length);

  for (let index = 0; index < length; index += 1) {
    const current = currentParts[index] ?? 0;
    const next = nextParts[index] ?? 0;
    if (next > current) return 1;
    if (next < current) return -1;
  }
  return 0;
}

function normalizeManifestValue(value: unknown) {
  return typeof value === "string" ? value.trim().slice(0, 600) : "";
}

export async function fetchChangqingManifest() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);

  try {
    const response = await fetch(CHANGQING_MANIFEST_URL, {
      cache: "no-store",
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`manifest request failed with ${response.status}`);
    }

    const data = (await response.json()) as Record<string, unknown>;
    return {
      description: normalizeManifestValue(data.description),
      updateUrl: normalizeManifestValue(data.updateUrl),
      version: normalizeManifestValue(data.version),
    };
  } catch (error) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        error instanceof Error
          ? `长青更新信息检查失败：${error.message}`
          : "长青更新信息检查失败。",
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function readSafeSourceFile(sourcePath: string): Promise<string> {
  void sourcePath;
  throw new TRPCError({
    code: "BAD_REQUEST",
    message: "Cloudflare 生产包已禁用本地音源脚本导入。",
  });
}

function providerFilter(provider: z.infer<typeof sourceProviderSchema>) {
  return sql`${musicSources.providerKeys} ? ${provider}`;
}

export function makeFallbackCandidate(input: {
  album?: string;
  artist?: string;
  coverUrl?: string;
  provider: MusicPluginProvider;
  songId: string;
  title?: string;
}): MusicSearchCandidate {
  return {
    album: input.album ?? "",
    artist: input.artist ?? "",
    artwork: input.coverUrl ?? "",
    duration: 0,
    id: input.songId,
    raw: {
      album: input.album ?? "",
      artist: input.artist ?? "",
      artwork: input.coverUrl ?? "",
      id: input.songId,
      title: input.title ?? input.songId,
    },
    source: input.provider,
    title: input.title ?? input.songId,
  };
}

export function toProviderSchemaValue(
  provider: z.infer<typeof libraryItemProviderSchema>,
) {
  return provider === "bilibili" ? "manual" : provider;
}

export async function resolveWithConfiguredSource(
  ctx: { db: typeof import("@/db").db },
  input: {
    provider: z.infer<typeof sourceProviderSchema>;
    quality: z.infer<typeof qualitySchema>;
    songId: string;
  },
) {
  if (!hasDatabase) return null;

  const [source] = await ctx.db
    .select()
    .from(musicSources)
    .where(sql`${musicSources.enabled} = true and ${providerFilter(input.provider)}`)
    .orderBy(asc(musicSources.sortOrder), desc(musicSources.createdAt))
    .catch(() => []);

  if (!source) return null;

  return resolveLxSourceMusicUrl({
    provider: input.provider,
    quality: input.quality,
    songId: input.songId,
    sourceCode: source.sourceCode,
    sourceName: source.name,
    sourcePath: source.sourcePath,
  });
}
