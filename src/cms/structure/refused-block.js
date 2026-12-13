// Which block of a body a refusal stands on, and which block each of its acts is done to, in the
// structure field's two views (ADR 0065), with no DOM in it.
//
// A refusal names its block by a path the site's reader counted, and the field counts the blocks
// of a text line by line, which is not always the same count: a line of words straight under a
// heading is one block with it to the field and a block of its own to the site, a footnote's
// text is a block to the field and none of the page's to the site. So a refusal is placed by its
// line with its path: it stands on the block that holds its line on the level its path is on,
// whatever place that block has among its neighbours. Where no block of that level holds the
// line, as for a table's cell, it stands on the innermost block above that level that does, and
// where it carries no line any block holds, on the block at its path, or the nearest above it.
//
// An act has a button only where the block it is done to is known to be the one the site meant:
// the refused block itself, found by its line as one block the site reads as one too; a block
// round that one; or a block within it, where every block counted on the way to it is one to the
// site as it is to the field. An act done to any other block is told with no button.

import { isBlockPath, isWithin, markedFor, markOfPath, nearestAbove, pathOfMark } from '../preview/marked-blocks.js';
import { ITEM, isDirective } from './model.js';

// A line of a paragraph's words, which begins no block of another kind: one that begins with a
// letter, with a number that begins no list, with a backslash, which keeps whatever follows it as
// text, with a mark round words, `*` or `_` with no space after it, or with a link or an image.
const WORDS = /^(?:\\|\p{L}|\d+(?![\d.)])|(?:\*{1,3}|_{1,3})[^\s*_]|!?\[(?!\^)[^\]]*\](?!:))/u;
const FENCE = /^(?:`{3,}|~{3,})/;
// The lines of an HTML block the content format writes, which runs to the next blank line.
const HTML = /^<(?:table|figure)\b/i;

const parentOf = (block) => block.path.slice(0, -1).join('.');
const exactly = (written, key) => {
  const block = written.at(key);
  return block?.key === key ? block : null;
};

// Whether the site's reader reads a block of the text as one block, as the field does, as far as
// its lines tell with no reader: a directive, a code block, and a run of lines that begins none
// of what may be several blocks to the site, or none. Anything else may be, and is not known.
export function readAsOne(written, block) {
  if (isDirective(block)) return true;
  const rows = written.lines.slice(block.line, block.end + 1);
  const [first, ...rest] = rows;
  if (block.kind === 'item') return rest.every((row) => WORDS.test(row));
  // What is written in from the edge may belong to the block above it, a footnote's text is no
  // block of the page's, and a formula, a comment and HTML that keeps its lines as they are may
  // run past a blank line.
  if (/^\s|^\[\^|^\$\$|^<!|^<\?|^<(?:script|pre|style|textarea)\b/i.test(first)) return false;
  if (FENCE.test(first) || HTML.test(first)) return true;
  if (ITEM.test(first)) {
    const ordered = /^\d/.test(first);
    const beside = (other) => other !== undefined && other.kind === 'text' && ITEM.test(written.lines[other.line]) && /^\d/.test(written.lines[other.line]) === ordered;
    const among = written.blocks.filter((other) => other.path.length === block.path.length && parentOf(other) === parentOf(block));
    const at = among.indexOf(block);
    // Two lists of a kind with a blank line between them are one list to the site.
    if (beside(among[at - 1]) || beside(among[at + 1])) return false;
    return rest.every((row) => (ITEM.test(row) ? /^\d/.test(row) === ordered : WORDS.test(row)));
  }
  if (first.startsWith('>')) return rest.every((row) => row.startsWith('>'));
  if (first.startsWith('|')) return rest.every((row) => row.startsWith('|'));
  // One line is one block. Several are one paragraph where every line is a line of words: a
  // heading is one line, so whatever stands under it is another block, and so is what stands
  // under a rule, or over a line that makes a heading of it.
  return rest.length === 0 || rows.every((row) => WORDS.test(row));
}

// The block of a text a refusal stands on: { block, known }, `block` as it is written
// (block-lines.js) and `known` whether it is known to be the very block the site refused, which
// an act may then be done to; or null where the text holds no block for it. `written`: where
// each block of the text the refusal is of is written.
export function refusedBlock(written, refusal) {
  const path = refusal?.block?.path;
  const depth = isBlockPath(path) ? path.split('.').length : null;
  const line = Number.isInteger(refusal?.line) ? refusal.line - 1 : null;
  const holding = line === null ? [] : written.blocks.filter((block) => block.line <= line && line <= block.end);
  if (depth !== null) {
    const level = holding.find((block) => block.path.length === depth);
    if (level) return { block: level, known: readAsOne(written, level) };
    const above = holding.findLast((block) => block.path.length < depth);
    if (above) return { block: above, known: false };
    const near = written.at(markOfPath(path));
    return near ? { block: near, known: false } : null;
  }
  return holding.length > 0 ? { block: holding.at(-1), known: false } : null;
}

// The blocks a block holds, as they are written, in order.
const heldBy = (written, block) => written.blocks.filter((other) => other.path.length === block.path.length + 1 && isWithin(other.key, block.key));

// The block of a text an act of a refusal's is done to, as it is written, where it is known, and
// null where it is not. `found`: where the refusal stands (refusedBlock()).
export function actBlock(written, refusal, found, act) {
  const from = refusal?.block?.path;
  if (!found?.known || !isBlockPath(from) || !isBlockPath(act?.path)) return null;
  // The refused block itself, or one round it, which is the block round the one found.
  if (isWithin(from, act.path)) {
    const block = exactly(written, found.block.path.slice(0, act.path.split('.').length).join('.'));
    return block && counted(written, block, act) ? block : null;
  }
  if (!isWithin(act.path, from)) return null;
  // A block within it, by its place among the blocks on the way, each of which the site must
  // count as the field does.
  let block = found.block;
  for (const step of act.path.slice(from.length + 1).split('.').map(Number)) {
    const held = heldBy(written, block);
    if (held.length < step || !held.slice(0, step).every((one) => readAsOne(written, one))) return null;
    block = held[step - 1];
  }
  return counted(written, block, act) ? block : null;
}

// Whether the place an act adds a block at is known: one counted among the blocks its block
// holds is, where the site counts every block before it as the field does.
function counted(written, block, act) {
  if (act.act !== 'add' || !Number.isInteger(act.at)) return true;
  const held = heldBy(written, block);
  return act.at - 1 <= held.length && held.slice(0, act.at - 1).every((one) => readAsOne(written, one));
}

// The acts of a refusal that have a button, in the refusal's order: each as it is done to the
// text, with the path of its block as the field counts it, from 1, or null for one whose block
// is not known.
export const actsKnown = (written, refusal, found) => (Array.isArray(refusal?.acts) ? refusal.acts : []).map((act) => {
  const block = actBlock(written, refusal, found, act);
  return block === null ? null : { ...act, path: pathOfMark(block.key) };
});

// The block the page marks for a refusal that stands on `block`, as it is written, or null where
// it marks none the text holds: by the preview's answer, `marked`, each { path } as the site
// counts, where one of them holds the refused block, which is then the block round the one found
// on the level that path is on; else by the rule, which says what the page would mark
// (preview/marked-blocks.js).
export function markedBlock(written, refusal, block, marked) {
  const path = refusal?.block?.path;
  const told = isBlockPath(path) ? marked.find((one) => isBlockPath(one.path) && isWithin(path, one.path)) : undefined;
  if (told) return nearestAbove(block.path.slice(0, told.path.split('.').length), (steps) => exactly(written, steps.join('.')));
  const outer = markedFor(pathOfMark(block.key), (at) => isDirective(exactly(written, markOfPath(at))));
  return outer === null ? null : exactly(written, markOfPath(outer));
}
