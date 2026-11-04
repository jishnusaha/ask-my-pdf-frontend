import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitSentences, takeSentences, toSpeechText } from './speechText.ts';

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

// takeSentences must never lose or change a character: the screen rebuilds the
// streamed text by appending the sentences, and a sentence is never empty.
function take(buffer: string) {
  const result = takeSentences(buffer);
  assert.equal(result.sentences.join('') + result.rest, buffer);
  for (const sentence of result.sentences) {
    assert.notEqual(sentence.trim(), '');
  }
  return result;
}

// [input, sentences, rest]
const sentenceCases: [string, string[], string][] = [
  // 1: a sentence is complete once the space after its period has arrived.
  [
    'Dropout randomly turns off neurons. This',
    ['Dropout randomly turns off neurons. '],
    'This',
  ],
  // 3: a period inside a number is not an end.
  [
    'It is 3.5 times faster than the baseline model',
    [],
    'It is 3.5 times faster than the baseline model',
  ],
  // 4: a short start joins the sentence after it.
  [
    'Yes. Dropout helps the model generalise. More',
    ['Yes. Dropout helps the model generalise. '],
    'More',
  ],
  // 5, 6, 7: abbreviations do not end a sentence.
  [
    'Several methods, e.g. dropout and weight decay, help a lot. Next',
    ['Several methods, e.g. dropout and weight decay, help a lot. '],
    'Next',
  ],
  [
    'As shown by Smith et al. in the paper, results improve. X',
    ['As shown by Smith et al. in the paper, results improve. '],
    'X',
  ],
  [
    'See Fig. 3 for the full comparison of results. X',
    ['See Fig. 3 for the full comparison of results. '],
    'X',
  ],
  [
    'This is shown on p. 2 of the report itself. X',
    ['This is shown on p. 2 of the report itself. '],
    'X',
  ],
  // The same abbreviations when the text before them is long enough that only
  // the abbreviation list can reject the end.
  [
    'The effect of dropout is described in Fig. 3 of the report. X',
    ['The effect of dropout is described in Fig. 3 of the report. '],
    'X',
  ],
  [
    'The effect of dropout is described on p. 3 of the report. X',
    ['The effect of dropout is described on p. 3 of the report. '],
    'X',
  ],
  [
    'Dropout was compared with weight decay vs. early stopping in it. X',
    ['Dropout was compared with weight decay vs. early stopping in it. '],
    'X',
  ],
  // The whole word is matched ("up" is not "p"), and so is its start ("(e.g.").
  [
    'The results all went up. Then they fell again. X',
    ['The results all went up. ', 'Then they fell again. '],
    'X',
  ],
  [
    'Several methods (e.g. dropout) help the model a lot. X',
    ['Several methods (e.g. dropout) help the model a lot. '],
    'X',
  ],
  // 8: more than one end in one token.
  [
    'The first sentence is here. The second one is here too! And',
    ['The first sentence is here. ', 'The second one is here too! '],
    'And',
  ],
  // 9: a question mark ends a sentence, a period at the very end waits.
  [
    'Is this the main result of it? Yes it is.',
    ['Is this the main result of it? '],
    'Yes it is.',
  ],
  // 10: closing quote after the period.
  [
    'He said "dropout works well here." Then',
    ['He said "dropout works well here." '],
    'Then',
  ],
  [
    'The model works well (see the table below.) Then',
    ['The model works well (see the table below.) '],
    'Then',
  ],
  // 11: every line of a list is a sentence, however short.
  [
    '- **Speed:** fast [Page 3]\n- **Cost:** low [Page 4]\n- Ri',
    ['- **Speed:** fast [Page 3]\n', '- **Cost:** low [Page 4]\n'],
    '- Ri',
  ],
  ['- Yes.\n- No.\n- M', ['- Yes.\n', '- No.\n'], '- M'],
  // 12: a blank line is not a sentence of its own.
  [
    'First paragraph line is long enough.\n\nSecond',
    ['First paragraph line is long enough.\n'],
    '\nSecond',
  ],
  ['\n\n', [], '\n\n'],
  // 13: a citation after the period starts the next sentence.
  [
    'Revenue grew a lot this year. [Page 4] Costs fell.',
    ['Revenue grew a lot this year. '],
    '[Page 4] Costs fell.',
  ],
  // 14: a terminator at the very end waits for the next token.
  [
    'This sentence is long enough to count.',
    [],
    'This sentence is long enough to count.',
  ],
  // A terminator followed by a closing character waits as well.
  [
    'He said "dropout works well here."',
    [],
    'He said "dropout works well here."',
  ],
  ['', [], ''],
];

for (const [input, sentences, rest] of sentenceCases) {
  test(`takeSentences(${JSON.stringify(input)})`, () => {
    assert.deepEqual(take(input), { sentences, rest });
  });
}

// 2: the way ChatView feeds it, one token at a time.
test('takeSentences finds each sentence as its tokens stream in', () => {
  const tokens = [
    'Dropout',
    ' randomly',
    ' turns',
    ' off',
    ' neurons',
    '.',
    ' This',
    ' prevents',
    ' overfitting',
    '.',
    ' ',
  ];
  const collected: string[] = [];
  let buffer = '';
  for (const token of tokens) {
    buffer += token;
    const { sentences, rest } = take(buffer);
    collected.push(...sentences);
    buffer = rest;
    // Nothing is cut until the whitespace after the period has arrived.
    if (token === '.') assert.deepEqual(sentences, []);
  }
  assert.deepEqual(collected, [
    'Dropout randomly turns off neurons. ',
    'This prevents overfitting. ',
  ]);
  assert.equal(buffer, '');
});

const mixedText =
  'Dropout works (e.g. in CNNs). It is "simple." Is it enough? Yes!\n' +
  '- **Speed:** 3.5x faster [Page 3]\r\n- Cost: low\n\nSee Fig. 3 on p. 2 of ' +
  'Smith et al. for the full comparison of results.  Done. ';

test('takeSentences keeps every character for every prefix of a text', () => {
  for (let length = 0; length <= mixedText.length; length++) {
    take(mixedText.slice(0, length));
  }
});

test('takeSentences cuts the same way one character at a time', () => {
  const collected: string[] = [];
  let buffer = '';
  for (const char of mixedText) {
    buffer += char;
    const { sentences, rest } = take(buffer);
    collected.push(...sentences);
    buffer = rest;
  }
  const whole = take(mixedText);
  assert.deepEqual(collected, whole.sentences);
  assert.equal(buffer, whole.rest);
});

// 15: [input, expected]
const splitCases: [string, string[]][] = [
  ['- a [Page 1]\n- b [Page 2]', ['- a [Page 1]\n', '- b [Page 2]']],
  [
    'One full sentence that is long. Tail end',
    ['One full sentence that is long. ', 'Tail end'],
  ],
  // A rest of only whitespace is dropped.
  ['Done here and long enough now.  \n', ['Done here and long enough now. ']],
  ['', []],
  ['   \n ', []],
  ['Short.', ['Short.']],
];

for (const [input, expected] of splitCases) {
  test(`splitSentences(${JSON.stringify(input)})`, () => {
    const sentences = splitSentences(input);
    assert.deepEqual(sentences, expected);
    for (const sentence of sentences) {
      assert.notEqual(sentence.trim(), '');
    }
  });
}
