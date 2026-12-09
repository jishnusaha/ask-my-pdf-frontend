# Decision log

## 2026-10-27 — Frontend calls the Django API directly; CORS is the backend's job

RTK Query's `baseUrl` is `NEXT_PUBLIC_API_URL` and the browser calls the DRF API cross-origin. **Why:** matches the existing RTK setup and the planck pattern; keeps the backend a plain API. **Rules out:** a Next.js rewrite proxy for `/chats/api/*` (considered, rejected by the user). The backend repo must add CORS for the frontend origin.

## 2026-10-27 — One large page instead of pagination UI; title from the chat list

Sidebar requests `limit=100` chats, chat page `limit=1000` messages, and the chat title is looked up in the chat list. **Why:** the templates showed everything and the backend has no chat-detail endpoint. **Rules out:** nothing permanent — the right fix is a backend `GET /chats/api/<pk>/` plus pagination/infinite scroll; revisit when users exceed those limits.

## 2026-10-27 — Per-feature file boundaries for components

Each API feature lives in its own component (`Sidebar`, `UploadForm`, `ChatView`, `ReuploadBar`), with shared pieces only in `src/types/chat.ts`, `src/store/services/api.ts`, `src/constants/chat.ts`, `src/lib/utils.ts`. **Why:** lets features be built, reviewed and committed independently. **Rules out:** a single chat container owning every mutation.

## 2026-11-02 — Answers stream through a plain fetch service, not RTK Query; saved messages are patched into the cache

`streamMessage` (`src/store/services/messageStream.ts`) POSTs to `/messages/stream/` and reads SSE with `fetch` + `getReader()`. `ChatView` patches the `done` messages into the `getChatMessages` cache with `updateQueryData` instead of invalidating it, and does not abort the stream on unmount. The non-stream `sendMessage` mutation was removed. **Why:** a streaming response doesn't fit an RTK Query endpoint (a per-token callback in the args would land in Redux state). The patch saves a refetch of up to 1000 messages per question. And the backend saves nothing on disconnect, so aborting on navigation would silently lose the question. **Rules out:** `EventSource`, which is GET-only. Client-side Markdown while streaming, already rejected by the backend's 2026-11-02 decision. Aborting on unmount. A Stop button is still possible later, but stopping would discard the question server-side, and the UI would have to say so.

## 2026-11-05 — Unit tests use Node's built-in runner, not Vitest

`npm test` runs `node --experimental-strip-types --test "src/**/*.test.ts"` (Node 22.16, no dependency). Test files import the module under test with a `.ts` extension, so `tsconfig.json` sets `allowImportingTsExtensions` (allowed by `noEmit`) and `next build` still type-checks the tests. **Why:** the first tests (`toSpeechText`, voice mode F5) are pure string functions, and a new dev dependency wasn't worth it. **Rules out, for now:** Vitest/Jest and component tests. Modules under test must have no `@/` imports and use only erasable TypeScript syntax (no enums or namespaces). Revisit with Vitest if tests need `@/` imports, the DOM, or React.

## 2026-11-05 — Voice mode: one turn state locks everything until the voice has finished; no Stop button

`ChatView` holds one `TURN_STATES` value (idle, recording, transcribing, answering, reading_aloud). Everything that could start another question stays locked until it is idle again: the mic, the text field, Send, the voice toggle and ▶. In voice mode the saved answer is committed only after the last sentence has played. A watchdog in `spokenAnswer.ts` keeps the turn from staying locked. **Why:** the plan's turn rule, "listen to the full answer before the next question", keeps what was heard equal to what was saved, with no backend logic. **Rules out, for now:** interrupting an answer, and a user-facing Stop button. If one is added, it can call `spokenAnswer.cancel()`: the answer is already saved by then, so stopping loses nothing. Speech stays on the browser's `speechSynthesis` behind `src/lib/speaker.ts`; a server TTS would replace only that file.

## 2026-11-05 — Voice subtitles are typed out at the voice's measured speed, not synced with `onboundary`

`spokenAnswer.ts` speaks one sentence at a time and types it out while it plays. The next sentence starts only when both the audio and the typing are done. Typing speed comes from how long earlier sentences took (`onStart`→`onEnd`). **Why:** the user wanted character-by-character text that keeps pace with the voice. **Rules out:** word-by-word sync with `SpeechSynthesisUtterance.onboundary`. Chrome's Google voices (preferred by `speaker.ts`) usually don't fire it, and support varies elsewhere. It could be added later, as a refinement only for voices that fire it. It also rules out pre-queueing all sentences into `speechSynthesis`, because then the text can't hold the next sentence back.

## 2026-12-08 — Loading skeletons use one shared shimmer: a fixed-px band, tuned with CSS variables

Skeleton bars use the `shimmer` utility (or `shimmer-end` for right-aligned bars) from `globals.css`. A 160 px band moves by fixed px, not %, so bars that share an edge show one sweep. A skeleton container tunes it with `--shimmer-to` (end of travel, default 380 px; the chat uses `100cqw` of an `@container`) and `--shimmer-duration` (default 1.6 s). Reduced motion turns it off. **Why:** a sweep sized in % moves at a different speed on each bar width, so the bars drift apart. The user asked for the chat page to match the sidebar's effect. **Rules out:** %-based or `::after` translate sweeps, a skeleton library, and `background-attachment: fixed`, which iOS Safari ignores and which ties the band to the viewport instead of the list. New skeletons should reuse these utilities, not add another animation.
