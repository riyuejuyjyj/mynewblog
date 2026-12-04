import { TRPCError } from "@trpc/server";
import { asc, desc, eq } from "drizzle-orm";
import { z } from "zod";

import { hasDatabase } from "@/db";
import { musicTracks } from "@/db/schema";
import { runLxSourceDryRun } from "@/lib/lx-source-lab";
import {
  getMusicPluginDefinitions,
  searchMusicPlugins,
} from "@/lib/music-plugins";
import {
  getEnabledQingMusicProviderIds,
  type QingMusicProviderId,
} from "@/lib/qing-music";
import {
  resolveWithConfiguredSource,
  toPublicTrack,
} from "@/server/music/mappers-and-r2";
import { musicPlaylistAndLibraryProcedures } from "@/server/music/playlist-procedures";
import {
  filterSearchDefinitions,
  getConfiguredSearchDefinitions,
  makeBuiltInProviderResolveErrorMessage,
  resolveBuiltInLyricWithFallback,
  resolveBuiltInProviderAudio,
  toErrorMessage,
} from "@/server/music/qing-resolvers";
import {
  assertDatabase,
  pluginProviderSchema,
  providerSchema,
  qualitySchema,
  seedTracks,
  sourceProviderSchema,
  trackInput,
} from "@/server/music/schemas";
import { musicSourceProcedures } from "@/server/music/source-procedures";
import {
  createTRPCRouter,
  publicProcedure,
  studioProcedure,
} from "@/server/trpc";

export const musicRouter = createTRPCRouter({
  plugins: studioProcedure.query(() => getMusicPluginDefinitions()),

  ...musicPlaylistAndLibraryProcedures,
  ...musicSourceProcedures,

  playlist: publicProcedure
    .input(
      z
        .object({
          includeDisabled: z.boolean().default(false),
          limit: z.number().int().min(1).max(100).default(50),
        })
        .default({ includeDisabled: false, limit: 50 }),
    )
    .query(async ({ ctx, input }) => {
      if (!hasDatabase) {
        return seedTracks.filter(
          (track) => input.includeDisabled || track.enabled,
        );
      }

      try {
        const rows = await ctx.db
          .select()
          .from(musicTracks)
          .where(
            input.includeDisabled ? undefined : eq(musicTracks.enabled, true),
          )
          .orderBy(asc(musicTracks.sortOrder), desc(musicTracks.createdAt))
          .limit(input.limit);

        return rows.map(toPublicTrack);
      } catch {
        return seedTracks.filter(
          (track) => input.includeDisabled || track.enabled,
        );
      }
    }),

  upsertTrack: studioProcedure
    .input(trackInput)
    .mutation(async ({ ctx, input }) => {
      assertDatabase();

      const values = {
        title: input.title.trim(),
        artist: input.artist.trim(),
        album: input.album.trim(),
        coverUrl: input.coverUrl.trim(),
        audioUrl: input.audioUrl.trim(),
        lyric: input.lyric,
        provider: input.provider,
        sourceSongId: input.sourceSongId.trim(),
        quality: input.quality,
        sortOrder: input.sortOrder,
        enabled: input.enabled,
        createdBy: ctx.session.user.id,
      };

      if (input.id) {
        const [updated] = await ctx.db
          .update(musicTracks)
          .set(values)
          .where(eq(musicTracks.id, input.id))
          .returning({ id: musicTracks.id });

        return { id: updated.id };
      }

      const [created] = await ctx.db
        .insert(musicTracks)
        .values(values)
        .returning({ id: musicTracks.id });

      return { id: created.id };
    }),

  deleteTrack: studioProcedure
    .input(z.object({ id: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      assertDatabase();
      await ctx.db.delete(musicTracks).where(eq(musicTracks.id, input.id));
      return { ok: true };
    }),

  sourceLab: studioProcedure
    .input(
      z.object({
        provider: sourceProviderSchema.default("wy"),
        quality: qualitySchema.default("320k"),
        songId: z.string().min(1).max(160).default("dry-run-id"),
        sourcePath: z.string().min(1).max(600),
      }),
    )
    .mutation(async ({ input }) =>
      runLxSourceDryRun({
        provider: input.provider,
        quality: input.quality,
        songId: input.songId,
        sourcePath: input.sourcePath,
      }),
    ),

  resolveTrack: studioProcedure
    .input(
      z.object({
        audioUrl: z.string().url().or(z.literal("")).default(""),
        album: z.string().max(160).default(""),
        artist: z.string().max(160).default(""),
        coverUrl: z.string().url().or(z.literal("")).default(""),
        provider: providerSchema.default("manual"),
        quality: qualitySchema.default("320k"),
        songId: z.string().max(160).default(""),
        sourcePath: z.string().max(600).default(""),
        title: z.string().max(160).default(""),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (input.provider === "manual") {
        if (!input.audioUrl) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Manual/R2 tracks require an audio URL.",
          });
        }
        return {
          audioUrl: input.audioUrl,
          provider: input.provider,
          quality: input.quality,
          sourceFileName: "manual",
          warnings: [],
        };
      }

      const songId = input.songId.trim();
      if (!songId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Platform playback requires a song id, hash, or mid.",
        });
      }

      const configuredResult = await resolveWithConfiguredSource(ctx, {
        provider: input.provider,
        quality: input.quality,
        songId,
      }).catch(() => null);

      if (configuredResult) return configuredResult;

      let builtInProviderErrorMessage = "";
      const builtInResult = await resolveBuiltInProviderAudio({
        provider: input.provider,
        quality: input.quality,
        songId,
      }).catch((error: unknown) => {
        builtInProviderErrorMessage = toErrorMessage(error);
        return null;
      });

      if (builtInResult) return builtInResult;

      throw new TRPCError({
        code: "BAD_REQUEST",
        message: makeBuiltInProviderResolveErrorMessage({
          lastErrorMessage: builtInProviderErrorMessage,
          provider: input.provider,
        }),
      });
    }),

  pluginSearch: studioProcedure
    .input(
      z.object({
        keyword: z.string().min(1).max(120),
        limit: z.number().int().min(1).max(50).default(20),
        providers: z.array(pluginProviderSchema).optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const searchDefinitions = filterSearchDefinitions(
        await getConfiguredSearchDefinitions(ctx),
        input.providers,
      );
      const requestedProviders =
        input.providers && input.providers.length > 0
          ? input.providers
          : searchDefinitions.map((definition) => definition.provider);

      return searchMusicPlugins({
        definitions: searchDefinitions,
        keyword: input.keyword,
        limit: input.limit,
        providers: requestedProviders,
      });
    }),

  resolvePluginTrack: studioProcedure
    .input(
      z.object({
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
        provider: pluginProviderSchema,
        quality: qualitySchema.default("320k"),
        songId: z.string().max(160).default(""),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        const searchDefinitions = await getConfiguredSearchDefinitions(ctx);
        const sourceProvider = sourceProviderSchema.safeParse(input.provider);
        const qingMusicEnabledProviders =
          await getEnabledQingMusicProviderIds().catch(
            () => new Set<QingMusicProviderId>(["kw", "kg", "wy", "tx"]),
          );
        const providerEnabled =
          searchDefinitions.some(
            (definition) => definition.provider === input.provider,
          ) ||
          (sourceProvider.success &&
            qingMusicEnabledProviders.has(sourceProvider.data));

        if (!providerEnabled) {
          throw new Error(input.provider + " search provider is disabled.");
        }

        if (!sourceProvider.success) {
          throw new Error(
            "Cloudflare production cannot execute " +
              input.provider +
              " server-side music plugins.",
          );
        }

        const songId = input.songId.trim();
        if (!songId) {
          throw new Error(
            "QingMusic playback requires a song id, hash, or mid.",
          );
        }

        const lyricPromise = resolveBuiltInLyricWithFallback({
          candidate: input.candidate,
          definitions: searchDefinitions,
          provider: sourceProvider.data,
          songId,
        }).catch(() => null);
        const buildLyricPayload = async () => {
          const lyricResult = await lyricPromise;
          return lyricResult
            ? {
                lyric: lyricResult.lyric,
                lyricSource: lyricResult.source,
              }
            : {};
        };
        const configuredResult = await resolveWithConfiguredSource(ctx, {
          provider: sourceProvider.data,
          quality: input.quality,
          songId,
        }).catch(() => null);

        if (configuredResult) {
          const lyricPayload = await buildLyricPayload();
          return {
            audioUrl: configuredResult.audioUrl,
            ...lyricPayload,
            source: input.provider,
            title: input.candidate?.title,
            warnings: [
              "Used configured source " +
                configuredResult.sourceFileName +
                ".",
              ...configuredResult.warnings,
            ],
          };
        }

        let builtInProviderErrorMessage = "";
        const builtInResult = await resolveBuiltInProviderAudio({
          provider: sourceProvider.data,
          quality: input.quality,
          songId,
        }).catch((error) => {
          builtInProviderErrorMessage = toErrorMessage(error);
          return null;
        });

        if (builtInResult) {
          const lyricPayload = await buildLyricPayload();
          const finalLyricPayload =
            "lyric" in lyricPayload && lyricPayload.lyric
              ? lyricPayload
              : builtInResult.lyric
                ? {
                    lyric: builtInResult.lyric,
                    lyricSource: sourceProvider.data,
                  }
                : {};

          return {
            audioUrl: builtInResult.audioUrl,
            ...finalLyricPayload,
            source: input.provider,
            title: input.candidate?.title,
            warnings: builtInResult.warnings,
          };
        }

        throw new Error(
          makeBuiltInProviderResolveErrorMessage({
            lastErrorMessage: builtInProviderErrorMessage,
            provider: sourceProvider.data,
          }),
        );
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "QingMusic online playback resolve failed; try another provider.",
        });
      }
    }),
});
