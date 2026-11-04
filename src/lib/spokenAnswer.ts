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

export function createSpokenAnswer(options: ISpokenAnswerOptions) {
  // Streamed text that does not form a complete sentence yet.
  let buffer = '';
  // The newest sentence handed to the voice, for the empty-sentence rule below.
  let lastItem: IQueuedSentence | null = null;
  // Sentences handed to the voice whose onEnd has not run yet.
  let pendingCount = 0;
  let isStreamDone = false;
  let isCancelled = false;
  let isFinished = false;
  let onFinished: (() => void) | null = null;

  // Each sentence appears once. After cancel nothing appears, even if the
  // browser still reports the cancelled utterances as started or ended.
  function reveal(item: IQueuedSentence) {
    if (isCancelled || item.isRevealed) return;
    item.isRevealed = true;
    options.onReveal(item.text);
  }

  // The turn is over once the stream is done and the last sentence has ended.
  // onFinished runs at most once, however many times this is reached.
  function checkFinished() {
    if (!isStreamDone || pendingCount > 0 || isFinished) return;
    isFinished = true;
    onFinished?.();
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
    // Some browsers fire both `end` and `error` for one utterance; count once.
    let isEnded = false;
    options.speak(spoken, {
      onStart: () => reveal(item),
      onEnd: () => {
        // Some browsers skip `start`; the sentence must not be lost.
        reveal(item);
        if (isEnded) return;
        isEnded = true;
        pendingCount--;
        checkFinished();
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
    },

    // Stops the voice and the subtitles. onEnd still runs for the stopped
    // utterances, so a pending finish() callback still completes, just without
    // revealing anything.
    cancel() {
      isCancelled = true;
      options.cancel();
    },
  };
}
