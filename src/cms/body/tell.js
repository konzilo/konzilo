// The other way from place.js: a click in the body field, or the arrows moving the cursor to
// another block, shows that block in the preview, by its path as the page marks it, its place
// among the body's blocks, within a container its place there, and in a list its item, with its
// text, so that the page finds it though the path has moved a moment ahead of it (block-marks.js),
// and with the language of the field's pane, so that only the preview of that language shows it.
// The block the cursor is in is the field's selected block, which the preview is told too, for the
// page to draw the line round a refused block whole while that block is it or stands in it.

import { SHOW_EVENT } from '../preview/paths.js';
import { tellSelected } from '../preview/selected.js';
import { blocksWithin, bodyBlocks } from './place.js';

const KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End']);
// As much of a block's text as the preview is told of it by, which is enough for the page to find
// the block by.
export const SHOWN_TEXT = 300;
const told = new WeakMap();

const isList = (node) => node.firstChild?.type.name === 'list_item';

// The block's path and text at a position in the document, a table's caption being its table's:
// its place among the body's blocks, and within a container its place among the container's, as
// far down as the position goes, and in a list its item.
function blockAt(doc, at) {
  if (doc.childCount === 0) return null;
  const $at = doc.resolve(Math.min(Math.max(at, 0), doc.content.size));
  let blocks = bodyBlocks(doc);
  let parent = doc;
  let path = null;
  for (let depth = 0; ; depth += 1) {
    const child = Math.min($at.index(depth), parent.childCount - 1);
    const start = $at.posAtIndex(child, depth);
    let index = blocks.findIndex(({ pos }) => pos === start);
    if (index === -1) index = blocks.findIndex(({ pos }) => pos > start);
    if (index === -1) return null;
    const { node: block, pos, text } = blocks[index];
    path = path === null ? String(index) : `${path}.${index}`;
    // Whether the position is inside the block, rather than at its edge or in the caption above it.
    const inside = $at.depth > depth && $at.node(depth + 1) === block;
    if (inside && isList(block)) {
      const item = Math.min($at.index(depth + 1), block.childCount - 1);
      return { path: `${path}.${item}`, text: block.child(item).textContent };
    }
    const within = inside ? blocksWithin(block, pos) : null;
    if (!within || within.length === 0) return { path, text };
    blocks = within;
    parent = block;
  }
}

// `view`: the field's ProseMirror view. `event`: a click or a key in the field. `locale`: the
// language of the field's pane, or null where it has none. A key tells only
// when the cursor has gone to another block; a click always does, so that a block scrolled away
// in the preview comes back. Gives the block told of, `{ path, text }`, or null.
export function tellPreview(view, event, locale = null) {
  let at = view.state.selection.from;
  if (event.type === 'click') {
    // Where the click was, in a kept block too, which takes no cursor.
    const found = view.posAtCoords({ left: event.clientX, top: event.clientY });
    if (found) at = found.inside >= 0 ? found.inside : found.pos;
  } else if (!KEYS.has(event.key)) return null;
  const block = blockAt(view.state.doc, at);
  if (!block) return null;
  if (event.type !== 'click' && told.get(view) === block.path) return null;
  told.set(view, block.path);
  globalThis.dispatchEvent(new CustomEvent(SHOW_EVENT, { detail: { path: block.path, text: block.text.slice(0, SHOWN_TEXT), locale } }));
  tellSelected(block.path, locale);
  return block;
}
