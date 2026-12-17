# The publish API

One route, three verbs, one key. It exists so an automation can publish without
a human in a dashboard, which makes every failure mode something the automation
has to be able to act on.

```
POST   /api/blog/publish    create          201, 409 on an existing slug
PUT    /api/blog/publish    replace by slug 200, 404 when unknown
PATCH  /api/blog/publish    partial by slug 200, 404 when unknown
```

## Why three verbs instead of one

An automation that only ever creates needs one verb. The moment a workflow
retries, or a human fixes a typo, or the same topic is generated twice, it needs
a way to write to a slug that already exists.

`POST` twice is a duplicate. `PUT` twice is idempotent. That difference is the
whole reason `PUT` and `PATCH` exist here, and it is why the n8n workflow can
retry a failed publish without checking anything first.

| Verb | Requires | Leaves alone | Use when |
| --- | --- | --- | --- |
| `POST` | every article field | nothing, it inserts | first publish |
| `PUT` | every article field | `published_at` unless sent | a full rewrite, safe to retry |
| `PATCH` | `slug` plus at least one field | everything not sent | fixing a title, an excerpt, a body |

## The contract

```ts
const SlugSchema = z.string().min(1).max(200)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be kebab-case');

const OptionalMetaFields = {
    image_url: z.string().url().max(2000).optional(),
    metaDescription: z.string().max(500).optional(),
    keywords: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
    featuredImage: z.string().url().max(2000).optional(),
    author: z.string().trim().max(200).optional(),
    source: z.string().trim().max(200).optional(),
    publishedAt: DateSchema.optional(),
};

const ArticleFields = {
    title: z.string().trim().min(1).max(200),
    excerpt: z.string().trim().min(1).max(500),
    body: z.string().min(1).max(200_000),
};
```

Every field has an upper bound. The version this replaces had
`body: z.string().min(1)` and no request body cap at all, so one request could
store an article of any size and every ISR regeneration of that page paid for it
again.

`body` is capped at 200,000 characters, roughly 35,000 words, which is longer
than any blog post and short enough that a page render is bounded.

### The slug pattern is load bearing

`^[a-z0-9]+(?:-[a-z0-9]+)*$` is not cosmetic:

- it makes the slug safe in a URL with no encoding
- it forbids `%` and `_`, which are `ilike` wildcards
- it forbids `.` and `/`, so it cannot escape a path segment
- it forbids uppercase, so the unique index on `lower(slug)` and the `eq` lookup
  agree by construction

The last point is what allows the case-insensitive lookup to be an `eq` instead
of an `ilike`. See `auth-and-rls.md`.

## POST

```ts
const auth = checkAdminKey(request);
if (!auth.ok) return unauthorized(auth.reason);

const parsedBody = await readJson(request);
if (!parsedBody.ok) return parsedBody.response;

const parsed = CreateSchema.safeParse(parsedBody.value);
if (!parsed.success) {
    return NextResponse.json(
        { error: 'Validation failed', details: parsed.error.flatten().fieldErrors },
        { status: 400 }
    );
}
```

Order matters. The key is checked before the body is read, so an unauthenticated
request never allocates memory for a payload. The body limit is checked before
`request.json()` parses it, for the same reason.

Then the existence check, and then the insert:

```ts
const existing = await findPostBySlug(admin, parsed.data.slug);

if (existing.error) {
    console.error('[blog/publish] slug lookup failed:', existing.error);
    return NextResponse.json({ error: 'Lookup failed' }, { status: 500 });
}

if (existing.data) {
    return NextResponse.json(
        { error: 'A post with this slug already exists', slug: existing.data.slug },
        { status: 409 }
    );
}
```

The `existing.error` branch is not defensive noise. The original route only
checked `existing.data`, and `maybeSingle()` returns `data: null` together with an
error when the query matches more than one row. The error was read as "not
found" and the insert ran into the unique constraint, which produced a confusing
409 from a code path that was supposed to have already returned one.

Finally the insert, with the race mapped to the same 409:

```ts
if (error) {
    if (error.code === '23505') {
        return NextResponse.json(
            { error: 'A post with this slug already exists', slug: parsed.data.slug },
            { status: 409 }
        );
    }
    console.error('[blog/publish] insert failed:', error);
    return NextResponse.json({ error: 'Database error' }, { status: 500 });
}
```

Two concurrent creates can both pass the lookup. The unique index is the real
guard, so the constraint violation has to be translated. Without this branch a
retry storm produces 500s that the workflow cannot distinguish from an outage.

## PUT

A full replace, matched by slug. Two decisions:

**Keep the original `published_at`.** Overwriting it on every edit reorders the
listing and resets the sitemap's `lastModified` for no reason.

```ts
published_at: parsed.data.publishedAt ?? existing.data.published_at,
```

**Revalidate the stored slug, not the requested one.**

```ts
revalidatePost({ slug: data.slug, previousSlug: existing.data.slug });
```

`data` is the row as written, so `data.slug` is what the post page is actually
served at. The original called `revalidate(parsed.data.slug)`, which is the
request. When the lookup was case-insensitive those differed, and the wrong path
was purged. `isr-and-revalidation.md` has the full story.

## PATCH

The verb that has to be careful, because "partial" and "full field map" are
incompatible.

```ts
const PATCHABLE = [
    ['title', 'title'],
    ['excerpt', 'excerpt'],
    ['body', 'body'],
    ['image_url', 'image_url'],
    ['featuredImage', 'featured_image'],
    ['metaDescription', 'meta_description'],
    ['keywords', 'keywords'],
    ['author', 'author'],
    ['source', 'source'],
] as const;

const patch: Record<string, unknown> = {};
for (const [source, column] of PATCHABLE) {
    const value = parsed.data[source];
    if (value !== undefined) patch[column] = value;
}

if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: 'No fields to update' }, { status: 400 });
}
```

Run `mapPostFields` over a partial input and every field the caller left out
becomes `null` or `[]`. A request that fixes an excerpt silently blanks the body.
That is the failure the probe's last check looks for.

`slug` stays required in `PatchSchema` even though nothing patches it, because it
is the matcher. Renaming a slug is a different operation with different
consequences: old URLs 404, inbound links break, the sitemap changes. It should
not happen by accident inside a partial update.

The empty-patch guard matters because Supabase will happily issue
`update blog_posts set` with no assignments and return a row, so a no-op PATCH
looks like success.

## Status codes

| Code | Meaning | What the automation should do |
| --- | --- | --- |
| 201 | created | done |
| 200 | replaced or patched | done |
| 400 | validation failed, `details` says which field | fix the prompt, retrying is pointless |
| 401 | key missing, wrong, or unset on the server | alert a human, retrying is pointless |
| 404 | no post with that slug | for PUT/PATCH, the post was deleted |
| 409 | slug exists | suffix and retry, or accept it is already published |
| 413 | body over 1 MB | shorten the article |
| 500 | database or lookup failure | retry with backoff |

The split that matters: **4xx is the automation's fault and retrying is
wasteful; 5xx is the server's fault and retrying is right.** A workflow that
retries a 400 three times burns three model generations to get the same 400.

## Error bodies

```ts
return NextResponse.json(
    { error: 'Validation failed', details: parsed.error.flatten().fieldErrors },
    { status: 400 }
);
```

`flatten().fieldErrors` gives the automation a machine-readable reason:
`{"body": ["String must contain at most 200000 character(s)"]}`. Without it the
only signal is "400", and the fix is guesswork.

What never goes in the body is the database error, the key, or the stack. The
detail goes to `console.error`, the client gets a sentence:

```ts
function unauthorized(reason: string | undefined) {
    console.warn('[blog/publish] rejected:', reason);
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
}
```

`reason` is for the log. Telling a caller "key length mismatch" versus "key
mismatch" is a free oracle for guessing the key one byte at a time.

## The admin client

```ts
function getAdmin(): SupabaseClient | null {
    if (!supabaseUrl || !supabaseServiceKey) return null;
    return createClient(supabaseUrl, supabaseServiceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
    });
}
```

`persistSession: false` matters on a server. Without it the client writes session
state into a store it shares between requests, and `autoRefreshToken` starts a
timer that keeps the process alive after the response.

Returning `null` rather than throwing keeps the failure a clean 500 with a log
line, instead of an unhandled rejection in a route handler.

## Why the route is not a server action

A server action is a POST to the page it lives on, with a Next-generated action
id, and it is bound to the session cookie. An n8n workflow has no cookie and no
page. It needs a stable URL and a bearer token.

The trade is that the route has to do its own auth, which is what `auth.ts` is
for.

## Testing it

`scripts/probe-blog-publish.mjs` covers the whole surface in three levels. The
default level is read-only and sends only requests that must be rejected, so it
is safe against production:

```bash
node ../skills/blog_pipeline/scripts/probe-blog-publish.mjs
```

The one check worth understanding is the PATCH revalidation check. It sends
`{ slug, excerpt }` and then fetches the page, asserting both that the new
excerpt is served and that the body is still there. Those are two different bugs:
a missing `revalidatePath`, and a full field map over a partial input.

## Checklist

- [ ] the key is checked before the body is read
- [ ] the body byte cap is checked before `request.json()`
- [ ] every string field has a maximum
- [ ] `slug` is kebab-case only
- [ ] `existing.error` is checked, not just `existing.data`
- [ ] `23505` on insert maps to 409
- [ ] PUT keeps the original `published_at` unless one is sent
- [ ] PATCH builds its object from the keys that were sent
- [ ] an empty PATCH is a 400, not a no-op 200
- [ ] revalidation uses the stored slug
- [ ] validation errors carry `details`
- [ ] database errors, keys and stacks never reach the response
