# 2026-12-08 — Shimmer skeleton while a chat page loads

On `main` @ `48f2f21` (the sidebar skeleton), uncommitted at the time of writing. The code was written by the `implementer` worker from an orchestrator spec, then reviewed and verified on the main thread.

## What

- `src/components/chat/MessageListSkeleton.tsx` (new): 6 placeholder messages (question, answer, …) that copy `MessageBubble`'s layout: bubble padding, the 22.4 px text line, the meta line, and question bubbles right-aligned with the tail corner. Answers have 2–4 line bars. Wrapper: `role="status" aria-label="Loading messages"`, `@container`, `[--shimmer-to:100cqw] [--shimmer-duration:2s]`, `mask-b-from-60%`, and `min-h-0 flex-1 overflow-hidden` so it never scrolls.
- `src/components/chat/ChatPageSkeleton.tsx` (new): the chat route's Suspense fallback. `ChatHeader` with a loading title, a 45 px re-upload placeholder, the message skeleton inside the list's `p-6`, and a 79 px input placeholder.
- `src/app/chats/[chatId]/page.tsx`: `<Suspense fallback={null}>` → `fallback={<ChatPageSkeleton />}`.
- `src/components/chat/MessageList.tsx`: renders `MessageListSkeleton` while `isLoading` (the history's first load).
- `src/components/chat/ChatHeader.tsx`: `title: string | null`. `null` (loading) renders a shimmer bar in an `h-lh` box, so the header keeps its 55.5 px height.
- `src/components/chat/ChatView.tsx`: `selectFromResult` also returns `isChatListLoading`. The header gets `null` while the chat list is still loading (direct load or refresh), otherwise `title ?? 'Chat'` as before. Query args unchanged (shared cache with `Sidebar`).
- `src/app/globals.css`: `shimmer` now reads `--shimmer-duration` (default 1.6s) and `--shimmer-to` (default 380px). New `shimmer-end` utility + keyframes (the band is measured from the right edge), with its own reduced-motion block after `animation-name`.
- `.claude/agent-memory/implementer/frontend-tooling-traps.md`: the worker added three verified tooling notes (stale Turbopack CSS cache, `@apply` + nested media order, `cqw` inside custom properties).

## Why

After clicking a chat, the page was empty in two phases, measured on the dev server against the real backend before the change:
1. ~300 ms with nothing in `<main>`: the route's Suspense fallback was `null` while `params` resolved.
2. ~1.25 s with header and input but an empty message area: the history was loading.

The user asked for the sidebar's shimmer effect while the chat loads.

## How

- Both phases render the same `MessageListSkeleton` at the same position, and the fallback copies the real section heights (55.5 / 45 / 533.5 / 79 px at 1280×800). The switch from fallback to `ChatView` therefore only swaps the placeholders for real controls, without moving anything.
- One sweep across the whole chat. `--shimmer-to: 100cqw` makes the band cross the full list width at any screen size. Question bars use `shimmer-end`, whose band is measured from the right edge, so on screen it lines up with the left-anchored answer bars. Each row starts 80 ms after the one above, as in the sidebar.
- The sidebar is unchanged: the new variables default to its old values.
- Tradeoff: the fallback's heights are copied, not shared. If `ChatHeader`, `ReuploadBar` or `MessageInput` change size, `ChatPageSkeleton` must follow (a comment in the file says so).
- Known: when the fallback hands over to `ChatView`, the skeleton remounts and its sweep restarts. In production this happens ~16 ms after the click, in dev ~300 ms.
- Question skeletons are neutral `bg-surface`, not the accent color of real questions, deliberately: placeholders stay grey.

## Affected modules and behaviors

Chat route loading states only. The send/stream flow, scroll logic, `commitSaved` cache patching, re-upload and the voice turn are untouched. The header title shows a shimmer instead of "Chat" while the chat list loads. A chat past the first 100 still falls back to "Chat" once the list has loaded.

## Intended outcome

Opening a chat never shows an empty page: from the click until the messages arrive, the page shows the skeleton. Signal: no frame where `<main>` is blank or the message area is empty while loading. Every frame keeps the same section heights.

## Verification

- `npm run build` (clean Turbopack cache): succeeded. `npx eslint .`: only the known baseline error (`src/types/api.ts:2`). `npm test`: 87/87. `npx prettier --check`: clean.
- Headless Chrome at 1280×800 via CDP (scratch scripts and a scratch mock API, not committed):
  - Direct load with list and messages pending: sections 55.5/45/533.5/79 px, the same as the real page. Title skeleton shown. No scroll (`scrollHeight === clientHeight`) and no document overflow. Frozen frames at 400/1000/1600/1850 ms show the wave on the answers, and at 1600 ms the band reaches the first question at the predicted x (~1030–1190 px), so the right-anchored sweep stays in step.
  - Sidebar click, production build + mock: fallback 9–25 ms → `ChatView` with skeleton → 4 answers at 1542 ms. Sections and skeleton bubble positions are identical in every frame.
  - Sidebar click, the user's dev server + real backend: skeleton from 62 ms (the URL now changes at 62 ms instead of 363 ms), title at 362 ms, messages at 1279 ms. No blank frame.
  - `prefers-reduced-motion: reduce` emulated: both bar kinds `animation-name: none`, `background-image: none`, 18 → 0 running animations. Normal: answer bars `shimmer 2s`, question bars `shimmer-end 2s`.
  - After the checks, `.next` was rebuilt with the normal env (no mock URL left).
- Not verified: the title bar's 1.6 s default in a live page (it was already replaced in that run; the default comes from the built CSS), other viewport sizes, and the user's own Chrome (extension not connected).

## Critical notes

None for security or data. The skeletons are static markup with no user content. Rolling back means reverting these files; the route then goes back to `fallback={null}`.
