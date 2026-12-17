import { z } from 'zod';
import { isSlot, isRealDateKey, compareDateKeys, toDateKey } from '@/lib/booking/slots';
import { isValidTimezone } from '@/utils/timezones';

/**
 * The booking request, validated at the route boundary.
 *
 * Three things here are stricter than the version this was extracted from, and
 * each one closed a real hole:
 *
 *   time      was any string up to 30 characters, so '03:00 AM' or 'whenever'
 *             was accepted and stored. It is now checked against the slot grid.
 *   date      matched /^\d{4}-\d{2}-\d{2}$/, which accepts 2026-02-31. It is now
 *             checked against a real round trip.
 *   timezone  was any string up to 50 characters, so a typo was stored and every
 *             later rendering of that booking was wrong. It is now checked with
 *             Intl.
 *   phone     accepted 7 to 25 characters while the form required exactly 10
 *             digits. It is now normalised to digits and requires 10.
 *
 * `parsed.data` is the only value the route may use. Reading `body` after a
 * successful parse is how this layer gets bypassed.
 */

const MAX_DAYS_AHEAD = 365;

const nameField = (label: string) =>
    z
        .string()
        .trim()
        .min(1, `${label} is required`)
        .max(50, `${label} must not exceed 50 characters`)
        .regex(/^[a-zA-Z\s\-'.]+$/, `${label} contains invalid characters`);

export const BookingApiSchema = z.object({
    first_name: nameField('First name'),
    last_name: nameField('Last name'),
    email: z
        .string()
        .trim()
        .email('Invalid email address')
        .max(100, 'Email must not exceed 100 characters')
        .toLowerCase(),
    date: z
        .string()
        .trim()
        .refine(isRealDateKey, 'Invalid date (expected YYYY-MM-DD)')
        .refine((value) => {
            const furthest = new Date();
            furthest.setDate(furthest.getDate() + MAX_DAYS_AHEAD);
            return compareDateKeys(value, toDateKey(furthest)) <= 0;
        }, 'That date is too far in the future'),
    time: z
        .string()
        .trim()
        .refine(isSlot, 'That time is not an available slot'),
    phone: z
        .string()
        .trim()
        .transform((value) => value.replace(/\D/g, ''))
        .refine((digits) => digits.length === 10, 'Enter a 10 digit phone number'),
    timezone: z
        .string()
        .trim()
        .refine(isValidTimezone, 'Unknown timezone')
        .default('America/New_York'),
    company: z.string().trim().max(100, 'Company name must not exceed 100 characters').optional().default(''),
    notes: z.string().trim().max(1000, 'Notes must not exceed 1000 characters').optional().default(''),
});

export type BookingApiInput = z.infer<typeof BookingApiSchema>;

export const AvailabilityQuerySchema = z.object({
    date: z
        .string()
        .trim()
        .refine(isRealDateKey, 'Invalid date (expected YYYY-MM-DD)'),
});
