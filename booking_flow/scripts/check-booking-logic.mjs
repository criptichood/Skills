// Checks the date, slot and timezone helpers, the part of the booking flow that
// fails silently.
//
//   node scripts/check-booking-logic.mjs
//
// These helpers are TypeScript, so this script compiles them with the project's
// own tsc into a temp directory and then requires the output. No extra
// dependency, and the code under test is the real file, not a copy.
//
// Run it twice: once as you are, once with a positive UTC offset, which is the
// case the original date bug broke.
//
//   PowerShell:  $env:TZ='Asia/Tokyo'; node scripts/check-booking-logic.mjs
//   bash:        TZ=Asia/Tokyo node scripts/check-booking-logic.mjs

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const scriptDir = dirname(fileURLToPath(import.meta.url));

let failures = 0;

function check(label, actual, expected) {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    if (ok) {
        console.log(`PASS  ${label}`);
    } else {
        failures++;
        console.log(`FAIL  ${label}\n        expected ${JSON.stringify(expected)}\n        received ${JSON.stringify(actual)}`);
    }
}

function checkTrue(label, actual) {
    check(label, Boolean(actual), true);
}

// ---------------------------------------------------------------------------
// Locate the helpers. Two layouts are supported: copied into a project (the
// normal case) and run from inside the skill folder.
// ---------------------------------------------------------------------------

const candidates = [
    {
        root: process.cwd(),
        slots: resolve(process.cwd(), 'lib/booking/slots.ts'),
        calendar: resolve(process.cwd(), 'lib/booking/calendar-link.ts'),
        zones: resolve(process.cwd(), 'utils/timezones.ts'),
    },
    {
        // Run from inside the skill folder, before copying anything.
        root: resolve(scriptDir, '../templates'),
        slots: resolve(scriptDir, '../templates/lib/booking/slots.ts'),
        calendar: resolve(scriptDir, '../templates/lib/booking/calendar-link.ts'),
        zones: resolve(scriptDir, '../templates/utils/timezones.ts'),
    },
];

const layout = candidates.find((option) => existsSync(option.slots) && existsSync(option.zones));
if (!layout) {
    console.error(
        'Cannot find lib/booking/slots.ts or utils/timezones.ts.\n' +
            'Run this from the project root after copying templates/ over it.'
    );
    process.exitCode = 1;
} else {
    run(layout);
}

function run(files) {
    const outDir = mkdtempSync(join(tmpdir(), 'booking-logic-'));
    const rootDir = files.root;

    // Resolve tsc from the project, not from this script's folder, and run it
    // through the current node binary. Spawning `npx.cmd` directly is blocked on
    // recent Node versions (CVE-2024-27980) and fails with a bare EINVAL.
    const projectRequire = createRequire(join(process.cwd(), 'package.json'));
    let tscBin;
    try {
        tscBin = projectRequire.resolve('typescript/bin/tsc');
    } catch {
        console.error(
            `Cannot find typescript in ${process.cwd()}.\n` +
                'Run this with the project root as the working directory.'
        );
        process.exitCode = 1;
        return;
    }

    try {
        execFileSync(
            process.execPath,
            [
                tscBin,
                files.slots,
                files.calendar,
                files.zones,
                '--outDir',
                outDir,
                '--rootDir',
                rootDir,
                '--module',
                'commonjs',
                '--target',
                'es2022',
                '--moduleResolution',
                'node',
                '--skipLibCheck',
                '--strict',
            ],
            { stdio: 'pipe', cwd: process.cwd() }
        );
    } catch (error) {
        console.error('tsc could not compile the helpers:\n');
        console.error(
            String(error.stdout ?? '') + String(error.stderr ?? '') || String(error.message ?? error)
        );
        process.exitCode = 1;
        rmSync(outDir, { recursive: true, force: true });
        return;
    }

    const load = (source) => {
        const compiled = join(outDir, relative(rootDir, resolve(source)).replace(/\.ts$/, '.js'));
        return require(compiled);
    };

    const slots = load(files.slots);
    const calendar = load(files.calendar);
    const zones = load(files.zones);

    const localOffset = -new Date().getTimezoneOffset();
    console.log(`local UTC offset: ${localOffset >= 0 ? '+' : ''}${localOffset} minutes`);
    if (localOffset <= 0) {
        console.log(
            'NOTE  this machine is at or west of UTC, where a UTC-based date bug is invisible.\n' +
                '      Re-run with TZ=Asia/Tokyo to prove the helper is not using toISOString().\n'
        );
    } else {
        console.log('');
    }

    // --- date keys ---------------------------------------------------------

    console.log('--- date keys ---');
    check('toDateKey keeps the local day', slots.toDateKey(new Date(2026, 10, 12)), '2026-11-12');
    check('toDateKey pads month and day', slots.toDateKey(new Date(2026, 0, 5)), '2026-01-05');
    check('toDateKey on the last day of the year', slots.toDateKey(new Date(2026, 11, 31)), '2026-12-31');
    check('toDateKey round-trips through parseDateKey', slots.toDateKey(slots.parseDateKey('2027-02-28')), '2027-02-28');
    check('isRealDateKey accepts a real date', slots.isRealDateKey('2026-11-12'), true);
    check('isRealDateKey rejects February 31', slots.isRealDateKey('2026-02-31'), false);
    check('isRealDateKey rejects month 13', slots.isRealDateKey('2026-13-01'), false);
    check('isRealDateKey rejects a short string', slots.isRealDateKey('2026-1-1'), false);
    check('compareDateKeys orders dates', slots.compareDateKeys('2026-11-12', '2026-11-13'), -1);
    check('compareDateKeys handles equality', slots.compareDateKeys('2026-11-12', '2026-11-12'), 0);

    // --- slot parsing ------------------------------------------------------

    console.log('\n--- slot parsing ---');
    check('12:00 PM is noon', slots.slotToParts('12:00 PM'), { hours: 12, minutes: 0 });
    check('12:30 AM is half past midnight', slots.slotToParts('12:30 AM'), { hours: 0, minutes: 30 });
    check('01:30 PM is 13:30', slots.slotToParts('01:30 PM'), { hours: 13, minutes: 30 });
    check('09:00 AM is 09:00', slots.slotToParts('09:00 AM'), { hours: 9, minutes: 0 });
    check('slotToMinutes', slots.slotToMinutes('01:30 PM'), 810);
    check('isSlot accepts a grid slot', slots.isSlot('02:00 PM'), true);
    check('isSlot rejects an off-grid time', slots.isSlot('03:00 AM'), false);
    check('isSlot rejects a word', slots.isSlot('whenever'), false);

    // --- past slots --------------------------------------------------------

    console.log('\n--- past slots (judged in the booking timezone) ---');
    // 15:00 UTC on 2026-11-12 is 10:00 in New York.
    const now = new Date('2026-11-12T15:00:00Z');
    check('earlier today is past', slots.isPastSlot('2026-11-12', '09:30 AM', 'America/New_York', now), true);
    check('the current minute counts as past', slots.isPastSlot('2026-11-12', '10:00 AM', 'America/New_York', now), true);
    check('later today is not past', slots.isPastSlot('2026-11-12', '10:30 AM', 'America/New_York', now), false);
    check('tomorrow is not past', slots.isPastSlot('2026-11-13', '09:00 AM', 'America/New_York', now), false);
    check('yesterday is past', slots.isPastSlot('2026-11-11', '04:30 PM', 'America/New_York', now), true);
    // The same instant is 16:00 in Berlin, so a 15:30 slot there is already gone.
    check('the same instant is later in Berlin', slots.isPastSlot('2026-11-12', '03:30 PM', 'Europe/Berlin', now), true);

    console.log('\n--- selectable slots ---');
    const selectable = slots.selectableSlots('2026-11-13', 'America/New_York', ['10:00 AM'], now);
    checkTrue('a booked slot is removed', !selectable.includes('10:00 AM'));
    check('one slot removed from the grid', selectable.length, slots.SLOT_GRID.length - 1);
    check(
        'every remaining slot is on the grid',
        selectable.every((slot) => slots.SLOT_GRID.includes(slot)),
        true
    );

    // --- offsets -----------------------------------------------------------

    console.log('\n--- timezone offsets ---');
    const summer = new Date('2026-07-01T12:00:00Z');
    const winter = new Date('2026-01-15T12:00:00Z');
    check('New York in July is UTC-4', zones.formatOffset('America/New_York', summer), 'UTC-4');
    check('New York in January is UTC-5', zones.formatOffset('America/New_York', winter), 'UTC-5');
    check('Kolkata is UTC+5:30', zones.formatOffset('Asia/Kolkata', winter), 'UTC+5:30');
    check('UTC has no offset suffix', zones.formatOffset('UTC', winter), 'UTC');
    check('isValidTimezone accepts an IANA zone', zones.isValidTimezone('America/Chicago'), true);
    check('isValidTimezone rejects a made up zone', zones.isValidTimezone('Mars/Olympus'), false);
    check('isValidTimezone rejects an empty string', zones.isValidTimezone(''), false);
    checkTrue(
        'every listed zone is valid',
        zones.COMMON_TIMEZONES.every((option) => zones.isValidTimezone(option.value))
    );
    checkTrue(
        'labels carry a live offset',
        zones.timezoneOptions(winter).every((option) => option.label.includes('UTC'))
    );

    // --- calendar link -----------------------------------------------------

    console.log('\n--- calendar link ---');
    const url = calendar.buildGoogleCalendarUrl({
        dateKey: '2026-11-12',
        slot: '01:30 PM',
        timeZone: 'America/New_York',
        title: 'Discovery call',
    });

    checkTrue('uses the template endpoint', url.startsWith('https://calendar.google.com/calendar/render?'));
    checkTrue('starts at 13:30 and ends at 14:15', url.includes('20261112T133000%2F20261112T141500'));
    checkTrue('carries the timezone', url.includes('ctz=America%2FNew_York'));
    checkTrue('carries the title', url.includes('text=Discovery+call'));
    checkTrue('has no trailing Z on the dates', !/dates=[^&]*Z/.test(url));

    const crossMidnight = calendar.buildGoogleCalendarUrl({
        dateKey: '2026-11-12',
        slot: '11:30 PM',
        timeZone: 'UTC',
        title: 'Late call',
    });
    checkTrue('an event crossing midnight rolls the end date', crossMidnight.includes('20261113T001500'));

    // --- summary -----------------------------------------------------------

    console.log('');
    if (failures === 0) {
        console.log('all checks passed');
        process.exitCode = 0;
    } else {
        console.log(`${failures} check(s) failed`);
        process.exitCode = 1;
    }

    rmSync(outDir, { recursive: true, force: true });
}
