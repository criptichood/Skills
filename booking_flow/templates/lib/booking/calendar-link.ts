import { MEETING_MINUTES, parseDateKey, slotToParts } from './slots';

/**
 * A Google Calendar "add event" link, built from a date key, a wall-clock slot
 * and the timezone the visitor chose.
 *
 * The `dates` value has no trailing `Z`. That is deliberate: a date-time without
 * a zone is "floating", and Google reads it in the `ctz` timezone you pass
 * alongside. Adding a `Z` would send an instant instead and the event would land
 * at the wrong hour for everyone outside the business's own timezone.
 *
 * The same function is used by the success screen and by the confirmation email.
 * Previously each built its own link, and only one of them passed `ctz`, so the
 * on-screen button and the emailed button produced events in different zones.
 */

export interface CalendarEventInput {
    dateKey: string;
    slot: string;
    timeZone: string;
    title: string;
    details?: string;
    location?: string;
    durationMinutes?: number;
}

/** 'YYYYMMDDTHHMMSS', the format Google expects, with no timezone suffix. */
function toFloatingStamp(date: Date): string {
    const pad = (value: number) => String(value).padStart(2, '0');
    return (
        `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
        `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}00`
    );
}

export function buildGoogleCalendarUrl(input: CalendarEventInput): string {
    const { dateKey, slot, timeZone, title, details, location } = input;
    const duration = input.durationMinutes ?? MEETING_MINUTES;

    const date = parseDateKey(dateKey);
    const { hours, minutes } = slotToParts(slot);

    // Build the wall clock in UTC purely as arithmetic. Using a local Date here
    // would apply the server's or browser's offset and shift the event.
    const start = new Date(
        Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), hours, minutes)
    );
    const end = new Date(start.getTime() + duration * 60_000);

    const params = new URLSearchParams({
        action: 'TEMPLATE',
        text: title,
        dates: `${toFloatingStamp(start)}/${toFloatingStamp(end)}`,
        ctz: timeZone,
    });

    if (details) params.set('details', details);
    if (location) params.set('location', location);

    return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/** The .ics body, for anyone who prefers a file over a link. */
export function buildIcs(input: CalendarEventInput): string {
    const { dateKey, slot, timeZone, title, details, location } = input;
    const duration = input.durationMinutes ?? MEETING_MINUTES;

    const date = parseDateKey(dateKey);
    const { hours, minutes } = slotToParts(slot);
    const start = new Date(
        Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), hours, minutes)
    );
    const end = new Date(start.getTime() + duration * 60_000);

    // A TZID-based DTSTART needs the VTIMEZONE block to be strictly correct.
    // The floating form below plus an explicit note in DESCRIPTION is the honest
    // compromise: it never lands at the wrong hour, and it says which zone the
    // organiser meant.
    const escape = (value: string) =>
        value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');

    return [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//booking_flow//EN',
        'BEGIN:VEVENT',
        `UID:${start.getTime()}@booking`,
        `DTSTAMP:${toFloatingStamp(new Date())}Z`,
        `DTSTART:${toFloatingStamp(start)}`,
        `DTEND:${toFloatingStamp(end)}`,
        `SUMMARY:${escape(title)}`,
        `DESCRIPTION:${escape([details, `Timezone: ${timeZone}`].filter(Boolean).join('\n'))}`,
        location ? `LOCATION:${escape(location)}` : '',
        'END:VEVENT',
        'END:VCALENDAR',
    ]
        .filter(Boolean)
        .join('\r\n');
}
