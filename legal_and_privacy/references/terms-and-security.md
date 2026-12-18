# Terms and security page

## Part 1: Terms of service

### Skeleton

1. **Agreement and acceptance** - who the counterparty is, acceptance by use, age (18+), capacity to bind a company.
2. **Accounts and roles** - responsibility for credentials, company/client roles, invites, no account sharing, compromise reporting.
3. **Your content** - you own it; a limited licence to host, process, transmit and display it to run the service; thumbnail/AI processing; deletion ends it except backups.
4. **Share links and guest access** - read-only walks, open links are your choice, client accounts can reply or approve on projects they belong to.
5. **Acceptable use** - unlawful content, no cross-tenant probing, no harassment, no resale, suspension for abuse.
6. **AI features** - output can be wrong; review before use.
7. **Plans and payment** - pricing page is authoritative, taxes, renewal, refunds only per law, suspension on failed payment, price-change notice.
8. **Availability and changes** - no SLA unless agreed in writing, maintenance, third-party outages.
9. **Intellectual property** - ours: software, design, brand; yours: content; feedback licence; open-source components keep their licences.
10. **Disclaimers** - "as is", not professional advice (engineering, legal, safety, financial) for tools used at a jobsite.
11. **Limitation of liability** - cap at 12 months of fees (or a small fixed amount), no indirect damages, carve-outs for non-limitable liability.
12. **Indemnity** - user content and breaches.
13. **Termination** - self-serve deletion, suspension for breach, surviving sections.
14. **Governing law and disputes** - jurisdiction, consumer protections preserved.
15. **Changes and contact**.

### Rules

- Terms must not contradict the privacy policy (deletion, retention, sharing).
- Do not promise 99.9% uptime unless you actually commit to it.
- Keep the liability cap and the disclaimer visible in the same document; do not bury them only in a checkout checkbox.
- For business customers, offer a DPA and subprocessor list; for EU/UK, SCCs/IDTA are expected.
- Consumer sales add withdrawal and auto-renewal rules; if you sell only to businesses, say so.

## Part 2: Security page

Public trust page, high level only. Never publish internal architecture: claim names, policy names, token formats, exact TTLs, table names, or rate-limit numbers.

### Skeleton

1. **Approach** - access control is enforced in the database and server, not just the UI.
2. **Isolation and access** - multi-tenant separation, server-verified sessions, role checks, suspension, revocable scoped tokens.
3. **Your media** - object storage, short-lived scoped links, upload validation.
4. **Share links** - random tokens, off by default, revocable, drafts hidden.
5. **Operations** - TLS, rate limits, request validation, dependency updates, limited production access.
6. **What we do not claim** - no SOC 2/ISO unless certified; no perfection warranty.
7. **Data deletion** - recycle bin, backups.
8. **Report a vulnerability** - contact, safe-harbor-ish expectations, no promised bounty unless real.

### Honesty rules

- "Encryption in transit (TLS)" is true for any hosted app; "end-to-end encrypted" is only true if you cannot read the data - do not use it loosely.
- Only claim certifications you hold. "Aligned with" is not "certified".
- Do not describe your RLS policies or claim names in public; describe the outcome ("each company sees only its own data").
- Do not say "we never share data": list subprocessors instead.
- Keep the security page consistent with the privacy policy's subprocessor list and deletion terms.
