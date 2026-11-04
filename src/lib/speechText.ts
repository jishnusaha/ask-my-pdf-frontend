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
