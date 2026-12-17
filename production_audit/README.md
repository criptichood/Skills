# Production Audit (`production-audit`)

End-to-end 5-phase production readiness audit, `0–10` scorecard, and prioritized `P0–P3` remediation runbook for web applications (Next.js, TypeScript, Supabase, Cloudflare Workers, AI/MCP, and general REST/SQL stacks).

## Files

- `SKILL.md` — Orchestration flow, dependency links, pacing rules, and verification gates.
- `references/rubric-and-scorecard.md` — Six-category `0–10` scoring rubric and severity mapping.
- `references/security-and-db.md` — Auth, proxy, IDOR, SSRF, media upload, error leakage, and Postgres RLS/RPC checklist.
- `references/ai-and-mcp.md` — Conditional checklist for MCP tool endpoints, token security, and LLM routes.
- `references/perf-and-reliability.md` — Indexes, query columns, batching, rate limits, cache invalidation, `<ErrorBoundary>`, and safe extractions.
- `templates/AUDIT_PLAN.md` — Reusable living `docs/AUDIT_PLAN.md` tracker template.
- `scripts/scan-baseline.mjs` — Zero-dependency Node baseline scanner writing JSON to `--output`.

## Quick Usage

```powershell
node .\production_audit\scripts\scan-baseline.mjs --root C:\path\to\app --output C:\path\to\report.json
```
