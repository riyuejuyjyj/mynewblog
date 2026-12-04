import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";

import { hasDatabase } from "@/db";
import {
  musicDownloads,
  musicFavorites,
  musicPlayHistory,
  musicPlaylistItems,
  musicPlaylists,
} from "@/db/schema";
import { deleteR2Object } from "@/lib/r2";
import {
  cacheAudioToR2,
  cacheCoverToR2,
  musicLibraryItemValues,
  musicPlaylistItemValues,
  toPublicDownloadWithStorage,
  toPublicFavorite,
  toPublicPlayHistory,
  toPublicPlaylist,
  toPublicPlaylistItem,
} from "@/server/music/mappers-and-r2";
import { resolveDownloadAudio } from "@/server/music/qing-resolvers";
import {
  extractQqMusicPlaylistId,
  fetchQqMusicPlaylist,
  trimMusicField,
} from "@/server/music/qq-playlist-import";
import {
  assertDatabase,
  musicDownloadInput,
  musicLibraryItemInput,
  QQ_MUSIC_PLAYLIST_IMPORT_LIMIT,
} from "@/server/music/schemas";
import { studioProcedure } from "@/server/trpc";

export const musicPlaylistAndLibraryProcedures = {
  favorites: studioProcedure.query(async ({ ctx }) => {
    if (!hasDatabase) return [];

    const rows = await ctx.db
      .select()
      .from(musicFavorites)
      .where(eq(musicFavorites.createdBy, ctx.session.user.id))
      .orderBy(desc(musicFavorites.createdAt))
      .catch(() => []);

    return rows.map(toPublicFavorite);
  }),

  toggleFavorite: studioProcedure
    .input(musicLibraryItemInput)
    .mutation(async ({ ctx, input }) => {
      assertDatabase();

      const [existing] = await ctx.db
        .select({ id: musicFavorites.id })
        .from(musicFavorites)
        .where(
          and(
            eq(musicFavorites.createdBy, ctx.session.user.id),
            eq(musicFavorites.itemKey, input.itemKey),
          ),
        )
        .limit(1);

      if (existing) {
        await ctx.db
          .delete(musicFavorites)
          .where(eq(musicFavorites.id, existing.id));

        return {
          favorite: null,
          itemKey: input.itemKey,
          liked: false,
        };
      }

      const [created] = await ctx.db
        .insert(musicFavorites)
        .values(musicLibraryItemValues(input, ctx.session.user.id))
        .returning();

      return {
        favorite: toPublicFavorite(created),
        itemKey: input.itemKey,
        liked: true,
      };
    }),

  playlists: studioProcedure.query(async ({ ctx }) => {
    if (!hasDatabase) return [];

    const playlists = await ctx.db
      .select()
      .from(musicPlaylists)
      .where(eq(musicPlaylists.createdBy, ctx.session.user.id))
      .orderBy(asc(musicPlaylists.sortOrder), desc(musicPlaylists.updatedAt))
      .catch(() => []);

    if (playlists.length === 0) return [];

    const items = await ctx.db
      .select()
      .from(musicPlaylistItems)
      .where(
        inArray(
          musicPlaylistItems.playlistId,
          playlists.map((playlist) => playlist.id),
        ),
      )
      .orderBy(
        asc(musicPlaylistItems.sortOrder),
        desc(musicPlaylistItems.createdAt),
      )
      .catch(() => []);

    return playlists.map((playlist) =>
      toPublicPlaylist(
        playlist,
        items.filter((item) => item.playlistId === playlist.id),
      ),
    );
  }),

  createPlaylist: studioProcedure
    .input(
      z.object({
        coverUrl: z.string().url().or(z.literal("")).default(""),
        description: z.string().max(500).default(""),
        name: z.string().min(1).max(80),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      assertDatabase();

      const [created] = await ctx.db
        .insert(musicPlaylists)
        .values({
          coverUrl: input.coverUrl.trim(),
          createdBy: ctx.session.user.id,
          description: input.description.trim(),
          name: input.name.trim(),
        })
        .returning();

      return toPublicPlaylist(created, []);
    }),

  importExternalPlaylist: studioProcedure
    .input(
      z.object({
        limit: z
          .number()
          .int()
          .min(1)
          .max(QQ_MUSIC_PLAYLIST_IMPORT_LIMIT)
          .default(QQ_MUSIC_PLAYLIST_IMPORT_LIMIT),
        url: z.string().min(1).max(1200),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      assertDatabase();

      const sourcePlaylistId = extractQqMusicPlaylistId(input.url);
      const importedPlaylist = await fetchQqMusicPlaylist({
        limit: input.limit,
        playlistId: sourcePlaylistId,
      });
      const uniqueItems = Array.from(
        new Map(
          importedPlaylist.items.map((item) => [item.itemKey, item]),
        ).values(),
      );
      const [createdPlaylist] = await ctx.db
        .insert(musicPlaylists)
        .values({
          coverUrl:
            importedPlaylist.coverUrl || uniqueItems[0]?.coverUrl || "",
          createdBy: ctx.session.user.id,
          description: trimMusicField(
            [
              `Imported from QQ Music playlist ${sourcePlaylistId}.`,
              importedPlaylist.description,
            ]
              .filter(Boolean)
              .join(" "),
            "",
            500,
          ),
          name: importedPlaylist.name,
        })
        .returning();

      if (uniqueItems.length > 0) {
        const values = uniqueItems.map((item, index) =>
          musicPlaylistItemValues(createdPlaylist.id, item, index),
        );

        await ctx.db
          .insert(musicPlaylistItems)
          .values(values)
          .onConflictDoUpdate({
            target: [
              musicPlaylistItems.playlistId,
              musicPlaylistItems.itemKey,
            ],
            set: {
              album: sql`excluded.album`,
              artist: sql`excluded.artist`,
              audioUrl: sql`excluded.audio_url`,
              coverUrl: sql`excluded.cover_url`,
              itemKind: sql`excluded.item_kind`,
              lyric: sql`excluded.lyric`,
              provider: sql`excluded.provider`,
              quality: sql`excluded.quality`,
              sortOrder: sql`excluded.sort_order`,
              sourceSongId: sql`excluded.source_song_id`,
              title: sql`excluded.title`,
              trackId: sql`excluded.track_id`,
            },
          });
      }

      const items = await ctx.db
        .select()
        .from(musicPlaylistItems)
        .where(eq(musicPlaylistItems.playlistId, createdPlaylist.id))
        .orderBy(
          asc(musicPlaylistItems.sortOrder),
          desc(musicPlaylistItems.createdAt),
        );
      const [playlist] = await ctx.db
        .select()
        .from(musicPlaylists)
        .where(eq(musicPlaylists.id, createdPlaylist.id))
        .limit(1);

      return {
        importedCount: items.length,
        playlist: toPublicPlaylist(playlist ?? createdPlaylist, items),
        provider: "tx" as const,
        skippedCount: Math.max(0, importedPlaylist.totalCount - items.length),
        sourcePlaylistId,
        totalCount: importedPlaylist.totalCount,
      };
    }),

  updatePlaylist: studioProcedure
    .input(
      z.object({
        coverUrl: z.string().max(1000).optional(),
        description: z.string().max(500).optional(),
        id: z.string().min(1),
        name: z.string().min(1).max(80).optional(),
        sortOrder: z.number().int().min(0).max(9999).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      assertDatabase();

      const [playlist] = await ctx.db
        .select()
        .from(musicPlaylists)
        .where(eq(musicPlaylists.id, input.id))
        .limit(1);

      if (!playlist || playlist.createdBy !== ctx.session.user.id) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Playlist was not found.",
        });
      }

      const name =
        input.name === undefined ? playlist.name : input.name.trim();
      if (!name) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Playlist name cannot be empty.",
        });
      }

      const [updated] = await ctx.db
        .update(musicPlaylists)
        .set({
          coverUrl:
            input.coverUrl === undefined
              ? playlist.coverUrl
              : input.coverUrl.trim(),
          description:
            input.description === undefined
              ? playlist.description
              : input.description.trim(),
          name,
          sortOrder:
            input.sortOrder === undefined
              ? playlist.sortOrder
              : input.sortOrder,
          updatedAt: new Date(),
        })
        .where(eq(musicPlaylists.id, input.id))
        .returning();

      const items = await ctx.db
        .select()
        .from(musicPlaylistItems)
        .where(eq(musicPlaylistItems.playlistId, input.id))
        .orderBy(
          asc(musicPlaylistItems.sortOrder),
          desc(musicPlaylistItems.createdAt),
        );

      return toPublicPlaylist(updated, items);
    }),

  deletePlaylist: studioProcedure
    .input(z.object({ id: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      assertDatabase();

      const [playlist] = await ctx.db
        .select()
        .from(musicPlaylists)
        .where(eq(musicPlaylists.id, input.id))
        .limit(1);

      if (!playlist || playlist.createdBy !== ctx.session.user.id) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Playlist was not found.",
        });
      }

      await ctx.db.delete(musicPlaylists).where(eq(musicPlaylists.id, input.id));
      return { deleted: true, id: input.id };
    }),

  addPlaylistItem: studioProcedure
    .input(
      z.object({
        item: musicLibraryItemInput,
        playlistId: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      assertDatabase();

      const [playlist] = await ctx.db
        .select()
        .from(musicPlaylists)
        .where(eq(musicPlaylists.id, input.playlistId))
        .limit(1);

      if (!playlist || playlist.createdBy !== ctx.session.user.id) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Playlist was not found.",
        });
      }

      const [{ count }] = await ctx.db
        .select({ count: sql<number>`count(*)::int` })
        .from(musicPlaylistItems)
        .where(eq(musicPlaylistItems.playlistId, input.playlistId));
      const values = musicPlaylistItemValues(input.playlistId, input.item, count);
      const [created] = await ctx.db
        .insert(musicPlaylistItems)
        .values(values)
        .onConflictDoUpdate({
          target: [
            musicPlaylistItems.playlistId,
            musicPlaylistItems.itemKey,
          ],
          set: {
            album: values.album,
            artist: values.artist,
            audioUrl: values.audioUrl,
            coverUrl: values.coverUrl,
            itemKind: values.itemKind,
            lyric: values.lyric,
            provider: values.provider,
            quality: values.quality,
            sourceSongId: values.sourceSongId,
            title: values.title,
            trackId: values.trackId,
          },
        })
        .returning();

      await ctx.db
        .update(musicPlaylists)
        .set({
          coverUrl: playlist.coverUrl || values.coverUrl,
          updatedAt: new Date(),
        })
        .where(eq(musicPlaylists.id, input.playlistId));

      return toPublicPlaylistItem(created);
    }),

  removePlaylistItem: studioProcedure
    .input(
      z.object({
        id: z.string().min(1),
        playlistId: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      assertDatabase();

      const [playlist] = await ctx.db
        .select()
        .from(musicPlaylists)
        .where(eq(musicPlaylists.id, input.playlistId))
        .limit(1);

      if (!playlist || playlist.createdBy !== ctx.session.user.id) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Playlist was not found.",
        });
      }

      await ctx.db
        .delete(musicPlaylistItems)
        .where(eq(musicPlaylistItems.id, input.id));

      await ctx.db
        .update(musicPlaylists)
        .set({ updatedAt: new Date() })
        .where(eq(musicPlaylists.id, input.playlistId));

      return { deleted: true, id: input.id };
    }),

  reorderPlaylistItems: studioProcedure
    .input(
      z.object({
        itemIds: z.array(z.string().min(1)).min(1).max(200),
        playlistId: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      assertDatabase();

      const [playlist] = await ctx.db
        .select()
        .from(musicPlaylists)
        .where(eq(musicPlaylists.id, input.playlistId))
        .limit(1);

      if (!playlist || playlist.createdBy !== ctx.session.user.id) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Playlist was not found.",
        });
      }

      const items = await ctx.db
        .select({ id: musicPlaylistItems.id })
        .from(musicPlaylistItems)
        .where(eq(musicPlaylistItems.playlistId, input.playlistId));
      const ownedItemIds = new Set(items.map((item) => item.id));
      const inputItemIds = new Set(input.itemIds);

      if (
        inputItemIds.size !== input.itemIds.length ||
        input.itemIds.length !== items.length ||
        input.itemIds.some((itemId) => !ownedItemIds.has(itemId))
      ) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Playlist order contains an unknown item.",
        });
      }

      await Promise.all(
        input.itemIds.map((itemId, index) =>
          ctx.db
            .update(musicPlaylistItems)
            .set({ sortOrder: index })
            .where(
              and(
                eq(musicPlaylistItems.id, itemId),
                eq(musicPlaylistItems.playlistId, input.playlistId),
              ),
            ),
        ),
      );

      await ctx.db
        .update(musicPlaylists)
        .set({ updatedAt: new Date() })
        .where(eq(musicPlaylists.id, input.playlistId));

      return { playlistId: input.playlistId, reordered: true };
    }),

  playHistory: studioProcedure
    .input(
      z
        .object({
          limit: z.number().int().min(1).max(80).default(40),
        })
        .default({ limit: 40 }),
    )
    .query(async ({ ctx, input }) => {
      if (!hasDatabase) return [];

      const rows = await ctx.db
        .select()
        .from(musicPlayHistory)
        .where(eq(musicPlayHistory.createdBy, ctx.session.user.id))
        .orderBy(desc(musicPlayHistory.playedAt))
        .limit(input.limit)
        .catch(() => []);

      return rows.map(toPublicPlayHistory);
    }),

  downloads: studioProcedure
    .input(
      z
        .object({
          limit: z.number().int().min(1).max(80).default(40),
        })
        .default({ limit: 40 }),
    )
    .query(async ({ ctx, input }) => {
      if (!hasDatabase) return [];

      const rows = await ctx.db
        .select()
        .from(musicDownloads)
        .where(eq(musicDownloads.createdBy, ctx.session.user.id))
        .orderBy(desc(musicDownloads.downloadedAt))
        .limit(input.limit)
        .catch(() => []);

      return Promise.all(rows.map(toPublicDownloadWithStorage));
    }),

  recordPlay: studioProcedure
    .input(musicLibraryItemInput)
    .mutation(async ({ ctx, input }) => {
      assertDatabase();

      const [created] = await ctx.db
        .insert(musicPlayHistory)
        .values(musicLibraryItemValues(input, ctx.session.user.id))
        .onConflictDoUpdate({
          target: [musicPlayHistory.createdBy, musicPlayHistory.itemKey],
          set: {
            album: input.album.trim(),
            artist: input.artist.trim() || "Unknown Artist",
            audioUrl: input.audioUrl.trim(),
            coverUrl: input.coverUrl.trim(),
            itemKind: input.itemKind,
            lyric: input.lyric,
            playedAt: new Date(),
            provider: input.provider,
            quality: input.quality,
            sourceSongId: input.sourceSongId.trim(),
            title: input.title.trim(),
            trackId: input.trackId?.trim() || null,
          },
        })
        .returning();

      return toPublicPlayHistory(created);
    }),

  prepareDownload: studioProcedure
    .input(musicDownloadInput)
    .mutation(async ({ ctx, input }) => {
      assertDatabase();

      const [existingDownload] = await ctx.db
        .select()
        .from(musicDownloads)
        .where(
          and(
            eq(musicDownloads.createdBy, ctx.session.user.id),
            eq(musicDownloads.itemKey, input.itemKey),
          ),
        )
        .limit(1);
      const audioResult = await resolveDownloadAudio(ctx, input);
      const coverResult = await cacheCoverToR2({
        coverUrl: input.coverUrl,
        itemKey: input.itemKey,
        title: input.title,
      });
      const audioCacheResult = await cacheAudioToR2({
        audioUrl: audioResult.audioUrl,
        itemKey: input.itemKey,
        title: input.title,
      });
      const nextAudioUrl =
        audioCacheResult.audioObjectKey || !existingDownload
          ? audioCacheResult.audioUrl
          : existingDownload.audioUrl || audioCacheResult.audioUrl;
      const nextAudioObjectKey =
        audioCacheResult.audioObjectKey ||
        existingDownload?.audioObjectKey ||
        "";
      const nextCoverUrl =
        coverResult.coverObjectKey || !existingDownload
          ? coverResult.coverUrl
          : existingDownload.coverUrl || coverResult.coverUrl;
      const nextCoverObjectKey =
        coverResult.coverObjectKey || existingDownload?.coverObjectKey || "";
      const baseValues = musicLibraryItemValues(
        {
          ...input,
          audioUrl: nextAudioUrl,
          coverUrl: nextCoverUrl,
          lyric: audioResult.lyric,
        },
        ctx.session.user.id,
      );
      const [created] = await ctx.db
        .insert(musicDownloads)
        .values({
          ...baseValues,
          audioObjectKey: nextAudioObjectKey,
          coverObjectKey: nextCoverObjectKey,
        })
        .onConflictDoUpdate({
          target: [musicDownloads.createdBy, musicDownloads.itemKey],
          set: {
            album: baseValues.album,
            artist: baseValues.artist,
            audioObjectKey: nextAudioObjectKey,
            audioUrl: nextAudioUrl,
            coverObjectKey: nextCoverObjectKey,
            coverUrl: nextCoverUrl,
            downloadedAt: new Date(),
            itemKind: baseValues.itemKind,
            lyric: baseValues.lyric,
            provider: baseValues.provider,
            quality: baseValues.quality,
            sourceSongId: baseValues.sourceSongId,
            title: baseValues.title,
            trackId: baseValues.trackId,
          },
        })
        .returning();

      return {
        download: await toPublicDownloadWithStorage(created),
        warnings: [
          ...audioResult.warnings,
          ...coverResult.warnings,
          ...audioCacheResult.warnings,
        ],
      };
    }),

  deleteDownload: studioProcedure
    .input(z.object({ id: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      assertDatabase();

      const [download] = await ctx.db
        .select()
        .from(musicDownloads)
        .where(eq(musicDownloads.id, input.id))
        .limit(1);

      if (!download || download.createdBy !== ctx.session.user.id) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Download record was not found.",
        });
      }

      const deletedObjects = await Promise.all(
        [download.audioObjectKey, download.coverObjectKey]
          .map((objectKey) => objectKey.trim())
          .filter(Boolean)
          .map((objectKey) => deleteR2Object(objectKey)),
      );

      await ctx.db.delete(musicDownloads).where(eq(musicDownloads.id, input.id));

      return {
        deleted: true,
        deletedObjects: deletedObjects.filter((result) => result.deleted).length,
        id: input.id,
      };
    }),
};
