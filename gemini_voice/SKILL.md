---
name: Gemini Voice
description: Implement a secure Gemini Live voice agent. Use when adding browser voice, an AI receptionist, or any Gemini Live integration, especially to avoid leaking the API key. Covers ephemeral token issuance, server-locked persona and tools, origin and rate-limit hardening, the Postgres counter and session registry, database logging, and when to move counters to a higher-throughput store.
---

# Gemini Voice

A voice agent is the easiest place in a web app to leak an API key, and the
hardest to rate limit. This skill encodes a pattern that has been built, tested
and verified against the live Gemini API.

Read this file first. Load the reference that matches the task.

| Reference | Use when |
| --- | --- |
| `references/secure-token-flow.md` | Building or auditing the token endpoint and client connection |
| `references/rate-limiting.md` | Choosing, sizing or replacing the counter store |
| `references/database-logging.md` | Designing the session registry, RLS and retention |
| `references/verification.md` | Testing that the implementation actually holds |

## What is in this package

Everything needed to build the pattern is here. Nothing is tied to the project
this was first written in.

```
gemini_voice/
├── SKILL.md
├── README.md                          how to install and reuse this package
├── references/                        the four guides above
├── sql/live_voice_session_limits.sql  the counter, quota RPC and session registry
└── scripts/                           runnable checks, not pseudocode
    ├── verify-genai-version.mjs       SDK version pin actually holds
    ├── verify-live-session.mjs        a real Live socket opens and returns audio
    ├── verify-voice-limits.mjs        quota windows, concurrency window, close
    ├── verify-session-count.mjs       a single call reports active_count = 1
    ├── inspect-voice-sessions.mjs     read-only view of the registry
    └── close-stale-voice-sessions.mjs dev cleanup of leaked rows
```

The scripts assume the schema in `sql/live_voice_session_limits.sql` and read
`.env.local` from the current working directory, so run them from the root of
the project you are building. See `references/verification.md` for what each one
should print.


## The one rule

**The Gemini API key never reaches the browser. Ever.**

If a route returns the key, a hook receives it, or an env var is named
`NEXT_PUBLIC_*` and holds it, the implementation is wrong. Treat any such
endpoint as already compromised: it is reachable with a bare `curl`, and
automated scanners look for exactly that shape (`/api/config`, `/api/key`,
`/api/ai/config`).

The only correct pattern is: server mints a **short-lived ephemeral token**,
browser connects with that token, token dies quickly and is bound to one model
and one prompt.

## Architecture

```
browser                      your server                     Google
   |                              |                             |
   |-- POST /api/live/token ----->|                             |
   |                              |-- authTokens.create ------->|
   |                              |<-- auth_tokens/<hex> -------|
   |<-- { token, sessionId } -----|                             |
   |                                                            |
   |-- live.connect(token) ------------------------------------>|
   |<------------------------------------------------ audio ----|
   |                                                            |
   |-- POST /api/live/session/close --> (frees concurrency slot) |
```

Two endpoints, two responsibilities. The token endpoint is the only thing that
ever touches the master key.

## Workflow

1. **Move the persona server-side.** The system instruction, model, tool schema
   and response modalities all live in a server-only module and are baked into
   the token as `liveConnectConstraints`. If the browser sends the prompt, any
   visitor can rewrite your agent.
2. **Mint the token.** `ai.authTokens.create` with `uses: 1`, a short
   `newSessionExpireTime`, and the locked constraints. See
   `references/secure-token-flow.md`.
3. **Verify the caller.** Exact-match origin allowlist plus `Sec-Fetch-Site`.
   Never `String.includes()` on the origin.
4. **Count the request** in a store shared by every instance. On serverless,
   module memory is not a limiter. See `references/rate-limiting.md`.
5. **Claim a concurrency slot** so one client cannot open many sessions.
6. **Log the issuance** with a hashed IP, never the raw address. See
   `references/database-logging.md`.
7. **Release the slot** on hangup, with a TTL backstop for abandoned tabs.
   Include a `pagehide` listener, because React unmount cleanup does not run on
   reload.
8. **Apply `sql/live_voice_session_limits.sql`** for the counter table, the
   `consume_voice_quota` RPC and the session registry.
9. **Verify** with `references/verification.md` and the scripts in `scripts/`
   before shipping. A clean `tsc` and `next build` prove nothing about whether
   the socket opens.

## Traps that cost real debugging time

| Symptom | Cause | Fix |
| --- | --- | --- |
| `400 INVALID_ARGUMENT: field_mask is invalid for BidiGenerateContentSetup` | Passing `lockAdditionalFields: []` | Omit `lockAdditionalFields` entirely. An empty array serialises to an empty field mask, which the API rejects. |
| SDK warns "ephemeral token support is in v1alpha only" | The SDK warning is stale | `httpOptions: { apiVersion: 'v1beta' }` connects fine. Both `v1beta` and `v1alpha` work. |
| Close code `1011`, reason "prepayment credits are depleted" | Billing, not code | Token creation still succeeds. Only session setup fails. Top up at AI Studio. |
| Every server-side Gemini call returns 403 after adding an HTTP referrer restriction | Server calls send no `Referer` | Application restriction must be **None**. Restrict by **API** only. |
| Voice works locally, 403 in production | Missing `Origin` is tolerated only in development | Expected. Browsers always send `Origin` for cross-origin-capable requests. |
| Rate limit never triggers in production | In-memory counters, one per lambda | Use the shared store. |
| `429` at attempt 2 when you set a limit of 6 | The concurrency cap fired first because earlier sessions were never closed | Close each session between attempts, and read the message rather than the code |
| Visitor locked out for ten minutes after a few retries | Quota was consumed before the concurrency claim, so refused attempts still cost quota | Claim the slot first and release it when quota refuses |
| Degraded warning on every single request | The route logs `quota.degraded` unconditionally | Gate it behind a module-level flag, like the daily-ceiling warning |
| Visitor locked out for half an hour after closing a tab | The concurrency cap counts unclosed sessions until `expires_at`, which is the token lifetime | Count only sessions inside a short active window (5 min), separate from the token ceiling |
| RPC starts failing after adding a parameter | `CREATE OR REPLACE FUNCTION` created a second overload instead of replacing | `DROP FUNCTION IF EXISTS` the old signature first |

## Hard rules

- Do not proxy the Live WebSocket unless you have a specific reason. It doubles
  bandwidth and latency, and the ephemeral token already removes the key risk.
- Do not return the ephemeral token from a `GET`. It must be `POST`, so it is not
  cacheable or prefetchable.
- Do not skip `Cache-Control: no-store` on the token response.
- Do not log the raw token, the raw IP, or provider error text. Provider errors
  include account and billing identifiers.
- Do not treat origin checks as authentication. They stop casual abuse, not a
  determined attacker. The real protection is that the token is short-lived,
  single-use and locked.
- Do not use the token lifetime as the concurrency liveness window. They answer
  different questions, and the token lifetime will lock real visitors out.
- Never leave a visitor blocked by state they cannot clear. If a closed tab can
  trip a cap, the error message must say that it clears on its own.
