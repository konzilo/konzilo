// Which block of the field a click in the preview's page was on: `block`, the body's block by its
// place, `path`, its place within it, `2.1` for a list's second item or a container's second
// block, and `text`, the start of its text, spaces aside. The page may be a moment behind what is
// typed, so the block is taken where its text begins as the page's does, the one nearest its place
// when it has moved. A block with no text of its own, an embed or a kept block, goes by its place
// alone. Gives the block's node and where it starts, or null where the block is not to be found.

import { CONTAINER } from './nodes.js';

const solid = (words) => words.replace(/\s+/g, '');
const ENOUGH = 40;

// The blocks `parent` holds, its content starting at `start`, as the page has them: a table's
// caption and its note are the table's, as they are on the page, so a caption, its table and its
// note are one block, which goes by the table and holds the caption's text and the note's;
// `from` is where the block starts on the page, at its caption.
function blocksIn(parent, start) {
  const blocks = [];
  let caption = null;
  let captionAt = null;
  parent.forEach((node, offset, index) => {
    if (node.type.name === 'table_caption' && parent.maybeChild(index + 1)?.type.name === 'table') {
      caption = node;
      captionAt = start + offset;
      return;
    }
    if (node.type.name === 'table_note' && index > 0 && parent.child(index - 1).type.name === 'table') {
      blocks.at(-1).text += node.textContent;
      return;
    }
    blocks.push({ node, pos: start + offset, from: captionAt ?? start + offset, text: `${caption?.textContent ?? ''}${node.textContent}` });
    caption = null;
    captionAt = null;
  });
  return blocks;
}

// The body's blocks as the page has them.
export const bodyBlocks = (doc) => blocksIn(doc, 0);

// The blocks a container holds, as the page marks them within it, as the body's are, or null for
// any other block, whose children, a list's items say, are its blocks as they stand.
export const blocksWithin = (node, pos) => (node.type.name === CONTAINER ? blocksIn(node, pos + 1) : null);

// The block at the steps below a top-level block, as far as the field holds them, and where it
// starts; a block with no children of its own, or a kept block, is itself.
function below(top, steps) {
  let at = top;
  for (const step of steps) {
    if (at.node.isTextblock || at.node.isAtom) break;
    const within = blocksWithin(at.node, at.pos);
    if (within) {
      if (step >= within.length) break;
      at = within[step];
      continue;
    }
    if (step >= at.node.childCount) break;
    let inner = at.pos + 1;
    for (let index = 0; index < step; index += 1) inner += at.node.child(index).nodeSize;
    const node = at.node.child(step);
    at = { node, pos: inner, text: node.textContent };
  }
  return at;
}

// The block at `path` by its place alone, whatever its text, as far down as the field holds it:
// the same block of another language's body. Null where the body has no block at that place.
export function blockByPath(doc, path) {
  const [index, ...steps] = String(path).split('.').map(Number);
  const blocks = bodyBlocks(doc);
  if (!(index < blocks.length)) return null;
  const { node, pos } = below(blocks[index], steps);
  return { node, pos };
}

export function blockAt(doc, { block, path, text }) {
  const steps = String(path ?? block).split('.').slice(1).map(Number);
  const start = solid(text).slice(0, ENOUGH);
  const blocks = bodyBlocks(doc);
  const fits = (top) => {
    const found = below(top, steps);
    return found.node.isAtom || solid(found.text).startsWith(start);
  };
  let index = block < blocks.length && fits(blocks[block]) ? block : -1;
  if (index === -1) {
    blocks.forEach((top, at) => {
      if (!top.node.isAtom && fits(top) && (index === -1 || Math.abs(at - block) < Math.abs(index - block))) index = at;
    });
  }
  if (index === -1) return null;
  const { node, pos } = below(blocks[index], steps);
  return { node, pos };
}
