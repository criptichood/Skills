// Proves that a sensitive endpoint rejects callers from the wrong origin.
//   node scripts/probe-origin.mjs
//
// Dependency-free. Three requests:
//   1. a foreign Origin          -> must be refused
//   2. a cross-site Sec-Fetch-Site -> must be refused
//   3. the allowed Origin        -> must be accepted
//
// Request 3 is the only one that does real work, so this costs one call against
// whatever endpoint you point it at.
//
// Env:
//   VERIFY_BASE_URL   default http://localhost:3000
//   VERIFY_ENDPOINT   default /api/live/token
//   VERIFY_ORIGIN     the origin that should be allowed, default the base url
//   VERIFY_BODY       JSON body to send, default {}

const BASE = (process.env.VERIFY_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const ENDPOINT = process.env.VERIFY_ENDPOINT || '/api/live/token';
const ALLOWED = process.env.VERIFY_ORIGIN || BASE;
const BODY = process.env.VERIFY_BODY || '{}';

let failures = 0;
const pass = (label, detail = '') => console.log(`PASS  ${label}${detail ? `  ${detail}` : ''}`);
const fail = (label, detail = '') => {
    failures++;
    console.log(`FAIL  ${label}${detail ? `  ${detail}` : ''}`);
};

async function post(headers) {
    const res = await fetch(`${BASE}${ENDPOINT}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: BODY,
    });
    let json = null;
    try {
        json = await res.json();
    } catch {
        // Some refusals return an empty body. That is fine.
    }
    return { status: res.status, json };
}

console.log(`endpoint: ${BASE}${ENDPOINT}`);
console.log(`allowed origin: ${ALLOWED}\n`);

// 1. Foreign origin.
try {
    const { status, json } = await post({ Origin: 'https://evil.example' });
    status === 403
        ? pass('foreign Origin refused', `403 ${json?.error ?? ''}`.trim())
        : fail('foreign Origin accepted', `status ${status}, expected 403`);
} catch (error) {
    fail('foreign Origin probe', error.message);
}

// 2. Cross-site fetch. Browsers set this header and scripts cannot forge it, so
//    it must be refused even when the Origin header looks acceptable.
try {
    const { status, json } = await post({ Origin: ALLOWED, 'Sec-Fetch-Site': 'cross-site' });
    status === 403
        ? pass('cross-site Sec-Fetch-Site refused', `403 ${json?.error ?? ''}`.trim())
        : fail('cross-site Sec-Fetch-Site accepted', `status ${status}, expected 403`);
} catch (error) {
    fail('cross-site probe', error.message);
}

// 3. The real origin. Any status except a 403 proves the gate opens; a 500 means
//    the endpoint ran and failed for an unrelated reason.
try {
    const { status, json } = await post({ Origin: ALLOWED });
    status === 403
        ? fail('allowed Origin was refused', `${json?.error ?? ''}`.trim())
        : pass('allowed Origin accepted', `status ${status}`);
} catch (error) {
    fail('allowed Origin probe', error.message);
}

// 4. Missing Origin. Only meaningful in production, where the check must refuse.
try {
    const { status, json } = await post({});
    if (status === 403) {
        pass('missing Origin refused', `${json?.error ?? ''}`.trim());
    } else {
        console.log(
            `NOTE  missing Origin accepted (status ${status}). ` +
                'Correct in development, a hole in production. Re-run with NODE_ENV=production.'
        );
    }
} catch (error) {
    fail('missing Origin probe', error.message);
}

console.log('');
if (failures === 0) {
    console.log('all checks passed');
    process.exitCode = 0;
} else {
    console.log(`${failures} check(s) failed`);
    process.exitCode = 1;
}

// Do NOT call process.exit() here. fetch keeps sockets open, and exiting with
// them still registered trips a libuv assertion on Windows, which turns a pass
// into a crash with a non-zero code. Setting exitCode and letting Node drain
// gives the same result on every platform.
