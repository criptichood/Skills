'use client';

import React, { useState, useCallback } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { stripMetaFields } from '@/lib/blog/sanitize-content';
import {
    POSTS_PER_BATCH,
    SUMMARY_COLUMNS,
    type BlogPostSummary,
    type BlogSort,
} from '@/types/blog';

/**
 * The listing grid with sort and Load More.
 *
 * The version this replaces sorted the posts it had already loaded and then
 * sliced them to a rounded-up multiple of six, which is a no-op slice. So
 * "Oldest First" sorted the six newest posts and called the oldest of those the
 * oldest overall. With twenty posts loaded it was wrong, and with sixty it was
 * wrong by a mile.
 *
 * Sorting is a query, not a client sort. Changing it refetches from offset zero
 * in the new order and resets the batch.
 *
 * `now` comes from the server. The original filtered with
 * `new Date().toISOString()` in the browser, which is the visitor's clock.
 */

interface BlogListProps {
    initialPosts: BlogPostSummary[];
    initialSort: BlogSort;
    initialHasMore: boolean;
    /** ISO timestamp from the server, so a wrong client clock cannot leak a scheduled post. */
    now: string;
}

async function fetchPage(from: number, sort: BlogSort, now: string): Promise<BlogPostSummary[]> {
    const { data, error } = await supabase
        .from('blog_posts')
        .select(SUMMARY_COLUMNS)
        .lte('published_at', now)
        .order('published_at', { ascending: sort === 'oldest' })
        .range(from, from + POSTS_PER_BATCH);

    if (error) {
        console.error('[blog] load more failed:', error);
        return [];
    }

    return (data ?? []) as BlogPostSummary[];
}

export const BlogList: React.FC<BlogListProps> = ({
    initialPosts,
    initialSort,
    initialHasMore,
    now,
}) => {
    const [posts, setPosts] = useState<BlogPostSummary[]>(initialPosts);
    const [sort, setSort] = useState<BlogSort>(initialSort);
    const [hasMore, setHasMore] = useState(initialHasMore);
    const [isLoading, setIsLoading] = useState(false);

    const loadMore = useCallback(async () => {
        setIsLoading(true);
        try {
            // One extra row again, so `hasMore` is exact rather than a guess.
            const rows = await fetchPage(posts.length, sort, now);
            const next = rows.slice(0, POSTS_PER_BATCH);
            setPosts((prev) => {
                const seen = new Set(prev.map((post) => post.id));
                return [...prev, ...next.filter((post) => !seen.has(post.id))];
            });
            setHasMore(rows.length > POSTS_PER_BATCH);
        } finally {
            setIsLoading(false);
        }
    }, [posts.length, sort, now]);

    const changeSort = useCallback(
        async (nextSort: BlogSort) => {
            if (nextSort === sort) return;
            setSort(nextSort);
            setIsLoading(true);
            try {
                const rows = await fetchPage(0, nextSort, now);
                setPosts(rows.slice(0, POSTS_PER_BATCH));
                setHasMore(rows.length > POSTS_PER_BATCH);
            } finally {
                setIsLoading(false);
            }
        },
        [sort, now]
    );

    return (
        <>
            <div className="flex items-center justify-between mb-8 md:mb-10">
                <p className="text-sm text-gray-500 font-medium">
                    {posts.length > 0 ? `${posts.length} post${posts.length !== 1 ? 's' : ''} loaded` : ''}
                </p>
                <div className="flex items-center gap-2">
                    <label
                        htmlFor="blog-sort"
                        className="text-xs font-semibold uppercase tracking-[0.15em] text-gray-500"
                    >
                        Sort
                    </label>
                    <select
                        id="blog-sort"
                        value={sort}
                        onChange={(event) => void changeSort(event.target.value as BlogSort)}
                        disabled={isLoading}
                        className="bg-white border border-gray-200 rounded-lg px-3 py-1.5 text-sm font-bold text-[#0a192f] focus:outline-none focus:ring-2 focus:ring-teal-300 focus:border-teal-400 cursor-pointer disabled:opacity-60"
                    >
                        <option value="newest">Newest First</option>
                        <option value="oldest">Oldest First</option>
                    </select>
                </div>
            </div>

            {posts.length === 0 && !isLoading && (
                <div className="text-center py-16 md:py-20 text-gray-400">
                    <p className="text-sm md:text-lg font-medium">No posts yet. Check back soon.</p>
                </div>
            )}

            <div className="grid md:grid-cols-2 gap-5 md:gap-8">
                {posts.map((post) => (
                    <Link
                        key={post.id}
                        href={`/blog/${post.slug}`}
                        aria-label={`Read article: ${post.title}`}
                        className="group bg-white border border-gray-100 rounded-2xl p-5 md:p-6 shadow-sm hover:shadow-lg hover:-translate-y-1 transition-all duration-300"
                    >
                        {post.image_url && (
                            <div className="w-full h-40 md:h-48 rounded-xl overflow-hidden mb-4 bg-gray-50">
                                <Image
                                    src={post.image_url}
                                    alt=""
                                    width={400}
                                    height={200}
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                                    unoptimized
                                />
                            </div>
                        )}
                        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-teal-600 mb-2">
                            {new Date(post.published_at).toLocaleDateString('en-US', {
                                year: 'numeric',
                                month: 'long',
                                day: 'numeric',
                                timeZone: 'UTC',
                            })}
                        </p>
                        <h2 className="text-base md:text-xl font-bold text-[#0a192f] mb-2 md:mb-3 group-hover:text-teal-600 transition-colors">
                            {post.title}
                        </h2>
                        <p className="text-sm text-gray-600 font-medium leading-relaxed">
                            {stripMetaFields(post.excerpt).trim()}
                        </p>
                        <div className="mt-3 md:mt-4 text-teal-600 font-bold text-xs uppercase tracking-widest group-hover:translate-x-1 transition-transform">
                            Read Article <span className="sr-only">: {post.title}</span>
                        </div>
                    </Link>
                ))}
            </div>

            {isLoading && (
                <div className="flex justify-center mt-10">
                    <div className="flex items-center gap-2 text-gray-400">
                        <span className="w-2 h-2 bg-teal-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                        <span className="w-2 h-2 bg-teal-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                        <span className="w-2 h-2 bg-teal-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                        <span className="w-2 h-2 bg-teal-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                    </div>
                </div>
            )}

            {hasMore && !isLoading && (
                <div className="flex justify-center mt-10 md:mt-12">
                    <button
                        onClick={() => void loadMore()}
                        className="px-8 py-3 rounded-xl border-2 border-gray-200 text-sm font-bold text-[#0a192f] hover:border-teal-400 hover:text-teal-600 hover:bg-teal-50 transition-all active:scale-95"
                    >
                        Load More Posts
                    </button>
                </div>
            )}
        </>
    );
};
