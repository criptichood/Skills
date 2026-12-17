// End-to-end Live API check on the installed @google/genai.
//   node scripts/verify-live-session.mjs
// Requires the app running (default http://localhost:3100).
//
// Mints an ephemeral token through the real route, opens a Live session with it
// exactly as the browser does, sends one text turn, and reports whether the
// model responded. This is the part tsc and next build cannot cover.

import { readFileSync } from 'node:fs';
import { load } from './_deps.mjs';

const { GoogleGenAI, Modality } = load('@google/genai');

const BASE = process.env.VERIFY_BASE_URL || 'http://localhost:3100';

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

console.log(`--- minting token via ${BASE}/api/live/token ---`);
const res = await fetch(`${BASE}/api/live/token`, {
    method: 'POST',
    headers: { Origin: BASE, 'Sec-Fetch-Site': 'same-origin' },
});
const body = await res.json();
console.log(`  HTTP ${res.status}  model ${body.model || 'n/a'}`);

if (res.status !== 200 || !body.token) {
    console.error('  token mint failed:', JSON.stringify(body).slice(0, 160));
    process.exit(1);
}

const ai = new GoogleGenAI({
    apiKey: body.token,
    httpOptions: { apiVersion: 'v1beta' },
});

let opened = false;
let gotServerContent = false;
let transcript = '';
let audioChunks = 0;
let audioBytes = 0;
let audioMime = '';

const session = await ai.live.connect({
    model: body.model,
    config: { responseModalities: [Modality.AUDIO] },
    callbacks: {
        onopen: () => {
            opened = true;
            console.log('  websocket open');
        },
        onmessage: (message) => {
            const parts = message.serverContent?.modelTurn?.parts || [];
            for (const part of parts) {
                if (part.text) transcript += part.text;
                if (part.inlineData?.data) {
                    audioChunks += 1;
                    audioBytes += part.inlineData.data.length;
                    audioMime = part.inlineData.mimeType || audioMime;
                }
            }
            if (message.serverContent) gotServerContent = true;
            if (message.serverContent?.turnComplete) {
                console.log('  turn complete');
            }
        },
        onerror: (error) => console.log('  onerror:', String(error?.message || error).slice(0, 120)),
        onclose: (event) => console.log(`  onclose: code=${event?.code} reason=${event?.reason || ''}`),
    },
});

// Same ordering the browser now uses: greet only after connect() resolves.
console.log('--- sending the greeting turn (post-connect, as the browser does) ---');
session.sendClientContent({
    turns: [{ role: 'user', parts: [{ text: 'Begin the call now with your greeting.' }] }],
    turnComplete: true,
});

const deadline = Date.now() + 25000;
while (Date.now() < deadline && audioChunks === 0) {
    await new Promise((resolve) => setTimeout(resolve, 250));
}

console.log('--- result ---');
console.log('  opened            ', opened);
console.log('  got serverContent ', gotServerContent);
console.log('  audio chunks      ', audioChunks);
console.log('  audio bytes(b64)  ', audioBytes);
console.log('  audio mimeType    ', audioMime || 'n/a');
console.log('  text transcript   ', JSON.stringify(transcript.slice(0, 80)));

session.close();

const ok = opened && gotServerContent && audioChunks > 0;
console.log(
    ok
        ? '\nPASS  live session opened and returned audio'
        : '\nFAIL  live session did not return audio'
);
process.exitCode = ok ? 0 : 1;
