# Gemini Voice skill

A self-contained skill for building a secure Gemini Live voice agent: ephemeral
tokens, server-locked persona, origin and rate-limit hardening, a Postgres
session registry, and runnable verification.

This folder has no dependency on the project it was written in. Copy it, commit
it, or point an agent at it.

## Structure

```
gemini_voice/
├── SKILL.md                           entry point, read this first
├── references/
│   ├── secure-token-flow.md           token endpoint, client connect, SDK traps
│   ├── rate-limiting.md               counter design, Postgres to Redis thresholds
│   ├── database-logging.md            registry schema, RLS, retention
│   └── verification.md                the test matrix and what each result means
├── sql/
│   └── live_voice_session_limits.sql  counter table, quota RPC, session registry
└── scripts/
    ├── verify-genai-version.mjs
    ├── verify-live-session.mjs
    ├── verify-voice-limits.mjs
    ├── verify-session-count.mjs
    ├── inspect-voice-sessions.mjs
    └── close-stale-voice-sessions.mjs
```

## Requirements

- Node.js 22 or newer (`@google/genai` 3.x requires it)
- `@google/genai` 3.x
- A Postgres database you can add tables to. Supabase is assumed by the scripts,
  which call RPCs through `@supabase/supabase-js`.
- A Gemini API key with the Generative Language API enabled

## Environment

The scripts read `.env.local` from the **current working directory**:

```
GEMINI_API_KEY=            server only, never expose it to the browser
NEXT_PUBLIC_SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=  used by the scripts to call the RPCs directly
NEXT_PUBLIC_SUPABASE_ANON_KEY=  only needed by verify-rls style checks
```

## Using it in a new project

Three options, in order of convenience.

### 1. Register it globally (every project on this machine)

In `~/.config/opencode/opencode.jsonc`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "skills": ["~/Documents/projects/skills"]
}
```

The path points at the **parent** directory, because each subdirectory
containing a `SKILL.md` is one skill. OpenCode picks it up without a restart.

### 2. Register it per project

In the project's `opencode.json` or `.opencode/opencode.json`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "skills": ["../skills"]
}
```

Relative paths resolve from the active working directory, not the config file.

### 3. No config at all

Tell the agent to read `SKILL.md` directly, or copy the folder into the target
project's `.opencode/skills/`. The skill only needs its own files.

## Order of work

1. Read `SKILL.md`.
2. Apply `sql/live_voice_session_limits.sql`.
3. Build the token endpoint from `references/secure-token-flow.md`.
4. Build the counters and registry from `references/rate-limiting.md` and
   `references/database-logging.md`.
5. Wire the browser client. Send the greeting **after** `connect()` resolves,
   never from `onopen`.
6. Copy `scripts/` into the project and run the checks in
   `references/verification.md`.

## The scripts

| Script | Checks |
| --- | --- |
| `verify-genai-version.mjs` | An unpinned SDK client fails token creation and a pinned one succeeds, so the `v1beta` pin is real |
| `verify-live-session.mjs` | A real Live socket opens through your token route and returns `audio/pcm;rate=24000` |
| `verify-voice-limits.mjs` | Quota windows enforce, the liveness window frees stale slots, close releases a slot, a wrong `ip_hash` cannot close someone else's session |
| `verify-session-count.mjs` | A single call reports `active_count = 1` |
| `inspect-voice-sessions.mjs` | Read-only. Shows which registry rows currently count toward the per-IP cap |
| `close-stale-voice-sessions.mjs` | Development cleanup. Marks expired open rows closed so `active` numbers stay readable |

`verify-voice-limits.mjs` and `verify-live-session.mjs` consume real quota and
create real tokens. Run them against a development key, not a busy production
one.

## Notes

- The API key never reaches the browser. If you find yourself writing it into a
  `NEXT_PUBLIC_` variable, stop and read `SKILL.md`.
- `@google/genai` 3.x defaults to API version `v1`. Ephemeral tokens do not exist
  on `v1` and function calling is rejected there, so pin `v1beta` on every
  client.
- Both SDK warnings about "experimental" and "v1alpha only" are stale. Ignore
  them.
