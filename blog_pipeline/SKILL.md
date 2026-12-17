---
name: Blog Pipeline
description: An automated blog for Next.js with a token-protected publish API, ISR listing and post pages, JSON-LD, a sitemap, and an n8n loop that writes and publishes articles on a schedule. Use when building or fixing a blog, when published posts do not appear, when the sitemap never updates, when AI-generated markdown renders as broken pipes, or when an automation needs to publish without a dashboard.
---

# Blog Pipeline

A blog that an automation writes to, extracted from a shipped Next.js site with
160 posts, with the twelve things that were wrong with it fixed and each fix
explained.

The interesting part is not the markdown renderer. It is that a blog is a public
cache plus a public write path, and almost every bug comes from treating one of
those as if it were the other.

## The shape

```
  n8n (3x a day)
      |
      |  POST /api/blog/publish   Authorization: Bearer <BLOG_ADMIN_KEY>
      v
  route handler  -->  validate  -->  insert  -->  revalidatePath
      |                                              |
      |                                              v
      |                                    /blog  /blog/<slug>  /sitemap.xml
      v
  blog_posts (RLS: public read when published, service role writes)
      |
      v
  server components  -->  BlogBody  -->  repaired markdown
```

One write path, one cache, one admin key.

## What was wrong, in severity order

### 1. The blog table was writable by anyone with the anon key

The migration shipped this:

```sql
CREATE POLICY "Service role can manage blog posts"
ON public.blog_posts
FOR ALL
USING (true)
WITH CHECK (true);
```

No `TO` clause. A policy with no `TO` applies to `PUBLIC`, which includes
`anon`. Supabase grants `anon` INSERT, UPDATE and DELETE on public tables by
default, and permissive policies are OR'd. The service role bypasses RLS and
never needed a policy at all.

So the anon key, which ships in the browser bundle, could publish, edit and
delete posts. The comment directly above the policy said "Only service role can
manage posts".

```sql
DROP POLICY IF EXISTS "Service role can manage blog posts" ON public.blog_posts;

CREATE POLICY "Admins and Managers can manage blog posts"
    ON public.blog_posts FOR ALL
    TO authenticated
    USING ((auth.jwt() -> 'app_metadata' ->> 'role') IN ('admin', 'manager'))
    WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') IN ('admin', 'manager'));

REVOKE INSERT, UPDATE, DELETE ON public.blog_posts FROM anon;
```

This is the same class of finding as `nextjs_hardening/references/rls-audit.md`,
and it is the reason that skill insists on proof by probe rather than reading the
policy file.

### 2. The admin key check authenticated the string "undefined"

```ts
const ADMIN_KEY = process.env.BLOG_ADMIN_KEY;
return request.headers.get('Authorization') === `Bearer ${ADMIN_KEY}`;
```

When `BLOG_ADMIN_KEY` is unset, the template literal is `'Bearer undefined'`:

```
BLOG_ADMIN_KEY          : undefined
template literal        : "Bearer undefined"
header "Bearer undefined": "Bearer undefined"
original check passes   : true
```

A preview deploy, a local build or a forgotten env var turned the publish
endpoint into an open one. The replacement fails closed when the key is missing
or shorter than 24 characters, and compares in constant time.

### 3. Nothing bounded the size of an article

```ts
body: z.string().min(1)
```

No maximum. A single request could store an article of any size, and every ISR
regeneration of that page paid for it again. The template caps the request body
at 1 MB before parsing and the article at 200,000 characters in the schema.

### 4. `revalidatePath` used the requested slug, not the stored one

```ts
revalidate(parsed.data.slug);   // the request
```

The lookup was `ilike`, so a request for `my-post` matched a stored `My-Post`.
The post page lives at `/blog/My-Post`, and revalidating `/blog/my-post`
refreshes nothing. The fix takes the slug off the row that was written.

### 5. The slug lookup could not see its own errors

```ts
const existing = await findPostBySlug(supabase, parsed.data.slug);
if (existing.data) { return 409; }
```

`existing.error` was never checked. Two things caused errors there:

- `slug TEXT UNIQUE` is case-sensitive, so `My-Post` and `my-post` could both
  exist. `ilike` then matched two rows, `maybeSingle()` returned an error, and
  the error was read as "not found".
- any transient database failure looked like "no such post", and POST went
  straight to an insert.

`eq` on a lowercased slug, a unique index on `lower(slug)`, and an explicit
`if (existing.error)`.

### 6. Editing a post never changed its sitemap entry

There was no `updated_at` column. `lastModified` came from `published_at`, which
does not move when you fix a typo, so Google saw an unchanged page and did not
recrawl it. The migration adds the column and a trigger; the sitemap reads it
with a fallback.

### 7. JSON-LD was one `</script>` away from breaking the page

```tsx
dangerouslySetInnerHTML={{ __html: JSON.stringify(articleSchema) }}
```

A title containing `</script>` ends the element early and the rest of the object
becomes markup. `.replace(/</g, '\\u003c')` closes it.

### 8. The Article schema was missing half its fields

Confirmed against a live page:

```
block 6 types: Article, Organization
  has dateModified: False
  has publisher: False
  has mainEntityOfPage: False
```

No `dateModified`, no `publisher`, no `mainEntityOfPage`, no `url`, no
`keywords`. Google uses those to connect an article to a site and to decide
whether it changed.

### 9. Sorting only sorted what had already loaded

`displayedPosts` sorted `allPosts` and then sliced it to a rounded-up multiple of
six, which is a no-op. "Oldest First" sorted the six newest posts. With 160 posts
loaded it was wrong by months.

Sorting is a query. Changing it refetches from offset zero in the new order.

### 10. `hasMore` was a guess

```ts
const hasMore = (posts?.length ?? 0) === POSTS_PER_BATCH;
```

Exactly six posts shows a Load More button that loads nothing. Fetch seven and
slice.

### 11. The client filtered with the visitor's clock

```ts
.lte('published_at', new Date().toISOString())   // in the browser
```

A machine an hour fast sees a scheduled post early; one an hour slow loses a
published post. The server computes `now` and passes it down.

### 12. AI markdown broke the renderer in four ways

Every one of these is reproducible from a single generation:

| What the model writes | What the page shows | Fix |
| --- | --- | --- |
| `**Meta Title:** ...` preamble | bold SEO text above the article | `stripMetaFields` |
| `\| : - - \|` delimiter row | the whole table as a paragraph of pipes | `normalizeGfmTables` |
| a box-drawing table in a fence | a grey block that overflows on a phone | `AsciiTable` |
| `%%NODE_DIAGRAM_0%%` | literal percent signs at the end of the post | `stripDiagramMarkers` |

## What is in this package

```
blog_pipeline/
├── SKILL.md
├── README.md
├── references/
│   ├── publish-api.md          the POST/PUT/PATCH contract and retry rules
│   ├── auth-and-rls.md         the key check, the RLS hole, proof by probe
│   ├── isr-and-revalidation.md ISR, revalidatePath, listing, sort, load more
│   ├── seo-metadata.md         generateMetadata, Article JSON-LD, sitemap, robots
│   ├── markdown-rendering.md   the four repair passes and the AI failure modes
│   └── n8n-automation.md       the 3x a day loop, topic choice, 409 retry
├── templates/
│   ├── app/api/blog/publish/route.ts
│   ├── app/blog/page.tsx
│   ├── app/blog/[slug]/page.tsx
│   ├── app/sitemap.ts
│   ├── app/robots.ts
│   ├── components/blog/BlogBody.tsx
│   ├── components/blog/BlogList.tsx
│   ├── components/blog/AsciiTable.tsx
│   ├── lib/blog/auth.ts                constant-time key check, body limit
│   ├── lib/blog/post-schema.ts         the publish contract
│   ├── lib/blog/revalidate.ts          purge by stored slug
│   ├── lib/blog/sanitize-content.ts    meta preamble and diagram markers
│   ├── lib/blog/normalize-gfm-tables.ts
│   ├── lib/blog/normalize-tables.ts
│   ├── lib/blog/ascii-table.ts
│   ├── lib/site.ts                     canonical origin
│   ├── types/blog.ts
│   └── supabase/migrations/blog_pipeline.sql
├── n8n/
│   └── blog-autopublish.workflow.json
└── scripts/
    ├── check-auth-logic.mjs     23 assertions, no server needed
    └── probe-blog-publish.mjs   HTTP checks, read-only by default
```

Copy `templates/` over the project root. Paths are `@/...` and line up with an
App Router project using the standard `@/*` alias.

## Workflow

1. **Apply the migration before copying anything.** The templates select
   `updated_at`, which the old table does not have, so the listing 400s until the
   column exists. Run the pre-flight query first if the table already has posts.
2. **Run `check-auth-logic.mjs`.** It needs nothing running and it proves the key
   check fails closed.
3. **Copy the templates.** Set `NEXT_PUBLIC_SITE_URL` and `NEXT_PUBLIC_SITE_NAME`.
4. **Set the env**: `BLOG_ADMIN_KEY` (48 random characters),
   `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`.
5. **Probe it** against a production build, then once with `PROBE_ALLOW_WRITES=1`
   and clean up the row.
6. **Import the n8n workflow**, set the URL and the header credential, and run it
   once manually before trusting the schedule.

## Non-negotiables

- The service role is the only writer. No policy for `anon` on `blog_posts`.
- A missing or short `BLOG_ADMIN_KEY` rejects every request. It must never
  degrade to "accept".
- Every string field has a maximum length, and the request body has a byte cap.
- Revalidate using the slug that was stored, not the slug that was sent.
- `lastModified` in the sitemap comes from a column that actually changes.
- Escape `<` in JSON-LD before it goes into `dangerouslySetInnerHTML`.
- Sorting and pagination are queries. Client-side sorting only ever sorts the
  page you already have.
- The server owns "now". A visitor's clock is not a filter.
- Repair AI markdown on the way out, not in the database. Posts already written
  need the fix too.

## Verification

```bash
# the key check, no server needed
node ../skills/blog_pipeline/scripts/check-auth-logic.mjs

# HTTP, against a production build
npm run build && npm run start
node ../skills/blog_pipeline/scripts/probe-blog-publish.mjs

# with the key, still no writes
BLOG_ADMIN_KEY=... node ../skills/blog_pipeline/scripts/probe-blog-publish.mjs

# one real publish, then clean up
BLOG_ADMIN_KEY=... PROBE_ALLOW_WRITES=1 node ../skills/blog_pipeline/scripts/probe-blog-publish.mjs
```

The probe is read-only unless you opt in. `PROBE_ROUTE_PATCHED=1` adds the body
limit checks and assumes the route in this skill: against an unpatched route the
two oversized requests are accepted and create a post, and the script says so.
