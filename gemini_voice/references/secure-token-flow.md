# Secure token flow

## The vulnerability this replaces

The common failure looks like this:

```ts
// app/api/config/ai/route.ts  -- DO NOT SHIP THIS
export async function GET() {
    return NextResponse.json({ key: process.env.GEMINI_API_KEY });
}
```

and on the client:

```ts
const { key } = await (await fetch('/api/config/ai')).json();
const ai = new GoogleGenAI({ apiKey: key });
```

This is unauthenticated, cacheable, and trivially discoverable. The key is in
the browser's network tab, in any proxy log, and in the page's memory. Assume it
has been scraped the moment it ships.

A second, subtler failure in the same pattern: because the client builds the
`live.connect` config, **the browser also supplies the system instruction**. Even
after the key is fixed, a visitor can rewrite the agent's persona, tools and
model. Both problems are solved by the same change.

## Server-only configuration

Keep every value that defines the agent in a module that is never imported by a
client component.

```ts
// lib/ai/live-config.ts  -- server only
import { Modality, type LiveConnectConfig, type LiveConnectConstraints } from '@google/genai';
import { voiceToolDefinitions } from './tool-definitions';

export const LIVE_MODEL = 'models/gemini-2.5-flash-native-audio-latest';

/** How long the token may send/receive messages once a session opens. */
export const TOKEN_TTL_MS = 30 * 60 * 1000;

/** How long the client has to START a new session with the token. */
export const NEW_SESSION_TTL_MS = 60 * 1000;

/** Single use by default. Resuming an existing session does not consume a use. */
export const TOKEN_USES = 1;

export const VOICE_SYSTEM_INSTRUCTION = `You are the voice assistant for ...`;

export function buildLiveConnectConstraints(): LiveConnectConstraints {
    const config: LiveConnectConfig = {
        responseModalities: [Modality.AUDIO],
        systemInstruction: { parts: [{ text: VOICE_SYSTEM_INSTRUCTION }] },
        tools: [{ functionDeclarations: voiceToolDefinitions }] as LiveConnectConfig['tools'],
        sessionResumption: {},
    };

    return { model: LIVE_MODEL, config };
}
```

**Do not add `lockAdditionalFields`.** Google's docs show `lockAdditionalFields: []`
to mean "lock everything provided". In practice an empty array serialises to an
empty `field_mask` and the Live API rejects the setup with:

```
400 INVALID_ARGUMENT: field_mask is invalid for BidiGenerateContentSetup
```

Omitting the field entirely gives the documented behaviour: every field present
in `config` is locked for the token's lifetime.

## Minting the token

```ts
// app/api/live/token/route.ts
import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { GoogleGenAI } from '@google/genai';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
    // 1. Verify the caller (see below).
    // 2. Consume rate limits (see references/rate-limiting.md).
    // 3. Claim a concurrency slot (see references/database-logging.md).

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return fail(503, 'Voice service is not configured');

    const ai = new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });
    const now = Date.now();

    const token = await ai.authTokens.create({
        config: {
            uses: TOKEN_USES,
            expireTime: new Date(now + TOKEN_TTL_MS).toISOString(),
            newSessionExpireTime: new Date(now + NEW_SESSION_TTL_MS).toISOString(),
            liveConnectConstraints: buildLiveConnectConstraints(),
        },
    });

    return NextResponse.json(
        { token: token.name, model: LIVE_MODEL, sessionId: randomUUID() },
        { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' } }
    );
}
```

The returned `token.name` looks like `auth_tokens/<64 hex>`, length 76. It is not
a secret in the sense the API key is: it is single-use, model-locked and expires
in a minute. Leaking one costs an attacker at most one short session that cannot
change the prompt.

### Pin the API version on the server client

`apiVersion: 'v1beta'` is not optional and not cosmetic. `@google/genai` 3.0.0
changed the Gemini Developer API default from `v1beta` to `v1`
(`GOOGLE_AI_API_DEFAULT_VERSION`), and ephemeral tokens do not exist on `v1`:

```
POST /v1beta/auth_tokens  ->  200  {"name":"auth_tokens/..."}
POST /v1/auth_tokens      ->  404
```

The failure mode is nasty. The API returns a 404 with an **empty message**
(`{"error":{"message":"","code":404,"status":"Not Found"}}`), so the route looks
like a bad URL rather than a version problem. Pin it in two places:

```ts
new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });                    // server
new GoogleGenAI({ apiKey: token, httpOptions: { apiVersion: 'v1beta' } }); // browser
```

The same default bites the text chat route. `v1` rejects function calling
outright:

```
400 INVALID_ARGUMENT: Function calling is not enabled for api version v1.
```

So any `generateContent` call that passes `tools` (the `stage_contact_info` lead
capture tool) needs the pin too. Check every `new GoogleGenAI(...)` after an SDK
major bump, then run `scripts/verify-genai-version.mjs`, which asserts that an
unpinned client fails and a pinned one succeeds.

3.0.0 also raised the minimum Node to 22, so `engines.node` must be `>=22.0.0`.

### What each lifetime means

| Field | Meaning | Recommended |
| --- | --- | --- |
| `uses` | Sessions that may be opened | `1` |
| `newSessionExpireTime` | Deadline to *start* a session | 60s |
| `expireTime` | Deadline to *keep sending* messages | 30 min |

`newSessionExpireTime` is the practical backstop. Even if `uses` behaves
unexpectedly, a token cannot start a new session after a minute.

## Client connection

```ts
const res = await fetch('/api/live/token', {
    method: 'POST',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
});
const data = await res.json();
if (!res.ok || !data?.token) throw new Error(data?.error ?? 'Could not start session');

const ai = new GoogleGenAI({
    apiKey: data.token,
    httpOptions: { apiVersion: 'v1beta' },
});

const session = await ai.live.connect({
    model: 'models/gemini-2.5-flash-native-audio-latest',
    // Everything here is ignored by the API because the token locked it.
    config: { responseModalities: [Modality.AUDIO] },
    callbacks: { /* ... */ },
});
```

The SDK prints:

```
Warning: The SDK's ephemeral token support is in v1alpha only.
```

This warning is stale. Both `v1beta` and `v1alpha` open successfully with
`auth_tokens/...`. Pin `v1beta` and ignore it.

### Never send from `onopen`

`onopen` fires **before** `connect()` resolves, so the session object does not
exist yet. This looks like it works and then fails under load:

```ts
// BROKEN. Throws "Cannot access 'session' before initialization".
const session = await ai.live.connect({
    // ...
    callbacks: {
        onopen: () => {
            setTimeout(() => {
                session.sendClientContent({ /* greeting */ });
            }, 500);
        },
    },
});
```

The `setTimeout` does not save it. It is a race against setup time: while setup
finishes in under 500ms the timer runs after the binding is initialized and all
is well. The moment a slower socket pushes setup past 500ms, the timer fires
while `session` is still in its temporal dead zone and throws a `ReferenceError`.

The damage is worse than one lost greeting. The throw aborts the rest of the
startup block, so the `isReady` flag that gates outgoing microphone audio never
gets set. The call connects, shows as live, and is completely silent in both
directions. It reads as "audio is broken" with no obvious cause.

Send after the await instead:

```ts
const session = await ai.live.connect({ /* ... */ });

// Safe: the binding is initialized here.
session.sendClientContent({
    turns: [{ parts: [{ text: 'Begin the call now with your greeting.' }] }],
    turnComplete: true,
});
isReadyRef.current = true;
```

Keep `onopen` for UI state only. Inside `onmessage`, prefer a `useRef<Session>`
over the `const` binding for the same reason: a message can arrive before the
binding is assigned. Type the ref as `Session`, not `any`, or the compiler will
not catch a broken call shape after an SDK upgrade.

The model replies with `audio/pcm;rate=24000` for this model. Playback must
create its `AudioBuffer` at 24000, and microphone input is sent as
`audio/pcm;rate=16000`. Getting those two backwards produces fast or slow
chipmunk audio that still "works".


## Verifying the caller

Origin headers are client-controlled, so this is not authentication. It stops
the trivial cases and, importantly, avoids the substring bug.

```ts
// WRONG: "growency" matches growency.evil.com
if (!origin.includes('growency')) return deny();

// RIGHT: exact normalised match
const allowed = new Set(['https://growency.ai', 'https://www.growency.ai']);
if (!allowed.has(normalize(origin))) return deny();
```

Also check `Sec-Fetch-Site`: browsers set it and scripts cannot forge it. A value
of `cross-site` means the request did not come from your own page.

Missing `Origin` should be rejected in production and tolerated in development,
so local scripts and tests keep working.

### Vercel client IP

Vercel overwrites `x-forwarded-for` at the edge and does not forward external
values, so it cannot be spoofed. `x-vercel-forwarded-for` carries the same value
and survives an extra proxy such as Cloudflare in front of Vercel.

```ts
const ip =
    request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() ??
    request.headers.get('x-real-ip') ??
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    'unknown';
```

## Google Cloud key restrictions

This is the part most people get wrong, because the right answer changed when
the key moved server-side.

| Setting | Value | Why |
| --- | --- | --- |
| API restriction | **Generative Language API** only | Limits blast radius if the key leaks |
| Application restriction | **None** | Server-side calls send no `Referer`, so a referrer restriction rejects your own backend |
| Quota caps | Set per-API daily limits | The real backstop, independent of your app code |
| Billing alert | Set a budget threshold | Catches runaway spend early |

If you previously set an HTTP referrer restriction because the key was vended to
the browser, **remove it** when you move to server-side issuance. Otherwise every
production request fails with 403 while local testing still works, which is a
confusing way to discover the mistake.

## Rotation checklist

Rotating is the step that actually retires an exposed credential. Code changes
only stop new leaks.

1. Delete the old key in AI Studio. Do not just create a new one.
2. Create the replacement with the restrictions above.
3. Update `.env.local` and the host's environment variables.
4. Redeploy. Hosts do not hot-reload env vars.
5. Confirm the old endpoint returns 404 and the new one requires `POST`.
6. Watch spend for 72 hours.
