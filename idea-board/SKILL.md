---
name: idea-board
description: Work with Idea Board through its MCP server — create boards, batch-pin cards and arrows, upload local or generated images, resume next steps, search boards/cards, update status, and share read-only or collaborator links. Use whenever the user mentions Idea Board, /pin, /create-pin, pinning ideas or takeaways, uploading an image to a board, or reading/updating their corkboard.
---

# Idea Board MCP Guide

Use the `idea-board` MCP server efficiently, cleanly, and safely. Follow these rules on every board interaction.

---

## 1. Choose the Right Board Without Over-Fetching

Do **not** call `list_boards` + `get_board` just to guess where a card belongs.

1. **User named a board** → call `search_boards({ query })`.
   - One clear title match: use it.
   - Multiple matches or `matchedBy: "spelling"`: show the short list and ask before writing.
2. **User did not name a board** → call `current_board()`.
   - `board` is `null`: ask which board to use (or whether to create a new one) and wait.
   - `archived: true`: ask before writing to that dropped board, naming its title.
   - This conversation already changed that board and the topic still matches: use it.
   - This conversation has **not** changed that board yet (another chat on the same MCP token may have set it): ask `"Pin these to {title}?"` and wait.
3. **Resuming work on a known board** → call `get_next_step({ ideaId })` first. Only call `get_board({ ideaId })` when you need full pin bodies, positions, or IDs to wire existing cards.
4. **Finding a specific card** → call `search_pins({ query, ideaId? })` instead of loading entire boards.

---

## 2. Batch Cards and Arrows (Never Loop Single Calls)

- **Creating cards + arrows together (Preferred):** Call `add_pins_bulk` once (up to 25 pins) and pass `connections` using 0-based `fromIndex` / `toIndex`:
  ```json
  {
    "ideaId": "<board-uuid>",
    "pins": [
      { "type": "text", "title": "Define scope", "body": "Lock MVP goals" },
      { "type": "text", "title": "Build prototype", "body": "Ship clickable flow" }
    ],
    "connections": [
      { "fromIndex": 0, "toIndex": 1, "label": "then" }
    ]
  }
  ```
- **Wiring existing cards:** Use `connect_pins_bulk` (up to 25 arrows in one call). Use `connect_pins` only for a single arrow.
- **Layout:** Omit `posX` and `posY` unless you already have valid corkboard percentages (`-20` to `160`). Never pass pixel coordinates — the server automatically places cards cleanly on the grid.
- **Card colors (optional):** You may pass `color` on pins in `add_pins_bulk` or `update_pin` using the curated paper palette: `amber` (core idea), `sage` (good to go), `slate` (client-facing), `terracotta` (risk), `butter` (needs research), `lavender` (later), or `cream`/`null` (default paper). Use colors intentionally for semantic grouping rather than decorating every card randomly.
- **Arrow labels:** Keep labels concise (2–4 words, e.g. `start here`, `then`, `next`, `depends on`).
- **Quick `/pin` takeaways:** One card per takeaway; keep the title sharp and the body brief (or empty). Leave cards unconnected unless the user explicitly asks for arrows.

---

## 3. Uploading Local or Generated Images

To attach a local file or newly generated image to a board card, use the 3-step signed upload flow (never try to base64-encode images into `body` or `mediaUrl`):

1. **Prepare the image (optional but recommended):** Prefer WebP or JPEG under 1–2 MB (hard limit: **5 MB**; allowed types: `image/webp`, `image/jpeg`, `image/png`, `image/gif`).
2. **Mint a single-use upload ticket:**
   ```json
   create_image_upload_url({
     "ideaId": "<board-uuid>",
     "contentType": "image/webp",
     "sizeBytes": 184320
   })
   ```
   Returns `{ uploadUrl, objectKey, publicUrl, method: "PUT", expiresInSeconds: 180 }`.
3. **Upload raw bytes via HTTP `PUT`:**
   ```bash
   curl -X PUT "<uploadUrl>" \
     -H "Content-Type: image/webp" \
     --data-binary "@/path/to/image.webp"
   ```
   - Tickets expire in **3 minutes** and are **single-use**.
   - File magic bytes must match the declared `contentType`.
4. **Attach `objectKey` to a pin on that exact board:**
   - New card: `add_pins_bulk` with `{ type: "image", title: "...", body: "...", mediaUrl: "<objectKey>" }`.
   - Existing card: `update_pin` with `{ ideaId, pinId, type: "image", mediaUrl: "<objectKey>" }`.
   - **Board scope:** An `objectKey` is bound to the board it was minted for; attaching it to a different board is rejected.

---

## 4. Tracking Progress, Notes & Status

- **Optional progress bars on new boards:** `create_board` accepts `showProgress` (default `true`). Leave it `true` for implementation plans, checklists, and team handoff boards; set `showProgress: false` for reference guides, architecture explainers, or static tutorials that do not track step completion.
- **Complete, claim, or edit a card:** `update_pin` supports `title`, `body`, `inProgress`, `done`, `blockedReason`, `dueDate` (`YYYY-MM-DD`), `checklist`, `type`, `color`, and `mediaUrl`.
- **Multi-agent & handoff coordination (`inProgress`):**
  - Call `get_next_step({ ideaId })` before starting work. If `inProgress` already lists a card (or `next.inProgress` is `true`), **ask the user** before jumping in — another agent or teammate may actively be working on it, or the user may want to continue/complete/update that step.
  - When you begin executing a step, call `update_pin({ ideaId, pinId, inProgress: true })`. When finished, call `update_pin({ ideaId, pinId, done: true })` (which automatically clears `inProgress`).
  - If a step hits a blocker, set `blockedReason` via `update_pin` instead of leaving it silent.
- **Log what happened on a step:** Use `add_pin_comment` for short execution notes instead of overwriting the card's original body.
- **Update board status:** `set_idea_status` accepts:
  - `Not started` — new idea
  - `Implementing` — active work underway
  - `Reviewing` — built and ready for review
  - `Tried` — attempted / experiment logged
  - `Completed` — finished (optionally add a closing summary card via `add_pins_bulk`)
  - `Dropped` — archives the board off the active wall

---

## 5. Sharing Boards Safely

- Call `get_share_link({ ideaId })` to get:
  - `collaboratorUrl` — works only for the board owner and invited members.
  - `publicViewUrl` — read-only guest link (only returned if already enabled, or when you pass `enablePublicView: true`).
- `get_share_link` **never** grants edit access to uninvited users.

---

## 6. Security & Hygiene Rules

- Never write MCP Bearer tokens, signed `uploadUrl` query tickets, or private credentials into card titles, bodies, or comments.
- After writing, reply concisely with the board title, added/updated card titles, and (when requested) the board URL.
