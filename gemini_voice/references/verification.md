# Verification

Run these against a **production build** (`npm run build && npm run start`).
Development tolerates a missing `Origin`, so it will not catch the mistakes that
matter in production.

The commands below assume the scripts from this package were copied into the
project's `scripts/` directory. If you run them straight from the skill package,
pass the path instead, and always run with the project root as the working
directory, because they read `.env.local` from the current directory:

```bash
node /path/to/skills/gemini_voice/scripts/verify-live-session.mjs
```

## 1. The key is not reachable

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://your.site/api/config/ai
# expect 404
```

Then check the client bundle itself, because a key can leak without an endpoint:

```bash
grep -rE "GEMINI_API_KEY|AIza[0-9A-Za-z_-]{20,}|AQ\.[A-Za-z0-9_-]{20,}" .next/static || echo "clean"
```

Expect `clean`. Any hit means the key is in JavaScript that ships to browsers.

## 2. Origin enforcement

```bash
U=https://your.site/api/live/token

# No Origin: rejected in production
curl -s -o /dev/null -w "%{http_code}\n" -X POST "$U"
# 403

# Wrong origin
curl -s -o /dev/null -w "%{http_code}\n" -X POST "$U" -H "Origin: https://evil.example"
# 403

# The substring trap: must NOT be accepted just because it contains your name
curl -s -o /dev/null -w "%{http_code}\n" -X POST "$U" -H "Origin: https://yourbrand.evil.com"
# 403

# Forged cross-site fetch
curl -s -o /dev/null -w "%{http_code}\n" -X POST "$U" \
  -H "Origin: https://your.site" -H "Sec-Fetch-Site: cross-site"
# 403

# GET must not be allowed
curl -s -o /dev/null -w "%{http_code}\n" "$U" -H "Origin: https://your.site"
# 405

# Legitimate call
curl -s -X POST "$U" -H "Origin: https://your.site" -H "Sec-Fetch-Site: same-origin"
# 200 {"token":"auth_tokens/...","model":"...","sessionId":"..."}
```

Also confirm the token response is not cacheable:

```bash
curl -sI -X POST "$U" -H "Origin: https://your.site" | grep -i cache-control
# Cache-Control: no-store, no-cache, must-revalidate, max-age=0
```

## 3. Rate limiting

Send `limit + 2` requests and confirm the cut-off.

**Close each session between attempts**, or the concurrency cap fires first and you
will see `429` at attempt 2 instead of attempt 7. That is not a bug in the quota,
it is the cap doing its job, but it looks like one.

```bash
U=https://your.site/api/live/token
C=https://your.site/api/live/session/close
H=(-H "Origin: https://your.site" -H "Sec-Fetch-Site: same-origin")

for i in $(seq 1 8); do
  body=$(curl -s -X POST "$U" "${H[@]}")
  code=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$U" "${H[@]}")
  echo "attempt $i -> $code"
  sid=$(echo "$body" | sed -n 's/.*"sessionId":"\([^"]*\)".*/\1/p')
  [ -n "$sid" ] && curl -s -X POST "$C" "${H[@]}" \
    -H 'Content-Type: application/json' -d "{\"sessionId\":\"$sid\"}" > /dev/null
done
# 6x 200, then 429 with a retryAfter field
```

A 429 body should look like:

```json
{ "error": "Too many voice sessions started. Please wait a few minutes.", "retryAfter": 592 }
```

`retryAfter` should be positive and decrease across attempts.

### The quota and concurrency 429s are different

Both return `429`, so read the message, not just the code:

| Message | Meaning |
| --- | --- |
| `Too many voice sessions started` | Quota exhausted. Do not retry for `retryAfter` seconds |
| `You already have a voice session open` | Concurrency cap. Close the open session |

If you see the concurrency message while trying to test the quota, leftover
sessions from an earlier run are still holding slots. Close them first.

## 4. Concurrency

1. Start a call. The log should show `active: 1`.
2. Hang up. `POST /api/live/session/close` should return `200 {"ok":true}`.
3. Start another call. The log should show `active: 1` again, **not** `2`.

If the second call reports `2` and the cap is 2, the slot was never released, and
the third call will be refused. That means `closed_at` was not written.

### Reading `active: 2` when only one call is open

The count includes every row for that IP that is unclosed, inside the liveness
window, and unexpired. So `2` almost always means a **previous** row from the
last few minutes, not a double registration. The usual sources are:

- a reload or navigation mid-call, because React unmount cleanup does not run on
  teardown. The fix is a `pagehide` listener that posts to
  `/api/live/session/close` with `keepalive: true`. Both `useVoiceChat` and
  `useVoiceTest` register one.
- a hard-killed tab, a browser crash, or a smoke test that never called close.

To see which it is, list the rows instead of guessing:

```bash
node scripts/inspect-voice-sessions.mjs   # read-only, shows what counts
node scripts/close-stale-voice-sessions.mjs   # dev cleanup of expired rows
node scripts/verify-session-count.mjs   # asserts a fresh call reports 1
```

Rows expire out of the count after `LIVE_SESSION_ACTIVE_WINDOW_MS` (5 min by
default), so this self-heals. It is worth fixing the leak anyway, because a
visitor who reloads twice inside five minutes hits the cap and is told to end a
call they are not on.


### Slot release when quota refuses the request

The slot is claimed before quota is consumed, so a quota denial must release it
again. This is easy to break and invisible in a normal run. Set both limits low
to test it:

```bash
LIVE_TOKEN_LIMIT_10M=1 LIVE_MAX_CONCURRENT_PER_IP=1
```

1. First request succeeds. Close it.
2. Second request is refused by quota.
3. Third and fourth requests must **also** be refused by quota.

If attempt 3 says `You already have a voice session open`, the slot leaked on the
denial path and the visitor is now locked out of retrying.

Close-endpoint cases:

```bash
# valid
curl -s -X POST https://your.site/api/live/session/close \
  -H "Origin: https://your.site" -H "Content-Type: application/json" \
  -d '{"sessionId":"<real-uuid>"}'
# 200 {"ok":true}

# unknown uuid: still 200, because revealing existence is a leak
# 200 {"ok":true}

# malformed
-d '{"sessionId":"nope"}'    # 400
# no Origin                  # 403
```

## 5. Database state

```sql
SELECT session_id, ip_hash, created_at, closed_at, expires_at
FROM public.voice_sessions ORDER BY created_at DESC LIMIT 5;

SELECT bucket, window_start, hits
FROM public.rate_limit_counters ORDER BY window_start DESC LIMIT 10;

SELECT * FROM public.voice_session_daily LIMIT 5;
```

Expect one counter row per bucket per window, `closed_at` set after a hangup, and
`issued = closed_by_client` after a clean test.

## 6. Degraded mode

Stop the shared store (or point the service key at nothing) and confirm the
service still works:

```
[security/shared-limits] consume_voice_quota failed. Falling back to per-instance limits.
[live/token] rate limiting degraded to per-instance counters
```

Token issuance must still return 200. If it fails, the fallback is broken and a
database blip would take voice offline.

## 7. The session actually connects

A 200 from `/api/live/token` only proves a token was minted. It does not prove
the Live client can open a socket with it, which is exactly what an SDK major
bump breaks while `tsc` and `next build` stay green.

```bash
node scripts/verify-live-session.mjs
```

It mints a token through the real route, connects with `ai.live.connect`, sends
one text turn and waits for `serverContent`. Expect:

```
websocket open
turn complete
PASS  live session opened and the model replied
```

The SDK prints two stale warnings on connect, including "ephemeral token support
is in v1alpha only". Ignore both, as described in `secure-token-flow.md`.

If this step is skipped, an SDK upgrade can ship a broken voice agent that still
builds cleanly and still returns tokens.


## Failure signatures

| Observation | Likely cause |
| --- | --- |
| 403 in production, 200 in dev | Missing `Origin` is tolerated only in development |
| 403 only after adding a referrer restriction | Server calls send no `Referer`; remove the restriction |
| 200 but the browser cannot connect | Token expired before `live.connect` (`newSessionExpireTime` too short) |
| Close code 1011, "prepayment credits are depleted" | Billing, not code. Token creation still succeeds |
| 400 `field_mask is invalid` | `lockAdditionalFields: []` was passed |
| Limits never trigger | In-memory counters, or the RPC is missing so it silently degrades |
| `active` never returns to 0 | Close endpoint not called, or `ip_hash` mismatch |
| 500 on the token route | Provider error surfaced instead of being caught |
