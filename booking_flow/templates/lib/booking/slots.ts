/**
 * The slot grid, and every date/time helper that depends on it.
 *
 * One module, imported by the calendar component, the slot component, the
 * availability route, the booking route and the email templates. Before this
 * existed the grid was a literal inside the slot component and the server had
 * no idea which slots were real, so any string under 30 characters was accepted
 * as a booking time.
 *
 * Two rules hold everything together:
 *
 * 1. A date is a local calendar date in the visitor's chosen timezone. It is
 *    never derived with `toISOString()`, which converts to UTC and moves the
 *    date backwards for every visitor east of Greenwich.
 *
 * 2. A slot is a wall-clock label like '01:30 PM', interpreted in that same
 *    timezone. It is not an instant. Storing an instant is the more correct
 *    model; see references/timezones.md for why this one was kept and what to
 *    change if you rebuild it.
 */

export const SLOT_GRID = [
    '09:00 AM',
    '09:30 AM',
    '10:00 AM',
    '10:30 AM',
    '11:00 AM',
    '11:30 AM',
    '01:00 PM',
    '01:30 PM',
    '02:00 PM',
    '02:30 PM',
    '03:00 PM',
    '03:30 PM',
    '04:00 PM',
    '04:30 PM',
] as const;

export type Slot = (typeof SLOT_GRID)[number];

const SLOT_LOOKUP = new Set<string>(SLOT_GRID);

/** Length of the meeting, used for the calendar link and the email copy. */
export const MEETING_MINUTES = 45;

/** Lunch is a gap in the grid, not a slot that is marked unavailable. */
export const LUNCH_LABEL = 'Lunch break 12:00 PM - 1:00 PM';

/** Only these two block a slot. `cancelled` frees it again. */
export const BLOCKING_STATUSES = ['pending', 'confirmed'] as const;

export function isSlot(value: string): value is Slot {
    return SLOT_LOOKUP.has(value);
}

/**
 * '01:30 PM' -> { hours: 13, minutes: 30 }
 * Throws on a malformed label, so a bad value fails at the boundary instead of
 * becoming a silently wrong calendar entry.
 */
export function slotToParts(slot: string): { hours: number; minutes: number } {
    const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(slot.trim());
    if (!match) throw new Error(`Unparseable time slot: ${slot}`);

    let hours = Number(match[1]);
    const minutes = Number(match[2]);
    const period = match[3].toUpperCase();

    if (period === 'PM' && hours !== 12) hours += 12;
    if (period === 'AM' && hours === 12) hours = 0;

    return { hours, minutes };
}

/** Minutes since local midnight. Sorting and comparison use this. */
export function slotToMinutes(slot: string): number {
    const { hours, minutes } = slotToParts(slot);
    return hours * 60 + minutes;
}

/**
 * Local calendar date -> 'YYYY-MM-DD'.
 *
 * This is the function the bug was about. `new Date(2026, 10, 12).toISOString()`
 * is '2026-11-11T22:00:00.000Z' for a visitor in UTC+2, so the date string sent
 * to the API was a day earlier than the day the visitor clicked. Reading the
 * local parts back out is the only correct conversion.
 */
export function toDateKey(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

/** 'YYYY-MM-DD' -> a Date at local midnight. Round-trips with toDateKey. */
export function parseDateKey(key: string): Date {
    const [year, month, day] = key.split('-').map(Number);
    return new Date(year, month - 1, day);
}

/** True when the string is a real calendar date, not just the right shape. */
export function isRealDateKey(key: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
    const parsed = parseDateKey(key);
    return toDateKey(parsed) === key;
}

/** -1, 0 or 1. Lexical comparison is correct for zero-padded ISO dates. */
export function compareDateKeys(a: string, b: string): number {
    if (a === b) return 0;
    return a < b ? -1 : 1;
}

/**
 * The current wall clock in `timeZone`, as a date key plus minutes since
 * midnight. `Intl` does the offset arithmetic, including daylight saving, so
 * there is no hardcoded UTC-5 anywhere in this file.
 */
export function nowInZone(timeZone: string, now: Date = new Date()): {
    dateKey: string;
    minutes: number;
} {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    }).formatToParts(now);

    const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '00';
    const hour = Number(get('hour')) % 24;

    return {
        dateKey: `${get('year')}-${get('month')}-${get('day')}`,
        minutes: hour * 60 + Number(get('minute')),
    };
}

/**
 * Has this slot already passed, judged in the booking timezone rather than the
 * browser's?
 *
 * Both sides matter. A visitor in Los Angeles picking "today" while the selector
 * says Tokyo is picking a date that is already tomorrow in Tokyo, so no slot is
 * in the past. The reverse is also possible.
 */
export function isPastSlot(
    dateKey: string,
    slot: string,
    timeZone: string,
    now: Date = new Date()
): boolean {
    const current = nowInZone(timeZone, now);
    const byDate = compareDateKeys(dateKey, current.dateKey);

    if (byDate < 0) return true;
    if (byDate > 0) return false;

    return slotToMinutes(slot) <= current.minutes;
}

/**
 * The slots a visitor may still pick for a date: not in the past, and not
 * already taken. Returns the full grid for any future date, which keeps the
 * component free of branching.
 */
export function selectableSlots(
    dateKey: string,
    timeZone: string,
    bookedSlots: readonly string[],
    now: Date = new Date()
): Slot[] {
    const booked = new Set(bookedSlots);
    return SLOT_GRID.filter(
        (slot) => !booked.has(slot) && !isPastSlot(dateKey, slot, timeZone, now)
    );
}
