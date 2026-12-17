# Timezones and dates

Two separate problems that get confused with each other:

1. **What day is this?** A local calendar date. Never derived through UTC.
2. **What moment is this?** A wall clock time in a named zone, or an instant.

The first one has a correct answer that is easy to get wrong. The second has a
correct answer that requires a schema decision.

## Problem 1: the date

```ts
selectedDate.toISOString().split('T')[0]     // wrong
```

`selectedDate` comes from `new Date(year, month, day)`, which is local midnight.
`toISOString()` converts to UTC first. For any positive offset, local midnight is
the previous day in UTC:

```
TZ=Asia/Tokyo
clicked:       Thu Nov 12 2026
toISOString:   2026-11-11
```

Every visitor east of Greenwich sent yesterday's date. The API stored it, the
availability query asked for the wrong day, and the confirmation email told them
the wrong day. Nobody noticed for months because the site's traffic and its
developer were both in the same negative-offset zone, where the bug is invisible.

```
TZ=America/New_York
clicked:       Thu Nov 12 2026
toISOString:   2026-11-12    <- happens to be right
```

The fix:

```ts
export function toDateKey(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}
```

`getFullYear`, `getMonth` and `getDate` are local. `getUTCFullYear` and friends
are the bug. There is no case where a visitor-picked date should go through UTC.

`parseDateKey` is the inverse, and the round trip is what makes date validation
possible:

```ts
export function isRealDateKey(key: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
    return toDateKey(parseDateKey(key)) === key;
}
```

`2026-02-31` parses to 3 March, so the round trip fails. A regex alone cannot
tell you that.

### Test it from a positive offset

On a machine at UTC-5, a `toISOString` implementation and a `getFullYear`
implementation return the same string for every date. The test passes and the bug
ships.

```powershell
$env:TZ = 'Asia/Tokyo'; node scripts/check-booking-logic.mjs
```

```bash
TZ=Asia/Tokyo node scripts/check-booking-logic.mjs
```

`check-booking-logic.mjs` prints the local offset and warns when it is at or west
of UTC, because that run cannot distinguish the two implementations.

## Problem 2: the instant

`date` + `time_slot` + `timezone` is a wall clock reading. It says "2:00 PM on
12 November in New York", which is a specific moment, but the database stores
three fields that only mean that moment when read together.

Consequences:

- The unique index on `(date, time_slot)` treats "2:00 PM New York" and
  "2:00 PM Los Angeles" as the same booking. For a single business taking calls,
  that is arguably correct: there is one person on the other end of the call.
  For scheduling a room, a van or a technician, it is wrong.
- Any query that sorts by time has to reconstruct the instant first.
- Daylight saving transitions make some wall clock readings ambiguous or
  nonexistent. 2:30 AM on the spring-forward date does not exist in New York.

For a booking page, the three-field model is fine and it is what ships here. If
the resource is physical, add one column:

```sql
ALTER TABLE public.booking_requests ADD COLUMN starts_at timestamptz;

CREATE UNIQUE INDEX booking_requests_starts_at_unique
    ON public.booking_requests (starts_at)
    WHERE status IN ('pending', 'confirmed');
```

Compute it once, at insert, in the route, and never again:

```ts
function toInstant(dateKey: string, slot: string, timeZone: string): Date {
    const { hours, minutes } = slotToParts(slot);
    const date = parseDateKey(dateKey);

    // Guess: treat the wall clock as UTC, then correct by the offset at that
    // instant. Two passes because the offset can change across a DST boundary.
    const guess = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), hours, minutes);
    const firstOffset = timezoneOffsetMinutes(timeZone, new Date(guess));
    const corrected = guess - firstOffset * 60_000;
    const secondOffset = timezoneOffsetMinutes(timeZone, new Date(corrected));

    return new Date(guess - secondOffset * 60_000);
}
```

The two-pass correction is the standard trick. `Intl` gives the offset at a given
instant, but you need the offset at the instant you are trying to compute, which
is the thing you do not have yet. One pass is right except within an hour of a
DST change; two passes settle it.

This does not resolve the nonexistent-hour case. A booking at 2:30 AM on a
spring-forward date has no instant, and the honest answer is to refuse it, which
is another argument for keeping business hours away from 2 AM.

## Offsets, computed not stored

```ts
{ value: 'America/New_York', label: 'Eastern Time (UTC-5)' }   // wrong in July
```

A hardcoded offset is correct for about half the year in any zone that observes
daylight saving. Compute it at render time:

```ts
export function timezoneOffsetMinutes(timeZone: string, at: Date = new Date()): number {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone, hour12: false,
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(at);

    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    const hour = get('hour') % 24;
    const asIfUtc = Date.UTC(get('year'), get('month') - 1, get('day'), hour, get('minute'), get('second'));

    return Math.round((asIfUtc - at.getTime()) / 60_000);
}
```

Format the instant as though the zone were UTC, subtract the real instant, and
what is left is the offset. `Intl` has already applied the DST rules for that
date.

Build the option list during render, not at module load:

```ts
const zones = timezoneOptions();   // inside the component
```

A module-level constant is computed once, when the server starts, and then keeps
whatever offset was current at that moment. It goes stale at the next DST change
and stays stale until the next deploy.

## Validating the zone

```ts
export function isValidTimezone(value: string): boolean {
    if (!value || value.length > 50) return false;
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: value });
        return true;
    } catch {
        return false;
    }
}
```

The original schema accepted any string up to 50 characters. A typo was stored,
and every later rendering of that booking was wrong with no error anywhere.

`Intl` is the only authority on which identifiers exist in this runtime. Do not
keep a list and compare against it; the list is always out of date and does not
know about aliases like `US/Eastern`.

## Calendar links

A date-time in a calendar URL has two possible meanings:

```
dates=20261112T133000/20261112T141500            floating
dates=20261112T133000Z/20261112T141500Z          instant
```

Floating means "13:30 wherever the `ctz` parameter says". Instant means "13:30
UTC". For a meeting in a specific zone, floating plus `ctz` is what you want, and
the `Z` must be absent.

The original email passed `ctz` and the success screen did not, so the same
booking produced two different events. One builder, `lib/booking/calendar-link.ts`,
used by both.

## Checklist

- [ ] no `toISOString()` on a visitor-picked date
- [ ] `getFullYear` / `getMonth` / `getDate` for date keys
- [ ] real-date validation via round trip, not regex alone
- [ ] past-slot filtering in the booking timezone
- [ ] `Number(hour) % 24` when reading `formatToParts`
- [ ] offsets computed at render, never hardcoded in labels
- [ ] timezone validated with `Intl` at the boundary
- [ ] calendar links floating, with `ctz`, no `Z`
- [ ] logic test run from a positive UTC offset at least once
