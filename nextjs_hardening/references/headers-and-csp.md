# Headers and CSP

Seven headers, one `headers()` block in `next.config.ts`. They apply to every
route, including the ones you forget about.

```ts
async headers() {
    return [{
        source: '/(.*)',
        headers: [
            { key: 'X-Frame-Options', value: 'DENY' },
            { key: 'X-Content-Type-Options', value: 'nosniff' },
            { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
            { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
            { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=(), interest-cohort=()' },
            { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
            { key: 'Content-Security-Policy-Report-Only', value: cspDirectives },
        ],
    }];
}
```

## What each one buys

| Header | Stops | Notes |
| --- | --- | --- |
| `X-Frame-Options: DENY` | clickjacking | legacy fallback for `frame-ancestors` |
| `X-Content-Type-Options: nosniff` | MIME confusion | stops an upload being executed as script |
| `Referrer-Policy` | leaking URLs to third parties | `strict-origin-when-cross-origin` sends the origin, not the path |
| `Permissions-Policy` | silent camera, mic, geolocation | deny by default, open one feature if needed |
| `HSTS` | SSL stripping on the first request | only meaningful over HTTPS, and hard to undo |
| `X-Permitted-Cross-Domain-Policies` | Flash and PDF cross-domain reads | obsolete, still free |
| CSP | XSS impact | the hard one |

`microphone=(self)` is required if you ship browser voice. Everything else stays
closed. Do not open `camera` or `geolocation` "just in case".

`Strict-Transport-Security` with `preload` is a one-way door: browsers cache it
for two years. Do not add `preload` until you are certain every subdomain is
HTTPS-only.

## CSP: report first, enforce later

```ts
{ key: 'Content-Security-Policy-Report-Only', value: cspDirectives }
```

Report-Only logs violations to the console and blocks nothing. That is the only
safe way to roll out a CSP on a site you did not write every line of.

The rollout:

1. Ship Report-Only.
2. Open the console on every important page: home, a blog post, the chat, a
   voice call, checkout.
3. Fix or allowlist each violation until the console is clean.
4. Rename the header to `Content-Security-Policy`.
5. Keep a Report-Only copy for a week in case something was missed.

Step 2 is the one people skip, and it is the whole point. A CSP that breaks a
payment flow costs more than the XSS it prevented.

## Writing the directives

```ts
const cspDirectives = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "frame-src 'self'",
].join('; ');
```

`default-src 'self'` is the base. Every other directive narrows or widens it, so
start from `'self'` and add hosts one at a time as the console demands.

### `'unsafe-inline'` in script-src

Next injects inline bootstrap scripts, so `'unsafe-inline'` is usually required
unless you move to nonces. It weakens the XSS protection substantially: an
injected `<script>` can run. It still blocks `evil.com` script hosts, which is
worth something.

If you want to remove it, Next supports a nonce via middleware. That is a real
project, not a config tweak, and it breaks static optimisation on affected pages.

### `blob:` is a smell

`blob:` in `script-src` or `worker-src` usually means something builds code at
runtime. The voice client does exactly this: it creates an `AudioWorklet` from a
Blob URL. Serving that worklet as a static file under `public/` lets you drop
`blob:` entirely.

If you see `blob:` in your CSP, find out what needs it. Do not add it because a
console error said so.

### `connect-src` is where you list your APIs

```
"connect-src 'self' https://*.supabase.co wss://generativelanguage.googleapis.com"
```

Both `https:` and `wss:` for anything that opens a WebSocket. Missing `wss:`
produces a CSP violation that looks like a network failure.

## Verifying

```bash
node scripts/verify-headers.mjs
```

Against the deployed site, not just localhost. The script checks every header
above, that the CSP contains the four directives that matter, that
`'unsafe-eval'` is absent in production, and that no API key pattern appears in
the HTML or in the serialised page props.

## Things that look like headers but are not

- **Rate limiting**: a header cannot rate limit. See `rate-limiting.md`.
- **`Cache-Control: private` on anything user-specific**, otherwise a CDN will
  serve one visitor's response to another.
- **`Content-Signal` / robots-style AI directives**: opt-out signals, not
  security controls. Worth setting, but do not count them as protection.
