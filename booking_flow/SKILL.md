---
name: Booking Flow
description: A four step calendar booking flow for Next.js with slot availability, timezone handling, server owned writes, confirmation emails and calendar links. Use when building or fixing a "book a call" section, when slots are double booked, when bookings land on the wrong day, when the confirmation email never arrives, or when availability has to be checked before submitting.
---

# Booking Flow

A working booking section, extracted from a shipped Next.js marketing site, with
the eight things that were wrong with it fixed and each fix explained.

The interesting part is not the calendar UI. It is that a booking is a claim on a
scarce resource, and almost every bug in this flow comes from treating that claim
as a form submission.

## The shape

```
calendar  ->  time  ->  details  ->  success
   |           |          |           |
   |           |          |           +-- calendar link, reset
   |           |          +-------------- POST /api/booking  (one request)
   |           +------------------------- GET  /api/booking/availability?date=
   +------------------------------------- month grid, past days disabled
```

Four steps, one piece of state (`view`), and exactly one write at the end.

## What was wrong, in severity order

Every item below was reproducible. The first four are the ones that cost
bookings; the rest are the ones that cost trust.

### 1. The date was off by one for half the planet

```ts
const dateStr = selectedDate.toISOString().split('T')[0];   // wrong
```

`selectedDate` is local midnight. `toISOString()` converts to UTC. In Tokyo,
clicking 12 November sends `2026-11-11`:

```
clicked:       Thu Nov 12 2026
toISOString:   2026-11-11   <- sent to the API
```

Every visitor east of Greenwich booked the previous day. The fix is a local
formatter, and it is the first export in `templates/lib/booking/slots.ts`:

```ts
export function toDateKey(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}
```

### 2. The server had no idea which slots existed

The grid was a literal array inside the slot component. The API validated the
time as "a string, at most 30 characters", so `03:00 AM`, `whenever` and `null`
all passed. Anything calling the endpoint directly could book a slot the business
never offered.

The grid now lives in one module imported by the client, the API, the emails and
the calendar link. The schema checks membership, not length.

### 3. Two visitors could take the same slot

Availability was fetched once when the date was picked and never re-checked.
Two people who opened the page within the same minute both saw 2:00 PM free and
both got a confirmation. Nothing in the database prevented it: there was no
unique constraint on the slot at all.

The fix is a partial unique index, plus a 409 the UI knows how to handle:

```sql
CREATE UNIQUE INDEX booking_requests_slot_unique
    ON public.booking_requests (date, time_slot)
    WHERE status IN ('pending', 'confirmed');
```

The availability endpoint is a hint. The index is the decision.

### 4. The write was split across two systems

The browser inserted the row into Supabase, then called `/api/booking` to send
the emails. That is two failure domains for one operation:

- the row could exist with no email, because the second request failed
- the API's "3 per day per email" limit counted rows the *browser* wrote, so
  calling the endpoint directly skipped the limit entirely
- the table needed a public INSERT policy, so anyone holding the anon key could
  write a row with any status, any date and any email

Now the route owns the whole thing: validate, limit, insert, email. The public
INSERT policy is revoked. See `references/server-write.md`.

### 5. A failed email returned 500 after the slot was taken

Both sends were awaited inside the same `try`, so a Resend error became a 500.
The visitor read "failed", tried again, and now there were two rows and one
confirmation. The booking already existed; the response had no business saying
otherwise.

Insert first, then send with `Promise.allSettled`, log the failures, return 200.

### 6. Impossible dates passed validation

```
GET /api/booking/availability?date=2026-13-45   ->  200
```

The schema checked `/^\d{4}-\d{2}-\d{2}$/`, which is a shape, not a date. The
fix is a round trip:

```ts
export function isRealDateKey(key: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
    return toDateKey(parseDateKey(key)) === key;
}
```

`2026-02-31` becomes 3 March on the way back, so it fails.

### 7. Timezone labels were wrong for eight months of the year

```ts
{ value: 'America/New_York', label: 'Eastern Time (UTC-5)' }   // wrong in July
```

A hardcoded offset is correct for exactly one half of the year. The offset is now
computed at render time with `Intl`, which also means the label follows daylight
saving without anyone maintaining a table.

### 8. The success screen and the email disagreed

Both built a Google Calendar link. Only the email passed `ctz`. So the button on
the page and the button in the inbox produced events in different timezones, and
which one was wrong depended on where the visitor was.

One builder, `templates/lib/booking/calendar-link.ts`, used by both.

## What is in this package

```
booking_flow/
├── SKILL.md
├── README.md
├── references/
│   ├── step-machine.md          the four views, transitions, the 409 path back
│   ├── slots-and-availability.md  grid, past filtering, the race
│   ├── timezones.md             date keys, offsets, the starts_at model
│   ├── server-write.md          one request owns the write, limits, 23505
│   ├── emails-and-calendar.md   both emails, escaping, the calendar link
│   └── schema-and-indexes.md    constraints, grants, the pre-flight query
├── templates/
│   ├── components/Booking.tsx
│   ├── components/booking/CalendarView.tsx
│   ├── components/booking/TimeSlotSelector.tsx
│   ├── components/booking/BookingForm.tsx
│   ├── components/booking/BookingSuccess.tsx
│   ├── hooks/useBooking.ts
│   ├── hooks/useSpamProtection.ts
│   ├── lib/booking/slots.ts           the grid and every date helper
│   ├── lib/booking/calendar-link.ts   one link builder for page and email
│   ├── lib/email-templates-booking.ts both emails
│   ├── lib/resend.ts
│   ├── types/booking.schema.ts
│   ├── utils/timezones.ts
│   ├── utils/formatters.ts
│   ├── utils/validators.ts
│   ├── app/api/booking/route.ts
│   ├── app/api/booking/availability/route.ts
│   └── supabase/migrations/booking_flow.sql
└── scripts/
    ├── probe-booking.mjs        HTTP checks, read-only by default
    └── check-booking-logic.mjs  date and timezone maths, 41 assertions
```

Copy `templates/` over the project root. Paths are `@/...` and line up with an
App Router project using the standard `@/*` alias.

## Workflow

1. **Run `check-booking-logic.mjs` first.** It needs nothing running, and it
   tells you whether the date maths in the code you are about to trust is
   actually correct. Run it once with a positive UTC offset, which is the case
   the original bug broke.
2. **Apply the migration.** The unique index is what makes double booking
   impossible; everything else is presentation.
3. **Copy the templates**, then replace the slot grid in `lib/booking/slots.ts`
   with the business's real hours. Nothing else hardcodes a time.
4. **Set the env**: `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`,
   `ADMIN_EMAIL`, `BOOKING_FROM_EMAIL`.
5. **Probe it** with `PROBE_ROUTE_PATCHED=1` against a production build, then
   once with `PROBE_ALLOW_WRITES=1` and clean up the row.
6. **Check the two failure paths by hand**: book a slot in two tabs at once and
   confirm the second gets "that time was just taken", and book a slot on today
   at a time that has already passed.

## Non-negotiables

- Never `toISOString()` a date the visitor picked. Read the local parts.
- The server validates the slot against the same grid the client renders.
- The unique index is the lock. The availability endpoint is a hint.
- One request owns the write. If the browser inserts the row, the API's limits
  are decoration.
- Email failure after a successful insert is not a 500. The booking happened.
- A slot is a wall clock label plus a timezone. It is not an instant, and the
  difference matters the moment two visitors are in different zones.
- Escape every value that reaches the email HTML. Those strings are visitor
  input concatenated into markup.
- Past-slot filtering runs in the booking timezone, not the browser's.

## Verification

```bash
# maths, no server needed
node ../skills/booking_flow/scripts/check-booking-logic.mjs
TZ=Asia/Tokyo node ../skills/booking_flow/scripts/check-booking-logic.mjs

# HTTP, against a production build
npm run build && npm run start
node ../skills/booking_flow/scripts/probe-booking.mjs
PROBE_ROUTE_PATCHED=1 node ../skills/booking_flow/scripts/probe-booking.mjs
```

The probe is read-only unless you opt in. `PROBE_ROUTE_PATCHED=1` adds the
validation checks and still writes nothing, because a patched route refuses them
before the insert. `PROBE_ALLOW_WRITES=1` books one real meeting, and the script
prints the cleanup statement.
