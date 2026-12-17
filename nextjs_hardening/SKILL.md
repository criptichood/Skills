---
name: Next.js Hardening
description: Security audit and hardening pass for a Next.js site with a public API and a Supabase database. Use when auditing a marketing site or app, before launch, after adding public endpoints, or when asked to fix leaked errors, missing security headers, open RLS policies, rate limits, or path traversal. Covers origin verification, client IP hashing, two-tier rate limiting, input validation, error leakage, CSP rollout, RLS proof-by-probe, and dependency triage.
---

# Next.js Hardening

A working audit, not a checklist of platitudes. Every finding below was real in a
shipped Next.js marketing site, and every fix was verified rather than assumed.

The order matters. Fix the things that leak data before the things that leak
capacity, and verify each one with a script instead of reading the code and
believing it.

Read this file first. Load the reference that matches the task.

| Reference | Use when |
| --- | --- |
| `references/origin-and-ip.md` | Endpoint needs to know who is calling |
| `references/rate-limiting.md` | Anything costs money per request |
| `references/input-validation.md` | A public form or a server action |
| `references/error-leakage.md` | Audit starts, do this first, it is the cheapest |
| `references/headers-and-csp.md` | Launch, or a security scanner complained |
| `references/rls-audit.md` | Supabase. The highest-value file here. |
| `references/path-traversal.md` | A route turns a database value into a path |
| `references/dependency-triage.md` | `npm audit` printed something |

## What is in this package

```
nextjs_hardening/
├── SKILL.md
├── README.md
├── references/                      the eight guides above
├── templates/
│   ├── lib/security/origin.ts       origin allowlist, client IP, IP hashing
│   ├── lib/security/rate-limit.ts   in-memory fallback limiter
│   ├── lib/security/submission-guard.ts  burst + sustained + injection scan
│   ├── utils/sanitize.ts            HTML escaping, malicious pattern scan
│   └── next.config.security.ts      headers and CSP block
└── scripts/
    ├── verify-headers.mjs           headers, CSP, key leakage
    ├── probe-origin.mjs             cross-origin rejection, four probes
    └── verify-rls.mjs               seed a row, then attack it with the anon key
```

The rate-limit *store* (Postgres counters, quota RPC) lives in the
`gemini_voice` skill, because that is where it was built. Apply
`gemini_voice/sql/live_voice_session_limits.sql` if you need the shared version.

## The audit, in severity order

### 1. Data that anyone can read

Check RLS first. It is the only finding in this list that is silent: the app works
perfectly while the table is public.

```sql
select tablename, policyname, cmd, roles
from pg_policies where schemaname = 'public';
```

Any policy whose `roles` is `{public}` applies to `anon`. The anon key is in the
browser bundle. Then prove it with `scripts/verify-rls.mjs`, which seeds a row and
tries to read it back with the anon key.

`0 rows visible` is not proof. Seed first. See `references/rls-audit.md`.

### 2. Secrets that reach the browser

- any `NEXT_PUBLIC_` variable holding a key
- an endpoint that returns a long-lived key instead of a short-lived token
- error responses containing `error.message`
- `console.log` of a whole `Response` or config object

`scripts/verify-headers.mjs` greps the served HTML and the serialised page props
for key patterns.

### 3. Files that can be read outside their directory

Any route where a database value becomes a path. Resolve, then verify containment,
then `stat().isFile()`. See `references/path-traversal.md`.

### 4. Endpoints anyone can call for free

Origin check, then rate limit, then payload cap. In that order: the origin check
is one comparison and rejects most abuse before it costs anything.

### 5. Errors that describe your internals

Fixed string to the client, full detail to `console.error`. This is a
five-minute fix per route and it removes the most common finding from any
scanner report.

### 6. Headers

Seven headers, one config block. Ship CSP as Report-Only, then read the console
before enforcing. See `references/headers-and-csp.md`.

### 7. Dependencies

`npm audit --omit=dev` is the number that matters. Classify the rest. Never
downgrade to silence a finding.

### 8. Snapshot-save endpoints

A route that accepts a whole client snapshot (workspace, settings, draft) is a write API, often with the service role behind it. Do not trust arrays wholesale.

- Replay only the actions the caller's role may take (append own reply, create own pin, change status to an allowed value). Ignore deletions, edits to stored entries, and forged author/role/timestamp fields.
- Set server-owned fields from the verified session, never from the body.
- Preserve stored entries the client omits; absence is not a delete request.
- Reject evidence that is not an object key in the caller's own bucket (no external URLs, no data URLs).
- Return the same object reference when nothing changed so the caller can skip the write.

### 9. Files inside JSONB

Object storage is the only place for file bytes. A JSONB column that accepts `data:` URLs becomes a database-backup problem.

- Persist provider-neutral object keys (`r2:<key>`), never a bucket URL, so moving providers is a copy plus a config change.
- Canonicalize on write (signed URL to key) and sign on read.
- When storage is unavailable, fail with a clear message. Do not silently fall back to inline bytes in the database.
- Before calling it done, look for `payload->>field like 'data:%'` in the database.

## Workflow

1. **Run the three scripts against a production build.** They find more than a
   read-through will, and they give you a before/after.
2. **Fix RLS first.** Data exposure beats everything else.
3. **Copy `templates/lib/security/` and `templates/utils/`** into the project.
4. **Wire `checkSubmissionGuard` into every public POST.** It needs the parsed
   field values, not `JSON.stringify(body)`.
5. **Fix every `catch` block.** Fixed string out, real error to the log.
6. **Add the headers block** to `next.config.ts`.
7. **Re-run the scripts.** Every check that failed must now pass, and every check
   that passed must still pass. A hardening change that breaks the app is not a
   fix.
8. **Re-run the build.** `npm run build` and `npm run lint` clean before you call
   it done.

## Non-negotiables

- A policy with no `TO` clause is a public policy. Name it whatever you like.
- `0 rows visible` proves nothing without a seeded probe row.
- `startsWith(dir)` without the path separator also matches `dir-secret`.
- `path.resolve` before any path comparison, never after.
- The client never sees `error.message`.
- An origin check is not authentication. It guards a short-lived token, not a
  secret.
- A server action is a public endpoint.
- Rate limits belong in a shared store, or they are per-instance limits wearing a
  costume.
- A limit protects money. A payload cap protects the same money from one large
  request. You need both.

## Verification

```bash
npm run build && npm run start

node ../skills/nextjs_hardening/scripts/verify-headers.mjs
node ../skills/nextjs_hardening/scripts/probe-origin.mjs
node ../skills/nextjs_hardening/scripts/verify-rls.mjs
```

Run all three with the project root as the working directory. `verify-rls.mjs`
needs the Supabase env values from `.env.local`; the other two are
dependency-free.

`probe-origin.mjs` points at `/api/live/token` by default. Change
`VERIFY_ENDPOINT` to whichever endpoint carries your origin check.
