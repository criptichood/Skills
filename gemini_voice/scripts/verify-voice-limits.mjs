// One-off verification of the live-voice migration. Run with:
//   node scripts/verify-voice-limits.mjs
// Reads .env.local, calls the RPCs directly, and prints what came back.
//
// Note: consume_voice_quota always increments the shared 'live:global:24h'
// bucket, so each run spends a few units of the real daily ceiling. That is
// fine at 3 units against a default of 2000, but do not loop it.

import { readFileSync } from 'node:fs';
import { load } from './_deps.mjs';

const { createClient } = load('@supabase/supabase-js');

const env = Object.fromEntries(
    readFileSync('.env.local', 'utf8')
        .split(/\r?\n/)
        .filter((line) => line && !line.startsWith('#') && line.includes('='))
        .map((line) => {
            const at = line.indexOf('=');
            return [line.slice(0, at).trim(), line.slice(at + 1).trim().replace(/^["']|["']$/g, '')];
        })
);

const admin = createClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
);

const ipHash = 'verify' + Math.random().toString(16).slice(2, 8);

console.log('--- consume_voice_quota: 3 allowed then denied ---');
for (let i = 1; i <= 4; i++) {
    const { data, error } = await admin.rpc('consume_voice_quota', {
        p_ip_hash: ipHash,
        p_10m_limit: 3,
        p_10m_window_seconds: 600,
        p_1h_limit: 10,
        p_1h_window_seconds: 3600,
        p_daily_limit: 100,
        p_daily_window_seconds: 86400,
    });
    if (error) {
        console.log(`  attempt ${i} ERROR: ${error.message}`);
        break;
    }
    const row = data[0];
    console.log(
        `  attempt ${i}: allowed=${row.allowed} denied_by=${row.denied_by} ` +
        `retry=${row.retry_after_seconds} remaining=${row.remaining_10m}/${row.remaining_1h}/${row.remaining_daily}`
    );
}

console.log('--- register_voice_session: active window ---');
const mk = () => crypto.randomUUID();
const reg = async (id, windowSeconds) => {
    const { data, error } = await admin.rpc('register_voice_session', {
        p_session_id: id,
        p_ip_hash: ipHash,
        p_model: 'verify-model',
        p_expires_at: new Date(Date.now() + 31 * 60 * 1000).toISOString(),
        p_max_concurrent: 1,
        p_active_window_seconds: windowSeconds,
    });
    if (error) return { error: error.message };
    return data[0];
};

const s1 = mk();
console.log('  first claim  ->', JSON.stringify(await reg(s1, 300)));
const s2 = mk();
console.log('  second claim ->', JSON.stringify(await reg(s2, 300)));
console.log('  same claim, window=0s (stale) ->', JSON.stringify(await reg(mk(), 1)));
console.log('  expired at now -> expect admitted after 2s');
await new Promise((r) => setTimeout(r, 2100));
console.log('  after wait   ->', JSON.stringify(await reg(mk(), 1)));

console.log('--- close_voice_session frees the slot ---');
// Fresh client so nothing from the previous block is still open.
const closeHash = ipHash + 'c';
const regClose = async (id) => {
    const { data, error } = await admin.rpc('register_voice_session', {
        p_session_id: id,
        p_ip_hash: closeHash,
        p_model: 'verify-model',
        p_expires_at: new Date(Date.now() + 31 * 60 * 1000).toISOString(),
        p_max_concurrent: 1,
        p_active_window_seconds: 300,
    });
    return error ? { error: error.message } : data[0];
};

const c1 = mk();
console.log('  claim 1        ->', JSON.stringify(await regClose(c1)));
console.log('  claim 2 (cap)  ->', JSON.stringify(await regClose(mk())));
const { data: closed, error: closeErr } = await admin.rpc('close_voice_session', {
    p_session_id: c1,
    p_ip_hash: closeHash,
});
console.log('  close          ->', closeErr ? closeErr.message : JSON.stringify(closed));
console.log('  claim 3 (free) ->', JSON.stringify(await regClose(mk())));
console.log('  close, wrong ip hash ->', JSON.stringify(
    (await admin.rpc('close_voice_session', { p_session_id: c1, p_ip_hash: 'wrong' })).data
));

console.log('--- cleanup ---');
await admin.from('rate_limit_counters').delete().like('bucket', `live:${ipHash}:%`);
await admin.from('voice_sessions').delete().eq('ip_hash', ipHash);
await admin.from('voice_sessions').delete().eq('ip_hash', closeHash);
console.log('  removed test rows');

