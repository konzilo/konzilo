// The acts a refusal carries (format/acts.js), done through the structure field's tree (ADR
// 0065): each changes the block it names by the model's own changes, so that the body is written
// as the tree writes it, whichever view the act was asked for in. An act names its block by its
// path as a refusal does, counted from 1, where the tree counts from 0.
//
// `tools` is what the field knows that an act needs:
//
//   { components, elements, levels, words: { text, heading, item }, settingOf(node, attribute) }
//
// `components`: the site's own, by name, as the editor's configuration gives them. `elements`:
// those the post's type takes, by their names in the rule data; left out, every one. `levels`:
// those a heading takes. `words`: what a new paragraph, a new heading and a new item say, in the
// interface language. `settingOf(node, attribute)`: a directive's setting as it is declared, or
// nothing where it is not, whose value by default the directive is written without.

import { nearestLevel } from '../../format/acts.js';
import { isBlockPath } from '../preview/marked-blocks.js';
import { isDirective, parseBody, placeBlock, setAttribute, setLevel, writeBody } from './model.js';
import { unmarked } from './unmark.js';

// The level a new heading is made on, or the nearest to it that a heading takes.
const NEW_HEADING_LEVEL = 3;

// The node of the block at a refusal's path, `2.1` the first block in the second, or null where
// the tree holds none exactly there.
export function blockOf(root, path) {
  if (!isBlockPath(path)) return null;
  let node = root;
  for (const step of path.split('.')) node = node?.children?.[Number(step) - 1];
  return node ?? null;
}

// Whether the field offers to add a block, by its element's name in the rule data: one the
// post's type takes. Its own menu and an act that adds a block go by it alike.
export const isOffered = (element, { elements } = {}) => elements === undefined || elements.includes(element);

// A new block as the tree adds one, by its element's name in the site's rule data: a paragraph, a
// heading on the level a new one is made on, a list of one item, or a component of the site's
// with what it holds at first; null for an element the tree makes no block of, as an image, which
// is chosen from the library.
export function newBlock(element, { components = {}, levels = [], words = {} } = {}) {
  if (element === 'paragraph') return { kind: 'paragraph', text: words.text ?? '' };
  if (element === 'heading') return { kind: 'heading', level: nearestLevel(levels, NEW_HEADING_LEVEL), text: words.heading ?? '' };
  if (element === 'list') return { kind: 'list', ordered: false, children: [{ kind: 'item', text: words.item ?? '' }] };
  const component = Object.values(components).find((one) => one.element === element);
  if (!component) return null;
  const text = words.text ?? '';
  const written = component.form === 'container' ? `:::${component.name}\n\n${text}\n\n:::` : component.body === 'text' ? `::${component.name}[${text}]` : `::${component.name}`;
  return parseBody(written).children[0];
}

// The blocks whose text is their own, which a mark is taken out of.
const TEXTS = ['paragraph', 'heading', 'item'];

// Each act of the set, done to the node at its path.
const DONE = {
  set(node, { attribute, value }, tools) {
    if (isDirective(node)) setAttribute(node, attribute, value, tools.settingOf?.(node, attribute) ?? {});
  },
  unset(node, { attribute }) {
    if (isDirective(node)) setAttribute(node, attribute, undefined);
  },
  level(node, { level }) {
    setLevel(node, level);
  },
  unmark(node, { mark }) {
    if (node.kind === 'leaf') {
      if (node.label !== null) node.label = unmarked(node.label, mark);
    } else if (TEXTS.includes(node.kind)) node.text = unmarked(node.text, mark);
  },
  add(node, { block, at, attributes = {} }, tools) {
    const added = node.kind === 'container' && isOffered(block, tools) ? newBlock(block, tools) : null;
    if (added === null) return;
    for (const [name, value] of Object.entries(attributes)) if (isDirective(added)) setAttribute(added, name, value);
    placeBlock(node, added, at);
  },
};

// The act done to the tree. Gives whether it changed what the tree writes: an act that names no
// block the tree holds, or one of another kind than it is done to, changes nothing.
export function doAct(root, act, tools = {}) {
  const node = blockOf(root, act?.path);
  if (node === null || !Object.hasOwn(DONE, act.act)) return false;
  const before = writeBody(root);
  DONE[act.act](node, act, tools);
  return writeBody(root) !== before;
}

// The body `text` with the act done, written as the tree writes it, or null where the text cannot
// be read as a tree or the act changes nothing.
export function bodyAfter(text, act, tools = {}) {
  let root;
  try {
    root = parseBody(text);
  } catch {
    return null;
  }
  return doAct(root, act, tools) ? writeBody(root) : null;
}

// Whether the act would change what the tree writes, which is asked of a copy.
export const canDo = (root, act, tools = {}) => doAct(structuredClone(root), act, tools);
