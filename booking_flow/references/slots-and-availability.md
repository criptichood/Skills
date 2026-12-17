# Slots and availability

A slot is a label. Availability is a hint. The unique index is the lock.

## One grid, four consumers

The original had the grid as a literal inside `TimeSlotSelector.tsx`:

```ts
const allTimeSlots = [
  "09:00 AM", "09:30 AM", "10:00 AM", "10:30 AM", "11:00 AM", "11:30 AM",
  "01:00 PM", "01:30 PM", "02:00 PM", "02:30 PM", "03:00 PM", "03:30 PM",
  "04:00 PM", "04:30 PM"
];
```

The API had no copy, so it accepted anything. The email had no copy, so it
printed whatever string it was given. The calendar link had no copy, and threw on
a value it could not parse.

Now `lib/booking/slots.ts` exports `SLOT_GRID`, and four places import it:

| Consumer | Uses |
| --- | --- |
| `TimeSlotSelector` | renders the buttons |
| `POST /api/booking` | `isSlot()` rejects anything off the grid |
| `bookingUserEmail` | `slotToParts()` for the calendar link |
| `bookingAdminEmail` | same |

Changing the business hours is one edit. There is no second list to forget.

## Lunch is a gap, not a disabled slot

12:00 PM to 1:00 PM simply is not in the grid. A disabled slot would need special
case styling, would still be submitted by a determined client, and would show up
in the availability query as "not booked" when it is really "not offered".

A gap costs nothing and cannot be booked.

## Past filtering runs in the booking timezone

```ts
export function isPastSlot(dateKey, slot, timeZone, now = new Date()): boolean {
    const current = nowInZone(timeZone, now);
    const byDate = compareDateKeys(dateKey, current.dateKey);
    if (byDate < 0) return true;
    if (byDate > 0) return false;
    return slotToMinutes(slot) <= current.minutes;
}
```

Three cases, and the first two are the ones people forget:

- **Earlier date:** every slot has passed, whatever the clock says.
- **Later date:** no slot has passed. Returning early here avoids comparing
  minutes across different days, which would mark 9:00 AM tomorrow as past
  because 9:00 is before 11:00 today.
- **Same date:** compare minutes since local midnight.

`nowInZone` uses `Intl` with the booking timezone, so the visitor's own clock is
irrelevant:

```ts
const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
}).formatToParts(now);
```

Note `Number(get('hour')) % 24`. Some ICU versions report midnight as hour 24
with `hour12: false`, and without the modulo, 00:30 becomes 24:30 and every
morning slot on that day looks like it has passed.

The naive alternative is arithmetic on the offset:

```ts
const offset = -new Date().getTimezoneOffset();   // browser's zone, not the booking zone
```

That is the browser's offset, and the whole point is that the visitor may have
selected a different zone. It also ignores daylight saving at the target date.

## The availability endpoint

```ts
const { data } = await admin
    .from('booking_requests')
    .select('time_slot')
    .eq('date', date)
    .in('status', ['pending', 'confirmed']);
```

Only `pending` and `confirmed` block a slot. `cancelled` frees it again, and the
partial unique index uses the same two values. If these two lists ever disagree,
the UI hides a slot that the database would accept, or offers one it will reject.

Both import `BLOCKING_STATUSES` from `slots.ts` for that reason.

### Never cache it

```ts
return NextResponse.json({ date, bookedSlots }, { headers: { 'Cache-Control': 'no-store' } });
```

Availability changes the instant someone books. A cached response keeps offering
a slot that is already gone, and the visitor only finds out after filling the
form.

### Degrade to "everything looks free"

```ts
if (error) {
    console.error('Availability fetch error:', error);
    return NextResponse.json({ date, bookedSlots: [] });
}
```

A database hiccup must not hide the booking form. The consequence of returning an
empty list is a 409 at submit, which the UI already handles. The consequence of
returning a 500 is a visitor who leaves.

This is only safe *because* the unique index exists. Without it, degrading to
"free" is how you double book.

## The race, and why the index is the answer

```
visitor A                 visitor B
GET availability   ->     GET availability
  2:00 PM free              2:00 PM free
POST /api/booking         POST /api/booking
  insert ok                 insert fails 23505 -> 409
  emails sent               "that time was just taken"
```

The window is however long the visitor takes to fill the form, which is minutes,
not milliseconds. Any check-then-write across an HTTP request has this window.

Options:

| Approach | Cost | Verdict |
| --- | --- | --- |
| Re-check availability on submit | one more round trip, still racy | no |
| Slot hold with a TTL | expiry job, cleanup, countdown UI | only for high-demand calendars |
| Unique index, 409, retry | one index | this |

The 409 is not an error condition. It is the system working.

```ts
if (insertError.code === '23505') {
    return NextResponse.json({ error: 'That time was just taken...' }, { status: 409 });
}
```

`23505` is `unique_violation`. Check the code, not the message: the message is
localised by the server and includes the index name.

## Testing it

Two browser tabs, same date, same slot, fill both forms, submit the second one
last. The second must show "that time was just taken" and land back on the slot
picker with that slot greyed out.

If both succeed, the index is missing or the partial predicate does not match
`status`. Check with:

```sql
select indexdef from pg_indexes where tablename = 'booking_requests';
```
