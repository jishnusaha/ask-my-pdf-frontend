// The only module that touches the browser's `speechSynthesis`. Everything else
// calls speak() / cancelSpeech() / unlockSpeech(), so swapping in a server TTS
// later means changing this one file. Nothing here runs at import time, so
// importing it during SSR is safe.

interface ISpeakCallbacks {
  onStart?: () => void;
  onEnd?: () => void;
}

// The voice chosen by pickVoice(); null means "let the browser use its default".
let preferredVoice: SpeechSynthesisVoice | null = null;
let isWatchingVoices = false;
let isUnlocked = false;

// Utterances that have not finished yet. Chrome can garbage-collect an
// utterance while it is still speaking, and then `onend` never fires. Holding a
// reference here until finish() prevents that.
const pendingUtterances = new Set<SpeechSynthesisUtterance>();

export function isSpeechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

function pickVoice(
  voices: SpeechSynthesisVoice[],
): SpeechSynthesisVoice | null {
  const english = voices.filter(voice =>
    voice.lang.toLowerCase().startsWith('en'),
  );
  return (
    english.find(voice => /natural|google|enhanced/i.test(voice.name)) ??
    english.find(voice => voice.default) ??
    english[0] ??
    null
  );
}

function refreshVoice() {
  preferredVoice = pickVoice(window.speechSynthesis.getVoices());
}

// Voices load late: getVoices() is often empty on the first call, and the
// browser announces the real list with `voiceschanged`. So read once on first
// use and pick again whenever the list changes.
function watchVoices() {
  if (isWatchingVoices) return;
  isWatchingVoices = true;
  window.speechSynthesis.addEventListener('voiceschanged', refreshVoice);
  refreshVoice();
}

// Queues one utterance; the browser plays queued utterances in order. Callers
// must have checked isSpeechSupported().
function enqueue(
  text: string,
  { onStart, onEnd, volume }: ISpeakCallbacks & { volume?: number },
) {
  watchVoices();

  const utterance = new SpeechSynthesisUtterance(text);
  if (preferredVoice) utterance.voice = preferredVoice;
  utterance.lang = preferredVoice?.lang ?? 'en-US';
  if (volume !== undefined) utterance.volume = volume;

  // Some browsers fire both `end` and `error` for one utterance, and cancel()
  // fires `error`, so onEnd must run at most once.
  let isFinished = false;
  const finish = () => {
    if (isFinished) return;
    isFinished = true;
    pendingUtterances.delete(utterance);
    onEnd?.();
  };

  utterance.onstart = () => onStart?.();
  utterance.onend = finish;
  // An error counts as the end, so a caller waiting on onEnd never hangs.
  utterance.onerror = finish;

  pendingUtterances.add(utterance);
  window.speechSynthesis.speak(utterance);
}

// Speaks `text` after whatever is already queued. `onEnd` runs once when it
// finishes, fails or is cancelled; it also runs (asynchronously) when speech is
// unsupported, so a caller waiting on it never hangs.
export function speak(
  text: string,
  { onStart, onEnd }: ISpeakCallbacks = {},
): void {
  if (!isSpeechSupported()) {
    queueMicrotask(() => onEnd?.());
    return;
  }
  enqueue(text, { onStart, onEnd });
}

// Stops the current utterance and drops the queued ones. Their `onEnd`
// callbacks still run, because cancelling makes the browser fire `error`.
export function cancelSpeech(): void {
  if (!isSpeechSupported()) return;
  window.speechSynthesis.cancel();
}

// iOS only allows speech that was started from a user tap, and after one such
// utterance later speech is allowed too. So play a silent one, once per page
// load. Must be called synchronously inside a user tap handler (not after an
// await), or iOS will not count it as part of the tap.
export function unlockSpeech(): void {
  if (!isSpeechSupported() || isUnlocked) return;
  isUnlocked = true;
  // iOS ignores an empty utterance, so the text is a short non-empty string.
  enqueue(' . ', { volume: 0 });
}
