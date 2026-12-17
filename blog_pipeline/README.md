# Blog Pipeline skill

An automated blog for Next.js: a token-protected publish API, ISR listing and
post pages, Article JSON-LD, a sitemap that updates, and an n8n workflow that
writes and publishes on a schedule.

Extracted from a production site with 160 posts, with twelve real defects fixed
and documented.

## Structure

```
blog_pipeline/
├── SKILL.md
├── references/
│   ├── publish-api.md           POST, PUT, PATCH, status codes, retries
│   ├── auth-and-rls.md          the key check, the RLS hole, proof by probe
│   ├── isr-and-revalidation.md  ISR, revalidatePath, listing, sort, load more
│   ├── seo-metadata.md          metadata, Article JSON-LD, sitemap, robots
│   ├── markdown-rendering.md    the four repair passes, AI failure modes
│   └── n8n-automation.md        the scheduled loop, topic choice, 409 retry
├── templates/
│   ├── app/api/blog/publish/    route.ts
│   ├── app/blog/                page.tsx, [slug]/page.tsx
│   ├── app/                     sitemap.ts, robots.ts
│   ├── components/blog/         BlogBody, BlogList, AsciiTable
│   ├── lib/blog/                auth, post-schema, revalidate, sanitizers
│   ├── lib/site.ts
│   ├── types/blog.ts
│   └── supabase/migrations/     blog_pipeline.sql
├── n8n/
│   └── blog-autopublish.workflow.json
└── scripts/
    ├── check-auth-logic.mjs     23 assertions, no server needed
    └── probe-blog-publish.mjs   HTTP checks
```

## Requirements

- Next.js 15 or newer, App Router
- React 19
- Zod (3 or 4)
- Supabase, for the table and the service role client
- `react-markdown` and `remark-gfm`, for the article body
- Tailwind CSS, for the component classes
- Node 22 or newer, for the scripts
- n8n, only if you want the scheduled publishing loop

## Quick start

```bash
# 1. prove the key check fails closed
node ../skills/blog_pipeline/scripts/check-auth-logic.mjs

# 2. apply the migration FIRST, in the Supabase SQL editor
#    templates/supabase/migrations/blog_pipeline.sql
#    if the table already has posts, run the pre-flight query in it first

# 3. copy the templates over the project root
cp -r templates/* .

# 4. env
#    NEXT_PUBLIC_SITE_URL, NEXT_PUBLIC_SITE_NAME
#    NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
#    BLOG_ADMIN_KEY  (48 random characters: openssl rand -base64 48)

# 5. build and probe
npm run build
npm run start
node ../skills/blog_pipeline/scripts/probe-blog-publish.mjs
BLOG_ADMIN_KEY=... node ../skills/blog_pipeline/scripts/probe-blog-publish.mjs
```

The migration has to land before the code. The templates select `updated_at`,
which the older table does not have, so the listing returns a 400 until the
column exists.

PowerShell does not support `VAR=value node ...` or `&&` in older versions:

```powershell
$env:BLOG_ADMIN_KEY = '...'
$env:VERIFY_BASE_URL = 'http://localhost:3000'
node ..\skills\blog_pipeline\scripts\probe-blog-publish.mjs
```

## The scripts

| Script | Checks | Needs |
| --- | --- | --- |
| `check-auth-logic.mjs` | 23 assertions: fail closed on a missing or short key, accept the exact key, reject `Bearer undefined`, wrong lengths, prefixes, other schemes, and the body size limit | nothing running |
| `probe-blog-publish.mjs` | 405 on GET, 401 on every bad credential, 400 on invalid payloads, 404 on unknown slugs, 413 and 400 on oversized input, then create, duplicate, page, JSON-LD, sitemap and PATCH revalidation | a running server |

Both exit non-zero on failure. `check-auth-logic.mjs` compiles the real
`lib/blog/auth.ts` with the project's own `tsc`, so it tests the file you ship.

`probe-blog-publish.mjs` is read-only by default. Two env flags widen it:

| Flag | Adds | Writes anything |
| --- | --- | --- |
| (none) | the key check, and validation when a key is supplied | no |
| `PROBE_ROUTE_PATCHED=1` | body limit, schema maximum | no on the patched route. On an unpatched one, yes: the script prints a warning and the cleanup statement |
| `PROBE_ALLOW_WRITES=1` | one publish, a duplicate, the page, JSON-LD, the sitemap, a PATCH | yes, one post |

The write check prints the `delete` statement. Do not run it against a live
database unless you are willing to have the probe post appear on the site: a row
deleted by hand does not revalidate the cached listing, so it can stay visible
for up to the ISR window.

## Environment

```
NEXT_PUBLIC_SITE_URL        canonical origin, no trailing slash
NEXT_PUBLIC_SITE_NAME       used in metadata and JSON-LD
NEXT_PUBLIC_SUPABASE_URL
SUPABASE_SERVICE_ROLE_KEY   the only writer
BLOG_ADMIN_KEY              48 random characters, never in the client bundle

VERIFY_BASE_URL             default http://localhost:3000
PROBE_ROUTE_PATCHED         set to 1 for the body limit checks
PROBE_ALLOW_WRITES          set to 1 for the end to end publish
PROBE_SLUG                  slug used by the probe
```

## Notes

- The publish API is the only writer. `anon` gets `SELECT` on published rows and
  nothing else. `references/auth-and-rls.md` has the policy and the proof.
- The slug is the URL and the lookup key. It is kebab-case only, and the unique
  index is on `lower(slug)` so a case variant cannot create a second post.
- Article markdown is repaired at render time, not in the database. Posts already
  published get the fix without a backfill.
- The diagram layer from the original project (`[NODE_DIAGRAM: {...}]` rendered
  as React Flow) needs `@xyflow/react` and is not shipped here. The template
  strips the markers instead. `references/markdown-rendering.md` has the parser
  and the trade-off.
- The n8n workflow is a starting point, not a drop-in. Edit the publish URL, the
  model endpoint and the topic list. n8n's node versions move, so a re-import on
  a much newer instance may need a field re-selected.
