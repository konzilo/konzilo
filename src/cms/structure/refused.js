// Where the structure field's tree marks a body's refusals (ADR 0065), with no DOM in it: which
// rows have the line round them, which have a mark and for which refusals, which refusals each
// block's form tells, and which of a refusal's acts have a button.
//
// A refusal stands on a block of the tree: the one written where the site read the block it
// refused, found by the refusal's line with its path (refused-block.js), in the text the tree
// stands for. The line stands round that block and round the component the page marks for it
// (preview/marked-blocks.js), and no level between the two has any. While the block is folded
// away, its line and its mark stand on the deepest level of it that is in sight, so that they go
// inwards as the levels are opened. The line is whole on the one that is selected, and dashed on
// the others.

import { markOfPath, nearestAbove } from '../preview/marked-blocks.js';
import { blockLines } from './block-lines.js';
import { writeBody, writtenBlocks } from './model.js';
import { actsKnown, markedBlock, refusedBlock } from './refused-block.js';

// How many blocks a node of the tree writes: one, but for a text whose own field has been
// written in so that it holds several, or none, which the tree gives rows of their own when it
// is next drawn whole.
const blocksOf = (node) => (node.kind === 'container' || node.kind === 'item' ? 1 : [...writtenBlocks(writeBody({ children: [node] }).split('\n'), 0, undefined, { lenient: true })].length);

// The node of the tree that writes each block of a text, by the block's key (block-lines.js):
// { chain, whole, first }, `chain` the nodes from the top of the body down to it, `whole` whether
// the block is all the node writes, and `first` whether it is the first block the node writes.
function writtenBy(root, written) {
  const within = new Map();
  for (const block of written.blocks) {
    const parent = block.path.slice(0, -1).join('.');
    within.set(parent, [...(within.get(parent) ?? []), block]);
  }
  const by = new Map();
  const pair = (nodes, parent, above) => {
    let at = 0;
    for (const node of nodes) {
      const takes = blocksOf(node);
      const chain = [...above, node];
      const blocks = (within.get(parent) ?? []).slice(at, at + takes);
      for (const [nth, block] of blocks.entries()) by.set(block.key, { chain, whole: takes === 1, first: nth === 0 });
      if (takes === 1 && blocks.length === 1 && node.children) pair(node.children, blocks[0].key, chain);
      at += takes;
    }
  };
  pair(root.children, '', []);
  return by;
}

// `text`: the body the refusals are of, which the tree stands for: the one it was read from, or
// has written since; left out, what the tree writes. `refusals`: those of that body, as the
// editor's list has them (form-refusals/list.js). `marked`: the blocks the page marks, each
// { path }, as the preview answered, where it has; the one rule says which the page would mark
// where it has not. `open`: the nodes that are open. `selected`: the selected node, or null.
// Paths count from 1, as a refusal's does.
//
// Gives { lines, marks, told, acts }, the first three each a Map by node: `lines`, how the line
// round a node's row is drawn, `dashed` or `whole`; `marks`, the refusals a row's mark stands
// for, each refusal in one; `told`, the refusals a block's form tells, those that stand on it.
// `acts` is a Map by refusal: its acts in its own order, each as it is done to the tree, with
// the path of its block as the tree counts it, or null for one with no button.
export function refusedIn(root, { text = writeBody(root), refusals = [], marked = [], open = new Set(), selected = null } = {}) {
  const lines = new Map();
  const marks = new Map();
  const told = new Map();
  const acts = new Map();
  const written = blockLines(text);
  const by = writtenBy(root, written);
  const add = (map, node, refusal) => map.set(node, [...(map.get(node) ?? []), refusal]);
  const line = (node) => lines.set(node, node === selected ? 'whole' : 'dashed');
  // The node furthest down a chain that is in sight: every level above it is open.
  const inSight = (chain) => {
    const folded = chain.findIndex((node, at) => at < chain.length - 1 && !open.has(node));
    return folded === -1 ? chain.at(-1) : chain[folded];
  };
  // The place among a node's blocks that an act adds a block at, counted among the blocks of the
  // text, as the tree counts it: that of the node that writes the block now at the place, where
  // that block is the first the node writes, or one past the last; null within what one node
  // writes.
  const placeOf = (node, act) => {
    const there = by.get(`${markOfPath(act.path)}.${act.at - 1}`);
    if (there === undefined) return node.children.length + 1;
    return there.first ? node.children.indexOf(there.chain.at(-1)) + 1 : null;
  };
  // An act as it is done to the tree: with the path of the node that writes its block, and no
  // other, as the tree counts it, and so the place it adds a block at.
  const ofTree = (act) => {
    const { chain, whole } = by.get(markOfPath(act.path)) ?? {};
    if (!whole) return null;
    const at = act.act === 'add' && Number.isInteger(act.at) ? placeOf(chain.at(-1), act) : act.at;
    return at === null ? null : { ...act, path: pathOf(root, chain), ...(at === undefined ? {} : { at }) };
  };

  for (const refusal of refusals) {
    const found = refusedBlock(written, refusal);
    const chain = found === null ? null : nearestAbove(found.block.path, (steps) => by.get(steps.join('.')))?.chain;
    if (!chain) continue;
    add(told, chain.at(-1), refusal);
    acts.set(refusal, actsKnown(written, refusal, found).map((act) => act && ofTree(act)));
    const shown = inSight(chain);
    add(marks, shown, refusal);
    line(shown);
    // The component the page marks, where it is in sight.
    const outer = by.get(markedBlock(written, refusal, found.block, marked)?.key)?.chain;
    if (outer && inSight(outer) === outer.at(-1)) line(outer.at(-1));
  }
  return { lines, marks, told, acts };
}

// The path, counted from 1, of the last node of a chain from the top of the body.
function pathOf(root, chain) {
  const steps = [];
  let parent = root;
  for (const node of chain) {
    steps.push(parent.children.indexOf(node) + 1);
    parent = node;
  }
  return steps.join('.');
}
