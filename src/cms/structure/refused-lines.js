// Where the structure field's Markdown marks a body's refusals (ADR 0065), with no DOM in it:
// which directives have the red line down their side, which blocks have a band behind them, and
// which block's refusals are told under the text for a line.
//
// A refusal stands on a block as it is written (block-lines.js), found by its line with its path
// (refused-block.js). A container directive that has a refusal has the line, and so has the one
// the page marks for a refused block it holds, with none on a level between the two. A refused
// block that is no container directive, a leaf directive among them, has no line of its own, and
// a band behind the lines it is written on.

import { actsKnown, markedBlock, refusedBlock } from './refused-block.js';

// `written`: where each block of the text is written (block-lines.js). `refusals`: those of the
// body, as the editor's list has them (form-refusals/list.js). `marked`: the blocks the page
// marks, each { path }, as the preview answered, where it has. Paths count from 1, as a refusal's
// does, and a block's key from 0.
//
// Gives `rules`, the keys of the container directives with the red line, and `bands`, the blocks
// with a band, each as it is written, both in the body's order; `stands`, each block a refusal
// stands on with its refusals, { block, refusals }, down the page; `at(line)`, the one of them
// whose refusals are told for a line, from 0: the innermost the line is written in, or null where
// it is in none; and `acts`, by the refusal, its acts in its own order, each as it is done to
// this text, with the path of its block as the text counts it, or null for one with no button.
export function refusedLines(written, { refusals = [], marked = [] } = {}) {
  const held = new Map();
  const lined = new Set();
  const acts = new Map();
  for (const refusal of refusals) {
    const found = refusedBlock(written, refusal);
    if (found === null) continue;
    const { block } = found;
    held.set(block.key, [...(held.get(block.key) ?? []), refusal]);
    acts.set(refusal, actsKnown(written, refusal, found));
    if (block.kind === 'container') lined.add(block.key);
    const outer = markedBlock(written, refusal, block, marked);
    if (outer?.kind === 'container') lined.add(outer.key);
  }
  const stands = written.blocks.filter((block) => held.has(block.key)).map((block) => ({ block, refusals: held.get(block.key) }));
  return {
    rules: new Set(written.directives.filter((directive) => lined.has(directive.key)).map((directive) => directive.key)),
    bands: stands.filter(({ block }) => block.kind !== 'container').map(({ block }) => block),
    stands,
    at: (line) => stands.findLast(({ block }) => block.line <= line && line <= block.end) ?? null,
    acts,
  };
}
