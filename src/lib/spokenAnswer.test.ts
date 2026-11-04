import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { createSpokenAnswer } from './spokenAnswer.ts';

interface IFakeCall {
  text: string;
  callbacks: { onStart?: () => void; onEnd?: () => void };
}

// A voice that only records what it was asked to say. The tests fire onStart /
// onEnd by hand, the way the browser would while the audio plays, and move the
// clock by hand. Without `reveal` there is no onReveal (read-aloud).
function setup({ reveal = true }: { reveal?: boolean } = {}) {
  const calls: IFakeCall[] = [];
  const reveals: string[] = [];
  let cancelCount = 0;
  let finishedCount = 0;
  const answer = createSpokenAnswer({
    speak: (text, callbacks) => calls.push({ text, callbacks }),
    cancel: () => {
      cancelCount++;
    },
    onReveal: reveal ? text => reveals.push(text) : undefined,
  });
  return {
    answer,
    calls,
    reveals,
    cancelCount: () => cancelCount,
    finishedCount: () => finishedCount,
    finish: () =>
      answer.finish(() => {
        finishedCount++;
      }),
  };
}

function feed(
  answer: { addText: (delta: string) => void },
  text: string,
  size: number,
) {
  for (let i = 0; i < text.length; i += size) {
    answer.addText(text.slice(i, i + size));
  }
}

// Every test runs on a fake clock (setTimeout, setInterval and Date). The
// numbers below are the documented ones (14 spoken characters per second to
// start with, a 30 ms typing tick, a 1500 ms start fallback, 12 spoken
// characters per second plus 5 seconds for the watchdog), not the constants of
// the module.
function timerTest(name: string, body: () => void | Promise<void>) {
  test(name, async () => {
    mock.timers.enable({
      apis: ['setTimeout', 'setInterval', 'Date'],
      now: 0,
    });
    try {
      await body();
    } finally {
      mock.timers.reset();
    }
  });
}

// The fake clock runs a callback with the clock already at the end of the tick,
// so time is moved in small steps for the typing to see every moment.
function advance(ms: number) {
  for (let elapsed = 0; elapsed < ms; elapsed += 10) mock.timers.tick(10);
}

const typingMs = (spokenLength: number, charsPerSecond = 14) =>
  Math.max(300, (spokenLength / charsPerSecond) * 1000);

const budgetFor = (spokenLength: number) =>
  Math.ceil(spokenLength / 12) * 1000 + 5000;

// Spoken: "Dropout randomly turns off neurons." (35 characters, 2500 ms typing
// at the start speed) and "It was proposed in 2014 by Hinton." (34 characters).
const SENTENCE_1 = 'Dropout randomly turns off neurons. ';
const SENTENCE_2 = 'It was proposed in 2014 by Hinton. ';
const SPOKEN_1_LENGTH = 35;
const SPOKEN_2_LENGTH = 34;

timerTest('speaks a sentence once it is complete and types it out', () => {
  const { answer, calls, reveals } = setup();

  // The period alone does not end the sentence; the space after it does.
  feed(answer, 'Dropout randomly turns off neurons [Page 4].', 4);
  assert.equal(calls.length, 0);
  answer.addText(' ');
  assert.equal(calls.length, 1);
  // The citation is left out of the speech.
  assert.equal(calls[0].text, 'Dropout randomly turns off neurons.');
  assert.deepEqual(reveals, []);

  // The next sentence is still incomplete (no space after its period).
  feed(answer, 'It was proposed in 2014 [Page 5].', 3);
  assert.equal(calls.length, 1);

  calls[0].callbacks.onStart?.();
  advance(typingMs(SPOKEN_1_LENGTH) + 40);
  // The screen gets the raw sentence, citation included.
  assert.equal(
    reveals.join(''),
    'Dropout randomly turns off neurons [Page 4]. ',
  );
  assert.equal(calls.length, 1);
});

timerTest(
  'one sentence at a time: the next starts after audio and typing',
  () => {
    const { answer, calls, finish } = setup();

    answer.addText(SENTENCE_1 + SENTENCE_2);
    finish();
    // Both sentences are complete, but only the first is handed to the voice.
    assert.equal(calls.length, 1);

    calls[0].callbacks.onStart?.();
    advance(1000);
    // The audio ends first; the typing (2500 ms) is not done.
    calls[0].callbacks.onEnd?.();
    assert.equal(calls.length, 1);
    advance(1480);
    assert.equal(calls.length, 1);

    // The typing finishes: now the second sentence starts.
    advance(50);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].text, 'It was proposed in 2014 by Hinton.');
  },
);

timerTest('typing waits for the voice to start, then follows it', () => {
  const { answer, calls, reveals } = setup();

  answer.addText(SENTENCE_1);
  // Before the voice starts nothing appears (the fallback is at 1500 ms).
  advance(1000);
  assert.equal(reveals.length, 0);

  calls[0].callbacks.onStart?.();
  advance(1000);
  const partial = reveals.join('');
  assert.ok(partial.length > 0 && partial.length < SENTENCE_1.length);
  assert.ok(SENTENCE_1.startsWith(partial));
  // A smooth pace: a few characters per tick at most, never a whole line.
  assert.ok(reveals.length > 1);
  assert.ok(reveals.every(chunk => chunk.length <= 2));

  advance(typingMs(SPOKEN_1_LENGTH));
  assert.equal(reveals.join(''), SENTENCE_1);
});

timerTest(
  'typing ends first: the next sentence waits for the audio end',
  () => {
    const { answer, calls, reveals, finish } = setup();

    answer.addText(SENTENCE_1 + SENTENCE_2);
    finish();
    calls[0].callbacks.onStart?.();
    advance(4000);
    // The sentence is fully typed, but the voice is still talking.
    assert.equal(reveals.join(''), SENTENCE_1);
    assert.equal(calls.length, 1);

    // At once on the end: nothing else to wait for.
    calls[0].callbacks.onEnd?.();
    assert.equal(calls.length, 2);
    assert.equal(reveals.join(''), SENTENCE_1);
  },
);

timerTest('the next sentence is typed only once its own voice starts', () => {
  const { answer, calls, reveals, finish } = setup();

  answer.addText(SENTENCE_1 + SENTENCE_2);
  finish();
  calls[0].callbacks.onStart?.();
  advance(1000);
  calls[0].callbacks.onEnd?.();
  // The first sentence is typed at 2500 ms; the second is handed to the voice
  // then, and waits for the voice to start (the fallback is 1500 ms later).
  advance(1600);
  assert.equal(calls.length, 2);
  assert.equal(reveals.join(''), SENTENCE_1);
  advance(1000);
  assert.equal(reveals.join(''), SENTENCE_1);

  calls[1].callbacks.onStart?.();
  advance(typingMs(SPOKEN_2_LENGTH) + 40);
  assert.equal(reveals.join(''), SENTENCE_1 + SENTENCE_2);
});

timerTest('a citation appears in one step, never half typed', () => {
  const { answer, calls, reveals, finish } = setup();

  answer.addText('Revenue grew a lot this year [Page 4]. ');
  finish();
  calls[0].callbacks.onStart?.();

  for (let elapsed = 0; elapsed < 4000; elapsed += 10) {
    mock.timers.tick(10);
    // No "[Pa" or "[Page 4" at the end of what is on screen.
    assert.doesNotMatch(reveals.join(''), /\[[^\]]*$/);
  }
  assert.equal(reveals.join(''), 'Revenue grew a lot this year [Page 4]. ');
  // The whole citation arrives inside one chunk.
  assert.ok(reveals.some(chunk => chunk.includes('[Page 4]')));
  assert.ok(
    reveals.every(chunk => chunk.includes('[') === chunk.includes(']')),
  );
});

timerTest('without a start event typing begins after the fallback', () => {
  const { answer, calls, reveals, finish, finishedCount } = setup();

  answer.addText(SENTENCE_1);
  finish();

  advance(1490);
  assert.deepEqual(reveals, []);

  advance(10 + 300);
  const partial = reveals.join('');
  assert.ok(partial.length > 0 && partial.length < SENTENCE_1.length);
  assert.ok(SENTENCE_1.startsWith(partial));

  // The turn still completes once the voice ends and the typing is done.
  calls[0].callbacks.onEnd?.();
  advance(typingMs(SPOKEN_1_LENGTH));
  assert.equal(reveals.join(''), SENTENCE_1);
  assert.equal(finishedCount(), 1);
});

timerTest('an end without a start still types the sentence and ends', () => {
  const { answer, calls, reveals, finish, finishedCount } = setup();

  answer.addText(SENTENCE_1 + SENTENCE_2);
  finish();
  // The browser skipped `start` and reports the end straight away.
  calls[0].callbacks.onEnd?.();
  assert.deepEqual(reveals, []);
  assert.equal(calls.length, 1);

  advance(300);
  assert.ok(reveals.join('').length > 0);
  assert.equal(calls.length, 1);

  advance(typingMs(SPOKEN_1_LENGTH));
  assert.equal(reveals.join(''), SENTENCE_1);
  assert.equal(calls.length, 2);

  calls[1].callbacks.onEnd?.();
  assert.equal(finishedCount(), 0);
  advance(typingMs(SPOKEN_2_LENGTH) + 40);
  assert.equal(reveals.join(''), SENTENCE_1 + SENTENCE_2);
  assert.equal(finishedCount(), 1);
});

timerTest('finish waits for the last end and the last typing', () => {
  const { answer, calls, reveals, finish, finishedCount } = setup();

  answer.addText('Dropout randomly turns off neurons [Page 4]. ');
  answer.addText('It was proposed in 2014 [Page 5].');
  finish();
  assert.equal(calls.length, 1);
  assert.equal(finishedCount(), 0);

  calls[0].callbacks.onStart?.();
  calls[0].callbacks.onEnd?.();
  assert.equal(finishedCount(), 0);
  advance(typingMs(SPOKEN_1_LENGTH) + 40);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].text, 'It was proposed in 2014.');
  assert.equal(finishedCount(), 0);

  calls[1].callbacks.onStart?.();
  calls[1].callbacks.onEnd?.();
  assert.equal(finishedCount(), 0);
  advance(typingMs(24) + 40);
  assert.equal(finishedCount(), 1);

  // A second end for the same utterance (end plus error) changes nothing.
  calls[1].callbacks.onEnd?.();
  calls[0].callbacks.onEnd?.();
  advance(10_000);
  assert.equal(finishedCount(), 1);
  assert.equal(calls.length, 2);

  assert.equal(
    reveals.join(''),
    'Dropout randomly turns off neurons [Page 4]. It was proposed in 2014 [Page 5].',
  );
});

// Speed. The first sentence is on the voice for `firstAudioMs`; this returns
// how much of the second one (34 spoken characters) is on screen 2100 ms after
// its voice started.
function secondSentenceShownAfter(firstAudioMs: number) {
  const { answer, calls, reveals, finish } = setup();
  answer.addText(SENTENCE_1 + SENTENCE_2);
  finish();

  calls[0].callbacks.onStart?.();
  advance(firstAudioMs);
  calls[0].callbacks.onEnd?.();
  // Wait for the first sentence to be typed at the start speed (2500 ms).
  while (calls.length < 2) advance(10);
  const before = reveals.join('').length;

  calls[1].callbacks.onStart?.();
  advance(2100);
  return reveals.join('').length - before;
}

timerTest('typing follows the measured speed of the voice', () => {
  // 35 characters in 1750 ms is 20 per second: the new estimate is 17, so the
  // second sentence takes about 2000 ms and is complete after 2100 ms.
  assert.equal(secondSentenceShownAfter(1750), SENTENCE_2.length);
  // 35 characters in 2500 ms is 14 per second, the start value: about
  // 2430 ms, so the sentence is still being typed after 2100 ms.
  const atDefaultSpeed = secondSentenceShownAfter(2500);
  assert.ok(atDefaultSpeed > 0 && atDefaultSpeed < SENTENCE_2.length);
});

// The measurement is clamped to 6..30 characters per second and averaged with
// the previous estimate (14).
for (const { name, audioMs, estimate } of [
  { name: 'slow', audioMs: 7900, estimate: 10 },
  { name: 'instant', audioMs: 0, estimate: 22 },
]) {
  timerTest(`a ${name} measurement is clamped before it is used`, () => {
    const { answer, calls, reveals, finish } = setup();
    answer.addText(SENTENCE_1 + SENTENCE_2);
    finish();
    calls[0].callbacks.onStart?.();
    advance(audioMs);
    calls[0].callbacks.onEnd?.();
    while (calls.length < 2) advance(10);
    const before = reveals.join('').length;
    calls[1].callbacks.onStart?.();

    const expectedMs = typingMs(SPOKEN_2_LENGTH, estimate);
    advance(expectedMs - 100);
    assert.ok(reveals.join('').length - before < SENTENCE_2.length);
    advance(100 + 40);
    assert.equal(reveals.join('').length - before, SENTENCE_2.length);
  });
}

timerTest(
  'an end that never comes is cut off per sentence, then it goes on',
  () => {
    const { answer, calls, reveals, cancelCount, finish, finishedCount } =
      setup();

    answer.addText(SENTENCE_1 + SENTENCE_2);
    finish();
    const budget = budgetFor(SPOKEN_1_LENGTH);

    calls[0].callbacks.onStart?.();
    // The typing is done long before the budget; the audio is what holds it.
    advance(budget - 10);
    assert.equal(reveals.join(''), SENTENCE_1);
    assert.equal(cancelCount(), 0);
    assert.equal(calls.length, 1);

    advance(10);
    assert.equal(cancelCount(), 1);
    assert.equal(calls.length, 2);
    assert.equal(finishedCount(), 0);

    // The browser reports the stopped utterance late: it must not end the
    // second sentence's audio or start anything.
    calls[0].callbacks.onStart?.();
    calls[0].callbacks.onEnd?.();
    advance(100);
    assert.equal(calls.length, 2);
    assert.equal(finishedCount(), 0);
    assert.equal(cancelCount(), 1);

    calls[1].callbacks.onStart?.();
    advance(1000);
    calls[1].callbacks.onEnd?.();
    advance(typingMs(SPOKEN_2_LENGTH) + 40);
    assert.equal(finishedCount(), 1);
    assert.equal(reveals.join(''), SENTENCE_1 + SENTENCE_2);
    assert.equal(cancelCount(), 1);
  },
);

timerTest(
  'the budget runs from the speak call when no start is reported',
  () => {
    const { answer, calls, cancelCount, finish, finishedCount } = setup();

    answer.addText(SENTENCE_1);
    finish();
    const budget = budgetFor(SPOKEN_1_LENGTH);

    advance(budget - 10);
    assert.equal(cancelCount(), 0);
    assert.equal(finishedCount(), 0);

    // The typing started on the fallback and is long done; the audio is cut off.
    advance(10);
    assert.equal(cancelCount(), 1);
    assert.equal(finishedCount(), 1);
    calls[0].callbacks.onEnd?.();
    advance(100_000);
    assert.equal(finishedCount(), 1);
    assert.equal(cancelCount(), 1);
  },
);

timerTest('a start event restarts the budget', () => {
  const { answer, calls, cancelCount, finish, finishedCount } = setup();

  answer.addText(SENTENCE_1);
  finish();
  const budget = budgetFor(SPOKEN_1_LENGTH);

  advance(3000);
  calls[0].callbacks.onStart?.();
  advance(budget - 10);
  assert.equal(cancelCount(), 0);
  advance(10);
  assert.equal(cancelCount(), 1);
  assert.equal(finishedCount(), 1);
});

timerTest('a normal end clears the budget', () => {
  const { answer, calls, cancelCount, finish, finishedCount } = setup();

  answer.addText(SENTENCE_1);
  finish();
  calls[0].callbacks.onStart?.();
  calls[0].callbacks.onEnd?.();
  advance(typingMs(SPOKEN_1_LENGTH) + 40);
  assert.equal(finishedCount(), 1);

  advance(100_000);
  assert.equal(finishedCount(), 1);
  assert.equal(cancelCount(), 0);
});

timerTest('read-aloud (no onReveal) is not slowed down by typing', () => {
  const { answer, calls, reveals, finish, finishedCount } = setup({
    reveal: false,
  });

  answer.addText(SENTENCE_1 + SENTENCE_2);
  finish();
  assert.equal(calls.length, 1);

  // No time passes anywhere in this test: the next sentence follows the end of
  // the audio at once, and so does the end of the turn.
  calls[0].callbacks.onEnd?.();
  assert.equal(calls.length, 2);
  assert.equal(finishedCount(), 0);

  calls[1].callbacks.onStart?.();
  calls[1].callbacks.onEnd?.();
  assert.equal(finishedCount(), 1);
  assert.deepEqual(reveals, []);
});

timerTest('read-aloud still gets the per-sentence watchdog', () => {
  const { answer, calls, cancelCount, finish, finishedCount } = setup({
    reveal: false,
  });

  answer.addText(SENTENCE_1 + SENTENCE_2);
  finish();
  advance(budgetFor(SPOKEN_1_LENGTH));
  assert.equal(cancelCount(), 1);
  assert.equal(calls.length, 2);

  calls[1].callbacks.onEnd?.();
  assert.equal(finishedCount(), 1);
});

timerTest('a citation-only sentence is typed in order, without speech', () => {
  const { answer, calls, reveals, finish, finishedCount } = setup();

  answer.addText('Revenue grew a lot this year.\n');
  // Only a citation: nothing to say, and it waits behind the first sentence.
  answer.addText('[Page 4]\n');
  answer.addText('Costs fell by a lot as well.\n');
  answer.addText('[Page 6]');
  finish();
  assert.equal(calls.length, 1);

  calls[0].callbacks.onStart?.();
  calls[0].callbacks.onEnd?.();
  advance(typingMs(29) + 40);
  assert.ok(reveals.join('').startsWith('Revenue grew a lot this year.\n'));

  // The citation line is typed with no voice (a few steps at 60 per second),
  // and then the next sentence starts.
  assert.equal(calls.length, 1);
  advance(100);
  assert.equal(reveals.join(''), 'Revenue grew a lot this year.\n[Page 4]\n');
  assert.equal(calls.length, 2);
  assert.equal(calls[1].text, 'Costs fell by a lot as well.');

  calls[1].callbacks.onStart?.();
  calls[1].callbacks.onEnd?.();
  advance(typingMs(28) + 140);
  assert.equal(
    reveals.join(''),
    'Revenue grew a lot this year.\n[Page 4]\nCosts fell by a lot as well.\n[Page 6]',
  );
  assert.equal(finishedCount(), 1);
  assert.equal(calls.length, 2);
});

timerTest('a citation before any sentence is typed right away', () => {
  const { answer, calls, reveals } = setup();

  answer.addText('[Page 3]\n');
  assert.equal(calls.length, 0);
  assert.deepEqual(reveals, []);
  advance(100);
  assert.equal(reveals.join(''), '[Page 3]\n');
  // The citation is one step.
  assert.equal(reveals[0], '[Page 3]');

  answer.addText('Revenue grew a lot this year.\n');
  assert.equal(calls.length, 1);
});

timerTest('finish with nothing speakable types the text and ends', () => {
  const { answer, calls, reveals, finish, finishedCount } = setup();

  answer.addText('[Page 4]');
  finish();
  assert.equal(calls.length, 0);
  assert.equal(finishedCount(), 0);

  advance(100);
  assert.deepEqual(reveals, ['[Page 4]']);
  assert.equal(finishedCount(), 1);
});

timerTest('finish with nothing speakable ends at once in read-aloud', () => {
  const { answer, calls, finish, finishedCount } = setup({ reveal: false });

  answer.addText('[Page 4]');
  finish();
  assert.equal(calls.length, 0);
  assert.equal(finishedCount(), 1);
});

timerTest('finish with no text at all ends at once', () => {
  const { calls, reveals, finish, finishedCount } = setup();

  finish();

  assert.equal(calls.length, 0);
  assert.deepEqual(reveals, []);
  assert.equal(finishedCount(), 1);
});

timerTest('cancel in the middle of typing stops everything', () => {
  const { answer, calls, reveals, cancelCount, finish, finishedCount } =
    setup();

  answer.addText(SENTENCE_1 + SENTENCE_2);
  calls[0].callbacks.onStart?.();
  advance(1000);
  const shown = reveals.join('');
  assert.ok(shown.length > 0 && shown.length < SENTENCE_1.length);

  answer.cancel();
  assert.equal(cancelCount(), 1);

  // Nothing new is typed or spoken, whatever the browser reports or the time.
  answer.addText('This sentence arrives too late. ');
  calls[0].callbacks.onEnd?.();
  advance(10_000);
  assert.equal(calls.length, 1);
  assert.equal(reveals.join(''), shown);
  assert.equal(finishedCount(), 0);

  finish();
  assert.equal(finishedCount(), 1);
  assert.equal(reveals.join(''), shown);

  // Once only, even if asked again.
  finish();
  advance(10_000);
  assert.equal(finishedCount(), 1);
  assert.equal(calls.length, 1);
  assert.equal(cancelCount(), 1);
});

timerTest(
  'cancel after finish ends the turn on a microtask, once',
  async () => {
    const { answer, calls, reveals, cancelCount, finish, finishedCount } =
      setup();

    answer.addText(SENTENCE_1 + SENTENCE_2);
    finish();
    calls[0].callbacks.onStart?.();
    advance(500);
    const shown = reveals.join('');

    answer.cancel();
    assert.equal(cancelCount(), 1);
    // Not inside cancel(): the caller may be in a React effect cleanup.
    assert.equal(finishedCount(), 0);

    await Promise.resolve();
    assert.equal(finishedCount(), 1);

    // The browser reports the stopped utterance afterwards, and time passes: no
    // second finish, no extra cancel, nothing typed, nothing spoken.
    calls[0].callbacks.onStart?.();
    calls[0].callbacks.onEnd?.();
    advance(100_000);
    await Promise.resolve();
    assert.equal(finishedCount(), 1);
    assert.equal(cancelCount(), 1);
    assert.equal(calls.length, 1);
    assert.equal(reveals.join(''), shown);
  },
);

timerTest(
  'cancel before finish, then finish, ends at once and once',
  async () => {
    const { answer, calls, cancelCount, finish, finishedCount } = setup();

    answer.addText(SENTENCE_1);
    answer.cancel();
    assert.equal(finishedCount(), 0);

    finish();
    assert.equal(finishedCount(), 1);

    await Promise.resolve();
    calls[0].callbacks.onEnd?.();
    advance(100_000);
    assert.equal(finishedCount(), 1);
    assert.equal(cancelCount(), 1);
  },
);

// Whatever the chunking and the timing, once everything has played the screen
// has received exactly the streamed text: no character lost, repeated or
// reordered, and the turn ends once.
const SWEEP_TEXT =
  'Dropout randomly turns off neurons [Page 4]. It was proposed in 2014 [Page 5].\n' +
  '- First point is about regularisation [Page 6]\n' +
  '- Second point is about overfitting [Page 7]\n' +
  '[Page 9]\n' +
  'That is all there is to it [Page 8].\n\n';

for (const size of [1, 3, 17, SWEEP_TEXT.length]) {
  for (const isStartReported of [true, false]) {
    for (const audioMs of [100, 3000]) {
      timerTest(
        `reveals equal the streamed text (${size}-character deltas, start ${
          isStartReported ? 'reported' : 'skipped'
        }, ${audioMs} ms of audio)`,
        () => {
          const { answer, calls, reveals, finish, finishedCount } = setup();
          let fed = 0;
          let ended = 0;
          let startedAt = -1;
          let now = 0;

          for (let step = 0; step < 100_000 && finishedCount() === 0; step++) {
            if (fed < SWEEP_TEXT.length) {
              answer.addText(SWEEP_TEXT.slice(fed, fed + size));
              fed += size;
              if (fed >= SWEEP_TEXT.length) finish();
            }
            // One sentence at a time: never more than one on the voice.
            assert.ok(calls.length - ended <= 1);

            const call = calls[ended];
            if (call && startedAt < 0) {
              if (isStartReported) call.callbacks.onStart?.();
              startedAt = now;
            }
            if (call && startedAt >= 0 && now - startedAt >= audioMs) {
              call.callbacks.onEnd?.();
              ended++;
              startedAt = -1;
            }
            advance(10);
            now += 10;
          }

          assert.equal(reveals.join(''), SWEEP_TEXT);
          assert.equal(finishedCount(), 1);
          advance(100_000);
          assert.equal(finishedCount(), 1);
        },
      );
    }
  }
}
