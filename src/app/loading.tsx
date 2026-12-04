import { Sparkles } from "lucide-react";

export default function Loading() {
  return (
    <div className="anime-page-bg min-h-screen bg-background text-foreground">
      {/* Subtle hero placeholder */}
      <div className="relative flex h-[38svh] min-h-[240px] max-h-[360px] items-center justify-center overflow-hidden bg-gradient-to-br from-accent-100/70 via-sky-100/55 to-violet-100/50 dark:from-slate-900 dark:via-[#11172a] dark:to-slate-950">
        <div className="inline-flex items-center gap-2 rounded-full border border-accent-200/70 bg-white/75 px-4 py-2 text-xs font-medium text-slate-600 shadow-sm backdrop-blur-md dark:border-white/12 dark:bg-white/[0.06] dark:text-slate-200">
          <Sparkles className="size-3.5 animate-pulse text-accent-500" />
          <span>正在推开晴空书房的窗...</span>
        </div>
      </div>

      {/* Content skeleton cards */}
      <div className="mx-auto grid max-w-6xl gap-6 px-4 py-10 sm:px-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-5">
          {[0, 1, 2].map((item) => (
            <div
              key={item}
              className="anime-card flex flex-col gap-4 overflow-hidden p-5 sm:flex-row"
            >
              <div className="h-44 w-full shrink-0 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-white/[0.06] sm:h-36 sm:w-56" />
              <div className="flex-1 space-y-3 py-1">
                <div className="h-3.5 w-28 animate-pulse rounded-full bg-accent-100/80 dark:bg-accent-500/20" />
                <div className="h-6 w-3/4 animate-pulse rounded-xl bg-slate-200/80 dark:bg-white/[0.08]" />
                <div className="h-4 w-full animate-pulse rounded-lg bg-slate-200/65 dark:bg-white/[0.05]" />
                <div className="h-4 w-2/3 animate-pulse rounded-lg bg-slate-200/65 dark:bg-white/[0.05]" />
              </div>
            </div>
          ))}
        </div>

        <div className="hidden space-y-5 lg:block">
          <div className="anime-card h-64 animate-pulse p-5" />
          <div className="anime-card h-44 animate-pulse p-5" />
        </div>
      </div>
    </div>
  );
}
