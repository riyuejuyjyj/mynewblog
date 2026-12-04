"use client";

import { useState } from "react";

import { libraryItemToQueueItem } from "@/components/studio/music/music-player-helpers";
import type {
  StudioMusicLibraryItem,
  StudioMusicPlaylist,
  StudioMusicPlaylistImportResult,
  StudioMusicPlaylistItem,
  StudioMusicQueueItem,
  UploadFolder,
} from "@/components/studio/types";

type UseMusicPlaylistOperationsParams = {
  playlists: StudioMusicPlaylist[];
  getCurrentLibraryItem: () => StudioMusicLibraryItem | null;
  playLibraryItem: (
    item: StudioMusicLibraryItem,
    nextQueue?: StudioMusicQueueItem[],
  ) => Promise<void> | void;
  setDownloadMessage: (message: string) => void;
  setPlayError: (message: string) => void;
  onAddPlaylistItem: (
    playlistId: string,
    item: StudioMusicLibraryItem,
  ) => Promise<void>;
  onCreatePlaylist: (name: string) => Promise<void>;
  onDeletePlaylist: (playlist: StudioMusicPlaylist) => Promise<void>;
  onImportExternalPlaylist: (
    url: string,
  ) => Promise<StudioMusicPlaylistImportResult>;
  onRemovePlaylistItem: (input: {
    id: string;
    playlistId: string;
    title: string;
  }) => Promise<void>;
  onReorderPlaylistItems: (
    playlistId: string,
    itemIds: string[],
  ) => Promise<void>;
  onUpdatePlaylist: (
    playlist: StudioMusicPlaylist,
    patch: Partial<
      Pick<
        StudioMusicPlaylist,
        "coverUrl" | "description" | "name" | "sortOrder"
      >
    >,
  ) => Promise<void>;
  onUploadAudio: (file: File, folder: UploadFolder) => Promise<string | null>;
};

export function useMusicPlaylistOperations({
  playlists,
  getCurrentLibraryItem,
  playLibraryItem,
  setDownloadMessage,
  setPlayError,
  onAddPlaylistItem,
  onCreatePlaylist,
  onDeletePlaylist,
  onImportExternalPlaylist,
  onRemovePlaylistItem,
  onReorderPlaylistItems,
  onUpdatePlaylist,
  onUploadAudio,
}: UseMusicPlaylistOperationsParams) {
  const [playlistBatching, setPlaylistBatching] = useState(false);

  function playlistToQueue(playlist: StudioMusicPlaylist) {
    return playlist.items.map((item) => ({
      ...libraryItemToQueueItem(item),
      sourceLabel: playlist.name,
    }));
  }

  function playPlaylist(playlist: StudioMusicPlaylist) {
    const [firstItem] = playlist.items;
    if (!firstItem) {
      setDownloadMessage("这个歌单还没有歌曲。");
      return;
    }
    void playLibraryItem(firstItem, playlistToQueue(playlist));
  }

  function playPlaylistItem(
    item: StudioMusicPlaylistItem,
    playlist: StudioMusicPlaylist,
  ) {
    void playLibraryItem(item, playlistToQueue(playlist));
  }

  async function addCurrentToPlaylist(playlistId: string) {
    const item = getCurrentLibraryItem();
    if (!item) {
      setDownloadMessage("先播放或选中一首歌。");
      return;
    }
    setPlayError("");
    setDownloadMessage("");
    try {
      await onAddPlaylistItem(playlistId, item);
      setDownloadMessage(`已加入歌单：${item.title}`);
    } catch (error) {
      setPlayError(error instanceof Error ? error.message : "加入歌单失败。");
    }
  }

  async function addItemToPlaylist(
    playlistId: string,
    item: StudioMusicLibraryItem,
  ) {
    setPlayError("");
    setDownloadMessage("");
    try {
      await onAddPlaylistItem(playlistId, item);
      setDownloadMessage(`已加入歌单：${item.title}`);
    } catch (error) {
      setPlayError(error instanceof Error ? error.message : "加入歌单失败。");
    }
  }

  async function createPlaylist(name: string) {
    setPlayError("");
    setDownloadMessage("");
    try {
      await onCreatePlaylist(name);
      setDownloadMessage(`已创建歌单：${name}`);
    } catch (error) {
      setPlayError(error instanceof Error ? error.message : "创建歌单失败。");
    }
  }

  async function importExternalPlaylistFromUrl(
    url: string,
  ): Promise<StudioMusicPlaylistImportResult> {
    setPlayError("");
    setDownloadMessage("Importing QQ playlist...");
    try {
      const result = await onImportExternalPlaylist(url);
      setDownloadMessage(
        `Imported QQ playlist ${result.playlist.name}: ${result.importedCount}/${result.totalCount} songs.`,
      );
      return result;
    } catch (error) {
      setPlayError(
        error instanceof Error
          ? error.message
          : "External playlist import failed.",
      );
      throw error;
    }
  }

  async function updatePlaylist(
    playlist: StudioMusicPlaylist,
    patch: Partial<
      Pick<
        StudioMusicPlaylist,
        "coverUrl" | "description" | "name" | "sortOrder"
      >
    >,
  ) {
    setPlayError("");
    setDownloadMessage("");
    try {
      await onUpdatePlaylist(playlist, patch);
      setDownloadMessage(`已更新歌单：${patch.name ?? playlist.name}`);
    } catch (error) {
      setPlayError(error instanceof Error ? error.message : "更新歌单失败。");
    }
  }

  async function uploadPlaylistCover(file: File) {
    setPlayError("");
    setDownloadMessage("");
    try {
      const url = await onUploadAudio(file, "covers");
      if (url) {
        setDownloadMessage("歌单封面已上传到 R2。");
      }
      return url;
    } catch (error) {
      setPlayError(
        error instanceof Error ? error.message : "歌单封面上传失败。",
      );
      return null;
    }
  }

  async function reorderPlaylistItems(playlistId: string, itemIds: string[]) {
    setPlayError("");
    setDownloadMessage("");
    try {
      await onReorderPlaylistItems(playlistId, itemIds);
      setDownloadMessage("已调整歌单排序。");
    } catch (error) {
      setPlayError(error instanceof Error ? error.message : "调整排序失败。");
    }
  }

  async function removePlaylistItem(
    item: StudioMusicPlaylistItem,
    playlist: StudioMusicPlaylist,
  ) {
    setPlayError("");
    setDownloadMessage("");
    try {
      await onRemovePlaylistItem({
        id: item.id,
        playlistId: playlist.id,
        title: item.title,
      });
      setDownloadMessage(`已移出歌单：${item.title}`);
    } catch (error) {
      setPlayError(error instanceof Error ? error.message : "移出歌单失败。");
    }
  }

  async function removePlaylistItems(
    items: StudioMusicPlaylistItem[],
    playlist: StudioMusicPlaylist,
  ) {
    if (items.length === 0) return;

    setPlayError("");
    setDownloadMessage(`正在从歌单移出 ${items.length} 首歌曲...`);
    setPlaylistBatching(true);

    let removed = 0;
    let failed = 0;

    try {
      for (const item of items) {
        try {
          await onRemovePlaylistItem({
            id: item.id,
            playlistId: playlist.id,
            title: item.title,
          });
          removed += 1;
        } catch {
          failed += 1;
        }
      }
      setDownloadMessage(
        failed > 0
          ? `歌单批量移出完成：${removed} 首成功，${failed} 首需要检查。`
          : `歌单批量移出完成：${removed} 首已移出。`,
      );
    } finally {
      setPlaylistBatching(false);
    }
  }

  async function copyPlaylistItemsToPlaylist(
    items: StudioMusicPlaylistItem[],
    playlistId: string,
  ) {
    if (items.length === 0) return;

    const targetPlaylist = playlists.find(
      (playlist) => playlist.id === playlistId,
    );
    if (!targetPlaylist) {
      setPlayError("没有找到目标歌单。");
      return;
    }

    setPlayError("");
    setDownloadMessage(
      `正在复制 ${items.length} 首歌曲到歌单：${targetPlaylist.name}`,
    );
    setPlaylistBatching(true);

    let copied = 0;
    let failed = 0;

    try {
      for (const item of items) {
        try {
          await onAddPlaylistItem(playlistId, item);
          copied += 1;
        } catch {
          failed += 1;
        }
      }
      setDownloadMessage(
        failed > 0
          ? `批量复制完成：${copied} 首已加入 ${targetPlaylist.name}，${failed} 首需要检查。`
          : `批量复制完成：${copied} 首已加入 ${targetPlaylist.name}。`,
      );
    } finally {
      setPlaylistBatching(false);
    }
  }

  async function deletePlaylistRecord(playlist: StudioMusicPlaylist) {
    setPlayError("");
    setDownloadMessage("");
    try {
      await onDeletePlaylist(playlist);
      setDownloadMessage(`已删除歌单：${playlist.name}`);
    } catch (error) {
      setPlayError(error instanceof Error ? error.message : "删除歌单失败。");
    }
  }

  return {
    addCurrentToPlaylist,
    addItemToPlaylist,
    copyPlaylistItemsToPlaylist,
    createPlaylist,
    deletePlaylistRecord,
    importExternalPlaylistFromUrl,
    playPlaylist,
    playPlaylistItem,
    playlistBatching,
    removePlaylistItem,
    removePlaylistItems,
    reorderPlaylistItems,
    updatePlaylist,
    uploadPlaylistCover,
  };
}
