"use client";

import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Check,
  Copy,
  Disc3,
  ExternalLink,
  HeartHandshake,
  Home,
  Image as ImageIcon,
  Link2,
  Moon,
  Pause,
  PenLine,
  Play,
  RotateCw,
  Search,
  Share2,
  Shuffle,
  SkipForward,
  Sparkles,
  Sun,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { usePathname, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { useBlogTheme } from "@/components/theme-provider";
import { accentThemes } from "@/config/site";
import {
  dispatchMusicCommand,
  getMusicSnapshot,
  getServerMusicSnapshot,
  openGlobalSearch,
  subscribeMusicSnapshot,
} from "@/lib/global-ui-events";
import { cn } from "@/lib/utils";
import { trpc } from "@/trpc/client";

type ContextMenuState = {
  imageSrc: string | null;
  linkHref: string | null;
  openedPathname: string;
  rawX: number;
  rawY: number;
  selectedText: string;
  x: number;
  y: number;
};

const MENU_WIDTH = 248;
const VIEWPORT_PADDING = 12;

const SPARK_VECTORS = [
  { x: -18, y: -16 },
  { x: 18, y: -16 },
  { x: -20, y: 14 },
  { x: 20, y: 14 },
];

function spawnContextPetals(x: number, y: number) {
  for (const vector of SPARK_VECTORS) {
    const spark = document.createElement("span");
    spark.className = "nav-petal-spark";
    spark.style.left = `${x}px`;
    spark.style.top = `${y}px`;
    spark.style.setProperty("--burst-x", `${vector.x}px`);
    spark.style.setProperty("--burst-y", `${vector.y}px`);
    document.body.appendChild(spark);
    window.setTimeout(() => spark.remove(), 680);
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target.isContentEditable
  ) {
    return true;
  }
  return Boolean(
    target.closest(
      'input, textarea, [contenteditable="true"], [contenteditable=""]',
    ),
  );
}

function resolveOriginalImageSrc(img: HTMLImageElement): string | null {
  const raw = img.currentSrc || img.src;
  if (!raw) return null;

  try {
    const parsed = new URL(raw, window.location.origin);
    if (parsed.pathname === "/_next/image") {
      const innerUrl = parsed.searchParams.get("url");
      if (innerUrl) {
        return new URL(innerUrl, window.location.origin).href;
      }
    }
    return parsed.href;
  } catch {
    return raw;
  }
}

function clampPosition(
  rawX: number,
  rawY: number,
  width: number,
  height: number,
): { x: number; y: number } {
  const maxX = Math.max(
    VIEWPORT_PADDING,
    window.innerWidth - width - VIEWPORT_PADDING,
  );
  const maxY = Math.max(
    VIEWPORT_PADDING,
    window.innerHeight - height - VIEWPORT_PADDING,
  );

  return {
    x: Math.min(Math.max(VIEWPORT_PADDING, rawX), maxX),
    y: Math.min(Math.max(VIEWPORT_PADDING, rawY), maxY),
  };
}

export function SiteContextMenu() {
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const utils = trpc.useUtils();
  const {
    accent,
    isDark,
    motionLevel,
    petalsEnabled,
    setAccent,
    toggleThemeWithTransition,
  } = useBlogTheme();

  const musicSnapshot = useSyncExternalStore(
    subscribeMusicSnapshot,
    getMusicSnapshot,
    getServerMusicSnapshot,
  );

  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [toastText, setToastText] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const activeMenu = menu && menu.openedPathname === pathname ? menu : null;
  const isStudio = pathname.startsWith("/studio");

  const showToast = useCallback((message: string) => {
    setToastText(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastText(null);
      toastTimerRef.current = null;
    }, 1850);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    function handleContextMenu(event: MouseEvent) {
      // Shift + Right-Click always preserves the browser's native context menu.
      if (event.shiftKey) {
        setMenu(null);
        return;
      }

      const target = event.target as HTMLElement | null;

      // Preserve native Cut/Copy/Paste/Spellcheck on inputs & rich-text editors.
      if (isEditableTarget(target)) {
        setMenu(null);
        return;
      }

      // Yield to scoped custom context menus (e.g. Studio document tree).
      if (target?.closest("[data-custom-context-menu]")) {
        setMenu(null);
        return;
      }

      event.preventDefault();

      const selectedText = window.getSelection()?.toString().trim() ?? "";
      const anchor = target?.closest("a[href]") as HTMLAnchorElement | null;
      const linkHref = anchor?.href ? anchor.href : null;
      const imageEl = target?.closest("img") as HTMLImageElement | null;
      const imageSrc = imageEl ? resolveOriginalImageSrc(imageEl) : null;

      let estimatedHeight = 330;
      if (selectedText) estimatedHeight += 76;
      if (linkHref) estimatedHeight += 76;
      if (imageSrc) estimatedHeight += 76;
      if (musicSnapshot.available) estimatedHeight += 56;

      const clamped = clampPosition(
        event.clientX,
        event.clientY,
        MENU_WIDTH,
        estimatedHeight,
      );

      if (motionLevel === "full" && petalsEnabled) {
        spawnContextPetals(event.clientX, event.clientY);
      }

      setMenu({
        imageSrc,
        linkHref,
        openedPathname: pathname,
        rawX: event.clientX,
        rawY: event.clientY,
        selectedText,
        x: clamped.x,
        y: clamped.y,
      });
    }

    window.addEventListener("contextmenu", handleContextMenu);
    return () => window.removeEventListener("contextmenu", handleContextMenu);
  }, [motionLevel, musicSnapshot.available, pathname, petalsEnabled]);

  useEffect(() => {
    if (!activeMenu) return;

    const node = menuRef.current;
    const observer = node
      ? new ResizeObserver(() => {
          const rect = node.getBoundingClientRect();
          const nextPos = clampPosition(
            activeMenu.rawX,
            activeMenu.rawY,
            rect.width || MENU_WIDTH,
            rect.height,
          );
          if (
            Math.abs(nextPos.x - activeMenu.x) > 1 ||
            Math.abs(nextPos.y - activeMenu.y) > 1
          ) {
            setMenu((current) =>
              current ? { ...current, x: nextPos.x, y: nextPos.y } : null,
            );
          }
        })
      : null;

    if (node && observer) {
      observer.observe(node);
    }

    function handleMouseDown(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenu(null);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenu(null);
      }
    }

    function closeMenu() {
      setMenu(null);
    }

    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", closeMenu, {
      capture: true,
      passive: true,
    });
    window.addEventListener("resize", closeMenu);

    return () => {
      observer?.disconnect();
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", closeMenu, { capture: true });
      window.removeEventListener("resize", closeMenu);
    };
  }, [activeMenu]);

  async function copyToClipboard(value: string, successLabel: string) {
    try {
      await navigator.clipboard.writeText(value);
      showToast(successLabel);
    } catch {
      showToast("复制失败，请检查浏览器剪贴板权限");
    }
    setMenu(null);
  }

  async function handleRandomPost() {
    setMenu(null);
    try {
      const posts = await utils.blog.searchIndex.fetch(
        { limit: 80 },
        { staleTime: 1000 * 60 * 10 },
      );
      if (!posts || posts.length === 0) {
        router.push("/posts");
        return;
      }

      const currentSlug = pathname.startsWith("/posts/")
        ? pathname.slice("/posts/".length)
        : null;
      const candidates =
        posts.length > 1 && currentSlug
          ? posts.filter((item) => item.slug !== currentSlug)
          : posts;
      const picked =
        candidates[Math.floor(Math.random() * candidates.length)] ?? posts[0];

      showToast(`漫游至《${picked.title}》`);
      router.push(`/posts/${picked.slug}`);
    } catch {
      router.push("/posts");
    }
  }

  const hasContextItems = Boolean(
    activeMenu &&
      (activeMenu.selectedText || activeMenu.linkHref || activeMenu.imageSrc),
  );

  const selectionPreview = activeMenu?.selectedText
    ? activeMenu.selectedText.length > 10
      ? `${activeMenu.selectedText.slice(0, 10)}…`
      : activeMenu.selectedText
    : "";

  return (
    <>
      <AnimatePresence>
        {activeMenu ? (
          <motion.div
            key="site-context-menu"
            ref={menuRef}
            role="menu"
            aria-label="晴空书房快捷右键菜单"
            onContextMenu={(event) => {
              if (!event.shiftKey) {
                event.preventDefault();
              }
            }}
            initial={
              motionLevel === "off"
                ? { opacity: 1 }
                : { opacity: 0, scale: 0.94, y: 5 }
            }
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={
              motionLevel === "off"
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.96, y: 3 }
            }
            transition={{
              duration: motionLevel === "subtle" ? 0.12 : 0.16,
              ease: [0.22, 1, 0.36, 1],
            }}
            style={{
              left: activeMenu.x,
              top: activeMenu.y,
              width: MENU_WIDTH,
            }}
            className="anime-glass fixed z-[95] overflow-hidden rounded-2xl p-2 text-slate-700 shadow-2xl shadow-slate-950/18 select-none dark:text-slate-100 dark:shadow-black/60"
          >
            {/* Subtle top anime shimmer accent line */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-accent-400/80 via-sky-400/70 to-accent-400/80"
            />

            {/* Top quick navigation icon bar */}
            <div className="grid grid-cols-4 gap-1 pb-1.5">
              <button
                type="button"
                role="menuitem"
                title="后退"
                aria-label="后退"
                onClick={() => {
                  setMenu(null);
                  window.history.back();
                }}
                className="grid h-8 place-items-center rounded-xl text-slate-600 transition hover:bg-accent-50 hover:text-accent-600 dark:text-slate-300 dark:hover:bg-accent-500/20 dark:hover:text-accent-200"
              >
                <ArrowLeft className="size-4" />
              </button>
              <button
                type="button"
                role="menuitem"
                title="前进"
                aria-label="前进"
                onClick={() => {
                  setMenu(null);
                  window.history.forward();
                }}
                className="grid h-8 place-items-center rounded-xl text-slate-600 transition hover:bg-accent-50 hover:text-accent-600 dark:text-slate-300 dark:hover:bg-accent-500/20 dark:hover:text-accent-200"
              >
                <ArrowRight className="size-4" />
              </button>
              <button
                type="button"
                role="menuitem"
                title="刷新页面"
                aria-label="刷新页面"
                onClick={() => {
                  setMenu(null);
                  router.refresh();
                  showToast("已刷新当前视图 ✨");
                }}
                className="grid h-8 place-items-center rounded-xl text-slate-600 transition hover:bg-accent-50 hover:text-accent-600 dark:text-slate-300 dark:hover:bg-accent-500/20 dark:hover:text-accent-200"
              >
                <RotateCw className="size-3.5" />
              </button>
              <button
                type="button"
                role="menuitem"
                title="回到顶部"
                aria-label="回到顶部"
                onClick={() => {
                  setMenu(null);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className="grid h-8 place-items-center rounded-xl text-slate-600 transition hover:bg-accent-50 hover:text-accent-600 dark:text-slate-300 dark:hover:bg-accent-500/20 dark:hover:text-accent-200"
              >
                <ArrowUp className="size-4" />
              </button>
            </div>

            {/* Dynamic contextual actions (selection / link / image) */}
            {hasContextItems ? (
              <div className="space-y-0.5 border-t border-slate-200/70 py-1.5 dark:border-white/10">
                {activeMenu.selectedText ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() =>
                        void copyToClipboard(
                          activeMenu.selectedText,
                          "已复制选中文字 ✨",
                        )
                      }
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition hover:bg-accent-50 hover:text-accent-700 dark:hover:bg-accent-500/20 dark:hover:text-accent-200"
                    >
                      <Copy className="size-3.5 shrink-0 text-accent-500" />
                      <span className="truncate">复制选中文字</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const text = activeMenu.selectedText;
                        setMenu(null);
                        openGlobalSearch(text);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition hover:bg-accent-50 hover:text-accent-700 dark:hover:bg-accent-500/20 dark:hover:text-accent-200"
                    >
                      <Search className="size-3.5 shrink-0 text-accent-500" />
                      <span className="truncate">
                        站内搜索「{selectionPreview}」
                      </span>
                    </button>
                  </>
                ) : null}

                {activeMenu.linkHref ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const href = activeMenu.linkHref;
                        setMenu(null);
                        if (href) {
                          window.open(href, "_blank", "noopener,noreferrer");
                        }
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition hover:bg-accent-50 hover:text-accent-700 dark:hover:bg-accent-500/20 dark:hover:text-accent-200"
                    >
                      <ExternalLink className="size-3.5 shrink-0 text-accent-500" />
                      <span className="truncate">新标签页打开链接</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() =>
                        activeMenu.linkHref
                          ? void copyToClipboard(
                              activeMenu.linkHref,
                              "已复制链接地址 ✨",
                            )
                          : undefined
                      }
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition hover:bg-accent-50 hover:text-accent-700 dark:hover:bg-accent-500/20 dark:hover:text-accent-200"
                    >
                      <Link2 className="size-3.5 shrink-0 text-accent-500" />
                      <span className="truncate">复制链接地址</span>
                    </button>
                  </>
                ) : null}

                {activeMenu.imageSrc ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const src = activeMenu.imageSrc;
                        setMenu(null);
                        if (src) {
                          window.open(src, "_blank", "noopener,noreferrer");
                        }
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition hover:bg-accent-50 hover:text-accent-700 dark:hover:bg-accent-500/20 dark:hover:text-accent-200"
                    >
                      <ImageIcon className="size-3.5 shrink-0 text-accent-500" />
                      <span className="truncate">新标签页查看原图</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() =>
                        activeMenu.imageSrc
                          ? void copyToClipboard(
                              activeMenu.imageSrc,
                              "已复制图片地址 ✨",
                            )
                          : undefined
                      }
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition hover:bg-accent-50 hover:text-accent-700 dark:hover:bg-accent-500/20 dark:hover:text-accent-200"
                    >
                      <Copy className="size-3.5 shrink-0 text-accent-500" />
                      <span className="truncate">复制图片地址</span>
                    </button>
                  </>
                ) : null}
              </div>
            ) : null}

            {/* Live Music Capsule Strip (works for both Studio player and guest BGM) */}
            {musicSnapshot.available ? (
              <div className="border-t border-slate-200/70 py-1.5 dark:border-white/10">
                <div className="flex items-center gap-2 rounded-xl bg-surface-muted/85 px-2.5 py-1.5 dark:bg-white/[0.06]">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-gradient-to-br from-accent-500 to-sky-400 text-white shadow-sm">
                    <Disc3
                      className={cn(
                        "size-3.5",
                        musicSnapshot.isPlaying && "animate-vinyl-spin",
                      )}
                    />
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (musicSnapshot.source === "studio") {
                        setMenu(null);
                        dispatchMusicCommand("open-library");
                      } else {
                        dispatchMusicCommand("toggle");
                      }
                    }}
                    className="min-w-0 flex-1 text-left"
                    title={
                      musicSnapshot.source === "studio"
                        ? "打开创作室音乐库"
                        : `${musicSnapshot.title} - ${musicSnapshot.artist}`
                    }
                  >
                    <p className="truncate text-[11px] font-bold leading-tight text-slate-800 dark:text-white">
                      {musicSnapshot.title || "晴空书房 BGM"}
                    </p>
                    <p className="truncate text-[10px] text-slate-400">
                      {musicSnapshot.artist || "轻音乐漫游"}
                    </p>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    aria-label={musicSnapshot.isPlaying ? "暂停音乐" : "播放音乐"}
                    title={musicSnapshot.isPlaying ? "暂停" : "播放"}
                    onClick={() => dispatchMusicCommand("toggle")}
                    className="grid size-7 shrink-0 place-items-center rounded-full text-slate-600 transition hover:bg-accent-50 hover:text-accent-600 dark:text-slate-200 dark:hover:bg-white/10"
                  >
                    {musicSnapshot.isPlaying ? (
                      <Pause className="size-3.5" />
                    ) : (
                      <Play className="ml-0.5 size-3.5" />
                    )}
                  </button>
                  {musicSnapshot.canNext ? (
                    <button
                      type="button"
                      role="menuitem"
                      aria-label="下一首音乐"
                      title="下一首"
                      onClick={() => dispatchMusicCommand("next")}
                      className="grid size-7 shrink-0 place-items-center rounded-full text-slate-600 transition hover:bg-accent-50 hover:text-accent-600 dark:text-slate-200 dark:hover:bg-white/10"
                    >
                      <SkipForward className="size-3.5" />
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}

            {/* Primary site actions & navigation */}
            <div className="space-y-0.5 border-t border-slate-200/70 py-1.5 dark:border-white/10">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(null);
                  openGlobalSearch();
                }}
                className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition hover:bg-accent-50 hover:text-accent-700 dark:hover:bg-accent-500/20 dark:hover:text-accent-200"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Search className="size-3.5 text-accent-500" />
                  <span>站内搜索</span>
                </span>
                <kbd className="rounded-md border border-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] font-normal text-slate-400 dark:border-white/12">
                  ⌘K
                </kbd>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => void handleRandomPost()}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition hover:bg-accent-50 hover:text-accent-700 dark:hover:bg-accent-500/20 dark:hover:text-accent-200"
              >
                <Shuffle className="size-3.5 text-accent-500" />
                <span>随机漫游文章</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  void copyToClipboard(
                    window.location.href,
                    "已复制本页链接 ✨",
                  )
                }
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition hover:bg-accent-50 hover:text-accent-700 dark:hover:bg-accent-500/20 dark:hover:text-accent-200"
              >
                <Share2 className="size-3.5 text-accent-500" />
                <span>复制本页链接</span>
              </button>

              <div className="grid grid-cols-3 gap-1 pt-1">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenu(null);
                    router.push("/posts");
                  }}
                  className="flex flex-col items-center gap-1 rounded-xl bg-surface-muted/65 px-2 py-1.5 text-[11px] font-semibold text-slate-600 transition hover:bg-accent-50 hover:text-accent-700 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-accent-500/20 dark:hover:text-accent-200"
                >
                  <BookOpen className="size-3.5 text-accent-500" />
                  <span>归档</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenu(null);
                    router.push("/friends");
                  }}
                  className="flex flex-col items-center gap-1 rounded-xl bg-surface-muted/65 px-2 py-1.5 text-[11px] font-semibold text-slate-600 transition hover:bg-accent-50 hover:text-accent-700 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-accent-500/20 dark:hover:text-accent-200"
                >
                  <HeartHandshake className="size-3.5 text-accent-500" />
                  <span>友链</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenu(null);
                    router.push(isStudio ? "/" : "/studio");
                  }}
                  className="flex flex-col items-center gap-1 rounded-xl bg-surface-muted/65 px-2 py-1.5 text-[11px] font-semibold text-slate-600 transition hover:bg-accent-50 hover:text-accent-700 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-accent-500/20 dark:hover:text-accent-200"
                >
                  {isStudio ? (
                    <>
                      <Home className="size-3.5 text-accent-500" />
                      <span>书房</span>
                    </>
                  ) : (
                    <>
                      <PenLine className="size-3.5 text-accent-500" />
                      <span>创作室</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Theme ripple switch & 4-color Japanese palette dots */}
            <div className="space-y-1.5 border-t border-slate-200/70 pt-1.5 dark:border-white/10">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const origin = { x: activeMenu.rawX, y: activeMenu.rawY };
                  setMenu(null);
                  toggleThemeWithTransition(origin);
                }}
                className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition hover:bg-accent-50 hover:text-accent-700 dark:hover:bg-accent-500/20 dark:hover:text-accent-200"
              >
                <span className="inline-flex items-center gap-2.5">
                  {isDark ? (
                    <Sun className="size-3.5 text-amber-400" />
                  ) : (
                    <Moon className="size-3.5 text-accent-500" />
                  )}
                  <span>{isDark ? "切换晴空日间" : "切换星夜模式"}</span>
                </span>
                <span className="text-[10px] font-normal text-slate-400">
                  {isDark ? "Light" : "Dark"}
                </span>
              </button>

              <div className="flex items-center justify-between rounded-xl bg-surface-muted/65 px-2.5 py-1.5 dark:bg-white/[0.04]">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-300">
                  <Sparkles className="size-3 text-accent-500" />
                  主题色盘
                </span>
                <div className="flex items-center gap-1.5">
                  {accentThemes.map((option) => {
                    const selected = option.id === accent;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={selected}
                        aria-label={`切换色盘：${option.label}`}
                        title={option.label}
                        onClick={() => {
                          setAccent(option.id);
                          showToast(`色盘已切换为「${option.label}」`);
                        }}
                        className={cn(
                          "grid size-5 place-items-center rounded-full text-white shadow-sm transition-transform hover:scale-110",
                          selected &&
                            "ring-2 ring-accent-400 ring-offset-1 ring-offset-white dark:ring-offset-slate-900",
                        )}
                        style={{
                          background: `linear-gradient(135deg, ${option.swatch}, ${option.secondary})`,
                        }}
                      >
                        {selected ? <Check className="size-2.5" /> : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Subtle escape-hatch hint */}
            <div className="mt-1.5 flex items-center justify-between px-1.5 text-[10px] text-slate-400/90 dark:text-slate-500">
              <span>晴空书房</span>
              <span>Shift + 右键原生菜单</span>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Lightweight anime-glass feedback toast */}
      <AnimatePresence>
        {toastText ? (
          <motion.div
            key={toastText}
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="anime-glass pointer-events-none fixed bottom-6 left-1/2 z-[96] flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold text-slate-800 shadow-lg dark:text-white"
          >
            <Sparkles className="size-3.5 text-accent-500" />
            <span>{toastText}</span>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </>
  );
}
