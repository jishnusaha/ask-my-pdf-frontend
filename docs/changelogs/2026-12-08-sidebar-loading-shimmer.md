# 2026-12-08 — Shimmer skeleton while the sidebar's chat list loads

On `main` @ `ea169fb`, uncommitted at the time of writing.

## What

- `src/components/Sidebar.tsx`: new `ChatListSkeleton` (in the same file as `ChatListItem`). It shows while `useGetChatListQuery`'s `isLoading` is true: 8 placeholder rows, each with a title bar (varied widths) and a date bar.
- `src/app/globals.css`: new `@utility shimmer` and `@keyframes shimmer`, placed above `@layer components`.

## Why

The sidebar was empty until the chat list arrived. The user asked for a shimmer effect, a set of boxes shaped like the chat list.

## How

- Each skeleton row is the same box as `ChatListItem` (`px-3 py-2.5 mb-0.5`, a 20 px title line, `mt-0.5`, a ~16 px date line), so the real list replaces it without a jump.
- `shimmer` paints a 160 px wide light band (`rgb(255 255 255 / 0.08)` over `bg-surface`) and moves it with `background-position`, in px, from -160 px to 380 px over 1.6 s, linearly.
  - The band's width and travel are fixed px, not %, so it crosses every bar at the same speed. Every bar starts at the same left edge, so the band moves down the column as one sweep instead of a separate sweep per bar.
  - Each row starts 80 ms after the one above (inline `animationDelay`), which tilts the band into a diagonal wave. `both` fill mode keeps the band off-screen during that delay.
  - The 380 px end point covers the sidebar's ~220 px bars and leaves a short pause between sweeps. The width, gradient and travel are in one place (the `@utility`) because they depend on each other.
  - Rejected: a `%`-based `background-size: 200%` sweep. It moves at a different speed on each bar width, so title and date bars drift apart.
- `prefers-reduced-motion: reduce` turns off both the animation and the band, inside the utility, so the bars are plain static boxes.
- `mask-b-from-40%` fades the lower rows out, which hints that the list continues.
- Accessibility: the wrapper is `role="status" aria-label="Loading chats"`, and the rows are `aria-hidden`. A `sr-only` label was deliberately avoided: the sidebar's scroller isn't positioned, which is the cause of the 2026-12-01 chat-page bug.
- Only the first load shows the skeleton. RTK's `isLoading` is false during a refetch (e.g. after an upload invalidates `chats`), so an existing list never flashes back to the placeholder.

## Affected modules and behaviors

Only the sidebar's loading state. Error, empty and loaded states are unchanged. `ChatView` shares the same `getChatList` cache entry and is unaffected. The `shimmer` utility is generic and can be used for other skeletons. Its 380 px travel is tuned for narrow bars, so on much wider bars the band would only cross the first ~380 px.

## Intended outcome

On a cold load the sidebar shows a moving placeholder list instead of empty space, until the chats arrive or the error message replaces it.

## Verification

- `npm run build`: succeeded. `npx eslint .`: only the known baseline error (`src/types/api.ts:2`). `npm test`: 87/87 pass. `npx prettier --write` was run on both files.
- The built CSS contains `.shimmer`, `@keyframes shimmer`, the reduced-motion override and `.mask-b-from-40%`.
- Rendered in headless Chrome at 1280×800. A production build pointed at a scratch mock API (not committed) that never answers `GET /chats/api/` kept the skeleton on screen. CDP checks: 16 shimmer bars, the status label "Loading chats", rows 58 px tall (a real row is ~57.7 px). Animations frozen at 300, 600 and 900 ms show the band and the diagonal wave. With `prefers-reduced-motion: reduce` emulated: `animation-name: none`, `background-image: none`, 0 running animations.
- After the check, `.next` was rebuilt with the normal env (no mock URL left in `.next/static`).
- Not verified: the hand-off from skeleton to real list against the real backend, and how it looks in the user's own Chrome (the extension wasn't connected).

## Critical notes

None. It's purely visual: rolling back means reverting the two files. If the sidebar width (`w-65`) or the `ChatListItem` padding changes, recheck the 380 px travel and the row height.
