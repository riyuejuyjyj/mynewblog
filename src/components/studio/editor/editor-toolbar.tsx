"use client";

import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Code2,
  ImageUp,
  Italic,
  Link2,
  List,
  ListIndentIncrease,
  ListOrdered,
  Quote,
  Save,
  Send,
  Sigma,
} from "lucide-react";
import { type ChangeEvent, useRef } from "react";

import type { ParagraphAlign } from "@/components/studio/editor/rich-markdown-codec";
import type { AutoSaveStatus } from "@/components/studio/editor/use-editor-autosave";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type EditorMode = "write" | "split" | "source" | "preview";
export type RichBlockStyle = "paragraph" | "h1" | "h2" | "h3" | "quote";

type EditorToolbarProps = {
  autoSaveLabel: string;
  autoSaveStatus: AutoSaveStatus;
  isSaving: boolean;
  uploadStatus: string;
  uploadingImage: boolean;
  onApplyBlockStyle: (style: RichBlockStyle) => void;
  onApplyInlineFormat: (
    command: "bold" | "italic",
    markdownBefore: string,
    markdownAfter: string,
  ) => void;
  onApplyList: (ordered: boolean) => void;
  onApplyParagraphAlign: (align: ParagraphAlign) => void;
  onImageSelected: (event: ChangeEvent<HTMLInputElement>) => void;
  onInsertCodeBlock: () => void;
  onInsertMathBlock: () => void;
  onOpenLinkDialog: () => void;
  onOpenPublishDialog: () => void;
  onSaveDraft: () => void;
  onToggleFirstLineIndent: () => void;
};

const blockStyles: Array<{ label: string; value: RichBlockStyle }> = [
  { label: "正文", value: "paragraph" },
  { label: "标题 1", value: "h1" },
  { label: "标题 2", value: "h2" },
  { label: "标题 3", value: "h3" },
  { label: "引用", value: "quote" },
];

const inlineTools = [
  {
    command: "bold",
    icon: Bold,
    label: "加粗",
    markdownAfter: "**",
    markdownBefore: "**",
  },
  {
    command: "italic",
    icon: Italic,
    label: "斜体",
    markdownAfter: "*",
    markdownBefore: "*",
  },
] as const;

const paragraphAlignTools = [
  { align: "left", icon: AlignLeft, label: "左对齐" },
  { align: "center", icon: AlignCenter, label: "居中" },
  { align: "right", icon: AlignRight, label: "右对齐" },
  { align: "justify", icon: AlignJustify, label: "两端对齐" },
] as const;

export function EditorToolbar({
  autoSaveLabel,
  autoSaveStatus,
  isSaving,
  uploadStatus,
  uploadingImage,
  onApplyBlockStyle,
  onApplyInlineFormat,
  onApplyList,
  onApplyParagraphAlign,
  onImageSelected,
  onInsertCodeBlock,
  onInsertMathBlock,
  onOpenLinkDialog,
  onOpenPublishDialog,
  onSaveDraft,
  onToggleFirstLineIndent,
}: EditorToolbarProps) {
  const imageInputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-white/35 bg-white/18 px-3 py-2.5 backdrop-blur-xl dark:border-white/10 dark:bg-black/10 sm:px-4">
      <input
        ref={imageInputRef}
        accept="image/*"
        className="hidden"
        type="file"
        onChange={onImageSelected}
      />
      <select
        aria-label="段落样式"
        className="h-9 min-w-28 rounded-xl border border-white/45 bg-white/65 px-3 text-xs font-black text-slate-700 outline-none transition focus:border-coral-300 dark:border-white/10 dark:bg-white/10 dark:text-slate-100"
        defaultValue="paragraph"
        onChange={(event) => {
          onApplyBlockStyle(event.target.value as RichBlockStyle);
          event.currentTarget.value = "paragraph";
        }}
      >
        {blockStyles.map((style) => (
          <option key={style.value} value={style.value}>
            {style.label}
          </option>
        ))}
      </select>
      <span className="mx-1 h-7 w-px bg-slate-200 dark:bg-white/10" />
      {inlineTools.map((tool) => {
        const Icon = tool.icon;
        return (
          <button
            key={tool.label}
            type="button"
            title={tool.label}
            onClick={() =>
              onApplyInlineFormat(
                tool.command,
                tool.markdownBefore,
                tool.markdownAfter,
              )
            }
            className="grid size-9 place-items-center rounded-xl text-slate-500 transition hover:bg-white/70 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <Icon className="size-4" />
          </button>
        );
      })}
      <span className="mx-1 h-7 w-px bg-slate-200 dark:bg-white/10" />
      {paragraphAlignTools.map((tool) => {
        const Icon = tool.icon;
        return (
          <button
            key={tool.align}
            type="button"
            title={tool.label}
            onClick={() => onApplyParagraphAlign(tool.align)}
            className="grid size-9 place-items-center rounded-xl text-slate-500 transition hover:bg-white/70 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <Icon className="size-4" />
          </button>
        );
      })}
      <button
        type="button"
        title="首行缩进"
        onClick={onToggleFirstLineIndent}
        className="grid size-9 place-items-center rounded-xl text-slate-500 transition hover:bg-white/70 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
      >
        <ListIndentIncrease className="size-4" />
      </button>
      <span className="mx-1 h-7 w-px bg-slate-200 dark:bg-white/10" />
      <button
        type="button"
        title="引用"
        onClick={() => onApplyBlockStyle("quote")}
        className="grid size-9 place-items-center rounded-xl text-slate-500 transition hover:bg-white/70 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
      >
        <Quote className="size-4" />
      </button>
      <button
        type="button"
        title="项目符号"
        onClick={() => onApplyList(false)}
        className="grid size-9 place-items-center rounded-xl text-slate-500 transition hover:bg-white/70 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
      >
        <List className="size-4" />
      </button>
      <button
        type="button"
        title="编号列表"
        onClick={() => onApplyList(true)}
        className="grid size-9 place-items-center rounded-xl text-slate-500 transition hover:bg-white/70 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
      >
        <ListOrdered className="size-4" />
      </button>
      <button
        type="button"
        title="代码块"
        onClick={onInsertCodeBlock}
        className="grid size-9 place-items-center rounded-xl text-slate-500 transition hover:bg-white/70 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
      >
        <Code2 className="size-4" />
      </button>
      <button
        type="button"
        title="插入 LaTeX 公式块 ($$ ... $$)"
        onClick={onInsertMathBlock}
        className="grid size-9 place-items-center rounded-xl text-slate-500 transition hover:bg-white/70 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
      >
        <Sigma className="size-4" />
      </button>
      <button
        type="button"
        title="链接"
        onClick={onOpenLinkDialog}
        className="grid size-9 place-items-center rounded-xl text-slate-500 transition hover:bg-white/70 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
      >
        <Link2 className="size-4" />
      </button>
      <button
        type="button"
        title="上传并插入图片"
        onClick={() => imageInputRef.current?.click()}
        className="ml-1 inline-flex h-9 items-center gap-2 rounded-xl bg-coral-100 px-3 text-xs font-black text-coral-700 transition hover:bg-coral-200 disabled:opacity-50 dark:bg-coral-400/15 dark:text-coral-200 dark:hover:bg-coral-400/25"
        disabled={uploadingImage}
      >
        <ImageUp className="size-4" />
        {uploadingImage ? "上传中" : "插图"}
      </button>
      {uploadStatus ? (
        <span className="rounded-full bg-white/45 px-3 py-2 text-[11px] font-bold text-slate-500 dark:bg-white/10 dark:text-slate-300 lg:ml-auto">
          {uploadStatus}
        </span>
      ) : null}
      {autoSaveLabel ? (
        <span
          aria-live="polite"
          className={cn(
            "inline-flex min-h-9 items-center gap-2 rounded-full px-3 py-2 text-[11px] font-bold",
            !uploadStatus && "lg:ml-auto",
            autoSaveStatus === "error"
              ? "bg-coral-100 text-coral-950 dark:bg-coral-400/15 dark:text-coral-100"
              : autoSaveStatus === "pending" || autoSaveStatus === "saving"
                ? "bg-sky-100 text-sky-950 dark:bg-sky-400/15 dark:text-sky-100"
                : "bg-white/45 text-slate-500 dark:bg-white/10 dark:text-slate-300",
          )}
        >
          <Save className="size-3.5" />
          {autoSaveLabel}
        </span>
      ) : null}
      <div className="flex w-full items-center justify-end gap-2 sm:ml-auto sm:w-auto">
        <Button
          type="button"
          variant="glass"
          size="sm"
          disabled={isSaving}
          onClick={onSaveDraft}
        >
          <Save className="size-4" />
          {isSaving ? "保存中" : "保存草稿"}
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={isSaving}
          onClick={onOpenPublishDialog}
        >
          <Send className="size-4" />
          发布
        </Button>
      </div>
    </div>
  );
}
