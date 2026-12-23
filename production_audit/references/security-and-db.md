# Phase 2 Reference — Security, Auth, Endpoints & Database/RLS

Cross-reference `nextjs_hardening` and `supabase_rls_and_auth` / `supabase-postgres-best-practices` when those technologies are present. Log every confirmed issue as `SEC-##` with `file:line`.

## 1. Middleware / Proxy & Admin Authorization

- **Fail-closed defaults:** When an auth/admin guard cannot verify configuration or role (missing env var, failed DB lookup, malformed JWT), reject (`401`/`403`/`503`) rather than falling through.
- **Centralized role source:** Read admin/platform roles from verified server-only claims (`app_metadata`, server DB table checked server-side, or verified allowlist) — never `user_metadata` or client-supplied role fields.
- **Open-redirect hygiene:** Validate `next` / `redirectTo` params in auth callbacks (`app/auth/callback`) so only relative paths starting with `/` (not `//` or `https://`) are accepted.
- **CORS / Origins:** Avoid wildcard `Access-Control-Allow-Origin: *` on cookie- or bearer-authenticated endpoints unless intentionally public read-only data.

## 2. IDOR, Ownership & Share/Media Endpoints

- **Every object route checks ownership or share membership:** Verify caller owns or has role access to the parent record before returning, uploading, or deleting child keys/files.
- **Path & object-key confinement:** Normalize media/file keys (`decodeURIComponent`, reject `..`, null bytes, leading slashes outside prefix) and scope keys to the board/workspace/user ID (`prefix/<ownerOrResourceId>/...`).
- **Upload integrity:** Validate both file extension and server-side MIME / magic bytes plus explicit byte size limits. Do not return public URLs or signed URLs for unowned prefixes.
- **Guest / share tokens:** Require high-entropy unguessable tokens, check expiration/revocation/enabled flags server-side, mask private collaborator/audit metadata on public links, and never expose write capabilities on view-only links.

## 3. Outbound Fetch, SSRF & Redirects

- For link previews, webhook fetchers, or URL importers:
  - Allow only `http:` / `https:` schemes; reject `file:`, `data:`, `javascript:`, `ftp:`.
  - Reject loopback (`127.0.0.0/8`, `::1`), link-local/cloud metadata (`169.254.0.0/16`, `fe80::/10`), and RFC1918 private ranges (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `fc00::/7`) **before fetching and across redirect hops** (`redirect: 'manual'` or bounded re-check).
  - Set `AbortSignal.timeout(...)` and cap response bytes read so slow or multi-GB responses cannot exhaust worker memory.

## 4. Secrets, Errors & Input Validation

- Never inspect or log `.env.local`; verify no server secrets (`SERVICE_ROLE`, webhook secrets, AI keys, encryption keys) appear under `NEXT_PUBLIC_` or serialize into client props.
- Validate all route JSON bodies, query params, and cookies with Zod (`safeParse`).
- Catch blocks return safe fixed messages to clients; log full diagnostics only on the server without leaking tokens or raw SQL errors.

## 5. Database RLS, Grants & Privileged Functions

- Confirm every user/tenant table enables RLS (`ENABLE ROW LEVEL SECURITY`) with scoped `SELECT`/`INSERT`/`UPDATE`/`DELETE` policies for `authenticated` and zero unintended `anon` / `{public}` exposure.
- For `SECURITY DEFINER` Postgres functions / RPCs:
  - Pin `SET search_path = ''` (or `pg_catalog, public` explicitly qualified) so search-path hijacking cannot shadow operators/tables.
  - `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon;` and grant `EXECUTE` only to `authenticated` or `service_role` as required.
  - Internal/cron RPCs (outbox, platform config, bulk token lookups) must check caller authorization or restrict grants exclusively to `service_role`.
- Never embed secrets or shared internal cron credentials in client-readable tables without locking down policies.

## 6. Data-Contract Drift (TS union ↔ Zod ↔ DB constraint)

A value that crosses the database boundary (a wiring style, status, role, pin type) lives in several layers. Extending one layer without the others passes `tsc` and breaks at runtime:

- Runtime source of truth (`const X = [...] as const`) and the derived TypeScript type.
- Every Zod schema that parses DB rows or request bodies.
- The Postgres `CHECK` constraint - as a **new** migration; never edit an applied one.
- Mappers, UI option lists, and every `switch` / `if` that handles each value.
- One test that parses a row for each allowed value.

Checklist:

- `rg "'oldValue'"` across the repo and update every hit, not just the type.
- Derive `z.enum(X)` from the same tuple so TypeScript and validation cannot drift.
- **Never parse a display list all-or-nothing** (`z.array(Schema).parse(rows)`): one malformed row blanks the whole page. Parse row by row, skip and report invalid rows.
- Code and schema ship together. A code-only deploy against a DB that already stores the new value (or the reverse) is a production outage, and it hits every environment that shares the database.
- Reproduce with a row containing the new value, not just an empty database, and check the shared DB when only one environment shows the bug.
