import { buildGoogleCalendarUrl } from '@/lib/booking/calendar-link';
import { MEETING_MINUTES, parseDateKey } from '@/lib/booking/slots';
import { formatPhoneNumber } from '@/utils/formatters';
import { formatTimezoneLabel } from '@/utils/timezones';

/**
 * The two booking emails, as plain functions.
 *
 * They live outside the project's shared EmailTemplate object on purpose: the
 * calendar link and the timezone label both come from the same modules the UI
 * uses, so the inbox and the success screen cannot drift apart.
 *
 * Every interpolated value is escaped. These strings contain visitor input, they
 * are concatenated into HTML, and that is exactly where an HTML injection lands.
 */

function escapeHtml(value: string | null | undefined): string {
    if (!value) return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#x27;');
}

/** '2026-11-12' -> 'Thursday, November 12'. */
function humanDate(dateKey: string): string {
    return parseDateKey(dateKey).toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
    });
}

const styles = {
    body: 'margin:0;padding:0;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif;',
    card: 'max-width:560px;margin:0 auto;padding:32px 24px;background-color:#ffffff;',
    h1: 'margin:0 0 16px;font-size:22px;line-height:1.3;color:#0f172a;font-weight:700;',
    p: 'margin:0 0 16px;font-size:15px;line-height:1.6;color:#475569;',
    box: 'margin:0 0 24px;padding:20px;border:1px solid #e2e8f0;border-radius:8px;background-color:#f8fafc;',
    big: 'font-size:18px;font-weight:700;color:#0d9488;margin-bottom:4px;',
    small: 'font-size:14px;color:#0f172a;',
    table: 'width:100%;border-collapse:collapse;',
    label: 'padding:8px 0;color:#64748b;width:110px;font-size:14px;vertical-align:top;',
    value: 'padding:8px 0;color:#0f172a;font-weight:600;font-size:14px;',
    button:
        'display:inline-block;padding:12px 20px;background-color:#0d9488;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;font-size:14px;',
    footer: 'margin-top:24px;font-size:12px;color:#94a3b8;',
};

function layout(inner: string): string {
    return `<!DOCTYPE html><html><body style="${styles.body}"><div style="${styles.card}">${inner}</div></body></html>`;
}

function row(label: string, value: string, href?: string): string {
    const content = href
        ? `<a href="${href}" style="color:#0d9488;text-decoration:none;">${value}</a>`
        : value;
    return `<tr><td style="${styles.label}">${label}</td><td style="${styles.value}">${content}</td></tr>`;
}

export interface BookingEmailDetails {
    name: string;
    email: string;
    phone: string;
    date: string;
    time: string;
    timezone: string;
    company?: string;
    notes?: string;
}

/** Notification to the business. */
export function bookingAdminEmail(details: BookingEmailDetails): string {
    const { date, time, timezone } = details;

    const safe = {
        name: escapeHtml(details.name),
        email: escapeHtml(details.email),
        phone: escapeHtml(formatPhoneNumber(details.phone)),
        company: escapeHtml(details.company || 'Not provided'),
        notes: details.notes ? escapeHtml(details.notes).replace(/\n/g, '<br>') : '',
        date: escapeHtml(humanDate(date)),
        time: escapeHtml(time),
        zone: escapeHtml(formatTimezoneLabel(timezone)),
    };

    const calendarUrl = buildGoogleCalendarUrl({
        dateKey: date,
        slot: time,
        timeZone: timezone,
        title: `Call with ${details.name}`,
        details: details.notes || undefined,
    });

    return layout(`
        <h1 style="${styles.h1}">New booking request</h1>
        <p style="${styles.p}">A ${MEETING_MINUTES} minute call has been requested through the website.</p>

        <div style="${styles.box}">
            <div style="${styles.big}">${safe.date}</div>
            <div style="${styles.small}">${safe.time} (${safe.zone})</div>
        </div>

        <table style="${styles.table}">
            ${row('Name', safe.name)}
            ${row('Email', safe.email, `mailto:${safe.email}`)}
            ${row('Phone', safe.phone, `tel:${safe.phone.replace(/[^0-9+]/g, '')}`)}
            ${row('Company', safe.company)}
        </table>

        ${
            safe.notes
                ? `<p style="margin:24px 0 8px;font-weight:600;color:#0f172a;">Notes</p>
                   <p style="${styles.p}">${safe.notes}</p>`
                : ''
        }

        <a href="${calendarUrl}" style="${styles.button}">Add to Google Calendar</a>

        <p style="${styles.footer}">Status is pending until you confirm it in the database.</p>
    `);
}

/** Confirmation to the visitor. */
export function bookingUserEmail(input: {
    firstName: string;
    date: string;
    time: string;
    timezone: string;
}): string {
    const { date, time, timezone } = input;
    const safeFirstName = escapeHtml(input.firstName);
    const safeDate = escapeHtml(humanDate(date));
    const safeTime = escapeHtml(time);
    const safeZone = escapeHtml(formatTimezoneLabel(timezone));

    const calendarUrl = buildGoogleCalendarUrl({
        dateKey: date,
        slot: time,
        timeZone: timezone,
        title: 'Discovery call',
        details: 'Your booking is confirmed.',
    });

    return layout(`
        <h1 style="${styles.h1}">Your booking is confirmed</h1>
        <p style="${styles.p}">Hi ${safeFirstName},</p>
        <p style="${styles.p}">We have reserved your slot. Here are the details.</p>

        <div style="${styles.box}">
            <div style="${styles.big}">${safeDate}</div>
            <div style="${styles.small}">${safeTime} (${safeZone})</div>
            <div style="${styles.small}margin-top:8px;">${MEETING_MINUTES} minutes</div>
        </div>

        <p style="${styles.p}">If you need to change anything, reply to this email.</p>

        <a href="${calendarUrl}" style="${styles.button}">Add to Google Calendar</a>

        <p style="${styles.footer}">Timezone shown is the one you selected when booking.</p>
    `);
}
