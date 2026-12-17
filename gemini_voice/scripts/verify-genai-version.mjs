// Negative control for the @google/genai 3.x API version pin.
//   node scripts/verify-genai-version.mjs
// Proves the pin is load-bearing: 3.x defaults to v1, ephemeral tokens are
// v1beta-only, so an unpinned client fails token creation with a bare 404.

import { readFileSync } from 'node:fs';
import { load } from './_deps.mjs';

const { GoogleGenAI } = load('@google/genai');

const key = readFileSync('.env.local', 'utf8')
    .split(/\r?\n/)
    .find((line) => line.startsWith('GEMINI_API_KEY='))
    .split('=')
    .slice(1)
    .join('=')
    .trim()
    .replace(/^["']|["']$/g, '');

if (!key) {
    console.error('GEMINI_API_KEY not found in .env.local');
    process.exit(1);
}

const config = {
    config: {
        uses: 1,
        expireTime: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    },
};

const cases = [
    ['unpinned (3.x default v1)', {}, false],
    ['pinned v1beta', { apiVersion: 'v1beta' }, true],
];

let failed = 0;
for (const [label, options, shouldSucceed] of cases) {
    const ai = new GoogleGenAI({ apiKey: key, ...options });
    let succeeded = false;
    let detail = '';
    try {
        const token = await ai.authTokens.create(config);
        succeeded = true;
        detail = String(token.name).slice(0, 46);
    } catch (error) {
        detail = String(error.message).replace(/\s+/g, ' ').slice(0, 90);
    }

    const ok = succeeded === shouldSucceed;
    if (!ok) failed += 1;
    console.log(
        `${label.padEnd(28)} ${succeeded ? 'OK  ' : 'FAIL'}  expected ${shouldSucceed ? 'OK  ' : 'FAIL'}  ${ok ? 'pass' : 'UNEXPECTED'}  ${detail}`
    );
}

console.log(`\n${cases.length - failed}/${cases.length} behaved as expected`);
// Set exitCode rather than calling process.exit(): on Windows, process.exit()
// can race the SDK's still-closing sockets and trip a libuv assertion.
process.exitCode = failed === 0 ? 0 : 1;
