"use client";

export const GLOBAL_SEARCH_EVENT = "mynewblog:open-search";
export const GLOBAL_MUSIC_COMMAND_EVENT = "mynewblog:music-command";

export type GlobalSearchEventDetail = {
  query?: string;
};

export type GlobalMusicCommandAction = "toggle" | "next" | "open-library";

export type GlobalMusicCommandDetail = {
  action: GlobalMusicCommandAction;
};

export type MusicGlobalSnapshot = {
  available: boolean;
  isPlaying: boolean;
  title: string;
  artist: string;
  canNext: boolean;
  source: "studio" | "guest" | "none";
};

const EMPTY_MUSIC_SNAPSHOT: MusicGlobalSnapshot = {
  available: false,
  isPlaying: false,
  title: "",
  artist: "",
  canNext: false,
  source: "none",
};

let currentMusicSnapshot: MusicGlobalSnapshot = EMPTY_MUSIC_SNAPSHOT;
const musicListeners = new Set<() => void>();

export function getMusicSnapshot(): MusicGlobalSnapshot {
  return currentMusicSnapshot;
}

export function getServerMusicSnapshot(): MusicGlobalSnapshot {
  return EMPTY_MUSIC_SNAPSHOT;
}

export function subscribeMusicSnapshot(listener: () => void): () => void {
  musicListeners.add(listener);
  return () => {
    musicListeners.delete(listener);
  };
}

export function publishMusicSnapshot(next: MusicGlobalSnapshot): void {
  if (
    currentMusicSnapshot.available === next.available &&
    currentMusicSnapshot.isPlaying === next.isPlaying &&
    currentMusicSnapshot.title === next.title &&
    currentMusicSnapshot.artist === next.artist &&
    currentMusicSnapshot.canNext === next.canNext &&
    currentMusicSnapshot.source === next.source
  ) {
    return;
  }

  currentMusicSnapshot = next;
  for (const listener of musicListeners) {
    listener();
  }
}

export function clearMusicSnapshot(source: "studio" | "guest"): void {
  if (currentMusicSnapshot.source !== source) {
    return;
  }
  publishMusicSnapshot(EMPTY_MUSIC_SNAPSHOT);
}

export function openGlobalSearch(query?: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<GlobalSearchEventDetail>(GLOBAL_SEARCH_EVENT, {
      detail: { query },
    }),
  );
}

export function dispatchMusicCommand(action: GlobalMusicCommandAction): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<GlobalMusicCommandDetail>(GLOBAL_MUSIC_COMMAND_EVENT, {
      detail: { action },
    }),
  );
}
