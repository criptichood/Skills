---
name: Legal & Privacy
description: Draft and review privacy policies, terms of service, security pages and cookie notices for web apps and SaaS across the US, UK and EU. Use when a product needs legal pages, when a policy must be updated after a feature or subprocessor change, when deciding whether a cookie banner is required, or when checking that legal, security and pricing copy agree with what the code actually does.
---

# Legal & Privacy

Not legal advice, and not a substitute for a lawyer. This skill produces consistent, honest drafts from what the product actually does, ready for professional review before launch.

Read this file first. Load the reference that matches the task.

| Reference | Use when |
| --- | --- |
| `references/region-matrix.md` | Choosing which laws apply to the target market (US, UK, EU, multi-region) |
| `references/data-map.md` | Starting from a codebase and you need the data inventory first |
| `references/privacy-policy.md` | Writing or reviewing the privacy policy |
| `references/terms-and-security.md` | Writing terms of service, a security page or a DPA summary |
| `references/cookies-and-consent.md` | Deciding whether a banner is needed and what it must do |
| `references/review-checklist.md` | Final pass before publishing |

## Core rules

1. **Data map first.** Never write a policy from imagination. Inventory auth, database tables, object storage, third parties, cookies, logs and payments (see `data-map.md`).
2. **Never invent a fact.** Entity name, address, jurisdiction, contact email, certifications: if it is not known, write `[[PLACEHOLDER: what is needed]]` and list it for the owner.
3. **Region profiles, not one global blob.** Write one document and switch regional blocks by target market. A multi-region product includes US + UK + EU blocks.
4. **Stay consistent.** The same email, entity, subprocessor list and retention periods must appear in privacy, terms, security and pricing. Run `review-checklist.md` at the end.
5. **Honest claims only.** No "bank-level security", no SOC 2 or ISO claim without the certificate, no "we never share data" when subprocessors exist.
6. **Describe the real product.** AI features, guest links, client accounts, media storage and retention must match the code, not the ambition.
7. **Plain language.** Short sentences, second person, defined terms in one place.
8. **Keep legal prose out of the codebase.** Drafts can live as app pages or on a private board; do not turn the README into a policy document.

## Workflow

1. **Inventory** the product (`data-map.md`): data, sources, purposes, recipients, retention, regions.
2. **Pick region profiles** (`region-matrix.md`): US, UK, EU, or a combination. Default to the market you sell into; add blocks when users can come from elsewhere.
3. **Draft the privacy policy** (`privacy-policy.md`) with the regional rights blocks.
4. **Draft terms and security** (`terms-and-security.md`) and make them agree with the policy.
5. **Cookies/consent** (`cookies-and-consent.md`): only if non-essential trackers exist.
6. **Review** with `review-checklist.md`, then hand to a lawyer.

## Output shape

- Privacy policy, terms of service, security page, cookie notice (if needed), subprocessor list, retention table.
- One place for shared facts (entity, contact, jurisdiction, effective date) so every page reads from it.
- A short list of open questions for the owner (placeholders, decisions).

## Anti-patterns

- Copying another company's policy and changing the name.
- Listing a subprocessor in privacy but not in security (or the reverse).
- Claiming GDPR compliance while loading analytics before consent.
- Retention that contradicts the pricing page or the recycle bin.
- A security page that publishes internal architecture (claim names, token formats, policy names): describe controls at a high level.
- A US-only policy for a product with EU visitors, or an EU-only policy for a US-first product.
