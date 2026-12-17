# Emails and calendar links

Two emails, one calendar link builder, and every visitor-supplied value escaped.

## The two emails

| Recipient | Purpose | Built from |
| --- | --- | --- |
| `ADMIN_EMAIL` | "a booking came in, here is who and when" | every field |
| the visitor | "you are booked, here is when" | name, date, time, zone |

The admin email is the operational one. It has to contain enough to call the
person back: name, email as a `mailto:`, phone as a `tel:`, company, notes.

The visitor email is the trust one. It has to state the time in the zone they
picked, and it has to match what the success screen said.

## Inline styles, because email clients

No external stylesheet, no classes, no flexbox. Every rule is a `style` attribute,
and the layout is a single column of tables and divs with explicit widths. Gmail
strips `<style>` blocks in some contexts, Outlook ignores most modern CSS, and
Apple Mail is the only client that behaves like a browser.

```ts
const styles = {
    card: 'max-width:560px;margin:0 auto;padding:32px 24px;background-color:#ffffff;',
    box: 'margin:0 0 24px;padding:20px;border:1px solid #e2e8f0;border-radius:8px;background-color:#f8fafc;',
    button: 'display:inline-block;padding:12px 20px;background-color:#0d9488;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;font-size:14px;',
};
```

A button is an `<a>` with a background colour. Not a `<button>`, which is
unreliable, and not an image, which needs a hosted asset and gets blocked by
default.

## Escape at the point of rendering

```ts
function escapeHtml(value: string | null | undefined): string {
    if (!value) return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#x27;');
}
```

`&` first, or the other replacements double-escape.

These strings are concatenated into HTML with no framework in between. React
escapes text children automatically; a template literal in an email does not.
A visitor who types `<a href="https://evil.example">click</a>` into the notes
field gets that rendered in the admin's inbox, inside your domain's email, with
your styling.

Escape on output, not on input. Escaping on input means `O'Brien` is stored as
`O&#x27;Brien` forever, and any non-HTML consumer of that field shows the
entities.

Newlines in notes become `<br>` after escaping:

```ts
notes: escapeHtml(details.notes).replace(/\n/g, '<br>')
```

Order matters. Escape first, then convert, otherwise `<br>` itself gets escaped.

## Phone numbers

```ts
phone: escapeHtml(formatPhoneNumber(details.phone))
```

The database stores digits only, because the schema strips them. The email
formats them. The `tel:` href strips the formatting back out:

```ts
`tel:${safe.phone.replace(/[^0-9+]/g, '')}`
```

Without that, the href is `tel:(555) 123-4567`, which no dialler accepts.

## One calendar link builder

The original had two implementations. The email one passed `ctz`; the success
screen did not. So the button on the page and the button in the inbox created
events at different times, and which was wrong depended on where the visitor was.

```ts
export function buildGoogleCalendarUrl(input: CalendarEventInput): string {
    const date = parseDateKey(input.dateKey);
    const { hours, minutes } = slotToParts(input.slot);

    const start = new Date(
        Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), hours, minutes)
    );
    const end = new Date(start.getTime() + duration * 60_000);

    const params = new URLSearchParams({
        action: 'TEMPLATE',
        text: input.title,
        dates: `${toFloatingStamp(start)}/${toFloatingStamp(end)}`,
        ctz: input.timeZone,
    });

    return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
```

Four decisions:

**`Date.UTC` for the arithmetic, not `new Date(...)`.** The values are wall clock
parts. Building them in the server's local timezone applies an offset that has
nothing to do with the booking, and on Vercel that timezone is UTC, so it happens
to work until someone runs the app locally.

**No trailing `Z`.** A floating date-time is read in the `ctz` zone. With a `Z`
it becomes an instant and the event lands at the wrong hour for everyone outside
the business's zone.

**`URLSearchParams`.** `America/New_York` and `Discovery call` both need
encoding. Hand-built strings get this wrong on the first zone with a slash in the
title.

**`start + duration`, not a second parse.** Adding minutes to the start Date rolls
the hour and the date correctly, including 11:30 PM plus 45 minutes.

`buildIcs` is there for a downloadable file. It uses a floating `DTSTART` for the
same reason and puts the zone in the description, because a correct TZID-based
`DTSTART` needs a full `VTIMEZONE` block and a wrong one is worse than a floating
value.

## The success screen shows the zone too

```tsx
<div className="font-bold text-[#0a192f]">{time} (45 mins)</div>
<div className="text-[11px] text-gray-500 font-medium">{formatTimezoneLabel(timezone)}</div>
```

A visitor who picked Pacific and then flew to London needs to know which clock the
confirmation is in. Printing `2:00 PM` with no zone is the kind of ambiguity that
produces a missed call.

`formatTimezoneLabel` computes the offset live, so the email sent in July says
`UTC-4` and the one sent in January says `UTC-5`.

## Delivery is not confirmation

`resend.emails.send()` resolving means Resend accepted the message. It does not
mean it was delivered, and it certainly does not mean it was read.

Two consequences:

- Do not roll back the booking when the send fails. The slot is taken; the email
  is a notification.
- Do not treat a resolved send as proof. If the business depends on the email
  arriving, the admin email is the one that matters, and a dashboard row is a
  better source of truth than an inbox.

Log both failure shapes:

```ts
if (result.status === 'rejected') console.error('Booking email failed:', result.reason);
else if (result.value?.error) console.error('Booking email rejected:', result.value.error);
```

## Testing without sending

- `RESEND_API_KEY` missing means the client uses a placeholder and every send
  fails at runtime. That is the correct behaviour for a build without secrets, and
  it means the failure path gets exercised in development for free.
- Resend's test addresses (`delivered@resend.dev`) accept everything without
  delivery. Use them in the probe rather than a real inbox.
- Check the spam folder before assuming the template is broken. A `from` domain
  without SPF and DKIM lands in spam, and no amount of HTML fixes that.

## Checklist

- [ ] every interpolated value escaped
- [ ] `&` escaped first
- [ ] newlines converted after escaping
- [ ] `tel:` href strips formatting
- [ ] one calendar builder, used by page and email
- [ ] `ctz` present, no `Z` on the dates
- [ ] `URLSearchParams`, not string concatenation
- [ ] timezone printed next to the time
- [ ] send failures logged, never turned into a 500
- [ ] `from` domain has SPF and DKIM
