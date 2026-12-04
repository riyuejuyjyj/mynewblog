import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";

import { withZhPostOverride } from "@/content/public-overrides";
import { seedComments, seedMoments, seedPosts } from "@/content/seed";
import { hasDatabase } from "@/db";
import { comments, moments, posts } from "@/db/schema";
import {
  resolveStorageObjectUrl,
  rewriteStorageObjectUrlsInText,
} from "@/lib/storage-object-url";
import { createTRPCRouter, publicProcedure } from "@/server/trpc";

function toPreview(post: (typeof seedPosts)[number]) {
  return withZhPostOverride({
    ...post,
    content: rewriteStorageObjectUrlsInText(post.content),
    coverImage: resolveStorageObjectUrl(post.coverImage),
    publishedAt: post.publishedAt.toISOString(),
  });
}

function postRowToPreview(post: typeof posts.$inferSelect) {
  return withZhPostOverride({
    id: post.id,
    slug: post.slug,
    title: post.title,
    excerpt: post.excerpt,
    content: rewriteStorageObjectUrlsInText(post.content),
    coverImage: resolveStorageObjectUrl(post.coverImage),
    category: post.category,
    mood: post.mood,
    tags: post.tags,
    readingMinutes: post.readingMinutes,
    viewCount: post.viewCount,
    likeCount: post.likeCount,
    featured: post.featured,
    publishedAt: post.publishedAt.toISOString(),
    updatedAt: post.updatedAt.toISOString(),
  });
}

function toMoment(moment: (typeof seedMoments)[number]) {
  return {
    ...moment,
    createdAt: moment.createdAt.toISOString(),
  };
}

function stripSnippetMarkdown(value: string) {
  return value
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*_`[\]()!~|-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);
}

function getSeedDashboard() {
  const views = seedPosts.reduce((total, post) => total + post.viewCount, 0);
  const likes = seedPosts.reduce((total, post) => total + post.likeCount, 0);

  return {
    postCount: seedPosts.length,
    momentCount: seedMoments.length,
    commentCount: seedComments.length,
    totalViews: views,
    totalLikes: likes,
  };
}

export const blogRouter = createTRPCRouter({
  feed: publicProcedure
    .input(
      z
        .object({
          limit: z.number().int().min(1).max(60).default(6),
        })
        .default({ limit: 6 }),
    )
    .query(async ({ ctx, input }) => {
      if (hasDatabase) {
        const rows = await ctx.db
          .select()
          .from(posts)
          .where(eq(posts.published, true))
          .orderBy(desc(posts.publishedAt))
          .limit(input.limit)
          .catch(() => []);

        if (rows.length > 0) {
          return rows.map(postRowToPreview);
        }
      }

      return seedPosts.slice(0, input.limit).map(toPreview);
    }),

  searchIndex: publicProcedure
    .input(
      z
        .object({
          limit: z.number().int().min(1).max(100).default(80),
        })
        .default({ limit: 80 }),
    )
    .query(async ({ ctx, input }) => {
      if (hasDatabase) {
        const rows = await ctx.db
          .select({
            id: posts.id,
            slug: posts.slug,
            title: posts.title,
            excerpt: posts.excerpt,
            category: posts.category,
            mood: posts.mood,
            tags: posts.tags,
            snippet: sql<string>`left(${posts.content}, 260)`,
            publishedAt: posts.publishedAt,
          })
          .from(posts)
          .where(eq(posts.published, true))
          .orderBy(desc(posts.publishedAt))
          .limit(input.limit)
          .catch(() => []);

        if (rows.length > 0) {
          return rows.map((row) => {
            const localized = withZhPostOverride({
              category: row.category,
              content: row.snippet,
              excerpt: row.excerpt,
              mood: row.mood,
              slug: row.slug,
              tags: row.tags,
              title: row.title,
            });

            return {
              id: row.id,
              slug: row.slug,
              title: localized.title,
              excerpt: localized.excerpt,
              category: localized.category,
              tags: localized.tags,
              snippet: stripSnippetMarkdown(localized.content),
              publishedAt: row.publishedAt.toISOString(),
            };
          });
        }
      }

      return seedPosts.slice(0, input.limit).map((post) => {
        const localized = toPreview(post);

        return {
          id: localized.id,
          slug: localized.slug,
          title: localized.title,
          excerpt: localized.excerpt,
          category: localized.category,
          tags: localized.tags,
          snippet: stripSnippetMarkdown(localized.content),
          publishedAt: localized.publishedAt,
        };
      });
    }),

  postBySlug: publicProcedure
    .input(z.object({ slug: z.string().min(1).max(120) }))
    .query(async ({ ctx, input }) => {
      if (hasDatabase) {
        const [post] = await ctx.db
          .select()
          .from(posts)
          .where(eq(posts.slug, input.slug))
          .limit(1)
          .catch(() => []);

        if (post?.published) {
          return postRowToPreview(post);
        }
      }

      const seedPost = seedPosts.find((post) => post.slug === input.slug);

      return seedPost ? toPreview(seedPost) : null;
    }),

  recordView: publicProcedure
    .input(z.object({ slug: z.string().min(1).max(120) }))
    .mutation(async ({ ctx, input }) => {
      if (!hasDatabase) {
        return { ok: true, viewCount: null as number | null };
      }

      const [updated] = await ctx.db
        .update(posts)
        .set({
          viewCount: sql`${posts.viewCount} + 1`,
          updatedAt: posts.updatedAt,
        })
        .where(and(eq(posts.slug, input.slug), eq(posts.published, true)))
        .returning({ viewCount: posts.viewCount })
        .catch(() => []);

      return {
        ok: true,
        viewCount: updated?.viewCount ?? null,
      };
    }),

  toggleLike: publicProcedure
    .input(
      z.object({
        slug: z.string().min(1).max(120),
        action: z.enum(["like", "unlike"]).default("like"),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (!hasDatabase) {
        return { ok: true, likeCount: null as number | null };
      }

      const [updated] = await ctx.db
        .update(posts)
        .set({
          likeCount:
            input.action === "unlike"
              ? sql`greatest(${posts.likeCount} - 1, 0)`
              : sql`${posts.likeCount} + 1`,
          updatedAt: posts.updatedAt,
        })
        .where(and(eq(posts.slug, input.slug), eq(posts.published, true)))
        .returning({ likeCount: posts.likeCount })
        .catch(() => []);

      return {
        ok: true,
        likeCount: updated?.likeCount ?? null,
      };
    }),

  moments: publicProcedure
    .input(
      z
        .object({
          limit: z.number().int().min(1).max(8).default(4),
        })
        .default({ limit: 4 }),
    )
    .query(async ({ ctx, input }) => {
      if (hasDatabase) {
        const rows = await ctx.db
          .select()
          .from(moments)
          .where(eq(moments.published, true))
          .orderBy(desc(moments.createdAt))
          .limit(input.limit)
          .catch(() => []);

        if (rows.length > 0) {
          return rows.map((moment) => ({
            id: moment.id,
            body: moment.body,
            location: moment.location ?? "此刻",
            accent: moment.accent,
            createdAt: moment.createdAt.toISOString(),
          }));
        }
      }

      return seedMoments.slice(0, input.limit).map(toMoment);
    }),

  dashboard: publicProcedure.query(async ({ ctx }) => {
    if (hasDatabase) {
      const [postStats] = await ctx.db
        .select({
          count: sql<number>`count(*)::int`,
          views: sql<number>`coalesce(sum(${posts.viewCount}), 0)::int`,
          likes: sql<number>`coalesce(sum(${posts.likeCount}), 0)::int`,
        })
        .from(posts)
        .where(eq(posts.published, true))
        .catch(() => [{ count: 0, views: 0, likes: 0 }]);
      const [momentStats] = await ctx.db
        .select({ count: sql<number>`count(*)::int` })
        .from(moments)
        .where(eq(moments.published, true))
        .catch(() => [{ count: 0 }]);
      const [commentStats] = await ctx.db
        .select({ count: sql<number>`count(*)::int` })
        .from(comments)
        .where(eq(comments.status, "approved"))
        .catch(() => [{ count: 0 }]);

      if (!postStats?.count && !momentStats?.count) {
        return getSeedDashboard();
      }

      return {
        postCount: postStats?.count ?? 0,
        momentCount: momentStats?.count ?? 0,
        commentCount: commentStats?.count ?? 0,
        totalViews: postStats?.views ?? 0,
        totalLikes: postStats?.likes ?? 0,
      };
    }

    return getSeedDashboard();
  }),
});
