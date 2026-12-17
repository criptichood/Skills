// Verifies that the anon key cannot reach tables it should not.
//   node scripts/verify-rls.mjs
//
// The anon key is the one shipped in the browser bundle, so it is the key an
// attacker already has. This script uses it the way an attacker would and
// asserts that every probe is refused.
//
// The table names below are from the project this was written in. To retarget
// it, change the three probe blocks: seed a row with the service role, then
// attempt to read, update and insert with the anon key.
//
// The single most important detail: seed a row first. "0 rows visible" cannot be
// distinguished from "the table is empty", and that ambiguity is exactly what
// hides an open policy.

import { load, readEnv } from './_deps.mjs';

const { createClient } = load('@supabase/supabase-js');

const env = readEnv();

const url = env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !anonKey || !serviceKey) {
    console.error('missing env: need URL, anon key and service role key');
    process.exit(1);
}

// This is the client an attacker has: it is the one in the browser bundle.
const anon = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
});
const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
});

const results = [];
function check(name, passed, detail) {
    results.push({ name, passed, detail });
    console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

console.log('--- anon key: downloads ---');
// Seed a row with the service role first. Without it, "0 rows visible" cannot
// be distinguished from "the table is empty", which is exactly the ambiguity
// that hides an open policy.
const probeSlug = `rls-probe-${Date.now()}`;
const probeToken = `rlsprobe${Date.now()}`;
const { data: seededMagnet, error: seedMagnetErr } = await admin
    .from('lead_magnets')
    .insert({ slug: probeSlug, title: 'RLS probe', file_path: '/guides/rls-probe.pdf' })
    .select('id')
    .single();

let seededDownload = null;
if (!seedMagnetErr && seededMagnet) {
    const { data } = await admin
        .from('downloads')
        .insert({
            lead_magnet_id: seededMagnet.id,
            token: probeToken,
            token_expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        })
        .select('id')
        .single();
    seededDownload = data;
}

if (!seededDownload) {
    console.log('  could not seed a probe row; skipping the downloads checks');
} else {
    const { data: visible, error: visibleErr } = await anon
        .from('downloads')
        .select('token')
        .eq('token', probeToken);
    const sawRow = Array.isArray(visible) && visible.length > 0;
    check(
        'anon cannot read downloads',
        !sawRow,
        visibleErr ? `denied: ${visibleErr.code ?? visibleErr.message}` : `visible rows: ${visible.length}`
    );
    check(
        'anon cannot read download tokens',
        !sawRow,
        sawRow ? 'TOKEN RETURNED' : 'no rows'
    );

    // A write probe, which also proves the policy is FOR ALL and not read-only.
    const { error: updateErr } = await anon
        .from('downloads')
        .update({ delivered_at: new Date().toISOString() })
        .eq('token', probeToken);
    const { data: afterUpdate } = await admin
        .from('downloads')
        .select('delivered_at')
        .eq('token', probeToken)
        .single();
    check(
        'anon cannot modify downloads',
        Boolean(updateErr) || afterUpdate?.delivered_at === null,
        updateErr ? `denied: ${updateErr.code ?? updateErr.message}` : 'UPDATE SUCCEEDED'
    );
}

console.log('--- anon key: subscribers ---');
const probeEmail = `rls-probe-${Date.now()}@example.invalid`;
const { error: insertErr } = await anon
    .from('subscribers')
    .insert({ email: probeEmail, source: 'rls-probe' });
check(
    'anon cannot insert subscribers',
    Boolean(insertErr),
    insertErr ? `denied: ${insertErr.code ?? insertErr.message}` : 'INSERT SUCCEEDED'
);

// Clean up regardless, using the service role.
const { error: cleanupErr } = await admin
    .from('subscribers')
    .delete()
    .eq('email', probeEmail);
if (cleanupErr) console.log(`  cleanup warning: ${cleanupErr.message}`);

console.log('--- intended access still works ---');
const { data: magnets, error: magnetErr } = await anon
    .from('lead_magnets')
    .select('slug')
    .limit(1);
check(
    'anon can still read lead_magnets (intended)',
    !magnetErr,
    magnetErr ? magnetErr.message : `${magnets?.length ?? 0} row(s)`
);

const { data: serviceRows, error: serviceErr } = await admin
    .from('downloads')
    .select('id')
    .limit(1);
check(
    'service role can still read downloads',
    !serviceErr,
    serviceErr ? serviceErr.message : `${serviceRows?.length ?? 0} row(s)`
);

console.log('--- cleanup ---');
if (seededDownload) {
    await admin.from('downloads').delete().eq('id', seededDownload.id);
}
if (seededMagnet) {
    await admin.from('lead_magnets').delete().eq('id', seededMagnet.id);
}
console.log('  removed probe rows');

const failed = results.filter((r) => !r.passed).length;
console.log(`\n${results.length - failed}/${results.length} passed`);

// Set exitCode rather than calling process.exit(). The Supabase client holds
// sockets open, and exiting with them registered trips a libuv assertion on
// Windows, turning a clean run into a crash code.
process.exitCode = failed === 0 ? 0 : 1;
