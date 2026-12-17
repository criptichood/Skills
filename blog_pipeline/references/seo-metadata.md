# SEO, metadata and JSON-LD

Three surfaces: the `<head>` metadata, the structured data in the body, and the
sitemap. They are generated from different places and they have to agree, because
a crawler cross-checks them.

## `generateMetadata`

```ts
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { slug } = await params;

    const { data: post } = await supabase
        .from('blog_posts')
        .select('title, excerpt, image_url, published_at, updated_at, author')
        .eq('slug', slug)
        .maybeSingle();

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
```

The version this replaces had `openGraph: { title, description, type: 'website' }`
and nothing else. Concretely, that meant:

- `type: 'website'` on an article, so article-specific cards did not apply
- no `publishedTime` or `modifiedTime`, so every share preview was undated
- no `url`, so the canonical was inferred from the request host
- no `siteName`
- no `alternates.canonical` at all, so `?utm_source=` variants competed with the
  real page

### `stripMetaFields` on the excerpt

An AI-generated excerpt frequently begins with `**Meta Description:**`. Left
alone, that string becomes the `<meta name="description">` and the text of every
share card. It is the same sanitizer the body uses; see
`markdown-rendering.md`.

### `params` is a Promise

```ts
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
```

Next 15 and later. Reading `params.slug` directly is a type error and, at runtime,
`undefined`.

### Never throw in `generateMetadata`

```ts
if (!post) return { title: `Post not found | ${SITE_NAME}` };
```

A throw here is a 500 on a page that is about to `notFound()`. Returning a title
lets the page render its own 404 with correct metadata.

## The JSON-LD block

```tsx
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

<script
    type="application/ld+json"
    dangerouslySetInnerHTML={{
        __html: JSON.stringify(articleSchema).replace(/</g, '\\u003c'),
    }}
/>
```

Verified against the live page this came from:

```
block 6 types: Article, Organization
  has dateModified: False
  has publisher: False
  has mainEntityOfPage: False
```

Three fields missing, all of them required by Google's Article guidance:

| Field | Why it is not optional |
| --- | --- |
| `dateModified` | freshness signal; without it an edited article looks unchanged |
| `publisher` | ties the article to an entity; required for Article rich results |
| `mainEntityOfPage` | says which URL the article is the main content of |
| `url` | the canonical, in the graph rather than only in `<link>` |
| `keywords` | weak signal, but free if the column exists |

### The `</script>` escape

```ts
JSON.stringify(articleSchema).replace(/</g, '\\u003c')
```

`JSON.stringify` does not escape `<`. A title containing `</script>` ends the
script element, and everything after it in the object is parsed as HTML. In the
best case the page has visible garbage; in the worst case it is stored XSS,
because the title comes from a publish API.

`\u003c` is valid JSON and parses back to `<`. It is the standard fix and it is
one line.

The same applies to `>` and `&` in some contexts, but `<` is the one that ends
the element. Escaping all three is harmless:

```ts
.replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
```

### One Article block, not six

The live page had six `application/ld+json` blocks, and `Organization` appeared
in two of them:

```
block 1 types: AdministrativeArea, City, GeoCoordinates, LocalBusiness, Person, PostalAddress, State
block 2 types: Organization, Person
block 3 types: EntryPoint, SearchAction, WebSite
block 4 types: Answer, FAQPage, Question
block 5 types: BreadcrumbList, ListItem
block 6 types: Article, Organization
```

That is a sitewide layout injecting five blocks plus the page's own. It works,
but it is worth knowing two things:

- duplicate `Organization` entities across blocks are reconciled by `@id`. Two
  blocks with no `@id` and different fields are two different organisations, and
  Google picks one.
- `FAQPage` markup on a page with no visible FAQ is a structured data violation,
  not a bonus.

Keep the Article block on the post page. Keep sitewide blocks in the layout, give
each entity an `@id`, and do not emit `FAQPage` unless the questions are on the
page.

## The sitemap

```ts
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
    const now = new Date();

    const { data: posts, error } = await supabase
        .from('blog_posts')
        .select('slug, published_at, updated_at')
        .lte('published_at', now.toISOString())
        .order('published_at', { ascending: false });

    if (error) console.error('[sitemap] blog query failed:', error);

    const blogRoutes: MetadataRoute.Sitemap = (posts ?? []).map((post) => ({
        url: `${SITE_URL}/blog/${post.slug}`,
        lastModified: new Date(post.updated_at ?? post.published_at),
        changeFrequency: 'monthly',
        priority: 0.6,
    }));

    return [...staticRoutes, ...blogRoutes];
}
```

### `lastModified` has to move

The table had no `updated_at` column. `lastModified` came from `published_at`,
which does not change when you fix a typo. Google reads an unchanged
`lastModified` as an unchanged page and deprioritises the recrawl, so edits went
unindexed for weeks.

Two parts to the fix:

```sql
ALTER TABLE public.blog_posts ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE OR REPLACE FUNCTION public.touch_blog_post_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

CREATE TRIGGER blog_posts_touch_updated_at
    BEFORE UPDATE ON public.blog_posts
    FOR EACH ROW EXECUTE FUNCTION public.touch_blog_post_updated_at();
```

A trigger, not application code. The publish API could set it, but a psql edit, a
seed script and a future admin tool do not go through the publish API. The
trigger catches all of them.

`SET search_path` on the function is a Supabase linter requirement (`0011`) and
it also stops a search path attack on a `SECURITY DEFINER` function.

### Only published posts

```ts
.lte('published_at', now.toISOString())
```

The RLS policy already filters this, so the clause is redundant for an `anon`
client. Keep it anyway: the sitemap is often generated with a client that has a
different role, and a sitemap entry that 404s is worse than a missing one.

### `SITE_URL` from env

```ts
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'https://example.com').replace(/\/+$/, '');
```

The original hardcoded `https://www.growency.ai` in the sitemap, in the metadata
and in the JSON-LD, in three places. A staging deploy published production
canonicals, and a rebrand leaves stale URLs for months.

The trailing slash strip is not cosmetic. `${SITE_URL}/blog` with a
trailing-slash `SITE_URL` produces `https://example.com//blog`, which is a
different URL.

### Priorities

```ts
{ path: '/', changeFrequency: 'monthly', priority: 1 },
{ path: '/blog', changeFrequency: 'weekly', priority: 0.8 },
```

Google ignores `priority` and `changeFrequency`. They cost nothing and they make
the file readable for a human. Do not spend time tuning them.

What does matter: the sitemap should contain the URLs you want indexed and no
others. A sitemap with 400 URLs where 200 redirect is a quality signal against
you.

## `robots.ts`

```ts
export default function robots(): MetadataRoute.Robots {
    return {
        rules: [{ userAgent: '*', allow: '/', disallow: ['/api/'] }],
        sitemap: `${SITE_URL}/sitemap.xml`,
        host: SITE_URL,
    };
}
```

Two rules to keep:

**The `sitemap` line.** Without it a crawler still finds the sitemap, eventually.
"Eventually" is weeks, and a blog publishing three times a day does not have
weeks.

**Do not disallow `/_next/`.** It is a common copy-paste. Googlebot needs the CSS
and JS to render the page, and blocking them makes every mobile page render
unstyled, which is a real ranking problem.

## Canonicals

```ts
alternates: { canonical: url }
```

On both the listing and the post page. Without it, `?utm_source=newsletter` and
`?ref=twitter` are separate URLs serving identical content, and the ranking
signal is split between them.

Build the canonical from `SITE_URL` plus the stored slug, never from the request
host. `headers().get('host')` behind a proxy returns the internal hostname, and
the canonical becomes `http://localhost:3000/blog/...`.

## Open Graph images

```ts
images: post.image_url ? [{ url: post.image_url }] : undefined,
```

`undefined` rather than `[]`. An empty array tells Next to emit
`og:image` with nothing, which is worse than omitting it: the platform then falls
back to nothing instead of to the layout default.

Absolute URLs are required. `og:image` with a relative path is ignored by every
platform.

## What to check on a live page

```bash
curl -s https://example.com/blog/some-post | grep -o 'application/ld+json'
curl -s https://example.com/sitemap.xml | head -40
curl -s https://example.com/robots.txt
```

Then paste the post URL into Google's Rich Results Test and Schema.org validator.
They report missing required fields that no amount of reading the code will
surface, because the requirement list changes.

## Checklist

- [ ] `generateMetadata` returns `alternates.canonical` from `SITE_URL`
- [ ] `openGraph.type` is `article` on a post
- [ ] `publishedTime` and `modifiedTime` are set
- [ ] `twitter.card` is `summary_large_image` when there is an image
- [ ] images are absolute URLs, and omitted rather than empty
- [ ] `params` is awaited
- [ ] `generateMetadata` never throws
- [ ] the Article schema has `dateModified`, `publisher`, `mainEntityOfPage`, `url`
- [ ] `author` is `Person` or `Organization`, not a bare string
- [ ] JSON-LD escapes `<` before `dangerouslySetInnerHTML`
- [ ] one Article block per page, and sitewide entities carry `@id`
- [ ] `FAQPage` only where the questions are visible
- [ ] the sitemap reads `updated_at`, with a fallback
- [ ] a trigger maintains `updated_at`, not application code
- [ ] the sitemap only lists published posts
- [ ] `robots.txt` names the sitemap and does not block `/_next/`
- [ ] the sitemap is revalidated on publish
