/**
 * Request origin verification for sensitive endpoints.
 *
 * Origin and Referer headers are client-controlled, so this is not
 * authentication. It exists to stop the trivial cases: a bare curl, a
 * cross-site fetch from another origin, and the substring mistakes that naive
 * implementations make ("example" also matches "example.evil.com").
 *
 * Real protection comes from the fact that the endpoint returns a short-lived,
 * single-use token instead of a long-lived API key.
 */

import { createHash } from 'crypto';

const PRODUCTION_ORIGINS = (process.env.PRODUCTION_ORIGINS ?? 'https://example.com,https://www.example.com')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function normalizeOrigin(value: string): string {
    return value.trim().replace(/\/+$/, '').toLowerCase();
}

/**
 * Vercel sets these per deployment. Adding them means preview and branch
 * deployments work out of the box without allowing arbitrary *.vercel.app
 * origins, which would let anyone host a page that can mint tokens.
 */
function vercelDeploymentOrigins(): string[] {
    const hosts = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL]
        .filter((value): value is string => Boolean(value))
        .map((value) => `https://${value}`);

    return hosts.map(normalizeOrigin);
}

export function getAllowedOrigins(): string[] {
    const fromEnv = (process.env.ALLOWED_ORIGINS ?? '')
        .split(',')
        .map(normalizeOrigin)
        .filter(Boolean);

    return Array.from(
        new Set([
            ...PRODUCTION_ORIGINS.map(normalizeOrigin),
            ...vercelDeploymentOrigins(),
            ...fromEnv,
        ])
    );
}

function isLocalOrigin(origin: string): boolean {
    try {
        const { hostname, protocol } = new URL(origin);
        if (protocol !== 'http:' && protocol !== 'https:') return false;
        return LOCAL_HOSTS.has(hostname);
    } catch {
        return false;
    }
}

export type OriginCheck =
    | { ok: true }
    | { ok: false; reason: 'missing-origin' | 'origin-not-allowed' | 'cross-site' };

export function verifySameOrigin(request: Request): OriginCheck {
    const isProduction = process.env.NODE_ENV === 'production';
    const origin = request.headers.get('origin');
    const fetchSite = request.headers.get('sec-fetch-site');

    // Browsers set this and scripts cannot forge it. A cross-site value means the
    // request did not come from our own page.
    if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
        return { ok: false, reason: 'cross-site' };
    }

    if (!origin) {
        // Non-browser clients omit Origin entirely. Only tolerated in development
        // so that local scripts and tests keep working.
        return isProduction ? { ok: false, reason: 'missing-origin' } : { ok: true };
    }

    const normalized = normalizeOrigin(origin);

    if (getAllowedOrigins().includes(normalized)) {
        return { ok: true };
    }

    if (!isProduction && isLocalOrigin(normalized)) {
        return { ok: true };
    }

    return { ok: false, reason: 'origin-not-allowed' };
}

/**
 * Best-effort client IP.
 *
 * On Vercel, x-forwarded-for is overwritten at the edge and external values are
 * not forwarded, so it cannot be spoofed. x-vercel-forwarded-for is the same
 * value but survives an additional proxy such as Cloudflare in front of Vercel,
 * so it is preferred. Outside Vercel the first x-forwarded-for hop is the
 * client.
 */
export function getClientIp(request: Request): string {
    const vercelForwarded = request.headers.get('x-vercel-forwarded-for');
    if (vercelForwarded) {
        const first = vercelForwarded.split(',')[0]?.trim();
        if (first) return first;
    }

    const realIp = request.headers.get('x-real-ip');
    if (realIp) return realIp.trim();

    const forwarded = request.headers.get('x-forwarded-for');
    if (forwarded) {
        const first = forwarded.split(',')[0]?.trim();
        if (first) return first;
    }

    return request.headers.get('cf-connecting-ip') ?? 'unknown';
}

/**
 * Stable pseudonymous client identifier.
 *
 * The raw IP is never written to the database or to logs. Twelve hex characters
 * of SHA-256 is enough to bucket requests per client while making the value
 * useless for recovering the address.
 *
 * Note this is not salted: two servers holding the same IP can correlate the
 * hashes. That is acceptable here because the hash only ever appears in our own
 * tables and logs. Add a deployment-specific salt to `update()` if that changes.
 */
export function hashClientIp(ip: string): string {
    return createHash('sha256').update(ip).digest('hex').slice(0, 12);
}

