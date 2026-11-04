import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toSpeechText } from './speechText.ts';

// [input, expected]
const cases: [string, string][] = [
  ['**Dropout** helps [Page 4].', 'Dropout helps.'],
  ['Revenue grew [Page 2] [Page 5].', 'Revenue grew.'],
  ['- **Speed:** fast [Page 3]', 'Speed: fast'],
  ['See [the paper](https://x.com) on p. 2.', 'See the paper on p. 2.'],
  ['It was cut [page 7].', 'It was cut.'],
  ['1. First point [Page 1]', 'First point'],
  ['Use `dropout` here.', 'Use dropout here.'],
  ['## Results', 'Results'],
  ['- a [Page 1]\n- b [Page 2]', 'a b'],
  ['It is 3.5 times faster.', 'It is 3.5 times faster.'],
  ['Plain text stays as it is.', 'Plain text stays as it is.'],
];

for (const [input, expected] of cases) {
  test(`toSpeechText(${JSON.stringify(input)})`, () => {
    assert.equal(toSpeechText(input), expected);
  });
}

test('a text that is only a citation becomes an empty string', () => {
  assert.equal(toSpeechText('[Page 4]'), '');
});
