# ISR, revalidation and the listing

A blog is a public cache. Three things read from it: the listing, the post page
and the sitemap. All three are statically generated, all three go stale, and the
publish API has one chance to invalidate each of them correctly.

Everything in this file is a consequence of that sentence.

## The cache

```ts
export const revalidate = 3600;
```

Sixty minutes, on both `/blog` and `/blog/[slug]`. The pages are generated at
build time, served from the cache, and regenerated in the background when a
request arrives after the window expires.

`generateStaticParams` decides what exists at build time:

```ts
export async function generateStaticParams() {
    const { data } = await supabase
        .from('blog_posts')
        .select('slug')
        .lte('published_at', new Date().toISOString());

    return (data ?? []).map((post: { slug: string }) => ({ slug: post.slug }));
}
```

With 160 posts that is 160 pages built at deploy time. A post published after the
deploy is not in that list, so it is generated on first request and then cached.
That is the behaviour you want, and it is why `revalidatePath` on the publish
route is not optional: without it the first request for a new post is a cold
render, and until someone happens to request it the page does not exist as a
cache entry at all.

`generateStaticParams` is not the gate on what is visible. The RLS `SELECT` policy
is. A post with a future `published_at` is excluded from both, so the two agree.

## The revalidation bug

```ts
function revalidate(slug: string) {
    revalidatePath('/blog');
    revalidatePath('/blog/' + slug);
    revalidatePath('/sitemap.xml');
}

// called as
revalidate(parsed.data.slug);   // the slug from the request
```

The slug that was written and the slug that was requested are usually the same
string and occasionally are not:

- the lookup was `ilike('slug', slug)`, so a request for `my-post` matched a
  stored `My-Post`
- the post page lives at `/blog/My-Post`, because that is the stored slug
- `revalidatePath('/blog/my-post')` refreshes a path that does not exist

The post stayed stale, the publish returned 201, and nothing logged a warning.

The fix is to take the slug off the row that was written:

```ts
export function revalidatePost({ slug, previousSlug }: RevalidateTarget): void {
    revalidatePath('/blog');
    revalidatePath(`/blog/${slug}`);

    if (previousSlug && previousSlug !== slug) {
        revalidatePath(`/blog/${previousSlug}`);
    }

    revalidatePath('/sitemap.xml');
}
```

Called with the response row:

```ts
const { data, error } = await admin.from('blog_posts').update(...).select().single();
revalidatePost({ slug: data.slug, previousSlug: existing.data.slug });
```

`data` is what the database returned, so `data.slug` is what the page is served
at. It cannot drift from the URL, because the URL is built from it.

The `previousSlug` branch is for a future rename. Today the schema does not allow
one, but the moment it does, the old path is a cached 200 that would otherwise
stay live forever.

## `revalidatePath` and dynamic segments

```ts
revalidatePath(`/blog/${slug}`);   // the specific page
revalidatePath('/blog/[slug]', 'page');   // every page under the segment
```

The first is what you want after a publish. The second invalidates all 160 post
pages, which means the next 160 requests are cold renders, which is a self
inflicted cache stampede.

The second form needs the literal route pattern, not a real path. `/blog/my-post`
in that position matches nothing and silently does nothing.

## The sitemap is a route, not a page

```ts
revalidatePath('/sitemap.xml');
```

`app/sitemap.ts` generates `/sitemap.xml`. Revalidating the page path does not
touch it, and the metadata route has its own `revalidate` window. Without this
line a new post is live but invisible to crawlers until that window expires.

If your sitemap has an explicit `revalidate`:

```ts
export const revalidate = 3600;   // in app/sitemap.ts
```

then `revalidatePath('/sitemap.xml')` is still what purges it on demand. The
constant is the fallback, not a replacement.

## The listing

```ts
const now = new Date().toISOString();

const { data, error } = await supabase
    .from('blog_posts')
    .select(SUMMARY_COLUMNS)
    .lte('published_at', now)
    .order('published_at', { ascending: false })
    .range(0, POSTS_PER_BATCH);

const rows = (data ?? []) as BlogPostSummary[];
const initialPosts = rows.slice(0, POSTS_PER_BATCH);
```

`.range(0, 6)` asks for seven rows when `POSTS_PER_BATCH` is six. The extra row is
the only honest answer to "is there more".

```tsx
<BlogList
    initialPosts={initialPosts}
    initialSort="newest"
    initialHasMore={rows.length > POSTS_PER_BATCH}
    now={now}
/>
```

### Why seven rows

```ts
const hasMore = (posts?.length ?? 0) === POSTS_PER_BATCH;   // the original
```

Wrong in both directions:

- exactly six posts: `6 === 6` is true, so the button appears and loads nothing
- exactly seven posts: the seventh is never fetched, so the button never appears
  and the post is unreachable

Fetching `n + 1` and testing `rows.length > n` is exact and costs one row.

### Why `now` comes from the server

```ts
// in the client component, the original
.lte('published_at', new Date().toISOString())
```

`new Date()` in a client component is the visitor's clock. A machine an hour fast
sees a scheduled post an hour early. A machine set to 2019 sees nothing. A
machine set to 2030 sees everything.

The server computes `now` once, at render, and passes it down as a string. The
client uses it for every subsequent query. The value is stable for the lifetime
of the page, which also makes the pagination offsets consistent: a page rendered
at 09:00 and a Load More clicked at 09:05 both filter against 09:00.

## Sorting is a query

```ts
const displayedPosts = useMemo(() => {
    const sorted = [...allPosts];
    sorted.sort((a, b) => { /* ... */ });
    return sorted.slice(0, POSTS_PER_BATCH * Math.ceil(allPosts.length / POSTS_PER_BATCH));
}, [allPosts, sort]);
```

Two bugs in five lines.

The slice is a no-op: `POSTS_PER_BATCH * Math.ceil(allPosts.length / 6)` is always
at least `allPosts.length`, so it returns everything.

The sort only sees what has been loaded. With six posts on screen, "Oldest First"
sorted those six and called the oldest of them the oldest post. The 154 older
posts were never in the array.

Sorting is a query parameter:

```ts
async function fetchPage(from: number, sort: BlogSort, now: string) {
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
```

Changing the sort refetches from offset zero in the new order and resets the
batch:

```ts
const changeSort = useCallback(async (nextSort: BlogSort) => {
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
}, [sort, now]);
```

That is one extra round trip on a click the visitor made deliberately. The
alternative, fetching all 160 posts up front so the sort can be local, is 160
rows of `excerpt` on every page load.

### The duplicate guard

```ts
setPosts((prev) => {
    const seen = new Set(prev.map((post) => post.id));
    return [...prev, ...next.filter((post) => !seen.has(post.id))];
});
```

`range(from, to)` is offset based. If a post is published between two loads, every
row shifts down by one and the page boundary returns an overlap. Without the
guard the same post appears twice and React logs a duplicate key warning.

Offset pagination is the wrong tool for a feed that changes underneath the
reader. Keyset pagination is the right one:

```ts
.lt('published_at', posts[posts.length - 1].published_at)
.limit(POSTS_PER_BATCH + 1)
```

It has no overlap and no skipped rows, and it needs the sort column to be unique
or the tie-break to be included. For a blog publishing three times a day, offset
plus a duplicate guard is fine, and it is what ships here. Know which one you
have.

## The order of the checks on the client

```tsx
{posts.length === 0 && !isLoading && (
    <div className="text-center py-16 md:py-20 text-gray-400">
        <p className="text-sm md:text-lg font-medium">No posts yet. Check back soon.</p>
    </div>
)}

{/* the grid */}

{isLoading && (/* three dots */)}

{hasMore && !isLoading && (/* Load More */)}
```

`!isLoading` on the empty state and on the button, and not on the grid. During a
sort change the grid still shows the previous posts, which is better than a blank
screen; the button is hidden because clicking it mid-fetch would race.

## Hydration

`new Date(post.published_at).toLocaleDateString('en-US', { ..., timeZone: 'UTC' })`

The explicit `timeZone: 'UTC'` is not decoration. `toLocaleDateString` with no
zone uses the runtime's local zone, which is the server's during SSR and the
visitor's after hydration. A post published at 23:30 UTC renders as one date on
the server and another in a browser west of Greenwich, and React reports a
hydration mismatch.

Either pin the zone, as here, or render the date in a server component and pass
the string down.

## What the probe checks

```
PASS  the post page is live without waiting for ISR  200
PASS  the sitemap lists the post
PASS  PATCH updated the page and kept the body
```

The first one is the important one. It publishes a post and immediately fetches
`/blog/<slug>`. If `revalidatePath` ran with the right slug, the page is a 200
with the new content. If it ran with the wrong slug, this is a cold render that
happens to succeed anyway, so the check that actually distinguishes them is the
PATCH one: fetch the page, PATCH the excerpt, fetch it again, and assert the new
excerpt is served. A stale cache fails that.

## Checklist

- [ ] `revalidate` is set on the listing, the post page and the sitemap
- [ ] `generateStaticParams` filters on `published_at`
- [ ] revalidation uses the stored slug, not the request
- [ ] `/sitemap.xml` is revalidated explicitly
- [ ] `revalidatePath('/blog/[slug]', 'page')` is never used on a publish
- [ ] the listing fetches one more row than it renders
- [ ] `hasMore` is `rows.length > n`, not `rows.length === n`
- [ ] `now` is computed on the server and passed down
- [ ] sort is a query, not a client-side sort of the loaded batch
- [ ] changing sort refetches from offset zero
- [ ] pagination de-duplicates by id, or uses keyset pagination
- [ ] dates render with an explicit `timeZone`
- [ ] query errors are logged, not swallowed
