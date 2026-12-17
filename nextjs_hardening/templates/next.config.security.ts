import type { NextConfig } from "next";

// ---------------------------------------------------------------------------
// Security headers.
//
// Copy the `headers()` block into your next.config.ts. Adjust the domain lists
// in `cspDirectives` for whatever your site actually loads: an over-permissive
// CSP is worse than none, because it looks like protection.
//
// Two decisions worth keeping:
//
// 1. CSP ships as Report-Only first. It logs violations to the console and
//    blocks nothing, so it cannot break the site while you validate it. Once the
//    console is clean on your important pages, rename the header to
//    `Content-Security-Policy` to enforce it.
//
// 2. `frame-ancestors 'none'` plus `X-Frame-Options: DENY` are both present on
//    purpose. The header is for old browsers, the directive is the real one.
// ---------------------------------------------------------------------------

const isDev = process.env.NODE_ENV !== "production";

const cspDirectives = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    // 'unsafe-inline' is here because Next injects inline bootstrap scripts.
    // Moving to nonces removes it. `blob:` is only needed if you build an
    // AudioWorklet at runtime, as the voice client does.
    `script-src 'self' 'unsafe-inline' blob:${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob:",
    // Add your API hosts here: Supabase, an AI provider, analytics.
    "connect-src 'self'",
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "frame-src 'self'",
].join("; ");

const nextConfig: NextConfig = {
    async headers() {
        return [
            {
                source: '/(.*)',
                headers: [
                    { key: 'X-Frame-Options', value: 'DENY' },
                    { key: 'X-Content-Type-Options', value: 'nosniff' },
                    { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
                    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
                    // microphone=(self) is required if you ship browser voice.
                    // Everything else is closed by default.
                    {
                        key: 'Permissions-Policy',
                        value: 'camera=(), microphone=(self), geolocation=(), interest-cohort=()',
                    },
                    // Only meaningful over HTTPS. Two years, subdomains, preload.
                    {
                        key: 'Strict-Transport-Security',
                        value: 'max-age=63072000; includeSubDomains; preload',
                    },
                    { key: 'Content-Security-Policy-Report-Only', value: cspDirectives },
                    { key: 'Vary', value: 'Accept' },
                ],
            },
        ];
    },
};

export default nextConfig;
