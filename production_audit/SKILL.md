---
name: production-audit
description: >-
  Full-stack production readiness audit, 0-10 application scorecard, and
  prioritized P0-P3 remediation workflow. Use when asked to audit, rate,
  review, harden, or upgrade an application across code quality, architecture,
  security/auth/RLS, AI/MCP endpoints, database and client-server performance,
  UX reliability, and test/build verification.
---

# Production Readiness Audit & Remediation

## Overview

A structured, evidence-backed 5-phase engineering audit and upgrade workflow:
1. Run read-only discovery across code quality, architecture, security, AI/MCP surfaces (if present), database/client-server flow, and UX reliability.
2. Score the application `0–10` across six dimensions and track all findings in `docs/AUDIT_PLAN.md` with exact `file:line` evidence.
3. Remediate issues in four verified batches (`P0` → `P3`) and publish a final Before/After Scorecard.

Treat the discovery modules as **adaptive lenses, not rigid barriers**: inspect `package.json`, directory layout, and configuration first, then activate only the stack-relevant modules.

## Dependencies

Reuse existing installed skills rather than duplicating their checklists:

| Skill | When to load |
| --- | --- |
| `nextjs_hardening` | Auditing Next.js public APIs, security headers/CSP, origin verification, or running RLS probes. |
| `supabase_rls_and_auth` | Reviewing Supabase auth (`getUser()`), `session.supabase` vs. `service_role`, or tenant isolation. |
| `supabase-postgres-best-practices` | Authoring or reviewing Postgres schema changes, indexes, RLS policies, or query plans. |
| `workers-best-practices` | Inspecting Cloudflare Workers / OpenNext apps with subrequest, CPU, or edge isolate limits. |

## Quick Start

1. Copy [AUDIT_PLAN.md](./templates/AUDIT_PLAN.md) into the target repo at `docs/AUDIT_PLAN.md` (or update an existing `docs/AUDIT_PLAN.md`).
2. Run the baseline scanner against the target repo (writes full JSON to `--output` and prints a concise summary):
   ```powershell
   node <skill-dir>/scripts/scan-baseline.mjs --root <repo-path> --output <report.json>
   ```
3. Follow Phases 1–4 read-only, then apply Phase 5 batches `P0` through `P3`.

## References

Load only the reference needed for the current phase:

| Reference | Use during |
| --- | --- |
| [rubric-and-scorecard.md](./references/rubric-and-scorecard.md) | Phases 1, 4, and 5 (`0–10` scoring rubric, severity → `P0–P3` mapping, Before/After table) |
| [security-and-db.md](./references/security-and-db.md) | Phase 2 & `P0` (auth/proxy guards, IDOR, SSRF, uploads, secret hygiene, SQL/RLS) |
| [ai-and-mcp.md](./references/ai-and-mcp.md) | Phase 3 & `P0` (MCP protocol/tools, token hashing, LLM Zod validation, BYOK keys) |
| [perf-and-reliability.md](./references/perf-and-reliability.md) | Phase 4 & `P1–P3` (indexes, `select('*')` removal, batching, rate limits, caching, `<ErrorBoundary>`) |
| [AUDIT_PLAN.md](./templates/AUDIT_PLAN.md) | Living tracker in the target repository (`docs/AUDIT_PLAN.md`) |

## Utility Script

`scripts/scan-baseline.mjs` uses Node stdlib only and scans a workspace without reading `.env*` files or build outputs:
- `--root <path>` *(required)*: Target repository root.
- `--output <path>` *(required)*: Destination JSON file for full structured metrics (`detectedStack`, `packageScripts`, `oversizedFiles`, `explicitAny`, `relativeParentImports`, `selectStarCalls`, `errorBoundaries`, `testFiles`, `migrations`).
- `--max-lines <number>` *(optional, default `500`)*: Line threshold for flagging oversized source files.

Inspect `--output` selectively rather than dumping long lists into chat.

## Workflow

**Pacing:** Pause after each discovery phase or remediation batch for user confirmation by default, or execute continuously if the user requests a full end-to-end pass.

### Phase 1 (Read-Only) — Code Quality, Standards & Baseline Scorecard
- Run `scan-baseline.mjs` plus the repository's configured checks (`typecheck`, `lint`, `test`, `build`).
- Record exact pass/fail counts and failures verbatim. If a command fails or hangs (for example ESLint scanning `.open-next/**`), diagnose the root cause as a finding and proceed.
- Score the 6 categories (`0–10`) using [rubric-and-scorecard.md](./references/rubric-and-scorecard.md) and write preliminary notes into `docs/AUDIT_PLAN.md`.

### Phase 2 (Read-Only) — Security, Auth, Endpoints & Database/RLS
- Audit middleware/`proxy.ts`, route handlers, server actions, storage/media endpoints, outbound fetches, error handling, and database policies/RPCs via [security-and-db.md](./references/security-and-db.md) and referenced security skills.
- Log every issue as `SEC-##` with `Severity`, `file:line`, reproduction/impact, and concrete fix.

### Phase 3 (Read-Only, Conditional) — AI, MCP & Integration Surfaces
- Skip if `detectedStack.mcp` and `detectedStack.ai` are both false and no LLM/tool endpoints exist.
- Otherwise apply [ai-and-mcp.md](./references/ai-and-mcp.md) and record `MCP-##` / `AI-##` findings with exact `file:line` citations.

### Phase 4 (Read-Only) — DB Queries, Client-Server Flow & Resource Exhaustion
- Trace SQL queries, indexes, loops making external API/storage calls, client query invalidations, search/drag debouncing, and auth/session sync calls using [perf-and-reliability.md](./references/perf-and-reliability.md).
- Record `PERF-##` findings and update the Scorecard to the **Final Pre-Remediation Rating**.

### Phase 5 (Write Mode) — Prioritized Remediation (`P0` → `P3`) & Re-Score
Execute fixes in strict risk order:
- **P0 (Critical/High Security, Auth/RLS, AI/MCP & Missing Indexes):** Auth/proxy fail-closed fixes, ownership/IDOR checks, SSRF & upload validation, RLS/RPC migrations, and critical DB indexes. Wait for user confirmation if database migrations must be applied remotely.
- **P1 (Server Resource Exhaustion & Guardrails):** Batch outbound email/storage loops for Worker/serverless subrequest limits, add timeouts, enforce sliding-window rate limits and payload caps.
- **P2 (Query Performance & Client Refetch Hygiene):** Replace `select('*')`, split heavy dashboard loaders into focused queries, add `.limit()` bounds, batch multi-row writes, debounce inputs, scope cache invalidation, and dedupe in-flight session fetches.
- **P3 (Reliability, Lint/Tests & Safe Modularity):** Fix lint ignores and hook/compiler errors, add/fix the `test` runner, remove unused deps, add `<StudioErrorBoundary>` / `<ErrorBoundary>` + route `error.tsx` boundaries, and extract self-contained schema/mapper/tool modules before attempting invasive page splits.

**Verification Gate (Mandatory after every batch):**
1. Run `typecheck`, targeted or full `lint`, `test`, and `build` after edits (report exact commands and counts).
2. Update `docs/AUDIT_PLAN.md` checkboxes and add **Section 6: Final Post-Remediation Scorecard** with optional non-blocking follow-ups after `P3`.

## Safety & Non-Negotiables

- **Read-only discovery first:** Do not modify source code during Phases 1–4.
- **Zero fabricated claims:** Cite only `file:line` locations, symbols, and command outputs directly observed.
- **Secrets safety:** Never read, inspect, or print `.env.local` or secret credentials.
- **Git & remote DB safety:** Never run `git commit`, `git push`, or mutate remote databases unless explicitly ordered by the user.

## Common Mistakes

- **Fixing lint or splitting large files before `P0` security/RLS:** Cosmetic refactors before closing privilege/IDOR holes leave production exposed and risk merge conflicts.
- **Running `eslint .` blindly on repos with `.open-next/**` or `.wrangler/**`:** Configure `globalIgnores` first or lint will appear stalled.
- **Trusting UI checks instead of server/DB enforcement:** Always verify authorization in API routes, RPCs, and RLS policies.
- **Extending a domain value in only one layer:** A new TS union member (wiring style, status, role) that is missing from a Zod DB-row schema or a `CHECK` constraint passes `tsc` and then blanks an entire page at runtime. Update the tuple, every schema, a new migration, the UI branches, and add one parse test per value. Prefer row-by-row parsing so one bad row cannot kill a section.
- **Rewriting giant pages during cleanup when time/risk is high:** Extract cohesive pure modules (schemas, mappers, tool specs, auth helpers) and add `<ErrorBoundary>` guards cleanly; queue full UI decomposition as follow-up work.

## Execution notes from real audits

- **Parallelize discovery by file cluster.** Two or three read-only subagents (API/auth, database/RLS, client/UX) return more in one pass than a serial read. Give each a disjoint file set and require `file:line` evidence.
- **Verify the highest-severity claims yourself.** Subagents can overstate severity or stop mid-task when a provider limit hits. Re-read the cited lines for every P0 finding, and check `git status` before trusting that their edits are complete.
- **Run `build` and `test` separately.** They compete for CPU, and suites with short per-test timeouts fail spuriously when a build runs in the same window. Re-run alone before calling a failure real.
- **Separate access-control findings from data-hygiene findings.** "A client can rewrite staff notes" is a security finding. "Audio bytes live in JSONB" is a confidentiality/storage finding. Both are real, but only the first lowers the security score.
- **A finding's fix may cross layers.** When a P0 needs a migration, a schema change, and UI work, ship the verifiable parts, mark the card blocked with the exact missing pieces, and never leave an untested half-refactor.
- **Check nested repos and generated dirs before committing.** Vendored `.github/` workflows start running in the target repo, and build output (`next-env.d.ts`, `.open-next/`) should not ride along.

