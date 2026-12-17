# Booking Flow skill

A four step booking section for Next.js: calendar, slot picker with availability,
details form, success screen with a calendar link. Server owned writes, a unique
index that makes double booking impossible, and timezone handling that does not
shift the date.

Extracted from a production marketing site, with eight real bugs fixed and
documented.

## Structure

```
booking_flow/
├── SKILL.md
├── references/
│   ├── step-machine.md           the four views and every transition between them
│   ├── slots-and-availability.md the grid, past filtering, the availability race
│   ├── timezones.md              date keys, live offsets, when to store an instant
│   ├── server-write.md           one request owns the write, limits, 23505 handling
│   ├── emails-and-calendar.md    both emails, escaping, one calendar link builder
│   └── schema-and-indexes.md     constraints, grants, pre-flight, verification
├── templates/
│   ├── components/               Booking.tsx and the four step components
│   ├── hooks/                    useBooking, useSpamProtection
│   ├── lib/booking/              slots.ts, calendar-link.ts
│   ├── lib/                      email-templates-booking.ts, resend.ts
│   ├── types/                    booking.schema.ts
│   ├── utils/                    timezones.ts, formatters.ts, validators.ts
│   ├── app/api/booking/          route.ts, availability/route.ts
│   └── supabase/migrations/      booking_flow.sql
└── scripts/
    ├── probe-booking.mjs         HTTP checks
    └── check-booking-logic.mjs   date and timezone maths
```

## Requirements

- Next.js 15 or newer, App Router
- React 19
- Zod (3 or 4)
- Supabase, for the table and the service role client
- Resend, for the two emails
- Tailwind CSS, for the component classes
- `lucide-react`, for the icons
- Node 22 or newer, for the scripts

## Quick start

```bash
# 1. prove the maths before copying anything
node ../skills/booking_flow/scripts/check-booking-logic.mjs

# 2. copy the templates over the project root
cp -r templates/* .

# 3. apply supabase/migrations/booking_flow.sql in the SQL editor
#    run the pre-flight query first if the table already has bookings

# 4. env
#    SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY, ADMIN_EMAIL, BOOKING_FROM_EMAIL

# 5. build and probe
npm run build
npm run start
node ../skills/booking_flow/scripts/probe-booking.mjs
PROBE_ROUTE_PATCHED=1 node ../skills/booking_flow/scripts/probe-booking.mjs
```

PowerShell does not support `TZ=Asia/Tokyo node ...` or `&&` in older versions:

```powershell
$env:TZ = 'Asia/Tokyo'; node ..\skills\booking_flow\scripts\check-booking-logic.mjs
$env:PROBE_ROUTE_PATCHED = '1'; node ..\skills\booking_flow\scripts\probe-booking.mjs
```

## The scripts

| Script | Checks | Needs |
| --- | --- | --- |
| `check-booking-logic.mjs` | 41 assertions: date keys, real-date detection, slot parsing, past-slot judgement in three zones, selectable slots, DST offsets, calendar link shape | nothing running |
| `probe-booking.mjs` | availability validation, response shape, payload validation, off-grid slots, past dates, origin refusal, double booking | a running server |

Both exit non-zero on failure.

`check-booking-logic.mjs` compiles the real helper files with the project's own
`tsc` into a temp directory, so it tests the code you ship rather than a copy.
It prints the local UTC offset, because a machine at or west of UTC cannot see
the date bug that this skill exists to prevent.

`probe-booking.mjs` is read-only by default. Two env flags widen it:

| Flag | Adds | Writes anything |
| --- | --- | --- |
| (none) | availability, payload validation | no |
| `PROBE_ROUTE_PATCHED=1` | off-grid slot, past date, foreign Origin, missing Origin | no, a patched route refuses them first |
| `PROBE_ALLOW_WRITES=1` | one real booking, then a duplicate that must 409 | yes, one row and two emails |

The write check prints the `delete` statement for cleanup.

## Environment

```
VERIFY_BASE_URL       default http://localhost:3000
VERIFY_ORIGIN         origin header to send, default the base url
PROBE_ROUTE_PATCHED   set to 1 for the validation checks
PROBE_ALLOW_WRITES    set to 1 for the end-to-end booking
PROBE_EMAIL           address used by the write check

NEXT_PUBLIC_SUPABASE_URL
SUPABASE_SERVICE_ROLE_KEY
RESEND_API_KEY
ADMIN_EMAIL
BOOKING_FROM_EMAIL
```

`next start` runs with `NODE_ENV=production`, so a local smoke test against a
production build needs the origin check to see a real origin.
`VERIFY_ORIGIN=http://localhost:3000` covers that, and the probe sends it by
default.

## Notes

- The slot grid is the only place a time is written down. Change
  `SLOT_GRID` in `lib/booking/slots.ts` and the client, the API, the emails and
  the calendar link all follow.
- `date` + `time_slot` + `timezone` describes a wall clock reading, not an
  instant. That is fine for a single business taking calls and wrong for
  scheduling a physical resource. `references/timezones.md` has the
  `starts_at timestamptz` model and when to switch.
- The origin check in the route comes from `nextjs_hardening`. So does
  `checkSubmissionGuard`, which this route imports from
  `@/lib/security/submission-guard`. Copy that file from
  `nextjs_hardening/templates/lib/security/` if the project does not have it.
- `useSpamProtection` is cosmetic. It blocks a double click and nothing else;
  clearing localStorage defeats it. The per-email limit in the route is the real
  one.
- The components keep the two space indentation of the code they were extracted
  from. The rest of this skill is four space.
