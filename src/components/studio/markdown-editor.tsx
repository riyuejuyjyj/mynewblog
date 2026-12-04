"use client";

import { Code2, Eye, PanelLeftClose, SplitSquareHorizontal } from "lucide-react";
import {
  type ChangeEvent,
  type ClipboardEvent,
  type FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  CURRENT_DOC_ID,
  initialNodes,
  type LocalDocNode,
  normalizeDocName,
  ROOT_NODE_ID,
} from "@/components/studio/editor/editor-helpers";
import {
  type EditorMode,
  EditorToolbar,
  type RichBlockStyle,
} from "@/components/studio/editor/editor-toolbar";
import {
  type ContextMenuState,
  EditorWorkspaceSidebar,
} from "@/components/studio/editor/editor-workspace-sidebar";
import {
  type PublishDraft,
  PublishPostDialog,
} from "@/components/studio/editor/publish-post-dialog";
import {
  editableHtmlToMarkdown,
  escapeAttribute,
  markdownToEditableHtml,
  normalizeEditorUrl,
  type ParagraphAlign,
  serializeParagraphFormat,
} from "@/components/studio/editor/rich-markdown-codec";
import { useEditorAutoSave } from "@/components/studio/editor/use-editor-autosave";
import { MarkdownPreview } from "@/components/studio/markdown-preview";
import { getWordCount, slugify } from "@/components/studio/studio-utils";
import type {
  StudioPost,
  StudioPostForm,
  UploadFolder,
} from "@/components/studio/types";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { TextInputDialog } from "@/components/ui/text-input-dialog";
import { resolveStorageObjectUrl } from "@/lib/storage-object-url";
import { cn } from "@/lib/utils";

type MarkdownEditorProps = {
  form: StudioPostForm;
  isDeleting: boolean;
  isSaving: boolean;
  posts: StudioPost[];
  statusMessage: string;
  uploadStatus: string;
  onChange: (patch: Partial<StudioPostForm>) => void;
  onDelete: () => void;
  onOpenPost: (post: StudioPost) => void;
  onSave: (patch?: Partial<StudioPostForm>) => Promise<void>;
  onUploadImage: (file: File, folder: UploadFolder) => Promise<string | null>;
};

export function MarkdownEditor({
  form,
  isDeleting,
  isSaving,
  posts,
  statusMessage,
  uploadStatus,
  onChange,
  onDelete,
  onOpenPost,
  onSave,
  onUploadImage,
}: MarkdownEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const richEditorRef = useRef<HTMLDivElement>(null);
  const lastRichMarkdownRef = useRef(form.content);

  const [mode, setMode] = useState<EditorMode>("write");
  const [nodes, setNodes] = useState<LocalDocNode[]>(initialNodes);
  const [activeLocalDocId, setActiveLocalDocId] = useState(CURRENT_DOC_ID);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [deletePostOpen, setDeletePostOpen] = useState(false);
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [publishDraft, setPublishDraft] = useState<PublishDraft>(() => ({
    category: form.category,
    coverImage: form.coverImage,
    excerpt: form.excerpt,
    featured: form.featured,
    mood: form.mood,
    readingMinutes: form.readingMinutes,
    slug: form.slug,
    tagsText: form.tagsText,
  }));

  const wordCount = useMemo(() => getWordCount(form.content), [form.content]);
  const selectedPostId = form.id ?? "";

  const { autoSaveLabel, autoSaveStatus, markManuallySaved } =
    useEditorAutoSave({
      activeLocalDocId,
      form,
      isDeleting,
      isSaving,
      onSave,
      paused: publishOpen || uploadingImage || uploadingCover,
    });

  useEffect(() => {
    const editor = richEditorRef.current;
    if (!editor || mode === "source") return;

    if (
      form.content === lastRichMarkdownRef.current &&
      editor.innerHTML.trim()
    ) {
      return;
    }

    editor.innerHTML = markdownToEditableHtml(form.content);
    lastRichMarkdownRef.current = form.content;
  }, [form.content, mode]);

  function updateContentFromRichEditor() {
    const editor = richEditorRef.current;
    if (!editor) return;

    const nextContent = editableHtmlToMarkdown(editor);
    lastRichMarkdownRef.current = nextContent;
    onChange({ content: nextContent });
  }

  function handleRichInput(event: FormEvent<HTMLDivElement>) {
    const nextContent = editableHtmlToMarkdown(event.currentTarget);
    lastRichMarkdownRef.current = nextContent;
    onChange({ content: nextContent });
  }

  function handleRichPaste(event: ClipboardEvent<HTMLDivElement>) {
    const text = event.clipboardData.getData("text/plain");
    if (!text) return;

    event.preventDefault();
    document.execCommand("insertText", false, text);
    updateContentFromRichEditor();
  }

  function runRichCommand(command: string, value?: string) {
    const editor = richEditorRef.current;
    if (!editor || mode === "source") return false;

    editor.focus();
    document.execCommand(command, false, value);
    updateContentFromRichEditor();
    return true;
  }

  function getSelectedParagraphBlock() {
    const editor = richEditorRef.current;
    const selection = window.getSelection();
    const anchorNode = selection?.anchorNode;

    if (!editor || !anchorNode || !editor.contains(anchorNode)) return null;

    const element =
      anchorNode.nodeType === Node.ELEMENT_NODE
        ? (anchorNode as HTMLElement)
        : anchorNode.parentElement;
    if (!element) return null;

    const blockquote = element.closest("blockquote");
    if (blockquote && editor.contains(blockquote)) {
      return blockquote as HTMLElement;
    }

    const listItem = element.closest("li");
    if (listItem?.parentElement && editor.contains(listItem.parentElement)) {
      return listItem.parentElement as HTMLElement;
    }

    const block = element.closest("p,h1,h2,h3,ul,ol,pre,div");
    return block && block !== editor && editor.contains(block)
      ? (block as HTMLElement)
      : null;
  }

  function updateSelectedParagraphBlock(
    updater: (element: HTMLElement) => void,
  ) {
    if (mode === "preview") return false;
    const editor = richEditorRef.current;
    if (!editor || mode === "source") return false;

    editor.focus();
    let block = getSelectedParagraphBlock();
    if (!block) {
      document.execCommand("formatBlock", false, "p");
      block = getSelectedParagraphBlock();
    }
    if (!block) return false;

    updater(block);
    updateContentFromRichEditor();
    return true;
  }

  function insertMarkdown(before: string, after: string) {
    if (mode === "preview") return;
    const textarea = textareaRef.current;

    if (!textarea) {
      const next = `${form.content}${before}${after}`;
      lastRichMarkdownRef.current = next;
      onChange({ content: next });
      return;
    }

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selected = form.content.slice(start, end);
    const next = `${form.content.slice(0, start)}${before}${selected}${after}${form.content.slice(end)}`;

    lastRichMarkdownRef.current = next;
    onChange({ content: next });

    window.requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(
        start + before.length,
        start + before.length + selected.length,
      );
    });
  }

  function applyParagraphAlign(align: ParagraphAlign) {
    if (
      updateSelectedParagraphBlock((block) => {
        if (align === "left") {
          delete block.dataset.align;
        } else {
          block.dataset.align = align;
        }
        block.style.textAlign = "";
      })
    ) {
      return;
    }
    insertMarkdown(
      `${serializeParagraphFormat({ align, firstLineIndent: false }, true)}\n`,
      "",
    );
  }

  function toggleFirstLineIndent() {
    if (
      updateSelectedParagraphBlock((block) => {
        if (block.dataset.firstLineIndent === "true") {
          delete block.dataset.firstLineIndent;
          block.style.textIndent = "";
        } else {
          block.dataset.firstLineIndent = "true";
          block.style.textIndent = "";
        }
      })
    ) {
      return;
    }
    insertMarkdown(
      `${serializeParagraphFormat(
        { align: "left", firstLineIndent: true },
        true,
      )}\n`,
      "",
    );
  }

  function applyInlineFormat(
    command: "bold" | "italic",
    markdownBefore: string,
    markdownAfter: string,
  ) {
    if (mode === "preview") return;
    if (runRichCommand(command)) return;
    insertMarkdown(markdownBefore, markdownAfter);
  }

  function applyBlockStyle(style: RichBlockStyle) {
    if (mode === "preview") return;
    const blockMap: Record<RichBlockStyle, string> = {
      h1: "h1",
      h2: "h2",
      h3: "h3",
      paragraph: "p",
      quote: "blockquote",
    };
    if (runRichCommand("formatBlock", blockMap[style])) return;

    const prefixMap: Record<RichBlockStyle, string> = {
      h1: "# ",
      h2: "## ",
      h3: "### ",
      paragraph: "",
      quote: "> ",
    };
    insertMarkdown(prefixMap[style], "");
  }

  function applyList(ordered: boolean) {
    if (mode === "preview") return;
    if (runRichCommand(ordered ? "insertOrderedList" : "insertUnorderedList")) {
      return;
    }
    insertMarkdown(ordered ? "1. " : "- ", "");
  }

  function insertCodeBlock() {
    if (mode === "preview") return;
    if (
      runRichCommand(
        "insertHTML",
        "<pre><code>在这里写代码</code></pre><p><br></p>",
      )
    ) {
      return;
    }
    insertMarkdown("```ts\n", "\n```");
  }

  function insertMathBlock() {
    if (mode === "preview") return;
    if (mode !== "source") {
      setMode("split");
    }
    insertMarkdown("\n$$\n", "\n$$\n");
  }

  function insertImageReference(url: string, alt: string) {
    if (mode === "preview") return;
    const markdown = `![${alt}](${url})`;
    if (
      runRichCommand(
        "insertHTML",
        `<img src="${escapeAttribute(resolveStorageObjectUrl(url))}" alt="${escapeAttribute(alt)}" data-markdown-src="${escapeAttribute(url)}" /><p><br></p>`,
      )
    ) {
      return;
    }
    insertMarkdown(markdown, "");
  }

  function submitLinkDialog(value: string) {
    if (mode === "preview") {
      setLinkDialogOpen(false);
      return;
    }
    const href = normalizeEditorUrl(value);
    if (!href) return;

    if (!runRichCommand("createLink", href)) {
      insertMarkdown("[", `](${href})`);
    }
    setLinkDialogOpen(false);
  }

  function syncActiveLocalDoc() {
    if (activeLocalDocId === CURRENT_DOC_ID) return;
    setNodes((current) =>
      current.map((node) =>
        node.id === activeLocalDocId && node.type === "doc"
          ? {
              ...node,
              content: form.content,
              name: normalizeDocName(form.title || node.name),
            }
          : node,
      ),
    );
  }

  function getActiveParentFolderName() {
    const activeNode = nodes.find((node) => node.id === activeLocalDocId);
    const folder = nodes.find(
      (node) => node.id === activeNode?.parentId && node.type === "folder",
    );
    return folder && folder.id !== ROOT_NODE_ID ? folder.name : null;
  }

  async function handleEditorImageUpload(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    setUploadingImage(true);
    try {
      const url = await onUploadImage(file, "attachments");
      if (url) {
        insertImageReference(url, file.name);
      }
    } catch {
      // Parent displays upload status
    } finally {
      setUploadingImage(false);
      input.value = "";
    }
  }

  function openPublishDialog() {
    const parentCategory = getActiveParentFolderName();
    setPublishDraft({
      category: form.id ? form.category : parentCategory ?? form.category,
      coverImage: form.coverImage,
      excerpt: form.excerpt,
      featured: form.featured,
      mood: form.mood,
      readingMinutes: form.readingMinutes,
      slug: form.slug || slugify(form.title),
      tagsText: form.tagsText,
    });
    setPublishOpen(true);
  }

  async function saveDraft() {
    syncActiveLocalDoc();
    await onSave({ published: false });
    markManuallySaved({ ...form, published: false });
  }

  async function publishPost(normalizedSlug: string) {
    const publishPatch = {
      ...publishDraft,
      published: true,
      slug: normalizedSlug,
    };
    syncActiveLocalDoc();
    await onSave(publishPatch);
    markManuallySaved({ ...form, ...publishPatch });
  }

  return (
    <div className="relative" onClick={() => setContextMenu(null)}>
      <section className="grid min-h-[640px] gap-4 xl:min-h-[760px] xl:grid-cols-[280px_minmax(0,1fr)]">
        <EditorWorkspaceSidebar
          activeLocalDocId={activeLocalDocId}
          contextMenu={contextMenu}
          formTitle={form.title}
          nodes={nodes}
          posts={posts}
          selectedPostId={selectedPostId}
          onActiveLocalDocChange={setActiveLocalDocId}
          onChangeForm={onChange}
          onContextMenuChange={setContextMenu}
          onNodesChange={setNodes}
          onOpenPost={onOpenPost}
          onSyncActiveLocalDoc={syncActiveLocalDoc}
        />

        <section className="studio-panel flex min-w-0 flex-col overflow-hidden">
          <div className="border-b border-white/35 px-4 py-4 dark:border-white/10 sm:px-6">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0 flex-1">
                <input
                  value={form.title}
                  onChange={(event) =>
                    onChange({
                      title: event.target.value,
                      slug: form.slug || slugify(event.target.value),
                    })
                  }
                  required
                  placeholder="文章标题..."
                  className="w-full cursor-text bg-transparent text-2xl font-black tracking-[0] text-slate-950 outline-none placeholder:text-slate-300 dark:text-white dark:placeholder:text-slate-700 sm:text-4xl"
                />
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-bold text-slate-500 dark:text-slate-300">
                  <span>{wordCount} 字</span>
                  <span className="size-1 rounded-full bg-slate-300" />
                  <span>{form.readingMinutes} min read</span>
                  <span className="size-1 rounded-full bg-slate-300" />
                  <span>{form.published ? "已发布" : "草稿模式"}</span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ["write", PanelLeftClose, "文稿"],
                    ["split", SplitSquareHorizontal, "对照"],
                    ["source", Code2, "源码"],
                    ["preview", Eye, "预览"],
                  ] as const
                ).map(([itemMode, Icon, label]) => (
                  <button
                    key={itemMode}
                    type="button"
                    onClick={() => setMode(itemMode)}
                    className={cn(
                      "inline-flex h-9 items-center gap-2 rounded-full px-3 text-xs font-black transition",
                      mode === itemMode
                        ? "bg-slate-950 text-white dark:bg-white dark:text-slate-950"
                        : "bg-white/40 text-slate-600 hover:bg-white/70 dark:bg-white/10 dark:text-slate-300 dark:hover:bg-white/15",
                    )}
                  >
                    <Icon className="size-4" />
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <EditorToolbar
            autoSaveLabel={autoSaveLabel}
            autoSaveStatus={autoSaveStatus}
            isSaving={isSaving}
            uploadStatus={uploadStatus}
            uploadingImage={uploadingImage}
            onApplyBlockStyle={applyBlockStyle}
            onApplyInlineFormat={applyInlineFormat}
            onApplyList={applyList}
            onApplyParagraphAlign={applyParagraphAlign}
            onImageSelected={handleEditorImageUpload}
            onInsertCodeBlock={insertCodeBlock}
            onInsertMathBlock={insertMathBlock}
            onOpenLinkDialog={() => setLinkDialogOpen(true)}
            onOpenPublishDialog={openPublishDialog}
            onSaveDraft={() => void saveDraft()}
            onToggleFirstLineIndent={toggleFirstLineIndent}
          />

          {statusMessage ? (
            <p className="mx-4 mt-3 rounded-2xl bg-emerald-100 px-4 py-3 text-sm font-bold text-emerald-950">
              {statusMessage}
            </p>
          ) : null}

          <div
            className={cn(
              "grid min-h-0 flex-1",
              mode === "split" && "xl:grid-cols-2",
            )}
          >
            {mode !== "preview" && mode !== "source" ? (
              <div
                className={cn(
                  "min-h-[560px] overflow-y-auto bg-slate-100/60 p-3 dark:bg-slate-950/25 sm:min-h-[660px] sm:p-6",
                  mode === "split" &&
                    "border-r border-white/35 dark:border-white/10",
                )}
              >
                <div className="mx-auto min-h-[680px] w-full max-w-[820px] rounded-sm bg-white px-5 py-8 text-slate-950 shadow-2xl shadow-slate-950/10 ring-1 ring-slate-200/70 sm:px-12 sm:py-12">
                  <div
                    ref={richEditorRef}
                    aria-label="文稿编辑器"
                    className="rich-document-editor min-h-[600px] outline-none"
                    contentEditable
                    data-placeholder="直接开始写正文，选中文本后用上方工具栏排版。"
                    role="textbox"
                    suppressContentEditableWarning
                    onInput={handleRichInput}
                    onPaste={handleRichPaste}
                  />
                </div>
              </div>
            ) : null}

            {mode === "source" ? (
              <textarea
                ref={textareaRef}
                value={form.content}
                onChange={(event) => {
                  lastRichMarkdownRef.current = event.target.value;
                  onChange({ content: event.target.value });
                }}
                placeholder="Markdown 源码（支持 ``` 代码高亮与 $ / $$ 数学公式）..."
                className="min-h-[560px] resize-none bg-slate-950 px-5 py-7 font-mono text-[14px] leading-7 text-slate-100 outline-none selection:bg-coral-400/30 sm:min-h-[660px] sm:px-8"
              />
            ) : null}

            {mode !== "write" && mode !== "source" ? (
              <article className="min-h-[560px] overflow-y-auto bg-slate-100/45 p-3 text-slate-800 dark:bg-slate-950/15 dark:text-slate-100 sm:min-h-[660px] sm:p-6">
                <div className="mx-auto min-h-[680px] w-full max-w-[820px] rounded-sm bg-white px-5 py-8 text-slate-950 shadow-2xl shadow-slate-950/10 ring-1 ring-slate-200/70 sm:px-12 sm:py-12">
                  <MarkdownPreview value={form.content} />
                </div>
              </article>
            ) : null}
          </div>

          {form.id ? (
            <div className="border-t border-white/35 px-4 py-3 text-right dark:border-white/10">
              <button
                type="button"
                onClick={() => setDeletePostOpen(true)}
                disabled={isDeleting}
                className="rounded-full px-4 py-2 text-sm font-black text-coral-700 transition hover:bg-coral-100 disabled:opacity-50 dark:text-coral-200 dark:hover:bg-coral-400/10"
              >
                {isDeleting ? "删除中..." : "删除这篇文章"}
              </button>
            </div>
          ) : null}
        </section>
      </section>

      <TextInputDialog
        confirmLabel="插入"
        defaultValue="https://"
        inputLabel="链接地址"
        open={linkDialogOpen}
        placeholder="https://example.com"
        title="插入链接"
        onSubmit={submitLinkDialog}
        onOpenChange={setLinkDialogOpen}
      />

      <ConfirmDialog
        confirmLabel="删除文章"
        description={`这会删除《${form.title || "这篇文章"}》以及评论关联数据，操作完成后不可从后台直接撤回。`}
        isPending={isDeleting}
        open={deletePostOpen}
        title="删除这篇文章？"
        onConfirm={() => {
          onDelete();
          setDeletePostOpen(false);
        }}
        onOpenChange={(open) => {
          if (!open && !isDeleting) {
            setDeletePostOpen(false);
          }
        }}
      />

      <PublishPostDialog
        draft={publishDraft}
        formContent={form.content}
        formTitle={form.title}
        isSaving={isSaving}
        open={publishOpen}
        uploadingCover={uploadingCover}
        onChangeCoverInForm={(coverImage) => onChange({ coverImage })}
        onChangeDraft={setPublishDraft}
        onClose={() => setPublishOpen(false)}
        onConfirmPublish={publishPost}
        onUploadImage={onUploadImage}
        onUploadingCoverChange={setUploadingCover}
      />
    </div>
  );
}
