# Rate limiting

On serverless, a module-level counter gives you *N per instance*, not *N per
client*. Instances are created and destroyed freely, so the effective limit is
`N x instances` and it resets on every cold start. If the limit protects money,
that is not a limit.

## Two tiers, one decision

```
shared store (Postgres)  ->  authoritative, survives every instance
        |
        | store unreachable
        v
in-memory limiter        ->  per-instance, bounds abuse, never unlimited
```

Both live behind one function. The caller never chooses.

```ts
const admin = getAdmin();
if (!admin) return consumeVoiceQuotaInMemory(ipHash, limits);

const { data, error } = await admin.rpc('consume_voice_quota', { ... });
if (error || !Array.isArray(data) || data.length === 0) {
    warnDegraded('consume_voice_quota failed', error?.message);
    return consumeVoiceQuotaInMemory(ipHash, limits);
}
```

Note that a *successful* call returning an empty array is treated as a failure.
An RPC that silently returns nothing is a broken limiter, not a permissive one.

## Fail open or fail closed

This is the decision to make explicitly, and to write down.

| Endpoint | On store failure | Why |
| --- | --- | --- |
| Visitor-facing demo | fail **open** | a Supabase outage must not take the site offline |
| Anything that costs real money per call | fail **open**, but bounded | the in-memory limiter still applies |
| Password reset, admin action | fail **closed** | better unusable than unprotected |

The pattern here is fail-open *with a fallback limiter*, which is not the same as
no limit. Fail-open with no fallback is just an outage-shaped hole.

Log the degradation once per process, not per request:

```ts
if (warnedAboutDegradation) return;
warnedAboutDegradation = true;
console.warn('[security] falling back to per-instance limits');
```

## Fixed window, and why that is fine

```ts
const existing = buckets.get(key);
if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, retryAfterSeconds: 0 };
}
if (existing.count >= limit) return { allowed: false, remaining: 0, retryAfterSeconds: ... };
existing.count += 1;
```

A fixed window allows a burst at the boundary: `limit` requests at the end of one
window and `limit` at the start of the next. A sliding window is more accurate
and more expensive. At the scale where this matters, the accuracy does not.

The in-memory map needs a bound or it is a memory leak:

```ts
const MAX_TRACKED_KEYS = 5000;
```

Prune expired entries first, then drop the oldest if still over. Without this,
anyone can send one request from a million IPs and grow the map until the
instance dies.

## Windows worth having

| Window | Purpose | Typical |
| --- | --- | --- |
| Burst | catches a script hammering | 12 requests / 30 s |
| Sustained | catches a patient scraper | 60 requests / hour |
| Daily global | caps total spend | a number you can afford |

Consume the **tightest window first** and return on the first refusal. Otherwise
a burst denial also burns the caller's hourly and the shared daily budget, and one
noisy visitor can take the site down for everyone.

Do all windows in one round trip. Three separate calls means three network hops
before you even contact the provider, which on a serverless function is most of
your latency budget. A single SQL function handles the ordering server-side.

## What to key on

```
burst:<route>:<ipHash>
sustained:<route>:<ipHash>
daily:global
```

Include the route. Without it, traffic to one endpoint consumes the budget for
another and the limits become unpredictable.

Do not key on a client-supplied value such as an email or a session id. It is
trivially rotated.

## Counters in Postgres

```sql
create table rate_limit_counters (
    key text primary key,
    window_start timestamptz not null,
    count integer not null
);
```

One row per key, updated in place, with the window start in the row so a stale
window resets on read. `service_role` only, no anon grant. See
`gemini_voice/references/rate-limiting.md` for the full DDL and the
`consume_voice_quota` RPC, and `gemini_voice/sql/live_voice_session_limits.sql`
for a migration you can apply as-is.

## When to move off Postgres

Postgres is the right store while the counters are a small fraction of your
traffic. Move to Redis or a dedicated limiter when any of these is true:

- counter writes become a meaningful share of database write volume
- you need sub-millisecond latency on the limit check itself
- you are running more than one database and need a single view of a client
- the daily counter row becomes a hot row under concurrent load

Until then, adding a vendor to count requests is complexity you do not need.

## Limits that are not rate limits

A rate limiter counts requests. It does not stop one enormous request. Cap the
payload separately:

```ts
const totalChars = messageStrings.reduce((sum, text) => sum + text.length, 0);
if (totalChars > 40_000) return NextResponse.json({ error: '...' }, { status: 413 });
```

A client that resends the whole transcript on every request will otherwise let a
single conversation grow without bound and cost real money per turn.
