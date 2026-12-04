import { TRPCError } from "@trpc/server";
import { asc, desc, eq } from "drizzle-orm";
import { z } from "zod";

import { hasDatabase } from "@/db";
import { musicSearchSources, musicSources } from "@/db/schema";
import {
  defaultMusicPluginDefinitions,
  type MusicPluginDefinition,
  resolveMusicPlugin,
  searchMusicPlugins,
} from "@/lib/music-plugins";
import {
  fetchQingMusicManifest,
  QING_MUSIC_BACKUP_MANIFEST_URL,
  QING_MUSIC_MANIFEST_URL,
} from "@/lib/qing-music";
import {
  assertMusicPluginProvider,
  assertPluginUrl,
  assertSafeSourceCode,
  compareVersions,
  fetchChangqingManifest,
  readSafeSourceFile,
  toPublicSearchSource,
  toPublicSource,
} from "@/server/music/mappers-and-r2";
import {
  assertDatabase,
  CHANGQING_MANIFEST_URL,
  CHANGQING_SOURCE_NAME,
  CHANGQING_SOURCE_PATH,
  MAX_SOURCE_CODE_BYTES,
} from "@/server/music/schemas";
import { studioProcedure } from "@/server/trpc";

export const musicSourceProcedures = {
  searchSources: studioProcedure.query(async ({ ctx }) => {
    if (!hasDatabase) {
      return defaultMusicPluginDefinitions.map((source, index) => ({
        id: source.provider,
        name: source.name,
        provider: source.provider,
        url: source.url,
        version: source.version,
        enabled: true,
        sortOrder: index,
        createdAt: new Date(0).toISOString(),
        updatedAt: new Date(0).toISOString(),
      }));
    }

    const rows = await ctx.db
      .select()
      .from(musicSearchSources)
      .orderBy(
        asc(musicSearchSources.sortOrder),
        asc(musicSearchSources.provider),
      )
      .catch(() => []);

    return rows.map(toPublicSearchSource);
  }),

  qingMusicManifest: studioProcedure.query(async () => {
    try {
      return {
        ...(await fetchQingMusicManifest()),
        error: "",
      };
    } catch (error) {
      return {
        backupUrl: QING_MUSIC_BACKUP_MANIFEST_URL,
        checkedAt: new Date().toISOString(),
        description: "",
        error:
          error instanceof Error ? error.message : "QingMusic manifest failed.",
        lines: [],
        name: "",
        playableLevelCount: 0,
        recommendedProviderIds: [],
        searchableProviderIds: [],
        url: QING_MUSIC_MANIFEST_URL,
        usedBackup: false,
        version: "",
      };
    }
  }),

  importDefaultSearchSources: studioProcedure.mutation(async ({ ctx }) => {
    assertDatabase();

    const results = [];

    for (const [index, source] of defaultMusicPluginDefinitions.entries()) {
      const values = {
        name: source.name,
        provider: source.provider,
        url: source.url,
        version: source.version,
        enabled: true,
        sortOrder: index,
        createdBy: ctx.session.user.id,
      };
      const [existing] = await ctx.db
        .select({ id: musicSearchSources.id })
        .from(musicSearchSources)
        .where(eq(musicSearchSources.provider, source.provider))
        .limit(1);

      if (existing) {
        const [updated] = await ctx.db
          .update(musicSearchSources)
          .set(values)
          .where(eq(musicSearchSources.id, existing.id))
          .returning();
        results.push(toPublicSearchSource(updated));
      } else {
        const [created] = await ctx.db
          .insert(musicSearchSources)
          .values(values)
          .returning();
        results.push(toPublicSearchSource(created));
      }
    }

    return results;
  }),

  updateSearchSource: studioProcedure
    .input(
      z.object({
        enabled: z.boolean().optional(),
        id: z.string().min(1),
        name: z.string().min(1).max(80).optional(),
        sortOrder: z.number().int().min(0).max(9999).optional(),
        url: z.string().url().optional(),
        version: z.string().max(40).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      assertDatabase();

      const values = {
        ...(typeof input.enabled === "boolean" ? { enabled: input.enabled } : {}),
        ...(typeof input.name === "string" ? { name: input.name.trim() } : {}),
        ...(typeof input.sortOrder === "number"
          ? { sortOrder: input.sortOrder }
          : {}),
        ...(typeof input.url === "string"
          ? { url: assertPluginUrl(input.url) }
          : {}),
        ...(typeof input.version === "string"
          ? { version: input.version.trim() }
          : {}),
      };

      const [updated] = await ctx.db
        .update(musicSearchSources)
        .set(values)
        .where(eq(musicSearchSources.id, input.id))
        .returning();

      return toPublicSearchSource(updated);
    }),

  testSearchSource: studioProcedure
    .input(
      z.object({
        id: z.string().min(1),
        keyword: z.string().min(1).max(120).default("晴天"),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      assertDatabase();

      const [source] = await ctx.db
        .select()
        .from(musicSearchSources)
        .where(eq(musicSearchSources.id, input.id))
        .limit(1);

      if (!source) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Search source was not found.",
        });
      }

      const definition = {
        name: source.name,
        provider: assertMusicPluginProvider(source.provider),
        url: assertPluginUrl(source.url),
        version: source.version,
      } satisfies MusicPluginDefinition;
      const startedAt = Date.now();
      const testedAt = new Date();

      try {
        const candidates = await searchMusicPlugins({
          definitions: [definition],
          keyword: input.keyword,
          limit: 8,
          providers: [definition.provider],
        });
        const [firstCandidate] = candidates;
        const resolveStartedAt = Date.now();
        const resolveResult = firstCandidate
          ? await resolveMusicPlugin({
              candidate: firstCandidate,
              definitions: [definition],
              provider: definition.provider,
              quality: "320k",
              songId: firstCandidate.id,
            })
              .then((result) => ({
                audioOk: Boolean(result.audioUrl),
                elapsedMs: Date.now() - resolveStartedAt,
                error: "",
                lyricOk: Boolean(result.lyric?.trim()),
                lyricSource: result.lyricSource ?? null,
                title: result.title ?? firstCandidate.title,
                warnings: result.warnings,
              }))
              .catch((error: unknown) => ({
                audioOk: false,
                elapsedMs: Date.now() - resolveStartedAt,
                error:
                  error instanceof Error
                    ? error.message
                    : "Unknown playback resolve error.",
                lyricOk: false,
                lyricSource: null,
                title: firstCandidate.title,
                warnings: [] as string[],
              }))
          : null;
        const elapsedMs = Date.now() - startedAt;
        const testOk = candidates.length > 0 && Boolean(resolveResult?.audioOk);
        const testError = resolveResult?.error ?? "";

        await ctx.db
          .update(musicSearchSources)
          .set({
            lastTestedAt: testedAt,
            lastTestKeyword: input.keyword,
            lastTestOk: testOk,
            lastTestSearchable: candidates.length > 0,
            lastTestPlayable: Boolean(resolveResult?.audioOk),
            lastTestLyric: Boolean(resolveResult?.lyricOk),
            lastTestResultCount: candidates.length,
            lastTestElapsedMs: elapsedMs,
            lastTestError: testError,
          })
          .where(eq(musicSearchSources.id, source.id));

        return {
          elapsedMs,
          enabled: source.enabled,
          error: testError,
          keyword: input.keyword,
          ok: testOk,
          provider: definition.provider,
          resolve: resolveResult,
          sample: candidates.slice(0, 3),
          sourceId: source.id,
          total: candidates.length,
        };
      } catch (error) {
        const elapsedMs = Date.now() - startedAt;
        const message =
          error instanceof Error
            ? error.message
            : "Unknown search source error.";

        await ctx.db
          .update(musicSearchSources)
          .set({
            lastTestedAt: testedAt,
            lastTestKeyword: input.keyword,
            lastTestOk: false,
            lastTestSearchable: false,
            lastTestPlayable: false,
            lastTestLyric: false,
            lastTestResultCount: 0,
            lastTestElapsedMs: elapsedMs,
            lastTestError: message,
          })
          .where(eq(musicSearchSources.id, source.id));

        return {
          elapsedMs,
          enabled: source.enabled,
          error: message,
          keyword: input.keyword,
          ok: false,
          provider: definition.provider,
          resolve: null,
          sample: [],
          sourceId: source.id,
          total: 0,
        };
      }
    }),

  sources: studioProcedure.query(async ({ ctx }) => {
    if (!hasDatabase) return [];

    const rows = await ctx.db
      .select()
      .from(musicSources)
      .orderBy(asc(musicSources.sortOrder), desc(musicSources.createdAt))
      .catch(() => []);

    return rows.map(toPublicSource);
  }),

  importChangqingSource: studioProcedure.mutation(async ({ ctx }) => {
    assertDatabase();

    const sourceCode = await readSafeSourceFile(CHANGQING_SOURCE_PATH);
    const values = {
      name: CHANGQING_SOURCE_NAME,
      kind: "lx",
      providerKeys: ["wy", "tx", "kg", "kw", "mg"],
      sourceCode,
      sourcePath: CHANGQING_SOURCE_PATH,
      version: "1.2.0",
      enabled: true,
      sortOrder: 0,
      createdBy: ctx.session.user.id,
    };
    const [existing] = await ctx.db
      .select({ id: musicSources.id })
      .from(musicSources)
      .where(eq(musicSources.name, values.name))
      .limit(1);

    if (existing) {
      const [updated] = await ctx.db
        .update(musicSources)
        .set(values)
        .where(eq(musicSources.id, existing.id))
        .returning();
      return toPublicSource(updated);
    }

    const [created] = await ctx.db
      .insert(musicSources)
      .values(values)
      .returning();
    return toPublicSource(created);
  }),

  checkChangqingSourceVersion: studioProcedure.query(async ({ ctx }) => {
    let manifest = {
      description: "",
      updateUrl: "",
      version: "",
    };
    let error = "";

    try {
      manifest = await fetchChangqingManifest();
    } catch (manifestError) {
      error =
        manifestError instanceof Error
          ? manifestError.message
          : "Changqing remote manifest is not reachable.";
    }

    const [source] = hasDatabase
      ? await ctx.db
          .select()
          .from(musicSources)
          .where(eq(musicSources.name, CHANGQING_SOURCE_NAME))
          .limit(1)
          .catch(() => [])
      : [];
    const localVersion = source?.version ?? "";
    const remoteVersion = manifest.version;

    return {
      checkedAt: new Date().toISOString(),
      description: manifest.description,
      localVersion,
      remoteVersion,
      sourceId: source?.id ?? "",
      updateAvailable:
        Boolean(localVersion && remoteVersion) &&
        compareVersions(localVersion, remoteVersion) > 0,
      updateUrl: manifest.updateUrl,
      error,
    };
  }),

  updateChangqingSource: studioProcedure
    .input(
      z.object({
        sourceCode: z.string().min(100).max(MAX_SOURCE_CODE_BYTES),
        version: z.string().min(1).max(40).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      assertDatabase();

      const sourceCode = assertSafeSourceCode(input.sourceCode);
      const manifest = input.version ? null : await fetchChangqingManifest();
      const version = input.version?.trim() || manifest?.version || "manual";
      const values = {
        name: CHANGQING_SOURCE_NAME,
        kind: "lx",
        providerKeys: ["wy", "tx", "kg", "kw", "mg"],
        sourceCode,
        sourcePath: CHANGQING_MANIFEST_URL,
        version,
        enabled: true,
        sortOrder: 0,
        createdBy: ctx.session.user.id,
      };
      const [existing] = await ctx.db
        .select({ id: musicSources.id })
        .from(musicSources)
        .where(eq(musicSources.name, CHANGQING_SOURCE_NAME))
        .limit(1);

      if (existing) {
        const [updated] = await ctx.db
          .update(musicSources)
          .set(values)
          .where(eq(musicSources.id, existing.id))
          .returning();
        return toPublicSource(updated);
      }

      const [created] = await ctx.db
        .insert(musicSources)
        .values(values)
        .returning();
      return toPublicSource(created);
    }),

  updateSourceStatus: studioProcedure
    .input(
      z.object({
        enabled: z.boolean(),
        id: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      assertDatabase();

      const [updated] = await ctx.db
        .update(musicSources)
        .set({ enabled: input.enabled })
        .where(eq(musicSources.id, input.id))
        .returning();

      return toPublicSource(updated);
    }),
};
