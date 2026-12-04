import { and, desc, eq, ne } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { hasDatabase } from "@/db";
import { comments, moments, posts } from "@/db/schema";
import {
  isSupportedMediaReference,
  resolveStorageObjectUrl,
  rewriteStorageObjectUrlsInText,
} from "@/lib/storage-object-url";
import { createTRPCRouter, studioProcedure } from "@/server/trpc";

const mediaReferenceInput = z
  .string()
  .min(1)
  .max(1000)
  .refine(isSupportedMediaReference, "Use an http(s), data image, or stored media URL.");

const postInput = z.object({
  id: z.string().optional(),
  slug: z
    .string()
    .min(1)
    .max(120)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers, and hyphens."),
  title: z.string().min(1).max(180),
  excerpt: z.string().min(1).max(420),
  content: z.string().min(1).max(50000),
  coverImage: mediaReferenceInput,
  category: z.string().min(1).max(80).default("essay"),
  mood: z.string().min(1).max(60).default("quiet"),
  tags: z.array(z.string().min(1).max(40)).max(12).default([]),
  readingMinutes: z.number().int().min(1).max(120).default(4),
  featured: z.boolean().default(false),
  published: z.boolean().default(false),
});

const momentInput = z.object({
  id: z.string().optional(),
  body: z.string().trim().min(1, "随笔内容不能为空").max(600, "随笔最多 600 字"),
  location: z.string().trim().max(60).default(""),
  accent: z.enum(["sakura", "sky", "wisteria", "mint"]).default("sakura"),
  published: z.boolean().default(true),
});

const UNIQUE_SLUG_ATTEMPT_LIMIT = 100;

function assertDatabase() {
  if (!hasDatabase) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Studio needs DATABASE_URL to write posts.",
    });
  }
}

async function getAvailablePostSlug(
  db: typeof import("@/db").db,
  baseSlug: string,
) {
  for (let attempt = 1; attempt <= UNIQUE_SLUG_ATTEMPT_LIMIT; attempt += 1) {
    const candidate = attempt === 1 ? baseSlug : `${baseSlug}-${attempt}`;
    const conflict = await db
      .select({ id: posts.id })
      .from(posts)
      .where(eq(posts.slug, candidate))
      .limit(1);

    if (conflict.length === 0) return candidate;
  }

  return `${baseSlug}-${Date.now().toString(36)}`;
}

export const studioRouter = createTRPCRouter({
  overview: studioProcedure.query(async ({ ctx }) => {
    assertDatabase();

    const rows = await ctx.db
      .select({
        id: posts.id,
        slug: posts.slug,
        title: posts.title,
        excerpt: posts.excerpt,
        content: posts.content,
        coverImage: posts.coverImage,
        category: posts.category,
        tags: posts.tags,
        featured: posts.featured,
        published: posts.published,
        readingMinutes: posts.readingMinutes,
        viewCount: posts.viewCount,
        likeCount: posts.likeCount,
        publishedAt: posts.publishedAt,
        updatedAt: posts.updatedAt,
      })
      .from(posts)
      .orderBy(desc(posts.updatedAt))
      .limit(100);

    const publishedCount = rows.filter((post) => post.published).length;
    const draftCount = rows.length - publishedCount;

    return {
      posts: rows.map((post) => ({
        ...post,
        publishedAt: post.publishedAt.toISOString(),
        updatedAt: post.updatedAt.toISOString(),
      })),
      stats: {
        total: rows.length,
        published: publishedCount,
        drafts: draftCount,
        views: rows.reduce((total, post) => total + post.viewCount, 0),
      },
    };
  }),

  byId: studioProcedure
    .input(z.object({ id: z.string().min(1) }))
    .query(async ({ ctx, input }) => {
      assertDatabase();

      const [post] = await ctx.db
        .select()
        .from(posts)
        .where(eq(posts.id, input.id))
        .limit(1);

      if (!post) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Post not found.",
        });
      }

      return {
        ...post,
        publishedAt: post.publishedAt.toISOString(),
        createdAt: post.createdAt.toISOString(),
        updatedAt: post.updatedAt.toISOString(),
      };
    }),

  upsertPost: studioProcedure.input(postInput).mutation(async ({ ctx, input }) => {
    assertDatabase();

    const existing = input.id
      ? (
          await ctx.db
            .select({
              id: posts.id,
              published: posts.published,
              publishedAt: posts.publishedAt,
            })
            .from(posts)
            .where(eq(posts.id, input.id))
            .limit(1)
        )[0]
      : undefined;

    if (input.id && !existing) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Post not found.",
      });
    }

    const slug = input.id
      ? input.slug
      : await getAvailablePostSlug(ctx.db, input.slug);

    const slugConflict = input.id
      ? await ctx.db
           .select({ id: posts.id })
          .from(posts)
          .where(and(eq(posts.slug, slug), ne(posts.id, input.id)))
          .limit(1)
      : [];

    if (slugConflict.length > 0) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "This slug is already used.",
      });
    }

    const now = new Date();
    const publishedAt = !existing
      ? now
      : existing.published
        ? existing.publishedAt
        : input.published
          ? now
          : existing.publishedAt;

    const values = {
      slug,
      title: input.title.trim(),
      excerpt: input.excerpt.trim(),
      content: rewriteStorageObjectUrlsInText(input.content.trim()),
      coverImage: resolveStorageObjectUrl(input.coverImage),
      category: input.category.trim(),
      mood: input.mood.trim(),
      tags: input.tags.map((tag) => tag.trim()).filter(Boolean),
      readingMinutes: input.readingMinutes,
      featured: input.featured,
      published: input.published,
      authorId: ctx.session.user.id,
      publishedAt,
    };

    if (input.id) {
      const [updated] = await ctx.db
        .update(posts)
        .set({
          ...values,
          updatedAt: now,
        })
        .where(eq(posts.id, input.id))
        .returning();

      return {
        id: updated.id,
        slug: updated.slug,
      };
    }

    const [created] = await ctx.db.insert(posts).values(values).returning();

    return {
      id: created.id,
      slug: created.slug,
    };
  }),

  deletePost: studioProcedure
    .input(z.object({ id: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      assertDatabase();

      const [post] = await ctx.db
        .select({ slug: posts.slug })
        .from(posts)
        .where(eq(posts.id, input.id))
        .limit(1);

      if (post) {
        await ctx.db.delete(comments).where(eq(comments.postSlug, post.slug));
      }

      await ctx.db.delete(posts).where(eq(posts.id, input.id));

      return {
        ok: true,
      };
    }),

  momentsList: studioProcedure
    .input(
      z
        .object({
          limit: z.number().int().min(1).max(100).default(60),
        })
        .default({ limit: 60 }),
    )
    .query(async ({ ctx, input }) => {
      assertDatabase();

      const rows = await ctx.db
        .select()
        .from(moments)
        .orderBy(desc(moments.createdAt))
        .limit(input.limit);

      return rows.map((row) => ({
        id: row.id,
        body: row.body,
        location: row.location ?? "",
        accent: row.accent,
        published: row.published,
        createdAt: row.createdAt.toISOString(),
      }));
    }),

  upsertMoment: studioProcedure
    .input(momentInput)
    .mutation(async ({ ctx, input }) => {
      assertDatabase();

      const values = {
        body: input.body.trim(),
        location: input.location.trim() || null,
        accent: input.accent,
        published: input.published,
      };

      if (input.id) {
        const [updated] = await ctx.db
          .update(moments)
          .set(values)
          .where(eq(moments.id, input.id))
          .returning();

        if (!updated) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "随笔记录不存在。",
          });
        }

        return { id: updated.id };
      }

      const [created] = await ctx.db.insert(moments).values(values).returning();

      return { id: created.id };
    }),

  deleteMoment: studioProcedure
    .input(z.object({ id: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      assertDatabase();

      await ctx.db.delete(moments).where(eq(moments.id, input.id));

      return { ok: true };
    }),
});
