# Cookies and consent

## 1. First, inventory

For every cookie, localStorage entry and script, record: name, set by (first or third party), purpose, lifetime, category.

| Category | Examples | Consent? |
| --- | --- | --- |
| Strictly necessary | auth session, CSRF, load balancer, theme preference | No (EU/UK) |
| Preferences | language, sidebar state | Usually no if user-set, otherwise yes |
| Analytics | product analytics, heatmaps | Yes in EU/UK |
| Marketing | ad pixels, retargeting | Yes in EU/UK |

Cloudflare Web Analytics is cookieless and aggregate: it usually does not need a banner, but it must not set tracking cookies or fingerprints.

## 2. When is a banner required?

- **EU/UK**: if any non-essential cookie or tracker runs, you need prior consent, with reject as easy as accept. No pre-ticked boxes. No loading analytics before consent. Consent must be as easy to withdraw as to give.
- **US**: generally no banner, but honor Global Privacy Control where your state law requires it, and keep the "Do Not Sell or Share" link if you sell or share.
- **If there are no non-essential trackers, do not add a banner.** It adds friction for nothing.

## 3. Banner requirements (EU/UK)

- Accept all / Reject all at the same level and visual weight.
- Granular categories, off by default.
- No legitimate-interest backdoor for advertising.
- Closing with X = reject, not accept.
- Remember the choice; re-ask when the policy changes.
- Block scripts until consent (use a consent manager or data-attribute loader).
- Link to the cookie notice and privacy policy.

## 4. Implementation notes

- Prefer first-party, cookieless analytics to avoid the problem entirely.
- If using a vendor, check whether it supports consent mode and GPC.
- Do not use a consent wall that blocks the product for essential use; it is not valid consent.
- Test with a fresh profile: no analytics request may fire before consent.

## 5. Cookie notice outline

1. What cookies are.
2. Table by category: name, provider, purpose, lifetime.
3. How to change or withdraw consent.
4. Browser settings link.
5. Effective date and contact.

## 6. Common mistakes

- Banner shown, trackers load anyway.
- "By continuing to browse you accept" - not consent.
- Only an accept button, reject hidden in settings.
- Analytics plus an ad pixel in one "analytics" category.
- Cookie notice listing cookies that were removed years ago.
