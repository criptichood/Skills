/**
 * Site constants, read once.
 *
 * The sitemap, the metadata and the JSON-LD all need the canonical origin. When
 * each file hardcodes its own `https://...` string, a staging deploy publishes
 * production canonicals and a rebrand leaves stale URLs in the sitemap for
 * months.
 *
 * Set NEXT_PUBLIC_SITE_URL in every environment, including local, so the value
 * is explicit rather than inherited from whatever happened to be there.
 */

export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'https://example.com').replace(/\/+$/, '');

export const SITE_NAME = process.env.NEXT_PUBLIC_SITE_NAME || 'Your Site';

export function absoluteUrl(path: string): string {
    return `${SITE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}
