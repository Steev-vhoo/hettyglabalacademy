import "server-only";
import { and, asc, count, desc, eq, ilike, lte, ne, or, type SQL } from "drizzle-orm";
import { getTableColumns } from "drizzle-orm";
import { db, hasDb } from "./db";
import { posts, resources, services, videos, type PostDoc, type ResourceDoc, type ServiceDoc, type VideoDoc } from "./models";

/** Public pages should still render (without dynamic content) if the database is down or not set up yet. */
async function safe<T>(fallback: T, fn: () => Promise<T>): Promise<T> {
  if (!hasDb()) return fallback;
  try {
    return await fn();
  } catch (e) {
    console.error("[queries]", e);
    return fallback;
  }
}

const published = () => and(eq(posts.status, "published"), lte(posts.publishedAt, new Date()));

// Lists don't need the post body.
const { content: _content, ...listColumns } = getTableColumns(posts);
export type PostListItem = Omit<PostDoc, "content">;

function postFilter(opts: { category?: string; q?: string }): SQL | undefined {
  const q = opts.q ? `%${escapeLike(opts.q)}%` : null;
  return and(published(), opts.category ? eq(posts.category, opts.category) : undefined, q ? or(ilike(posts.title, q), ilike(posts.excerpt, q)) : undefined);
}

export const getPosts = (opts: { limit?: number; category?: string; q?: string; skip?: number } = {}) =>
  safe<PostListItem[]>([], () =>
    db()
      .select(listColumns)
      .from(posts)
      .where(postFilter(opts))
      .orderBy(desc(posts.featured), desc(posts.publishedAt))
      .offset(opts.skip ?? 0)
      .limit(opts.limit ?? 12),
  );

export const countPosts = (opts: { category?: string; q?: string } = {}) =>
  safe(0, async () => (await db().select({ n: count() }).from(posts).where(postFilter(opts)))[0].n);

export const getPost = (slug: string) =>
  safe<PostDoc | null>(null, async () => (await db().select().from(posts).where(and(eq(posts.slug, slug), published())).limit(1))[0] ?? null);

export const getRelatedPosts = (p: Pick<PostDoc, "id" | "category">) =>
  safe<PostListItem[]>([], () =>
    db()
      .select(listColumns)
      .from(posts)
      .where(and(published(), ne(posts.id, p.id), eq(posts.category, p.category)))
      .orderBy(desc(posts.publishedAt))
      .limit(3),
  );

export const getVideos = (opts: { featuredOnly?: boolean; limit?: number } = {}) =>
  safe<VideoDoc[]>([], () =>
    db()
      .select()
      .from(videos)
      .where(opts.featuredOnly ? eq(videos.featured, true) : undefined)
      .orderBy(asc(videos.order), desc(videos.createdAt))
      .limit(opts.limit ?? 48),
  );

export const getServices = (academies?: readonly string[]) =>
  safe<ServiceDoc[]>([], async () => {
    const rows = await db().select().from(services).where(eq(services.active, true)).orderBy(asc(services.order), asc(services.name));
    return academies ? rows.filter((s) => academies.includes(s.academy)) : rows;
  });

export const getResources = () =>
  safe<ResourceDoc[]>([], () => db().select().from(resources).orderBy(asc(resources.category), asc(resources.order), desc(resources.createdAt)));

export const getSitemapPosts = () =>
  safe<{ slug: string; updatedAt: Date }[]>([], () => db().select({ slug: posts.slug, updatedAt: posts.updatedAt }).from(posts).where(published()));

/** Search text is matched literally: % and _ are not wildcards. */
function escapeLike(s: string) {
  return s.slice(0, 80).replace(/[\\%_]/g, "\\$&");
}
