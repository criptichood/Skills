# The server owns the write

One HTTP request creates the booking, applies the limits and sends the emails. If
the browser inserts the row, everything downstream is decoration.

## What the split looked like

```ts
// useBooking.ts, before
const { error } = await supabase.from('booking_requests').insert([{
    date: selectedDate?.toISOString().split('T')[0],
    time_slot: selectedTime,
    first_name: formData.firstName,
    // ...
    status: 'pending',
}]);

if (error) throw error;

const bookingResponse = await fetch('/api/booking', { /* emails */ });
```

The route it calls never wrote anything. It validated, checked a rate limit, and
sent two emails.

### Consequence 1: a booking with no email

Two requests, two failure domains. If the second fails, the row exists and the
visitor sees an error. They retry, and now there are two rows for one slot, one
of which nobody knows about. The visitor believes they have no booking.

### Consequence 2: the rate limit only applied to honest clients

```ts
const { count } = await admin
    .from('booking_requests')
    .select('*', { count: 'exact', head: true })
    .eq('email', email)
    .gte('created_at', oneDayAgo);
```

That counts rows. The route does not create rows. So the limit fired only when
the browser had inserted first, which means the browser had already inserted
before the limit was consulted. Anything calling the endpoint directly, with no
insert, skipped the limit entirely and could send unlimited emails to any address
it liked.

### Consequence 3: a public INSERT policy

```sql
CREATE POLICY "Public can insert booking requests"
ON public.booking_requests
FOR INSERT TO anon, authenticated
WITH CHECK (true);
```

The anon key is in the browser bundle. So anyone could write a row with any
`status`, any `date`, any `email`, and any `time_slot`, bypassing every check in
the route. `status = 'confirmed'` was available to the public.

This is the same finding as `nextjs_hardening/references/rls-audit.md`, reached
from a different direction: the policy existed because the architecture needed
it, and the architecture was wrong.

## The order, and why

```
0. origin check           one header comparison, rejects cross-site posts
1. JSON parse             400, never echoing the parser message
2. Zod                    400, field level messages from your own schema
3. submission guard       injection scan, burst limit, sustained limit
4. past-slot check        400, judged in the submitted timezone
5. per-email daily limit  429, counted from rows this route wrote
6. insert                 23505 -> 409
7. emails                 allSettled, failures logged, response still 200
```

Cheapest first. The origin check is a header read. Parsing is a few
microseconds. Zod is a few more. The guard touches an in-memory map. Only then do
you talk to Postgres.

The past-slot check sits after the guard on purpose: it is a validation, and
validations belong together, but it also means a burst of past-date requests is
rejected by the limiter before it reaches the date arithmetic.

## Validation that has to happen on the server

The client already checks all of this. The server checks it again, because the
client is not the boundary.

| Rule | Client | Server |
| --- | --- | --- |
| required fields | yes | Zod |
| name characters | regex on input | Zod regex |
| email shape | regex | Zod `.email()` |
| phone digits | formats to 10 | strips and requires 10 |
| date is real | never | round trip |
| slot is on the grid | renders the grid | `isSlot()` |
| slot is in the future | hides past slots | `isPastSlot()` |
| timezone is real | from a select | `Intl` |

Two rows are worth calling out because the original got them wrong:

**Phone.** The form required exactly 10 digits. The schema accepted 7 to 25
characters. So `1234567` passed the server and was stored, and the admin email
went to a phone number that cannot receive a call. Normalise to digits first, then
check the length, and let one of them be the truth.

**Date.** The schema checked the shape and not the value, so `2026-13-45` passed.
`GET /api/booking/availability?date=2026-13-45` returned `200` on a production
build. It is a one-line fix and it was live for months.

## The insert

```ts
const { data: inserted, error: insertError } = await admin
    .from('booking_requests')
    .insert({
        date, time_slot: time,
        first_name, last_name, email, phone, company, notes,
        timezone, status: 'pending',
    })
    .select('id')
    .single();
```

`.select('id').single()` returns the row so the response can carry an id and the
emails can be built from what was actually stored, not from what was sent.

### 23505 is not an error

```ts
if (insertError.code === '23505') {
    return NextResponse.json({ error: 'That time was just taken...' }, { status: 409 });
}
```

`23505` is `unique_violation`, and here it means the slot was taken between the
availability fetch and this insert. That is the system working as designed.

Check the code. Not `insertError.message`, which is localised by the server and
contains the index name, and not `insertError.details`, which contains the row.

### Everything else is a real failure

```ts
console.error('Booking insert failed:', insertError);
return NextResponse.json({ error: 'Failed to process booking request...' }, { status: 500 });
```

Full detail to the log, a fixed sentence to the client. The visitor learns nothing
about the table, the column or the constraint.

## Emails after the insert

```ts
const results = await Promise.allSettled([adminSend, userSend]);

for (const result of results) {
    if (result.status === 'rejected') console.error('Booking email failed:', result.reason);
    else if (result.value?.error) console.error('Booking email rejected:', result.value.error);
}
```

Two details:

**`allSettled`, not `all`.** With `all`, one rejection throws and the other send
is still in flight. With `allSettled`, both complete and both outcomes are logged.

**Both failure shapes.** Resend returns `{ data, error }` rather than throwing for
a delivery problem, so a rejected promise and a resolved error payload are both
possible. Handle both or you will silently drop half the failures.

Then return success:

```ts
return NextResponse.json({ success: true, id: inserted?.id, date, time, timezone });
```

The booking exists. A 500 here would tell the visitor it does not.

## The per-email limit

```ts
const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
const { count } = await admin
    .from('booking_requests')
    .select('id', { count: 'exact', head: true })
    .eq('email', email)
    .gte('created_at', oneDayAgo);
```

`head: true` means no rows are transferred, only the count. `select('id')` rather
than `select('*')` keeps the generated query narrow.

This needs an index, or it is a sequential scan on every submission:

```sql
CREATE INDEX booking_requests_email_created_idx
    ON public.booking_requests (email, created_at DESC);
```

A failed count must not block bookings:

```ts
if (countError) {
    console.error('Booking rate limit check failed:', countError);
} else if (count && count >= MAX_PER_EMAIL_PER_DAY) {
    return NextResponse.json({ error: '...' }, { status: 429 });
}
```

Fail open, log it. The alternative is an outage that stops every booking because
a count query timed out.

## Why not a server action

A `"use server"` action would work and would remove the endpoint. It would also
make the flow harder to probe from outside, and this skill ships a script that
posts to the route. Either is defensible. What is not defensible is a server
action with no validation, because an action is a public endpoint with a
guessable id.

## Checklist

- [ ] the browser never inserts into `booking_requests`
- [ ] no public INSERT policy on the table
- [ ] slot validated against the shared grid
- [ ] date validated as a real date
- [ ] timezone validated with `Intl`
- [ ] phone normalised before length checking
- [ ] 23505 mapped to 409
- [ ] emails sent with `allSettled` after the insert
- [ ] email failure does not produce a 500
- [ ] rate limit counts rows this route wrote
- [ ] index on `(email, created_at)`
- [ ] no `error.message` in any response
