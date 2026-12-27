// The field's reading and writing of the content format: what Milkdown's remark takes from
// a value before it becomes a document, and how a document is written back. Exact bytes
// are the intake's (ADR 0027), so the writer's duty is the meaning, as Sätteri reads it,
// and the field opens as Markdown where it cannot keep that (see `open` in field.js).

import { attributeList, containerText, decodedReferences, DIRECTIVE_NAME, formulaText, htmlAttributeValue, imageTitleIn, isImageTitle, linkAddress, splitAutolinks, writtenAsBlock } from '../../format/body.js';
import { embedOf } from '../../format/embeds.js';
import rules from '../../format/rules.json' with { type: 'json' };
import { colonsAt, componentIn } from './component-attributes.js';
import { siteComponents } from './components.js';
import { heldTable, holdsText, structuredTable } from './table-lines.js';
import { formOf, isObjection } from './forms.js';
import { listSettings } from './post-list.js';

// The mdast type a container of the site's own is read as and written under, its `head` what
// stands after its fence.
export const CONTAINER_TYPE = 'konziloContainer';

// A directive's opening: its fence, then its name.
const DIRECTIVE_HEAD = new RegExp(`^(:{2,})(${DIRECTIVE_NAME.source})`, 'u');
const ANCHOR_OPEN = /^<a id="([^"]*)">$/;
const INLINE_PAIRS = {
  '<sup>': ['</sup>', 'superscript'],
  '<sub>': ['</sub>', 'subscript'],
  '<strong>': ['</strong>', 'strong'],
  '<em>': ['</em>', 'emphasis'],
  '<del>': ['</del>', 'delete'],
};

// The directives the site knows: the core's, and its own components.
const isDirective = (name) => Object.values(rules.elements).some((rule) => rule.directive?.name === name) || Object.hasOwn(siteComponents(), name);

const offsets = (node) => [node.position?.start?.offset, node.position?.end?.offset];
const sliceOf = (node, source) => {
  const [start, end] = offsets(node);
  return start === undefined || end === undefined ? null : source.slice(start, end);
};

// What the type's elements call each node the parser meets at the top level.
const ELEMENT_OF = { heading: 'heading', list: 'list', blockquote: 'quote', code: 'code', math: 'block-math', table: 'table', footnoteDefinition: 'footnotes' };

// A paragraph that is a `$$…$$` alone (writtenAsBlock()), the intake's block formula, as the field holds one.
const asBlockFormula = (node, source) => (node.type === 'paragraph' && node.children?.length === 1 && writtenAsBlock(node.children[0], source) ? { type: 'math', value: node.children[0].value, position: node.position } : null);

// Whether a node holds a formula the field has no place for: a block formula below the top, or a
// `$$…$$` in text.
const holdsStrayFormula = (node, source) => (node.children ?? []).some((child) => child.type === 'math' || writtenAsBlock(child, source) || holdsStrayFormula(child, source));

const isLoneHtml = (node) => node.children?.length === 1 && node.children[0].type === 'html';

// A lone address is an embed by what the source holds: `[address](address)` is a link.
function isLoneAddress(node, source) {
  if (node.children?.length !== 1) return false;
  const [link] = node.children;
  if (link.type !== 'link' || link.children?.length !== 1 || link.children[0].value !== link.url) return false;
  return !source.slice(...offsets(node)).startsWith('[');
}

// A leaf or container directive a paragraph starts, as remark sees it: a text whose source
// begins it. A bare leaf the rule data does not register reads as the text it was written as.
function directiveStart(node, source) {
  if (node.type !== 'paragraph') return null;
  const head = DIRECTIVE_HEAD.exec(sliceOf(node, source) ?? '');
  if (head === null) return null;
  if (head[1].length > 2) return 'container';
  const after = head.input[head[0].length];
  return isDirective(head[2]) || after === '{' || after === '[' ? 'leaf' : null;
}

// What a caption may hold, as a reader's tree has it: raw pairs of what it takes are folded
// later, and an empty comment is what keeps text from reading as a link.
const CAPTION_TAGS = new Set(['<sup>', '</sup>', '<sub>', '</sub>', '<strong>', '</strong>', '<em>', '</em>']);
const COMMENT = /^<!--[\s\S]*-->$/;

const inCaption = (node) => {
  if (node.type === 'text' || node.type === 'inlineCode') return true;
  if (node.type === 'html') return CAPTION_TAGS.has(node.value) || COMMENT.test(node.value);
  return (node.type === 'strong' || node.type === 'emphasis') && node.children.every(inCaption);
};

// An image's title is its display width and its focal point, or something the site cannot
// publish, which the field leaves as it stands.
const canHold = (image) => isImageTitle(image.title) && !(image.alt ?? '').includes('\n');
const imageOf = (image, caption = []) => {
  const title = imageTitleIn(image.title);
  return { type: 'konziloImage', src: image.url, alt: image.alt ?? '', width: title?.width ?? null, focalPoint: title?.focalPoint ?? null, children: caption };
};

// A paragraph as the image the editor holds, or null where it is no image the site can show as
// one, which stays as it stands and has the check's word at Save.
function asImage({ children }) {
  const [image, lineBreak, ...caption] = children;
  if (image.type !== 'image' || !canHold(image)) return null;
  if (children.length === 1) return imageOf(image);
  if (lineBreak.type !== 'break' || lineBreak.data?.isInline || caption.length === 0 || !caption.every(inCaption)) return null;
  return imageOf(image, caption);
}

// A paragraph's lines, as the intake finds them: a soft line break is an inline `break` here,
// since Milkdown's own plugin has taken it out of the text.
function linesOf(children) {
  const lines = [{ after: null, nodes: [] }];
  for (const node of children) {
    if (node.type === 'break') lines.push({ after: node.data?.isInline ? 'soft' : 'hard', nodes: [] });
    else lines.at(-1).nodes.push(node);
  }
  return lines;
}

// A paragraph as the gallery the editor holds, with the caption of each image and its own, or
// null, as for an image. Each line is an image, its caption after a line break, or last the
// gallery's own caption.
function asGallery({ children }) {
  const images = [];
  let own = null;
  for (const { after, nodes } of linesOf(children)) {
    const image = nodes.length === 1 && nodes[0].type === 'image' ? nodes[0] : null;
    if (nodes.length === 0 || own !== null || (image !== null && !canHold(image))) return null;
    if (image === null && !nodes.every(inCaption)) return null;
    if (after === 'hard') {
      if (image !== null || images.length === 0 || images.at(-1).children.length > 0) return null;
      images.at(-1).children = nodes;
    } else if (image !== null) images.push(imageOf(image));
    else if (images.length > 1) own = nodes;
    else return null;
  }
  if (images.length < 2) return null;
  return { type: 'konziloGallery', children: [...images, { type: 'konziloGalleryCaption', children: own ?? [] }] };
}

// A lone address as the embed the editor holds, as it was written, or null where the site takes
// no such address, which stays as it stands and has the check's word at Save.
function asEmbed(node, source) {
  const { url: address } = node.children[0];
  return embedOf(address, rules).reason ? null : { type: 'konziloEmbed', address, value: sliceOf(node, source) };
}

// A post list alone on its line as the list the editor holds, as it was written, or null for one
// its dialog could not hold, which stays as it stands and has the check's word at Save.
function asPostList(node, source) {
  const value = sliceOf(node, source);
  return value !== null && listSettings(value) !== null ? { type: 'konziloPostList', value } : null;
}

// The inline nodes a leaf's label holds, from its paragraph's, the label standing from `start` to
// `end` in the source, or null where a node crosses its edge other than as text whose own
// characters, outside the label, are the source's.
function labelChildren(children, source, start, end) {
  const out = [];
  for (const child of children) {
    const [from, to] = offsets(child);
    if (from === undefined || to === undefined) return null;
    if (to <= start || from >= end) {
      if (child.type !== 'text') return null;
      continue;
    }
    if (from >= start && to <= end) {
      out.push(child);
      continue;
    }
    if (child.type !== 'text') return null;
    const before = from < start ? source.slice(from, start) : '';
    const after = to > end ? source.slice(end, to) : '';
    if (!child.value.startsWith(before) || !child.value.endsWith(after) || before.length + after.length > child.value.length) return null;
    const value = child.value.slice(before.length, child.value.length - after.length);
    if (value !== '') out.push({ ...child, value, position: undefined });
  }
  return out;
}

// The component of the site's own of `form` whose directive a line opens, a leaf's or a container's
// opening fence, where the type takes it, with what the line holds as componentIn() reads it, or
// null where it is none the type takes or the field can hold, which stays a kept block and has the
// check's word at Save.
function componentAt(line, form, policy) {
  const name = DIRECTIVE_HEAD.exec(line)?.[2];
  const component = name && Object.hasOwn(siteComponents(), name) ? siteComponents()[name] : null;
  if (line.includes('\n') || !component || component.form !== form || !policy.takes(component.element)) return null;
  const read = componentIn(line, component);
  return read === null ? null : { name, ...read };
}

// A paragraph as a leaf of the site's own the editor holds, or null.
function asLeaf(node, source, policy) {
  const leaf = componentAt(sliceOf(node, source) ?? '', 'leaf', policy);
  if (leaf === null) return null;
  const { name, attributes, label } = leaf;
  if (siteComponents()[name].body !== 'text') return { type: 'konziloLeaf', name, attributes };
  const [start] = offsets(node);
  const children = labelChildren(node.children ?? [], source, start + label.start, start + label.end);
  return children === null ? null : { type: 'konziloLabelledLeaf', name, attributes, children };
}

// A directive's paragraph as the form the editor holds, or null where it is none in the exact form,
// or one the site does not declare, which stays as it stands and has the check's word at Save.
function asForm(node, source, policy) {
  const text = sliceOf(node, source);
  const form = text === null ? null : formOf(text, policy);
  return form === null ? null : { type: 'konziloForm', ...form, value: text };
}

// A directive's paragraph as the right to object the editor holds, or null where it is none in the
// exact form.
const asObjection = (node, source) => (isObjection(sliceOf(node, source)) ? { type: 'konziloObjection' } : null);

// A paragraph as a leaf of the site's own, where it opens one.
const asLeafOpened = (node, source, policy) => (directiveStart(node, source) === 'leaf' ? asLeaf(node, source, policy) : null);

// A structured table with a caption or a note, as the caption, the table and the note the field
// holds, or null.
const asHeldTable = (node, source) => heldTable(sliceOf(node, source) ?? '');

// The readers of what keptAs() keeps as source, by why it keeps it, which the field may hold as
// its own instead: each by the element it reads, tried in turn where the field holds that element,
// the first to read a node holding it. A leaf of the site's own goes by its component's element.
const READERS = {
  image: [['image', asImage], ['gallery', asGallery]],
  embed: [['embed', asEmbed]],
  directive: [['form', asForm], ['consent-objection', asObjection], ['post-list', asPostList], [null, asLeafOpened]],
  html: [['table', asHeldTable]],
};

// What the field holds of a node kept as `kind`: a node of its own, or several, or null.
function heldAs(kind, node, source, policy) {
  for (const [element, read] of READERS[kind] ?? []) {
    if (element !== null && !policy.holds(element)) continue;
    const held = read(node, source, policy);
    if (held !== null) return held;
  }
  return null;
}

// A paragraph that is no more than a fence of colons, as the number of them, or null.
const fenceOf = (node, source) => (node.type === 'paragraph' ? /^(:{3,})[ \t]*$/.exec(sliceOf(node, source) ?? '')?.[1].length ?? null : null);

// Whether a paragraph is a whole container with nothing in it: its opening fence, and on the next
// line its closing one, as the format writes an empty container.
function isEmptyContainer(node, source) {
  const [opening, closing, ...rest] = (sliceOf(node, source) ?? '').split('\n');
  return rest.length === 0 && closing !== undefined && /^:{3,}[ \t]*$/.test(closing) && colonsAt(closing) >= colonsAt(opening);
}

// The index of the sibling that closes the container whose opening fence is at `index`, or -1: the
// first fence alone as long as its opening one or longer, past those of the containers inside it.
function closingOf(children, index, source) {
  const open = [colonsAt(sliceOf(children[index], source))];
  for (let at = index + 1; at < children.length; at += 1) {
    const fence = fenceOf(children[at], source);
    if (fence !== null && fence >= open.at(-1)) {
      open.pop();
      if (open.length === 0) return at;
    } else if (fence === null && directiveStart(children[at], source) === 'container' && !isEmptyContainer(children[at], source)) open.push(colonsAt(sliceOf(children[at], source)));
  }
  return -1;
}

// A container of the site's own the editor holds, from its opening fence at `index` to its
// closing one, which the reader has as paragraphs around the blocks between them, or as one
// paragraph of the two fences where it holds nothing: { node, close }, `close` the index of its
// closing fence, or null where it is none the type takes or the field can hold, which stays a kept
// block whole and has the check's word at Save. Its blocks are read as the body's are, so that one
// the field cannot hold stays a kept block of its own inside it.
function asContainer(children, index, source, policy) {
  const text = sliceOf(children[index], source) ?? '';
  const empty = isEmptyContainer(children[index], source);
  const opening = componentAt(empty ? text.split('\n')[0] : text, 'container', policy);
  const close = opening === null ? -1 : empty ? index : closingOf(children, index, source);
  if (close === -1) return null;
  const blocks = empty ? [] : keepLaterElements(children.slice(index + 1, close), source, policy);
  return { node: { type: CONTAINER_TYPE, name: opening.name, attributes: opening.attributes, children: blocks }, close };
}

const holdsImage = (node) => node.type === 'image' || (node.children ?? []).some(holdsImage);

// Why a top-level node is kept as source, or null: it is a later element, or one its type
// does not take, and the field has no form of it yet.
function keptAs(node, source, policy) {
  if (node.type === 'heading' && node.depth === 1) return 'other';
  if (holdsStrayFormula(node, source)) return 'other';
  if (node.type === 'thematicBreak') return 'other';
  if (node.type === 'html') return 'html';
  if (node.type === 'definition') return 'other';
  // A list of pictures, such as logos, which the editor has no form of in a list's item.
  if (node.type === 'list' && holdsImage(node)) return 'list';
  if (node.type !== 'paragraph') return ELEMENT_OF[node.type] && !policy.takes(ELEMENT_OF[node.type]) ? 'other' : null;
  if (isLoneHtml(node)) return 'html';
  if (node.children?.some((child) => child.type === 'image')) return 'image';
  if (isLoneAddress(node, source)) return 'embed';
  if (directiveStart(node, source)) return 'directive';
  return null;
}

// A top-level list, or a container's, with each later element swapped for a block holding its own
// bytes. A container directive the field cannot hold takes everything to its closing fence.
function keepLaterElements(children, source, policy) {
  const out = [];
  for (let index = 0; index < children.length; index += 1) {
    const node = asBlockFormula(children[index], source) ?? children[index];
    const kind = keptAs(node, source, policy);
    if (kind === null) {
      out.push(node);
      continue;
    }
    const container = kind === 'directive' && directiveStart(node, source) === 'container' ? asContainer(children, index, source, policy) : null;
    if (container !== null) {
      out.push(container.node);
      index = container.close;
      continue;
    }
    const held = heldAs(kind, node, source, policy);
    if (held !== null) {
      out.push(...[held].flat());
      continue;
    }
    const [start] = offsets(node);
    let end = offsets(node)[1];
    if (directiveStart(node, source) === 'container') {
      const rest = source.slice(start);
      // Its closing fence is as long as its opening one: a shorter one closes a container inside.
      const fence = colonsAt(rest);
      const closing = new RegExp(`^ {0,3}:{${fence},}[ \\t]*$`, 'm').exec(rest);
      end = closing === null ? source.length : start + closing.index + closing[0].length;
      while (index + 1 < children.length && offsets(children[index + 1])[0] < end) index += 1;
    }
    out.push({ type: 'konziloKept', kind, value: source.slice(start, end) });
  }
  return out;
}

const RAW_LINK_OPEN = /^<a(\s[^>]*)>$/i;
const RAW_LINK_KNOWN = new Set(rules.inline.a.attributes);

// A raw link's opening tag as the link it is, `{ url, target, rel }`, or null where it is none the
// field can hold: an attribute the format does not give a link, one given twice or with no value,
// or a character reference by a name the field does not know, so that its link stays as its tags.
// In a pipe table's cell the reader keeps the backslash of `\|` inside raw HTML.
function rawLinkOf(value, cell) {
  const tag = RAW_LINK_OPEN.exec(value);
  const list = tag && attributeList(tag[1]);
  if (!list) return null;
  const found = {};
  for (const { name: written, value: raw } of list) {
    const name = written.toLowerCase();
    if (raw === null || !RAW_LINK_KNOWN.has(name) || Object.hasOwn(found, name)) return null;
    found[name] = decodedReferences(cell ? raw.replaceAll('\\|', '|') : raw);
    if (found[name] === null) return null;
  }
  return found.href === undefined ? null : { url: found.href, target: found.target ?? null, rel: found.rel ?? null };
}

const holdsLink = (nodes) => nodes.some((node) => node.type === 'link' || (node.type === 'html' && /^<a[\s>]/i.test(node.value)) || holdsLink(node.children ?? []));

// Raw pairs of the format's own inline elements as the marks they are, and a raw link with text
// as the link it is, with its `target` and `rel`.
function foldInline(node, cell = false) {
  if (!node.children) return;
  const inCell = cell || node.type === 'tableCell';
  for (const child of node.children) foldInline(child, inCell);
  const out = [];
  const { children } = node;
  for (let index = 0; index < children.length; index += 1) {
    const child = children[index];
    const folded = child.type === 'html' ? foldedAt(children, index, inCell) : null;
    if (folded === null) {
      out.push(child);
      continue;
    }
    foldInline(folded.node, inCell);
    if (folded.node.children.length > 0) out.push(folded.node);
    index = folded.close;
  }
  node.children = out;
}

// The mark a raw opening tag at `index` begins, up to its closing tag, or null.
function foldedAt(children, index, cell) {
  const { value } = children[index];
  const pair = INLINE_PAIRS[value];
  if (pair) {
    const close = closingIndex(children, index, (one) => one === value, pair[0]);
    return close === -1 ? null : { close, node: { type: pair[1], children: children.slice(index + 1, close) } };
  }
  const link = rawLinkOf(value, cell);
  if (link === null) return null;
  const close = closingIndex(children, index, (one) => RAW_LINK_OPEN.test(one), '</a>');
  const inner = close === -1 ? [] : children.slice(index + 1, close);
  if (inner.length === 0 || holdsLink(inner)) return null;
  return { close, node: { type: 'link', url: link.url, title: null, target: link.target, rel: link.rel, children: inner } };
}

function closingIndex(children, from, opens, close) {
  let depth = 0;
  for (let index = from; index < children.length; index += 1) {
    const { type, value } = children[index];
    if (type !== 'html') continue;
    if (opens(value)) depth += 1;
    if (value === close && (depth -= 1) === 0) return index;
  }
  return -1;
}

// A heading's anchor, which the field shows as a badge: the empty raw `<a>` before its text.
function liftAnchors(node) {
  if (node.type === 'heading' && node.children?.[0]?.type === 'html' && node.children[1]?.value === '</a>') {
    const match = ANCHOR_OPEN.exec(node.children[0].value);
    if (match) {
      node.anchor = match[1];
      node.children = node.children.slice(2);
    }
  }
  for (const child of node.children ?? []) liftAnchors(child);
}

// A quote's citation: its last paragraph, wrapped whole in raw `<cite>`.
function liftCitations(node) {
  for (const child of node.children ?? []) liftCitations(child);
  if (node.type !== 'blockquote' || node.children.length < 2) return;
  const last = node.children.at(-1);
  if (last.type !== 'paragraph' || last.children?.length < 2) return;
  const [open, close] = [last.children[0], last.children.at(-1)];
  if (open.type === 'html' && open.value === '<cite>' && close.type === 'html' && close.value === '</cite>') {
    node.children[node.children.length - 1] = { type: 'konziloCitation', children: last.children.slice(1, -1) };
  }
}

// What pasted Markdown is reduced to, in place of what a value keeps as source: a pasted
// element the field does not admit is reduced or dropped.
function reducePasted(children, policy) {
  const out = [];
  for (const node of children) {
    if (node.type === 'heading' && node.depth === 1) out.push({ ...node, depth: 2 });
    else if (node.type === 'paragraph' && node.children?.some((child) => child.type === 'image')) {
      const rest = node.children.filter((child) => child.type !== 'image');
      if (rest.length > 0) out.push({ ...node, children: rest });
    } else if (node.type === 'thematicBreak' || node.type === 'html' || node.type === 'definition' || (node.type === 'paragraph' && isLoneHtml(node))) continue;
    else if (ELEMENT_OF[node.type] && !policy.takes(ELEMENT_OF[node.type])) out.push(...plainBlocks(node));
    else out.push(node);
  }
  return out;
}

const plainBlocks = (node) => {
  if (node.type === 'code') return [{ type: 'paragraph', children: [{ type: 'text', value: node.value }] }];
  if (node.type === 'heading') return [{ type: 'paragraph', children: node.children }];
  if (node.type === 'paragraph') return [node];
  if (node.type === 'tableCell') return [{ type: 'paragraph', children: node.children }];
  return (node.children ?? []).flatMap(plainBlocks);
};

// The transform of a value, or of a paste, after Milkdown's own plugins. `policy`: whether the type
// takes an element, `takes(element)`, and whether the field holds it as a block of its own,
// `holds(element)`; whether a paste is being read, `pasting`; and the site's forms, `forms` and
// `editable`, as formOf() takes them.
export const readFormat = (policy) => () => (tree, file) => {
  const source = String(file);
  tree.children = policy.pasting ? reducePasted(tree.children, policy) : keepLaterElements(tree.children, source, policy);
  liftAnchors(tree);
  liftCitations(tree);
  foldInline(tree);
};

const ALNUM = /[\p{L}\p{N}]/u;
const PUNCTUATION = /[\p{P}\p{S}]/u;
const SPACE = /\s/u;

const opens = (before, first) => first !== undefined && !SPACE.test(first) && (!PUNCTUATION.test(first) || before === undefined || SPACE.test(before) || PUNCTUATION.test(before));
const closes = (last, after) => last !== undefined && !SPACE.test(last) && (!PUNCTUATION.test(last) || after === undefined || SPACE.test(after) || PUNCTUATION.test(after));
const present = (character) => (character === '' || character === '\n' ? undefined : character);

// A run in its Markdown form, or as raw HTML where the reader would not take its delimiters:
// a run beside a letter that starts with a quotation mark, say. `delimiters` gives the
// delimiter by what stands either side.
function run(tag, type, delimiters) {
  return (node, _, state, info) => {
    const before = present(info.before);
    const after = present(info.after);
    const delimiter = delimiters(before, after);
    const exit = state.enter(type);
    const written = state.containerPhrasing(node, { before: delimiter.at(-1), after: delimiter[0] });
    exit();
    if (opens(before, written[0]) && closes(written.at(-1), after)) return `${delimiter}${written}${delimiter}`;
    const exitRaw = state.enter(type);
    const raw = state.containerPhrasing(node, { before: '>', after: '<' });
    exitRaw();
    return `<${tag}>${raw}</${tag}>`;
  };
}

const rawRun = (tag, type) => (node, _, state) => {
  const exit = state.enter(type);
  const written = state.containerPhrasing(node, { before: '>', after: '<' });
  exit();
  return `<${tag}>${written}</${tag}>`;
};

const CAPTION = 'konziloCaption';
const LABEL = 'konziloLabel';
const LINE = 'konziloLine';
const FORMULA = 'konziloFormula';
const RAW_LINK = 'konziloRawLink';

// A link with `target` or `rel`, as the raw `<a>` the format gives around Markdown text: `href`,
// then `target`, then `rel`, each only when the link has it, `&` and `"` as references, and in a
// pipe table's cell `|` too.
function rawLink(node, _, state) {
  const cell = state.stack.includes('tableCell');
  const value = (text) => htmlAttributeValue(text, { cell });
  const attributes = [`href="${value(node.url)}"`];
  if (node.target !== null) attributes.push(`target="${value(node.target)}"`);
  if (node.rel !== null) attributes.push(`rel="${value(node.rel)}"`);
  const exit = state.enter(RAW_LINK);
  const written = state.containerPhrasing(node, { before: '>', after: '<' });
  exit();
  return `<a ${attributes.join(' ')}>${written}</a>`;
}
rawLink.peek = () => '<';

// An inline formula, as the body check writes one (formulaText()).
function formula(node, _, state, info) {
  return formulaText(node.value, { cell: state.stack.includes('tableCell'), after: info.after });
}
formula.peek = () => '$';

// A caption takes no link, and in a raw link's text GFM makes another of an address, and Sätteri
// makes one however it is escaped, so what remark escapes there is split, as the intake splits it.
const noAddressIn = (written) => splitAutolinks(written.replace(/\bwww\\\./giu, 'www.').replace(/\b(https?|ftp)\\:/giu, '$1:').replaceAll('\\@', '@'));

// Text as Markdown, with what remark does not know of Sätteri's: a colon that would begin a
// directive, and one right after a footnote's mark, which would read as its text.
function text(node, _, state, info) {
  const safe = state.safe(node.value, { ...info, encode: [] });
  const written = (state.stack.includes(CAPTION) || state.stack.includes(RAW_LINK) ? noAddressIn(safe) : safe).replace(/:(?=[\p{L}\p{N}])/gu, '\\:');
  return info.before === ']' && written.startsWith(':') ? `\\${written}` : written;
}

// Alt text is read as inline text and shown flat, so whatever could be read as a format goes
// escaped, a `$` that could open a formula among it, and a colon as anywhere.
const altWritten = (alt) => alt.trim().replace(/[\\*`[\]_&<~$]|:(?=[\p{L}\p{N}])/gu, '\\$&');

// An image, with its display width as its title where it has one.
const image = (node) => `![${altWritten(node.alt)}](${linkAddress(node.url)}${node.title ? ` "${node.title}"` : ''})`;

function caption(node, _, state, info) {
  const exit = state.enter(CAPTION);
  const written = state.containerPhrasing(node, info);
  exit();
  return written;
}

// A leaf's label, inside its brackets, where a bracket of its text is escaped.
function label(node, _, state) {
  const exit = state.enter('label');
  const written = state.containerPhrasing(node, { before: '[', after: ']' });
  exit();
  return written;
}

const isEmpty = (node) => node.type === 'paragraph' && (node.children ?? []).length === 0;

const textAtEdge = (node, last) => {
  let at = node;
  while (at?.children?.length) at = last ? at.children.at(-1) : at.children[0];
  return at?.type === 'text' ? at : null;
};

const trimStart = (node) => {
  const text = textAtEdge(node, false);
  if (text) text.value = text.value.replace(/^[ \t]+/, '');
};

const trimEnd = (node) => {
  const text = textAtEdge(node, true);
  if (text) text.value = text.value.replace(/(?<![ \t])[ \t]+$/, '');
};

// A space at a block's edge or at the start of a line means nothing on a page, and the writer
// could only write it as `&#x20;`. A non-breaking space is meant, and stays, and so does a
// space before a line break, which the intake keeps too.
function trimSpaces(block) {
  const { children } = block;
  if (!children?.length) return;
  trimStart(children[0]);
  trimEnd(children.at(-1));
  children.forEach((child, index) => {
    if (child.type === 'break' && index + 1 < children.length) trimStart(children[index + 1]);
    if (child.type === CAPTION || child.type === LABEL) {
      trimStart(child);
      trimEnd(child);
    }
  });
  block.children = children.filter((child) => child.type !== 'text' || child.value !== '');
}

// The mdast type a caption is written under, for the image's node to open, and the one a line
// of a gallery ends with, a plain newline in its paragraph.
export const CAPTION_NODE = CAPTION;
export const LINE_NODE = LINE;
// The mdast type a link with `target` or `rel` is written under.
export const RAW_LINK_NODE = RAW_LINK;
// The mdast type a leaf's label is written under, inside the brackets its node writes.
export const LABEL_NODE = LABEL;

const HOLD_TEXT = new Set(['paragraph', 'heading', 'tableCell', 'tableCaption', 'tableNote']);
const LINES = new Set(['tableCaption', 'tableNote']);

// A table with its caption above it and its note under it, as the format has them: the structured
// form while either holds more than spaces, the note's figure round it where the note does, and a
// pipe table when neither does. A caption or a note with no table beside it, or beside a table that
// holds what the structured form cannot, is the paragraph it reads as, so that none of its text is
// lost.
function withTableLines(children) {
  const out = [];
  const asParagraph = (line) => {
    if (holdsText(line)) out.push({ type: 'paragraph', children: line.children });
  };
  for (let index = 0; index < children.length; index += 1) {
    const node = children[index];
    const captioned = node.type === 'tableCaption' && children[index + 1]?.type === 'table';
    if (node.type !== 'table' && !captioned) {
      if (LINES.has(node.type)) asParagraph(node);
      else out.push(node);
      continue;
    }
    const caption = captioned ? node : null;
    const table = captioned ? children[index + 1] : node;
    const after = children[index + (captioned ? 2 : 1)];
    const note = after?.type === 'tableNote' ? after : null;
    const lines = [caption, table, note].filter(Boolean);
    const written = structuredTable(lines);
    index += lines.length - 1;
    if (written !== null) out.push({ type: 'html', value: written });
    else {
      if (caption) asParagraph(caption);
      out.push(table);
      if (note) asParagraph(note);
    }
  }
  return out;
}

// The tree before it is written: an empty paragraph goes, a list is always tight.
function tidy(node) {
  if (node.type === 'list' || node.type === 'listItem') node.spread = false;
  if (!node.children) return;
  for (const child of node.children) if (HOLD_TEXT.has(child.type)) trimSpaces(child);
  const kept = node.children.filter((child) => !isEmpty(child) || node.type === 'listItem');
  node.children = kept;
  for (const child of kept) tidy(child);
  node.children = kept.filter((child) => child.type !== 'blockquote' || child.children.length > 0);
}

export const writerOptions = (options) => ({
  ...options,
  bullet: '-',
  bulletOther: '*',
  bulletOrdered: '.',
  emphasis: '_',
  strong: '*',
  fence: '`',
  fences: true,
  incrementListMarker: true,
  listItemIndent: 'one',
  resourceLink: true,
  rule: '-',
  handlers: {
    ...options.handlers,
    text,
    image,
    [CAPTION]: caption,
    [LABEL]: label,
    [LINE]: () => '\n',
    [FORMULA]: formula,
    [RAW_LINK]: rawLink,
    // A container's blocks, a table's caption with its table as at the top, inside its fences.
    [CONTAINER_TYPE](node, _, state, info) {
      node.children = withTableLines(node.children);
      return containerText(node.head, state.containerFlow(node, info));
    },
    root(node, _, state, info) {
      tidy(node);
      node.children = withTableLines(node.children);
      return state.containerFlow(node, info);
    },
    // A caption anywhere but above its table, or a note anywhere but under it, which the field
    // turns into a paragraph.
    tableCaption: (node, _, state, info) => state.containerPhrasing(node, info),
    tableNote: (node, _, state, info) => state.containerPhrasing(node, info),
    strong: run('strong', 'strong', () => '**'),
    emphasis: run('em', 'emphasis', (before, after) => (ALNUM.test(before ?? '') || ALNUM.test(after ?? '') ? '*' : '_')),
    delete: run('del', 'delete', () => '~~'),
    superscript: rawRun('sup', 'superscript'),
    subscript: rawRun('sub', 'subscript'),
  },
});
