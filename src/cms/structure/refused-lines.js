// Where the structure field's Markdown marks a body's refusals (ADR 0065), with no DOM in it:
// which directives have the red line down their side, which blocks have a band behind them, and
// which block's refusals are told under the text for a line.
//
// A refusal stands on a block as it is written (block-lines.js): the one at its path, or the
// nearest above it that is written, as a table for its cell; one whose path names no block of the
// page, as a footnote's text, on the block written at its line. A container directive that has a
// refusal has the line, and so has the one the page marks for a refused block it holds
// (refused.js, markedOf()), with none on a level between the two. A refused block that is no
// container directive, a leaf directive among them, has no line of its own, and a band behind
// the lines it is written on.

import { markOfPath, pathOfMark } from '../preview/marked-blocks.js';
import { markedOf } from './refused.js';

const PATH = /^[1-9]\d*(?:\.[1-9]\d*)*$/;

// `written`: where each block of the text is written (block-lines.js). `refusals`: those of the
// body, as the editor's list has them (form-refusals/list.js). `marked`: the blocks the page
// marks, each { path }, as the preview answered, where it has. Paths count from 1, as a refusal's
// does, and a block's key from 0.
//
// Gives `rules`, the keys of the container directives with the red line, and `bands`, the blocks
// with a band, each as it is written, both in the body's order; `stands`, each block a refusal
// stands on with its refusals, { block, refusals }, down the page; and `at(line)`, the one of them
// whose refusals are told for a line, from 0: the innermost the line is written in, or null where
// it is in none.
export function refusedLines(written, { refusals = [], marked = [] } = {}) {
  const exactly = (key) => {
    const block = written.at(key);
    return block?.key === key ? block : null;
  };
  const isComponent = (path) => ['container', 'leaf'].includes(exactly(markOfPath(path))?.kind);
  const held = new Map();
  const lined = new Set();
  for (const refusal of refusals) {
    const path = refusal?.block?.path;
    const block = typeof path === 'string' && PATH.test(path) ? written.at(markOfPath(path)) : written.blockAt((refusal?.line ?? 0) - 1);
    if (!block) continue;
    held.set(block.key, [...(held.get(block.key) ?? []), refusal]);
    if (block.kind === 'container') lined.add(block.key);
    const outer = markedOf(pathOfMark(block.key), marked, isComponent);
    if (outer !== null && exactly(markOfPath(outer))?.kind === 'container') lined.add(markOfPath(outer));
  }
  const stands = written.blocks.filter((block) => held.has(block.key)).map((block) => ({ block, refusals: held.get(block.key) }));
  return {
    rules: new Set(written.directives.filter((directive) => lined.has(directive.key)).map((directive) => directive.key)),
    bands: stands.filter(({ block }) => block.kind !== 'container').map(({ block }) => block),
    stands,
    at: (line) => stands.findLast(({ block }) => block.line <= line && line <= block.end) ?? null,
  };
}
