# Phase 3 Reference (Conditional) — AI, MCP & Integration Surfaces

Activate this module whenever the application exposes Model Context Protocol (MCP) endpoints, LLM chat/generation/transcription routes, agent tools, or BYOK user API key management. Record issues as `MCP-##` or `AI-##` with `file:line`.

## 1. MCP Server Protocol & Tool Safety

- **Authentication & Token Hygiene:**
  - Hash bearer/API tokens with SHA-256 (or HMAC) at rest; compare hashes, never store plaintext tokens.
  - Show raw newly minted tokens **once** on creation; list endpoints return masked prefix/last-4 metadata only.
  - Enforce ownership (`user_id = auth.uid()` and app/tenant scoping) on token listing, creation, revocation, and RPC execution.
  - Reject tokens for disabled/suspended accounts inside both API handlers and underlying DB RPCs.
- **Request Framing & DoS Bounds:**
  - Enforce explicit `MAX_BODY_BYTES` before JSON parsing (e.g., `256 KB` for JSON-RPC tool payloads).
  - Validate JSON-RPC envelope (`jsonrpc: '2.0'`, bounded `method` string, strict `params` object) with Zod before dispatch.
  - Rate-limit `/api/mcp` and `/api/mcp/tokens` per token/IP using a sliding window with `429` + `Retry-After`.
- **Per-Tool Input Guardrails:**
  - Validate every tool argument strictly via Zod (`uuid()`, bounded strings, `.max()` arrays like batch pin creation, `.additionalProperties(false)` where appropriate).
  - Validate any tool-accepted URLs (`SafeHttpUrlSchema`: `https?://` only, bounded length) — never accept `javascript:`, `data:`, or internal paths.
  - Enforce tenant & board ownership inside DB queries/RPCs on **every** tool (`get`, `list`, `search`, `create`, `update`, `delete`, `connect`, `comment`, `remember_board`), not just in UI state.
  - Bound pagination (`offset`, `limit`) to prevent unbounded exports.

## 2. LLM Endpoints, Transcription & Agent Actions

- **Auth & Rate Limits:** Require authenticated session (or verified signed token with strict allowance) plus per-user/IP rate limits on every AI/transcription endpoint.
- **Structured Input/Output Validation:**
  - Validate prompt context, conversation history length, and file/audio byte size on ingress with Zod.
  - Validate **all** model JSON/tool outputs with Zod before rendering cards, writing to Postgres, or returning actions to the UI.
  - Handle timeouts (`AbortSignal.timeout`), empty/partial model output, and upstream provider failures gracefully with user-safe errors.
- **Privilege Boundaries:**
  - AI must never sit in auth, RBAC permission, billing, or RLS decision paths.
  - Validate any AI-suggested links, tags, or coordinates (`isCorkPercent`, URL checks, board membership) server-side before saving.

## 3. BYOK (Bring Your Own Key) Storage & Encryption

- Never expose stored AI keys back to the browser once saved (return `{ hasKey: true, hint }` only).
- Encrypt BYOK keys server-side with authenticated encryption (`AES-256-GCM`) using a server-only key, or fail closed if encryption configuration is absent rather than falling back to plaintext/reversible encoding.
- Verify caller auth and CSRF/origin checks before saving, rotating, or deleting BYOK credentials.
