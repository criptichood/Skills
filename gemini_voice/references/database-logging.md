# Database logging and the session registry

## What to log, and what never to log

The issuance log exists to answer three questions after the fact: who started
sessions, when, and how many. It must be useful without becoming a liability.

| Log this | Never log this |
| --- | --- |
| Session UUID | The ephemeral token value |
| Truncated hash of the client IP | The raw client IP |
| Model name | The master API key (obviously) |
| Timestamps (`created_at`, `expires_at`, `closed_at`) | Provider error text (contains account + billing identifiers) |
| Concurrency count at admission | Audio, transcripts, or anything the user said |

Provider errors are worth repeating: a Gemini error message can include your
project ID, billing state and quota details. Log a generic message plus the
status, never `error.message` in a response body.

## Schema

```sql
CREATE TABLE IF NOT EXISTS public.voice_sessions (
    session_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    ip_hash TEXT NOT NULL,
    model TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    closed_at TIMESTAMPTZ
);

-- The concurrency check only ever looks at open sessions, so keep the index
-- partial. It stays small no matter how much history accumulates.
CREATE INDEX IF NOT EXISTS idx_voice_sessions_active
    ON public.voice_sessions (ip_hash, expires_at)
    WHERE closed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_voice_sessions_created_at
    ON public.voice_sessions (created_at);
```

One row per issued token. It is simultaneously the concurrency registry and the
audit log, which means there is no second source of truth to drift.

Two timestamps do two different jobs, and conflating them is the classic way to
lock visitors out:

| Column | Question it answers | Used by |
| --- | --- | --- |
| `expires_at` | Could this token still be used? | The audit ceiling, and a backstop |
| `created_at` + active window | Is this person probably still on a call? | The concurrency cap |

Set `expires_at` to `now + newSessionExpireTime + tokenExpireTime`, the absolute
ceiling for how long that session could possibly be alive. Do **not** use it as
the concurrency liveness window: it is around half an hour, and a visitor who
closes a tab mid-call would be refused for all of it. See
`references/rate-limiting.md` for the shorter window and why it matters.

## Hashing the IP

```ts
import { createHash } from 'crypto';

export function hashClientIp(ip: string): string {
    return createHash('sha256').update(ip).digest('hex').slice(0, 12);
}
```

Twelve hex characters is enough to bucket clients and useless for recovering the
address. Consequences to be aware of:

- **It is not salted.** Two parties holding the same IP can correlate the
  hashes. Acceptable when the hash only appears in your own tables and logs. Add
  a deployment-specific salt if that changes.
- **NAT collapses clients.** An office, school or carrier-grade NAT shares one
  hash, and therefore one rate-limit bucket. For a public demo, raise the limits
  or key on a cookie as well.
- **`'unknown'` hashes to a constant.** If the IP headers are ever missing, every
  request shares one bucket and the per-client limit becomes global. Assert that
  a real IP was found, or at least alert when the value is the `'unknown'` hash.

## Locking the tables down

These tables must be reachable only with the service role key.

```sql
ALTER TABLE public.voice_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limit_counters ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role only" ON public.voice_sessions;
CREATE POLICY "Service role only"
ON public.voice_sessions
FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

REVOKE ALL ON public.voice_sessions FROM anon;
REVOKE ALL ON public.voice_sessions FROM authenticated;
```

`service_role` bypasses RLS entirely, so the policy is not strictly required.
Add it anyway, so a future reader cannot "fix" the apparent missing policy by
opening the table to `anon`. The `REVOKE` is the part that actually matters as
defence in depth.

### The `TO` clause trap

A policy with no `TO` clause applies to `PUBLIC`, which includes `anon`:

```sql
-- BROKEN: this is readable with the anon key, which ships in your client bundle
CREATE POLICY "Service role can manage downloads"
ON public.downloads
FOR ALL
USING (true)
WITH CHECK (true);
```

Always name the role. If a table is meant to be service-role only, say so
explicitly and revoke the grants. Audit any existing `FOR ALL USING (true)` policy
that is missing `TO`.

### Function grants

`SECURITY DEFINER` functions need their execute permission managed too:

```sql
REVOKE ALL ON FUNCTION public.consume_voice_quota(TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.consume_voice_quota(TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER) FROM anon;
REVOKE ALL ON FUNCTION public.consume_voice_quota(TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.consume_voice_quota(TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER) TO service_role;
```

`REVOKE ... FROM PUBLIC` alone is not enough: `anon` and `authenticated` may hold
grants via other paths. Be explicit.

Always pair `SECURITY DEFINER` with `SET search_path = public` to prevent
search-path hijacking.

## Retention

The tables are self-limiting in practice: the global daily ceiling caps rows at
a few thousand per day. Still, prune.

```sql
CREATE OR REPLACE FUNCTION public.prune_voice_limits(p_retain_days INTEGER DEFAULT 30)
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_deleted INTEGER := 0; v_removed INTEGER;
BEGIN
    DELETE FROM public.voice_sessions
    WHERE created_at < NOW() - make_interval(days => p_retain_days);
    GET DIAGNOSTICS v_removed = ROW_COUNT;
    v_deleted := v_deleted + v_removed;

    -- The longest window is 24 hours; two days is a safe margin.
    DELETE FROM public.rate_limit_counters
    WHERE window_start < NOW() - INTERVAL '2 days';
    GET DIAGNOSTICS v_removed = ROW_COUNT;
    v_deleted := v_deleted + v_removed;

    RETURN v_deleted;
END;
$$;
```

Schedule it if `pg_cron` is available:

```sql
SELECT cron.schedule('prune-voice-limits', '0 4 * * *', 'SELECT public.prune_voice_limits(30)');
```

## Reporting

A view is enough to make the log useful without writing queries by hand.

```sql
CREATE OR REPLACE VIEW public.voice_session_daily AS
SELECT
    date_trunc('day', created_at) AS day,
    COUNT(*) AS issued,
    COUNT(*) FILTER (WHERE closed_at IS NOT NULL) AS closed_by_client,
    COUNT(DISTINCT ip_hash) AS distinct_clients
FROM public.voice_sessions
GROUP BY 1
ORDER BY 1 DESC;
```

`closed_by_client` is the health signal. If it is far below `issued`, the close
endpoint is not firing and slots are being freed only by TTL expiry.

## Verification queries

After a manual test, these should tell a coherent story.

```sql
-- Both sessions should have closed_at set, roughly at hangup time.
SELECT session_id, ip_hash, created_at, closed_at, expires_at
FROM public.voice_sessions ORDER BY created_at DESC LIMIT 5;

-- Exactly one row per bucket per window.
SELECT bucket, window_start, hits
FROM public.rate_limit_counters ORDER BY window_start DESC LIMIT 10;

-- issued should equal closed_by_client after a clean test.
SELECT * FROM public.voice_session_daily LIMIT 5;
```

A second issuance reporting `active: 1` (not `2`) after a close is the proof that
the slot was released. If it reports `2` and the cap is 2, the next call is
refused, which means `closed_at` was never set.

## Where the log pays off later

- **Cost attribution.** Which model, how many sessions, which day.
- **Abuse forensics.** One hash issuing hundreds of sessions is visible
  immediately, even though the address itself is unrecoverable.
- **Capacity planning.** The daily view tells you when the global ceiling needs
  raising before real visitors are refused.
- **Incident review.** A spike in `issued` with no matching `closed_by_client`
  means clients are failing to close, which usually points at a client bug rather
  than abuse.
