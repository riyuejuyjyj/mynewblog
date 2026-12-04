import { TRPCError } from "@trpc/server";

import {
  asRecord,
  fetchJsonWithTimeout,
  getNestedRecord,
  getRecordNumber,
  getRecordText,
  getRecordValueText,
} from "@/server/music/qing-resolvers";
import {
  type MusicLibraryItemInput,
  QING_MUSIC_RESOLVE_USER_AGENT,
} from "@/server/music/schemas";

function normalizeExternalPlaylistInput(value: string) {
  return value.trim().replace(/[，。,\s]+$/u, "").trim();
}

function normalizeExternalHttpUrl(value: string) {
  let normalized = value.trim();
  if (!normalized) return "";
  if (normalized.startsWith("//")) normalized = `https:${normalized}`;
  if (normalized.startsWith("http://")) {
    normalized = normalized.replace(/^http:\/\//i, "https://");
  }
  try {
    const url = new URL(normalized);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.toString()
      : "";
  } catch {
    return "";
  }
}

function isQqMusicHost(hostname: string) {
  const normalized = hostname.toLowerCase();
  return normalized === "y.qq.com" || normalized.endsWith(".y.qq.com");
}

export function extractQqMusicPlaylistId(value: string) {
  const normalized = normalizeExternalPlaylistInput(value);
  if (/^\d{4,}$/.test(normalized)) return normalized;

  try {
    const url = new URL(normalized);
    if (!isQqMusicHost(url.hostname)) {
      throw new Error("unsupported host");
    }
    const queryId =
      url.searchParams.get("id") ?? url.searchParams.get("disstid") ?? "";
    const pathId =
      url.pathname.match(/\/playlist\/(\d+)/i)?.[1] ??
      url.pathname.match(/\/(\d+)(?:\.html)?$/i)?.[1] ??
      "";
    const playlistId = (queryId || pathId).trim();
    if (/^\d{4,}$/.test(playlistId)) return playlistId;
  } catch {
    // Fall through to BAD_REQUEST
  }

  throw new TRPCError({
    code: "BAD_REQUEST",
    message: "Please paste a valid QQ Music playlist URL or numeric playlist id.",
  });
}

function joinQqSingerNames(value: unknown) {
  if (!Array.isArray(value)) return "";
  return value
    .map((item) => {
      const record = asRecord(item);
      return record
        ? getRecordText(record, "name") || getRecordText(record, "title")
        : "";
    })
    .filter(Boolean)
    .join(" / ");
}

export function trimMusicField(
  value: string,
  fallback: string,
  maxLength: number,
) {
  const trimmed = value.trim() || fallback;
  return trimmed.slice(0, maxLength);
}

function toQqMusicPlaylistItem(
  value: unknown,
  playlistCoverUrl: string,
): MusicLibraryItemInput | null {
  const record = asRecord(value);
  if (!record) return null;

  const sourceSongId =
    getRecordText(record, "mid") ||
    getRecordText(record, "songmid") ||
    getRecordValueText(record, "id");
  const title = getRecordText(record, "title") || getRecordText(record, "name");
  if (!sourceSongId || !title) return null;

  const album = getNestedRecord(record, "album");
  const albumName = album
    ? getRecordText(album, "name") || getRecordText(album, "title")
    : "";
  const albumMid = album
    ? (getRecordText(album, "mid") || getRecordText(album, "pmid")).replace(
        /_\d+$/,
        "",
      )
    : "";
  const coverUrl = albumMid
    ? `https://y.qq.com/music/photo_new/T002R300x300M000${albumMid}.jpg?max_age=2592000`
    : playlistCoverUrl;

  return {
    album: trimMusicField(albumName, "", 180),
    artist: trimMusicField(
      joinQqSingerNames(record.singer),
      "Unknown Artist",
      180,
    ),
    audioUrl: "",
    coverUrl: normalizeExternalHttpUrl(coverUrl),
    itemKey: `candidate:tx:${sourceSongId}`,
    itemKind: "candidate",
    lyric: "",
    provider: "tx",
    quality: "320k",
    sourceSongId: trimMusicField(sourceSongId, "", 180),
    title: trimMusicField(title, "Untitled", 180),
  };
}

export async function fetchQqMusicPlaylist(input: {
  limit: number;
  playlistId: string;
}) {
  const url = new URL("https://c.y.qq.com/v8/fcg-bin/fcg_v8_playlist_cp.fcg");
  url.searchParams.set("id", input.playlistId);
  url.searchParams.set("format", "json");
  url.searchParams.set("newsong", "1");
  url.searchParams.set("platform", "jqspaframe.json");

  const payload = await fetchJsonWithTimeout(
    url,
    {
      headers: {
        accept: "application/json,text/plain,*/*",
        origin: "https://y.qq.com",
        referer: `https://y.qq.com/n/yqq/playlist/${input.playlistId}.html`,
        "user-agent": QING_MUSIC_RESOLVE_USER_AGENT,
      },
    },
    "QQ Music playlist import",
  );
  const root = asRecord(payload);
  const code = root ? getRecordNumber(root, "code") : -1;
  const data = root ? getNestedRecord(root, "data") : null;
  const cdlist = data && Array.isArray(data.cdlist) ? data.cdlist : [];
  const playlist = asRecord(cdlist[0]);

  if (!root || code !== 0 || !playlist) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "QQ Music playlist could not be read or is private.",
    });
  }

  const playlistCoverUrl = normalizeExternalHttpUrl(
    getRecordText(playlist, "logo") ||
      getRecordText(playlist, "dir_pic_url2") ||
      getRecordText(playlist, "ifpicurl"),
  );
  const rawItems = Array.isArray(playlist.songlist) ? playlist.songlist : [];
  const items = rawItems
    .map((item) => toQqMusicPlaylistItem(item, playlistCoverUrl))
    .filter((item): item is MusicLibraryItemInput => Boolean(item))
    .slice(0, input.limit);

  return {
    coverUrl: playlistCoverUrl,
    description: getRecordText(playlist, "desc"),
    items,
    name: trimMusicField(
      getRecordText(playlist, "dissname"),
      `QQ Music Playlist ${input.playlistId}`,
      80,
    ),
    sourcePlaylistId: input.playlistId,
    totalCount:
      getRecordNumber(playlist, "songnum") ||
      getRecordNumber(playlist, "cur_song_num") ||
      rawItems.length,
  };
}
