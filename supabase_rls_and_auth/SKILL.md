---
name: supabase_rls_and_auth
description: Supabase Auth, Postgres RLS, and service-role vs user-scoped SSR client best practices for multi-tenant Next.js applications. Load before writing or reviewing Supabase API routes, server actions, or RLS policies.
---

# Supabase RLS & Auth Best Practices

## Core Principle: Defense-in-Depth

Always enforce tenant and user isolation at **two** layers:
1. **Application layer**: Verify the caller's session via `supabase.auth.getUser()` (never trust client-sent user IDs or `user_metadata`) and validate inputs with Zod.
2. **Database layer (Postgres RLS)**: Execute user-initiated queries with the **user-scoped SSR client** (`session.supabase`, carrying the caller's JWT) so Postgres Row-Level Security enforces access control as a second lock.

---

## 1. User-Scoped Client vs. `service_role` (`SUPABASE_SECRET_KEY`)

### Default: User-Scoped SSR Client (`session.supabase`)
Use the authenticated user's SSR client for all standard user reads and writes:
- Reading or updating the user's own profile, notifications, preferences, or workspace state
- Reading or writing company/project records where RLS policies already express membership (`company_members`, `project_members`, `projects`, `daily_log_packs`)
- Any staff or client operation that maps directly to an RLS policy

### Exception: `service_role` (`createSupabaseAdminClient`)
Use `service_role` **only** on the server and **only** for:
1. **Auth Admin & `app_metadata` Writes**: Creating users, setting server-only `app_metadata` claims (`account_kind`, `platform_role`), or accepting invitations.
2. **Unauthenticated Public Token Lookups**: Endpoints like guest share links (`/api/view/[token]`), public invitation previews (`/api/invitations`), or public access requests (`/api/access-requests`) when `anon` has zero Postgres table grants (always pair with rate limiting and unguessable 32-byte tokens).
3. **Cross-Tenant Platform Operator Actions**: Routes gated by an explicit `platform_role` check (`operator` / `moderator`).
4. **Controlled Server-Side Partial Merges**: When a role (such as `client`) is intentionally denied direct `UPDATE` RLS on a table (like `daily_log_packs`) but is allowed to append specific sub-fields (pins, replies, approvals) after strict server-side diff validation.

> **Anti-Pattern:** Never reach for `createSupabaseAdminClient()` in an authenticated user route just because you already checked permissions in TypeScript. If a developer forgets a `.eq('user_id', ...)` filter later, `service_role` silently leaks cross-tenant data, whereas `session.supabase` is blocked by RLS.

---

## 2. RLS & Schema Rules

- Enable RLS on every `public` table (`alter table ... enable row level security`).
- Grant explicit privileges to `authenticated` and `service_role`; **never** grant `anon` access to tenant tables.
- Store role claims in `auth.users.raw_app_meta_data` (`app_metadata`), never `user_metadata` (which users can edit).
- Put `security definer` helper functions in a non-exposed `private` schema with `set search_path = ''` and `revoke all ... from public`.
- Keep `SUPABASE_SECRET_KEY` strictly server-only (never `NEXT_PUBLIC_`).

---

## 3. Code Review Checklist

- [ ] Does every user-facing API route call `auth.getUser()` before querying?
- [ ] Does every standard user read/write use `session.supabase` instead of `service_role`?
- [ ] Is every remaining `createSupabaseAdminClient()` call documented with one of the 4 valid exceptions above?
- [ ] Are all Supabase responses and request payloads validated with Zod?
