---
name: pin
description: Pins takeaways from the current chat onto an Idea Board through MCP. Use when the user invokes /pin or /create-pin, or tells the agent to pin these ideas to a board.
disable-model-invocation: true
---

# Pin

Turn the takeaways the user just pointed at into cards. The discussion stays in this chat. Idea Board only receives the board, the cards, and an arrow when the user names one.

Use the Idea Board MCP tools. Do not list every board, and do not open a board to decide where a card goes.

## Which board

1. If the words after the command name a board, call `search_boards` with those words.
   - One clear title match: that board is the destination.
   - Several matches, or `matchedBy` of `spelling`: show the short list and wait.
2. If the words name no board, call `current_board`.
   - `board` is null: ask which board, then wait.
   - `archived` is true: ask before adding cards to that dropped board, and use its title in the question.
   - This conversation already changed that board, and the takeaways still belong on it: use it.
   - This conversation never changed that board: ask "Pin these to {title}?" and wait. Another chat on this connection may have set it.
   - The takeaways are a different project from that title: ask before writing, and name the remembered title.
3. A board the user names in the command wins over the remembered board.

A change is creating a board, adding a card, editing a card, connecting cards, leaving a note, or setting status. Opening, listing, or searching does not count. `current_board` is that last change for this connection.

## What to write

Write one card per takeaway. The title is the point. The body is the supporting sentence from the discussion, or empty.

Call `add_pins_bulk`. Omit `posX` and `posY`.

Leave the cards unconnected. Call `connect_pins` only when the user names the existing card to link from. `get_board` is for finding that card's id, not for choosing a board.

## After writing

Reply with the board title and the card titles that were added. The connection remembers that board because the write succeeded.
