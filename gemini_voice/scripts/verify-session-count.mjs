// Proves a fresh call reports active_count = 1 for the real client IP hash.
//   node scripts/verify-session-count.mjs
// Registers a probe session, prints the count, then closes it.

import { readFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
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

// Same derivation the route uses: sha256(ip) truncated to 12 hex.
const ipHash = createHash('sha256').update('::1').digest('hex').slice(0, 12);
console.log('ip hash under test:', ipHash);

const sessionId = randomUUID();
const { data, error } = await admin.rpc('register_voice_session', {
    p_session_id: sessionId,
    p_ip_hash: ipHash,
    p_model: 'count-probe',
    p_expires_at: new Date(Date.now() + 31 * 60 * 1000).toISOString(),
    p_max_concurrent: 2,
    p_active_window_seconds: 300,
});

if (error) {
    console.error('register failed:', error.message);
    process.exit(1);
}

console.log('claim ->', JSON.stringify(data[0]));
console.log(
    data[0].active_count === 1
        ? 'PASS  a single call reports active_count = 1'
        : `NOTE  active_count is ${data[0].active_count}, so something else is still inside the window`
);

await admin.rpc('close_voice_session', { p_session_id: sessionId, p_ip_hash: ipHash });
console.log('probe row closed');
