import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/site';

/**
 * robots.txt.
 *
 * The sitemap line is the part that matters. Without it a crawler still finds
 * the sitemap eventually, but "eventually" is measured in weeks, and a blog that
 * publishes three times a day does not have weeks.
 *
 * Disallow only what is genuinely private. Blocking `/api/` is fine. Blocking
 * `/_next/` stops Google from fetching the CSS it needs to render mobile pages,
 * which is a real ranking problem and a common mistake.
 */

export default function robots(): MetadataRoute.Robots {
    return {
        rules: [
            {
                userAgent: '*',
                allow: '/',
                disallow: ['/api/'],
            },
        ],
        sitemap: `${SITE_URL}/sitemap.xml`,
        host: SITE_URL,
    };
}
