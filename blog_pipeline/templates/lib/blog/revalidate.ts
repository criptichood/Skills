import { revalidatePath } from 'next/cache';

/**
 * Refresh everything a post appears in.
 *
 * The version this replaces was:
 *
 *     function revalidate(slug: string) {
 *         revalidatePath('/blog');
 *         revalidatePath('/blog/' + slug);
 *         revalidatePath('/sitemap.xml');
 *     }
 *
 * and it was called with the slug from the *request*, not the slug that is
 * actually stored. Those are usually the same string and occasionally are not:
 *
 *   - the lookup was case-insensitive (`ilike`), so a request for 'my-post'
 *     matches a stored 'My-Post'. The post page lives at /blog/My-Post, and
 *     revalidating /blog/my-post refreshes nothing.
 *   - a PUT that changes the title but not the slug is fine, but the moment a
 *     rename is allowed, the old path stays cached and the new one is cold.
 *
 * Take the stored row and revalidate its slug. It costs nothing and it cannot
 * drift.
 */

export interface RevalidateTarget {
    /** The slug as stored in the database. */
    slug: string;
    /** Set when the slug changed, so the old URL can be purged too. */
    previousSlug?: string | null;
}

export function revalidatePost({ slug, previousSlug }: RevalidateTarget): void {
    revalidatePath('/blog');
    revalidatePath(`/blog/${slug}`);

    if (previousSlug && previousSlug !== slug) {
        revalidatePath(`/blog/${previousSlug}`);
    }

    // The sitemap is a metadata route, so its generated path is what gets
    // revalidated. Without this the new post is live but invisible to crawlers
    // until the route's own revalidate window expires.
    revalidatePath('/sitemap.xml');
}
