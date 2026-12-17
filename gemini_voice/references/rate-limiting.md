# Rate limiting and session concurrency

## Why module memory is not a limiter

```ts
// Looks fine locally. Is not a limiter in production.
const buckets = new Map<string, { count: number; resetAt: number }>();
```

On a serverless host every request may land on a different instance, and
instances are created and destroyed freely. The effective limit becomes
`limit × instance_count`, and it resets on every cold start. A client spread
across ten instances gets ten times the budget.

Module memory is still useful as a **fallback** for when the shared store is
unreachable, and for purely local abuse loops. It is not the authority.

## Shared fixed-window counters in Postgres

Postgres is usually already present, already paid for, and already reachable
with a service role key. It is the lowest-friction shared store. At voice-demo
volumes it is more than adequate.

### Schema

```sql
CREATE TABLE IF NOT EXISTS public.rate_limit_counters (
    bucket TEXT NOT NULL,
    window_start TIMESTAMPTZ NOT NULL,
    hits INTEGER NOT NULL DEFAULT 0 CHECK (hits >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (bucket, window_start)
);
```

The composite primary key *is* the window. No separate reset job is needed.

### The atomic primitive

```sql
CREATE OR REPLACE FUNCTION public.increment_rate_limit(
    p_bucket TEXT, p_window_start TIMESTAMPTZ, p_limit INTEGER
) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_hits INTEGER;
BEGIN
    IF p_limit < 1 THEN RETURN NULL; END IF;

    INSERT INTO public.rate_limit_counters (bucket, window_start, hits)
    VALUES (p_bucket, p_window_start, 1)
    ON CONFLICT (bucket, window_start) DO UPDATE
        SET hits = public.rate_limit_counters.hits + 1,
            updated_at = NOW()
        WHERE public.rate_limit_counters.hits < p_limit
    RETURNING hits INTO v_hits;

    RETURN v_hits;  -- NULL means "already at the limit"
END;
$$;
```

This single statement is the whole safety property. Two concurrent requests
cannot both read "5 of 6 used" and both proceed: the `WHERE` on the `DO UPDATE`
is evaluated inside the row lock. If it fails, no row is returned and the caller
is denied. Do not split this into a `SELECT` followed by an `UPDATE`.

### Epoch-aligned windows

Every instance must compute the same `window_start`, or each gets its own window.

```sql
to_timestamp(floor(extract(epoch FROM now()) / p_window_seconds) * p_window_seconds)
```

Epoch-based alignment is timezone independent. Do not use `date_trunc('hour',
now())` with a local timezone.

## Tiered ordering matters

Check the **tightest** window first and short-circuit.

```
10 minute  ->  hourly  ->  global daily
```

If a burst is denied by the 10-minute window, the caller's hourly and daily
budgets must not be consumed. Likewise, a client that is merely out of hourly
budget must not eat the shared global budget that every other visitor depends
on. This is why the checks are sequential, not parallel.

## Batch the checks into one round trip

Each RPC is a full network hop. Three separate calls before you even contact
Google adds latency for no benefit.

`consume_voice_quota` performs all three increments in one server-side call and
returns which window refused:

```sql
RETURNS TABLE (
    allowed BOOLEAN,
    denied_by TEXT,          -- '10m' | '1h' | 'daily' | NULL
    retry_after_seconds INTEGER,
    remaining_10m INTEGER,
    remaining_1h INTEGER,
    remaining_daily INTEGER
)
```

Measured effect: two sequential round trips become one. On a host co-located
with the database this is ~30ms; across regions it can be ~700ms.

## Concurrency, not just throughput

Throughput limits do not stop one client from holding many sessions open at
once. Track active sessions and cap them.

```sql
CREATE OR REPLACE FUNCTION public.register_voice_session(
    p_session_id UUID, p_ip_hash TEXT, p_model TEXT,
    p_expires_at TIMESTAMPTZ, p_max_concurrent INTEGER,
    p_active_window_seconds INTEGER
) RETURNS TABLE (admitted BOOLEAN, active_count INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_active INTEGER;
BEGIN
    -- Serialise per client so two simultaneous requests cannot both
    -- squeeze under the cap.
    PERFORM pg_advisory_xact_lock(hashtext(p_ip_hash));

    SELECT COUNT(*) INTO v_active
    FROM public.voice_sessions s
    WHERE s.ip_hash = p_ip_hash
      AND s.closed_at IS NULL
      AND s.created_at > NOW() - make_interval(secs => p_active_window_seconds)
      AND s.expires_at > NOW();

    IF p_max_concurrent > 0 AND v_active >= p_max_concurrent THEN
        RETURN QUERY SELECT FALSE, v_active;
        RETURN;
    END IF;

    INSERT INTO public.voice_sessions (session_id, ip_hash, model, expires_at)
    VALUES (p_session_id, p_ip_hash, p_model, p_expires_at)
    ON CONFLICT (session_id) DO NOTHING;

    RETURN QUERY SELECT TRUE, v_active + 1;
END;
$$;
```

Key details:

- `pg_advisory_xact_lock(hashtext(ip))` serialises the count-then-insert per
  client. Without it, two requests can both read `active = 1` against a cap of 2
  and both insert.
- The returned `active_count` is the count **before** the insert, plus one. A
  second call for the same client after a clean close reports `1`, not `2`. That
  is the signal that the slot was actually released.
- Sessions that fall outside the liveness window stop counting rather than being
  deleted, so an abandoned tab frees its slot with no intervention.
- Default the cap to **2**, not 1. A dropped call that has not yet reported
  closure would otherwise lock the visitor out of retrying.

### The liveness window is not the token lifetime

This is the single easiest way to hard-lock a visitor out of a public demo, and
it is invisible in testing because a clean hangup hides it.

`expires_at` answers "could this token still be used?" and is set to
`newSessionTtl + tokenTtl`, which is around half an hour. That is **not** a
sensible answer to "is this person still on a call?". A visitor who closes the
tab mid-call never sends the close request, so counting them as active for the
full token lifetime means two such tabs lock them out for half an hour. On a
demo whose whole purpose is letting people try the product, that is the worst
possible failure.

Use a separate, much shorter window for the concurrency check:

```sql
-- p_active_window_seconds is a parameter, not the token ceiling
AND s.closed_at IS NULL
AND s.created_at > NOW() - make_interval(secs => p_active_window_seconds)
AND s.expires_at > NOW()   -- backstop if the window is ever misconfigured long
```

Five minutes covers a demo call with margin. The trade-off is that a genuine
ten-minute call stops counting at minute five, so the visitor could open another
session. That is a fail-open in the direction you want: it costs a little extra
audio, and it never blocks a real person. The quota still bounds total spend.

When you change a function's parameter list, **drop the old signature first**.
`CREATE OR REPLACE FUNCTION` cannot remove or retype parameters, so it creates a
second overload with the same name and leaves the client to pick one arbitrarily:

```sql
DROP FUNCTION IF EXISTS public.register_voice_session(UUID, TEXT, TEXT, TIMESTAMPTZ, INTEGER);
```

### Why not a heartbeat

A heartbeat is more accurate and it is the wrong choice for a demo, because it
depends on client cooperation:

- Mobile Safari suspends timers when the screen locks or the app is backgrounded,
  so a live call can look dead. You would then free slots for sessions that are
  still streaming.
- It does nothing for the cases that actually strand a slot: a killed browser, a
  crashed tab, a JS error mid-call. None of those can send a heartbeat either.
- It needs a new column, an endpoint, client wiring and a timer.

Counting needs none of that and covers every case, because it only reads what
the server already knows. Reach for a heartbeat when the slot maps to a scarce
provisioned resource rather than a cost guard, which is the telephony phase:
there a slot is a real phone line, and you will already have a live socket to
carry the ping.

Release the slot on hangup with a `close_voice_session(session_id, ip_hash)`
call. Require the `ip_hash` to match so guessing a UUID gets you nothing. Set
`expires_at = now + newSessionTtl + tokenTtl` as the hard ceiling for the row.

### Claim the slot before you consume quota

Order the two checks so concurrency runs **first**, and release the slot if the
quota then refuses:

```ts
const admission = await registerVoiceSession({ ... });
if (!admission.admitted) return fail(429, 'You already have a session open.');

const quota = await consumeVoiceQuota(ipKey, limits);
if (!quota.allowed) {
    await closeVoiceSession(sessionId, ipKey);  // never issued, so free it
    return fail(429, 'Too many sessions started.');
}
```

The reversed order is a subtle lockout bug. A dropped call holds its slot until
`expires_at`, so the visitor's retry is refused by concurrency. If quota were
consumed first, each of those refused retries would still burn a unit of the
ten-minute budget, and after six attempts the visitor is locked out for ten
minutes without ever having had a working session. Refused attempts must not
cost quota.

The extra `close` only runs on a quota denial, so the happy path is unchanged at
two round trips.

## Failure policy

If the store is unreachable, **degrade to in-memory limits and admit the
session**. Do not fail closed: a database blip should not take the product
offline, and the in-memory limiter still bounds abuse within an instance. Log the
degradation once, not per request, and surface it so it is not silent.

---

# When to leave Postgres

Postgres is correct up to a surprisingly high volume, but it has one specific
hot spot: **the global daily counter is a single row**. Every issuance updates
it, so all requests serialise on that one row lock. Everything else scales fine
because per-client rows are spread across the key space.

## Concrete revisit triggers

Move off Postgres when **any** of these is true:

| Signal | Threshold | How to measure |
| --- | --- | --- |
| Sustained issuance rate | > ~100 sessions/sec (≈200 counter writes/sec) | request logs, `voice_sessions` insert rate |
| Counter RPC p95 | > 50ms | time the RPC, or `pg_stat_statements` |
| Lock contention on the global row | visible `transactionid` / `tuple` waits | `pg_stat_activity`, `pg_locks` |
| Requirement for a sub-10ms budget decision | any | latency budget on the critical path |
| Multi-region reads needed | any | latency from each region |
| Counter table growth | > ~10M rows before pruning | `pg_total_relation_size` |

Below those, Postgres is the right answer and adding a second datastore is
premature complexity.

## Step 1: shard the hot row (no new vendor)

Before reaching for Redis, split the global counter into `N` rows and pick one
at random per request. The limit per shard is `total / N`; a request is denied
when its shard is full. This is approximate, not exact, and that is usually
acceptable for a global safety ceiling.

Cheap, keeps one datastore, removes the single-row contention. Do this first.

## Step 2: move to Redis when you need sub-millisecond counters

Use a same-region Redis. `INCR` plus `EXPIRE` needs to be atomic, so use a Lua
script or a command that sets the TTL only when the key is created:

```lua
-- KEYS[1] = bucket, ARGV[1] = window seconds, ARGV[2] = limit
local hits = redis.call('INCR', KEYS[1])
if hits == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
if hits > tonumber(ARGV[2]) then return -1 end
return tonumber(ARGV[2]) - hits
```

**Be honest about "sub-millisecond".** The counter operation can be sub-ms; the
end-to-end decision on a serverless host cannot, because function invocation is
itself milliseconds. If the requirement is genuinely sub-ms *end-to-end*, the
counter must live in the same process or edge runtime as the decision:

| Option | Latency | Trade-off |
| --- | --- | --- |
| Postgres, co-located | 5-30ms | Simplest, exact, transactional |
| Upstash / Vercel KV over REST | 10-30ms | Not faster than co-located Postgres |
| Redis, same region, TCP | 1-3ms | Needs a persistent connection |
| Redis, same region, HTTP | 5-15ms | Fine for most APIs |
| Durable Object / edge KV | < 1ms from edge | Vendor lock-in, eventual consistency |
| In-process | < 0.1ms | Not shared across instances. Not a limiter. |

If you adopt Redis, keep Postgres as the **audit log**. The counter is
ephemeral; the record of who was issued what is not.

## Fixed vs sliding windows

Fixed windows allow up to `2 × limit` across a boundary: 6 requests at 23:59:59
and 6 more at 00:00:01. For a public demo this is irrelevant. For anything with
a cost or abuse model, use a sliding log or a token bucket instead. Redis makes
sliding windows practical (`ZADD`/`ZREMRANGEBYSCORE`); Postgres makes them
awkward. That is another reason the Redis migration happens later, not earlier.
