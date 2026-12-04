import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { hasDatabase } from "@/db";

export const providerSchema = z.enum(["manual", "wy", "tx", "kg", "kw", "mg"]);
export const pluginProviderSchema = z.enum([
  "wy",
  "kw",
  "kg",
  "tx",
  "mg",
  "bilibili",
]);
export const libraryItemProviderSchema = z.enum([
  "manual",
  "wy",
  "tx",
  "kg",
  "kw",
  "mg",
  "bilibili",
]);
export const sourceProviderSchema = z.enum(["wy", "tx", "kg", "kw", "mg"]);
export const qualitySchema = z.enum(["128k", "320k", "flac"]);

export const MAX_SOURCE_CODE_BYTES = 512 * 1024;
export const MAX_COVER_BYTES = 6 * 1024 * 1024;
export const MAX_AUDIO_BYTES = 80 * 1024 * 1024;
export const QING_MUSIC_RESOLVE_TIMEOUT_MS = 12_000;
export const QING_MUSIC_RESOLVE_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";
export const QQ_MUSIC_PLAYLIST_IMPORT_LIMIT = 2000;
export const CHANGQING_MANIFEST_URL =
  "https://13413.kstore.vip/lxmusic/changqing.json";
export const CHANGQING_SOURCE_NAME = "长青 SVIP 音源";
export const CHANGQING_SOURCE_PATH =
  "E:/tools/talk/xwechat_files/wxid_7o71z0me71h922_adb4/msg/file/2026-05/【推荐】长青SVIP音源v1.2.0（全平台支持无损）.js";

export const trackInput = z.object({
  id: z.string().optional(),
  title: z.string().min(1).max(160),
  artist: z.string().min(1).max(160).default("Unknown Artist"),
  album: z.string().max(160).default(""),
  coverUrl: z.string().url().or(z.literal("")).default(""),
  audioUrl: z.string().url().or(z.literal("")).default(""),
  lyric: z.string().max(20000).default(""),
  provider: providerSchema.default("manual"),
  sourceSongId: z.string().max(120).default(""),
  quality: qualitySchema.default("320k"),
  sortOrder: z.number().int().min(0).max(9999).default(0),
  enabled: z.boolean().default(true),
});

export const musicLibraryItemInput = z.object({
  album: z.string().max(180).default(""),
  artist: z.string().min(1).max(180).default("Unknown Artist"),
  audioUrl: z.string().url().or(z.literal("")).default(""),
  coverUrl: z.string().url().or(z.literal("")).default(""),
  itemKey: z.string().min(1).max(260),
  itemKind: z.enum(["track", "candidate"]).default("track"),
  lyric: z.string().max(20000).default(""),
  provider: libraryItemProviderSchema.default("manual"),
  quality: qualitySchema.default("320k"),
  sourceSongId: z.string().max(180).default(""),
  title: z.string().min(1).max(180),
  trackId: z.string().max(120).optional(),
});
export type MusicLibraryItemInput = z.infer<typeof musicLibraryItemInput>;

export const musicDownloadInput = musicLibraryItemInput.extend({
  candidate: z
    .object({
      album: z.string().default(""),
      artist: z.string().default(""),
      artwork: z.string().default(""),
      duration: z.number().default(0),
      id: z.string().min(1),
      raw: z.record(z.string(), z.unknown()),
      source: pluginProviderSchema,
      title: z.string().min(1),
    })
    .optional(),
});

export const seedTracks = [
  {
    id: "seed-midnight-refactor",
    title: "Midnight Refactor",
    artist: "MyNewBlog Lab",
    album: "Studio Drafts",
    coverUrl:
      "https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?auto=format&fit=crop&w=900&q=80",
    audioUrl:
      "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3",
    lyric:
      "[00:00.00] Midnight Refactor\n[00:08.00] Keep the page breathing\n[00:16.00] Let the editor glow",
    provider: "manual",
    sourceSongId: "",
    quality: "320k",
    sortOrder: 0,
    enabled: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
] as const;

export function assertDatabase() {
  if (!hasDatabase) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Music studio needs DATABASE_URL to write tracks.",
    });
  }
}
