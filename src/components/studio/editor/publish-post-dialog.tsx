"use client";

/* eslint-disable @next/next/no-img-element */

import { ImageUp, Send, X } from "lucide-react";
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";

import { slugify } from "@/components/studio/studio-utils";
import type { StudioPostForm, UploadFolder } from "@/components/studio/types";
import { Button } from "@/components/ui/button";
import {
  isSupportedMediaReference,
  resolveStorageObjectUrl,
} from "@/lib/storage-object-url";
import { cn } from "@/lib/utils";

export type PublishDraft = Pick<
  StudioPostForm,
  | "category"
  | "coverImage"
  | "excerpt"
  | "featured"
  | "mood"
  | "readingMinutes"
  | "slug"
  | "tagsText"
>;

type PublishPostDialogProps = {
  draft: PublishDraft;
  formContent: string;
  formTitle: string;
  isSaving: boolean;
  open: boolean;
  onChangeCoverInForm: (coverImage: string) => void;
  onChangeDraft: (updater: (current: PublishDraft) => PublishDraft) => void;
  onClose: () => void;
  onConfirmPublish: (normalizedSlug: string) => Promise<void>;
  onUploadImage: (file: File, folder: UploadFolder) => Promise<string | null>;
  onUploadingCoverChange: (uploading: boolean) => void;
  uploadingCover: boolean;
};

export function PublishPostDialog({
  draft,
  formContent,
  formTitle,
  isSaving,
  open,
  onChangeCoverInForm,
  onChangeDraft,
  onClose,
  onConfirmPublish,
  onUploadImage,
  onUploadingCoverChange,
  uploadingCover,
}: PublishPostDialogProps) {
  const coverInputRef = useRef<HTMLInputElement>(null);
  const coverPreviewUrlRef = useRef<string | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);

  function replaceCoverPreviewUrl(value: string | null) {
    if (coverPreviewUrlRef.current) {
      URL.revokeObjectURL(coverPreviewUrlRef.current);
    }
    coverPreviewUrlRef.current = value;
    setCoverPreviewUrl(value);
  }

  useEffect(
    () => () => {
      if (coverPreviewUrlRef.current) {
        URL.revokeObjectURL(coverPreviewUrlRef.current);
      }
    },
    [],
  );

  const coverReference = draft.coverImage.trim();
  const coverReferenceSupported = isSupportedMediaReference(coverReference);
  const coverPreviewSrc =
    coverPreviewUrl ??
    (coverReferenceSupported ? resolveStorageObjectUrl(coverReference) : "");
  const coverReferenceLabel = coverReference
    ? coverReferenceSupported
      ? coverReference.startsWith("/api/storage/object") ||
        /^(attachments|covers|gallery|music)\//.test(coverReference)
        ? "后台代理/R2 对象引用"
        : "公网或临时图片地址"
      : "封面引用不可用"
    : "还没有封面";

  const publishValidation = useMemo(() => {
    const normalizedSlug = slugify(draft.slug || formTitle);
    const readingMinutes = Number(draft.readingMinutes);
    const coverImage = draft.coverImage.trim();
    const issues = [
      formTitle.trim() ? "" : "需要文章标题",
      normalizedSlug ? "" : "需要可发布的 slug",
      formContent.trim() ? "" : "正文还没有内容",
      draft.excerpt.trim() ? "" : "需要摘要",
      draft.category.trim() ? "" : "需要分类",
      coverImage ? "" : "需要封面图片",
      coverImage && !isSupportedMediaReference(coverImage)
        ? "封面图片地址不可用"
        : "",
      Number.isFinite(readingMinutes) &&
      readingMinutes >= 1 &&
      readingMinutes <= 120
        ? ""
        : "阅读时间需在 1-120 分钟之间",
    ].filter(Boolean);

    return {
      canPublish: issues.length === 0 && !uploadingCover,
      issues,
      normalizedSlug,
    };
  }, [draft, formContent, formTitle, uploadingCover]);

  async function handleCoverUpload(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    onUploadingCoverChange(true);
    replaceCoverPreviewUrl(URL.createObjectURL(file));

    try {
      const url = await onUploadImage(file, "covers");
      replaceCoverPreviewUrl(null);
      if (url) {
        onChangeDraft((current) => ({ ...current, coverImage: url }));
        onChangeCoverInForm(url);
      }
    } catch {
      replaceCoverPreviewUrl(null);
    } finally {
      onUploadingCoverChange(false);
      input.value = "";
    }
  }

  function handleClose() {
    replaceCoverPreviewUrl(null);
    onClose();
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-slate-950/45 px-4 py-8 backdrop-blur-xl">
      <div className="studio-panel max-h-[92vh] w-full max-w-3xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/35 px-5 py-4 dark:border-white/10">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-coral-700 dark:text-coral-200">
              Publish
            </p>
            <h2 className="mt-1 text-2xl font-black tracking-[0]">发布信息</h2>
          </div>
          <button
            type="button"
            title="关闭"
            onClick={handleClose}
            className="grid size-10 place-items-center rounded-full bg-white/35 text-slate-600 transition hover:bg-white/60 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/20"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="max-h-[calc(92vh-148px)] overflow-y-auto p-5">
          <div
            className={cn(
              "mb-4 rounded-2xl px-4 py-3 text-sm font-bold",
              publishValidation.canPublish
                ? "bg-emerald-100 text-emerald-950 dark:bg-emerald-400/15 dark:text-emerald-100"
                : "bg-coral-100 text-coral-950 dark:bg-coral-400/15 dark:text-coral-100",
            )}
          >
            {publishValidation.canPublish
              ? "发布信息已完整。"
              : publishValidation.issues[0]}
          </div>

          <div className="grid gap-5 lg:grid-cols-[1fr_260px]">
            <div className="space-y-4">
              <label className="studio-label block">
                Slug
                <input
                  value={draft.slug}
                  onChange={(event) =>
                    onChangeDraft((current) => ({
                      ...current,
                      slug: slugify(event.target.value),
                    }))
                  }
                  required
                  className="studio-input mt-2"
                />
                {publishValidation.normalizedSlug ? (
                  <p className="mt-2 text-xs font-bold text-slate-500 dark:text-slate-300">
                    /{publishValidation.normalizedSlug}
                  </p>
                ) : null}
              </label>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="studio-label block">
                  Category
                  <input
                    value={draft.category}
                    onChange={(event) =>
                      onChangeDraft((current) => ({
                        ...current,
                        category: event.target.value,
                      }))
                    }
                    required
                    className="studio-input mt-2"
                  />
                </label>
                <label className="studio-label block">
                  Mood
                  <input
                    value={draft.mood}
                    onChange={(event) =>
                      onChangeDraft((current) => ({
                        ...current,
                        mood: event.target.value,
                      }))
                    }
                    required
                    className="studio-input mt-2"
                  />
                </label>
              </div>

              <label className="studio-label block">
                Tags
                <input
                  value={draft.tagsText}
                  onChange={(event) =>
                    onChangeDraft((current) => ({
                      ...current,
                      tagsText: event.target.value,
                    }))
                  }
                  className="studio-input mt-2"
                  placeholder="Next.js, Blog, Notes"
                />
              </label>

              <label className="studio-label block">
                Excerpt
                <textarea
                  value={draft.excerpt}
                  onChange={(event) =>
                    onChangeDraft((current) => ({
                      ...current,
                      excerpt: event.target.value,
                    }))
                  }
                  required
                  rows={5}
                  className="studio-input mt-2 resize-none leading-6"
                />
              </label>

              <label className="studio-label block">
                Reading minutes
                <input
                  value={draft.readingMinutes}
                  onChange={(event) =>
                    onChangeDraft((current) => ({
                      ...current,
                      readingMinutes: Number(event.target.value),
                    }))
                  }
                  min={1}
                  max={120}
                  type="number"
                  className="studio-input mt-2"
                />
              </label>
            </div>

            <div className="space-y-4">
              <div>
                <label className="studio-label">Cover image</label>
                <input
                  ref={coverInputRef}
                  accept="image/*"
                  className="hidden"
                  type="file"
                  onChange={handleCoverUpload}
                />
                <div className="mt-3 aspect-video overflow-hidden rounded-3xl border border-white/45 bg-slate-950/5 dark:border-white/10 dark:bg-white/10">
                  {coverPreviewSrc ? (
                    <img
                      src={coverPreviewSrc}
                      alt=""
                      className="size-full object-cover"
                    />
                  ) : (
                    <div className="grid size-full place-items-center text-sm font-bold text-slate-400">
                      No cover
                    </div>
                  )}
                </div>
                <input
                  value={draft.coverImage}
                  onChange={(event) =>
                    onChangeDraft((current) => ({
                      ...current,
                      coverImage: event.target.value,
                    }))
                  }
                  required
                  type="text"
                  className="studio-input mt-3"
                  placeholder={
                    uploadingCover ? "封面上传中，完成后会自动写入 URL" : undefined
                  }
                />
                <p
                  className={cn(
                    "mt-2 rounded-2xl px-4 py-3 text-xs font-bold",
                    coverReference && !coverReferenceSupported
                      ? "bg-coral-100 text-coral-950 dark:bg-coral-400/15 dark:text-coral-100"
                      : "bg-white/45 text-slate-500 dark:bg-white/10 dark:text-slate-300",
                  )}
                >
                  {coverReferenceLabel}
                </p>
                {uploadingCover ? (
                  <p className="mt-2 rounded-2xl bg-white/45 px-4 py-3 text-xs font-bold text-slate-500 dark:bg-white/10 dark:text-slate-300">
                    已先显示本地预览，正在上传到 R2...
                  </p>
                ) : null}
                <Button
                  type="button"
                  variant="glass"
                  className="mt-3 w-full"
                  disabled={uploadingCover}
                  onClick={() => coverInputRef.current?.click()}
                >
                  <ImageUp className="size-4" />
                  {uploadingCover ? "封面上传中..." : "上传封面到 R2"}
                </Button>
              </div>

              <label className="flex items-center justify-between rounded-2xl border border-white/45 bg-white/35 px-4 py-3 text-sm font-black dark:border-white/10 dark:bg-white/10">
                设为精选
                <input
                  type="checkbox"
                  checked={draft.featured}
                  onChange={(event) =>
                    onChangeDraft((current) => ({
                      ...current,
                      featured: event.target.checked,
                    }))
                  }
                />
              </label>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-white/35 px-5 py-4 dark:border-white/10">
          <Button type="button" variant="glass" onClick={handleClose}>
            取消
          </Button>
          <Button
            type="button"
            disabled={
              isSaving || uploadingCover || !publishValidation.canPublish
            }
            onClick={() => {
              void onConfirmPublish(publishValidation.normalizedSlug).then(() =>
                handleClose(),
              );
            }}
          >
            <Send className="size-4" />
            {isSaving ? "发布中..." : "确认发布"}
          </Button>
        </div>
      </div>
    </div>
  );
}
