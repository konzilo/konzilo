// What one file may ask of whoever reads it: how deep what it holds goes, and how much there is to go
// through. Each limit is far above what anybody writes, and each keeps one file from taking the call
// stack or the time of a run that reads every file of a site: the build's, the live preview's and
// the service for editors'. A file past one is refused alone, naming what to do.
//
// It imports nothing, so that the body field reads by the same limits in the browser.

// How many levels one within another a file may hold: a body's quotations, lists, components and
// styles of text, and what a file of fields or settings holds. An outline goes some ten deep. A
// browser stops at 512 elements within one another, and a level of a body is up to four of them.
export const DEEPEST = 100;

// How many characters a post's file may have. A long novel is one million.
export const MOST_TEXT = 2_000_000;

// How many characters a file of JSON may have: a term, a menu, the settings, the redirect rules, of which
// it holds some 80,000.
export const MOST_JSON = 10_000_000;

// How many faults of one file are gathered, more than any file has: so that one with a fault at each of
// its characters takes no more memory than a run has.
export const MOST_FAULTS = 100_000;

// How many columns a table may have, as many as a browser lets one cell span.
export const MOST_COLUMNS = 1000;

// How many characters the reader may go through once more for what looks like a mark in one body, which
// takes it about a second.
const MOST_LOOKED_THROUGH = 1_000_000_000;

// How many characters a body may be read again for, as it is for each `$` that opens no formula, and for
// each block that has to be written another way. Reading one takes as long as looking through a hundred.
export const MOST_READ_AGAIN = 30_000_000;
const LOOKED_WHILE_READ = 100;

// Why a body is not read further: `reason`, the refusal by its name in the catalogues and its values,
// and the block it stands on, `block`, one of `blocks`, the nodes at the top of the reader's tree, where
// whoever throws it knows them.
export class BodyBeyondReading extends Error {
  constructor(name, values, { block = null, blocks = null } = {}) {
    super(`the body is not read: ${name}`);
    this.name = 'BodyBeyondReading';
    this.reason = { name, values };
    this.block = block;
    this.blocks = blocks;
  }
}
export const tooDeep = (at) => new BodyBeyondReading('refusal.body-deep', { most: DEEPEST }, at);
export const tooManyMarks = (mark, at) => new BodyBeyondReading('refusal.body-marks', { mark }, at);

// Whether a value goes more than DEEPEST levels deep, by `within(value)`, what it holds, by default a
// list's and an object's values. It takes no call stack, and one that holds itself is too deep.
const heldIn = (value) => (value !== null && typeof value === 'object' ? Object.values(value) : []);
export function isTooDeep(value, within = heldIn) {
  let level = [value];
  for (let depth = 0; depth <= DEEPEST; depth += 1) {
    level = level.flatMap(within);
    if (level.length === 0) return false;
  }
  return true;
}

const childrenOf = (node) => node.children ?? [];

function holdDepth(tree) {
  const blocks = childrenOf(tree);
  for (const block of blocks) if (isTooDeep(block, childrenOf)) throw tooDeep({ block, blocks });
}

// A line that opens more quotations and lists than any reader goes through in a moment, cut to as many
// as are too deep, so that the reader says which block it is in. In a code block the marks are text.
const OPENING = String.raw`[ \t]*(?:>|[-+*](?=[ \t])|\d{1,9}[.)](?=[ \t]))`;
const OPENINGS = new RegExp(`^(?:${OPENING}){${DEEPEST * 10},}`, 'gm');
const KEPT = new RegExp(`^(?:${OPENING}){${DEEPEST + 2}}`);
const fewerOpenings = (markdown) => markdown.replace(OPENINGS, (openings) => KEPT.exec(openings)[0]);

// Where a text the reader goes through as one ends: at an empty line; before an item of a list, which
// within a list may stand further in; and, after a footnote, before another. A heading and a quotation
// end a paragraph, but not what the reader looks through.
const ITEM = String.raw`(?:[-+*]|\d{1,9}[.)])(?=[ \t\r\n]|$)`;
const NOTE = String.raw`\[\^[^\]\r\n]*\]:`;
const TEXT_ENDS = new RegExp(String.raw`(?:\r\n|\r(?!\n)|\n)(?=[ \t]*(?:[\r\n]|$)|(?<indent>[ \t]*)${ITEM}|(?<note>${NOTE}))`, 'g');
const IN_LIST = new RegExp(String.raw`^[ \t\r\n]*${ITEM}`);
const IN_NOTE = new RegExp(String.raw`^[\r\n]*${NOTE}`);
function* textsOf(markdown) {
  let from = 0;
  const begins = (kind) => kind.test(markdown.slice(from, from + 100));
  for (const { index, groups: { indent = '', note } } of markdown.matchAll(TEXT_ENDS)) {
    if ((indent.length > 3 || indent.includes('\t')) && !begins(IN_LIST)) continue;
    if (note !== undefined && !begins(IN_NOTE)) continue;
    yield { from, to: index };
    from = index;
  }
  yield { from, to: markdown.length };
}

// What the reader looks from to the end of its text, for what ends it: each colon, for the brackets of a
// component; `$$` after an escaped `$`; and `www.` within brackets or right after another character than
// a space. In a text with letters beyond ASCII it goes over it, faster, for a bracket, a star or an escaped
// `$` that is no mark too. From `_`, and from an address it does not take for one, it looks to the end of
// the word. The address of a link costs nothing, nor does a web address until the text has had a link, a
// tag, code or a formula. Once a text has a backtick it takes four times as long, and a line's end, an
// opening bracket and a letter beyond ASCII take longer than another character. All of it is measured on
// the reader itself.
const ADDRESS = String.raw`(?<![^\s(*"'|])https?:\/\/[\p{L}\p{N}][^\s<>[\]$\x60:_/?#]{0,2000}(?:[/?#](?:[^\s<>[\]$\x60:]|:(?!\/\/)){0,2000})?(?=\s|$)`;
const TARGET = String.raw`\]\((?:<[^<>\n]{0,2000}>|[^\s()<]{0,2000})(?:[ \t]+"[^"\n]{0,2000}")?\)`;
const LOOKED_FROM = new RegExp(String.raw`\\\$+|\\[^\n]|${ADDRESS}|${TARGET}|https?(?=:\/\/)|www\.|!?\[|[\]<]|\*+|~+|:+|_+|\x60+|[\n{@$]|[^\x00-\x7f]+`, 'gu');
const TAKES = { word: 4, underscore: 0.5, www: 1.5, stray: 0.15 };
const HEAVY = { '\n': 5, '[': 3, '{': 3, beyond: 3, code: 3 };
// A body no longer than this costs less than the most, whatever it holds, and so do all of a body's texts
// no longer than the other.
const NEVER_LONG = 10_000;
const NEVER_LONG_TEXT = 50;

// How much the reader looks through in one of a body's texts: { cost, mark }, the mark most of it is for.
function costOf(text) {
  // For each mark: how many times it looks to the text's end, and the weight of what stood before.
  const looks = new Map();
  const words = new Map();
  const brackets = [];
  let weight = 0;
  let code = null;
  let plain = true;
  let wordEnd = -1;
  let beyond = false;
  const weightAt = (index) => index + weight + (code === null ? 0 : (index - code) * HEAVY.code);
  const look = (mark, index, times = 1) => {
    const one = looks.get(mark) ?? { times: 0, before: 0 };
    looks.set(mark, { times: one.times + times, before: one.before + times * weightAt(index) });
  };
  const lookInWord = (mark, index, times) => {
    if (index > wordEnd) {
      const end = text.slice(index).search(/\s/);
      wordEnd = end < 0 ? text.length : index + end;
    }
    words.set(mark, (words.get(mark) ?? 0) + times * (wordEnd - index));
  };
  LOOKED_FROM.lastIndex = 0;
  for (let found = LOOKED_FROM.exec(text); found !== null; found = LOOKED_FROM.exec(text)) {
    const { 0: mark, index } = found;
    const [first] = mark;
    if (/^!?\[|^[<`$]/.test(mark)) plain = false;
    if (first === '\\') {
      if (mark[1] === '$') look(mark.length > 2 ? '$' : '\\$', index, mark.length > 2 ? 1 : TAKES.stray);
    } else if (mark === '[' || mark === '![') {
      brackets.push({ link: mark === '[' });
      weight += HEAVY['['];
      look('[', index, TAKES.stray);
    } else if (first === ']') {
      const link = (brackets.pop()?.link ?? false) && code === null;
      if (!link && brackets.length > 0) brackets.at(-1).link = false;
      // What is no link's address is gone through as any text.
      if (!link && mark.length > 1) LOOKED_FROM.lastIndex = index + 1;
      if (mark.length === 1) look('[', index, TAKES.stray);
    } else if (first === 'h' || first === 'w') {
      const within = brackets.length > 0;
      if (within) brackets.at(-1).link = false;
      const name = first === 'h' ? 'https://' : 'www.';
      if (first === 'w' && (within || /[^\s(*]/.test(text[index - 1] ?? ' '))) look(name, index, TAKES.www);
      if (first === 'w' || mark.length < 6) lookInWord(name, index, TAKES.word);
      else if (!plain) look(':', index, mark.match(/:+/g).length);
    } else if (first === ':') look(':', index);
    else if (first === '_') lookInWord('_', index, TAKES.underscore * Math.min(mark.length, 3));
    else if (first === '`') code ??= index;
    else if (first === '@') {
      // Nor is a link's, where its text is an address.
      if (brackets.length > 0) brackets.at(-1).link = false;
    } else if (first === '\n' || first === '{') weight += HEAVY[first];
    else if (first === '<' || first === '*' || first === '~') look(first, index, TAKES.stray);
    else if (first !== '$') {
      beyond = true;
      weight += HEAVY.beyond * mark.length;
    }
  }
  const whole = weightAt(text.length);
  let cost = 0;
  let most = { cost: 0 };
  const count = (mark, own) => {
    cost += own;
    if (own > most.cost) most = { cost: own, mark };
  };
  for (const [mark, own] of words) count(mark, own);
  for (const [mark, { times, before }] of looks) if (beyond || !/[[<*~\\]/.test(mark)) count(mark, times * whole - before);
  return { cost, mark: most.mark };
}

// What the reader goes through the whole body for, where it has letters beyond ASCII: a colon right before
// such a letter, past every other to the body's end, and a footnote on the line after another, for its
// place. At most this much, and where the first of what costs the most stands.
const FAR_COLON = /:(?=[^\x00-\x7f])/;
const CLOSE_NOTE = new RegExp(String.raw`(?<=[^\r\n](?:\r\n|\r|\n)[ \t>]*)${NOTE}`);
function lookedFar(markdown) {
  const letters = markdown.length - markdown.replace(/[^\x00-\x7f]+/g, '').length;
  if (letters === 0) return { cost: 0, at: { cost: 0 } };
  const far = [
    [':', FAR_COLON, letters * 2.5 + markdown.length * 0.05],
    ['[^1]:', CLOSE_NOTE, markdown.length * 0.3],
  ].map(([mark, found, each]) => ({ mark, cost: (markdown.match(new RegExp(found, 'g'))?.length ?? 0) * each, index: Math.max(0, markdown.search(found)) }));
  return { cost: far[0].cost + far[1].cost, at: far[1].cost > far[0].cost ? far[1] : far[0] };
}

// How much the reader looks through in a body: { cost, at }, `at` the text that costs the most, by where
// it begins and the mark most of it is for.
function lookedThrough(markdown) {
  if (markdown.length <= NEVER_LONG) return { cost: 0, at: {} };
  let { cost, at } = lookedFar(markdown);
  for (const { from, to } of textsOf(markdown)) {
    if (to - from <= NEVER_LONG_TEXT) continue;
    const own = costOf(markdown.slice(from, to));
    if (own.cost > at.cost) at = { ...own, index: from + /^\s*/.exec(markdown.slice(from, to))[0].length };
    cost += own.cost;
  }
  return { cost, at };
}

// The blocks of code and the tables in HTML whose text the reader does not go through, as they are
// written at the start of a line, and the body with `x` for each character of that text.
function withoutUnread(markdown) {
  const unread = [];
  const lines = markdown.split('\n');
  let at = 0;
  // Where the block under way begins, by its line and its place, and what ends it.
  let open = null;
  lines.forEach((line, index) => {
    const from = at;
    at += line.length + 1;
    if (open === null) {
      const fence = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/.exec(line)?.[1];
      if (fence) open = { index, from, ends: new RegExp(`^ {0,3}\\${fence[0]}{${fence.length},}[ \\t]*$`) };
      else if (/^ {0,3}<table(?:[ \t>]|$)/.test(line)) open = { index, from, ends: /^[ \t]*$/ };
      return;
    }
    // The end of a container ends what is in it, unread or not.
    if (/^[ \t]*:::/.test(line)) open.broken = true;
    if (!open.ends.test(line)) return;
    if (!open.broken) {
      unread.push({ from: open.from, to: from - 1 });
      for (let one = open.index + 1; one < index; one += 1) lines[one] = lines[one].replace(/\S/g, 'x');
    }
    open = null;
  });
  return { text: lines.join('\n'), unread };
}

// Whether the reader took each of `unread` as code or as HTML: what stands before one decides that, and
// is the same in the body.
function areUnread(unread, tree) {
  const starts = new Map();
  const left = [tree];
  while (left.length > 0) {
    const node = left.pop();
    if (node.type === 'code' || node.type === 'html') starts.set(node.position.start.offset, node.position.end.offset);
    for (const child of childrenOf(node)) left.push(child);
  }
  return unread.every(({ from, to }) => [0, 1, 2, 3].some((indent) => starts.get(from + indent) >= to));
}

// The block a mark stands in, by the reader's tree of the body with a letter for each mark that is
// looked from, but at a line's start, which costs next to nothing.
function blockAt({ index }, markdown, parse) {
  const plain = fewerOpenings(markdown).replace(/^[ \t>]*(?::{3,}|`{3,})|\\[^\n]|https?:\/\/|www\.|[`:_$<*~[\]]/gm, (mark) => (/^[ \t>]|^:::|^```/.test(mark) ? mark : 'x'.repeat(mark.length)));
  if (plain.length !== markdown.length || lookedThrough(plain).cost > MOST_LOOKED_THROUGH) return undefined;
  const blocks = childrenOf(parse(plain));
  return { block: blocks.findLast(({ position }) => position.start.offset <= index) ?? blocks[0], blocks };
}

// How much the reader looks through in a body. Refuses one with more marks than it goes through in a
// moment, on the block that has the most.
function holdMarks(markdown, parse) {
  const { cost, at } = lookedThrough(markdown);
  if (cost <= MOST_LOOKED_THROUGH) return cost;
  const { text, unread } = withoutUnread(markdown);
  const read = lookedThrough(text);
  if (unread.length > 0 && read.cost <= MOST_LOOKED_THROUGH && areUnread(unread, parse(text))) return read.cost;
  const most = read.cost > MOST_LOOKED_THROUGH ? read.at : at;
  throw tooManyMarks(most.mark, blockAt(most, markdown, parse));
}

// The reader's tree of a body, by `parse(text)`, held to the limits: a BodyBeyondReading where it is
// beyond one. Whoever walks the tree may then do so by calling itself. What the reader looks through
// for marks is added to `spent.characters`, as the characters it reads in the same time.
export function readWithin(markdown, parse, spent = { characters: 0 }) {
  const fewer = fewerOpenings(markdown);
  if (fewer !== markdown) holdDepth(parse(fewer));
  spent.characters += holdMarks(markdown, parse) / LOOKED_WHILE_READ;
  const tree = parse(markdown);
  holdDepth(tree);
  return tree;
}
