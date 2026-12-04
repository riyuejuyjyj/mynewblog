import { formatTime } from "@/components/studio/music/music-model";
import type { MusicPlaybackDiagnosticEvent } from "@/components/studio/music/music-playback-diagnostics-panel";
import type {
  StudioMusicDownload,
  StudioMusicLibraryItem,
  StudioMusicPlaybackMode,
  StudioMusicPluginProvider,
  StudioMusicQueueItem,
  StudioMusicSearchCandidate,
  StudioMusicSearchSource,
  StudioMusicTrack,
  StudioPrepareMusicDownloadResult,
} from "@/components/studio/types";

export type RuntimeSourceHealth = {
  failures: number;
  lastReason: string;
  penalty: number;
  successes: number;
  updatedAt: string;
};

export type PlaybackMediaPhase =
  | "can-play"
  | "ended"
  | "error"
  | "idle"
  | "loading"
  | "metadata"
  | "paused"
  | "playing"
  | "stalled"
  | "waiting";

export type PlaybackPauseKind =
  | "browser-policy"
  | "ended"
  | "media-error"
  | "play-interrupted"
  | "source-switch"
  | "track-change"
  | "unknown"
  | "user";

export type PlaybackPauseIntent = {
  detail?: string;
  kind: PlaybackPauseKind;
  suppressTimeline?: boolean;
  title: string;
  tone?: MusicPlaybackDiagnosticEvent["tone"];
};

export type PlaybackAttemptFailure = {
  detail: string;
  kind: PlaybackPauseKind;
  penalizeSource: boolean;
  title: string;
  tone: MusicPlaybackDiagnosticEvent["tone"];
};

export type StoredMusicPlaybackSnapshot = {
  candidate?: StudioMusicSearchCandidate;
  currentTime: number;
  duration: number;
  itemKey: string;
  kind: "candidate" | "track";
  trackId?: string;
};

const audioExtensions = new Set([
  "aac",
  "flac",
  "m4a",
  "mp3",
  "ogg",
  "opus",
  "wav",
]);

const pluginProviderKeys = new Set<StudioMusicPluginProvider>([
  "bilibili",
  "kg",
  "kw",
  "mg",
  "tx",
  "wy",
]);

export function isStudioMusicPluginProvider(
  value: string | undefined,
): value is StudioMusicPluginProvider {
  return Boolean(
    value && pluginProviderKeys.has(value as StudioMusicPluginProvider),
  );
}

export const musicPlayerStorageKeys = {
  currentQueueKey: "mynewblog:music:current-queue-key",
  playbackSnapshot: "mynewblog:music:playback-snapshot",
  playbackMode: "mynewblog:music:playback-mode",
  queueItems: "mynewblog:music:queue-items",
  volume: "mynewblog:music:volume",
} as const;

const musicPlaybackModes = new Set<StudioMusicPlaybackMode>([
  "repeat-all",
  "repeat-one",
  "shuffle",
]);

const musicQueueKinds = new Set<StudioMusicQueueItem["kind"]>([
  "candidate",
  "library",
  "track",
]);

function isRecordValue(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function getStoredMusicValue(key: string) {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStoredMusicValue(key: string, value: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function isStoredMusicSearchCandidate(
  value: unknown,
): value is StudioMusicSearchCandidate {
  if (!isRecordValue(value)) return false;

  return (
    typeof value.album === "string" &&
    typeof value.artist === "string" &&
    typeof value.artwork === "string" &&
    typeof value.duration === "number" &&
    Number.isFinite(value.duration) &&
    typeof value.id === "string" &&
    isRecordValue(value.raw) &&
    typeof value.source === "string" &&
    isStudioMusicPluginProvider(value.source) &&
    typeof value.title === "string"
  );
}

function isStoredMusicQueueItem(value: unknown): value is StudioMusicQueueItem {
  if (!isRecordValue(value)) return false;

  return (
    typeof value.artist === "string" &&
    (typeof value.candidate === "undefined" ||
      isStoredMusicSearchCandidate(value.candidate)) &&
    typeof value.coverUrl === "string" &&
    typeof value.key === "string" &&
    typeof value.kind === "string" &&
    musicQueueKinds.has(value.kind as StudioMusicQueueItem["kind"]) &&
    (typeof value.libraryItemKey === "undefined" ||
      typeof value.libraryItemKey === "string") &&
    typeof value.sourceLabel === "string" &&
    typeof value.title === "string"
  );
}

function normalizeStoredMusicPlaybackSnapshot(
  value: unknown,
): StoredMusicPlaybackSnapshot | null {
  if (!isRecordValue(value)) return null;

  const currentTime =
    typeof value.currentTime === "number" && Number.isFinite(value.currentTime)
      ? Math.max(0, value.currentTime)
      : 0;
  const duration =
    typeof value.duration === "number" && Number.isFinite(value.duration)
      ? Math.max(0, value.duration)
      : 0;

  if (
    value.kind === "track" &&
    typeof value.itemKey === "string" &&
    typeof value.trackId === "string"
  ) {
    return {
      currentTime,
      duration,
      itemKey: value.itemKey,
      kind: "track",
      trackId: value.trackId,
    };
  }

  if (
    value.kind === "candidate" &&
    typeof value.itemKey === "string" &&
    isStoredMusicSearchCandidate(value.candidate)
  ) {
    return {
      candidate: value.candidate,
      currentTime,
      duration,
      itemKey: value.itemKey,
      kind: "candidate",
    };
  }

  return null;
}

export function clampVolume(value: number) {
  return Math.min(100, Math.max(0, value));
}

export function readStoredMusicPlaybackSnapshot() {
  const stored = getStoredMusicValue(musicPlayerStorageKeys.playbackSnapshot);
  if (!stored) return null;

  try {
    return normalizeStoredMusicPlaybackSnapshot(JSON.parse(stored));
  } catch {
    return null;
  }
}

export function readStoredMusicPlaybackMode(): StudioMusicPlaybackMode {
  const stored = getStoredMusicValue(musicPlayerStorageKeys.playbackMode);
  if (
    stored &&
    musicPlaybackModes.has(stored as StudioMusicPlaybackMode)
  ) {
    return stored as StudioMusicPlaybackMode;
  }
  return "repeat-all";
}

export function readStoredMusicQueueItems() {
  const stored = getStoredMusicValue(musicPlayerStorageKeys.queueItems);
  if (!stored) return [];

  try {
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isStoredMusicQueueItem).slice(0, 200);
  } catch {
    return [];
  }
}

export function readStoredMusicQueueKey() {
  return getStoredMusicValue(musicPlayerStorageKeys.currentQueueKey) ?? "";
}

export function readStoredMusicVolume() {
  const stored = getStoredMusicValue(musicPlayerStorageKeys.volume);
  const parsed = Number(stored);
  return Number.isFinite(parsed) ? clampVolume(parsed) : 70;
}

export function readStoredMusicPlaybackCurrentTime() {
  return readStoredMusicPlaybackSnapshot()?.currentTime ?? 0;
}

export function readStoredMusicPlaybackDuration() {
  return readStoredMusicPlaybackSnapshot()?.duration ?? 0;
}

export function readStoredMusicPlaybackCandidate() {
  const snapshot = readStoredMusicPlaybackSnapshot();
  return snapshot?.kind === "candidate" ? snapshot.candidate ?? null : null;
}

export function readStoredMusicPlaybackTrackId() {
  const snapshot = readStoredMusicPlaybackSnapshot();
  return snapshot?.kind === "track" ? snapshot.trackId ?? "" : "";
}

export function readStoredMusicPendingRestore() {
  const snapshot = readStoredMusicPlaybackSnapshot();
  return snapshot
    ? {
        currentTime: snapshot.currentTime,
        itemKey: snapshot.itemKey,
      }
    : null;
}

export function getSearchSourceHealthScore(source: StudioMusicSearchSource) {
  if (!source.lastTestedAt) return 50 - source.sortOrder / 1000;

  return (
    (source.lastTestPlayable ? 120 : 0) +
    (source.lastTestLyric ? 20 : 0) +
    (source.lastTestSearchable ? 10 : 0) -
    (source.lastTestOk === false ? 40 : 0) -
    (source.lastTestElapsedMs || 0) / 1000
  );
}

export function getTrackLikeKey(track: StudioMusicTrack) {
  return `track:${track.id}`;
}

export function getCandidateLikeKey(candidate: StudioMusicSearchCandidate) {
  return `candidate:${candidate.source}:${candidate.id}`;
}

export function trackToLibraryItem(
  track: StudioMusicTrack,
  audioUrl = track.audioUrl,
): StudioMusicLibraryItem {
  return {
    album: track.album,
    artist: track.artist,
    audioUrl,
    coverUrl: track.coverUrl,
    itemKey: getTrackLikeKey(track),
    itemKind: "track",
    lyric: track.lyric,
    provider: track.provider,
    quality: track.quality,
    sourceSongId: track.sourceSongId,
    title: track.title,
    trackId: track.id,
  };
}

export function candidateToLibraryItem(
  candidate: StudioMusicSearchCandidate,
  audioUrl = "",
  lyric = "",
): StudioMusicLibraryItem {
  return {
    album: candidate.album,
    artist: candidate.artist || "Unknown Artist",
    audioUrl,
    coverUrl: candidate.artwork,
    itemKey: getCandidateLikeKey(candidate),
    itemKind: "candidate",
    lyric,
    provider: candidate.source,
    quality: "320k",
    sourceSongId: candidate.id,
    title: candidate.title,
  };
}

export function libraryItemToCandidate(
  item: StudioMusicLibraryItem,
): StudioMusicSearchCandidate | null {
  if (item.provider === "manual") return null;

  return {
    album: item.album,
    artist: item.artist,
    artwork: item.coverUrl,
    duration: 0,
    id: item.sourceSongId,
    raw: {
      album: item.album,
      artist: item.artist,
      artwork: item.coverUrl,
      id: item.sourceSongId,
      title: item.title,
    },
    source: item.provider,
    title: item.title,
  };
}

export function toStoredMusicSearchCandidate(
  candidate: StudioMusicSearchCandidate,
): StudioMusicSearchCandidate {
  return {
    album: candidate.album,
    artist: candidate.artist,
    artwork: candidate.artwork,
    duration: Number.isFinite(candidate.duration) ? candidate.duration : 0,
    id: candidate.id,
    raw: {},
    source: candidate.source,
    title: candidate.title,
  };
}

export function buildMusicPlaybackSnapshot({
  candidate,
  currentTime,
  duration,
  track,
}: {
  candidate: StudioMusicSearchCandidate | null;
  currentTime: number;
  duration: number;
  track: StudioMusicTrack | null;
}): StoredMusicPlaybackSnapshot | null {
  const safeTime = Number.isFinite(currentTime) ? Math.max(0, currentTime) : 0;
  const safeDuration = Number.isFinite(duration) ? Math.max(0, duration) : 0;

  if (candidate) {
    return {
      candidate: toStoredMusicSearchCandidate(candidate),
      currentTime: safeTime,
      duration: safeDuration,
      itemKey: getCandidateLikeKey(candidate),
      kind: "candidate",
    };
  }

  if (track) {
    return {
      currentTime: safeTime,
      duration: safeDuration,
      itemKey: getTrackLikeKey(track),
      kind: "track",
      trackId: track.id,
    };
  }

  return null;
}

export function inferAudioExtension(url: string) {
  try {
    const baseUrl =
      typeof window === "undefined"
        ? "https://local.invalid"
        : window.location.href;
    const pathname = new URL(url, baseUrl).pathname;
    const extension = pathname.split(".").pop()?.toLowerCase();

    if (extension && audioExtensions.has(extension)) {
      return extension;
    }
  } catch {
    return "mp3";
  }

  return "mp3";
}

export function buildDownloadName(title: string, extension: string) {
  const cleanTitle = title
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
    .replace(/\s+/g, " ")
    .slice(0, 96);

  return `${cleanTitle || "music"}.${extension}`;
}

export function buildStoredDownloadUrl(
  download: StudioMusicDownload,
  mode: "download" | "stream",
) {
  const params = new URLSearchParams({ id: download.id });
  if (mode === "stream") {
    params.set("mode", "stream");
  }
  return `/api/music/download?${params.toString()}`;
}

export function canUseStoredDownload(download: StudioMusicDownload) {
  return (
    download.storageStatus === "ready" ||
    Boolean(download.audioObjectKey && download.storageStatus !== "missing")
  );
}

export function getStoredDownloadPlaybackUrl(download: StudioMusicDownload) {
  if (canUseStoredDownload(download)) {
    return buildStoredDownloadUrl(download, "stream");
  }
  return download.audioUrl;
}

export function triggerStoredDownloadFile(download: StudioMusicDownload) {
  if (typeof document === "undefined") return;

  const anchor = document.createElement("a");
  anchor.href = buildStoredDownloadUrl(download, "download");
  anchor.download = buildDownloadName(
    download.title,
    inferAudioExtension(download.audioUrl),
  );
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

export function isMusicDownloadItem(
  item: StudioMusicDownload | StudioMusicLibraryItem,
): item is StudioMusicDownload {
  return "downloadedAt" in item;
}

export function trackToQueueItem(track: StudioMusicTrack): StudioMusicQueueItem {
  return {
    artist: track.artist,
    coverUrl: track.coverUrl,
    key: getTrackLikeKey(track),
    kind: "track",
    sourceLabel: "Library",
    title: track.title,
  };
}

export function candidateToQueueItem(
  candidate: StudioMusicSearchCandidate,
): StudioMusicQueueItem {
  return {
    artist: candidate.artist || "Unknown Artist",
    candidate: toStoredMusicSearchCandidate(candidate),
    coverUrl: candidate.artwork,
    key: getCandidateLikeKey(candidate),
    kind: "candidate",
    sourceLabel: candidate.source.toUpperCase(),
    title: candidate.title,
  };
}

export function libraryItemToQueueItem(
  item: StudioMusicLibraryItem,
): StudioMusicQueueItem {
  return {
    artist: item.artist,
    coverUrl: item.coverUrl,
    key: item.itemKey,
    kind: "library",
    sourceLabel: item.provider.toUpperCase(),
    title: item.title,
  };
}

function normalizeMusicMatchText(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\[[^\]]*]|\([^)]*\)|（[^）]*）|【[^】]*】/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function getCandidateSimilarityScore(
  base: StudioMusicSearchCandidate,
  candidate: StudioMusicSearchCandidate,
) {
  const baseTitle = normalizeMusicMatchText(base.title);
  const candidateTitle = normalizeMusicMatchText(candidate.title);
  const baseArtist = normalizeMusicMatchText(base.artist);
  const candidateArtist = normalizeMusicMatchText(candidate.artist);
  const baseAlbum = normalizeMusicMatchText(base.album);
  const candidateAlbum = normalizeMusicMatchText(candidate.album);
  let score = 0;

  if (baseTitle && candidateTitle) {
    if (baseTitle === candidateTitle) {
      score += 90;
    } else if (
      baseTitle.length >= 3 &&
      candidateTitle.length >= 3 &&
      (baseTitle.includes(candidateTitle) || candidateTitle.includes(baseTitle))
    ) {
      score += 62;
    }
  }

  if (baseArtist && candidateArtist) {
    if (baseArtist === candidateArtist) {
      score += 34;
    } else if (
      baseArtist.length >= 2 &&
      candidateArtist.length >= 2 &&
      (baseArtist.includes(candidateArtist) ||
        candidateArtist.includes(baseArtist))
    ) {
      score += 18;
    }
  }

  if (baseAlbum && candidateAlbum && baseAlbum === candidateAlbum) {
    score += 8;
  }

  return score;
}

export function replaceCandidateInQueue(
  queue: StudioMusicQueueItem[],
  currentCandidate: StudioMusicSearchCandidate,
  fallbackCandidate: StudioMusicSearchCandidate,
) {
  const currentKey = getCandidateLikeKey(currentCandidate);
  const nextItem = candidateToQueueItem(fallbackCandidate);
  const replaced = queue.map((item) =>
    item.key === currentKey ? nextItem : item,
  );

  if (replaced.some((item) => item.key === nextItem.key)) {
    return replaced;
  }
  return [nextItem, ...replaced].slice(0, 200);
}

export function replaceLibraryItemWithCandidateInQueue(
  queue: StudioMusicQueueItem[],
  item: StudioMusicLibraryItem,
  candidate: StudioMusicSearchCandidate,
) {
  const fallbackItem = {
    ...candidateToQueueItem(candidate),
    key: item.itemKey,
    libraryItemKey: item.itemKey,
    sourceLabel: `${candidate.source.toUpperCase()} · 换源`,
  };
  const replaced = queue.map((queueItem) =>
    queueItem.key === item.itemKey ? fallbackItem : queueItem,
  );

  if (replaced.some((queueItem) => queueItem.key === item.itemKey)) {
    return replaced;
  }
  return [fallbackItem, ...replaced].slice(0, 200);
}

export function getErrorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function getMediaErrorText(error: MediaError | null) {
  if (!error) return "音频加载失败，浏览器没有返回具体原因。";
  if (error.code === 1) return "音频加载被浏览器中断。";
  if (error.code === 2) return "音频网络加载失败，可能是链接过期或跨域受限。";
  if (error.code === 3) return "音频解码失败，当前链接可能不是有效音频。";
  if (error.code === 4) return "音频格式或链接不可播放。";
  return "音频播放失败。";
}

export function getAudioElementSnapshot(audio: HTMLAudioElement) {
  const readyStateLabels = [
    "HAVE_NOTHING",
    "HAVE_METADATA",
    "HAVE_CURRENT_DATA",
    "HAVE_FUTURE_DATA",
    "HAVE_ENOUGH_DATA",
  ];
  const networkStateLabels = [
    "NETWORK_EMPTY",
    "NETWORK_IDLE",
    "NETWORK_LOADING",
    "NETWORK_NO_SOURCE",
  ];

  return [
    `ready=${readyStateLabels[audio.readyState] ?? audio.readyState}`,
    `network=${networkStateLabels[audio.networkState] ?? audio.networkState}`,
    `paused=${audio.paused ? "yes" : "no"}`,
    `ended=${audio.ended ? "yes" : "no"}`,
    `time=${formatTime(audio.currentTime || 0)}`,
    `duration=${audio.duration ? formatTime(audio.duration) : "--:--"}`,
  ].join(" / ");
}

export function getPlaybackAttemptFailure(
  error: unknown,
): PlaybackAttemptFailure | null {
  const rawMessage = getErrorText(error);
  const message = rawMessage.toLowerCase();
  const errorName = error instanceof Error ? error.name.toLowerCase() : "";

  if (
    errorName.includes("notallowed") ||
    message.includes("notallowed") ||
    message.includes("permission") ||
    message.includes("autoplay")
  ) {
    return {
      detail: "浏览器自动播放策略或权限限制阻止了 audio.play()。",
      kind: "browser-policy",
      penalizeSource: false,
      title: "浏览器拒绝播放请求",
      tone: "warning",
    };
  }

  if (
    errorName.includes("abort") ||
    message.includes("interrupted") ||
    message.includes("aborted")
  ) {
    return {
      detail: "audio.play() 还没完成就被新的 pause/load/src 切换打断。",
      kind: "play-interrupted",
      penalizeSource: false,
      title: "播放请求被后续操作打断",
      tone: "warning",
    };
  }

  return null;
}

export function getPlaybackDiagnosticTime() {
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date());
}

export function shouldTryCandidateFallback(error: unknown) {
  const message = getErrorText(error).toLowerCase();
  return !(
    message.includes("notallowed") ||
    message.includes("permission") ||
    message.includes("interrupted")
  );
}

export function shouldRetryDownloadWithFallback(
  result: StudioPrepareMusicDownloadResult,
) {
  if (!canUseStoredDownload(result.download)) return true;
  return result.warnings.some((warning) =>
    warning.includes("音频保存到 R2 失败"),
  );
}

export function getDownloadSourceLabel(
  download: StudioMusicDownload | undefined,
) {
  if (!download) return "";
  if (download.storageStatus === "ready") return "R2 缓存";
  if (download.storageStatus === "record-only") return "PG 记录";
  if (download.storageStatus === "missing") return "R2 缺失";
  return "缓存状态未知";
}

export function getDownloadStorageMessage(download: StudioMusicDownload) {
  if (download.storageStatus === "ready") {
    return `Stored in R2: ${download.title}`;
  }
  if (download.storageStatus === "record-only") {
    return `Saved in PG only: ${download.title}`;
  }
  if (download.storageStatus === "missing") {
    return `Download record exists, but the R2 object is missing: ${download.title}`;
  }
  return `Download record saved, R2 status unknown: ${download.title}`;
}
