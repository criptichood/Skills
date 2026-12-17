# Phase 4 & Remediation Reference — Performance, Queries & Reliability

Record Phase 4 findings as `PERF-##` with `file:line`. Cross-reference `supabase-postgres-best-practices` and `workers-best-practices` when optimizing Postgres or Cloudflare Workers.

## 1. Database Query & Index Hygiene (`P0` Indexes, `P2` Queries)

- **Eliminate `select('*')`:** Select only explicit columns needed by the mapper/UI so large columns (`fts` tsvectors, JSONB blobs, audit histories) never cross the wire unnecessarily.
- **Eliminate N+1 and over-fetching:**
  - Replace full dashboard/workspace loads used merely for counts or filtered widgets with dedicated `COUNT` (`head: true`) queries or narrow date/status-filtered queries.
  - Batch multi-row inserts/updates instead of issuing `for (...) { await supabase.from(...).insert(...) }`.
  - Add `.limit(...)` bounds to list, search, attachment, and cleanup queries.
- **Verify Index Coverage against Actual Query Predicates:**
  - Check every frequent `WHERE`, `JOIN`, `IN`, and `ORDER BY` in API routes and RPCs against migration indexes (`idx_...`).
  - Add composite/partial Postgres indexes (`CONCURRENTLY` outside transactions where applicable in live ops, or standard migration SQL) for hot paths: e.g., `(app_id, owner_id, archived_at, updated_at DESC)`, FK indexes (`from_pin_id`, `to_pin_id`), partial due-date indexes (`WHERE due_date IS NOT NULL`), and token/outbox lookup indexes.

## 2. Serverless / Worker Resource Exhaustion (`P1`)

- **Respect Edge Subrequest Caps (Cloudflare Workers = 50–1,000 subrequests/invocation):**
  - Replace per-recipient email loops with provider batch endpoints (e.g., Resend `POST /emails/batch` in chunks of 50–100) and mark outbox state per committed chunk so partial failures do not duplicate emails.
  - Replace sequential S3/R2 `DELETE` loops with S3 Batch `POST ?delete` XML `DeleteObjects` (up to 500–1,000 keys per call).
  - Add explicit `AbortSignal.timeout(...)` on every third-party HTTP call.
- **Rate Limiting & Payload Caps:**
  - Enforce bounded sliding-window rate limiters (evict expired/oldest buckets to avoid memory leaks) on expensive AI, media, link-preview, share, and token endpoints; emit `429` with `Retry-After` and `X-RateLimit-*` headers.
  - Note clearly in `docs/AUDIT_PLAN.md` when an in-memory isolate limiter should be paired with Cloudflare WAF / Redis / KV at multi-region scale.

## 3. Client-Server Flow & Caching (`P2`)

- **Debounce high-frequency inputs:** Add `250ms` debounce on search filters triggering queries or expensive filtering; debounce spatial drag persistence (`250ms`).
- **Scope cache invalidation:** Replace blanket root key invalidations (e.g., `queryKeys.studio.all`) with targeted board/list/item keys. Avoid forcing a full refetch immediately after optimistic drag/toggle mutations succeed.
- **Deduplicate auth & bootstrap calls:** Coalesce concurrent `syncSession()` promises into one shared in-flight promise, add a short freshness TTL (e.g., 15s), and guard one-time app registration calls per user session.

## 4. Reliability, Tooling & Modularity (`P3`)

- **ESLint & Compiler Cleanliness:** Ensure `eslint.config.mjs` ignores `.next/`, `.open-next/`, `.wrangler/`, `out/`, and generated `*-env.d.ts` files. Fix all hook dependency, `set-state-in-effect`, `refs` during render, and memoization errors to `0` errors.
- **Runnable Unit Tests:** Ensure `package.json` has a working `"test"` script (e.g., `node --import ./scripts/test-loader.mjs --test ...` with `statSync().isFile()` checks) and keep fixtures aligned with current validation rules. Remove unused heavy devDependencies.
- **Fault Isolation:** Add `<ErrorBoundary>` around complex interactive canvases and AI panels, plus Next.js App Router `error.tsx` fallbacks at root and dynamic feature routes.
- **High-Safety Modularity Extractions:** Before risky monolithic UI rewrites, extract cohesive pure layers (Zod schemas, row mappers, column lists, MCP tool definitions, auth/storage helpers) into `@/lib/...`, keeping shared types clean and verifying every extraction with full build/typecheck/lint/test.
