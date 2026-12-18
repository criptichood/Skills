# Review checklist

Run before publishing or handing to a lawyer.

## Facts and placeholders

- [ ] Entity name, registered address, contact email and jurisdiction are real values, not `[[PLACEHOLDER]]`.
- [ ] Effective date is today and differs per document only if intended.
- [ ] Product name and URL are correct and match the deployment (not an old domain).
- [ ] Pricing, plan names and retention match the pricing page.

## Consistency across documents

- [ ] Same contact email in privacy, terms and security.
- [ ] Same subprocessor list in privacy, security and any DPA.
- [ ] Same retention periods in privacy, terms, pricing and the recycle bin behavior.
- [ ] Deletion and account-termination language agrees everywhere.
- [ ] Share-link behavior described the same way in privacy and terms.
- [ ] The security page does not reveal internal architecture (claim names, policies, token formats, TTLs).

## Region coverage

- [ ] A block exists for every target region (US, UK, EU) or the policy says which law applies.
- [ ] US: categories of PI, no-sale statement, rights process, agent, non-discrimination, minors.
- [ ] UK: ICO complaint route, legal bases, PECR for cookies/email.
- [ ] EU: Art. 13 items, representative if needed, transfers, supervisory authority.
- [ ] Consumer-sale rules if you sell to consumers (withdrawal, renewal).

## Claims and honesty

- [ ] Only certifications you actually hold are named.
- [ ] No "end-to-end encrypted" unless true.
- [ ] No "never shares data" next to a subprocessor list.
- [ ] AI features described with the provider and the caveat that output can be wrong.
- [ ] No legal advice pretending to be fact ("this is fully compliant").

## Technical reality

- [ ] No tracker loads before consent where consent is required.
- [ ] The data map covers every table, bucket and third party that holds personal data.
- [ ] Logs do not contain tokens, passwords or full payloads.
- [ ] Media links are short-lived and scoped; public share links are intentional.
- [ ] Account deletion actually deletes (or schedules) what the policy says.

## Publishing

- [ ] Pages are reachable (footer links, no dead route) and return 200.
- [ ] Pages scroll on mobile and in embedded browsers.
- [ ] Links between policy pages are relative, so a domain change needs no edit.
- [ ] The owner has the list of open questions.
- [ ] A lawyer has reviewed before commercial launch.
