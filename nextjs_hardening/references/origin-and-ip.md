# Origin and client identity

Two questions every sensitive endpoint has to answer: *did this come from my
site*, and *who is asking*. Both answers are weaker than they look, and both are
worth getting right because they are the cheap half of abuse prevention.

## What Origin verification is and is not

`Origin` and `Referer` are client-controlled. Anyone with curl sets them freely.
So this is **not** authentication and must never be the only thing protecting a
secret. What it does stop:

- a bare `curl` with no headers, in production
- a cross-site `fetch` from someone else's page
- the substring bug, where `includes('example')` also matches `example.evil.com`

What it does not stop: a script that sets the header. That is why the endpoint it
guards should return something short-lived rather than a long-lived credential.

```ts
export type OriginCheck =
    | { ok: true }
    | { ok: false; reason: 'missing-origin' | 'origin-not-allowed' | 'cross-site' };
```

Three failure reasons, not a boolean. The reason goes into a server log, never
into the response body.

## Exact match, normalised

```ts
function normalizeOrigin(value: string): string {
    return value.trim().replace(/\/+$/, '').toLowerCase();
}

getAllowedOrigins().includes(normalized)
```

An array membership test, never `includes()` on a string. Trailing slashes and
case are normalised first, because `https://Site.com/` and `https://site.com` are
the same origin to a browser and must be to you.

## `Sec-Fetch-Site` is the one you cannot forge

```ts
if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return { ok: false, reason: 'cross-site' };
}
```

Browsers set this and page scripts cannot override it. `none` means the user
typed the URL or used a bookmark, which is legitimate. Anything else, including
`same-site`, means the request came from a different origin and is refused.

Check it **before** the `Origin` header, so a request that looks acceptable but
arrived cross-site is still refused.

## Missing `Origin` only in development

```ts
if (!origin) {
    return isProduction ? { ok: false, reason: 'missing-origin' } : { ok: true };
}
```

Non-browser clients omit `Origin` entirely. Production must refuse them; local
scripts and tests must not. Keying this on `NODE_ENV` rather than a custom flag
means the behaviour follows the deployment automatically.

The trap: `next start` locally is still `NODE_ENV=production`, so local smoke
tests against a production build need `ALLOWED_ORIGINS=http://localhost:3000`.
Expect to hit this once.

## Vercel previews without opening `*.vercel.app`

```ts
const hosts = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL]
    .filter(Boolean)
    .map((value) => `https://${value}`);
```

Preview deployments get their own origins. Adding these two env values keeps
previews working without allowlisting `*.vercel.app`, which would let anyone host
a page that can call your endpoint.

On any other host, drop this function and read the allowlist from
`ALLOWED_ORIGINS` plus a hardcoded production default.

## Client IP

```ts
x-vercel-forwarded-for  ->  x-real-ip  ->  x-forwarded-for[0]  ->  cf-connecting-ip
```

That order is deliberate.

- On Vercel, `x-forwarded-for` is overwritten at the edge and external values are
  not forwarded, so it cannot be spoofed.
- `x-vercel-forwarded-for` carries the same value and survives an extra proxy in
  front, such as Cloudflare, so prefer it.
- Elsewhere, the first `x-forwarded-for` hop is the client.

Take the **first** comma-separated hop, not the last. Proxies append, so the last
entry is the proxy you already know about.

If you are behind an untrusted proxy chain, none of this is trustworthy. Use the
header your own edge sets, and nothing else.

## Never store the raw IP

```ts
createHash('sha256').update(ip).digest('hex').slice(0, 12);
```

Twelve hex characters, 48 bits. Enough to bucket requests per client, useless for
recovering the address. The hash appears in tables, logs and rate-limit keys; the
raw IP appears nowhere.

This is unsalted, so two deployments holding the same IP can correlate. Acceptable
when the hash only ever lives in your own tables. If that changes, add a
deployment-specific salt.

## Where this goes

| Endpoint | Needs |
| --- | --- |
| Anything returning a credential or token | origin check, IP hash, rate limit |
| Public form POST | origin check, submission guard |
| Public read-only JSON | nothing, but cache it |
| Server action | it is a public endpoint, treat it like an API route |

That last row catches people. A `"use server"` action is reachable by anyone who
can guess its id. It needs the same validation as a route handler.
