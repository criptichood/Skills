# Data map

Everything in the policy comes from here. Do this before writing a sentence.

## 1. Scan the codebase

Look for:

- **Auth**: sign-up, sign-in, OAuth, invites, sessions, cookies. Fields stored on the user (name, email, phone, job title).
- **Database**: every table and column that holds personal data or content. Roles and membership. Soft-delete/recycle bins.
- **Object storage**: buckets, prefixes, what kinds of files (photos, thumbnails, audio, plans), signing, retention.
- **Third parties**: AI providers, email, payments, analytics, maps, error tracking, CDNs. Read the dependency list and the API routes.
- **Cookies and local storage**: names, purpose, lifetime.
- **Logs**: what is logged and for how long; make sure no secrets, tokens or full payloads are logged.
- **Sharing**: guest links, public links, tokens, what a visitor can see.

## 2. Fill the table

| Data | Example | Source | Purpose | Legal basis | Recipients | Retention | Region |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Account identifiers | name, email, phone | user | sign-in, support | contract | auth provider, email | while account exists | all |
| Profile | job title, company role | user/admin | personalization, permissions | contract | database | while account exists | all |
| Project content | logs, reports, schedule | user | provide the service | contract | database | until deleted + backup window | all |
| Media | site photos, audio | user | display, share, AI briefing | contract / consent | object storage, AI provider (on request) | plan-based | all |
| Annotations | pins, replies, approvals | staff/client | collaboration | contract | database | with report | all |
| Usage/logs | requests, errors, IP-derived keys | automatic | security, reliability | legitimate interests | hosting | short period | all |
| Payment | plan, invoice ids | buyer | billing | contract + legal | payment processor | statutory period | all |
| Marketing email | email, preferences | user | notifications | consent / soft opt-in | email provider | until opt-out | UK/EU |

## 3. Subprocessor template

| Provider | Service | Data | Region |
| --- | --- | --- | --- |
| [[SUPABASE]] | auth, database | account, content | [[REGION]] |
| [[CLOUDFLARE]] | hosting, object storage | content, media, logs | [[REGION]] |
| [[GOOGLE]] | Gemini AI text/speech | text or audio you ask to process | [[REGION]] |
| [[RESEND]] | transactional email | email, name | [[REGION]] |
| [[PAYMENTS]] | card payment | billing contact, invoice | [[REGION]] |

Update this list whenever a dependency that touches user data is added or removed.

## 4. Questions that must be answered before drafting

- Who is the legal entity, and where is it registered? `[[ENTITY]]`
- What contact address (email and postal, for CAN-SPAM)? `[[CONTACT]]`
- What jurisdiction governs the terms? `[[JURISDICTION]]`
- Does any customer data leave the user's region? Which regions?
- Is AI processing optional per action, or automatic?
- What is the plan-based retention? Is it in the pricing page?
- Is there a cookie banner today? Does any tracker load before consent?
- Can a user delete everything themselves, or only with support?

Anything unanswered goes in the owner's open-questions list, not into a guessed sentence.
