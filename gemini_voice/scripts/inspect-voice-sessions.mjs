// Shows what the concurrency registry currently believes.
//   node scripts/inspect-voice-sessions.mjs
// Read-only. Prints the open rows that count toward the per-IP cap.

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

const { data: rows, error } = await admin
    .from('voice_sessions')
    .select('session_id, ip_hash, model, created_at, expires_at, closed_at')
    .order('created_at', { ascending: false })
    .limit(20);

if (error) {
    console.error('query failed:', error.message);
    process.exit(1);
}

const now = Date.now();
const windowMs = 300000;

console.log('--- most recent 20 rows ---');
for (const row of rows) {
    const created = new Date(row.created_at).getTime();
    const ageSec = Math.round((now - created) / 1000);
    const counts =
        row.closed_at === null &&
        created > now - windowMs &&
        new Date(row.expires_at).getTime() > now;
    console.log(
        [
            counts ? 'COUNTS ' : 'ignored',
            `age ${String(ageSec).padStart(5)}s`,
            row.closed_at ? 'closed' : 'open  ',
            row.ip_hash.slice(0, 12),
            row.session_id,
        ].join('  ')
    );
}

const active = rows.filter(
    (row) =>
        row.closed_at === null &&
        new Date(row.created_at).getTime() > now - windowMs &&
        new Date(row.expires_at).getTime() > now
);

console.log(`\nrows counting toward the cap right now: ${active.length}`);
const byIp = new Map();
for (const row of active) {
    byIp.set(row.ip_hash, (byIp.get(row.ip_hash) || 0) + 1);
}
for (const [ip, count] of byIp) {
    console.log(`  ${ip.slice(0, 12)} -> ${count}`);
}
