import type { MetadataRoute } from 'next';
import { supabase } from '@/lib/supabase';
import { SITE_URL } from '@/lib/site';

/**
 * The sitemap.
 *
 * Two rules:
 *
 * 1. `lastModified` comes from `updated_at`, falling back to `published_at`. The
 *    version this replaces used `published_at` only, and the table had no
 *    `updated_at` column at all, so editing a post left its sitemap entry dated
 *    to the original publication. Google treats an unchanged `lastModified` as
 *    an unchanged page and does not recrawl it.
 *
 * 2. Only published posts. `lte('published_at', now)` matches the RLS policy, so
 *    the sitemap cannot list a post that the public cannot read. A sitemap entry
 *    that 404s is worse than a missing one.
 */

/** Static routes, highest priority first. Keep this list short and real. */
const STATIC_ROUTES: Array<{
    path: string;
    changeFrequency: MetadataRoute.Sitemap[number]['changeFrequency'];
    priority: number;
}> = [
    { path: '/', changeFrequency: 'monthly', priority: 1 },
    { path: '/blog', changeFrequency: 'weekly', priority: 0.8 },
    { path: '/privacy', changeFrequency: 'yearly', priority: 0.3 },
    { path: '/terms', changeFrequency: 'yearly', priority: 0.3 },
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
    const now = new Date();

    const { data: posts, error } = await supabase
        .from('blog_posts')
        .select('slug, published_at, updated_at')
        .lte('published_at', now.toISOString())
        .order('published_at', { ascending: false });

    if (error) console.error('[sitemap] blog query failed:', error);

    const blogRoutes: MetadataRoute.Sitemap = (posts ?? []).map(
        (post: { slug: string; published_at: string; updated_at: string | null }) => ({
            url: `${SITE_URL}/blog/${post.slug}`,
            lastModified: new Date(post.updated_at ?? post.published_at),
            changeFrequency: 'monthly',
            priority: 0.6,
        })
    );

    return [
        ...STATIC_ROUTES.map((route) => ({
            url: `${SITE_URL}${route.path}`,
            lastModified: now,
            changeFrequency: route.changeFrequency,
            priority: route.priority,
        })),
        ...blogRoutes,
    ];
}
