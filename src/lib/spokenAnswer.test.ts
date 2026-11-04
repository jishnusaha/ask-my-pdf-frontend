import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSpokenAnswer } from './spokenAnswer.ts';

interface IFakeCall {
  text: string;
  callbacks: { onStart?: () => void; onEnd?: () => void };
}

// A voice that only records what it was asked to say. The tests fire onStart /
// onEnd by hand, the way the browser would while the audio plays.
function setup() {
  const calls: IFakeCall[] = [];
  const reveals: string[] = [];
  let cancelCount = 0;
  let finishedCount = 0;
  const answer = createSpokenAnswer({
    speak: (text, callbacks) => calls.push({ text, callbacks }),
    cancel: () => {
      cancelCount++;
    },
    onReveal: text => reveals.push(text),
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

test('speaks each sentence once it is complete and reveals it when it starts', () => {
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
  // The screen gets the raw sentence, citation included.
  assert.deepEqual(reveals, ['Dropout randomly turns off neurons [Page 4]. ']);
});

test('finish speaks the rest and onFinished waits for the last onEnd', () => {
  const { answer, calls, reveals, finish, finishedCount } = setup();

  answer.addText('Dropout randomly turns off neurons [Page 4]. ');
  answer.addText('It was proposed in 2014 [Page 5].');
  assert.equal(calls.length, 1);

  finish();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].text, 'It was proposed in 2014.');
  assert.equal(finishedCount(), 0);

  calls[0].callbacks.onStart?.();
  calls[0].callbacks.onEnd?.();
  assert.equal(finishedCount(), 0);

  calls[1].callbacks.onStart?.();
  assert.equal(finishedCount(), 0);
  calls[1].callbacks.onEnd?.();
  assert.equal(finishedCount(), 1);

  // A second end for the same utterance (end plus error) changes nothing.
  calls[1].callbacks.onEnd?.();
  calls[0].callbacks.onEnd?.();
  assert.equal(finishedCount(), 1);

  assert.equal(
    reveals.join(''),
    'Dropout randomly turns off neurons [Page 4]. It was proposed in 2014 [Page 5].',
  );
});

test('a citation-only sentence appears with the sentence before it', () => {
  const { answer, calls, reveals, finish } = setup();

  answer.addText('Revenue grew a lot this year.\n');
  // Only a citation: not spoken, and the first sentence is not on screen yet.
  answer.addText('[Page 4]\n');
  assert.equal(calls.length, 1);
  assert.deepEqual(reveals, []);

  calls[0].callbacks.onStart?.();
  assert.deepEqual(reveals, ['Revenue grew a lot this year.\n[Page 4]\n']);

  // The first sentence is already on screen, so this one shows right away.
  answer.addText('[Page 5]\n');
  assert.equal(calls.length, 1);
  assert.deepEqual(reveals, [
    'Revenue grew a lot this year.\n[Page 4]\n',
    '[Page 5]\n',
  ]);

  answer.addText('Costs fell by a lot as well.\n');
  answer.addText('[Page 6]');
  finish();
  assert.equal(calls.length, 2);
  calls[0].callbacks.onEnd?.();
  calls[1].callbacks.onStart?.();
  calls[1].callbacks.onEnd?.();

  assert.equal(
    reveals.join(''),
    'Revenue grew a lot this year.\n[Page 4]\n[Page 5]\nCosts fell by a lot as well.\n[Page 6]',
  );
});

test('a citation before any sentence is shown right away, in order', () => {
  const { answer, calls, reveals } = setup();

  answer.addText('[Page 3]\n');
  assert.equal(calls.length, 0);
  assert.deepEqual(reveals, ['[Page 3]\n']);

  answer.addText('Revenue grew a lot this year.\n');
  calls[0].callbacks.onStart?.();
  assert.deepEqual(reveals, ['[Page 3]\n', 'Revenue grew a lot this year.\n']);
});

test('finish with nothing speakable ends at once and still shows the text', () => {
  const { answer, calls, reveals, finish, finishedCount } = setup();

  answer.addText('[Page 4]');
  finish();

  assert.equal(calls.length, 0);
  assert.deepEqual(reveals, ['[Page 4]']);
  assert.equal(finishedCount(), 1);
});

test('finish with no text at all ends at once', () => {
  const { calls, reveals, finish, finishedCount } = setup();

  finish();

  assert.equal(calls.length, 0);
  assert.deepEqual(reveals, []);
  assert.equal(finishedCount(), 1);
});

test('a sentence whose start was never reported is revealed at its end, in order', () => {
  const { answer, calls, reveals, finish, finishedCount } = setup();

  answer.addText('Dropout randomly turns off neurons. ');
  answer.addText('It was proposed in 2014 by Hinton. ');
  finish();
  assert.equal(calls.length, 2);

  calls[0].callbacks.onEnd?.();
  assert.deepEqual(reveals, ['Dropout randomly turns off neurons. ']);
  assert.equal(finishedCount(), 0);

  calls[1].callbacks.onStart?.();
  calls[1].callbacks.onEnd?.();
  assert.deepEqual(reveals, [
    'Dropout randomly turns off neurons. ',
    'It was proposed in 2014 by Hinton. ',
  ]);
  assert.equal(finishedCount(), 1);
});

test('cancel stops the voice and everything after it', () => {
  const { answer, calls, reveals, cancelCount, finish, finishedCount } =
    setup();

  answer.addText('Dropout randomly turns off neurons. ');
  answer.addText('It was proposed in 2014 by Hinton. ');
  assert.equal(calls.length, 2);

  answer.cancel();
  assert.equal(cancelCount(), 1);

  // Nothing new is spoken.
  answer.addText('This sentence arrives too late. ');
  assert.equal(calls.length, 2);

  // The browser still reports the cancelled utterances; none of it is shown.
  calls[0].callbacks.onStart?.();
  calls[0].callbacks.onEnd?.();
  calls[1].callbacks.onEnd?.();
  assert.deepEqual(reveals, []);
  assert.equal(finishedCount(), 0);

  finish();
  assert.equal(calls.length, 2);
  assert.deepEqual(reveals, []);
  assert.equal(finishedCount(), 1);

  // Once only, even if asked again.
  finish();
  assert.equal(finishedCount(), 1);
});

test('cancel after finish still completes it, without revealing anything', () => {
  const { answer, calls, reveals, finish, finishedCount } = setup();

  answer.addText('Dropout randomly turns off neurons. ');
  finish();
  assert.equal(finishedCount(), 0);

  answer.cancel();
  // The real speaker ends the cancelled utterances with an error.
  calls[0].callbacks.onEnd?.();

  assert.deepEqual(reveals, []);
  assert.equal(finishedCount(), 1);
});

// Whatever the chunking, once everything has played the screen has received
// exactly the streamed text: no character lost, repeated or reordered.
const SWEEP_TEXT =
  'Dropout randomly turns off neurons [Page 4]. It was proposed in 2014 [Page 5].\n' +
  '- First point is about regularisation [Page 6]\n' +
  '- Second point is about overfitting [Page 7]\n' +
  '[Page 9]\n' +
  'That is all there is to it [Page 8].\n\n';

for (const size of [1, 2, 3, 5, 17, SWEEP_TEXT.length]) {
  for (const isStartReported of [true, false]) {
    test(`reveals equal the streamed text (${size}-character deltas, start ${
      isStartReported ? 'reported' : 'skipped'
    })`, () => {
      const { answer, calls, reveals, finish, finishedCount } = setup();
      let played = 0;
      // Plays every sentence handed over so far, in order.
      const playQueued = () => {
        for (; played < calls.length; played++) {
          if (isStartReported) calls[played].callbacks.onStart?.();
          calls[played].callbacks.onEnd?.();
        }
      };

      for (let i = 0; i < SWEEP_TEXT.length; i += size) {
        answer.addText(SWEEP_TEXT.slice(i, i + size));
        playQueued();
      }
      assert.equal(finishedCount(), 0);
      finish();
      playQueued();

      assert.equal(reveals.join(''), SWEEP_TEXT);
      assert.equal(finishedCount(), 1);
    });
  }
}
