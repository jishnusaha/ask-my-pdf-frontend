// Speaks a streamed answer one sentence at a time and shows each sentence on
// screen when its voice starts, like subtitles. It imports no `@/` modules, and
// speak / cancel are passed in instead of imported from speaker.ts, so the unit
// tests can run it under Node's `--experimental-strip-types` with a fake voice
// (keep to erasable TypeScript syntax).

import { takeSentences, toSpeechText } from './speechText.ts';

interface ISpeakCallbacks {
  onStart?: () => void;
  onEnd?: () => void;
}

interface ISpokenAnswerOptions {
  speak: (text: string, callbacks: ISpeakCallbacks) => void;
  cancel: () => void;
  // Append this raw on-screen text (citations and all) to the subtitles.
  onReveal: (text: string) => void;
}

// A sentence that was handed to the voice. `text` is what appears on screen,
// not what is spoken.
interface IQueuedSentence {
  text: string;
  isRevealed: boolean;
}

// Some browsers sometimes skip `end` for an utterance, and the turn must never
// stay locked. Once the stream is done, a watchdog gives the sentences that
// have not ended yet this long to play (plus a margin), counted in spoken
// characters, and then stops the voice and ends the turn anyway. It starts over
// whenever a voice event shows that the speech is still moving.
const SPEECH_CHARS_PER_SECOND = 12;
const SPEECH_TIMEOUT_MARGIN_MS = 5000;

export function createSpokenAnswer(options: ISpokenAnswerOptions) {
  // Streamed text that does not form a complete sentence yet.
  let buffer = '';
  // The newest sentence handed to the voice, for the empty-sentence rule below.
  let lastItem: IQueuedSentence | null = null;
  // Sentences handed to the voice whose onEnd has not run yet, and the length
  // of what they will say.
  let pendingCount = 0;
  let pendingChars = 0;
  let isStreamDone = false;
  let isCancelled = false;
  let isFinished = false;
  let onFinished: (() => void) | null = null;
  let watchdog: ReturnType<typeof setTimeout> | null = null;

  // Each sentence appears once. After cancel nothing appears, even if the
  // browser still reports the cancelled utterances as started or ended.
  function reveal(item: IQueuedSentence) {
    if (isCancelled || item.isRevealed) return;
    item.isRevealed = true;
    options.onReveal(item.text);
  }

  function clearWatchdog() {
    if (watchdog === null) return;
    clearTimeout(watchdog);
    watchdog = null;
  }

  // The turn is over. onFinished runs at most once, however many times this is
  // reached (last onEnd, the watchdog, or cancel).
  function finishTurn() {
    if (isFinished) return;
    isFinished = true;
    clearWatchdog();
    onFinished?.();
  }

  // The turn is over once the stream is done and the last sentence has ended.
  function checkFinished() {
    if (!isStreamDone || pendingCount > 0) return;
    finishTurn();
  }

  // (Re)starts the watchdog, once the stream is done and the turn is still
  // open. There is only ever one timer.
  function armWatchdog() {
    if (!isStreamDone || isCancelled || isFinished) return;
    clearWatchdog();
    const seconds = Math.ceil(pendingChars / SPEECH_CHARS_PER_SECOND);
    watchdog = setTimeout(
      () => {
        watchdog = null;
        isCancelled = true;
        options.cancel();
        finishTurn();
      },
      seconds * 1000 + SPEECH_TIMEOUT_MARGIN_MS,
    );
  }

  function queueSentence(sentence: string) {
    const spoken = toSpeechText(sentence);

    if (spoken === '') {
      // Nothing to say (a lone "[Page 4]"), but it still has to appear in
      // order. Join the sentence before it if that is not on screen yet, so
      // they appear together; otherwise everything before it is already shown.
      if (lastItem && !lastItem.isRevealed) lastItem.text += sentence;
      else options.onReveal(sentence);
      return;
    }

    const item: IQueuedSentence = { text: sentence, isRevealed: false };
    lastItem = item;
    pendingCount++;
    pendingChars += spoken.length;
    // Some browsers fire both `end` and `error` for one utterance; count once.
    let isEnded = false;
    options.speak(spoken, {
      onStart: () => {
        reveal(item);
        if (!isEnded) armWatchdog();
      },
      onEnd: () => {
        // Some browsers skip `start`; the sentence must not be lost.
        reveal(item);
        if (isEnded) return;
        isEnded = true;
        pendingCount--;
        pendingChars -= spoken.length;
        checkFinished();
        armWatchdog();
      },
    });
  }

  return {
    addText(delta: string) {
      if (isCancelled) return;
      buffer += delta;
      const { sentences, rest } = takeSentences(buffer);
      buffer = rest;
      sentences.forEach(queueSentence);
    },

    // The stream is done: queue what is left, and call `callback` once the last
    // sentence has finished playing (at once if there is nothing left to play).
    // If the voice never reports the end, the watchdog ends it after a while.
    finish(callback: () => void) {
      if (isCancelled) {
        if (isFinished) return;
        isFinished = true;
        callback();
        return;
      }
      // Whitespace-only text still goes through (it is never spoken), so that
      // everything streamed is shown in the end.
      if (buffer !== '') queueSentence(buffer);
      buffer = '';
      isStreamDone = true;
      onFinished = callback;
      checkFinished();
      armWatchdog();
    },

    // Stops the voice and the subtitles. If finish() was already called, the
    // turn ends on a microtask: the real voice reports the stopped utterances
    // as ended too, but that is not relied on. The microtask keeps the callback
    // out of the caller's own stack, which may be a React effect cleanup.
    cancel() {
      isCancelled = true;
      clearWatchdog();
      options.cancel();
      if (isStreamDone && !isFinished) queueMicrotask(finishTurn);
    },
  };
}
