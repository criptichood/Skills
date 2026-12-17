# Schema and indexes

The table is small. The constraints on it are what make the flow correct, and
each one maps to a specific failure.

## The table

```sql
CREATE TABLE public.booking_requests (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    date DATE NOT NULL,
    time_slot TEXT NOT NULL,
    first_name TEXT,
    last_name TEXT,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    company TEXT,
    notes TEXT,
    timezone TEXT NOT NULL DEFAULT 'UTC',
    status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'cancelled'))
);
```

`date` is a `DATE`, not a `TIMESTAMP`. A booking date is a calendar day, and a
timestamp invites someone to compare it against `now()` and get a different answer
in every timezone.

`time_slot` is `TEXT` holding `'01:30 PM'`. A `TIME` column would be more
disciplined and would also lose the label the UI renders. If you move to
`starts_at timestamptz`, drop `time_slot` from the uniqueness argument and keep it
for display.

`timezone` is `NOT NULL` with a default. A nullable timezone means every read site
needs a fallback, and they will not all pick the same one.

## Constraint 1: the unique slot

```sql
CREATE UNIQUE INDEX booking_requests_slot_unique
    ON public.booking_requests (date, time_slot)
    WHERE status IN ('pending', 'confirmed');
```

The partial predicate is the part people leave out. A plain unique index means a
cancelled booking blocks that time forever, and the only fix is deleting the row,
which destroys the record of the cancellation.

`IN ('pending', 'confirmed')` matches `BLOCKING_STATUSES` in
`lib/booking/slots.ts`, which is what the availability query filters on. If those
two ever disagree, the UI and the database disagree about which slots exist.

### Pre-flight before creating it

The index will refuse to build if existing rows collide, and a failed migration in
the SQL editor is easy to misread as a syntax problem.

```sql
select date, time_slot, count(*) as bookings, array_agg(id) as ids
from public.booking_requests
where status in ('pending', 'confirmed')
group by date, time_slot
having count(*) > 1
order by date desc;
```

Every row it returns is a real double booking that already happened. Decide which
of the pair to keep before continuing. Usually the older `created_at` wins and the
newer row becomes `cancelled`, which also frees the slot under the new predicate.

## Constraint 2: only the server writes

```sql
DROP POLICY IF EXISTS "Public can insert booking requests" ON public.booking_requests;
REVOKE INSERT, UPDATE, DELETE ON public.booking_requests FROM anon;
GRANT ALL ON public.booking_requests TO service_role;
```

The original policy had no `TO` clause in one version and `TO anon,
authenticated` in another. Both mean the anon key, which ships in the browser
bundle, can write any row with any status.

Once the route owns the write, no browser code touches the table, so no policy for
`anon` should exist. The `REVOKE` is the backstop for the next person who edits
the file and only looks at policies.

Keep the admin/manager policy. It is the one the dashboard uses, and it is gated
on the JWT claim:

```sql
CREATE POLICY "Admins and Managers can manage bookings"
ON public.booking_requests
FOR ALL
TO authenticated
USING ((auth.jwt() -> 'app_metadata' ->> 'role') IN ('admin', 'manager'));
```

Note `TO authenticated`. Without it, the policy applies to `PUBLIC`, which
includes `anon`, and `auth.jwt()` is `null` for anon, so the `USING` clause is
false. That is accidentally safe rather than deliberately safe, and it stops being
safe the moment someone changes the expression to `IS NULL OR ...`.

## Constraint 3: the values

```sql
ALTER TABLE public.booking_requests
    ADD CONSTRAINT booking_requests_slot_format
    CHECK (time_slot ~ '^(0[1-9]|1[0-2]):[0-5][0-9] (AM|PM)$');
```

Zod runs in the route. A migration, a seed script, a CSV import and a future admin
tool do not. The `CHECK` is the floor, not the ceiling: it accepts any valid clock
label, and the route is what restricts that to the business's grid.

Same reasoning for the email shape and the status enum. Keep the regex loose. A
`CHECK` that tries to validate RFC 5322 will reject a real address and you will
find out from a customer.

## Constraint 4: the indexes for the two queries

```sql
-- the rate limit, run on every submission
CREATE INDEX booking_requests_email_created_idx
    ON public.booking_requests (email, created_at DESC);

-- the availability read is covered by the unique index for pending and confirmed
```

The availability query is `where date = $1 and status in ('pending','confirmed')`.
The partial unique index on `(date, time_slot)` with the same predicate serves it:
Postgres can scan the index for the date and filter on `time_slot`, and the
predicate already excludes cancelled rows.

Do not add `CREATE INDEX ON booking_requests (date)`. It is redundant and it will
be maintained on every insert for nothing.

## Migration order

1. Pre-flight query, resolve collisions.
2. `CREATE UNIQUE INDEX`.
3. `DROP POLICY`, `REVOKE`, `GRANT`.
4. `CHECK` constraints.
5. Index for the rate-limit query.
6. Deploy the route that owns the write.

Steps 2 and 3 before step 6 is the safe order: the index protects against the old
client still inserting, and the revoked grant makes the old client fail loudly
instead of silently writing rows the route never sees. A deploy window where the
old client gets a permission error on insert is better than a window where it
writes rows with no email.

If the old client must keep working during the rollout, keep the policy until the
new route is live, then remove it in a second migration.

## Verifying

The audit method is in `nextjs_hardening/references/rls-audit.md`: seed a row with
the service role, then try to see it with the anon key. `0 rows visible` proves
nothing on its own.

```bash
node ../skills/nextjs_hardening/scripts/verify-rls.mjs
```

For the slot index, a direct probe:

```sql
-- as service_role, in a transaction you roll back
begin;
insert into public.booking_requests (date, time_slot, first_name, last_name, email, phone, timezone)
values ('2027-01-04', '10:00 AM', 'A', 'A', 'a@example.com', '5551234567', 'UTC');
insert into public.booking_requests (date, time_slot, first_name, last_name, email, phone, timezone)
values ('2027-01-04', '10:00 AM', 'B', 'B', 'b@example.com', '5551234567', 'UTC');
-- expected: duplicate key value violates unique constraint "booking_requests_slot_unique"
rollback;
```

Then prove a cancellation frees it:

```sql
begin;
update public.booking_requests set status = 'cancelled'
where date = '2027-01-04' and time_slot = '10:00 AM';
insert into public.booking_requests (date, time_slot, first_name, last_name, email, phone, timezone)
values ('2027-01-04', '10:00 AM', 'B', 'B', 'b@example.com', '5551234567', 'UTC');
-- expected: insert succeeds
rollback;
```

If the second insert still fails, the predicate is wrong or the index is not
partial.

## What not to add

- **`ON DELETE CASCADE` anywhere.** Nothing references this table yet. When
  something does, think about whether deleting a user should erase their booking
  history.
- **A `booking_slots` table.** The grid is code, in one module. A table means a
  migration to change business hours and a cache to keep the client and server
  agreeing.
- **Soft deletes.** `status` already carries `cancelled`, which is the state that
  matters. A `deleted_at` column alongside it invites two sources of truth.
- **A trigger to send emails.** Triggers that call out to HTTP are untestable,
  invisible in the codebase, and fire inside the transaction, so a slow mail API
  holds a lock.
