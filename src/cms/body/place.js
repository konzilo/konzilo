// Which block of the field a click in the preview's page was on: `block`, the body's block by its
// place, `path`, its place within it, `2.1` for a list's second item, and `text`, the start of its
// text, spaces aside. The page may be a moment behind what is typed, so the block is taken where
// its text begins as the page's does, the one nearest its place when it has moved. A block with no
// text of its own, an embed or a kept block, goes by its place alone. Gives the block's node and
// where it starts, or null where the block is not to be found.

const solid = (words) => words.replace(/\s+/g, '');
const ENOUGH = 40;

// The node at the steps below a top-level block, as far as the field holds them, and where it
// starts; a block with no children of its own, or a kept block, is itself.
function below(node, pos, steps) {
  let at = { node, pos };
  for (const step of steps) {
    if (at.node.isTextblock || at.node.isAtom || step >= at.node.childCount) break;
    let inner = at.pos + 1;
    for (let index = 0; index < step; index += 1) inner += at.node.child(index).nodeSize;
    at = { node: at.node.child(step), pos: inner };
  }
  return at;
}

// The body's blocks as the page has them: a table's caption is the table's, as it is on the page,
// so a caption and its table are one block, which goes by the table and holds the caption's text.
export function bodyBlocks(doc) {
  const blocks = [];
  let caption = null;
  doc.forEach((node, pos) => {
    if (node.type.name === 'table_caption' && doc.nodeAt(pos + node.nodeSize)?.type.name === 'table') {
      caption = node;
      return;
    }
    blocks.push({ node, pos, text: `${caption?.textContent ?? ''}${node.textContent}` });
    caption = null;
  });
  return blocks;
}

export function blockAt(doc, { block, path, text }) {
  const steps = String(path ?? block).split('.').slice(1).map(Number);
  const start = solid(text).slice(0, ENOUGH);
  const blocks = bodyBlocks(doc);
  const fits = (top) => top.node.isAtom || solid(steps.length === 0 ? top.text : below(top.node, 0, steps).node.textContent).startsWith(start);
  let index = block < blocks.length && fits(blocks[block]) ? block : -1;
  if (index === -1) {
    blocks.forEach((top, at) => {
      if (!top.node.isAtom && fits(top) && (index === -1 || Math.abs(at - block) < Math.abs(index - block))) index = at;
    });
  }
  if (index === -1) return null;
  return below(blocks[index].node, blocks[index].pos, steps);
}
