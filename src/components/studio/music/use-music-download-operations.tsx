"use client";

import { motion } from "motion/react";
import { type Dispatch, type SetStateAction, useState } from "react";

import { pluginProviderLabels } from "@/components/studio/music/music-model";
import {
  buildDownloadName,
  candidateToLibraryItem,
  canUseStoredDownload,
  getCandidateLikeKey,
  getDownloadStorageMessage,
  getStoredDownloadPlaybackUrl,
  getTrackLikeKey,
  inferAudioExtension,
  isMusicDownloadItem,
  libraryItemToCandidate,
  shouldRetryDownloadWithFallback,
  shouldTryCandidateFallback,
  trackToLibraryItem,
  triggerStoredDownloadFile,
} from "@/components/studio/music/music-player-helpers";
import type {
  StudioMusicDownload,
  StudioMusicDownloadProgress,
  StudioMusicLibraryItem,
  StudioMusicPlaylist,
  StudioMusicPlaylistItem,
  StudioMusicPluginProvider,
  StudioMusicSearchCandidate,
  StudioMusicTrack,
  StudioPrepareMusicDownloadInput,
  StudioPrepareMusicDownloadResult,
} from "@/components/studio/types";

type UseMusicDownloadOperationsParams = {
  candidateLyrics: Record<string, string>;
  currentTrack: StudioMusicTrack | null;
  downloadsByItemKey: Map<string, StudioMusicDownload>;
  enabledSearchProviderSet: Set<StudioMusicPluginProvider>;
  repairableDownloads: StudioMusicDownload[];
  resolvedUrls: Record<string, string>;
  safeSelectedCandidate: StudioMusicSearchCandidate | null;
  searchSourcesCount: number;
  tracks: StudioMusicTrack[];
  getCandidateFallbacks: (
    candidate: StudioMusicSearchCandidate,
  ) => StudioMusicSearchCandidate[];
  setDownloadMessage: (message: string) => void;
  setPlayError: (message: string) => void;
  setResolvedUrls: Dispatch<SetStateAction<Record<string, string>>>;
  onDeleteDownload: (download: StudioMusicDownload) => Promise<void>;
  onPrepareDownload: (
    input: StudioPrepareMusicDownloadInput,
  ) => Promise<StudioPrepareMusicDownloadResult>;
};

export function useMusicDownloadOperations({
  candidateLyrics,
  currentTrack,
  downloadsByItemKey,
  enabledSearchProviderSet,
  repairableDownloads,
  resolvedUrls,
  safeSelectedCandidate,
  searchSourcesCount,
  tracks,
  getCandidateFallbacks,
  setDownloadMessage,
  setPlayError,
  setResolvedUrls,
  onDeleteDownload,
  onPrepareDownload,
}: UseMusicDownloadOperationsParams) {
  const [downloadProgress, setDownloadProgress] =
    useState<StudioMusicDownloadProgress | null>(null);
  const [repairingDownloads, setRepairingDownloads] = useState(false);
  const [downloadingPlaylistId, setDownloadingPlaylistId] = useState("");

  function markStoredDownload(download: StudioMusicDownload) {
    setDownloadProgress({
      fileName: buildDownloadName(
        download.title,
        inferAudioExtension(download.audioUrl),
      ),
      itemKey: download.itemKey,
      phase: "complete",
      progress: 100,
      receivedBytes: 0,
      title: download.title,
      totalBytes: 0,
    });
    setDownloadMessage(getDownloadStorageMessage(download));
  }

  async function prepareAndDownload(
    item: StudioMusicLibraryItem,
    candidate?: StudioMusicSearchCandidate,
    options: {
      quiet?: boolean;
      attemptedKeys?: Set<string>;
      allowFallback?: boolean;
      downloadFile?: boolean;
    } = {},
  ): Promise<StudioPrepareMusicDownloadResult | null> {
    const attemptedKeys = new Set(options.attemptedKeys ?? []);
    const allowFallback = options.allowFallback ?? Boolean(candidate);
    const downloadFile = options.downloadFile ?? false;
    const quiet = options.quiet ?? false;

    if (candidate) {
      attemptedKeys.add(getCandidateLikeKey(candidate));
    }

    setPlayError("");
    if (!quiet) setDownloadMessage("");
    setDownloadProgress({
      fileName: buildDownloadName(
        item.title,
        inferAudioExtension(item.audioUrl),
      ),
      itemKey: item.itemKey,
      phase: "preparing",
      progress: 12,
      receivedBytes: 0,
      title: item.title,
      totalBytes: 0,
    });

    try {
      if (!quiet) setDownloadMessage(`Saving to R2: ${item.title}`);
      const result = await onPrepareDownload({
        ...item,
        candidate,
      });
      const playbackUrl =
        getStoredDownloadPlaybackUrl(result.download) ||
        result.download.audioUrl;

      if (item.itemKind === "track" && item.trackId) {
        setResolvedUrls((current) => ({
          ...current,
          [item.trackId!]: playbackUrl,
        }));
      } else {
        setResolvedUrls((current) => ({
          ...current,
          [item.itemKey]: playbackUrl,
        }));
      }

      markStoredDownload(result.download);

      if (downloadFile) {
        triggerStoredDownloadFile(result.download);
      }

      if (result.warnings.length > 0) {
        setDownloadMessage(
          `${getDownloadStorageMessage(result.download)}. ${result.warnings.join(" ")}`,
        );
      }

      if (
        candidate &&
        allowFallback &&
        shouldRetryDownloadWithFallback(result)
      ) {
        const fallback = getCandidateFallbacks(candidate).find(
          (cand) => !attemptedKeys.has(getCandidateLikeKey(cand)),
        );

        if (fallback) {
          const fallbackKey = getCandidateLikeKey(fallback);
          const storedFallback = downloadsByItemKey.get(fallbackKey);

          if (storedFallback && canUseStoredDownload(storedFallback)) {
            setDownloadMessage(
              `当前源未完整写入 R2，已切换到 ${
                pluginProviderLabels[fallback.source]
              } 的云端版本。`,
            );
            markStoredDownload(storedFallback);
            if (downloadFile) {
              triggerStoredDownloadFile(storedFallback);
            }
            return {
              download: storedFallback,
              warnings: [],
            } satisfies StudioPrepareMusicDownloadResult;
          }

          setDownloadMessage(
            `当前源未完整写入 R2，正在尝试 ${
              pluginProviderLabels[fallback.source]
            }：${fallback.title}`,
          );
          return await prepareAndDownload(
            candidateToLibraryItem(
              fallback,
              resolvedUrls[fallbackKey] ?? "",
              candidateLyrics[fallbackKey] ?? "",
            ),
            fallback,
            {
              allowFallback,
              attemptedKeys,
              downloadFile,
              quiet,
            },
          );
        }
      }

      return result;
    } catch (error) {
      if (candidate && allowFallback && shouldTryCandidateFallback(error)) {
        const fallback = getCandidateFallbacks(candidate).find(
          (cand) => !attemptedKeys.has(getCandidateLikeKey(cand)),
        );

        if (fallback) {
          const fallbackKey = getCandidateLikeKey(fallback);
          setDownloadMessage(
            `保存失败，正在切换到 ${
              pluginProviderLabels[fallback.source]
            }：${fallback.title}`,
          );
          return await prepareAndDownload(
            candidateToLibraryItem(
              fallback,
              resolvedUrls[fallbackKey] ?? "",
              candidateLyrics[fallbackKey] ?? "",
            ),
            fallback,
            {
              allowFallback,
              attemptedKeys,
              downloadFile,
              quiet,
            },
          );
        }
      }

      setDownloadProgress((current) =>
        current ? { ...current, phase: "error" } : null,
      );
      setDownloadMessage(
        error instanceof Error ? error.message : "下载前解析音源失败。",
      );
      return null;
    }
  }

  async function downloadTrack(track: StudioMusicTrack) {
    const storedDownload = downloadsByItemKey.get(getTrackLikeKey(track));
    if (storedDownload && canUseStoredDownload(storedDownload)) {
      markStoredDownload(storedDownload);
      triggerStoredDownloadFile(storedDownload);
      return;
    }

    await prepareAndDownload(
      trackToLibraryItem(track, resolvedUrls[track.id] ?? track.audioUrl),
      undefined,
      { downloadFile: true },
    );
  }

  async function downloadCandidate(candidate: StudioMusicSearchCandidate) {
    if (
      searchSourcesCount > 0 &&
      !enabledSearchProviderSet.has(candidate.source)
    ) {
      setPlayError("这个远程搜索源已停用，请重新搜索或启用对应音源。");
      return;
    }

    const cacheKey = getCandidateLikeKey(candidate);
    const storedDownload = downloadsByItemKey.get(cacheKey);

    if (storedDownload && canUseStoredDownload(storedDownload)) {
      markStoredDownload(storedDownload);
      triggerStoredDownloadFile(storedDownload);
      return;
    }

    await prepareAndDownload(
      candidateToLibraryItem(
        candidate,
        resolvedUrls[cacheKey] ?? "",
        candidateLyrics[cacheKey] ?? "",
      ),
      candidate,
      { downloadFile: true },
    );
  }

  function downloadCurrent() {
    if (safeSelectedCandidate) {
      void downloadCandidate(safeSelectedCandidate);
      return;
    }
    if (currentTrack) {
      void downloadTrack(currentTrack);
      return;
    }
    setDownloadMessage("先选择一首音乐。");
  }

  async function downloadLibraryItem(item: StudioMusicLibraryItem) {
    if (isMusicDownloadItem(item)) {
      setPlayError("");
      setDownloadMessage("");
      try {
        if (canUseStoredDownload(item)) {
          markStoredDownload(item);
          triggerStoredDownloadFile(item);
        } else {
          await prepareAndDownload(
            item,
            libraryItemToCandidate(item) ?? undefined,
            { downloadFile: true },
          );
        }
      } catch (error) {
        setDownloadProgress((current) =>
          current ? { ...current, phase: "error" } : null,
        );
        setDownloadMessage(
          error instanceof Error ? error.message : "下载记录读取失败。",
        );
      }
      return;
    }

    const matchedTrack = item.trackId
      ? tracks.find((track) => track.id === item.trackId)
      : null;

    if (matchedTrack) {
      void downloadTrack(matchedTrack);
      return;
    }

    const candidate = libraryItemToCandidate(item);
    if (candidate) {
      await prepareAndDownload(item, candidate, { downloadFile: true });
      return;
    }

    await prepareAndDownload(item, undefined, { downloadFile: true });
  }

  async function repairDownloadLibrary() {
    if (repairableDownloads.length === 0) {
      setDownloadMessage("下载库状态正常，没有需要补传的记录。");
      return;
    }

    setPlayError("");
    setDownloadMessage(`准备修复 ${repairableDownloads.length} 条下载记录...`);
    setRepairingDownloads(true);

    let repaired = 0;
    let failed = 0;

    try {
      for (const download of repairableDownloads) {
        setDownloadMessage(
          `正在修复下载记录 ${repaired + failed + 1}/${
            repairableDownloads.length
          }：${download.title}`,
        );
        try {
          const result = await prepareAndDownload(
            download,
            libraryItemToCandidate(download) ?? undefined,
            { quiet: true },
          );
          if (result?.download.storageStatus === "ready") {
            repaired += 1;
          } else {
            failed += 1;
          }
        } catch {
          failed += 1;
        }
      }

      setDownloadMessage(
        failed > 0
          ? `下载库修复完成：${repaired} 条已补传到 R2，${failed} 条仍需检查。`
          : `下载库修复完成：${repaired} 条已补传到 R2。`,
      );
    } finally {
      setRepairingDownloads(false);
    }
  }

  async function downloadPlaylistToR2(playlist: StudioMusicPlaylist) {
    if (playlist.items.length === 0) {
      setDownloadMessage("这个歌单还没有歌曲。");
      return;
    }

    setPlayError("");
    setDownloadMessage(`准备补存歌单：${playlist.name}`);
    setDownloadingPlaylistId(playlist.id);

    let ready = 0;
    let failed = 0;

    try {
      for (const item of playlist.items) {
        const storedDownload = downloadsByItemKey.get(item.itemKey);
        if (storedDownload?.storageStatus === "ready") {
          ready += 1;
          continue;
        }

        setDownloadMessage(
          `正在补存歌单 ${playlist.name}：${ready + failed + 1}/${
            playlist.items.length
          } ${item.title}`,
        );
        const result = await prepareAndDownload(
          item,
          libraryItemToCandidate(item) ?? undefined,
          { quiet: true },
        );
        if (result?.download.storageStatus === "ready") {
          ready += 1;
        } else {
          failed += 1;
        }
      }

      setDownloadMessage(
        failed > 0
          ? `歌单补存完成：${ready} 首已在 R2，${failed} 首仍需检查。`
          : `歌单补存完成：${ready} 首已在 R2。`,
      );
    } finally {
      setDownloadingPlaylistId("");
    }
  }

  async function downloadPlaylistItemsToR2(
    playlist: StudioMusicPlaylist,
    items: StudioMusicPlaylistItem[],
  ) {
    if (items.length === 0) {
      setDownloadMessage("这个歌单还没有可补存的歌曲。");
      return;
    }

    setPlayError("");
    setDownloadMessage(`准备补存 ${items.length} 首歌单歌曲到 R2`);
    setDownloadingPlaylistId(playlist.id);

    let ready = 0;
    let failed = 0;

    try {
      for (const item of items) {
        const storedDownload = downloadsByItemKey.get(item.itemKey);
        if (storedDownload?.storageStatus === "ready") {
          ready += 1;
          continue;
        }

        setDownloadMessage(
          `正在补存歌单 ${playlist.name}：${ready + failed + 1}/${
            items.length
          } ${item.title}`,
        );
        const result = await prepareAndDownload(
          item,
          libraryItemToCandidate(item) ?? undefined,
          { quiet: true },
        );
        if (result?.download.storageStatus === "ready") {
          ready += 1;
        } else {
          failed += 1;
        }
      }

      setDownloadMessage(
        failed > 0
          ? `歌单批量补存完成：${ready} 首已在 R2，${failed} 首仍需检查。`
          : `歌单批量补存完成：${ready} 首已在 R2。`,
      );
    } finally {
      setDownloadingPlaylistId("");
    }
  }

  async function deleteDownloadRecord(download: StudioMusicDownload) {
    setPlayError("");
    setDownloadMessage("");
    try {
      await onDeleteDownload(download);
      setDownloadMessage(`已删除下载记录：${download.title}`);
      setDownloadProgress((current) =>
        current?.itemKey === download.itemKey ? null : current,
      );
    } catch (error) {
      setDownloadMessage(
        error instanceof Error ? error.message : "删除下载记录失败。",
      );
    }
  }

  function renderDownloadProgress() {
    if (!downloadProgress) return null;

    const phaseLabel =
      downloadProgress.phase === "preparing"
        ? "Saving to R2"
        : downloadProgress.phase === "complete"
          ? "Resolving source and writing to R2"
          : downloadProgress.phase === "error"
            ? "Check the error message"
            : "Processing";
    const sizeLabel =
      downloadProgress.phase === "complete"
        ? "Stored in cloud"
        : downloadProgress.phase === "preparing"
          ? "解析并写入 R2"
          : downloadProgress.phase === "error"
            ? "请查看错误提示"
            : "正在处理";

    return (
      <motion.div
        animate={{ opacity: 1, y: 0 }}
        className="mt-4 rounded-2xl border border-emerald-200/70 bg-white/70 p-4 shadow-lg shadow-emerald-900/5 backdrop-blur-xl dark:border-emerald-300/15 dark:bg-emerald-300/10"
        exit={{ opacity: 0, y: -8 }}
        initial={{ opacity: 0, y: 8 }}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-black uppercase text-emerald-500">
              {phaseLabel}
            </p>
            <p className="mt-1 truncate text-sm font-black text-slate-950 dark:text-white">
              {downloadProgress.title}
            </p>
          </div>
          <p className="text-xs font-bold text-slate-500 dark:text-slate-300">
            {sizeLabel}
          </p>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
          <motion.div
            animate={{ width: `${downloadProgress.progress}%` }}
            className="h-full rounded-full bg-emerald-400"
            transition={{ duration: 0.25, ease: "easeOut" }}
          />
        </div>
      </motion.div>
    );
  }

  return {
    deleteDownloadRecord,
    downloadCandidate,
    downloadCurrent,
    downloadingPlaylistId,
    downloadLibraryItem,
    downloadPlaylistItemsToR2,
    downloadPlaylistToR2,
    downloadTrack,
    renderDownloadProgress,
    repairDownloadLibrary,
    repairingDownloads,
  };
}
