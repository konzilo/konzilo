// Where the structure field's tree marks a body's refusals (ADR 0065), with no DOM in it: which
// rows have the line round them, which have a mark and for which refusals, and which refusals each
// block's form tells.
//
// A refusal stands on a block of the tree: the one at its path, or the nearest above it that the
// tree holds, as a table for its cell; one whose path names no block of the page, as a
// footnote's text, on the block written at its line. The line stands round that block and round
// the component the page marks for it (preview/marked-blocks.js), and no level between the two
// has any. While the block is folded away, its line and its mark stand on the deepest level of it
// that is in sight, so that they go inwards as the levels are opened. The line is whole on the
// one that is selected, and dashed on the others.

import { isWithin, markedFor, markOfPath } from '../preview/marked-blocks.js';
import { blockLines } from './block-lines.js';
import { nodeAt, writeBody } from './model.js';

const PATH = /^[1-9]\d*(?:\.[1-9]\d*)*$/;
const isComponent = (node) => node?.kind === 'container' || node?.kind === 'leaf';

// The nodes from the top of the body down to the one at a path counted from 0, as far as the tree
// holds one.
function chainTo(root, steps) {
  const chain = [];
  let node = root;
  for (const step of steps) {
    node = node.children?.[step];
    if (!node) break;
    chain.push(node);
  }
  return chain;
}

// The path of the block the page marks for a refusal that stands on the block at the path
// `stands`: by the preview's answer, `marked`, each { path }, where one of them holds the block,
// else by the rule, which says what the page would mark (preview/marked-blocks.js); null where it
// marks none. `isComponent(path)`: whether the block at a path is a directive. Paths count from 1.
export const markedOf = (stands, marked, isComponent) => marked.find((one) => isWithin(stands, one.path))?.path ?? markedFor(stands, isComponent);

// `refusals`: those of the body the tree holds, as the editor's list has them (form-refusals/
// list.js). `marked`: the blocks the page marks, each { path }, as the preview answered, where it
// has; the one rule says which the page would mark where it has not. `open`: the nodes that are
// open. `selected`: the selected node, or null. Paths count from 1, as a refusal's does.
//
// Gives { lines, marks, told }, each a Map by node: `lines`, how the line round a node's row is
// drawn, `dashed` or `whole`; `marks`, the refusals a row's mark stands for, each refusal in one;
// `told`, the refusals a block's form tells, those that stand on it.
export function refusedIn(root, { refusals = [], marked = [], open = new Set(), selected = null } = {}) {
  const lines = new Map();
  const marks = new Map();
  const told = new Map();
  let written = null;
  const add = (map, node, refusal) => map.set(node, [...(map.get(node) ?? []), refusal]);
  const line = (node) => lines.set(node, node === selected ? 'whole' : 'dashed');
  // The node furthest down a chain that is in sight: every level above it is open.
  const inSight = (chain) => {
    const folded = chain.findIndex((node, at) => at < chain.length - 1 && !open.has(node));
    return folded === -1 ? chain.at(-1) : chain[folded];
  };

  for (const refusal of refusals) {
    const path = refusal?.block?.path;
    let chain;
    if (typeof path === 'string' && PATH.test(path)) chain = chainTo(root, markOfPath(path).split('.').map(Number));
    else {
      written ??= blockLines(writeBody(root));
      chain = chainTo(root, written.blockAt((refusal?.line ?? 0) - 1)?.path ?? []);
    }
    if (chain.length === 0) continue;
    add(told, chain.at(-1), refusal);
    const shown = inSight(chain);
    add(marks, shown, refusal);
    line(shown);
    // The component the page marks, where it is in sight: by the preview's answer, else by the
    // rule, of the block the refusal stands on.
    const outer = markedOf(pathOf(root, chain), marked, (at) => isComponent(nodeAt(root, markOfPath(at).split('.').map(Number))));
    if (outer === null) continue;
    const outerChain = chainTo(root, markOfPath(outer).split('.').map(Number));
    if (outerChain.length === outer.split('.').length && inSight(outerChain) === outerChain.at(-1)) line(outerChain.at(-1));
  }
  return { lines, marks, told };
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
