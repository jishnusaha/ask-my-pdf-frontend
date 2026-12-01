# 2026-12-01 — Fix the chat page sliding up and leaving blank space

## What

- `src/components/chat/MessageList.tsx`: the message list's scroll container gets `relative`, with a comment saying why.

## Why

On `/chats/1` the whole app (header, list, input, sidebar) scrolled up, with blank space underneath. `/chats/2` did not. Measured in headless Chrome at 1280×800, `/chats/1`'s document was 1313 px tall in an 800 px viewport. The only element below the viewport was `<span class="sr-only">Asked in voice mode</span>`, the screen-reader label of the voice marker (`MessageBubble`, added in voice mode F9).

Tailwind's `sr-only` is `position: absolute`. No ancestor was positioned, so the label's containing block was the viewport, not the list. The list's `overflow-y-auto` therefore didn't clip it, and it sat at its unscrolled spot deep in the history, which made the document taller than the screen. Scrolling past the end of the list then chained to the document and slid the app up. `/chats/2` was fine only because its voice question sat within the first screen of the list. Any chat with a voice question further down was affected.

## How

`relative` on the scroller makes it the containing block for every positioned descendant, so they are clipped and scroll with the messages. That covers the marker and anything positioned that's added to the list later. Rejected: `overflow-hidden` on `body`. It hides the symptom, but the root can still be scrolled programmatically (focus, `scrollIntoView`, find-in-page), and the overflow would still be there.

Audit of the rest of the UI: the only other `absolute` elements (the `MicButton` status popover and the `VoiceModeToggle` knob) already have a `relative` parent. The shell's flex/overflow chain (`body h-full flex` → `main overflow-hidden` → `ChatView overflow-hidden` → list `overflow-y-auto`) is correct.

## Affected modules and behaviors

Only the chat page's message list. No change to the stick-to-bottom logic, the scroll position or the visuals.

## Intended outcome

The document never grows taller than the viewport on a chat page. Signal: `document.scrollingElement.scrollHeight === innerHeight` on every chat, and the app no longer slides up when scrolling past the last message.

## Verification

- Headless Chrome via CDP (a scratch script, not committed) against the running dev server at 1280×800. Before: `/chats/1` doc height 1313, with one escaping element (the `sr-only` span). `/chats/2` 800. After: `/chats/1`, `/chats/2` and `/` all 800, no escaping elements, and no horizontal overflow (`scrollWidth === clientWidth` for the document and the list).
- `npm run build`: succeeded. `npx eslint .`: only the known baseline error (`src/types/api.ts:2`). `npm test`: 87/87 pass.
- Not verified by hand in the user's own Chrome, because the extension wasn't connected. Only one viewport size was measured. The synthetic wheel event in headless Chrome didn't reproduce the slide itself; only the oversized document was measured.

## Critical notes

None. It's a one-class CSS change and easy to roll back. Keep `relative` on the list if it's ever restyled: anything absolutely positioned in a bubble will bring this bug back without it.
