// Probes the booking endpoints for the checks that must hold before a slot is
// ever written.
//
//   node scripts/probe-booking.mjs
//
// Dependency-free, global fetch only, so it runs from anywhere with the project
// as the working directory.
//
// Three levels, because a smoke test must not book a real meeting by default:
//
//   default                read-only. Every request fails validation or asks for
//                          availability. Safe against any version of the route.
//   PROBE_ROUTE_PATCHED=1  adds the checks that only pass on a route with the
//                          slot grid, the real-date check and the origin check
//                          from this skill. Still writes nothing, because a
//                          patched route refuses them before the insert.
//   PROBE_ALLOW_WRITES=1   adds one real booking. Creates a row and sends two
//                          emails. Clean up afterwards.
//
// Env:
//   VERIFY_BASE_URL      default http://localhost:3000
//   VERIFY_ORIGIN        origin to send, default the base url
//   PROBE_ROUTE_PATCHED  1 for the validation checks
//   PROBE_ALLOW_WRITES   1 for the end-to-end booking
//   PROBE_EMAIL          address used by the write check

const BASE = (process.env.VERIFY_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const ORIGIN = process.env.VERIFY_ORIGIN || BASE;
const ROUTE_PATCHED = process.env.PROBE_ROUTE_PATCHED === '1';
const ALLOW_WRITES = process.env.PROBE_ALLOW_WRITES === '1';
const PROBE_EMAIL = process.env.PROBE_EMAIL || `probe+${Date.now()}@example.com`;

let failures = 0;
let skipped = 0;

const pass = (label, detail = '') => console.log(`PASS  ${label}${detail ? `  ${detail}` : ''}`);
const fail = (label, detail = '') => {
    failures++;
    console.log(`FAIL  ${label}${detail ? `  ${detail}` : ''}`);
};
const note = (label, detail = '') => console.log(`NOTE  ${label}${detail ? `  ${detail}` : ''}`);
const skip = (label, why) => {
    skipped++;
    console.log(`SKIP  ${label}  ${why}`);
};

/** A weekday at least a week out, as YYYY-MM-DD in local time. */
function futureDateKey(daysAhead = 7) {
    const date = new Date();
    date.setDate(date.getDate() + daysAhead);
    while (date.getDay() === 0 || date.getDay() === 6) {
        date.setDate(date.getDate() + 1);
    }
    const pad = (value) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function pastDateKey() {
    const date = new Date();
    date.setDate(date.getDate() - 3);
    const pad = (value) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const FUTURE = futureDateKey();
const PAST = pastDateKey();

function bookingBody(overrides = {}) {
    return {
        first_name: 'Probe',
        last_name: 'Check',
        email: PROBE_EMAIL,
        date: FUTURE,
        time: '10:00 AM',
        phone: '5551234567',
        timezone: 'America/New_York',
        company: 'Probe',
        notes: 'automated check',
        ...overrides,
    };
}

async function getAvailability(query, headers = {}) {
    const res = await fetch(`${BASE}/api/booking/availability${query}`, {
        headers: { Origin: ORIGIN, ...headers },
    });
    let json = null;
    try {
        json = await res.json();
    } catch {
        // A refusal with an empty body is fine.
    }
    return { status: res.status, json, headers: res.headers };
}

async function postBooking(body, headers = {}) {
    const res = await fetch(`${BASE}/api/booking`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: ORIGIN, ...headers },
        body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    let json = null;
    try {
        json = await res.json();
    } catch {
        // Some refusals return an empty body.
    }
    return { status: res.status, json };
}

console.log(`base url: ${BASE}`);
console.log(`origin sent: ${ORIGIN}`);
console.log(`future date used: ${FUTURE}`);
console.log(`route-patched checks: ${ROUTE_PATCHED ? 'enabled' : 'disabled (PROBE_ROUTE_PATCHED=1)'}`);
console.log(`write checks: ${ALLOW_WRITES ? 'enabled' : 'disabled (PROBE_ALLOW_WRITES=1)'}\n`);

// --- availability, the read the UI makes -----------------------------------

console.log('--- availability ---');

try {
    const { status } = await getAvailability('');
    status === 400
        ? pass('missing date refused', '400')
        : fail('missing date', `status ${status}, expected 400`);
} catch (error) {
    fail('missing date probe', error.message);
}

try {
    const { status } = await getAvailability('?date=2026-13-45');
    status === 400
        ? pass('impossible date refused', '2026-13-45')
        : fail('impossible date accepted', `status ${status}, expected 400`);
} catch (error) {
    fail('impossible date probe', error.message);
}

try {
    const { status, json, headers } = await getAvailability(`?date=${FUTURE}`);
    if (status !== 200) {
        fail('valid date rejected', `status ${status}`);
    } else if (!json || !Array.isArray(json.bookedSlots)) {
        fail('response shape', 'expected { bookedSlots: string[] }');
    } else {
        pass('valid date returns a slot list', `${json.bookedSlots.length} taken`);
        const cache = headers.get('cache-control') ?? '';
        cache.includes('no-store')
            ? pass('availability is not cacheable', cache)
            : note(
                  'availability has no Cache-Control: no-store',
                  'a cached list keeps offering a slot that is already gone'
              );
    }
} catch (error) {
    fail('valid date probe', error.message);
}

// --- request validation, read-only on any route ----------------------------

console.log('\n--- request validation ---');

try {
    const { status } = await postBooking({});
    status === 400
        ? pass('empty payload refused', '400')
        : fail('empty payload', `status ${status}, expected 400`);
} catch (error) {
    fail('empty payload probe', error.message);
}

try {
    const { status } = await postBooking('{"first_name":');
    status === 400
        ? pass('malformed JSON refused', '400')
        : fail('malformed JSON', `status ${status}, expected 400`);
} catch (error) {
    fail('malformed JSON probe', error.message);
}

// --- checks that only pass on a patched route ------------------------------

console.log('\n--- slot, date and origin rules (need PROBE_ROUTE_PATCHED=1) ---');

if (!ROUTE_PATCHED) {
    skip('off-grid time refused', 'an unpatched route accepts it and books the slot');
    skip('past date refused', 'an unpatched route accepts it and books the slot');
    skip('foreign Origin refused', 'an unpatched route has no origin check and will book');
    skip('missing Origin refused', 'same');
} else {
    try {
        const { status, json } = await postBooking(bookingBody({ time: '03:00 AM' }));
        status === 400
            ? pass('off-grid time refused', `400 ${json?.error ?? ''}`.trim())
            : fail('off-grid time accepted', `status ${status}, expected 400`);
    } catch (error) {
        fail('off-grid time probe', error.message);
    }

    try {
        const { status, json } = await postBooking(bookingBody({ date: PAST }));
        status === 400
            ? pass('past date refused', `400 ${json?.error ?? ''}`.trim())
            : fail('past date accepted', `status ${status}, expected 400`);
    } catch (error) {
        fail('past date probe', error.message);
    }

    try {
        const { status, json } = await postBooking(bookingBody(), { Origin: 'https://evil.example' });
        status === 403
            ? pass('foreign Origin refused', `403 ${json?.error ?? ''}`.trim())
            : fail('foreign Origin accepted', `status ${status}, expected 403`);
    } catch (error) {
        fail('foreign Origin probe', error.message);
    }

    try {
        const res = await fetch(`${BASE}/api/booking`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(bookingBody()),
        });
        if (res.status === 403) {
            pass('missing Origin refused', '403');
        } else {
            note(
                'missing Origin not refused',
                `status ${res.status}. Correct in development, a hole in production. Re-run against next start.`
            );
        }
    } catch (error) {
        fail('missing Origin probe', error.message);
    }
}

// --- one real booking ------------------------------------------------------

console.log('\n--- end to end (need PROBE_ALLOW_WRITES=1) ---');

if (!ALLOW_WRITES) {
    skip('a booking is accepted end to end', 'creates a row and sends two emails');
} else {
    try {
        const { status, json } = await postBooking(bookingBody());
        if (status !== 200 && status !== 201) {
            fail('booking accepted', `status ${status} ${json?.error ?? ''}`.trim());
        } else if (!json?.success) {
            fail('booking response', 'expected { success: true }');
        } else {
            pass('booking accepted', `status ${status}, id ${json.id ?? 'unknown'}`);
            note('clean up', `delete from booking_requests where email = '${PROBE_EMAIL}';`);
        }
    } catch (error) {
        fail('end to end probe', error.message);
    }

    // The second submission of the same slot must lose. This is the unique index
    // doing its job, and it is the one check that proves double booking is
    // actually impossible rather than merely unlikely.
    try {
        const { status, json } = await postBooking(bookingBody());
        status === 409
            ? pass('the same slot cannot be booked twice', `409 ${json?.error ?? ''}`.trim())
            : fail('double booking', `status ${status}, expected 409`);
    } catch (error) {
        fail('double booking probe', error.message);
    }
}

// --- summary ---------------------------------------------------------------

console.log('');
if (failures === 0) {
    console.log(`all checks passed${skipped ? ` (${skipped} skipped)` : ''}`);
    process.exitCode = 0;
} else {
    console.log(`${failures} check(s) failed${skipped ? `, ${skipped} skipped` : ''}`);
    process.exitCode = 1;
}

// Do not call process.exit() here. fetch keeps sockets open, and exiting with
// them still registered trips a libuv assertion on Windows, which turns a pass
// into a crash with a non-zero code. Setting exitCode and letting Node drain
// gives the same result on every platform.
