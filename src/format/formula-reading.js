// How a `$` opens a formula, for every reader of Konzilo's Markdown: the intake's, the body
// field's and the site's (ADR 0075). Sätteri reads `$…$` as remark-math does, as a formula
// wherever a `$` closes one. The rule keeps such a formula only where it stands by Pandoc's
// rule: its LaTeX neither starts nor ends with a space and holds no `$`, and no digit follows
// it, so that "$5 and $10" stays text. Where one does not stand, its first `$` is read as a
// dollar sign, as though it were written `\$`, and the reader reads the body again, so that the
// `$` after it may open a formula of its own. A `$$…$$` is left as the reader found it.
//
// It imports nothing but the limits of what a reader goes through (reading-limits.js), which import
// nothing either, and is handed the reader, so that the body field runs it in the browser.

import { MOST_READ_AGAIN, readWithin, tooManyMarks } from './reading-limits.js';

const SPACE = /\s/u;

// Whether a formula, `$` at `start` and what follows it at `end`, stands in `source` by the rule.
function stands(source, start, end) {
  if (source[start] !== '$' || source[start + 1] === '$') return true;
  const latex = source.slice(start + 1, end - 1);
  return latex !== '' && !SPACE.test(latex[0]) && !SPACE.test(latex.at(-1)) && !latex.includes('$') && !/^\d/.test(source.slice(end, end + 1));
}

// What the reader reads as text wherever it stands: with nothing in it that opens code, a tag, a link or
// a cell, or that escapes.
const PLAIN = /^[^$\\`<>[\]|]*$/;

// The `$` alone at or after `from` in `source`, before `end`, with nothing but plain text before it, or -1.
function nextAlone(source, from, end) {
  const at = source.indexOf('$', from);
  if (at === -1 || at >= end || source[at + 1] === '$') return -1;
  return PLAIN.test(source.slice(from, at)) ? at : -1;
}

// The places of the `$`s in one block, `node`, that the rule reads as dollar signs, as far as they can be
// told from the reader's tree of it, in order: the first of its formulas that does not stand opens
// with one; and the `$`s after it are gone through as the reader would read them again, each a
// formula with the next, while there is only plain text between them. None where every formula stands.
function fallenIn(node, source) {
  const formula = (function first(nodes) {
    for (const one of nodes) {
      if (one.type === 'inlineMath' && one.position && !stands(source, one.position.start.offset, one.position.end.offset)) return one;
      const found = one.children ? first(one.children) : null;
      if (found) return found;
    }
    return null;
  }(node.children ?? []));
  if (formula === null) return [];
  const found = [formula.position.start.offset];
  const end = node.position.end.offset;
  let opens = nextAlone(source, found[0] + 1, end);
  while (opens !== -1) {
    const closes = nextAlone(source, opens + 1, end);
    if (closes === -1) break;
    if (stands(source, opens, closes + 1)) opens = nextAlone(source, closes + 1, end);
    else {
      found.push(opens);
      opens = closes;
    }
  }
  return found;
}

// What holds blocks and no text of its own. Every other block of a tree is one text, which the reader
// reads by itself, so that a `$` in one opens nothing in another.
const HOLDS_BLOCKS = new Set(['root', 'blockquote', 'list', 'listItem', 'footnoteDefinition', 'containerDirective', 'table', 'tableRow']);

// The texts a block holds, or itself, in the body's order.
const textsIn = (block) => (HOLDS_BLOCKS.has(block.type) ? (block.children ?? []).flatMap(textsIn) : [block]);

// How many of `offsets`, in order, stand before `offset`.
function countBefore(offsets, offset) {
  let [low, high] = [0, offsets.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (offsets[middle] < offset) low = middle + 1;
    else high = middle;
  }
  return low;
}

// The places of `tree`, read from a text with a backslash at each offset of `added`, in order, as the
// places of `markdown`, which has none of them.
function placedIn(tree, added, markdown) {
  const before = (offset) => countBefore(added, offset);
  const lineEnds = [...markdown.matchAll(/\n/g)].map(({ index }) => index);
  const at = (point) => {
    if (point?.offset === undefined) return;
    const offset = point.offset - before(point.offset);
    point.offset = offset;
    point.column = offset - (lineEnds[countBefore(lineEnds, offset) - 1] ?? -1);
  };
  const walk = (node) => {
    at(node.position?.start);
    at(node.position?.end);
    for (const child of node.children ?? []) walk(child);
  };
  walk(tree);
  return tree;
}

// `text` with a backslash before each offset of `places`, in order.
function escapedAt(text, places) {
  const parts = [];
  let from = 0;
  for (const place of places) {
    parts.push(text.slice(from, place), '\\');
    from = place;
  }
  return `${parts.join('')}${text.slice(from)}`;
}

// The offsets of the backslashes in a text, `added`, once one more stands before each of `places`, each
// list in order and in the text as it was.
function addedWith(added, places) {
  const all = [];
  let [i, j] = [0, 0];
  while (i < added.length || j < places.length) {
    if (j === places.length || added[i] < places[j]) all.push(added[i++] + j);
    else all.push(places[j] + j++);
  }
  return all;
}

// `markdown` as the rule reads it, by `parse(text)`, which gives a reader's tree with its places:
// { tree, text, added }, `text` the Markdown with a backslash before each `$` the rule reads as a
// dollar sign where the reader did not, at the offsets `added`, and `tree` the reader's of it. The
// blocks are gone through together, since a `$` in one opens nothing in another. `spent` holds how many
// characters have been read for it, to which `parse` adds what it looks through besides.
function ruled(markdown, parse, spent = { characters: 0 }) {
  let text = markdown;
  let added = [];
  for (;;) {
    const tree = parse(text);
    const failing = [];
    if (text.includes('$')) {
      for (const block of tree.children ?? []) {
        const fallen = textsIn(block).flatMap((node) => fallenIn(node, text));
        if (fallen.length > 0 && spent.characters > MOST_READ_AGAIN) throw tooManyMarks('$', { block, blocks: tree.children });
        for (const place of fallen) failing.push(place);
      }
    }
    if (failing.length === 0) return { tree, text, added };
    spent.characters += text.length;
    added = addedWith(added, failing);
    text = escapedAt(text, failing);
  }
}

// `markdown` read by the rule: { tree, changed }, `changed` where the rule read a `$` otherwise
// than the reader did. The tree's places are in `markdown`.
export function readFormulas(markdown, parse, spent) {
  const { tree, added } = ruled(markdown, parse, spent);
  return added.length === 0 ? { tree, changed: false } : { tree: placedIn(tree, added, markdown), changed: true };
}

// `markdown` written so that a reader that reads `$` as `parse` does reads it as the rule does:
// with a backslash before each `$` the rule reads as a dollar sign where that reader would not.
export const formulaText = (markdown, parse) => ruled(markdown, parse).text;

// The reader the body check is handed, by Sätteri's `markdownToMdast` and the site's `features`:
// { tree(markdown, { math }) }, with its places. `math` is true to read formulas both ways, by the
// rule, as the site reads every content file; `display` for a body whose type takes block
// formulas alone, where `$…$` is text; and false for one that takes none, where a `$` is text. A body
// deeper than a file may go, or one with more marks than the reader goes through in a moment, is not
// read: it throws a BodyBeyondReading (reading-limits.js), so that whoever walks a tree it gives may
// do so by calling itself.
export function formulaReader(markdownToMdast, features) {
  const read = {
    true: { ...features, math: true },
    display: { ...features, math: { singleDollarTextMath: false } },
    false: { ...features, math: false },
  };
  return Object.freeze({
    tree(markdown, { math = true } = {}) {
      const spent = { characters: 0 };
      const parse = (text) => readWithin(text, (given) => markdownToMdast(given, { features: read[String(math)], position: true }), spent);
      return math === true ? readFormulas(markdown, parse, spent).tree : parse(markdown);
    },
  });
}
