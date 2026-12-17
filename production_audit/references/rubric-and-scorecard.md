# Scoring Rubric, Severity Mapping & Scorecard Guide

## 1. Six-Category Rubric (0–10)

Score each category strictly on verified evidence from repository scans, route inspection, and command runs:

| Category | 9–10 (Production Strong) | 6–8 (Solid with Gaps) | 0–5 (High Risk / Weak) |
| --- | --- | --- | --- |
| **1. Architecture & Modularity** | Clean layer boundaries, consistent `@/` aliases, minimal oversized files, single-responsibility modules | Working separation with several monolithic files (`> 500` lines) or mixed responsibilities | Tangled business/UI/DB logic, circular or broken imports, fragile monoliths |
| **2. Type Safety & Schema Validation** | Strict compiler passes, zero unsafe `any`, external/DB/AI boundaries Zod-validated | Strict TS passes with minor unvalidated parses or frequent `as` casts | Implicit/explicit `any` spread across core paths, unparsed API/DB/AI JSON |
| **3. Security Posture** | Fail-closed auth/admin/proxy, ownership/IDOR checks everywhere, strict RLS + `SECURITY DEFINER` locks, SSRF & upload controls | Core auth works cleanly, but isolated routes miss rate limits, SSRF checks, or strict RPC revocations | Auth bypasses, open CORS/redirects, cross-tenant IDOR, permissive RLS or exposed secrets |
| **4. Performance & Scalability** | Indexed queries, explicit column selects, bounded pagination, batched outbound APIs, debounced inputs, scoped cache invalidation | Fast on small datasets, but uses `select('*')`, unbatched loops, or broad cache invalidation | N+1 storms, Worker/serverless subrequest exhaustion, unbounded table scans |
| **5. UX, Reliability & Error Handling** | `<ErrorBoundary>` + route error fallbacks, zero hook/compiler lint errors, user-safe errors, optimistic/rollback state | Good happy-path UX, but lacks error boundaries or leaks internal error details in routes | Unhandled runtime crashes, hook loops, silent failures, raw stack leakage |
| **6. Test Coverage & Maintainability** | Automated `lint`, `typecheck`, `build`, and runnable passing unit/integration test suite; clean dependencies | Partial tests exist but no wired `"test"` script, stale fixtures, or hanging lint configs | Failing build/typecheck, broken tests, unused heavy tooling, stale generated code |

## 2. Severity → Remediation Batch Mapping

| Severity | Meaning | Batch |
| --- | --- | --- |
| **Critical / High (Security, RLS, Missing Indexes)** | Auth bypass, cross-tenant read/write, SSRF, privilege escalation, unindexed hot table queries, open MCP/AI token exposure | **P0** |
| **High (Resource Exhaustion / Abuse)** | Unbatched email/storage loops hitting serverless subrequest caps, missing timeouts, unthrottled expensive/public endpoints, missing body size caps | **P1** |
| **Medium (Query & Client Flow Bottlenecks)** | `select('*')` pulling bloat/TSVector columns, N+1 multi-card writes, redundant full-list reloads, un-debounced searches, repeated session calls | **P2** |
| **Medium / Low (Reliability & Maintainability)** | Hanging `eslint` config, hook/compiler lint errors, unwired/failing unit tests, unused devDependencies, missing `<ErrorBoundary>` / `error.tsx`, oversized modules | **P3** |

## 3. Overall Rating & Re-Score Rule

- **Pre-Remediation Rating:** Compute preliminary rating after Phase 1, then revise after Phases 2–4 once security, AI/MCP, and database/resource findings are verified.
- **Post-Remediation Rating:** Re-score only **after** all `P0`–`P3` code changes pass `typecheck`, `lint`, `test`, and `build` together. Document exact command counts and list remaining non-blocking future work honestly.

```markdown
| Category | Before | After | Key Change |
| --- | --- | --- | --- |
| Architecture & Modularity | X.X / 10 | Y.Y / 10 | ... |
| Type Safety & Schema Validation | X.X / 10 | Y.Y / 10 | ... |
| Security Posture | X.X / 10 | Y.Y / 10 | ... |
| Performance & Scalability | X.X / 10 | Y.Y / 10 | ... |
| UX, Reliability & Error Handling | X.X / 10 | Y.Y / 10 | ... |
| Test Coverage & Maintainability | X.X / 10 | Y.Y / 10 | ... |
| **Overall** | **X.X / 10** | **Y.Y / 10** | ... |
```
