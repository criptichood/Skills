import { supabase } from '@/lib/supabase';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { BlogBody } from '@/components/blog/BlogBody';
import { stripMetaFields } from '@/lib/blog/sanitize-content';
import type { BlogPost } from '@/types/blog';
import { SITE_NAME, absoluteUrl } from '@/lib/site';

/**
 * One post.
 *
 * Three things here were wrong in the version this replaces and all three are
 * the kind of bug that looks fine until a crawler or a client sees it.
 *
 * 1. JSON-LD was built with `JSON.stringify(schema)` inside
 *    `dangerouslySetInnerHTML`. A title containing `</script>` ends the script
 *    element early and everything after it becomes markup. Escaping `<` as
 *    `\u003c` is one line and closes it.
 *
 * 2. The Article schema had no `dateModified`, no `publisher`, no
 *    `mainEntityOfPage` and no `url`. Google uses those to connect the article
 *    to the site and to decide whether it changed.
 *
 * 3. `generateMetadata` had no `publishedTime` or `modifiedTime`, so every share
 *    preview and every article card was undated.
 */

export const revalidate = 3600;

interface PageProps {
    params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
    const { data } = await supabase
        .from('blog_posts')
        .select('slug')
        .lte('published_at', new Date().toISOString());

    return (data ?? []).map((post: { slug: string }) => ({ slug: post.slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { slug } = await params;

    const { data: post } = await supabase
        .from('blog_posts')
        .select('title, excerpt, image_url, published_at, updated_at, author')
        .eq('slug', slug)
        .maybeSingle<{
            title: string;
            excerpt: string;
            image_url: string | null;
            published_at: string;
            updated_at: string | null;
            author: string | null;
        }>();

    if (!post) return { title: `Post not found | ${SITE_NAME}` };

    const description = stripMetaFields(post.excerpt).trim() || post.title;
    const url = absoluteUrl(`/blog/${slug}`);
    const modified = post.updated_at ?? post.published_at;

    return {
        title: `${post.title} | ${SITE_NAME}`,
        description,
        alternates: { canonical: url },
        openGraph: {
            title: post.title,
            description,
            type: 'article',
            url,
            siteName: SITE_NAME,
            publishedTime: post.published_at,
            modifiedTime: modified,
            authors: post.author ? [post.author] : undefined,
            images: post.image_url ? [{ url: post.image_url }] : undefined,
        },
        twitter: {
            card: 'summary_large_image',
            title: post.title,
            description,
            images: post.image_url ? [post.image_url] : undefined,
        },
    };
}

export default async function BlogPostPage({ params }: PageProps) {
    const { slug } = await params;

    const { data: post, error } = await supabase
        .from('blog_posts')
        .select('*')
        .eq('slug', slug)
        .maybeSingle<BlogPost>();

    if (error) console.error('[blog] post query failed:', error);
    if (!post) notFound();

    const description = stripMetaFields(post.excerpt).trim() || post.title;
    const url = absoluteUrl(`/blog/${post.slug}`);
    const modified = post.updated_at ?? post.published_at;

    const articleSchema = {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: post.title,
        description,
        url,
        mainEntityOfPage: { '@type': 'WebPage', '@id': url },
        datePublished: post.published_at,
        dateModified: modified,
        ...(post.image_url ? { image: [post.image_url] } : {}),
        ...(post.keywords && post.keywords.length > 0
            ? { keywords: post.keywords.join(', ') }
            : {}),
        author: {
            '@type': post.author ? 'Person' : 'Organization',
            name: post.author || SITE_NAME,
        },
        publisher: {
            '@type': 'Organization',
            name: SITE_NAME,
            url: absoluteUrl('/'),
        },
    };

    return (
        <div className="pt-20 md:pt-28 pb-16 md:pb-24 bg-white min-h-screen">
            <script
                type="application/ld+json"
                // `</script>` inside a string ends the element. Escaping `<`
                // costs nothing and makes the block impossible to break out of.
                dangerouslySetInnerHTML={{
                    __html: JSON.stringify(articleSchema).replace(/</g, '\\u003c'),
                }}
            />

            <article className="px-6 md:px-12 max-w-3xl mx-auto">
                <Link
                    href="/blog"
                    className="inline-flex items-center gap-1.5 text-sm font-bold text-teal-600 hover:text-teal-700 mb-6 md:mb-8 transition-colors"
                >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
                    </svg>
                    Back to Blog
                </Link>

                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-teal-600 mb-3">
                    {new Date(post.published_at).toLocaleDateString('en-US', {
                        year: 'numeric',
                        month: 'long',
                        day: 'numeric',
                        timeZone: 'UTC',
                    })}
                </p>

                <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold text-[#0a192f] tracking-tight leading-[1.08] mb-4 md:mb-6">
                    {post.title}
                </h1>

                {description && (
                    <p className="text-base sm:text-lg md:text-xl text-gray-600 font-medium mb-8 md:mb-10 leading-relaxed max-w-3xl">
                        {description}
                    </p>
                )}

                {post.image_url && (
                    <div className="w-full h-[200px] md:h-[400px] rounded-2xl overflow-hidden mb-8 md:mb-12 bg-gray-50">
                        <Image
                            src={post.image_url}
                            alt=""
                            width={1200}
                            height={600}
                            className="w-full h-full object-cover"
                            unoptimized
                            priority
                        />
                    </div>
                )}

                <div className="text-sm md:text-base">
                    <BlogBody content={post.body} imageUrl={post.image_url} />
                </div>
            </article>
        </div>
    );
}
