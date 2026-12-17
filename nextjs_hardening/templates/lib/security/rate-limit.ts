/**
 * In-memory fixed-window rate limiter.
 *
 * This is the fallback path only. The authoritative limiter is
 * `lib/security/shared-limits.ts`, which counts in Postgres so the limit is
 * shared across every serverless instance.
 *
 * This module still matters because:
 *   - local development may not have Supabase credentials, and
 *   - if the shared store is unreachable we would rather degrade to
 *     per-instance counting than hand out unlimited tokens.
 */

interface Bucket {
    count: number;
    resetAt: number;
}

const MAX_TRACKED_KEYS = 5000;

const buckets = new Map<string, Bucket>();

function prune(now: number): void {
    if (buckets.size <= MAX_TRACKED_KEYS) return;

    for (const [key, bucket] of buckets) {
        if (bucket.resetAt <= now) buckets.delete(key);
    }

    // Still too large after dropping expired entries: clear the oldest.
    if (buckets.size > MAX_TRACKED_KEYS) {
        const overflow = buckets.size - MAX_TRACKED_KEYS;
        let removed = 0;
        for (const key of buckets.keys()) {
            buckets.delete(key);
            if (++removed >= overflow) break;
        }
    }
}

export interface RateLimitResult {
    allowed: boolean;
    remaining: number;
    retryAfterSeconds: number;
}

export function consume(key: string, limit: number, windowMs: number): RateLimitResult {
    const now = Date.now();
    prune(now);

    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
        buckets.set(key, { count: 1, resetAt: now + windowMs });
        return { allowed: true, remaining: Math.max(0, limit - 1), retryAfterSeconds: 0 };
    }

    if (existing.count >= limit) {
        return {
            allowed: false,
            remaining: 0,
            retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
        };
    }

    existing.count += 1;
    return { allowed: true, remaining: Math.max(0, limit - existing.count), retryAfterSeconds: 0 };
}
