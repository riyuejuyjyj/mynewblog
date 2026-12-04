"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  AUTO_SAVE_DELAY_MS,
  createAutoSaveSnapshot,
  CURRENT_DOC_ID,
  formatAutoSaveTime,
  hasAutoSavePayload,
} from "@/components/studio/editor/editor-helpers";
import type { StudioPostForm } from "@/components/studio/types";

export type AutoSaveStatus = "idle" | "pending" | "saving" | "saved" | "error";

type UseEditorAutoSaveParams = {
  activeLocalDocId: string;
  form: StudioPostForm;
  isDeleting: boolean;
  isSaving: boolean;
  onSave: (patch?: Partial<StudioPostForm>) => Promise<void>;
  paused: boolean;
};

export function useEditorAutoSave({
  activeLocalDocId,
  form,
  isDeleting,
  isSaving,
  onSave,
  paused,
}: UseEditorAutoSaveParams) {
  const onSaveRef = useRef(onSave);
  const latestFormRef = useRef(form);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSaveInFlightRef = useRef(false);
  const lastAutoSavedSnapshotRef = useRef(createAutoSaveSnapshot(form));

  const [autoSaveStatus, setAutoSaveStatus] = useState<AutoSaveStatus>("idle");
  const [autoSaveError, setAutoSaveError] = useState("");
  const [autoSavedAt, setAutoSavedAt] = useState<Date | null>(null);
  const [autoSaveRevision, setAutoSaveRevision] = useState(0);

  const selectedPostId = form.id ?? "";
  const autoSaveSnapshot = useMemo(() => createAutoSaveSnapshot(form), [form]);

  const autoSaveLabel = useMemo(() => {
    if (activeLocalDocId !== CURRENT_DOC_ID) {
      return "";
    }
    if (autoSaveStatus === "pending") {
      return "等待自动保存";
    }
    if (autoSaveStatus === "saving") {
      return "自动保存中";
    }
    if (autoSaveStatus === "saved") {
      const timeLabel = formatAutoSaveTime(autoSavedAt);
      return timeLabel ? `已自动保存 ${timeLabel}` : "已自动保存";
    }
    if (autoSaveStatus === "error") {
      return autoSaveError ? `自动保存失败：${autoSaveError}` : "自动保存失败";
    }
    return hasAutoSavePayload(form) ? "自动保存已开启" : "";
  }, [activeLocalDocId, autoSaveError, autoSaveStatus, autoSavedAt, form]);

  useEffect(() => {
    latestFormRef.current = form;
  }, [form]);

  useEffect(() => {
    onSaveRef.current = onSave;
  }, [onSave]);

  useEffect(() => {
    lastAutoSavedSnapshotRef.current = createAutoSaveSnapshot(
      latestFormRef.current,
    );
    const resetTimer = setTimeout(() => {
      setAutoSaveStatus("idle");
      setAutoSaveError("");
      setAutoSavedAt(null);
    }, 0);

    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }

    return () => {
      clearTimeout(resetTimer);
    };
  }, [activeLocalDocId, selectedPostId]);

  useEffect(() => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }

    const canAutoSave =
      activeLocalDocId === CURRENT_DOC_ID && !paused && !isDeleting;

    if (!canAutoSave || !hasAutoSavePayload(form)) {
      return;
    }

    if (autoSaveSnapshot === lastAutoSavedSnapshotRef.current) {
      return;
    }

    const pendingTimer = setTimeout(() => {
      setAutoSaveStatus("pending");
      setAutoSaveError("");
    }, 0);

    if (isSaving || autoSaveInFlightRef.current) {
      return () => clearTimeout(pendingTimer);
    }

    autoSaveTimerRef.current = setTimeout(() => {
      const snapshotAtStart = createAutoSaveSnapshot(form);

      if (
        snapshotAtStart === lastAutoSavedSnapshotRef.current ||
        !hasAutoSavePayload(form)
      ) {
        return;
      }

      autoSaveInFlightRef.current = true;
      setAutoSaveStatus("saving");
      let saveSucceeded = false;

      void onSaveRef
        .current()
        .then(() => {
          saveSucceeded = true;
          lastAutoSavedSnapshotRef.current = snapshotAtStart;
          setAutoSavedAt(new Date());
          setAutoSaveStatus("saved");
          setAutoSaveError("");
        })
        .catch((error: unknown) => {
          setAutoSaveStatus("error");
          setAutoSaveError(
            error instanceof Error ? error.message : "请稍后手动保存",
          );
        })
        .finally(() => {
          autoSaveInFlightRef.current = false;
          const latestSnapshot = createAutoSaveSnapshot(latestFormRef.current);
          if (
            saveSucceeded &&
            latestSnapshot !== lastAutoSavedSnapshotRef.current &&
            hasAutoSavePayload(latestFormRef.current)
          ) {
            setAutoSaveRevision((current) => current + 1);
          }
        });
    }, AUTO_SAVE_DELAY_MS);

    return () => {
      clearTimeout(pendingTimer);
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [
    activeLocalDocId,
    autoSaveRevision,
    autoSaveSnapshot,
    form,
    isDeleting,
    isSaving,
    paused,
  ]);

  useEffect(() => {
    const shouldWarnBeforeUnload =
      activeLocalDocId === CURRENT_DOC_ID &&
      hasAutoSavePayload(form) &&
      autoSaveSnapshot !== lastAutoSavedSnapshotRef.current;

    if (!shouldWarnBeforeUnload) {
      return;
    }

    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [activeLocalDocId, autoSaveSnapshot, form]);

  useEffect(
    () => () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    },
    [],
  );

  const markManuallySaved = useCallback((nextForm: StudioPostForm) => {
    lastAutoSavedSnapshotRef.current = createAutoSaveSnapshot(nextForm);
    setAutoSavedAt(new Date());
    setAutoSaveStatus("saved");
    setAutoSaveError("");
  }, []);

  return {
    autoSaveLabel,
    autoSaveStatus,
    markManuallySaved,
  };
}
