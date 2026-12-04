"use client";

import {
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  MoreHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import { type MouseEvent, useEffect, useMemo, useRef, useState } from "react";

import {
  buildChildrenMap,
  collectDescendantIds,
  createNodeId,
  CURRENT_DOC_ID,
  getTitleFromDocName,
  type LocalDocNode,
  normalizeDocName,
  ROOT_NODE_ID,
} from "@/components/studio/editor/editor-helpers";
import { slugify } from "@/components/studio/studio-utils";
import type { StudioPost, StudioPostForm } from "@/components/studio/types";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { TextInputDialog } from "@/components/ui/text-input-dialog";
import { cn } from "@/lib/utils";

type ContextMenuState = {
  nodeId: string;
  x: number;
  y: number;
};

type CreateDialogState = {
  parentId: string;
  type: "folder" | "doc";
} | null;

type EditorWorkspaceSidebarProps = {
  activeLocalDocId: string;
  contextMenu: ContextMenuState | null;
  formTitle: string;
  nodes: LocalDocNode[];
  posts: StudioPost[];
  selectedPostId: string;
  onActiveLocalDocChange: (id: string) => void;
  onChangeForm: (patch: Partial<StudioPostForm>) => void;
  onContextMenuChange: (menu: ContextMenuState | null) => void;
  onNodesChange: (updater: (current: LocalDocNode[]) => LocalDocNode[]) => void;
  onOpenPost: (post: StudioPost) => void;
  onSyncActiveLocalDoc: () => void;
};

export type { ContextMenuState };

export function EditorWorkspaceSidebar({
  activeLocalDocId,
  contextMenu,
  formTitle,
  nodes,
  posts,
  selectedPostId,
  onActiveLocalDocChange,
  onChangeForm,
  onContextMenuChange,
  onNodesChange,
  onOpenPost,
  onSyncActiveLocalDoc,
}: EditorWorkspaceSidebarProps) {
  const [createDialog, setCreateDialog] = useState<CreateDialogState>(null);
  const [pendingTreeDeleteId, setPendingTreeDeleteId] = useState<string | null>(
    null,
  );
  const menuRef = useRef<HTMLDivElement | null>(null);

  const childrenMap = useMemo(() => buildChildrenMap(nodes), [nodes]);
  const pendingTreeDeleteNode = useMemo(
    () => nodes.find((node) => node.id === pendingTreeDeleteId) ?? null,
    [nodes, pendingTreeDeleteId],
  );
  const contextTargetNode = useMemo(
    () =>
      contextMenu
        ? (nodes.find((node) => node.id === contextMenu.nodeId) ?? null)
        : null,
    [contextMenu, nodes],
  );

  useEffect(() => {
    if (!contextMenu) return;

    function handleMouseDown(event: globalThis.MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onContextMenuChange(null);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onContextMenuChange(null);
      }
    }

    function closeMenu() {
      onContextMenuChange(null);
    }

    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", closeMenu, {
      capture: true,
      passive: true,
    });
    window.addEventListener("resize", closeMenu);

    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", closeMenu, { capture: true });
      window.removeEventListener("resize", closeMenu);
    };
  }, [contextMenu, onContextMenuChange]);

  function openContextMenu(event: MouseEvent, nodeId = ROOT_NODE_ID) {
    if (event.shiftKey) {
      onContextMenuChange(null);
      return;
    }
    event.preventDefault();
    event.stopPropagation();

    const menuWidth = 208;
    const menuHeight = 178;
    const clampedX = Math.min(
      Math.max(12, event.clientX),
      Math.max(12, window.innerWidth - menuWidth - 12),
    );
    const clampedY = Math.min(
      Math.max(12, event.clientY),
      Math.max(12, window.innerHeight - menuHeight - 12),
    );

    onContextMenuChange({ nodeId, x: clampedX, y: clampedY });
  }

  function toggleFolder(nodeId: string) {
    onNodesChange((current) =>
      current.map((node) =>
        node.id === nodeId ? { ...node, expanded: !node.expanded } : node,
      ),
    );
  }

  function openLocalDoc(node: LocalDocNode) {
    if (node.type !== "doc") return;

    onSyncActiveLocalDoc();
    onActiveLocalDocChange(node.id);

    if (node.id === CURRENT_DOC_ID) return;

    const title = getTitleFromDocName(node.name);
    onChangeForm({
      id: undefined,
      title,
      slug: slugify(title),
      content: node.content ?? "",
      published: false,
    });
  }

  function requestCreate(type: "folder" | "doc", parentId: string) {
    setCreateDialog({ parentId, type });
    onContextMenuChange(null);
  }

  function createFolder(parentId: string, name: string) {
    const target = nodes.find((node) => node.id === parentId);
    const folderParentId =
      target?.type === "folder" ? parentId : target?.parentId;

    if (!folderParentId) return;

    onNodesChange((current) => [
      ...current.map((node) =>
        node.id === folderParentId ? { ...node, expanded: true } : node,
      ),
      {
        id: createNodeId("folder"),
        parentId: folderParentId,
        name: name.trim(),
        type: "folder",
        expanded: true,
      },
    ]);
    setCreateDialog(null);
  }

  function createDocument(parentId: string, name: string) {
    const target = nodes.find((node) => node.id === parentId);
    const docParentId = target?.type === "folder" ? parentId : target?.parentId;

    if (!docParentId) return;

    const docName = normalizeDocName(name);
    const title = getTitleFromDocName(docName);
    const docId = createNodeId("doc");

    onSyncActiveLocalDoc();
    onNodesChange((current) => [
      ...current.map((node) =>
        node.id === docParentId ? { ...node, expanded: true } : node,
      ),
      {
        id: docId,
        parentId: docParentId,
        name: docName,
        type: "doc",
        content: `# ${title}\n\n`,
      },
    ]);
    onActiveLocalDocChange(docId);
    onChangeForm({
      id: undefined,
      title,
      slug: slugify(title),
      content: `# ${title}\n\n`,
      published: false,
    });
    setCreateDialog(null);
  }

  function submitCreateDialog(value: string) {
    if (!createDialog) return;
    if (createDialog.type === "folder") {
      createFolder(createDialog.parentId, value);
      return;
    }
    createDocument(createDialog.parentId, value);
  }

  function requestDeleteNode(nodeId: string) {
    if (nodeId === ROOT_NODE_ID || nodeId === CURRENT_DOC_ID) {
      onContextMenuChange(null);
      return;
    }
    const node = nodes.find((item) => item.id === nodeId);
    if (!node) return;

    setPendingTreeDeleteId(nodeId);
    onContextMenuChange(null);
  }

  function confirmDeleteNode() {
    if (!pendingTreeDeleteId) return;

    const ids = collectDescendantIds(nodes, pendingTreeDeleteId);
    onNodesChange((current) => current.filter((item) => !ids.has(item.id)));

    if (ids.has(activeLocalDocId)) {
      onActiveLocalDocChange(CURRENT_DOC_ID);
    }
    setPendingTreeDeleteId(null);
  }

  function renderLocalNode(node: LocalDocNode, depth = 0) {
    const isFolder = node.type === "folder";
    const isActive = node.id === activeLocalDocId;
    const Icon = isFolder ? (node.expanded ? FolderOpen : Folder) : FileText;

    return (
      <div key={node.id}>
        <button
          type="button"
          onClick={() => (isFolder ? toggleFolder(node.id) : openLocalDoc(node))}
          onContextMenu={(event) => openContextMenu(event, node.id)}
          className={cn(
            "group flex h-9 w-full items-center gap-2 rounded-xl px-2 text-left text-xs font-bold transition",
            isActive
              ? "bg-slate-950 text-white dark:bg-white dark:text-slate-950"
              : "text-slate-600 hover:bg-white/55 dark:text-slate-300 dark:hover:bg-white/10",
          )}
          style={{ paddingLeft: 8 + depth * 14 }}
        >
          <Icon className="size-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">
            {node.id === CURRENT_DOC_ID
              ? normalizeDocName(formTitle || "当前文章")
              : node.name}
          </span>
          <MoreHorizontal className="size-3.5 opacity-0 transition group-hover:opacity-60" />
        </button>

        {isFolder && node.expanded
          ? (childrenMap[node.id] ?? []).map((child) =>
              renderLocalNode(child, depth + 1),
            )
          : null}
      </div>
    );
  }

  return (
    <>
      <aside
        data-custom-context-menu="workspace-tree"
        className="studio-panel flex min-h-[360px] flex-col overflow-hidden xl:min-h-[760px]"
        onContextMenu={(event) => openContextMenu(event)}
      >
        <div className="border-b border-white/35 px-4 py-4 dark:border-white/10">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.16em] text-accent-600 dark:text-accent-300">
                Workspace
              </p>
              <h2 className="mt-1 text-lg font-black tracking-[0]">文档树</h2>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                title="新建目录"
                onClick={() => requestCreate("folder", ROOT_NODE_ID)}
                className="grid size-9 place-items-center rounded-xl text-slate-500 transition hover:bg-white/60 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <FolderPlus className="size-4" />
              </button>
              <button
                type="button"
                title="新建文档"
                onClick={() => requestCreate("doc", ROOT_NODE_ID)}
                className="grid size-9 place-items-center rounded-xl text-slate-500 transition hover:bg-white/60 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <FilePlus2 className="size-4" />
              </button>
            </div>
          </div>
          <p className="mt-2 text-xs font-semibold text-slate-400">
            右键目录或文档，可以新建、删除。
          </p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          <div className="space-y-1">{renderLocalNode(nodes[0])}</div>

          <div className="mt-5 border-t border-white/35 pt-4 dark:border-white/10">
            <p className="px-2 text-[10px] font-black uppercase tracking-[0.16em] text-slate-400">
              数据库文章
            </p>
            <div className="mt-2 space-y-1">
              {posts.length > 0 ? (
                posts.map((post) => (
                  <button
                    key={post.id}
                    type="button"
                    onClick={() => {
                      onSyncActiveLocalDoc();
                      onActiveLocalDocChange(CURRENT_DOC_ID);
                      onOpenPost(post);
                    }}
                    className={cn(
                      "flex h-9 w-full items-center gap-2 rounded-xl px-2 text-left text-xs font-bold transition",
                      selectedPostId === post.id
                        ? "bg-accent-50 text-accent-700 dark:bg-accent-500/20 dark:text-accent-200"
                        : "text-slate-600 hover:bg-white/55 dark:text-slate-300 dark:hover:bg-white/10",
                    )}
                  >
                    <FileText className="size-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">
                      {post.title || "Untitled"}
                    </span>
                  </button>
                ))
              ) : (
                <div className="rounded-2xl border border-dashed border-white/45 px-3 py-4 text-xs font-semibold text-slate-400 dark:border-white/10">
                  Neon 里还没有文章，先从当前草稿发布第一篇。
                </div>
              )}
            </div>
          </div>
        </div>
      </aside>

      {contextMenu ? (
        <div
          ref={menuRef}
          role="menu"
          aria-label="文档树快捷菜单"
          data-custom-context-menu="workspace-tree"
          className="anime-glass fixed z-[95] w-52 overflow-hidden rounded-2xl p-1.5 shadow-2xl shadow-slate-950/18 select-none dark:shadow-black/60"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(event) => event.stopPropagation()}
          onContextMenu={(event) => {
            if (!event.shiftKey) {
              event.preventDefault();
            }
          }}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-accent-400/80 via-sky-400/70 to-accent-400/80"
          />
          <div className="flex items-center gap-1.5 border-b border-slate-200/70 px-2.5 py-1.5 text-[11px] font-semibold text-slate-400 dark:border-white/10">
            <Sparkles className="size-3 shrink-0 text-accent-500" />
            <span className="truncate">
              {contextMenu.nodeId === CURRENT_DOC_ID
                ? normalizeDocName(formTitle || "当前文章")
                : (contextTargetNode?.name ?? "文档树")}
            </span>
          </div>
          <div className="space-y-0.5 pt-1">
            <button
              type="button"
              role="menuitem"
              onClick={() => requestCreate("folder", contextMenu.nodeId)}
              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-accent-50 hover:text-accent-700 dark:text-slate-200 dark:hover:bg-accent-500/20 dark:hover:text-accent-200"
            >
              <FolderPlus className="size-3.5 text-accent-500" />
              <span>新建目录</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => requestCreate("doc", contextMenu.nodeId)}
              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-accent-50 hover:text-accent-700 dark:text-slate-200 dark:hover:bg-accent-500/20 dark:hover:text-accent-200"
            >
              <FilePlus2 className="size-3.5 text-accent-500" />
              <span>新建文档</span>
            </button>
            {contextMenu.nodeId !== ROOT_NODE_ID &&
            contextMenu.nodeId !== CURRENT_DOC_ID ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => requestDeleteNode(contextMenu.nodeId)}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-rose-600 transition hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-500/15"
              >
                <Trash2 className="size-3.5" />
                <span>删除此项</span>
              </button>
            ) : (
              <div className="px-2.5 py-1.5 text-[10px] text-slate-400 dark:text-slate-500">
                默认节点不可删除
              </div>
            )}
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        confirmLabel="删除"
        description={
          pendingTreeDeleteNode?.type === "folder"
            ? `这会删除目录“${pendingTreeDeleteNode.name}”及其所有本地文档，当前后台文章数据不会被删除。`
            : `这会删除文档“${pendingTreeDeleteNode?.name ?? "当前文档"}”，当前后台文章数据不会被删除。`
        }
        open={Boolean(pendingTreeDeleteNode)}
        title={
          pendingTreeDeleteNode?.type === "folder"
            ? "删除这个目录？"
            : "删除这个文档？"
        }
        onConfirm={confirmDeleteNode}
        onOpenChange={(open) => {
          if (!open) setPendingTreeDeleteId(null);
        }}
      />

      <TextInputDialog
        defaultValue={
          createDialog?.type === "folder" ? "新的目录" : "新的文章.md"
        }
        description={
          createDialog?.type === "folder"
            ? "目录会创建在当前选中的目录下；如果你在文档上打开菜单，会创建在它所在的目录中。"
            : "文档会创建在当前选中的目录下，并自动切换到新的 Markdown 草稿。"
        }
        inputLabel={createDialog?.type === "folder" ? "目录名称" : "文档名称"}
        open={Boolean(createDialog)}
        placeholder={
          createDialog?.type === "folder" ? "例如：随笔" : "例如：第一篇文章.md"
        }
        title={createDialog?.type === "folder" ? "新建目录" : "新建文档"}
        onSubmit={submitCreateDialog}
        onOpenChange={(open) => {
          if (!open) setCreateDialog(null);
        }}
      />
    </>
  );
}
