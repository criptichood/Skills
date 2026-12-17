// Checks that the security headers are actually being sent.
//   node scripts/verify-headers.mjs
//
// Dependency-free, uses global fetch. Run it against a production build or the
// deployed site. Development serves headers too, but HSTS and the CSP mode are
// only meaningful in production.
//
// Env:
//   VERIFY_BASE_URL   default http://localhost:3000

const BASE = (process.env.VERIFY_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');

let failures = 0;
const pass = (label, detail = '') => console.log(`PASS  ${label}${detail ? `  ${detail}` : ''}`);
const fail = (label, detail = '') => {
    failures++;
    console.log(`FAIL  ${label}${detail ? `  ${detail}` : ''}`);
};
const note = (label, detail = '') => console.log(`NOTE  ${label}${detail ? `  ${detail}` : ''}`);

console.log(`base url: ${BASE}\n`);

let res;
let html = '';
try {
    res = await fetch(`${BASE}/`, { redirect: 'follow' });
    html = await res.text();
} catch (error) {
    console.error(`could not reach ${BASE}: ${error.message}`);
    process.exit(1);
}

const h = (name) => res.headers.get(name);

console.log('--- transport and framing ---');
if (!res.ok) fail('GET /', `status ${res.status}`);

const isHttps = BASE.startsWith('https://');

h('strict-transport-security')
    ? pass('HSTS present', h('strict-transport-security'))
    : isHttps
        ? fail('HSTS missing', 'required on HTTPS')
        : note('HSTS missing', 'expected on plain HTTP, verify again on the deployed site');

h('x-frame-options') === 'DENY'
    ? pass('X-Frame-Options DENY')
    : fail('X-Frame-Options', `got ${h('x-frame-options') ?? 'nothing'}`);

h('x-content-type-options') === 'nosniff'
    ? pass('X-Content-Type-Options nosniff')
    : fail('X-Content-Type-Options', `got ${h('x-content-type-options') ?? 'nothing'}`);

h('referrer-policy')
    ? pass('Referrer-Policy', h('referrer-policy'))
    : fail('Referrer-Policy missing');

h('permissions-policy')
    ? pass('Permissions-Policy', h('permissions-policy'))
    : fail('Permissions-Policy missing');

console.log('\n--- content security policy ---');
const enforced = h('content-security-policy');
const reportOnly = h('content-security-policy-report-only');
const csp = enforced || reportOnly;

if (!csp) {
    fail('no CSP header', 'neither enforced nor report-only');
} else {
    if (enforced) note('CSP is enforcing', 'good, but validate the console on every page first');
    else pass('CSP present as report-only', 'rename the header when the console is clean');

    const required = ["default-src 'self'", "object-src 'none'", "frame-ancestors 'none'", "base-uri 'self'"];
    for (const directive of required) {
        csp.includes(directive)
            ? pass(`CSP contains ${directive}`)
            : fail(`CSP missing ${directive}`);
    }

    if (process.env.NODE_ENV === 'production' || isHttps) {
        csp.includes("'unsafe-eval'")
            ? fail("CSP allows 'unsafe-eval' in production", 'remove it')
            : pass("CSP has no 'unsafe-eval'");
    }

    if (csp.includes('*') && !csp.includes('https://*')) {
        note('CSP contains a bare wildcard', 'check it is intentional');
    }
}

console.log('\n--- secrets in the page ---');
const keyPattern = /AIza[0-9A-Za-z_-]{30,}/;
const serviceKeyPattern = /service_role/;

keyPattern.test(html)
    ? fail('a Google API key pattern appears in the HTML')
    : pass('no Google API key pattern in the HTML');

serviceKeyPattern.test(html)
    ? fail('the string "service_role" appears in the HTML', 'check what is serialising it')
    : pass('no service_role reference in the HTML');

const nextData = html.match(/__NEXT_DATA__[\s\S]{0,4000}/);
if (nextData && keyPattern.test(nextData[0])) {
    fail('key leaked through __NEXT_DATA__');
} else {
    pass('no key in the serialised page props');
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
