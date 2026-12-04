"use client";

import { Home, RotateCcw, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";

import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";

export default function GlobalSegmentError({
  error,
  reset,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  unstable_retry?: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  function handleRetry() {
    if (typeof unstable_retry === "function") {
      unstable_retry();
      return;
    }
    reset();
  }

  return (
    <div className="anime-page-bg flex min-h-screen flex-col bg-background text-foreground">
      <SiteHeader overlayHero={false} />

      <main className="mx-auto flex w-full max-w-2xl flex-1 items-center px-4 pt-24 pb-12 sm:px-6">
        <section className="anime-card w-full p-7 text-center sm:p-10">
          <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-rose-50 text-rose-500 dark:bg-rose-500/15 dark:text-rose-300">
            <Sparkles className="size-7" />
          </div>

          <h1 className="mt-4 font-serif text-2xl font-bold text-slate-900 dark:text-white">
            书房刚刚起了一阵小风波
          </h1>
          <p className="mx-auto mt-2.5 max-w-md text-balance text-sm leading-7 text-slate-600 dark:text-slate-300">
            当前页面在加载数据或渲染时遇到了临时异常。你可以点击下方按钮重新尝试，或先返回首页继续浏览。
          </p>

          {error.digest ? (
            <p className="mt-3 font-mono text-[11px] text-slate-400">
              诊断标识：{error.digest}
            </p>
          ) : null}

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleRetry}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-gradient-to-r from-accent-500 to-sky-400 px-5 text-sm font-semibold text-white shadow-sm shadow-accent-500/25 transition hover:-translate-y-0.5"
            >
              <RotateCcw className="size-4" />
              重新加载页面
            </button>
            <Link
              href="/"
              className="inline-flex h-10 items-center gap-2 rounded-full border border-slate-200/80 bg-surface px-5 text-sm font-semibold text-slate-700 transition hover:border-accent-300 hover:text-accent-600 dark:border-white/12 dark:bg-white/[0.05] dark:text-slate-200"
            >
              <Home className="size-4 text-accent-500" />
              返回首页
            </Link>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
