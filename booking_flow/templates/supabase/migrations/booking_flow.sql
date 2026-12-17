-- ---------------------------------------------------------------------------
-- booking_flow: the constraints that make the booking flow correct.
--
-- Apply after the table exists. Safe to re-run.
--
-- Three separate problems are fixed here. Each one was reproducible on a site
-- that looked like it worked.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 0. Pre-flight: find slots that are already double booked.
--
-- Run this first. If it returns rows, the unique index below will refuse to
-- build, and you need to decide which of the pair to keep before continuing.
-- ---------------------------------------------------------------------------
-- select date, time_slot, count(*) as bookings, array_agg(id) as ids
-- from public.booking_requests
-- where status in ('pending', 'confirmed')
-- group by date, time_slot
-- having count(*) > 1
-- order by date desc;

-- ---------------------------------------------------------------------------
-- 1. One booking per slot.
--
-- The availability endpoint is a hint, not a lock: two visitors can both see
-- 2:00 PM free and both submit it within the same second. This index is the
-- thing that decides. The loser's INSERT fails with SQLSTATE 23505, which the
-- route turns into a 409 and the UI turns into "that time was just taken".
--
-- Partial, so a cancelled booking frees the slot again. Without the WHERE
-- clause, one cancellation would block that time forever.
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS booking_requests_slot_unique
    ON public.booking_requests (date, time_slot)
    WHERE status IN ('pending', 'confirmed');

-- ---------------------------------------------------------------------------
-- 2. Only the server writes.
--
-- The original flow had the browser insert the row and then call the API for
-- emails, so the table needed:
--
--   CREATE POLICY "Public can insert booking requests"
--   ON public.booking_requests FOR INSERT TO anon, authenticated
--   WITH CHECK (true);
--
-- That policy let anyone holding the anon key (which ships in the browser
-- bundle) write a row with any status, any email and any date, bypassing every
-- check in the route. Now that the route owns the write, the policy is dead
-- weight and the grant is the hole.
--
-- The admin/manager policy stays: it is the one the dashboard uses.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can insert booking requests" ON public.booking_requests;

REVOKE INSERT, UPDATE, DELETE ON public.booking_requests FROM anon;
GRANT ALL ON public.booking_requests TO service_role;

-- Defence in depth. Even if a future edit re-adds a public policy, anon has no
-- privilege to use it. Verify with scripts/verify-rls.mjs from nextjs_hardening.

-- ---------------------------------------------------------------------------
-- 3. The columns the API writes must hold what the API sends.
--
-- A CHECK constraint is the last line. Zod runs in the route, but a migration,
-- a script or a future admin tool does not go through Zod.
-- ---------------------------------------------------------------------------
ALTER TABLE public.booking_requests
    DROP CONSTRAINT IF EXISTS booking_requests_status_check;

ALTER TABLE public.booking_requests
    ADD CONSTRAINT booking_requests_status_check
    CHECK (status IN ('pending', 'confirmed', 'cancelled'));

ALTER TABLE public.booking_requests
    DROP CONSTRAINT IF EXISTS booking_requests_slot_format;

ALTER TABLE public.booking_requests
    ADD CONSTRAINT booking_requests_slot_format
    CHECK (time_slot ~ '^(0[1-9]|1[0-2]):[0-5][0-9] (AM|PM)$');

ALTER TABLE public.booking_requests
    DROP CONSTRAINT IF EXISTS booking_requests_email_shape;

ALTER TABLE public.booking_requests
    ADD CONSTRAINT booking_requests_email_shape
    CHECK (email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$');

-- ---------------------------------------------------------------------------
-- 4. The rate-limit query.
--
-- POST /api/booking counts rows for one email in the last 24 hours on every
-- submission. Without this index that is a sequential scan of the whole table,
-- which is fine at ten rows and not fine at a hundred thousand.
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS booking_requests_email_created_idx
    ON public.booking_requests (email, created_at DESC);

-- ---------------------------------------------------------------------------
-- 5. The read the UI actually does.
--
-- "Which slots are taken on this date" hits (date) plus a status filter, which
-- the unique index already covers for pending and confirmed rows. Nothing to
-- add. Listing it here so nobody adds a redundant index later.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 6. Optional, and the correct model if you rebuild this.
--
-- `date` + `time_slot` + `timezone` describes a wall clock reading, not an
-- instant. Two visitors in different zones picking the same date and the same
-- label are picking different moments, and the unique index above treats them
-- as a collision. That is acceptable for a single-business booking page where
-- everyone books a call with the same team, and wrong for anything scheduling
-- a physical resource.
--
-- The fix is one column, `starts_at timestamptz`, computed from the three
-- values at insert time, with the unique index on `starts_at` instead. See
-- references/timezones.md for the conversion and the trade-off.
-- ---------------------------------------------------------------------------
-- ALTER TABLE public.booking_requests ADD COLUMN IF NOT EXISTS starts_at timestamptz;
-- CREATE UNIQUE INDEX IF NOT EXISTS booking_requests_starts_at_unique
--     ON public.booking_requests (starts_at)
--     WHERE status IN ('pending', 'confirmed');
