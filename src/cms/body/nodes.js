// Konzilo's own nodes and marks in the field (ADR 0030): a block kept as source, an image with
// its texts, a table's caption and note, a quote's citation, a heading's anchor, `<sup>` and `<sub>`, a
// non-breaking space and footnotes.

import { commandsCtx } from '@milkdown/kit/core';
import { blockquoteSchema, emphasisSchema, headingSchema, linkSchema, strongSchema } from '@milkdown/kit/preset/commonmark';
import { strikethroughSchema } from '@milkdown/kit/preset/gfm';
import { setBlockType, toggleMark } from '@milkdown/kit/prose/commands';
import { InputRule } from '@milkdown/kit/prose/inputrules';
import { keymap } from '@milkdown/kit/prose/keymap';
import { Plugin, PluginKey, TextSelection } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import { $command, $inputRule, $markSchema, $node, $nodeSchema, $prose, $view } from '@milkdown/kit/utils';

import rules from '../../format/rules.json' with { type: 'json' };
import { made } from './dialog.js';
import { imageTitle, isDisplayWidth } from '../../format/body.js';
import { focalPointIn, focalPointText } from '../../format/focal-point.js';
import { embedOf } from '../../format/embeds.js';
import { editEmbed } from './embed-edit.js';
import { CAPTION_NODE, LINE_NODE, RAW_LINK_NODE } from './format.js';
import { editGallery } from './gallery-edit.js';
import { editImage } from './image-edit.js';
import { TABLE_CAPTION_ATTRIBUTE, TABLE_NOTE_ATTRIBUTE } from './text-root.js';
import { say } from '../interface-language.js';

const LABEL_OF = { image: 'body.keptImage', list: 'body.keptList', embed: 'body.keptEmbed', directive: 'body.keptDirective', html: 'body.keptHtml', other: 'body.keptOther' };
const ANCHOR = new RegExp(rules.elements.heading.anchor);
const NON_BREAKING = ' ';

// A later element, or one its type does not take: its own bytes, shown as they stand.
export const keptBlock = $nodeSchema('konzilo_kept', () => ({
  group: 'block',
  atom: true,
  isolating: true,
  selectable: true,
  draggable: true,
  attrs: { value: { default: '', validate: 'string' }, kind: { default: 'other', validate: 'string' } },
  parseDOM: [
    {
      tag: 'div[data-konzilo-kept]',
      getAttrs: (dom) => ({ value: dom.dataset.value ?? '', kind: dom.dataset.kind ?? 'other' }),
    },
  ],
  toDOM: ({ attrs: { value, kind } }) => [
    'div',
    { class: 'konzilo-kept', 'data-konzilo-kept': '', 'data-kind': kind, 'data-value': value, contenteditable: 'false' },
    ['div', { class: 'konzilo-kept-label' }, say(LABEL_OF[kind] ?? LABEL_OF.other)],
    ['pre', value],
  ],
  parseMarkdown: {
    match: ({ type }) => type === 'konziloKept',
    runner: (state, node, type) => state.addNode(type, { value: node.value, kind: node.kind }),
  },
  toMarkdown: {
    match: (node) => node.type.name === 'konzilo_kept',
    runner: (state, node) => state.addNode('html', undefined, node.attrs.value),
  },
}));

// An image, an embed or a table's caption stands at the top of a body, never in a quote or a list,
// so that is all the schema lets it do, by a group of its own beside the blocks.
export const TOP_ONLY = 'konzilo_top';

export const bodyDocument = (withTopOnly) => $node('doc', () => ({
  content: withTopOnly ? `(block | ${TOP_ONLY})+` : 'block+',
  parseMarkdown: {
    match: ({ type }) => type === 'root',
    runner: (state, node, type) => state.injectRoot(node, type),
  },
  toMarkdown: {
    match: (node) => node.type.name === 'doc',
    runner: (state, node) => {
      state.openNode('root');
      // The last empty paragraph is where the cursor can stand, and no content.
      const last = node.lastChild;
      state.next(last?.type.name === 'paragraph' && last.content.size === 0 ? node.content.cut(0, node.content.size - last.nodeSize) : node.content);
    },
  },
}));

const IMAGE = 'konzilo_image';
const GALLERY = 'konzilo_gallery';
const GALLERY_CAPTION = 'konzilo_gallery_caption';
const CAPTIONS = new Set([IMAGE, GALLERY_CAPTION]);
const CAPTION_CONTENT = '(text | html)*';
const CAPTION_MARKS = 'strong emphasis inlineCode konzilo_superscript konzilo_subscript';

// A caption of spaces alone is no caption: a page would show nothing of it.
const hasCaption = (node) => node.textContent.trim() !== '' || node.childCount > 1;

const writeCaption = (state, node) => {
  state.openNode(CAPTION_NODE);
  state.next(node.content);
  state.closeNode();
};

const writeImage = (state, node) => {
  const title = imageTitle({ width: node.attrs.width ?? null, focalPoint: node.attrs.focalPoint ?? null });
  state.addNode('image', undefined, undefined, { url: node.attrs.src, alt: node.attrs.alt, title: title === '' ? null : title });
  if (hasCaption(node)) {
    state.addNode('break');
    writeCaption(state, node);
  }
};

// An image in a body: its address, its alt text, its display width, copied from the library with it
// and null where it fills the column, and its focal point, { x, y }, copied with it and moved in
// its dialog, null where it has none, as attributes, and its caption as what it holds,
// so that the schema itself keeps a caption to what the format lets it take: no link, line break
// or footnote. It is written as the format has it, and the writer's `image` takes its alt text.
export const imageNode = $nodeSchema(IMAGE, () => ({
  group: TOP_ONLY,
  content: CAPTION_CONTENT,
  marks: CAPTION_MARKS,
  isolating: true,
  defining: true,
  draggable: true,
  selectable: true,
  attrs: { src: { validate: 'string' }, alt: { default: '', validate: 'string' }, width: { default: null, validate: 'number|null' }, focalPoint: { default: null, validate: 'object|null' } },
  parseDOM: [
    {
      tag: 'figure[data-konzilo-image]',
      contentElement: 'figcaption',
      getAttrs: (dom) => ({ src: dom.dataset.src ?? '', alt: dom.dataset.alt ?? '', width: isDisplayWidth(Number(dom.dataset.width)) ? Number(dom.dataset.width) : null, focalPoint: focalPointIn(dom.dataset.focalPoint) }),
    },
  ],
  toDOM: ({ attrs: { src, alt, width, focalPoint } }) => ['figure', { 'data-konzilo-image': '', 'data-src': src, 'data-alt': alt, ...(width ? { 'data-width': String(width) } : {}), ...(focalPoint ? { 'data-focal-point': focalPointText(focalPoint) } : {}) }, ['figcaption', 0]],
  parseMarkdown: {
    match: ({ type }) => type === 'konziloImage',
    runner: (state, node, type) => {
      state.openNode(type, { src: node.src, alt: node.alt, width: node.width ?? null, focalPoint: node.focalPoint ?? null });
      state.next(node.children);
      state.closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === IMAGE,
    runner: (state, node) => {
      state.openNode('paragraph');
      writeImage(state, node);
      state.closeNode();
    },
  },
}));

// A gallery's own caption, which it always has a place for, and writes when it holds something.
export const galleryCaption = $nodeSchema(GALLERY_CAPTION, () => ({
  content: CAPTION_CONTENT,
  marks: CAPTION_MARKS,
  isolating: true,
  defining: true,
  parseDOM: [{ tag: 'figcaption[data-konzilo-gallery-caption]' }],
  toDOM: () => ['figcaption', { 'data-konzilo-gallery-caption': '' }, 0],
  parseMarkdown: {
    match: ({ type }) => type === 'konziloGalleryCaption',
    runner: (state, node, type) => {
      state.openNode(type);
      state.next(node.children);
      state.closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === GALLERY_CAPTION,
    runner: writeCaption,
  },
}));

// A gallery in a body: its images, as images are anywhere, and its own caption. It is written as
// one paragraph, a line for each, as the format has it. How few images it holds is not the
// schema's to say, which would have to be able to make one up: see `galleriesHoldTwo`.
export const galleryNode = $nodeSchema(GALLERY, () => ({
  group: TOP_ONLY,
  content: `${IMAGE}* ${GALLERY_CAPTION}`,
  isolating: true,
  defining: true,
  draggable: true,
  selectable: true,
  parseDOM: [{ tag: 'figure[data-konzilo-gallery]' }],
  toDOM: () => ['figure', { 'data-konzilo-gallery': '' }, 0],
  parseMarkdown: {
    match: ({ type }) => type === 'konziloGallery',
    runner: (state, node, type) => {
      state.openNode(type);
      state.next(node.children);
      state.closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === GALLERY,
    runner: (state, node) => {
      state.openNode('paragraph');
      node.forEach((child, _, index) => {
        const isImage = child.type.name === IMAGE;
        if (!isImage && !hasCaption(child)) return;
        if (index > 0) state.addNode(LINE_NODE);
        if (isImage) writeImage(state, child);
        else writeCaption(state, child);
      });
      state.closeNode();
    },
  },
}));

const EMBED = 'konzilo_embed';

// An address as a paragraph holds it: bare, or in angle brackets where a bare one might not read
// back whole, since Markdown ends it before what a sentence could end with.
const writtenAddress = (address) => (/^[^\s<>]*[\p{L}\p{N}/]$/u.test(address) ? address : `<${address}>`);

// An embed in a body: its address, and how it is written, so that it stays as it was.
export const embedNode = $nodeSchema(EMBED, () => ({
  group: TOP_ONLY,
  atom: true,
  isolating: true,
  selectable: true,
  draggable: true,
  attrs: { address: { validate: 'string' }, value: { validate: 'string' } },
  parseDOM: [
    {
      tag: 'div[data-konzilo-embed]',
      getAttrs: (dom) => ({ address: dom.dataset.address ?? '', value: dom.dataset.value ?? '' }),
    },
  ],
  toDOM: ({ attrs: { address, value } }) => ['div', { 'data-konzilo-embed': '', 'data-address': address, 'data-value': value }],
  parseMarkdown: {
    match: ({ type }) => type === 'konziloEmbed',
    runner: (state, node, type) => state.addNode(type, { address: node.address, value: node.value }),
  },
  toMarkdown: {
    match: (node) => node.type.name === EMBED,
    runner: (state, node) => state.addNode('html', undefined, node.attrs.value),
  },
}));

// Whether text alone is an address the site embeds.
export const isEmbeddable = (text) => /^https:\/\/\S+$/.test(text) && !embedOf(text, rules).reason;

// Whether the selection is in the caption of an image or a gallery.
export const inImageCaption = ({ selection: { $from } }) => CAPTIONS.has($from.parent.type.name);

// Whether two focal points, each { x, y } or null, are the same.
const samePoint = (one, other) => (one ?? null) === (other ?? null) || (one?.x === other?.x && one?.y === other?.y);

const imageOf = ({ schema }, chosen) => schema.nodes[IMAGE].create({ src: chosen.src, alt: chosen.alt, width: chosen.displayWidth ?? null, focalPoint: chosen.focalPoint ?? null }, chosen.caption ? schema.text(chosen.caption) : null);

// The nodes of a site's own components (component-node.js): a leaf with no body, a leaf with a
// label, and a container, which holds blocks as the body does.
export const LEAF = 'konzilo_leaf';
export const LABELLED_LEAF = 'konzilo_labelled_leaf';
export const CONTAINER = 'konzilo_container';

// The depth of the block the cursor is in, or around it, that stands at the top of the body or
// right inside a container, or 0 where the cursor stands between such blocks.
export function blockDepth($pos) {
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if (depth === 1 || $pos.node(depth - 1).type.name === CONTAINER) return depth;
  }
  return 0;
}

// Whether the selection is in an empty paragraph at the top of a body or right inside a container,
// where an embed can take its place.
export const atEmptyBlock = ({ selection: { empty, $from }, schema }) => empty && $from.depth > 0 && blockDepth($from) === $from.depth && $from.parent.type === schema.nodes.paragraph && $from.parent.content.size === 0;

// A block of the field's own that holds a directive as its source wrote it, at the top of a body,
// as a directive stands: an atom, `name`, read from the reader's node of `type` with `attrs`, each
// also kept on its element as a data attribute, and written back as the HTML `write(attrs)` gives,
// by default its `value` as it stands, so that opening a value changes no byte.
export const directiveNode = (name, type, { attrs = {}, write = ({ value }) => value } = {}) => {
  const marker = `data-${name.replaceAll('_', '-')}`;
  const keys = Object.keys(attrs);
  const given = (spec) => (Object.hasOwn(spec, 'default') ? spec.default : '');
  return $nodeSchema(name, () => ({
    group: TOP_ONLY,
    atom: true,
    isolating: true,
    selectable: true,
    draggable: true,
    attrs,
    parseDOM: [{ tag: `div[${marker}]`, getAttrs: (dom) => Object.fromEntries(keys.map((key) => [key, dom.dataset[key] ?? given(attrs[key])])) }],
    toDOM: (node) => ['div', { [marker]: '', ...Object.fromEntries(keys.filter((key) => node.attrs[key] !== null).map((key) => [`data-${key}`, node.attrs[key]])) }],
    parseMarkdown: {
      match: (node) => node.type === type,
      runner: (state, node, nodeType) => state.addNode(nodeType, Object.fromEntries(keys.map((key) => [key, node[key]]))),
    },
    toMarkdown: {
      match: (node) => node.type.name === name,
      runner: (state, node) => state.addNode('html', undefined, write(node.attrs)),
    },
  }));
};

// What a block's dialog answered, done to the block where it stands: taken out at
// { remove: true }, or given the attributes `attrsOf(answer)` gives, where it gives any, null
// where the answer changes nothing; nothing at all for no answer, or where the block or the
// editor is gone.
export function answered(view, getPos, node, answer, attrsOf) {
  if (answer === null || view.isDestroyed) return;
  const pos = getPos();
  if (pos === undefined) return;
  if (answer.remove) {
    view.dispatch(view.state.tr.delete(pos, pos + node.nodeSize));
    return;
  }
  const attrs = attrsOf(answer);
  if (attrs !== null) view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, attrs));
}

// A block in place of an empty block, or after the block at the cursor, at the top of the body or
// in the container the cursor is in, with the cursor after it, so that writing can go on, or
// `inside` it, that far from its start.
export function putAtCursor(state, dispatch, node, inside = null) {
  const { $from } = state.selection;
  const depth = blockDepth($from);
  const at = depth === 0 ? $from.pos : $from.before(depth);
  const block = state.doc.nodeAt(at);
  const empty = block?.type === state.schema.nodes.paragraph && block.content.size === 0;
  const place = empty ? at : at + (block?.nodeSize ?? 0);
  const tr = empty ? state.tr.replaceWith(at, at + block.nodeSize, node) : state.tr.insert(place, node);
  const after = place + node.nodeSize;
  if (after >= tr.doc.content.size) tr.insert(after, state.schema.nodes.paragraph.create());
  const cursor = inside === null ? after + 1 : place + inside;
  dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(cursor))).scrollIntoView());
}

// An image in the body, from what the chooser gave.
export const insertImage = $command('KonziloInsertImage', () => (chosen) => (state, dispatch) => {
  if (!chosen) return false;
  if (dispatch) putAtCursor(state, dispatch, imageOf(state, chosen));
  return true;
});

// An embed in the body, of an address the dialog or a paste gave.
export const insertEmbed = $command('KonziloInsertEmbed', () => (address) => (state, dispatch) => {
  if (!address) return false;
  if (dispatch) putAtCursor(state, dispatch, state.schema.nodes[EMBED].create({ address, value: writtenAddress(address) }));
  return true;
});

// A gallery in the body, from what the chooser gave, or the image, when it was one.
export const insertGallery = $command('KonziloInsertGallery', () => (chosen) => (state, dispatch) => {
  if (!chosen?.length) return false;
  if (!dispatch) return true;
  const images = chosen.map((one) => imageOf(state, one));
  putAtCursor(state, dispatch, images.length === 1 ? images[0] : state.schema.nodes[GALLERY].createAndFill(null, images));
  return true;
});

// Nothing turns an image or a caption into another kind of block, as the heading or code keys
// would, or a typed "```", or either with a selection that takes in more. Such a change replaces a
// block around what it holds, which is also how an alt text changes, so it goes by what the block
// would become.
export const imageStaysAnImage = $prose(() => new Plugin({
  key: new PluginKey('KONZILO_IMAGE_STAYS'),
  filterTransaction: (tr) => !tr.steps.some((step, index) => {
    if (step.gapFrom === undefined) return false;
    const name = tr.docs[index].nodeAt(step.from)?.type.name;
    return CAPTIONS.has(name) && step.slice.content.firstChild?.type.name !== name;
  }),
}));

// A gallery is two images or more. One left is that image, with the gallery's caption where it has
// none of its own, as the format has no other place for it, and with none there is no gallery.
export const galleriesHoldTwo = $prose(() => new Plugin({
  key: new PluginKey('KONZILO_GALLERIES_HOLD_TWO'),
  appendTransaction: (transactions, _, { doc, tr }) => {
    if (!transactions.some(({ docChanged }) => docChanged)) return null;
    const alone = [];
    doc.descendants((node, offset) => {
      if (node.type.name === GALLERY && node.childCount <= 2) alone.push({ node, offset });
      return node.type.name === CONTAINER;
    });
    for (const { node, offset } of alone.reverse()) {
      const { firstChild: image, lastChild: caption } = node;
      if (image === caption) tr.delete(offset, offset + node.nodeSize);
      else tr.replaceWith(offset, offset + node.nodeSize, image.content.size === 0 ? image.copy(caption.content) : image);
    }
    return alone.length > 0 ? tr : null;
  },
}));

const PEN_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M14.06 9.02L14.98 9.94L5.92 19H5V18.08L14.06 9.02ZM17.66 3C17.41 3 17.15 3.1 16.96 3.29L15.13 5.12L18.88 8.87L20.71 7.04C21.1 6.65 21.1 6.02 20.71 5.63L18.37 3.29C18.17 3.09 17.92 3 17.66 3ZM14.06 6.19L3 17.25V21H6.75L17.81 9.94L14.06 6.19Z"/></svg>';

export const penOn = (parent, words, run) => {
  const pen = made('button', 'konzilo-image-edit', parent);
  pen.type = 'button';
  pen.title = words;
  pen.setAttribute('aria-label', words);
  pen.innerHTML = PEN_ICON;
  pen.addEventListener('mousedown', (event) => event.preventDefault());
  pen.addEventListener('click', run);
  return pen;
};

// How an image shows in the field: its picture, small, as `picture` can find one, its caption in
// place below it, and on the picture one button, to what else there is to do with it, which in a
// gallery is the gallery's. What it says for those who cannot see it shows only when the picture
// does not, or when it says nothing.
function imageControls(initial, view, getPos, picture, frames) {
  let node = initial;
  const dom = made('figure', 'konzilo-image');
  dom.dataset.src = node.attrs.src;
  const shown = made('div', 'konzilo-image-picture', dom);
  shown.contentEditable = 'false';
  const img = made('img', '', shown);
  img.alt = '';
  img.draggable = false;
  const words = made('span', 'konzilo-image-words', shown);
  const caption = made('figcaption', 'konzilo-image-caption', dom);
  caption.dataset.placeholder = say('body.imageCaptionHint');

  const showWords = () => {
    const alt = node.attrs.alt.trim();
    words.toggleAttribute('data-missing', alt === '');
    words.textContent = alt === '' ? say('body.imageNoAltYet') : alt;
    words.hidden = alt !== '' && shown.dataset.state !== 'none';
  };
  let asked = null;
  const showPicture = (src) => {
    if (src === asked) return;
    asked = src;
    shown.dataset.state = 'loading';
    void Promise.resolve(picture?.(src)).catch(() => null).then((address) => {
      if (src !== asked) return;
      if (address) img.src = address;
      else img.removeAttribute('src');
      shown.dataset.state = address ? 'shown' : 'none';
      showWords();
    });
  };
  const showTexts = () => {
    img.alt = node.attrs.alt;
    img.title = node.attrs.alt;
    showWords();
    caption.classList.toggle('is-empty', node.content.size === 0);
  };

  if (view.state.doc.resolve(getPos()).parent.type.name !== GALLERY) {
    penOn(shown, say('body.imageEdit'), async () => {
      const answer = await editImage({ alt: node.attrs.alt, address: shown.dataset.state === 'shown' ? img.src : null, focalPoint: node.attrs.focalPoint, frames });
      answered(view, getPos, node, answer, ({ alt, focalPoint }) => (alt === node.attrs.alt && samePoint(focalPoint, node.attrs.focalPoint) ? null : { ...node.attrs, alt, focalPoint }));
      if (!view.isDestroyed) view.focus();
    });
  }

  showPicture(node.attrs.src);
  showTexts();
  return {
    dom,
    contentDOM: caption,
    update(next) {
      if (next.type !== node.type) return false;
      node = next;
      showPicture(node.attrs.src);
      showTexts();
      return true;
    },
    stopEvent: ({ target }) => shown.contains(target),
    ignoreMutation: ({ target }) => !caption.contains(target),
  };
}

export const imageView = (picture, frames = []) => $view(imageNode.node, () => (node, view, getPos) => imageControls(node, view, getPos, picture, frames));

// How a gallery shows in the field: its images side by side, each caption in place, its own caption
// below them, and one pen, to all else there is to do with it.
function galleryControls(initial, view, getPos, images, frames) {
  let node = initial;
  const dom = made('figure', 'konzilo-gallery-field');
  const contentDOM = made('div', 'konzilo-gallery-images', dom);
  const pen = penOn(dom, say('body.galleryEdit'), async () => {
    const held = [];
    node.forEach((child) => {
      if (child.type.name === IMAGE) held.push({ kept: child, src: child.attrs.src, alt: child.attrs.alt, focalPoint: child.attrs.focalPoint });
    });
    const answer = await editGallery({ images: held, choose: images?.chooseSeveral ?? null, picture: images?.picture ?? null, frames });
    if (view.isDestroyed) return;
    const pos = getPos();
    if (answer !== null && pos !== undefined) {
      const start = pos + 1;
      const end = pos + node.nodeSize - 1 - node.lastChild.nodeSize;
      if (answer.remove) view.dispatch(view.state.tr.delete(pos, pos + node.nodeSize));
      else if (answer.images.length !== held.length || answer.images.some(({ kept, alt, focalPoint }, index) => kept !== held[index].kept || alt !== held[index].alt || !samePoint(focalPoint, held[index].focalPoint))) {
        const rebuilt = answer.images.map((one) => (one.kept ? one.kept.type.create({ ...one.kept.attrs, alt: one.alt, focalPoint: one.focalPoint ?? null }, one.kept.content) : imageOf(view.state, one)));
        view.dispatch(rebuilt.length > 0 ? view.state.tr.replaceWith(start, end, rebuilt) : view.state.tr.delete(start, end));
      }
    }
    view.focus();
  });
  pen.contentEditable = 'false';
  pen.classList.add('konzilo-gallery-edit');

  return {
    dom,
    contentDOM,
    update(next) {
      if (next.type !== node.type) return false;
      node = next;
      return true;
    },
    stopEvent: ({ target }) => pen.contains(target),
    ignoreMutation: ({ target }) => !contentDOM.contains(target),
  };
}

// How an embed shows in the field: the service's name and the address, and the pen. Nothing is
// asked of the service, in the field as on a page before a visitor consents.
function embedControls(initial, view, getPos) {
  let node = initial;
  const dom = made('div', 'konzilo-embed-field');
  dom.contentEditable = 'false';
  const name = made('strong', 'konzilo-embed-service', dom);
  const where = made('span', 'konzilo-embed-address', dom);
  const show = () => {
    name.textContent = embedOf(node.attrs.address, rules).name ?? '';
    where.textContent = node.attrs.address;
  };
  const pen = penOn(dom, say('body.embedEdit'), async () => {
    const answer = await editEmbed({ address: node.attrs.address });
    answered(view, getPos, node, answer, ({ address }) => (address === node.attrs.address ? null : { address, value: writtenAddress(address) }));
    if (!view.isDestroyed) view.focus();
  });
  show();
  return {
    dom,
    update(next) {
      if (next.type !== node.type) return false;
      node = next;
      show();
      return true;
    },
    stopEvent: ({ target }) => pen.contains(target),
    ignoreMutation: () => true,
  };
}

export const embedView = $view(embedNode.node, () => (node, view, getPos) => embedControls(node, view, getPos));

export const galleryView = (images, frames = []) => $view(galleryNode.node, () => (node, view, getPos) => galleryControls(node, view, getPos, images, frames));

export const galleryCaptionView = $view(galleryCaption.node, () => (initial) => {
  let node = initial;
  const dom = made('figcaption', 'konzilo-gallery-caption');
  dom.dataset.placeholder = say('body.galleryCaptionHint');
  const showEmpty = () => dom.classList.toggle('is-empty', node.content.size === 0);
  showEmpty();
  return {
    dom,
    contentDOM: dom,
    update(next) {
      if (next.type !== node.type) return false;
      node = next;
      showEmpty();
      return true;
    },
    ignoreMutation: ({ type }) => type === 'attributes',
  };
});

const TABLE_CAPTION = 'table_caption';

// A table's caption: a block of its own directly above its table, since a table's children are
// rows to the table editor, and so at the top of a body, as a table is. It takes the inline formats
// a heading takes but a formula, which the structured form has no place for. The writer's root
// handler writes it with its table, the one place that sees both (format.js).
export const tableCaption = $nodeSchema(TABLE_CAPTION, () => ({
  group: TOP_ONLY,
  content: 'text*',
  marks: 'link strong emphasis strike_through inlineCode konzilo_superscript konzilo_subscript',
  defining: true,
  parseDOM: [{ tag: `p[${TABLE_CAPTION_ATTRIBUTE}]` }],
  toDOM: () => ['p', { [TABLE_CAPTION_ATTRIBUTE]: '' }, 0],
  parseMarkdown: {
    match: ({ type }) => type === 'tableCaption',
    runner: (state, node, type) => {
      state.openNode(type);
      state.next(node.children);
      state.closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === TABLE_CAPTION,
    runner: (state, node) => {
      state.openNode('tableCaption');
      state.next(node.content);
      state.closeNode();
    },
  },
}));

// How a caption shows in the field: in place above its table, with a hint while it is empty, which
// is all it says of itself, since a hint of Crepe's own may stand on it too.
export const tableCaptionView = $view(tableCaption.node, () => (initial) => {
  let node = initial;
  const dom = made('p', 'konzilo-table-caption');
  dom.setAttribute(TABLE_CAPTION_ATTRIBUTE, '');
  dom.dataset.hint = say('body.tableCaptionHint');
  const showEmpty = () => dom.classList.toggle('is-empty', node.content.size === 0);
  showEmpty();
  return {
    dom,
    contentDOM: dom,
    update(next) {
      if (next.type !== node.type) return false;
      node = next;
      showEmpty();
      return true;
    },
    ignoreMutation: ({ type }) => type === 'attributes',
  };
});

// Whether the selection is in a table's caption.
export const inTableCaption = ({ selection: { $from } }) => $from.parent.type.name === TABLE_CAPTION;

const TABLE_NOTE = 'table_note';
const TABLE_LINE_MARKS = 'link strong emphasis strike_through inlineCode konzilo_superscript konzilo_subscript';

// A table's note, such as the source of its figures: a block of its own directly under its table,
// as a caption is above it, and so at the top of a body. It takes the formats a caption takes. The
// field draws it as a figcaption, outside any figure, so that the site's rules for every figcaption
// reach it, as they reach it on the page, and the writer's root handler writes it with its table,
// in the figure that holds them (format.js).
export const tableNote = $nodeSchema(TABLE_NOTE, () => ({
  group: TOP_ONLY,
  content: 'text*',
  marks: TABLE_LINE_MARKS,
  defining: true,
  parseDOM: [{ tag: `figcaption[${TABLE_NOTE_ATTRIBUTE}]` }],
  toDOM: () => ['figcaption', { [TABLE_NOTE_ATTRIBUTE]: '' }, 0],
  parseMarkdown: {
    match: ({ type }) => type === 'tableNote',
    runner: (state, node, type) => {
      state.openNode(type);
      state.next(node.children);
      state.closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === TABLE_NOTE,
    runner: (state, node) => {
      state.openNode('tableNote');
      state.next(node.content);
      state.closeNode();
    },
  },
}));

// How a note shows in the field: in place under its table, with a hint while it is empty.
export const tableNoteView = $view(tableNote.node, () => (initial) => {
  let node = initial;
  const dom = made('figcaption', 'konzilo-table-note');
  dom.setAttribute(TABLE_NOTE_ATTRIBUTE, '');
  dom.dataset.hint = say('body.tableNoteHint');
  const showEmpty = () => dom.classList.toggle('is-empty', node.content.size === 0);
  showEmpty();
  return {
    dom,
    contentDOM: dom,
    update(next) {
      if (next.type !== node.type) return false;
      node = next;
      showEmpty();
      return true;
    },
    ignoreMutation: ({ type }) => type === 'attributes',
  };
});

// Whether the selection is in a table's note.
export const inTableNote = ({ selection: { $from } }) => $from.parent.type.name === TABLE_NOTE;

// The lines of its own a table has, its caption above it and its note under it.
const TABLE_LINES = new Set([TABLE_CAPTION, TABLE_NOTE]);

// Whether a table holds only text, with marks but a link's title, which the structured form can
// write in full: not a formula, a footnote's mark or raw HTML.
const holdsOnlyText = (table) => {
  let only = true;
  table.descendants((node) => {
    only &&= !node.isInline || (node.isText && !node.marks.some((mark) => mark.attrs.title));
    return only;
  });
  return only;
};

// Whether the table at `pos` has a caption above it, and whether the one ending at `end` has a
// note under it.
const captioned = (doc, pos) => doc.resolve(pos).nodeBefore?.type.name === TABLE_CAPTION;
const noted = (doc, end) => doc.resolve(end).nodeAfter?.type.name === TABLE_NOTE;
// Whether the table `node` at `pos` has a line of its own, a caption or a note, and so is
// written in the structured form.
const lined = (doc, pos, node) => captioned(doc, pos) || noted(doc, pos + node.nodeSize);

// Whether the selection is in a table with a caption above it or a note under it, whose cells take
// only text, since the structured form it is written in has no place for anything else.
export function inStructuredTable({ doc, selection: { $from } }) {
  for (let depth = $from.depth; depth > 0; depth -= 1) if ($from.node(depth).type.name === 'table') return lined(doc, $from.before(depth), $from.node(depth));
  return false;
}

// The tables with a caption above them or a note under them that hold more than text.
function linedHoldingMore(doc) {
  let count = 0;
  doc.descendants((node, pos) => {
    if (node.type.name === 'table' && lined(doc, pos, node) && !holdsOnlyText(node)) count += 1;
    return node.type.name === CONTAINER;
  });
  return count;
}

// A caption above the table the cursor is in, with the cursor in it, or the cursor in the one it
// has. A table that holds a formula takes none, since the structured form could not write it.
export const addTableCaption = $command('KonziloAddTableCaption', (ctx) => () => (state, dispatch) => {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if ($from.node(depth).type.name !== 'table') continue;
    if (depth !== 1 && $from.node(depth - 1).type.name !== CONTAINER) return false;
    const pos = $from.before(depth);
    if (captioned(state.doc, pos)) {
      dispatch?.(state.tr.setSelection(TextSelection.create(state.doc, pos - 1)).scrollIntoView());
      return true;
    }
    if (!holdsOnlyText($from.node(depth))) return false;
    if (dispatch) {
      const tr = state.tr.insert(pos, tableCaption.type(ctx).create());
      dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 1)).scrollIntoView());
    }
    return true;
  }
  return false;
});

// A note under the table the cursor is in, with the cursor in it, or the cursor in the one it has.
// A table that holds a formula takes none, since the structured form could not write it.
export const addTableNote = $command('KonziloAddTableNote', (ctx) => () => (state, dispatch) => {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if ($from.node(depth).type.name !== 'table') continue;
    if (depth !== 1 && $from.node(depth - 1).type.name !== CONTAINER) return false;
    const end = $from.after(depth);
    if (noted(state.doc, end)) {
      dispatch?.(state.tr.setSelection(TextSelection.create(state.doc, end + 1)).scrollIntoView());
      return true;
    }
    if (!holdsOnlyText($from.node(depth))) return false;
    if (dispatch) {
      const tr = state.tr.insert(end, tableNote.type(ctx).create());
      dispatch(tr.setSelection(TextSelection.create(tr.doc, end + 1)).scrollIntoView());
    }
    return true;
  }
  return false;
});

// The table at the top of the body, or right inside a container, that the selection is in and
// that holds only text, as { pos, node }, or null.
function tableAt({ selection: { $from } }) {
  const depth = blockDepth($from);
  if (depth === 0 || $from.node(depth).type.name !== 'table' || !holdsOnlyText($from.node(depth))) return null;
  return { pos: $from.before(depth), node: $from.node(depth) };
}

// A table's control that adds a line of its own, `command`, named `label`, at `pos`.
const lineControl = (ctx, pos, { name, label, command, side }) => Decoration.widget(pos, (view) => {
  const holder = made('div', `konzilo-table-${name}-add`);
  holder.contentEditable = 'false';
  const button = made('button', '', holder);
  button.type = 'button';
  button.textContent = say(label);
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', () => {
    view.focus();
    ctx.get(commandsCtx).call(command.key);
  });
  return holder;
}, { side, key: `table-${name}-add`, ignoreSelection: true, stopEvent: () => true });

// A caption and a note keep to their places. The table's own controls, a button above the table
// the cursor is in and one under it, add them. Nothing turns either into another kind of block, as
// the keys and the rules typed at a block's start would; and a caption with no table under it, or
// a note with none above it, becomes the paragraph it reads as. Nothing puts in a table with a
// caption or a note what its structured form cannot write, a pasted formula say, which would leave
// the line to be written as a paragraph beside a simple table.
export const tableLines = $prose((ctx) => new Plugin({
  key: new PluginKey('KONZILO_TABLE_LINES'),
  props: {
    decorations(state) {
      const table = tableAt(state);
      if (table === null) return null;
      const { pos, node } = table;
      const controls = [];
      if (!captioned(state.doc, pos)) controls.push(lineControl(ctx, pos, { name: 'caption', label: 'body.tableCaptionAdd', command: addTableCaption, side: -1 }));
      if (!noted(state.doc, pos + node.nodeSize)) controls.push(lineControl(ctx, pos + node.nodeSize, { name: 'note', label: 'body.tableNoteAdd', command: addTableNote, side: -1 }));
      return controls.length === 0 ? null : DecorationSet.create(state.doc, controls);
    },
  },
  filterTransaction: (tr, state) => !tr.steps.some((step, index) => {
    const name = step.gapFrom === undefined ? null : tr.docs[index].nodeAt(step.from)?.type.name;
    return TABLE_LINES.has(name) && step.slice.content.firstChild?.type.name !== name;
  })
    && (!tr.docChanged || linedHoldingMore(tr.doc) <= linedHoldingMore(state.doc)),
  appendTransaction(transactions, _, state) {
    if (!transactions.some(({ docChanged }) => docChanged)) return null;
    const stray = [];
    state.doc.descendants((node, pos) => {
      if (node.type.name === TABLE_CAPTION && state.doc.nodeAt(pos + node.nodeSize)?.type.name !== 'table') stray.push(pos);
      if (node.type.name === TABLE_NOTE && state.doc.resolve(pos).nodeBefore?.type.name !== 'table') stray.push(pos);
      return node.type.name === CONTAINER;
    });
    if (stray.length === 0) return null;
    const tr = state.tr;
    for (const pos of stray) tr.setNodeMarkup(pos, state.schema.nodes.paragraph);
    return tr;
  },
}));

// A quote's attribution: its last block, in raw `<cite>`, without a line break. Its attribute
// has no default, or Enter in a quote would take a citation for the next block.
const CITED = { cited: true };

export const citation = $nodeSchema('konzilo_citation', () => ({
  content: 'inline*',
  defining: true,
  attrs: { cited: { validate: 'boolean' } },
  parseDOM: [{ tag: 'cite[data-konzilo-citation]', attrs: CITED }, { tag: 'blockquote > cite', attrs: CITED }],
  toDOM: () => ['cite', { 'data-konzilo-citation': '' }, 0],
  parseMarkdown: {
    match: ({ type }) => type === 'konziloCitation',
    runner: (state, node, type) => {
      state.openNode(type, CITED);
      state.next(node.children);
      state.closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'konzilo_citation',
    runner: (state, node) => {
      if (node.content.size === 0) return;
      state.openNode('paragraph');
      state.addNode('html', undefined, '<cite>');
      state.next(node.content);
      state.addNode('html', undefined, '</cite>');
      state.closeNode();
    },
  },
}));

export const quoteWithCitation = blockquoteSchema.extendSchema((prev) => (ctx) => ({
  ...prev(ctx),
  content: 'block+ konzilo_citation?',
}));

// A heading has levels 2 to 6 and an anchor. A pasted `<h1>` is reduced to level 2, and a
// heading keeps no id of Milkdown's, which could collide with the editor's own page.
export const headingWithAnchor = headingSchema.extendSchema((prev) => (ctx) => {
  const base = prev(ctx);
  return {
    ...base,
    attrs: { ...base.attrs, level: { default: 2, validate: 'number' }, anchor: { default: '', validate: 'string' } },
    parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({
      tag: `h${level}`,
      getAttrs: (dom) => ({ level: Math.max(level, 2), anchor: dom.dataset?.anchor ?? '' }),
    })),
    toDOM: (node) => [`h${node.attrs.level}`, node.attrs.anchor ? { 'data-anchor': node.attrs.anchor } : {}, 0],
    parseMarkdown: {
      match: base.parseMarkdown.match,
      runner: (state, node, type) => {
        state.openNode(type, { level: node.depth, anchor: node.anchor ?? '' });
        state.next(node.children);
        state.closeNode();
      },
    },
    toMarkdown: {
      match: base.toMarkdown.match,
      runner: (state, node) => {
        state.openNode('heading', undefined, { depth: node.attrs.level });
        if (node.attrs.anchor) state.addNode('html', undefined, `<a id="${node.attrs.anchor}"></a>`);
        state.next(node.content);
        state.closeNode();
      },
    },
  };
});

// Typing `## ` makes a heading at level 2 to 6; `# ` stays what it is, text.
export const headingInputRule = $inputRule((ctx) => new InputRule(/^(#{2,6})\s$/, (state, match, start, end) => {
  const $start = state.doc.resolve(start);
  const type = headingSchema.type(ctx);
  if (CAPTIONS.has($start.parent.type.name) || TABLE_LINES.has($start.parent.type.name) || !$start.node(-1).canReplaceWith($start.index(-1), $start.indexAfter(-1), type)) return null;
  return state.tr.delete(start, end).setBlockType(start, start, type, { level: match[1].length });
}));

// The order marks nest in when they are written, outermost first: a link stays one link
// whatever formats its text holds, and a run stays open across what lies within it. Code,
// at Milkdown's own 100, is innermost.
const withPriority = (schema, priority) => schema.extendSchema((prev) => (ctx) => ({ ...prev(ctx), priority }));

// A link holds `target` and `rel` as well as its address, so that one with either is written as
// the raw `<a>` the format gives (format.js) and edited as any link (link-options.js). A link
// copied within the field keeps them; one from outside loses them (paste.js).
const LINK_VALUES = rules.inline.a.values;
const linkWithAttributes = linkSchema.extendSchema((prev) => (ctx) => {
  const base = prev(ctx);
  return {
    ...base,
    priority: 10,
    attrs: { ...base.attrs, target: { default: null }, rel: { default: null } },
    parseDOM: base.parseDOM.map((rule) => ({
      ...rule,
      getAttrs: (dom) => {
        const attrs = rule.getAttrs(dom);
        if (!attrs) return attrs;
        const target = dom.getAttribute('target');
        const words = (dom.getAttribute('rel') ?? '').split(/\s+/).filter((word) => LINK_VALUES.rel.words.includes(word));
        return { ...attrs, target: LINK_VALUES.target.values.includes(target) ? target : null, rel: words.length > 0 ? [...new Set(words)].join(' ') : null };
      },
    })),
    parseMarkdown: {
      match: (node) => node.type === 'link',
      runner: (state, node, markType) => {
        state.openMark(markType, { href: node.url, title: node.title ?? null, target: node.target ?? null, rel: node.rel ?? null });
        state.next(node.children);
        state.closeMark(markType);
      },
    },
    toMarkdown: {
      match: (mark) => mark.type.name === 'link',
      runner: (state, mark) => {
        const { href, title, target, rel } = mark.attrs;
        if (target === null && rel === null) state.withMark(mark, 'link', undefined, { title, url: href });
        else state.withMark(mark, RAW_LINK_NODE, undefined, { url: href, target, rel });
      },
    },
  };
});

export const markOrder = [
  linkWithAttributes,
  withPriority(strongSchema, 40),
  withPriority(emphasisSchema, 50),
  withPriority(strikethroughSchema, 60),
];

const markOf = (name, tag, markdown) => $markSchema(name, () => ({
  priority: 20,
  parseDOM: [{ tag, getAttrs: (dom) => (dom.dataset?.type ? false : null) }],
  toDOM: () => [tag, 0],
  parseMarkdown: {
    match: ({ type }) => type === markdown,
    runner: (state, node, type) => {
      state.openMark(type);
      state.next(node.children);
      state.closeMark(type);
    },
  },
  toMarkdown: {
    match: (mark) => mark.type.name === name,
    runner: (state, mark) => {
      state.withMark(mark, markdown);
    },
  },
}));

export const superscript = markOf('konzilo_superscript', 'sup', 'superscript');
export const subscript = markOf('konzilo_subscript', 'sub', 'subscript');

export const toggleSuperscript = $command('KonziloToggleSuperscript', (ctx) => () => toggleMark(superscript.type(ctx)));
export const toggleSubscript = $command('KonziloToggleSubscript', (ctx) => () => toggleMark(subscript.type(ctx)));

// A citation, from the paragraph that is its quote's last block, and back.
export const toggleCitation = $command('KonziloToggleCitation', (ctx) => () => (state, dispatch, view) => {
  const { $from } = state.selection;
  if ($from.depth < 2 || $from.node(-1).type.name !== 'blockquote') return false;
  const { paragraph } = state.schema.nodes;
  if ($from.parent.type === citation.type(ctx)) return setBlockType(paragraph)(state, dispatch, view);
  if ($from.parent.type !== paragraph) return false;
  return setBlockType(citation.type(ctx), CITED)(state, dispatch, view);
});

// A pos's ancestors hold none of these where a mark may stand: never in a heading, a
// link's text, a table, a citation or another footnote's text.
const NO_MARK_IN = new Set(['heading', 'table', TABLE_CAPTION, TABLE_NOTE, 'konzilo_citation', 'footnote_definition', 'code_block', LABELLED_LEAF, ...CAPTIONS]);

export function canMarkFootnote({ selection: { $from } }) {
  for (let depth = $from.depth; depth > 0; depth -= 1) if (NO_MARK_IN.has($from.node(depth).type.name)) return false;
  return true;
}

// A footnote: its mark at the cursor, its text in a block at the end, where the cursor goes.
export const insertFootnote = $command('KonziloInsertFootnote', () => () => (state, dispatch) => {
  if (!canMarkFootnote(state)) return false;
  if (!dispatch) return true;
  const { footnote_reference: mark, footnote_definition: definition, paragraph } = state.schema.nodes;
  let most = 0;
  state.doc.descendants((node) => {
    if (node.type === mark || node.type === definition) most = Math.max(most, Number(node.attrs.label) || 0);
  });
  const label = String(most + 1);
  const tr = state.tr.insert(state.selection.to, mark.create({ label }));
  const end = tr.doc.content.size;
  tr.insert(end, definition.create({ label }, paragraph.create()));
  tr.setSelection(TextSelection.create(tr.doc, end + 2)).scrollIntoView();
  dispatch(tr);
  return true;
});

// A footnote whose mark goes takes its text along, so that marks and texts stay in step.
export const footnotesInStep = $prose(() => new Plugin({
  key: new PluginKey('KONZILO_FOOTNOTES'),
  appendTransaction(transactions, before, state) {
    if (!transactions.some((tr) => tr.docChanged)) return null;
    const marksIn = (doc) => {
      const labels = new Set();
      doc.descendants((node) => {
        if (node.type.name === 'footnote_reference') labels.add(node.attrs.label);
      });
      return labels;
    };
    const [was, is] = [marksIn(before.doc), marksIn(state.doc)];
    const gone = [...was].filter((label) => !is.has(label));
    if (gone.length === 0) return null;
    const ranges = [];
    state.doc.descendants((node, pos) => {
      if (node.type.name === 'footnote_definition' && gone.includes(node.attrs.label)) ranges.push([pos, pos + node.nodeSize]);
      return node.isBlock && node.type.name !== 'footnote_definition';
    });
    if (ranges.length === 0) return null;
    const tr = state.tr;
    for (const [from, to] of ranges.reverse()) tr.delete(from, to);
    return tr;
  },
}));

// The level 1 heading is not on offer, whichever way a change would make one.
export const noLevelOne = $prose(() => new Plugin({
  key: new PluginKey('KONZILO_NO_LEVEL_ONE'),
  filterTransaction(tr) {
    if (!tr.docChanged) return true;
    return !tr.steps.some((step) => {
      let found = false;
      step.slice?.content.descendants((node) => {
        found ||= node.type.name === 'heading' && node.attrs.level === 1;
      });
      return found;
    });
  },
}));

const atStartOf = (state, name) => {
  const { empty, $from } = state.selection;
  return empty && $from.parentOffset === 0 && $from.parent.type.name === name;
};

export const fieldKeys = $prose((ctx) => keymap({
  // A non-breaking space, as the character. A Mac's Option-Space types one itself.
  'Mod-Shift-Space': (state, dispatch) => {
    dispatch?.(state.tr.insertText(NON_BREAKING).scrollIntoView());
    return true;
  },
  // A heading goes back to a paragraph, not to the level above, which would end at level 1. A
  // citation does too, or the browser would merge it upward and leave its italics as a mark.
  Backspace: (state, dispatch, view) => (atStartOf(state, 'heading') || atStartOf(state, 'konzilo_citation') ? setBlockType(state.schema.nodes.paragraph)(state, dispatch, view) : false),
  // A citation is its quote's last block, and a caption or a note is one line, so Enter leaves
  // them: for the next caption in a gallery, for a table's first cell, and otherwise for a new
  // block after what holds them, or after a table's note.
  Enter: (state, dispatch) => {
    const { $from } = state.selection;
    const { name } = $from.parent.type;
    // A table's caption goes on to its table's first cell.
    if (name === TABLE_CAPTION) {
      const after = $from.after();
      if (dispatch && state.doc.nodeAt(after)?.type.name === 'table') dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(after + 1))).scrollIntoView());
      return true;
    }
    if (name === TABLE_NOTE) {
      const after = $from.after();
      if (dispatch) {
        const tr = state.tr.insert(after, state.schema.nodes.paragraph.create());
        dispatch(tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView());
      }
      return true;
    }
    if (name !== 'konzilo_citation' && !CAPTIONS.has(name)) return false;
    if (name === IMAGE && $from.node(-1).type.name === GALLERY) {
      dispatch?.(state.tr.setSelection(TextSelection.create(state.doc, $from.after() + 1)).scrollIntoView());
      return true;
    }
    const after = name === IMAGE ? $from.after() : $from.after(-1);
    if (dispatch) {
      const tr = state.tr.insert(after, state.schema.nodes.paragraph.create());
      dispatch(tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView());
    }
    return true;
  },
  // A caption or a note is one line, and a line break would carry what follows out of a gallery.
  'Shift-Enter': (state) => inImageCaption(state) || inTableCaption(state) || inTableNote(state),
  'Mod-Alt-f': () => ctx.get(commandsCtx).call(insertFootnote.key),
}));

function anchorControl(view, getPos, anchor) {
  const holder = document.createElement('span');
  holder.className = 'konzilo-anchor';
  holder.contentEditable = 'false';
  const badge = document.createElement('button');
  badge.type = 'button';
  badge.className = anchor ? 'konzilo-anchor-badge has-anchor' : 'konzilo-anchor-badge';
  badge.textContent = anchor ? `#${anchor}` : '#';
  badge.title = say('body.anchorAdd');
  badge.setAttribute('aria-label', say('body.anchorAdd'));
  holder.append(badge);
  badge.addEventListener('mousedown', (event) => event.preventDefault());
  badge.addEventListener('click', () => {
    const input = document.createElement('input');
    input.className = 'konzilo-anchor-input';
    input.value = anchor;
    input.placeholder = say('body.anchorHint');
    input.setAttribute('aria-label', say('body.anchorHint'));
    badge.replaceWith(input);
    input.focus();
    // Taking the input away blurs it, so its end comes once.
    let ended = false;
    const end = (save) => {
      if (ended) return;
      ended = true;
      const { value } = input;
      input.replaceWith(badge);
      if (save && ANCHOR.test(value) && value !== anchor) {
        const pos = getPos() - 1;
        const node = view.state.doc.nodeAt(pos);
        if (node?.type.name === 'heading') view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, anchor: value }));
      }
      view.focus();
    };
    input.addEventListener('input', () => input.setCustomValidity(''));
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Enter' && !ANCHOR.test(input.value)) {
        input.setCustomValidity(say('body.anchorHint'));
        input.reportValidity();
        return;
      }
      end(event.key === 'Enter');
    });
    input.addEventListener('blur', () => end(true));
  });
  return holder;
}

function marksOf(doc, withAnchors) {
  const found = [];
  doc.descendants((node, pos) => {
    if (withAnchors && node.type.name === 'heading') {
      const { anchor } = node.attrs;
      found.push(Decoration.widget(pos + 1, (view, getPos) => anchorControl(view, getPos, anchor), {
        side: -1,
        ignoreSelection: true,
        stopEvent: () => true,
        key: `anchor-${anchor}`,
      }));
    }
    if (node.isText && node.text.includes(NON_BREAKING)) {
      for (const { index } of node.text.matchAll(/ /g)) found.push(Decoration.inline(pos + index, pos + index + 1, { class: 'konzilo-nbsp' }));
    }
    return !node.isText;
  });
  return DecorationSet.create(doc, found);
}

// A heading's anchor as a badge, and each non-breaking space made visible.
export const fieldMarks = (withAnchors) => $prose(() => {
  const key = new PluginKey('KONZILO_MARKS');
  return new Plugin({
    key,
    state: {
      init: (_, { doc }) => marksOf(doc, withAnchors),
      apply: (tr, old) => (tr.docChanged ? marksOf(tr.doc, withAnchors) : old),
    },
    props: { decorations: (state) => key.getState(state) },
  });
});

// Each real change to the document, for the field to write it.
export const onDocumentChange = (changed) => $prose(() => new Plugin({
  key: new PluginKey('KONZILO_CHANGES'),
  view: () => ({
    update(view, before) {
      if (!view.state.doc.eq(before.doc)) changed();
    },
  }),
}));
