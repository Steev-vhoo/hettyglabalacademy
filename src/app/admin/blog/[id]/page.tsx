import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, isId } from "@/lib/db";
import { posts } from "@/lib/models";
import { blobEnabled } from "@/lib/blob";
import { PostEditor } from "../PostEditor";

export const metadata = { title: "Edit post" };

export default async function EditPost({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  if (!isId(id)) notFound();
  const [p] = await db().select().from(posts).where(eq(posts.id, id)).limit(1);
  if (!p) notFound();
  return (
    <PostEditor
      uploads={blobEnabled()}
      justCreated={!!(await searchParams).saved}
      post={{
        id: p.id,
        title: p.title,
        slug: p.slug,
        excerpt: p.excerpt,
        content: p.content,
        coverImage: p.coverImage,
        coverAlt: p.coverAlt,
        category: p.category,
        tags: (p.tags ?? []).join(", "),
        status: p.status,
        publishedAt: p.publishedAt ? new Date(p.publishedAt.getTime() - p.publishedAt.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "",
        featured: p.featured,
        metaTitle: p.metaTitle,
        metaDescription: p.metaDescription,
        author: p.author,
      }}
    />
  );
}
