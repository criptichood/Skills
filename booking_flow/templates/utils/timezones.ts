/**
 * Timezone list, detection and labelling.
 *
 * The values are IANA identifiers because that is what `Intl` and every database
 * expect. The labels are computed at render time, never hardcoded, because a
 * hardcoded "Eastern Time (UTC-5)" is wrong for the eight months of the year
 * when Eastern is UTC-4.
 */

export interface TimezoneOption {
    value: string;
    label: string;
}

const FALLBACK_ZONE = 'America/New_York';

/** Enough coverage for a US business with overseas leads. Add as needed. */
export const COMMON_TIMEZONES: ReadonlyArray<{ value: string; label: string }> = [
    { value: 'UTC', label: 'UTC' },
    { value: 'America/New_York', label: 'Eastern Time' },
    { value: 'America/Chicago', label: 'Central Time' },
    { value: 'America/Denver', label: 'Mountain Time' },
    { value: 'America/Los_Angeles', label: 'Pacific Time' },
    { value: 'America/Anchorage', label: 'Alaska Time' },
    { value: 'Pacific/Honolulu', label: 'Hawaii Time' },
    { value: 'Europe/London', label: 'London' },
    { value: 'Europe/Berlin', label: 'Central European Time' },
    { value: 'Asia/Dubai', label: 'Dubai' },
    { value: 'Asia/Kolkata', label: 'India' },
    { value: 'Asia/Singapore', label: 'Singapore' },
    { value: 'Australia/Sydney', label: 'Sydney' },
];

/**
 * Offset in minutes east of UTC for a zone at a given instant. Positive east.
 *
 * The trick is to format the instant as if the zone were UTC, then subtract the
 * real instant. What is left is the offset, and `Intl` has already applied the
 * daylight saving rules for that date.
 */
export function timezoneOffsetMinutes(timeZone: string, at: Date = new Date()): number {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        hour12: false,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    }).formatToParts(at);

    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);

    // Some ICU versions report midnight as hour 24 with hour12: false.
    const hour = get('hour') % 24;

    const asIfUtc = Date.UTC(get('year'), get('month') - 1, get('day'), hour, get('minute'), get('second'));
    return Math.round((asIfUtc - at.getTime()) / 60_000);
}

/** 'UTC-5', 'UTC+5:30', 'UTC'. */
export function formatOffset(timeZone: string, at: Date = new Date()): string {
    const offset = timezoneOffsetMinutes(timeZone, at);
    if (offset === 0) return 'UTC';

    const sign = offset > 0 ? '+' : '-';
    const absolute = Math.abs(offset);
    const hours = Math.floor(absolute / 60);
    const minutes = absolute % 60;

    return minutes === 0 ? `UTC${sign}${hours}` : `UTC${sign}${hours}:${String(minutes).padStart(2, '0')}`;
}

/** 'Eastern Time (UTC-4)' in July, 'Eastern Time (UTC-5)' in January. */
export function formatTimezoneLabel(timeZone: string, at: Date = new Date()): string {
    const known = COMMON_TIMEZONES.find((option) => option.value === timeZone);
    const name = known?.label ?? timeZone.split('/').pop()?.replace(/_/g, ' ') ?? timeZone;
    return `${name} (${formatOffset(timeZone, at)})`;
}

/** The visitor's zone, or a safe default when the browser refuses to say. */
export function detectTimezone(): string {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || FALLBACK_ZONE;
    } catch {
        return FALLBACK_ZONE;
    }
}

/**
 * True when a string is an IANA zone this runtime knows about.
 *
 * The booking API accepts a timezone from the client and stores it. Without this
 * check, any string under 50 characters is accepted, and a typo becomes a
 * booking at an unknown hour.
 */
export function isValidTimezone(value: string): boolean {
    if (!value || value.length > 50) return false;
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: value });
        return true;
    } catch {
        return false;
    }
}

/**
 * The options for a <select>, with live offsets. Build this during render, not
 * at module load: a module-level constant is computed once and then keeps
 * whatever offset was current when the server started.
 */
export function timezoneOptions(at: Date = new Date()): TimezoneOption[] {
    return COMMON_TIMEZONES.map((option) => ({
        value: option.value,
        label: formatTimezoneLabel(option.value, at),
    }));
}
