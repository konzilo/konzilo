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

// How many bytes a source file of text may have: a post, a term, a menu, the settings. A long novel
// is one million.
export const MOST_TEXT = 2_000_000;

// How many columns a table may have, as many as a browser lets one cell span.
export const MOST_COLUMNS = 1000;

// How many characters the reader may go through once more for what looks like a mark in one body: at
// each colon before a letter or a digit it looks to the end of the text for the brackets of a
// component, and at each `$` that opens no formula the body is read again.
const MOST_LOOKED_THROUGH = 500_000_000;
export const MOST_READ_AGAIN = 50_000_000;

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

// A line that opens more quotations than any reader goes through in a moment, cut to as many as are
// too deep, so that the reader says which block it is in. In a code block the marks are text.
const OPENINGS = new RegExp(`^(?:[ \\t]*>){${DEEPEST * 10},}`, 'gm');
const FEWER = '>'.repeat(DEEPEST + 1);

// The blocks whose text the reader goes through for marks, each by itself.
const TEXTS = new Set(['paragraph', 'heading', 'table']);
const LOOKED_FROM = /(?<![:\\]):(?=[\p{L}\p{N}])/gu;

// How much the reader looks through for the brackets of a component in `text`.
function lookedThrough(text) {
  let most = 0;
  for (const { index } of text.matchAll(LOOKED_FROM)) most += text.length - index;
  return most;
}

// How much it looks through in all of a block's texts, in `markdown`.
function costOf(block, markdown) {
  let cost = 0;
  const left = [block];
  while (left.length > 0) {
    const node = left.pop();
    if (TEXTS.has(node.type)) cost += lookedThrough(markdown.slice(node.position.start.offset, node.position.end.offset));
    else for (const child of childrenOf(node)) left.push(child);
  }
  return cost;
}

// Refuses a body whose colons cost more than one may, on its costliest block. Its blocks are found with
// another character for each such colon, which costs nothing, and stand where they stood.
function holdColons(markdown, parse) {
  if (lookedThrough(markdown) <= MOST_LOOKED_THROUGH) return;
  const blocks = childrenOf(parse(markdown.replace(LOOKED_FROM, ';')));
  const costs = blocks.map((block) => costOf(block, markdown));
  if (costs.reduce((sum, cost) => sum + cost, 0) <= MOST_LOOKED_THROUGH) return;
  throw tooManyMarks(':', { block: blocks[costs.reduce((most, cost, at) => (cost > costs[most] ? at : most), 0)], blocks });
}

// The reader's tree of a body, by `parse(text)`, held to the limits: a BodyBeyondReading where it is
// beyond one. Whoever walks the tree may then do so by calling itself.
export function readWithin(markdown, parse) {
  const fewer = markdown.replace(OPENINGS, FEWER);
  if (fewer !== markdown) holdDepth(parse(fewer));
  holdColons(markdown, parse);
  const tree = parse(markdown);
  holdDepth(tree);
  return tree;
}
