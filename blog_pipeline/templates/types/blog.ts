/**
 * The row shape, as the app reads it.
 *
 * One interface, used by the listing, the post page and the sitemap. The version
 * this replaces declared `lead_magnet_slug: string | null` on the post page for a
 * column that no migration creates, so `post.lead_magnet_slug` was always
 * `undefined`, the lead magnet block was dead code, and TypeScript agreed with
 * the type instead of the schema.
 *
 * If you add a column, add it here and in the migration in the same commit.
 */

export interface BlogPostSummary {
    id: string;
    title: string;
    slug: string;
    excerpt: string;
    image_url: string | null;
    published_at: string;
    /** Set by the trigger in the migration. Falls back to published_at when null. */
    updated_at: string | null;
}

export interface BlogPost extends BlogPostSummary {
    body: string;
    meta_description: string | null;
    keywords: string[];
    featured_image: string | null;
    author: string | null;
    source: string | null;
}

/** The columns the listing selects. Keep in sync with BlogPostSummary. */
export const SUMMARY_COLUMNS = 'id, title, slug, excerpt, image_url, published_at, updated_at';

export type BlogSort = 'newest' | 'oldest';

export const POSTS_PER_BATCH = 6;
