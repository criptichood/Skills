import { timingSafeEqual } from 'node:crypto';

/**
 * The admin key check for the publish endpoint.
 *
 * The version this replaces was one line:
 *
 *     return request.headers.get('Authorization') === `Bearer ${ADMIN_KEY}`;
 *
 * Three things were wrong with it.
 *
 * 1. When `BLOG_ADMIN_KEY` is unset, the template literal becomes the string
 *    'Bearer undefined', and the comparison succeeds for anyone who sends that
 *    exact header. A build without the secret was an open publishing endpoint.
 *
 * 2. `===` on strings short-circuits at the first differing byte. The timing
 *    difference is tiny over a network but it is measurable with enough samples,
 *    and there is no reason to accept it when a constant-time compare is four
 *    lines.
 *
 * 3. The header name was `Authorization`, and `Headers.get` is case-insensitive,
 *    so that part was fine. The key was also compared with a trailing space and
 *    no trim, so `Bearer key ` failed while `Bearer key` worked.
 *
 * This runs on the Node runtime. Route handlers default to it, and the service
 * role client needs it anyway, so `node:crypto` is always available.
 */

/** Below this a key is a placeholder, not a secret. */
const MIN_KEY_LENGTH = 24;

export interface AdminKeyResult {
    ok: boolean;
    /** For the log only. Never send this to the client. */
    reason?: string;
}

export function checkAdminKey(request: Request): AdminKeyResult {
    const expected = process.env.BLOG_ADMIN_KEY;

    // Fail closed. An unset or stub key must reject everything, not accept
    // 'Bearer undefined'.
    if (!expected || expected.length < MIN_KEY_LENGTH) {
        return { ok: false, reason: 'BLOG_ADMIN_KEY is unset or shorter than 24 characters' };
    }

    const header = request.headers.get('authorization');
    if (!header) return { ok: false, reason: 'Missing Authorization header' };

    const prefix = 'Bearer ';
    if (!header.startsWith(prefix)) return { ok: false, reason: 'Authorization is not a bearer token' };

    const provided = header.slice(prefix.length).trim();
    if (!provided) return { ok: false, reason: 'Empty bearer token' };

    const actual = Buffer.from(provided, 'utf8');
    const wanted = Buffer.from(expected, 'utf8');

    // timingSafeEqual throws on a length mismatch, and the throw itself leaks the
    // length. Burn the same comparison against the expected value instead, so a
    // wrong-length guess costs what a wrong-content guess costs.
    if (actual.length !== wanted.length) {
        timingSafeEqual(wanted, wanted);
        return { ok: false, reason: 'Key length mismatch' };
    }

    return timingSafeEqual(actual, wanted)
        ? { ok: true }
        : { ok: false, reason: 'Key mismatch' };
}

/**
 * A body limit for the publish endpoint.
 *
 * `await request.json()` will happily buffer whatever it is given. A publish
 * body is a title, an excerpt and an article, so a megabyte is already generous
 * and ten megabytes is an attack.
 */
export const MAX_BODY_BYTES = 1_000_000;

export function isBodyTooLarge(request: Request): boolean {
    const declared = request.headers.get('content-length');
    if (!declared) return false;

    const bytes = Number(declared);
    return Number.isFinite(bytes) && bytes > MAX_BODY_BYTES;
}
