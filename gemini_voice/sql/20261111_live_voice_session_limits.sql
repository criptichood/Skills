-- -------------------------------------------------------------------------
-- PHASE 3: shared rate limiting + per-IP voice session concurrency
--
-- Why this exists
-- ---------------
-- The first version of the voice token limiter lived in module memory. On
-- Vercel each serverless instance keeps its own counters, so the effective
-- limit was "N per instance" rather than "N per client". It also reset on
-- every cold start.
--
-- These tables move the counters and the active-session registry into
-- Postgres, which every instance shares. Access is service-role only: the
-- anon key must never be able to read or write them.
--
-- Everything here is idempotent so it can be re-run safely.
-- -------------------------------------------------------------------------

-- -------------------------------------------------------------------------
-- Fixed-window counters
-- -------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.rate_limit_counters (
    bucket TEXT NOT NULL,
    window_start TIMESTAMPTZ NOT NULL,
    hits INTEGER NOT NULL DEFAULT 0 CHECK (hits >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (bucket, window_start)
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_counters_window_start
    ON public.rate_limit_counters (window_start);

ALTER TABLE public.rate_limit_counters ENABLE ROW LEVEL SECURITY;

-- -------------------------------------------------------------------------
-- Voice session registry
--
-- One row per issued ephemeral token. Doubles as an issuance log (forensics
-- and cost attribution) and as the active-session registry used to cap
-- concurrent calls per client.
--
-- ip_hash is a truncated SHA-256 of the client IP. The raw address is never
-- stored.
-- -------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.voice_sessions (
    session_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    ip_hash TEXT NOT NULL,
    model TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    closed_at TIMESTAMPTZ
);

-- Partial index: the concurrency check only ever looks at sessions that are
-- still open, so the index stays small no matter how much history builds up.
CREATE INDEX IF NOT EXISTS idx_voice_sessions_active
    ON public.voice_sessions (ip_hash, expires_at)
    WHERE closed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_voice_sessions_created_at
    ON public.voice_sessions (created_at);

ALTER TABLE public.voice_sessions ENABLE ROW LEVEL SECURITY;

-- -------------------------------------------------------------------------
-- Lock the tables down
--
-- service_role bypasses RLS, so no policy is strictly required. It is added
-- anyway so the intent is explicit and a future reader does not "fix" the
-- missing policies by opening the tables to anon.
-- -------------------------------------------------------------------------

DROP POLICY IF EXISTS "Service role only" ON public.rate_limit_counters;
CREATE POLICY "Service role only"
ON public.rate_limit_counters
FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

DROP POLICY IF EXISTS "Service role only" ON public.voice_sessions;
CREATE POLICY "Service role only"
ON public.voice_sessions
FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

REVOKE ALL ON public.rate_limit_counters FROM anon;
REVOKE ALL ON public.rate_limit_counters FROM authenticated;
REVOKE ALL ON public.voice_sessions FROM anon;
REVOKE ALL ON public.voice_sessions FROM authenticated;


-- -------------------------------------------------------------------------
-- Rate limiting
--
-- Two public entry points:
--   consume_voice_quota  - three windows in one round trip (voice issuance)
--   consume_rate_limit   - one window (any other endpoint)
--
-- Both share increment_rate_limit, which is the single atomic primitive.
-- Window boundaries are computed from the Unix epoch, so every instance
-- agrees on which row to increment.
-- -------------------------------------------------------------------------

-- -------------------------------------------------------------------------
-- increment_rate_limit
--
-- The atomic primitive every counter entry point shares. Returns the new hit
-- count, or NULL when the bucket is already at its limit.
--
-- The INSERT .. ON CONFLICT DO UPDATE .. WHERE construct is a single atomic
-- statement, so two concurrent requests cannot both read "5 of 6 used" and
-- both proceed. When the WHERE clause fails, no row is returned.
-- -------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.increment_rate_limit(
    p_bucket TEXT,
    p_window_start TIMESTAMPTZ,
    p_limit INTEGER
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_hits INTEGER;
BEGIN
    IF p_limit < 1 THEN
        RETURN NULL;
    END IF;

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

REVOKE ALL ON FUNCTION public.increment_rate_limit(TEXT, TIMESTAMPTZ, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.increment_rate_limit(TEXT, TIMESTAMPTZ, INTEGER) FROM anon;
REVOKE ALL ON FUNCTION public.increment_rate_limit(TEXT, TIMESTAMPTZ, INTEGER) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.increment_rate_limit(TEXT, TIMESTAMPTZ, INTEGER) TO service_role;


-- -------------------------------------------------------------------------
-- consume_rate_limit
--
-- Generic single-window check. Used for any endpoint that only needs one
-- bucket. Voice issuance uses consume_voice_quota instead, which checks three
-- windows in one round trip.
-- -------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.consume_rate_limit(
    p_bucket TEXT,
    p_window_start TIMESTAMPTZ,
    p_limit INTEGER
)
RETURNS TABLE (allowed BOOLEAN, current_hits INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_hits INTEGER;
BEGIN
    v_hits := public.increment_rate_limit(p_bucket, p_window_start, p_limit);

    IF v_hits IS NULL THEN
        -- Row exists and is already at the ceiling.
        SELECT c.hits INTO v_hits
        FROM public.rate_limit_counters c
        WHERE c.bucket = p_bucket
          AND c.window_start = p_window_start;

        RETURN QUERY SELECT FALSE, COALESCE(v_hits, GREATEST(p_limit, 0));
        RETURN;
    END IF;

    RETURN QUERY SELECT TRUE, v_hits;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_rate_limit(TEXT, TIMESTAMPTZ, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.consume_rate_limit(TEXT, TIMESTAMPTZ, INTEGER) FROM anon;
REVOKE ALL ON FUNCTION public.consume_rate_limit(TEXT, TIMESTAMPTZ, INTEGER) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.consume_rate_limit(TEXT, TIMESTAMPTZ, INTEGER) TO service_role;


-- -------------------------------------------------------------------------
-- consume_voice_quota
--
-- Checks every voice-token budget in ONE round trip: the 10 minute window, the
-- hourly window, and the process-wide daily ceiling.
--
-- This replaces three separate consume_rate_limit calls. On a serverless host
-- each call is a full network round trip, so collapsing them removes two
-- sequential hops from every voice session start.
--
-- Order matters and is deliberate:
--   1. The tightest window is checked first, so a burst denial does not burn
--      the caller's hourly or daily budget.
--   2. The hourly budget is checked before the daily one, so a client that is
--      merely out of hourly budget does not consume the shared global budget
--      that every other visitor depends on.
--
-- Window boundaries are computed from the Unix epoch, so they are timezone
-- independent and identical on every instance:
--   to_timestamp(floor(epoch / seconds) * seconds)
--
-- Returns the window that refused the request in `denied_by`
-- ('10m', '1h', 'daily', or NULL when allowed), plus the seconds until that
-- window rolls over.
-- -------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.consume_voice_quota(
    p_ip_hash TEXT,
    p_10m_limit INTEGER,
    p_10m_window_seconds INTEGER,
    p_1h_limit INTEGER,
    p_1h_window_seconds INTEGER,
    p_daily_limit INTEGER,
    p_daily_window_seconds INTEGER
)
RETURNS TABLE (
    allowed BOOLEAN,
    denied_by TEXT,
    retry_after_seconds INTEGER,
    remaining_10m INTEGER,
    remaining_1h INTEGER,
    remaining_daily INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_now TIMESTAMPTZ := NOW();
    v_w10 TIMESTAMPTZ;
    v_w1h TIMESTAMPTZ;
    v_wd TIMESTAMPTZ;
    v_hits_10m INTEGER;
    v_hits_1h INTEGER;
    v_hits_daily INTEGER;
    v_retry INTEGER;
BEGIN
    IF p_10m_window_seconds < 1 OR p_1h_window_seconds < 1 OR p_daily_window_seconds < 1 THEN
        RAISE EXCEPTION 'window seconds must be positive';
    END IF;

    v_w10 := to_timestamp(floor(extract(epoch FROM v_now) / p_10m_window_seconds) * p_10m_window_seconds);
    v_w1h := to_timestamp(floor(extract(epoch FROM v_now) / p_1h_window_seconds) * p_1h_window_seconds);
    v_wd := to_timestamp(floor(extract(epoch FROM v_now) / p_daily_window_seconds) * p_daily_window_seconds);

    -- 1. Ten minute window.
    v_hits_10m := public.increment_rate_limit(
        'live:' || p_ip_hash || ':10m', v_w10, p_10m_limit
    );

    IF v_hits_10m IS NULL THEN
        v_retry := GREATEST(1, CEIL(EXTRACT(epoch FROM (
            v_w10 + make_interval(secs => p_10m_window_seconds) - v_now
        )))::INTEGER);

        -- Report what is actually left in the windows that were NOT consumed.
        -- Returning the configured limit here would overstate the caller's
        -- remaining budget and make this field a lie. Two cheap reads only on
        -- the denial path, which is rare.
        v_hits_1h := COALESCE((
            SELECT c.hits FROM public.rate_limit_counters c
            WHERE c.bucket = 'live:' || p_ip_hash || ':1h'
              AND c.window_start = v_w1h
        ), 0);
        v_hits_daily := COALESCE((
            SELECT c.hits FROM public.rate_limit_counters c
            WHERE c.bucket = 'live:global:24h'
              AND c.window_start = v_wd
        ), 0);

        RETURN QUERY SELECT FALSE, '10m'::TEXT, v_retry, 0,
            GREATEST(0, p_1h_limit - v_hits_1h),
            GREATEST(0, p_daily_limit - v_hits_daily);
        RETURN;
    END IF;

    -- 2. Hourly window.
    v_hits_1h := public.increment_rate_limit(
        'live:' || p_ip_hash || ':1h', v_w1h, p_1h_limit
    );

    IF v_hits_1h IS NULL THEN
        v_retry := GREATEST(1, CEIL(EXTRACT(epoch FROM (
            v_w1h + make_interval(secs => p_1h_window_seconds) - v_now
        )))::INTEGER);

        v_hits_daily := COALESCE((
            SELECT c.hits FROM public.rate_limit_counters c
            WHERE c.bucket = 'live:global:24h'
              AND c.window_start = v_wd
        ), 0);

        RETURN QUERY SELECT FALSE, '1h'::TEXT, v_retry,
            GREATEST(0, p_10m_limit - v_hits_10m), 0,
            GREATEST(0, p_daily_limit - v_hits_daily);
        RETURN;
    END IF;

    -- 3. Global daily ceiling.
    v_hits_daily := public.increment_rate_limit(
        'live:global:24h', v_wd, p_daily_limit
    );

    IF v_hits_daily IS NULL THEN
        v_retry := GREATEST(1, CEIL(EXTRACT(epoch FROM (
            v_wd + make_interval(secs => p_daily_window_seconds) - v_now
        )))::INTEGER);
        RETURN QUERY SELECT FALSE, 'daily'::TEXT, v_retry,
            GREATEST(0, p_10m_limit - v_hits_10m),
            GREATEST(0, p_1h_limit - v_hits_1h),
            0;
        RETURN;
    END IF;

    RETURN QUERY SELECT TRUE, NULL::TEXT, 0,
        GREATEST(0, p_10m_limit - v_hits_10m),
        GREATEST(0, p_1h_limit - v_hits_1h),
        GREATEST(0, p_daily_limit - v_hits_daily);
END;
$$;

REVOKE ALL ON FUNCTION public.consume_voice_quota(TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.consume_voice_quota(TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER) FROM anon;
REVOKE ALL ON FUNCTION public.consume_voice_quota(TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.consume_voice_quota(TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER) TO service_role;


-- -------------------------------------------------------------------------
-- register_voice_session
--
-- Admits or rejects a new session for a client. A per-client advisory lock
-- serialises the count-then-insert so two simultaneous requests from the same
-- IP cannot both squeeze under the cap.
--
-- Two different clocks are involved and they must not be confused:
--
--   p_expires_at            - technical ceiling. The token cannot be used past
--                             this point, so the row is worthless afterwards.
--   p_active_window_seconds - liveness window. "Is someone probably still on a
--                             call right now."
--
-- The second one is what the concurrency cap counts against. A demo call lasts
-- a minute or two, so the token ceiling (minutes-to-half-an-hour) is a terrible
-- liveness window: a visitor who closes a tab mid-call would otherwise be
-- refused for the full token lifetime. That is a hard lockout on a public demo,
-- which is the one outcome worth designing against.
-- -------------------------------------------------------------------------

-- The signature changed when the active-window parameter was added, and
-- CREATE OR REPLACE cannot remove or retype parameters: it would silently
-- create a second overload with the same name, leaving supabase-js to pick one
-- arbitrarily. Drop the old signature explicitly so exactly one exists.
DROP FUNCTION IF EXISTS public.register_voice_session(UUID, TEXT, TEXT, TIMESTAMPTZ, INTEGER);

CREATE OR REPLACE FUNCTION public.register_voice_session(
    p_session_id UUID,
    p_ip_hash TEXT,
    p_model TEXT,
    p_expires_at TIMESTAMPTZ,
    p_max_concurrent INTEGER,
    p_active_window_seconds INTEGER
)
RETURNS TABLE (admitted BOOLEAN, active_count INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_active INTEGER;
BEGIN
    IF p_active_window_seconds < 1 THEN
        RAISE EXCEPTION 'active window seconds must be positive';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext(p_ip_hash));

    SELECT COUNT(*) INTO v_active
    FROM public.voice_sessions s
    WHERE s.ip_hash = p_ip_hash
      AND s.closed_at IS NULL
      -- Liveness: recently started and never closed. This is the line that
      -- frees an abandoned tab's slot in minutes rather than in half an hour.
      AND s.created_at > NOW() - make_interval(secs => p_active_window_seconds)
      -- Belt and braces, in case the window is ever configured longer than the
      -- token ceiling: a row past expires_at can never be a live session.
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

REVOKE ALL ON FUNCTION public.register_voice_session(UUID, TEXT, TEXT, TIMESTAMPTZ, INTEGER, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.register_voice_session(UUID, TEXT, TEXT, TIMESTAMPTZ, INTEGER, INTEGER) FROM anon;
REVOKE ALL ON FUNCTION public.register_voice_session(UUID, TEXT, TEXT, TIMESTAMPTZ, INTEGER, INTEGER) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.register_voice_session(UUID, TEXT, TEXT, TIMESTAMPTZ, INTEGER, INTEGER) TO service_role;


-- -------------------------------------------------------------------------
-- close_voice_session
--
-- Frees the client's slot as soon as the browser reports the call is over.
-- The ip_hash condition means a caller can only close its own session, even
-- if it somehow guesses another UUID.
-- -------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.close_voice_session(
    p_session_id UUID,
    p_ip_hash TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_updated INTEGER;
BEGIN
    UPDATE public.voice_sessions
    SET closed_at = NOW()
    WHERE session_id = p_session_id
      AND ip_hash = p_ip_hash
      AND closed_at IS NULL;

    GET DIAGNOSTICS v_updated = ROW_COUNT;
    RETURN v_updated > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.close_voice_session(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.close_voice_session(UUID, TEXT) FROM anon;
REVOKE ALL ON FUNCTION public.close_voice_session(UUID, TEXT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.close_voice_session(UUID, TEXT) TO service_role;


-- -------------------------------------------------------------------------
-- prune_voice_limits
--
-- Housekeeping. The tables are self-limiting in practice (the global daily
-- issuance ceiling caps rows at a few thousand per day), but stale rows should
-- not accumulate forever.
--
-- Run manually, or schedule with pg_cron:
--   SELECT cron.schedule('prune-voice-limits', '0 4 * * *',
--                        'SELECT public.prune_voice_limits(30)');
-- -------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.prune_voice_limits(p_retain_days INTEGER DEFAULT 30)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_deleted INTEGER := 0;
    v_removed INTEGER;
BEGIN
    DELETE FROM public.voice_sessions
    WHERE created_at < NOW() - make_interval(days => p_retain_days);
    GET DIAGNOSTICS v_removed = ROW_COUNT;
    v_deleted := v_deleted + v_removed;

    -- Counters older than two days can never be consulted again by any window
    -- the application uses (the longest is 24 hours).
    DELETE FROM public.rate_limit_counters
    WHERE window_start < NOW() - INTERVAL '2 days';
    GET DIAGNOSTICS v_removed = ROW_COUNT;
    v_deleted := v_deleted + v_removed;

    RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.prune_voice_limits(INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.prune_voice_limits(INTEGER) FROM anon;
REVOKE ALL ON FUNCTION public.prune_voice_limits(INTEGER) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.prune_voice_limits(INTEGER) TO service_role;


-- -------------------------------------------------------------------------
-- Reporting view for the admin panel (Phase 1 of the build plan).
-- -------------------------------------------------------------------------

CREATE OR REPLACE VIEW public.voice_session_daily AS
SELECT
    date_trunc('day', created_at) AS day,
    COUNT(*) AS issued,
    COUNT(*) FILTER (WHERE closed_at IS NOT NULL) AS closed_by_client,
    COUNT(DISTINCT ip_hash) AS distinct_clients
FROM public.voice_sessions
GROUP BY 1
ORDER BY 1 DESC;

REVOKE ALL ON public.voice_session_daily FROM anon;
REVOKE ALL ON public.voice_session_daily FROM authenticated;
GRANT SELECT ON public.voice_session_daily TO service_role;
