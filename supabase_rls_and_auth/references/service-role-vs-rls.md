# Service Role vs. User-Scoped SSR Client

| Operation | Client to Use | Why |
| --- | --- | --- |
| User profile, notifications, preferences, workspace state | `session.supabase` | Postgres RLS enforces `user_id = auth.uid()` |
| Staff project & daily log CRUD | `session.supabase` | Postgres RLS enforces company/project membership + staff claim |
| Public guest share link (`/api/view/[token]`) | `createSupabaseAdminClient` | `anon` has no table grants; route enforces 32-byte token + rate limit |
| Sign-up, invite accept, `app_metadata` updates | `createSupabaseAdminClient` | Users cannot write `raw_app_meta_data` or mint auth users |
| Platform operator overview & request approval | `createSupabaseAdminClient` | Cross-tenant scope after `isPlatformOperator` verification |
| Client pin/approval merge on restricted `daily_log_packs` | `createSupabaseAdminClient` | Clients lack direct `UPDATE` RLS; server validates and merges allowed fields only |
