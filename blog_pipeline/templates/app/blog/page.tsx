import type { Metadata } from 'next';
import { supabase } from '@/lib/supabase';
import { BlogList } from '@/components/blog/BlogList';
import { POSTS_PER_BATCH, SUMMARY_COLUMNS, type BlogPostSummary } from '@/types/blog';
import { SITE_NAME, absoluteUrl } from '@/lib/site';

/**
 * The listing.
 *
 * Two details matter here and neither is obvious.
 *
 * 1. It asks for one more row than it renders. `hasMore` used to be
 *    `posts.length === 6`, which is wrong in both directions: exactly six posts
 *    shows a Load More button that loads nothing, and a seventh post is invisible
 *    until someone clicks it. Fetching seven and slicing is exact.
 *
 * 2. `now` is computed on the server and handed to the client component. The
 *    client used `new Date().toISOString()` in its own query, which is the
 *    visitor's clock. A visitor whose machine is an hour fast sees a scheduled
 *    post early, and one whose machine is an hour slow sees a published post
 *    missing.
 */

export const revalidate = 3600;

export const metadata: Metadata = {
    title: `Blog | ${SITE_NAME}`,
    description: 'Practical articles, written and published automatically.',
    alternates: { canonical: absoluteUrl('/blog') },
    openGraph: {
        title: `Blog | ${SITE_NAME}`,
        description: 'Practical articles, written and published automatically.',
        type: 'website',
        url: absoluteUrl('/blog'),
    },
};

export default async function BlogPage() {
    const now = new Date().toISOString();

    const { data, error } = await supabase
        .from('blog_posts')
        .select(SUMMARY_COLUMNS)
        .lte('published_at', now)
        .order('published_at', { ascending: false })
        // One extra row: its presence is the only honest answer to "is there more".
        .range(0, POSTS_PER_BATCH);

    if (error) {
        console.error('[blog] listing query failed:', error);
    }

    const rows = (data ?? []) as BlogPostSummary[];
    const initialPosts = rows.slice(0, POSTS_PER_BATCH);

    return (
        <div className="pt-20 md:pt-28 pb-16 md:pb-24 bg-white min-h-screen">
            <section className="px-6 md:px-12 max-w-6xl mx-auto">
                <div className="text-center max-w-3xl mx-auto mb-12 md:mb-16">
                    <div className="inline-flex items-center space-x-2 bg-teal-50 px-3 py-1 rounded-full border border-teal-100 mb-6">
                        <span className="text-xs font-semibold uppercase tracking-[0.18em] text-teal-800">
                            Latest
                        </span>
                    </div>
                    <h1 className="text-3xl sm:text-4xl md:text-5xl font-bold text-[#0a192f] tracking-tight mb-4 md:mb-6 leading-[1.08]">
                        Articles and Insights
                    </h1>
                    <p className="text-base sm:text-lg md:text-xl text-gray-600 font-medium max-w-2xl mx-auto leading-relaxed">
                        Practical advice, published on a schedule.
                    </p>
                </div>

                <BlogList
                    initialPosts={initialPosts}
                    initialSort="newest"
                    initialHasMore={rows.length > POSTS_PER_BATCH}
                    now={now}
                />
            </section>
        </div>
    );
}
