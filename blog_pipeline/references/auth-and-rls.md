# The key check and the RLS hole

Two findings, and they were independent. Either one alone was enough to let
anyone publish to the blog.

1. The RLS policy on `blog_posts` granted write access to `anon`.
2. The key check authenticated the literal string `"undefined"` when
   `BLOG_ADMIN_KEY` was unset.

They are in one file because they fail the same way: the code says it is
protected and the protection is not there.

## Finding 1: a policy with no `TO` clause

```sql
-- 20260607_create_blog_posts.sql

ALTER TABLE public.blog_posts ENABLE ROW LEVEL SECURITY;

-- Only service role can manage posts
CREATE POLICY "Service role can manage blog posts"
ON public.blog_posts
FOR ALL
USING (true)
WITH CHECK (true);
```

Read the comment, then read the policy. The comment is false, and the reason is
one missing line.

`CREATE POLICY` without `TO` applies to `PUBLIC`, which is every role: `anon`,
`authenticated`, `service_role`. Supabase's default grants give `anon` `SELECT`,
`INSERT`, `UPDATE` and `DELETE` on tables in the `public` schema. Permissive
policies are OR'd together, so `USING (true)` means "allow everything" for every
role that has the privilege.

The anon key ships in the browser bundle. It is in every page's HTML. So:

```bash
curl -X POST https://<project>.supabase.co/rest/v1/blog_posts \
  -H "apikey: <anon key from the JS bundle>" \
  -H "Authorization: Bearer <anon key>" \
  -H "Content-Type: application/json" \
  -d '{"title":"owned","slug":"owned","excerpt":"x","body":"x"}'
```

That worked. Anyone who opened devtools could publish, edit and delete posts.

The service role does not need a policy at all. It bypasses RLS entirely. The
policy was written for a role that would have worked without it, and applied to
the roles that should never have had it.

### The fix

```sql
DROP POLICY IF EXISTS "Service role can manage blog posts" ON public.blog_posts;

CREATE POLICY "Public can read published posts"
    ON public.blog_posts
    FOR SELECT
    TO anon, authenticated
    USING (published_at <= NOW());

CREATE POLICY "Admins and Managers can manage blog posts"
    ON public.blog_posts
    FOR ALL
    TO authenticated
    USING ((auth.jwt() -> 'app_metadata' ->> 'role') IN ('admin', 'manager'))
    WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') IN ('admin', 'manager'));

REVOKE INSERT, UPDATE, DELETE ON public.blog_posts FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.blog_posts FROM authenticated;

GRANT SELECT ON public.blog_posts TO anon, authenticated;
GRANT ALL ON public.blog_posts TO service_role;
```

Four separate defences, and they are deliberately redundant:

| Layer | What it stops |
| --- | --- |
| no policy for `anon` on write | the REST API writing as `anon` |
| `REVOKE INSERT/UPDATE/DELETE` | even a future permissive policy cannot be used |
| `TO authenticated` on the admin policy | a logged-out user, before the role claim is read |
| `app_metadata -> role` check | a logged-in user who is not an admin |

`app_metadata`, not `user_metadata`. `user_metadata` is writable by the user
themselves through `supabase.auth.updateUser`. A role claim there is a role the
user can grant themselves.

The `SELECT` policy filters on `published_at <= NOW()`, which is what makes a
scheduled post invisible until its time. That is a policy doing product work, and
it is worth knowing it is there: a query that does not also filter on
`published_at` still returns only published rows, because RLS applied it.

### The second migration

The project shipped the hole in June and fixed it in July, in a migration named
`fix_db_linter_warnings.sql`. That is worth noting for a different reason: the
Supabase linter flagged it as `0024`, a permissive policy. The linter caught what
review did not.

Run the linter. It is in the dashboard under Advisors, it is free, and it knows
this pattern.

## Finding 2: `Bearer undefined`

```ts
const ADMIN_KEY = process.env.BLOG_ADMIN_KEY;

function checkAuth(request: Request): boolean {
    return request.headers.get('Authorization') === `Bearer ${ADMIN_KEY}`;
}
```

One line, and it is correct whenever the key is set. When it is not:

```
BLOG_ADMIN_KEY          : undefined
template literal        : "Bearer undefined"
header "Bearer undefined": "Bearer undefined"
original check passes   : true
```

`undefined` interpolates into a string. The comparison is between two strings
that are equal, so it returns `true`.

A preview deploy, a local `npm run build` without `.env.local`, a Vercel
environment where the variable was set for Production but not Preview: each of
those is an open publishing endpoint. And it is not a subtle open endpoint,
because the header is printed in this document.

There is a second, quieter problem with `===`. JavaScript compares strings byte
by byte and stops at the first difference, so a wrong key that shares a prefix
takes measurably longer to reject than one that does not. Over a network the
signal is small, but it is there, and a constant-time compare costs four lines.

### The replacement

```ts
const MIN_KEY_LENGTH = 24;

export function checkAdminKey(request: Request): AdminKeyResult {
    const expected = process.env.BLOG_ADMIN_KEY;

    if (!expected || expected.length < MIN_KEY_LENGTH) {
        return { ok: false, reason: 'BLOG_ADMIN_KEY is unset or shorter than 24 characters' };
    }

    const header = request.headers.get('authorization');
    if (!header) return { ok: false, reason: 'Missing Authorization header' };

    const prefix = 'Bearer ';
    if (!header.startsWith(prefix)) return { ok: false, reason: 'Authorization is not a bearer token' };

    const provided = header.slice(prefix.length).trim();
    if (!provided) return { ok: false, reason: 'Empty bearer token' };

    const actual = Buffer.from(provided, 'utf8');
    const wanted = Buffer.from(expected, 'utf8');

    if (actual.length !== wanted.length) {
        timingSafeEqual(wanted, wanted);
        return { ok: false, reason: 'Key length mismatch' };
    }

    return timingSafeEqual(actual, wanted)
        ? { ok: true }
        : { ok: false, reason: 'Key mismatch' };
}
```

Points that are not obvious:

**Fail closed, not open.** The first branch rejects everything when the key is
missing. The original degraded to accepting `Bearer undefined`. A check that
cannot decide must reject.

**A minimum length.** `BLOG_ADMIN_KEY=test` is set, so it passes the "is it
defined" test, and it is a four-character secret. 24 is below any real key and
above any placeholder.

**`timingSafeEqual` throws on a length mismatch.** It requires two buffers of
equal length. Letting it throw would leak the length through the exception, and
would turn a bad request into a 500. The explicit length branch burns a
comparison of the same cost before returning.

**`.trim()` on the token.** A secret pasted into a dashboard with a trailing
newline is the most common real-world auth failure, and it produces a 401 that
looks like a wrong key.

**`reason` never reaches the client.** `unauthorized(reason)` logs it and returns
a flat `{ error: 'Unauthorized' }`. Distinguishing "key length mismatch" from
"key mismatch" in a response is a free oracle.

**Node runtime only.** `node:crypto` is not available on the Edge runtime. Route
handlers default to Node, and the service role client needs it anyway, so this is
not a constraint in practice. If you move the route to `export const runtime =
'edge'`, this file has to change.

### The body cap, same file

```ts
export const MAX_BODY_BYTES = 1_000_000;

export function isBodyTooLarge(request: Request): boolean {
    const declared = request.headers.get('content-length');
    if (!declared) return false;

    const bytes = Number(declared);
    return Number.isFinite(bytes) && bytes > MAX_BODY_BYTES;
}
```

`await request.json()` buffers whatever it is given. Without a cap, a 500 MB body
is 500 MB of heap before the schema ever sees it.

This checks `content-length`, which is a claim, not a fact. A chunked request has
no `content-length` and returns `false` here. The schema maximum on `body` is the
second layer, and it is the one that holds for a chunked request. Neither alone
is enough:

- the byte cap stops a large body before parsing
- the schema maximum stops a large field after parsing

## Proof by probe

Reading the policy file and concluding it is safe is how the June migration got
merged. The policy said `USING (true)` and the comment said "only service role".
The comment was what people read.

`scripts/probe-blog-publish.mjs` tests the behaviour instead:

```
PASS  no Authorization is refused  401
PASS  a wrong key is refused  401
PASS  the string "undefined" is not a key  401
PASS  an empty bearer token is refused  401
PASS  a non-bearer scheme is refused  401
```

And `scripts/check-auth-logic.mjs` tests the helper directly, without a server,
by compiling the real `lib/blog/auth.ts` with the project's own `tsc`:

```
--- fail closed ---
PASS  unset key rejects a real-looking token
PASS  unset key rejects the string "undefined"
PASS  unset key rejects an empty header
PASS  a stub key shorter than 24 chars rejects everything
PASS  an empty key rejects everything
...
PASS  a key that is one byte short
PASS  a prefix of the real key
```

The unset-key cases cannot be tested over HTTP against a deployed server, because
the server's env is fixed. They can be tested against the function. That is the
argument for extracting the check into `lib/blog/auth.ts` in the first place: a
one-line inline comparison is untestable without redeploying.

For the RLS side, `nextjs_hardening/scripts/verify-rls.mjs` is the tool. The shape
of the test:

```js
// 1. anon SELECT on a published row succeeds
// 2. anon SELECT on an unpublished row returns []
// 3. anon INSERT is refused (42501 or an empty result)
// 4. anon UPDATE changes nothing
// 5. anon DELETE changes nothing
// 6. service role can do all of it
```

Test 3 is the one that would have caught the June policy. A `POST` with the anon
key returning 201 means the table is writable by anyone with devtools open.

## How to check a policy without a probe

If you must read instead of probe, look for these in order:

```sql
-- every policy on the table, with its roles
select polname, polcmd, polroles::regrole[], pg_get_expr(polqual, polrelid) as using
from pg_policy
where polrelid = 'public.blog_posts'::regclass;
```

`polroles = {0}` means `PUBLIC`, which is the bug. A policy with no `TO` clause
always shows as `{0}`.

Then check the grants, because a policy without a privilege does nothing:

```sql
select grantee, privilege_type
from information_schema.role_table_grants
where table_name = 'blog_posts';
```

`anon` with `INSERT` and a `PUBLIC` policy is the June configuration.

## Checklist

- [ ] every `CREATE POLICY` has a `TO` clause
- [ ] no policy for `anon` on `INSERT`, `UPDATE` or `DELETE`
- [ ] the role claim comes from `app_metadata`, never `user_metadata`
- [ ] `REVOKE` write privileges from `anon` and `authenticated` as well
- [ ] the public `SELECT` policy filters on `published_at`
- [ ] the Supabase linter (`0024`, permissive policy) runs clean
- [ ] the key check fails closed when the variable is missing
- [ ] the key check has a minimum length
- [ ] the comparison is `timingSafeEqual` on equal-length buffers
- [ ] the token is trimmed
- [ ] the rejection reason is logged, never returned
- [ ] the body byte cap runs before `request.json()`
- [ ] the schema has a maximum on every string field
- [ ] `Bearer undefined` is a test case, not an afterthought
- [ ] the anon key was used to attempt a write and was refused
