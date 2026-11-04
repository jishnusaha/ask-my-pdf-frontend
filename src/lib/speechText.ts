// Turns the answer text shown on screen into what the voice should say. Pure
// string work with no imports, so the unit tests can run it straight under
// Node's `--experimental-strip-types` (keep to erasable TypeScript syntax).

// Step 1: a citation such as "[Page 4]". Must stay in sync with the backend's
// `_CITATION_RE` in chats/services/rag/parser.py.
const CITATION_RE = /\[Page\s+\d+\]/gi;

// Step 2: a markdown link "[label](url)"; only the label is spoken.
const LINK_RE = /\[([^\]]*)\]\([^)]*\)/g;

// Step 3: what can open a line, after its leading whitespace: a list marker
// ("- ", "* ", "1. ", as in the backend's render_answer), "#" heading marks or
// a ">" quote mark. "**bold**" is not a marker because "*" must be followed by
// whitespace, and "3.5" is not one because "." must be followed by whitespace.
const LINE_PREFIX_RE = /^\s*(?:(?:[-*]|\d+\.)\s+|#+\s*|>\s*)/;

// Step 4: symbols left over inside a line. This also drops a ">" or "#" that
// is real text ("x > 3", "C#"); the voice would not read those well anyway.
const MARKDOWN_SYMBOLS_RE = /[*`#>]/g;

// Step 5: runs of whitespace, and whitespace left before punctuation (for
// example the space in front of the period of "grew [Page 2]." once the
// citation is gone).
const WHITESPACE_RE = /\s+/g;
const SPACE_BEFORE_PUNCTUATION_RE = /\s+([.,;:!?])/g;

export function toSpeechText(text: string): string {
  const lines = text
    .replace(CITATION_RE, '')
    .replace(LINK_RE, '$1')
    .split(/\r?\n/)
    .map(line =>
      line.replace(LINE_PREFIX_RE, '').replace(MARKDOWN_SYMBOLS_RE, ''),
    );

  return lines
    .join(' ')
    .replace(WHITESPACE_RE, ' ')
    .replace(SPACE_BEFORE_PUNCTUATION_RE, '$1')
    .trim();
}

// Sentence splitting (F6). `takeSentences` cuts a growing stream of answer text
// into complete sentences, so the voice can speak one at a time. It never trims
// or rewrites anything: the sentences are exact slices, and
// `sentences.join('') + rest === buffer` always holds. That is what lets the
// screen rebuild the streamed text by appending the sentences one by one.

// A sentence that ends before it has this many characters (trimmed) is not cut
// yet; it becomes the start of the next one. This keeps short openers such as
// "Yes." or "E.g." from being spoken on their own. It does not help in the
// middle of a long sentence, so ABBREVIATIONS below covers that.
export const MIN_SENTENCE_LENGTH = 20;

// What can end a sentence, what may trail it ("...here.\"" or "(see below.)")
// and the whitespace that confirms the end. A terminator at the very end of the
// buffer has no whitespace after it yet, so it is not an end: the next token may
// continue it ("3.5").
const TERMINATORS = '.!?';
const CLOSERS = '"\')]”’';
const WHITESPACE = ' \t\n\r';

// A period after one of these does not end a sentence. They are matched in
// lower case, as the whole word before the period (so "p" does not match "up"),
// and "et al" is two words. A sentence that really ends on one of them is cut
// at the next boundary instead; a late cut is cheaper than a wrong one.
const ABBREVIATIONS = [
  'e.g',
  'i.e',
  'et al',
  'vs',
  'fig',
  'figs',
  'eq',
  'p',
  'pp',
  'dr',
  'mr',
  'mrs',
  'ms',
];

// `text` is what comes before the period, from the start of the candidate.
function endsWithAbbreviation(text: string): boolean {
  const lower = text.toLowerCase();
  return ABBREVIATIONS.some(abbreviation => {
    if (!lower.endsWith(abbreviation)) return false;
    const before = lower[lower.length - abbreviation.length - 1];
    return (
      before === undefined || before === '(' || WHITESPACE.includes(before)
    );
  });
}

// Returns the index just after the sentence that ends at `buffer[i]`, for a
// sentence that began at `start`, or -1 when `buffer[i]` does not end one.
function findSentenceEnd(buffer: string, start: number, i: number): number {
  const char = buffer[i];

  if (TERMINATORS.includes(char)) {
    let end = i + 1;
    while (end < buffer.length && CLOSERS.includes(buffer[end])) end++;
    // The whitespace after the terminator belongs to this sentence.
    if (end < buffer.length && WHITESPACE.includes(buffer[end])) {
      const isLongEnough =
        buffer.slice(start, end + 1).trim().length >= MIN_SENTENCE_LENGTH;
      const isAbbreviation =
        char === '.' && endsWithAbbreviation(buffer.slice(start, i));
      if (isLongEnough && !isAbbreviation) return end + 1;
    }
  }

  // A new line always ends a line or list item, however short, as long as the
  // piece has something in it (whitespace alone is not a sentence). This also
  // covers a "." that was passed over above (too short, or an abbreviation) and
  // is followed by a new line.
  if (char === '\n' && buffer.slice(start, i + 1).trim() !== '') return i + 1;

  return -1;
}

// Returns every complete sentence at the front of `buffer`, and what is left
// after them. A rejected end does not move `start`, so a short piece joins the
// sentence after it.
export function takeSentences(buffer: string): {
  sentences: string[];
  rest: string;
} {
  const sentences: string[] = [];
  let start = 0;
  let i = 0;

  while (i < buffer.length) {
    const end = findSentenceEnd(buffer, start, i);
    if (end === -1) {
      i++;
      continue;
    }
    sentences.push(buffer.slice(start, end));
    start = end;
    i = end;
  }

  return { sentences, rest: buffer.slice(start) };
}

// For a finished text (read-aloud): the same cut, and then whatever is left
// counts as the last sentence, unless it is only whitespace.
export function splitSentences(text: string): string[] {
  const { sentences, rest } = takeSentences(text);
  return rest.trim() === '' ? sentences : [...sentences, rest];
}
