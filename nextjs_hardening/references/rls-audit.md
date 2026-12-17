# RLS audit

Supabase RLS bugs share one shape: a policy that looks restrictive and is not.
This is the most valuable thing in this skill, because the mistake is silent. The
table works, the app works, and the data is public.

## The mistake

```sql
CREATE POLICY "Service role can manage downloads"
ON public.downloads
FOR ALL
USING (true)
WITH CHECK (true);
```

The name says "service role". There is no `TO` clause. **A policy with no `TO`
clause applies to `PUBLIC`, and `PUBLIC` includes `anon`.**

The anon key ships in the browser bundle. So that policy let anyone read, insert,
update and delete every row in the table, including the `token` column that was
the only thing protecting each gated PDF.

The name of a policy means nothing. The `TO` clause means everything.

## The fix, in two parts

```sql
DROP POLICY IF EXISTS "Service role can manage downloads" ON public.downloads;

CREATE POLICY "Service role can manage downloads"
ON public.downloads
FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- Defence in depth: even if a future edit re-opens the policy, anon has no
-- grant on the table at all.
REVOKE ALL ON public.downloads FROM anon;
GRANT ALL ON public.downloads TO service_role;
```

The policy is the control. The `REVOKE` is the backstop. Do both, because the
next person to edit this file will be looking at the policy, not at the grants.

Note what is *not* revoked: `authenticated`. The admin/manager `SELECT` policy on
that table depends on the grant, and RLS still decides what those roles can see.

## When to drop a policy entirely

```sql
-- subscribers: every write goes through the service role, so the public INSERT
-- policy added surface and no functionality.
DROP POLICY IF EXISTS "Public can subscribe" ON public.subscribers;
REVOKE INSERT ON public.subscribers FROM anon;
```

A public `INSERT` policy on a table with a `UNIQUE` email column lets anyone
pre-claim an address before its owner subscribes. That is not a theoretical
attack: it is one curl loop.

If no browser code touches the table, there should be no policy for `anon`. The
policy is not "harmless because it is only insert".

## The audit method

`0 rows visible` proves nothing. It is indistinguishable from "the table is
empty", and that ambiguity is exactly what hides an open policy.

So: **seed a row with the service role, then try to see it with the anon key.**

```js
const { data: seeded } = await admin
    .from('downloads')
    .insert({ token: probeToken, ... })
    .select('id')
    .single();

const { data: visible } = await anon
    .from('downloads')
    .select('token')
    .eq('token', probeToken);

// visible.length === 0 and no error means the policy denies. Good.
// visible.length > 0 means anyone with the anon key can read it.
```

Then probe the other verbs. A `FOR SELECT` policy and a `FOR ALL` policy look
identical to a read probe:

```js
const { error } = await anon
    .from('downloads')
    .update({ delivered_at: new Date().toISOString() })
    .eq('token', probeToken);
```

Confirm with the service role that the value did not change. An `UPDATE` that
silently matches zero rows returns no error.

Finally, prove the intended access still works. A hardening change that breaks
the app is not a fix.

```js
check('service role can still read downloads', !serviceErr);
check('anon can still read lead_magnets (intended)', !magnetErr);
```

Clean up the probe rows with the service role, in a `finally` or unconditionally
after the checks. A script that leaves probe rows behind makes the next audit
confusing.

## Table by table

Run this in the SQL editor to list every policy with its roles. Anything with an
empty `roles` array applies to `PUBLIC`, which means `anon`.

```sql
select
    schemaname,
    tablename,
    policyname,
    cmd,
    roles,
    qual,
    with_check
from pg_policies
where schemaname = 'public'
order by tablename, policyname;
```

Read every row where `roles` is `{public}` and ask: *does a browser ever need
this?* If not, it is a bug.

Also check the grants, because a policy is not the only way in:

```sql
select table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and grantee in ('anon', 'authenticated')
order by table_name, grantee;
```

## The three-line rule

For every table in `public`:

1. `ENABLE ROW LEVEL SECURITY` is on.
2. Every policy has an explicit `TO`.
3. Every write path is service role only, unless a browser genuinely needs it.

## Verifying

```bash
node scripts/verify-rls.mjs
```

It seeds, probes, and cleans up. It prints counts and pass/fail, never row
contents. Adapt the three probe blocks to your tables; the method is the point.
