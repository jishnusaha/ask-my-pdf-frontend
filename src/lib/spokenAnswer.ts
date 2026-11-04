// Speaks a streamed answer one sentence at a time and types each sentence out
// on screen while its voice plays, like live subtitles. A sentence's voice and
// its typing start together, and the next sentence starts only when both are
// done. It imports no `@/` modules, and speak / cancel are passed in instead of
// imported from speaker.ts, so the unit tests can run it under Node's
// `--experimental-strip-types` with a fake voice (keep to erasable TypeScript
// syntax).

import { takeSentences, toSpeechText } from './speechText.ts';

interface ISpeakCallbacks {
  onStart?: () => void;
  onEnd?: () => void;
}

interface ISpokenAnswerOptions {
  speak: (text: string, callbacks: ISpeakCallbacks) => void;
  cancel: () => void;
  // Receives the raw on-screen text (citations and all) a few characters at a
  // time, typed out in step with the voice. Without it nothing is typed and
  // each sentence moves on as soon as its voice ends (read-aloud, where the
  // answer is already on screen).
  onReveal?: (text: string) => void;
}

// One sentence of the answer. `text` is what appears on screen, `spoken` what
// the voice says (possibly empty: a lone "[Page 4]"). The flags track the
// sentence while it is the current one.
interface ISentence {
  text: string;
  spoken: string;
  isAudioDone: boolean;
  isTypingStarted: boolean;
  isTypingDone: boolean;
  // When the voice reported `start`, for measuring its speed.
  audioStartedAt: number | null;
}

// Some browsers sometimes skip `end` for an utterance, and the turn must never
// stay locked. Once a sentence is handed to the voice, a watchdog gives it this
// long to play (plus a margin), counted in spoken characters, and then stops
// the voice and treats the sentence's audio as ended. It starts over when the
// voice reports `start`, so a slow start does not eat the margin.
const SPEECH_CHARS_PER_SECOND = 12;
const SPEECH_TIMEOUT_MARGIN_MS = 5000;

// A sentence's typing normally starts when its voice does. If `start` is not
// reported within this time (some browsers skip it), typing starts anyway.
const START_FALLBACK_MS = 1500;

// How often the typing checks the clock. Each tick works out how much text
// should be visible from the elapsed time, so a throttled background tab
// catches up instead of falling behind.
const TICK_MS = 30;

// Typing speed in spoken characters per second, for the browser's default
// voice rate. It starts at a typical value and then follows the measured speed
// of the voice (see below), clamped so one odd measurement cannot make the text
// crawl or flash by.
const DEFAULT_CHARS_PER_SECOND = 14;
const MIN_CHARS_PER_SECOND = 6;
const MAX_CHARS_PER_SECOND = 30;

// A very short sentence still takes this long to type.
const MIN_TYPING_MS = 300;

// A sentence with no voice (a lone "[Page 4]") is typed at this many steps per
// second.
const NO_AUDIO_UNITS_PER_SECOND = 60;

// A citation is not spoken, so it is typed in one step instead of letter by
// letter. Must stay in sync with `CITATION_RE` in speechText.ts (not exported
// there).
const CITATION_RE = /\[Page\s+\d+\]/gi;

// The steps of the typing: each citation is one step, every other character
// (a whole code point, so an emoji is not cut in half) is one step. Joined
// together they are exactly `text`.
function splitIntoUnits(text: string): string[] {
  const units: string[] = [];
  const pushCharacters = (part: string) => {
    for (const character of part) units.push(character);
  };

  let last = 0;
  for (const match of text.matchAll(CITATION_RE)) {
    pushCharacters(text.slice(last, match.index));
    units.push(match[0]);
    last = match.index + match[0].length;
  }
  pushCharacters(text.slice(last));
  return units;
}

export function createSpokenAnswer(options: ISpokenAnswerOptions) {
  // Streamed text that does not form a complete sentence yet.
  let buffer = '';
  // Complete sentences waiting for their turn. Only the current sentence is
  // ever handed to the voice, so the typing can never fall behind the audio by
  // more than one sentence.
  let queue: ISentence[] = [];
  let current: ISentence | null = null;
  let charsPerSecond = DEFAULT_CHARS_PER_SECOND;
  let isStreamDone = false;
  let isCancelled = false;
  let isFinished = false;
  let onFinished: (() => void) | null = null;
  // Timers of the current sentence; there is only ever one of each.
  let startFallback: ReturnType<typeof setTimeout> | null = null;
  let typingTimer: ReturnType<typeof setInterval> | null = null;
  let watchdog: ReturnType<typeof setTimeout> | null = null;

  function clearStartFallback() {
    if (startFallback === null) return;
    clearTimeout(startFallback);
    startFallback = null;
  }

  function clearTypingTimer() {
    if (typingTimer === null) return;
    clearInterval(typingTimer);
    typingTimer = null;
  }

  function clearWatchdog() {
    if (watchdog === null) return;
    clearTimeout(watchdog);
    watchdog = null;
  }

  function clearTimers() {
    clearStartFallback();
    clearTypingTimer();
    clearWatchdog();
  }

  // The turn is over. onFinished runs at most once, however many times this is
  // reached (last sentence, or cancel).
  function finishTurn() {
    if (isFinished) return;
    isFinished = true;
    clearTimers();
    onFinished?.();
  }

  // The turn is over once the stream is done and the last sentence has played
  // and been typed.
  function checkFinished() {
    if (!isStreamDone || current !== null || queue.length > 0) return;
    finishTurn();
  }

  // Starts the next sentence, unless one is still in progress. Called when a
  // sentence is added and when the current one is done.
  function playNext() {
    if (isCancelled || isFinished || current !== null) return;
    const next = queue.shift();
    if (!next) {
      checkFinished();
      return;
    }
    startSentence(next);
  }

  // The current sentence moves on only when both its voice and its typing are
  // done; whichever finishes first waits for the other.
  function advanceIfDone(item: ISentence) {
    if (current !== item || !item.isAudioDone || !item.isTypingDone) return;
    clearTimers();
    current = null;
    playNext();
  }

  // Types the sentence out over the time its voice is expected to take, and
  // does nothing if it is already typing or `item` is no longer current.
  function startTyping(item: ISentence) {
    if (current !== item || item.isTypingStarted) return;
    item.isTypingStarted = true;
    clearStartFallback();

    const units = splitIntoUnits(item.text);
    const durationMs =
      item.spoken === ''
        ? (units.length / NO_AUDIO_UNITS_PER_SECOND) * 1000
        : Math.max(MIN_TYPING_MS, (item.spoken.length / charsPerSecond) * 1000);
    const startedAt = Date.now();
    let shown = 0;

    typingTimer = setInterval(() => {
      if (current !== item) return;
      const elapsed = Date.now() - startedAt;
      // The whole remainder at the end, so rounding never leaves a character
      // behind.
      const target =
        elapsed >= durationMs
          ? units.length
          : Math.floor((units.length * elapsed) / durationMs);
      if (target > shown) {
        options.onReveal?.(units.slice(shown, target).join(''));
        shown = target;
      }
      if (shown < units.length) return;
      clearTypingTimer();
      item.isTypingDone = true;
      advanceIfDone(item);
    }, TICK_MS);
  }

  // (Re)starts the watchdog of the current sentence's audio. If `end` has not
  // been reported by then, the voice is stopped (a stuck utterance would block
  // the browser's queue) and the audio counts as ended. A late `end` or `error`
  // for it is ignored: `isAudioDone` is already set.
  function armWatchdog(item: ISentence) {
    clearWatchdog();
    const seconds = Math.ceil(item.spoken.length / SPEECH_CHARS_PER_SECOND);
    watchdog = setTimeout(
      () => {
        watchdog = null;
        if (current !== item || item.isAudioDone) return;
        options.cancel();
        item.isAudioDone = true;
        startTyping(item);
        advanceIfDone(item);
      },
      seconds * 1000 + SPEECH_TIMEOUT_MARGIN_MS,
    );
  }

  // Speed of the voice in spoken characters per second, taken from how long the
  // sentence really took. The browser's word `boundary` events are not used:
  // Chrome's Google voices usually do not fire them, while `start` and `end`
  // work with every voice. Each measurement is averaged with the previous
  // estimate so the pace changes smoothly.
  function learnSpeed(item: ISentence, endedAt: number) {
    if (item.audioStartedAt === null) return;
    const seconds = (endedAt - item.audioStartedAt) / 1000;
    const measured =
      seconds > 0 ? item.spoken.length / seconds : MAX_CHARS_PER_SECOND;
    const clamped = Math.min(
      MAX_CHARS_PER_SECOND,
      Math.max(MIN_CHARS_PER_SECOND, measured),
    );
    charsPerSecond = (charsPerSecond + clamped) / 2;
  }

  function startSentence(item: ISentence) {
    current = item;

    // Without a reveal callback there is nothing to type (read-aloud).
    if (!options.onReveal) {
      item.isTypingStarted = true;
      item.isTypingDone = true;
    }

    if (item.spoken === '') {
      // Nothing to say (a lone "[Page 4]"): it is typed at once, in order.
      item.isAudioDone = true;
      startTyping(item);
      advanceIfDone(item);
      return;
    }

    // Timers first: a voice may report events before speak() returns.
    armWatchdog(item);
    if (options.onReveal) {
      startFallback = setTimeout(() => {
        startFallback = null;
        startTyping(item);
      }, START_FALLBACK_MS);
    }
    options.speak(item.spoken, {
      onStart: () => {
        if (current !== item || item.isAudioDone) return;
        if (item.audioStartedAt !== null) return;
        item.audioStartedAt = Date.now();
        armWatchdog(item);
        startTyping(item);
      },
      onEnd: () => {
        // Some browsers fire both `end` and `error` for one utterance, and an
        // old or cancelled sentence may report late; count it once, and only
        // for the sentence that is playing.
        if (current !== item || item.isAudioDone) return;
        item.isAudioDone = true;
        clearWatchdog();
        learnSpeed(item, Date.now());
        // Some browsers skip `start`; the sentence must not be lost.
        startTyping(item);
        advanceIfDone(item);
      },
    });
  }

  function enqueue(sentence: string) {
    queue.push({
      text: sentence,
      spoken: toSpeechText(sentence),
      isAudioDone: false,
      isTypingStarted: false,
      isTypingDone: false,
      audioStartedAt: null,
    });
  }

  return {
    addText(delta: string) {
      if (isCancelled) return;
      buffer += delta;
      const { sentences, rest } = takeSentences(buffer);
      buffer = rest;
      sentences.forEach(enqueue);
      playNext();
    },

    // The stream is done: queue what is left, and call `callback` once the last
    // sentence has played and been typed (at once if there is nothing left). If
    // the voice never reports an end, the watchdog moves on after a while.
    finish(callback: () => void) {
      if (isCancelled) {
        if (isFinished) return;
        isFinished = true;
        callback();
        return;
      }
      // Whitespace-only text still goes through (it is never spoken), so that
      // everything streamed is shown in the end.
      if (buffer !== '') enqueue(buffer);
      buffer = '';
      isStreamDone = true;
      onFinished = callback;
      playNext();
      checkFinished();
    },

    // Stops the voice and the typing; nothing more appears on screen. If
    // finish() was already called, the turn ends on a microtask: the real voice
    // reports the stopped utterances as ended too, but that is not relied on.
    // The microtask keeps the callback out of the caller's own stack, which may
    // be a React effect cleanup.
    cancel() {
      isCancelled = true;
      current = null;
      queue = [];
      clearTimers();
      options.cancel();
      if (isStreamDone && !isFinished) queueMicrotask(finishTurn);
    },
  };
}
