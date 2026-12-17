---
name: ai-chatbot-architecture
description: Provider-agnostic architecture and database-ready model catalog blueprint for building, auditing, or refactoring in-app AI chatbots and insight assistants (Next.js, TypeScript, Zod, Supabase). Use whenever designing or reviewing an AI chat/assistant endpoint, model picker, admin model management, or BYOK flow so providers (Google, Vercel AI Gateway, Cloudflare Workers AI, OpenAI-compatible) can be swapped or added without rewriting routes or UI.
---

# Provider-Agnostic AI Chatbot Architecture

Build in-app AI assistants so **providers can be swapped** and **models can be managed from a database** without redeploying or refactoring routes and UI components.

## Core Principles

1. **Single-File Model Catalog First (`lib/ai-models.ts`)**
   - Never hardcode model IDs inside API routes or React components.
   - Even in a local-only or MVP build, define ALL models in one Zod-validated catalog file (`lib/ai-models.ts`) with a `provider` field:
     ```ts
     export const AiModelProviderSchema = z
       .enum(['google', 'vercel_ai_gateway', 'cloudflare_ai', 'custom'])
       .default('google');

     export const PlatformAiModelSchema = z.object({
       id: z.string().trim().min(2).max(80).regex(/^[a-zA-Z0-9._:/-]+$/),
       shortLabel: z.string().trim().min(1).max(24),
       fullName: z.string().trim().min(1).max(60),
       description: z.string().trim().max(80).default(''),
       provider: AiModelProviderSchema,
       enabled: z.boolean().default(true),
       isDefault: z.boolean().default(false),
     });
     ```
   - Export `DEFAULT_AI_MODELS`, `normalizePlatformAiModels(raw)`, `getEnabledAiModels(models)`, and `getDefaultAiModelId(models)`.
   - When moving from local config to a database later, only the **loader pointer** changes (reading `platform_settings.ai_models` JSONB with fallback to `DEFAULT_AI_MODELS`) — zero UI or route rewrites.

2. **Provider-Agnostic Adapter (`lib/ai/provider.ts` or `lib/bot/provider.ts`)**
   - **Never import vendor SDKs** (`@google/genai`, `openai`, `@ai-sdk/*`) directly inside `app/api/**/route.ts`.
   - Route handlers assemble `{ model, apiKey, systemInstruction, prompt, signal }` and call a single adapter function `generateStructuredBotReply(input)` that switches on `model.provider`.
   - Adding Vercel AI Gateway, Cloudflare Workers AI, OpenRouter, or any OpenAI-compatible endpoint requires only one new `case` in the adapter.

3. **Strict Validation, Timeouts & Fallbacks**
   - Validate request payloads and LLM JSON outputs with Zod (`BotRequestSchema`, `BotResponseSchema`).
   - Enforce per-attempt timeouts with `AbortController` (`30–35s`).
   - Iterate through `[requestedModel, defaultModel, ...enabledModels]` so a transient model outage or deprecation falls back gracefully instead of hard-failing.
   - Return `modelName` per assistant message so users can see which model answered each turn when switching models mid-thread.

4. **Concise Greetings & Zero-Token Short-Circuits**
   - Separate **pure greetings** (`hello`, `hi`, `hey`) from **capability/help queries** (`help`, `what can you do`).
   - Return a short, natural one-liner for pure greetings without dumping unsolicited stats or feature lists. Only list capabilities when explicitly asked.

5. **Database & Platform Admin Readiness**
   - Store `ai_models jsonb not null default '...'::jsonb` on `platform_settings` (scoped by `app_id` in multi-app databases).
   - Expose **enabled models** via a cached status endpoint (`GET /api/platform/status`) for the client picker, and **all models** via an admin-gated endpoint (`GET /api/admin/overview`, `PATCH /api/admin/settings`).
   - Enforce invariants in `normalizePlatformAiModels`: unique IDs, at least 1 enabled model, and exactly 1 enabled default model.

6. **Future BYOK Extension Pattern**
   - Keep platform-managed models on `platform_settings.ai_models` separate from per-user BYOK custom models (stored per user with encrypted API key via AES-256-GCM and a strict per-user model cap, e.g. max 5–10 custom models).
   - Merge `[...enabledPlatformModels, ...userCustomModels]` only for authenticated BYOK users, tagging each with its `provider` and credential source.

## Pre-Ship Checklist
- [ ] Zero hardcoded model IDs in `app/api/**` or `components/**`
- [ ] Zero vendor SDK imports inside `app/api/**/route.ts`
- [ ] Every model row carries `provider`, `enabled`, and `isDefault`
- [ ] `normalizePlatformAiModels` guarantees >= 1 enabled model and 1 default
- [ ] Pure greetings return a concise 1-sentence reply (no unsolicited wall/board dump)
- [ ] Deprecated models removed from defaults and DB seed migration
