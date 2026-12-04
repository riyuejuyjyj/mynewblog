"use client";

import { useMemo, useState } from "react";

import { getSearchSourceHealthScore } from "@/components/studio/music/music-player-helpers";
import type {
  StudioMusicSearchSource,
  StudioMusicSearchSourceTestResult,
  StudioMusicSourceVersionStatus,
} from "@/components/studio/types";

type UseMusicSourceOperationsParams = {
  searchSources: StudioMusicSearchSource[];
  setDownloadMessage: (message: string) => void;
  setPlayError: (message: string) => void;
  onCheckChangqingVersion: () => Promise<StudioMusicSourceVersionStatus>;
  onImportChangqingSource: () => Promise<void>;
  onImportDefaultSearchSources: () => Promise<void>;
  onTestSearchSource: (
    source: StudioMusicSearchSource,
    keyword: string,
  ) => Promise<StudioMusicSearchSourceTestResult>;
  onUpdateChangqingSource: (sourceCode: string) => Promise<void>;
  onUpdateSearchSource: (
    source: StudioMusicSearchSource,
    patch: Partial<
      Pick<
        StudioMusicSearchSource,
        "enabled" | "name" | "sortOrder" | "url" | "version"
      >
    >,
  ) => Promise<void>;
};

export function useMusicSourceOperations({
  searchSources,
  setDownloadMessage,
  setPlayError,
  onCheckChangqingVersion,
  onImportChangqingSource,
  onImportDefaultSearchSources,
  onTestSearchSource,
  onUpdateChangqingSource,
  onUpdateSearchSource,
}: UseMusicSourceOperationsParams) {
  const [sourceUpdateCode, setSourceUpdateCode] = useState("");
  const [sourceTestKeyword, setSourceTestKeyword] = useState("晴天");
  const [sourceTestResults, setSourceTestResults] = useState<
    Record<string, StudioMusicSearchSourceTestResult>
  >({});
  const [testingSourceId, setTestingSourceId] = useState("");
  const [testingBatch, setTestingBatch] = useState(false);

  const sourceTestSummary = useMemo(() => {
    const results = Object.values(sourceTestResults);
    return {
      lyricReady: results.filter((result) => result.resolve?.lyricOk).length,
      playable: results.filter((result) => result.resolve?.audioOk).length,
      searchable: results.filter((result) => result.total > 0).length,
      total: results.length,
    };
  }, [sourceTestResults]);

  const persistedSearchSourceSummary = useMemo(
    () => ({
      lyricReady: searchSources.filter((source) => source.lastTestLyric).length,
      playable: searchSources.filter((source) => source.lastTestPlayable)
        .length,
      searchable: searchSources.filter((source) => source.lastTestSearchable)
        .length,
      tested: searchSources.filter((source) => source.lastTestedAt).length,
      total: searchSources.length,
    }),
    [searchSources],
  );

  async function importChangqingSource() {
    setPlayError("");
    setDownloadMessage("");
    try {
      await onImportChangqingSource();
      setDownloadMessage("长青音源已导入 PG，并会优先用于平台 ID 解析。");
    } catch (error) {
      setPlayError(
        error instanceof Error ? error.message : "长青音源导入失败。",
      );
    }
  }

  async function checkChangqingVersion() {
    setPlayError("");
    setDownloadMessage("");
    try {
      const status = await onCheckChangqingVersion();
      const message = status.error
        ? `长青源远端检查失败：${status.error}`
        : status.updateAvailable
          ? `长青源有更新：本地 ${status.localVersion || "未导入"} / 远端 ${status.remoteVersion}`
          : `长青源已是最新：${status.localVersion || status.remoteVersion || "未知版本"}`;
      setDownloadMessage(message);
    } catch (error) {
      setPlayError(
        error instanceof Error ? error.message : "长青源版本检查失败。",
      );
    }
  }

  async function updateChangqingSource() {
    setPlayError("");
    setDownloadMessage("");
    try {
      await onUpdateChangqingSource(sourceUpdateCode);
      setSourceUpdateCode("");
      setDownloadMessage("长青源已写入 PG，后续解析会使用新版脚本。");
    } catch (error) {
      setPlayError(
        error instanceof Error ? error.message : "长青源更新写入失败。",
      );
    }
  }

  async function importDefaultSearchSources() {
    setPlayError("");
    setDownloadMessage("");
    try {
      await onImportDefaultSearchSources();
      setDownloadMessage("远程搜索源已同步到 PG。");
    } catch (error) {
      setPlayError(
        error instanceof Error ? error.message : "远程搜索源同步失败。",
      );
    }
  }

  async function updateSearchSource(
    source: StudioMusicSearchSource,
    patch: Partial<
      Pick<
        StudioMusicSearchSource,
        "enabled" | "name" | "sortOrder" | "url" | "version"
      >
    >,
  ) {
    setPlayError("");
    setDownloadMessage("");
    try {
      await onUpdateSearchSource(source, patch);
      setDownloadMessage(`已更新搜索源：${source.name}`);
    } catch (error) {
      setPlayError(
        error instanceof Error ? error.message : "远程搜索源更新失败。",
      );
    }
  }

  async function testSearchSource(source: StudioMusicSearchSource) {
    const keyword = sourceTestKeyword.trim() || "晴天";
    setPlayError("");
    setDownloadMessage("");
    setTestingSourceId(source.id);

    try {
      const result = await onTestSearchSource(source, keyword);
      setSourceTestResults((current) => ({
        ...current,
        [source.id]: result,
      }));
      setDownloadMessage(
        result.ok
          ? `${source.name} 测试完成：${result.total} 条结果`
          : `${source.name} 测试失败：${result.error}`,
      );
    } catch (error) {
      setPlayError(
        error instanceof Error ? error.message : "远程搜索源测试失败。",
      );
    } finally {
      setTestingSourceId("");
    }
  }

  async function testSearchSourcesBatch(onlyEnabled: boolean) {
    const targets = onlyEnabled
      ? searchSources.filter((source) => source.enabled)
      : searchSources;
    const keyword = sourceTestKeyword.trim() || "晴天";

    if (targets.length === 0) {
      setDownloadMessage(onlyEnabled ? "没有已启用的搜索源。" : "还没有搜索源。");
      return;
    }

    setPlayError("");
    setDownloadMessage(`正在测试 ${targets.length} 个搜索源...`);
    setTestingBatch(true);

    try {
      const results: StudioMusicSearchSourceTestResult[] = [];
      for (const source of targets) {
        setTestingSourceId(source.id);
        const result = await onTestSearchSource(source, keyword);
        results.push(result);
        setSourceTestResults((current) => ({
          ...current,
          [source.id]: result,
        }));
      }

      const searchable = results.filter((result) => result.total > 0).length;
      const playable = results.filter((result) => result.resolve?.audioOk).length;
      const lyricReady = results.filter(
        (result) => result.resolve?.lyricOk,
      ).length;

      setDownloadMessage(
        `批量测试完成：${searchable}/${results.length} 可搜索，${playable}/${results.length} 可播放，${lyricReady}/${results.length} 有歌词。`,
      );
    } catch (error) {
      setPlayError(
        error instanceof Error ? error.message : "批量测试搜索源失败。",
      );
    } finally {
      setTestingSourceId("");
      setTestingBatch(false);
    }
  }

  async function disableFailedSearchSources() {
    const failedSourceIds = new Set(
      Object.values(sourceTestResults)
        .filter((result) => result.total === 0 || !result.resolve?.audioOk)
        .map((result) => result.sourceId),
    );
    const targets = searchSources.filter(
      (source) => source.enabled && failedSourceIds.has(source.id),
    );

    if (targets.length === 0) {
      setDownloadMessage("没有需要停用的异常搜索源。");
      return;
    }

    setPlayError("");
    setDownloadMessage(`正在停用 ${targets.length} 个异常搜索源...`);

    try {
      for (const source of targets) {
        await onUpdateSearchSource(source, { enabled: false });
      }
      setDownloadMessage(`已停用 ${targets.length} 个异常搜索源。`);
    } catch (error) {
      setPlayError(
        error instanceof Error ? error.message : "停用异常搜索源失败。",
      );
    }
  }

  async function applyRecommendedSearchSourceOrder() {
    const scoredSources = [...searchSources].sort((left, right) => {
      const scoreDiff =
        getSearchSourceHealthScore(right) - getSearchSourceHealthScore(left);
      if (scoreDiff !== 0) return scoreDiff;
      return left.sortOrder - right.sortOrder;
    });

    if (scoredSources.length === 0) {
      setDownloadMessage("还没有搜索源可以排序。");
      return;
    }

    setPlayError("");
    setDownloadMessage("正在按最近体检结果重排搜索源...");

    try {
      for (const [index, source] of scoredSources.entries()) {
        if (source.sortOrder !== index) {
          await onUpdateSearchSource(source, { sortOrder: index });
        }
      }
      setDownloadMessage("已按最近体检结果推荐排序。");
    } catch (error) {
      setPlayError(
        error instanceof Error ? error.message : "推荐排序失败。",
      );
    }
  }

  return {
    applyRecommendedSearchSourceOrder,
    checkChangqingVersion,
    disableFailedSearchSources,
    importChangqingSource,
    importDefaultSearchSources,
    persistedSearchSourceSummary,
    sourceTestKeyword,
    sourceTestResults,
    sourceTestSummary,
    sourceUpdateCode,
    testingBatch,
    testingSourceId,
    setSourceTestKeyword,
    setSourceUpdateCode,
    testSearchSource,
    testSearchSourcesBatch,
    updateChangqingSource,
    updateSearchSource,
  };
}
