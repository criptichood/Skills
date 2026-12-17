// Closes registry rows that can never be live again.
//   node scripts/close-stale-voice-sessions.mjs
//
// Development helper. Smoke tests and hard-killed tabs leave rows open; they
// stop counting toward the cap once the liveness window passes, but they make
// `active` numbers confusing while debugging. This marks every open row whose
// token has already expired as closed.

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

const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
});

const nowIso = new Date().toISOString();

const { data, error } = await admin
    .from('voice_sessions')
    .update({ closed_at: nowIso })
    .is('closed_at', null)
    .lt('expires_at', nowIso)
    .select('session_id');

if (error) {
    console.error('cleanup failed:', error.message);
    process.exit(1);
}

console.log(`closed ${data?.length ?? 0} expired session row(s)`);

const { data: stillOpen } = await admin
    .from('voice_sessions')
    .select('session_id, ip_hash, expires_at')
    .is('closed_at', null);

console.log(`rows still marked open: ${stillOpen?.length ?? 0}`);
for (const row of stillOpen ?? []) {
    console.log(`  ${row.ip_hash.slice(0, 12)}  expires ${row.expires_at}`);
}
