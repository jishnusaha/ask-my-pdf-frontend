# 2026-11-04/05 — Voice mode, frontend (plan v2, steps F1–F10)

Plan: `docs/plans/voice-mood/voice-mode-v2-0{0,1,2}-*.md`. The backend steps (B1–B8) were built in a separate session in `../ask-my-pdf` (`aeb0e86` … `bd1d873`). Frontend commits: `db7fed1` (F1) … `9cd30f5` (F9), then F10 in the commit carrying this file.

## What

| Step | Change |
|---|---|
| F1 | `CHAT_MESSAGE_MODES` / `ChatMessageModeType` (`src/types/chat.ts`). `streamMessage` sends `{ question, mode }`. New `VoiceModeToggle` in the `ChatHeader` (via a new `children` slot). |
| F2 | New `MicButton`, placed in `MessageInput`'s new `children` slot. Push-to-talk with `MediaRecorder` and no timeslice, so it produces one Blob. webm/opus is tried first, then mp4. It has a 60 s auto-stop (`MAX_RECORDING_SECONDS`), permission/insecure/unsupported messages, and stops the mic tracks on stop and on unmount/Activity hide. |
| F3 | `transcribeAudio` mutation (`POST /chats/api/<id>/transcribe/`, multipart `audio`, no `invalidatesTags`). `MicButton` uploads `audio.<ext>`, shows "Transcribing…", "I didn't catch that", or the error with **Try again** (kept for non-400 errors), then calls `handleSend(text, VOICE)`. `getErrorMessage` no longer shows a raw non-JSON body (RTK `PARSING_ERROR`); it says "The server responded with N." ElevenLabs attribution added at the bottom of `Sidebar`. |
| F4 | `src/lib/speaker.ts`, the only module that touches `speechSynthesis`: `speak` (onEnd at most once; utterances pinned against Chrome GC), `cancelSpeech`, `unlockSpeech` (iOS, one silent utterance), `isSpeechSupported`. Voice choice prefers English Natural/Google/Enhanced and re-picks on `voiceschanged`. |
| F5 | `toSpeechText` (`src/lib/speechText.ts`): removes `[Page N]` (same regex as the backend's `_CITATION_RE`), turns links into their label, and removes list/heading/quote markers, `*` `` ` `` `#` `>` and the space before punctuation. |
| F6 | `takeSentences` / `splitSentences`: a sentence ends at `.!?` + whitespace (min 20 chars, abbreviation list) or at a newline. Pieces are exact slices: `sentences.join('') + rest === buffer`. |
| F7 | `src/lib/spokenAnswer.ts` (`createSpokenAnswer`) speaks the stream sentence by sentence and reveals each sentence when it starts playing. `ChatView`: the commit block was extracted unchanged into `commitSaved`. Voice mode commits only after the last sentence ends. Without `speechSynthesis` it falls back to tokens. The temporary F4 test buttons were removed. |
| F8 | `TURN_STATES` replaces `isSending`. `MicButton` reports RECORDING/TRANSCRIBING. The `<input>` itself is disabled, and the locked placeholder shows the status. `spokenAnswer` gained a watchdog: after `done`, it ends the turn if the voice goes quiet for ~1 s per 12 spoken chars + 5 s. A cancel after `done` ends the turn on a microtask. `ChatView`'s cleanup cancels the spoken answer on unmount/Activity hide. |
| F9 | `IChatMessage.mode`. `MessageBubble` shows a mic marker (new shared `MicIcon`) on voice-mode questions, including the pending one (via `pendingMode`). |
| F10 | ▶ read-aloud on saved assistant messages. It reuses `createSpokenAnswer` on `message.content` with nothing to reveal. New turn state `READING_ALOUD`, which locks everything. The button is hidden without speech support (`useSyncExternalStore`, server snapshot false). |

Tooling: `npm test` = `node --experimental-strip-types --test "src/**/*.test.ts"`, plus `allowImportingTsExtensions` in `tsconfig.json` (decision log, 2026-11-05). `CLAUDE.md` was updated (commands, test gate, voice output layout, send flow).

## Why

The user asked for voice mode, built step by step with the backend session, following the overview's stages 1–7.

## How (decisions and deviations from the plan)

- The mode is captured at send time, and the toggle is locked during a turn.
- A sentence that is only a citation is attached to the previous sentence that is not yet shown, instead of being "revealed right away", which would show it out of order (F7).
- The turn lock is a single state in `ChatView`. When `MicButton` is torn down, it reports IDLE only if it was busy, so hiding the route mid-answer can't unlock a turn that is still playing (F8).
- `MessageInput` refocuses only after a turn it started itself, so a phone doesn't pop up the keyboard after spoken answers (F8).
- No user-facing Stop button: the plan's turn rule is "listen fully". `cancelSpeech` exists if this is wanted later.
- `READING_ALOUD` is a separate state, because `ANSWERING` drives the thinking dots (F10).

## Affected modules and behaviors

The chat page only (`ChatView`, `MessageInput`, `MessageList`, `MessageBubble`, `ChatHeader`, `MicButton`, `VoiceModeToggle`, `MicIcon`), plus the `Sidebar` footer, `api.ts` (one mutation), `messageStream.ts` (`mode` in the body), and `getErrorMessage` (which also improves the reupload error on an HTML 500). Text mode keeps the same commit timing. The visible changes in text mode are the input disabled while answering and the ▶ on saved answers. Users' voices go to ElevenLabs/OpenAI through the backend; this needs a privacy-policy mention.

## Intended outcome

A user can turn on voice mode, ask by voice, hear the answer sentence by sentence with subtitles, and can't ask again until it has finished. Signal: in a browser, the lock lifts only when the voice stops, and the saved answer (with badges and a mic marker) replaces the subtitles. If a step is stuck, or speech plays after leaving the page, it did not work.

## Verification

- At the last commit of each step: `npm run build` passed, and `npx eslint .` showed only the baseline (`src/types/api.ts:2`).
- `npm test`: 71/71 (`speechText` 45, `spokenAnswer` 26, the voice faked). For several steps, mutation checks showed that a test fails when the logic is broken.
- `getErrorMessage`: 7 cases, run against the real `utils.ts` (transpiled). `speaker.ts`: 9 checks, with a fake `speechSynthesis`.
- Against the running local backend (`:9001`): `GET /messages/` returns `mode` on every message (chat 11 has voice turns). Read-aloud's spoken output was checked in Node on a real saved answer and on a text-mode sample (no markdown or citations spoken, the turn ends after the last sentence).
- **Not verified by Claude:** nothing was run in a browser. That covers the mic permission, recording, real `speechSynthesis` timing and voices, the iOS unlock, Activity hide/unmount, focus behavior, and the visual layout. The plan's progress list keeps every step as `[~]` until the user confirms the browser tests.

## Critical notes

- `MessageBubble` still renders `content_html` with `dangerouslySetInnerHTML`; nothing here changed that. The streamed and subtitle text is plain text.
- Real `speechSynthesis` behavior varies by browser. The watchdog is what keeps the turn from staying locked; if it fires too early on slow voices, raise `SPEECH_CHARS_PER_SECOND`'s budget in `spokenAnswer.ts`.
- Rollback: revert the frontend commits from `db7fed1` on. Text chat works with or without the backend's `mode` (the backend defaults to `text`).
- Follow-ups: browser test on Chrome, Safari and a real iPhone. A privacy-policy mention of the speech providers. Optional: a Stop button, and table (`|`) handling in `toSpeechText`.
