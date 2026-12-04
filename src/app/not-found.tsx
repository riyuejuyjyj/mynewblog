import { BookOpen, Compass, HeartHandshake, Home, Sparkles } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import { HeroWaves } from "@/components/layout/hero-waves";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { blogConfig } from "@/config/site";

export default function NotFound() {
  return (
    <div className="anime-page-bg flex min-h-screen flex-col bg-background text-foreground">
      <SiteHeader overlayHero />

      <section className="relative flex h-[38svh] min-h-[260px] max-h-[360px] items-center justify-center overflow-hidden">
        <Image
          alt="晴空书房日间插画"
          className="object-cover object-center transition-opacity duration-700 dark:opacity-0"
          fill
          priority
          sizes="100vw"
          src={blogConfig.images.heroDay}
        />
        <Image
          alt="晴空书房夜景插画"
          className="object-cover object-center opacity-0 transition-opacity duration-700 dark:opacity-100"
          fill
          priority
          sizes="100vw"
          src={blogConfig.images.heroNight}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-slate-950/55 via-slate-950/32 to-slate-950/62" />

        <div className="relative z-10 mx-auto max-w-2xl px-5 pt-10 text-center text-white">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-white/28 bg-white/14 px-3.5 py-1 font-mono text-xs font-medium backdrop-blur-md">
            <Compass className="size-3.5 text-pink-200" />
            <span>404 · NOT FOUND</span>
          </div>
          <h1 className="mt-3.5 font-serif text-3xl font-bold tracking-tight drop-shadow sm:text-4xl">
            迷路在樱花与晴空之间
          </h1>
        </div>

        <HeroWaves />
      </section>

      <main className="mx-auto flex w-full max-w-3xl flex-1 items-center px-4 py-10 sm:px-6 sm:py-14">
        <section className="anime-card w-full p-7 text-center sm:p-10">
          <div className="mx-auto grid size-16 place-items-center rounded-3xl bg-accent-50 text-accent-500 shadow-inner dark:bg-accent-500/18 dark:text-accent-300">
            <Sparkles className="size-8" />
          </div>

          <p className="mt-4 font-mono text-xs font-semibold tracking-widest text-accent-500">
            PAGE MISSING · 书页暂缺
          </p>
          <h2 className="mt-2 font-serif text-2xl font-bold text-slate-900 dark:text-white">
            你翻开的这一页似乎被海风吹走了
          </h2>
          <p className="mx-auto mt-3 max-w-md text-balance text-sm leading-7 text-slate-600 dark:text-slate-300">
            这个链接可能已经更改，或者对应的笔记还在创作室里慢慢打磨草稿。不如先回书房喝杯茶，看看其他已经公开的章节？
          </p>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/"
              className="inline-flex h-10 items-center gap-2 rounded-full bg-gradient-to-r from-accent-500 to-sky-400 px-5 text-sm font-semibold text-white shadow-sm shadow-accent-500/25 transition hover:-translate-y-0.5"
            >
              <Home className="size-4" />
              回到书房首页
            </Link>
            <Link
              href="/posts"
              className="inline-flex h-10 items-center gap-2 rounded-full border border-slate-200/80 bg-surface px-5 text-sm font-semibold text-slate-700 transition hover:border-accent-300 hover:text-accent-600 dark:border-white/12 dark:bg-white/[0.05] dark:text-slate-200 dark:hover:border-accent-400/40 dark:hover:text-accent-200"
            >
              <BookOpen className="size-4 text-accent-500" />
              浏览文章归档
            </Link>
            <Link
              href="/friends"
              className="inline-flex h-10 items-center gap-2 rounded-full border border-slate-200/80 bg-surface px-5 text-sm font-semibold text-slate-700 transition hover:border-accent-300 hover:text-accent-600 dark:border-white/12 dark:bg-white/[0.05] dark:text-slate-200 dark:hover:border-accent-400/40 dark:hover:text-accent-200"
            >
              <HeartHandshake className="size-4 text-accent-500" />
              同好友人帐
            </Link>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
