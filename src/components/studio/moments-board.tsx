"use client";

import {
  Check,
  Eye,
  EyeOff,
  Feather,
  MapPin,
  Pencil,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { type FormEvent, useMemo, useState } from "react";

import { formatStudioDate } from "@/components/studio/studio-utils";
import type {
  StudioMoment,
  StudioMomentAccent,
} from "@/components/studio/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { accentThemes } from "@/config/site";
import { cn } from "@/lib/utils";

type MomentsBoardProps = {
  isDeleting: boolean;
  isLoading: boolean;
  isSaving: boolean;
  moments: StudioMoment[];
  onDelete: (id: string) => Promise<void> | void;
  onSave: (input: {
    id?: string;
    body: string;
    location: string;
    accent: StudioMomentAccent;
    published: boolean;
  }) => Promise<void>;
};

const LOCATION_PRESETS = ["窗边书桌", "午后微风", "夜间书房", "咖啡馆", "笔记本"] as const;

function normalizeAccent(value: string): StudioMomentAccent {
  if (
    value === "sakura" ||
    value === "sky" ||
    value === "wisteria" ||
    value === "mint"
  ) {
    return value;
  }
  return "sakura";
}

export function MomentsBoard({
  isDeleting,
  isLoading,
  isSaving,
  moments,
  onDelete,
  onSave,
}: MomentsBoardProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [location, setLocation] = useState("窗边书桌");
  const [accent, setAccent] = useState<StudioMomentAccent>("sakura");
  const [published, setPublished] = useState(true);
  const [filter, setFilter] = useState<"all" | "published" | "hidden">("all");
  const [deleteTarget, setDeleteTarget] = useState<StudioMoment | null>(null);
  const [errorMessage, setErrorMessage] = useState("");

  const filteredMoments = useMemo(() => {
    if (filter === "published") {
      return moments.filter((item) => item.published);
    }
    if (filter === "hidden") {
      return moments.filter((item) => !item.published);
    }
    return moments;
  }, [filter, moments]);

  function resetComposer() {
    setEditingId(null);
    setBody("");
    setLocation("窗边书桌");
    setAccent("sakura");
    setPublished(true);
    setErrorMessage("");
  }

  function startEdit(moment: StudioMoment) {
    setEditingId(moment.id);
    setBody(moment.body);
    setLocation(moment.location || "");
    setAccent(normalizeAccent(moment.accent));
    setPublished(moment.published);
    setErrorMessage("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = body.trim();
    if (!trimmed) {
      setErrorMessage("请先写下一句此刻的随笔。");
      return;
    }

    setErrorMessage("");
    try {
      await onSave({
        id: editingId ?? undefined,
        body: trimmed,
        location: location.trim(),
        accent,
        published,
      });
      resetComposer();
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "保存失败，请稍后重试。",
      );
    }
  }

  async function handleToggleVisibility(moment: StudioMoment) {
    await onSave({
      id: moment.id,
      body: moment.body,
      location: moment.location,
      accent: normalizeAccent(moment.accent),
      published: !moment.published,
    });
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[380px_minmax(0,1fr)] xl:items-start">
      {/* Left: Quick Moment Composer */}
      <section className="studio-panel p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <Badge className="gap-1.5">
              <Feather className="size-3" />
              {editingId ? "编辑随笔" : "记录此刻"}
            </Badge>
            <h2 className="mt-2.5 font-serif text-lg font-bold">
              {editingId ? "修改生活碎片" : "发布生活碎片"}
            </h2>
          </div>
          {editingId ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={resetComposer}
            >
              <X className="size-3.5" />
              取消编辑
            </Button>
          ) : null}
        </div>

        <form onSubmit={(event) => void handleSubmit(event)} className="mt-4 space-y-4">
          <div>
            <textarea
              value={body}
              onChange={(event) => setBody(event.target.value)}
              maxLength={600}
              rows={5}
              placeholder="写下不想扩展成长文、却值得留在书房窗边的一句话..."
              className="studio-input resize-none rounded-2xl p-3.5 text-sm leading-6"
            />
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
              <span>将同步展示在首页「此刻随笔」与关于页写作日历</span>
              <span className="font-mono">{body.length} / 600</span>
            </div>
          </div>

          <div className="space-y-2">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <MapPin className="size-3.5 text-accent-500" />
              地点或状态标签
            </label>
            <input
              value={location}
              onChange={(event) => setLocation(event.target.value)}
              maxLength={60}
              placeholder="例如：窗边书桌 / 午后微风"
              className="studio-input h-9 rounded-xl px-3 text-xs"
            />
            <div className="flex flex-wrap gap-1.5">
              {LOCATION_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setLocation(preset)}
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 text-[11px] transition",
                    location === preset
                      ? "border-accent-400 bg-accent-50 font-semibold text-accent-700 dark:border-accent-400/50 dark:bg-accent-500/20 dark:text-accent-200"
                      : "border-slate-200/80 bg-surface-muted/60 text-slate-500 hover:border-accent-300 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-400",
                  )}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <Sparkles className="size-3.5 text-accent-500" />
              卡片点缀色
            </span>
            <div className="grid grid-cols-2 gap-2">
              {accentThemes.map((option) => {
                const selected = accent === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setAccent(option.id)}
                    className={cn(
                      "flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-medium transition",
                      selected
                        ? "border-accent-400 bg-accent-50/80 text-accent-800 dark:border-accent-400/50 dark:bg-accent-500/18 dark:text-accent-100"
                        : "border-slate-200/75 bg-surface-muted/50 text-slate-600 hover:border-accent-200 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300",
                    )}
                  >
                    <span
                      className="size-3 shrink-0 rounded-full"
                      style={{ backgroundColor: option.swatch }}
                    />
                    <span className="truncate">{option.label}</span>
                    {selected ? <Check className="ml-auto size-3.5 text-accent-500" /> : null}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200/75 bg-surface-muted/50 px-3.5 py-2.5 text-xs dark:border-white/10 dark:bg-white/[0.03]">
            <span className="font-medium text-slate-700 dark:text-slate-200">
              公开展示到前台时间流
            </span>
            <input
              type="checkbox"
              checked={published}
              onChange={(event) => setPublished(event.target.checked)}
              className="size-4 accent-pink-500"
            />
          </label>

          {errorMessage ? (
            <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:bg-rose-500/15 dark:text-rose-200">
              {errorMessage}
            </p>
          ) : null}

          <Button type="submit" disabled={isSaving} className="w-full">
            <Send className="size-4" />
            {isSaving
              ? "正在保存..."
              : editingId
                ? "保存随笔修改"
                : "发布这条随笔"}
          </Button>
        </form>
      </section>

      {/* Right: Moments Timeline List */}
      <section className="studio-panel p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-white/8">
          <div>
            <h2 className="font-serif text-lg font-bold">已收录的生活碎片</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              共 {moments.length} 条记录 · 已公开{" "}
              {moments.filter((item) => item.published).length} 条
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            {(
              [
                ["all", "全部"],
                ["published", "已公开"],
                ["hidden", "已隐藏"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={cn(
                  "rounded-full px-3 py-1 text-xs font-semibold transition",
                  filter === key
                    ? "bg-accent-500 text-white shadow-sm"
                    : "bg-surface-muted text-slate-600 hover:text-accent-600 dark:bg-white/[0.05] dark:text-slate-300",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {isLoading ? (
          <p className="py-12 text-center text-sm text-slate-400">
            正在读取随笔列表...
          </p>
        ) : filteredMoments.length === 0 ? (
          <div className="py-14 text-center">
            <Feather className="mx-auto size-8 text-accent-400" />
            <p className="mt-3 text-sm font-semibold">还没有生活碎片记录</p>
            <p className="mt-1 text-xs text-slate-400">
              在左侧写下一句话，就能立刻出现在首页和关于页的书房动态里。
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {filteredMoments.map((item) => {
              const swatch =
                accentThemes.find((t) => t.id === item.accent)?.swatch ??
                "#ec5b8a";

              return (
                <article
                  key={item.id}
                  className="rounded-2xl border border-slate-200/75 bg-surface p-4 transition hover:border-accent-300/80 dark:border-white/8 dark:bg-white/[0.02]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className="size-2.5 rounded-full"
                        style={{ backgroundColor: swatch }}
                      />
                      <span className="font-mono text-slate-400">
                        {formatStudioDate(item.createdAt)}
                      </span>
                      {item.location ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-surface-muted px-2.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-white/[0.06] dark:text-slate-300">
                          <MapPin className="size-3 text-accent-500" />
                          {item.location}
                        </span>
                      ) : null}
                      <Badge
                        className={
                          item.published
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-500/15 dark:text-emerald-200"
                            : ""
                        }
                      >
                        {item.published ? "公开" : "隐藏"}
                      </Badge>
                    </div>

                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isSaving}
                        onClick={() => void handleToggleVisibility(item)}
                      >
                        {item.published ? (
                          <>
                            <EyeOff className="size-3.5" />
                            隐藏
                          </>
                        ) : (
                          <>
                            <Eye className="size-3.5" />
                            公开
                          </>
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => startEdit(item)}
                      >
                        <Pencil className="size-3.5" />
                        编辑
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isDeleting}
                        onClick={() => setDeleteTarget(item)}
                        className="text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-300 dark:hover:bg-rose-500/15"
                      >
                        <Trash2 className="size-3.5" />
                        删除
                      </Button>
                    </div>
                  </div>

                  <p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-slate-700 dark:text-slate-200">
                    {item.body}
                  </p>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除这条生活碎片？"
        description="删除后无法恢复，前台的随笔时间流也会同步移除这条记录。"
        confirmLabel="确认删除"
        isPending={isDeleting}
        tone="danger"
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        onConfirm={() => {
          if (deleteTarget) {
            void onDelete(deleteTarget.id);
            if (editingId === deleteTarget.id) {
              resetComposer();
            }
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
