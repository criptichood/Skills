import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { resend } from '@/lib/resend';
import { bookingAdminEmail, bookingUserEmail } from '@/lib/email-templates-booking';
import { BookingApiSchema } from '@/types/booking.schema';
import { checkSubmissionGuard } from '@/lib/security/submission-guard';
import { verifySameOrigin } from '@/lib/security/origin';
import { isPastSlot } from '@/lib/booking/slots';

/**
 * The booking endpoint. It owns the whole write.
 *
 * The pattern this replaces had the browser insert the row into Supabase, then
 * call this route to send the emails. That split had three consequences, all of
 * them bad:
 *
 *   1. The row could exist with no email ever sent, because the second request
 *      is a separate failure domain. The visitor saw an error and the slot was
 *      already taken.
 *   2. The 3-per-day limit below counted rows the browser had written, so the
 *      limit applied to honest clients and not to anything calling this route
 *      directly. The endpoint itself never persisted anything.
 *   3. The client held the anon key, so the table needed a public INSERT policy,
 *      which meant anyone could write any row with any status.
 *
 * Now the browser makes one request, this route writes the row with the service
 * role, and the public INSERT policy is gone.
 */

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

/** Bookings per email address per 24 hours. */
const MAX_PER_EMAIL_PER_DAY = 3;

export async function POST(request: Request) {
    try {
        // 0. Origin, first, because it is one header comparison and it rejects a
        //    cross-site form post before any JSON is parsed. This is not
        //    authentication: a script can set the header. It stops the trivial
        //    cases, and the guard below stops the rest.
        const origin = verifySameOrigin(request);
        if (!origin.ok) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        let body: unknown;
        try {
            body = await request.json();
        } catch {
            return NextResponse.json({ error: 'Invalid JSON request payload' }, { status: 400 });
        }

        // 1. Shape.
        const parsed = BookingApiSchema.safeParse(body);
        if (!parsed.success) {
            const firstError = parsed.error.issues[0]?.message || 'Invalid booking data provided.';
            return NextResponse.json({ error: firstError }, { status: 400 });
        }

        const { first_name, last_name, email, date, time, phone, timezone, notes, company } =
            parsed.data;

        // 2. Abuse. Pass the field values, not JSON.stringify(body): the scanner
        //    looks for header injection and SQL patterns, and JSON punctuation
        //    gets in the way of both.
        const guard = checkSubmissionGuard(
            request,
            [first_name, last_name, email, phone, company, notes],
            { route: 'booking', burstLimit: 5, burstWindowMs: 20_000, sustainedLimit: 30 }
        );

        if (!guard.allowed) {
            return NextResponse.json(
                { error: guard.error || 'Request throttled.' },
                { status: guard.status || 429 }
            );
        }

        // 3. The slot must still be in the future, judged in the timezone the
        //    visitor chose. The browser hides past slots, but the browser is not
        //    the boundary, and the server has no idea what "now" is for the
        //    visitor unless it is told the zone.
        if (isPastSlot(date, time, timezone)) {
            return NextResponse.json(
                { error: 'That time has already passed. Please choose another slot.' },
                { status: 400 }
            );
        }

        if (!supabaseUrl || !supabaseServiceKey) {
            return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 });
        }

        const admin = createClient(supabaseUrl, supabaseServiceKey, {
            auth: { persistSession: false, autoRefreshToken: false },
        });

        // 4. Per-email frequency. This is the limit that protects the inbox, and
        //    it now counts rows this route wrote, so it cannot be sidestepped by
        //    calling the route without inserting first.
        const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        const { count, error: countError } = await admin
            .from('booking_requests')
            .select('id', { count: 'exact', head: true })
            .eq('email', email)
            .gte('created_at', oneDayAgo);

        if (countError) {
            // A broken limiter must not take bookings offline. Log it and go on.
            console.error('Booking rate limit check failed:', countError);
        } else if (count && count >= MAX_PER_EMAIL_PER_DAY) {
            return NextResponse.json(
                {
                    error:
                        'You have already submitted a booking request that is currently being processed. Our team will get back to you shortly.',
                },
                { status: 429 }
            );
        }

        // 5. The write. A partial unique index on (date, time_slot) for pending
        //    and confirmed rows is what actually prevents two people taking the
        //    same slot; the availability check is only a hint. See
        //    supabase/migrations/booking_flow.sql.
        const { data: inserted, error: insertError } = await admin
            .from('booking_requests')
            .insert({
                date,
                time_slot: time,
                first_name,
                last_name,
                email,
                phone,
                company,
                notes,
                timezone,
                status: 'pending',
            })
            .select('id')
            .single();

        if (insertError) {
            if (insertError.code === '23505') {
                return NextResponse.json(
                    { error: 'That time was just taken. Please choose another slot.' },
                    { status: 409 }
                );
            }
            console.error('Booking insert failed:', insertError);
            return NextResponse.json(
                { error: 'Failed to process booking request. Please try again later.' },
                { status: 500 }
            );
        }

        // 6. Emails. The booking exists now, so an email failure must not turn
        //    into a 500: that would tell the visitor their slot was not reserved
        //    when it was, and they would book again.
        const adminEmail = process.env.ADMIN_EMAIL;
        const fromEmail = process.env.BOOKING_FROM_EMAIL || 'bookings@example.com';
        const fullName = `${first_name} ${last_name}`;

        const results = await Promise.allSettled([
            adminEmail
                ? resend.emails.send({
                      from: `Bookings <${fromEmail}>`,
                      to: adminEmail,
                      subject: `New booking request from ${fullName}`,
                      html: bookingAdminEmail({
                          name: fullName,
                          email,
                          phone,
                          date,
                          time,
                          timezone,
                          company,
                          notes,
                      }),
                  })
                : Promise.resolve(null),
            resend.emails.send({
                from: `Bookings <${fromEmail}>`,
                to: email,
                subject: 'Your booking is confirmed',
                html: bookingUserEmail({ firstName: first_name, date, time, timezone }),
            }),
        ]);

        for (const result of results) {
            if (result.status === 'rejected') {
                console.error('Booking email failed:', result.reason);
            } else if (result.value && 'error' in result.value && result.value.error) {
                // Resend reports a delivery problem in the payload rather than
                // by throwing. Both shapes have to be handled.
                console.error('Booking email rejected:', result.value.error);
            }
        }

        return NextResponse.json({
            success: true,
            id: inserted?.id,
            date,
            time,
            timezone,
        });
    } catch (error) {
        // Full detail to the log, a fixed sentence to the client.
        console.error('Booking submission processing error:', error);
        return NextResponse.json(
            { error: 'Failed to process booking request. Please try again later.' },
            { status: 500 }
        );
    }
}
