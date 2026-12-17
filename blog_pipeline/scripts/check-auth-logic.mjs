// Checks the admin key helper against the cases that matter.
//
//   node scripts/check-auth-logic.mjs
//
// The helper is TypeScript, so this compiles it with the project's own tsc into a
// temp directory and requires the output. No extra dependency, and the code under
// test is the real file.
//
// Every case here is a request the publish endpoint could receive. The one that
// matters most is the third: with BLOG_ADMIN_KEY unset, the original one-line
// check compared the header against the string 'Bearer undefined' and returned
// true, so a build without the secret was an open publishing endpoint.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const scriptDir = dirname(fileURLToPath(import.meta.url));

let failures = 0;

function check(label, actual, expected) {
    if (JSON.stringify(actual) === JSON.stringify(expected)) {
        console.log(`PASS  ${label}`);
        return;
    }
    failures++;
    console.log(`FAIL  ${label}\n        expected ${JSON.stringify(expected)}\n        received ${JSON.stringify(actual)}`);
}

// ---------------------------------------------------------------------------
// Locate the helper. Copied into a project (the normal case) or run from inside
// the skill folder.
// ---------------------------------------------------------------------------

const candidates = [
    resolve(process.cwd(), 'lib/blog/auth.ts'),
    resolve(scriptDir, '../templates/lib/blog/auth.ts'),
];

const helperPath = candidates.find((candidate) => existsSync(candidate));

if (!helperPath) {
    console.error(
        'Cannot find lib/blog/auth.ts.\n' +
            'Run this from the project root after copying templates/ over it.'
    );
    process.exitCode = 1;
} else {
    run(helperPath);
}

function run(source) {
    const outDir = mkdtempSync(join(tmpdir(), 'blog-auth-'));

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

    const rootDir = source.includes('templates') ? resolve(scriptDir, '../templates') : process.cwd();

    try {
        execFileSync(
            process.execPath,
            [
                tscBin,
                source,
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
        console.error('tsc could not compile the helper:\n');
        console.error(
            String(error.stdout ?? '') + String(error.stderr ?? '') || String(error.message ?? error)
        );
        process.exitCode = 1;
        rmSync(outDir, { recursive: true, force: true });
        return;
    }

    const compiled = join(outDir, relative(rootDir, source).replace(/\.ts$/, '.js'));
    const { checkAdminKey, isBodyTooLarge, MAX_BODY_BYTES } = require(compiled);

    const request = (headers = {}) => new Request('https://example.com/api/blog/publish', { method: 'POST', headers });
    const bearer = (value) => ({ authorization: `Bearer ${value}` });

    const GOOD_KEY = 'a'.repeat(48);

    // --- fail closed when the secret is missing ----------------------------

    console.log('--- fail closed ---');

    delete process.env.BLOG_ADMIN_KEY;
    check('unset key rejects a real-looking token', checkAdminKey(request(bearer(GOOD_KEY))).ok, false);
    check('unset key rejects the string "undefined"', checkAdminKey(request(bearer('undefined'))).ok, false);
    check('unset key rejects an empty header', checkAdminKey(request({ authorization: '' })).ok, false);

    process.env.BLOG_ADMIN_KEY = 'short';
    check('a stub key shorter than 24 chars rejects everything', checkAdminKey(request(bearer('short'))).ok, false);

    process.env.BLOG_ADMIN_KEY = '';
    check('an empty key rejects everything', checkAdminKey(request(bearer(''))).ok, false);

    // --- the happy path ----------------------------------------------------

    console.log('\n--- accept the right key ---');

    process.env.BLOG_ADMIN_KEY = GOOD_KEY;
    check('the exact key is accepted', checkAdminKey(request(bearer(GOOD_KEY))).ok, true);
    check('a surrounding space is tolerated', checkAdminKey(request(bearer(` ${GOOD_KEY} `))).ok, true);
    check('the header name is case-insensitive', checkAdminKey(request({ Authorization: `Bearer ${GOOD_KEY}` })).ok, true);

    // --- reject everything else -------------------------------------------

    console.log('\n--- reject the rest ---');

    check('no Authorization header', checkAdminKey(request()).ok, false);
    check('the string "undefined"', checkAdminKey(request(bearer('undefined'))).ok, false);
    check('a wrong key of the same length', checkAdminKey(request(bearer('b'.repeat(48)))).ok, false);
    check('a key that is one byte short', checkAdminKey(request(bearer('a'.repeat(47)))).ok, false);
    check('a key that is one byte long', checkAdminKey(request(bearer(`${GOOD_KEY}a`))).ok, false);
    check('a prefix of the real key', checkAdminKey(request(bearer('a'.repeat(24)))).ok, false);
    check('an empty bearer token', checkAdminKey(request({ authorization: 'Bearer ' })).ok, false);
    check('a bare token with no scheme', checkAdminKey(request({ authorization: GOOD_KEY })).ok, false);
    check('Basic instead of Bearer', checkAdminKey(request({ authorization: `Basic ${GOOD_KEY}` })).ok, false);
    check('a lowercase scheme', checkAdminKey(request({ authorization: `bearer ${GOOD_KEY}` })).ok, false);

    // --- body limit --------------------------------------------------------

    console.log('\n--- body limit ---');

    const sized = (bytes) => new Request('https://example.com/api/blog/publish', {
        method: 'POST',
        headers: { 'content-length': String(bytes) },
    });

    check('no content-length is not treated as oversized', isBodyTooLarge(new Request('https://example.com')), false);
    check('a small body passes', isBodyTooLarge(sized(1024)), false);
    check('exactly the limit passes', isBodyTooLarge(sized(MAX_BODY_BYTES)), false);
    check('one byte over the limit is refused', isBodyTooLarge(sized(MAX_BODY_BYTES + 1)), true);
    check('a 10 MB body is refused', isBodyTooLarge(sized(10_000_000)), true);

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
