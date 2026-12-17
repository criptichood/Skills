# Next.js Hardening skill

A security audit and hardening pass for a Next.js site with public endpoints and a
Supabase database, extracted from a real audit where every fix was verified.

## Structure

```
nextjs_hardening/
├── SKILL.md
├── references/
│   ├── origin-and-ip.md       origin allowlist, Sec-Fetch-Site, client IP, hashing
│   ├── rate-limiting.md       two-tier limits, fail-open policy, window sizing
│   ├── input-validation.md    Zod at the boundary, submission guard, output encoding
│   ├── error-leakage.md       what leaks and the fixed-string pattern
│   ├── headers-and-csp.md     seven headers, CSP report-only rollout
│   ├── rls-audit.md           the TO-clause bug and the seed-probe method
│   ├── path-traversal.md      resolve, containment, realpath, relative
│   └── dependency-triage.md   audit triage, dev-only chains, upgrade vs downgrade
├── templates/
│   ├── lib/security/origin.ts
│   ├── lib/security/rate-limit.ts
│   ├── lib/security/submission-guard.ts
│   ├── utils/sanitize.ts
│   └── next.config.security.ts
└── scripts/
    ├── verify-headers.mjs
    ├── probe-origin.mjs
    └── verify-rls.mjs
```

## Requirements

- Next.js 15 or newer, App Router
- Supabase (for the RLS checks and the shared limiter)
- Node 22 or newer
- `@supabase/supabase-js` in the project, for `verify-rls.mjs` only

## Quick start

```bash
# 1. baseline, against a production build
npm run build && npm run start
node ../skills/nextjs_hardening/scripts/verify-headers.mjs
node ../skills/nextjs_hardening/scripts/probe-origin.mjs
node ../skills/nextjs_hardening/scripts/verify-rls.mjs

# 2. copy the helpers
cp -r templates/lib/security lib/security
cp templates/utils/sanitize.ts utils/

# 3. wire the guard into every public POST, fix the catch blocks,
#    paste the headers block into next.config.ts

# 4. prove it
npm run build && npm run lint
node ../skills/nextjs_hardening/scripts/verify-headers.mjs
```

## The scripts

| Script | Checks | Needs |
| --- | --- | --- |
| `verify-headers.mjs` | HSTS, frame, nosniff, referrer, permissions, CSP directives, no `unsafe-eval` in prod, no API key in HTML or page props | nothing |
| `probe-origin.mjs` | foreign Origin refused, cross-site `Sec-Fetch-Site` refused, allowed Origin accepted, missing Origin refused in prod | a running endpoint |
| `verify-rls.mjs` | anon cannot read/update/insert protected tables, service role still can, intended public reads still work | Supabase env |

All three exit non-zero on failure, so they fit in CI.

`probe-origin.mjs` makes one real request to the endpoint you point it at. Set
`VERIFY_ENDPOINT` to something cheap if your default is expensive.

## Environment

```
VERIFY_BASE_URL   default http://localhost:3000
VERIFY_ENDPOINT   default /api/live/token
VERIFY_ORIGIN     default the base url
PRODUCTION_ORIGINS  comma-separated, read by templates/lib/security/origin.ts
ALLOWED_ORIGINS     extra origins, e.g. localhost for smoke tests
```

`next start` runs with `NODE_ENV=production`, so a local smoke test against a
production build must set `ALLOWED_ORIGINS=http://localhost:3000`. Expect to hit
this once.

## Notes

- The rate-limit store and the voice quota RPC are in the `gemini_voice` skill.
  This one ships the in-memory fallback and the guard that calls into the store.
- `templates/next.config.security.ts` is a snippet, not a drop-in file. The CSP
  domain lists are specific to whatever the site loads. An over-permissive CSP is
  worse than none, because it looks like protection.
- Every finding in `SKILL.md` was reproduced before it was fixed. If you cannot
  reproduce a finding, you have not found it yet.
