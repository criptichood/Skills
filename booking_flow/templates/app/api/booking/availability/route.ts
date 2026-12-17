import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { AvailabilityQuerySchema } from '@/types/booking.schema';
import { BLOCKING_STATUSES } from '@/lib/booking/slots';

/**
 * Which slots are already taken on a date.
 *
 * This is a hint for the UI, not a lock. Two visitors can both see 2:00 PM free
 * and both submit it; the partial unique index on (date, time_slot) is what
 * decides, and the loser gets a 409 from POST /api/booking. Treating this
 * response as authoritative is how double bookings happen.
 *
 * `no-store` because the answer changes the moment someone books. A CDN-cached
 * availability list would keep offering a slot that is already gone.
 */

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

export async function GET(request: Request) {
    try {
        const { searchParams } = new URL(request.url);
        const parsed = AvailabilityQuerySchema.safeParse({ date: searchParams.get('date') ?? '' });

        if (!parsed.success) {
            return NextResponse.json(
                { error: 'Invalid or missing date parameter. Expected format: YYYY-MM-DD' },
                { status: 400 }
            );
        }

        const { date } = parsed.data;

        // No service key means no database, which means no taken slots. Saying
        // so is better than a 500 that blocks the whole flow in development.
        if (!supabaseUrl || !supabaseServiceKey) {
            return NextResponse.json(
                { date, bookedSlots: [] },
                { headers: { 'Cache-Control': 'no-store' } }
            );
        }

        const admin = createClient(supabaseUrl, supabaseServiceKey, {
            auth: { persistSession: false, autoRefreshToken: false },
        });

        const { data, error } = await admin
            .from('booking_requests')
            .select('time_slot')
            .eq('date', date)
            .in('status', BLOCKING_STATUSES);

        if (error) {
            // Degrade to "everything looks free" and let the unique index catch
            // the collision. A 500 here would hide the form entirely.
            console.error('Availability fetch error:', error);
            return NextResponse.json(
                { date, bookedSlots: [] },
                { headers: { 'Cache-Control': 'no-store' } }
            );
        }

        const bookedSlots = (data ?? []).map((row: { time_slot: string }) => row.time_slot);

        return NextResponse.json(
            { date, bookedSlots },
            { headers: { 'Cache-Control': 'no-store' } }
        );
    } catch (error) {
        console.error('Availability check exception:', error);
        return NextResponse.json({ bookedSlots: [] }, { status: 200 });
    }
}
