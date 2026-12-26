// The Konzilo core's body model of a block, as its intake hands the component check a container's blocks (the core's
// src/format/body.js), written out by hand: one builder for each shape, which every test of the check takes from here,
// so that a shape is declared once. test/konzilo-build.test.js holds the shapes to the core's own where it is at hand.

/** A text's words. */
export const text = (value) => ({ type: 'text', value });
/** Inline nodes, a string among them a text. */
export const inline = (parts) => parts.map((part) => (typeof part === 'string' ? text(part) : part));

export const p = (...parts) => ({ type: 'paragraph', children: inline(parts) });
export const h = (level, ...parts) => ({ type: 'heading', level, anchor: null, children: inline(parts) });
export const a = (href, ...parts) => ({ type: 'link', href, target: null, rel: null, children: inline(parts) });
export const strong = (...parts) => ({ type: 'strong', children: inline(parts) });
/** A footnote's mark in a text. */
export const footnote = (n = 1) => ({ type: 'footnote', n });
export const image = (alt, src = '../media/example.webp', caption = null) => ({ type: 'image', alt, src, caption });

/** A list's item: its own inline nodes, one or several, and the list written under it, where it has one. */
export const item = (parts, sub = null) => ({ checked: null, children: inline([].concat(parts)), list: sub });
export const list = (...items) => ({ type: 'list', ordered: false, items });

/** A quotation: its blocks, and its source where it has one. */
export const quote = (children = [p('We stop to see what has grown.')], citation = null) => ({ type: 'quote', children, citation });

/** A table of either form: a row of header cells and rows of cells, each cell its inline nodes. */
export const cell = (...parts) => ({ children: inline(parts) });
export const table = (head, ...body) => ({ type: 'table', caption: null, note: null, align: head.map(() => null), head, body, foot: [] });

const directiveOf = (name, attributes) => ({ type: 'directive', element: name === 'list' ? 'list-directive' : name, name, attributes });
/** A container, with the blocks it holds. */
export const directive = (name, attributes = {}, children = []) => ({ ...directiveOf(name, attributes), children });
/** A leaf whose body is its text. */
export const leaf = (name, ...parts) => ({ ...directiveOf(name, {}), label: inline(parts) });
/** A leaf with no body, as a form, a post list and breadcrumbs are. */
export const bare = (name, attributes = {}) => directiveOf(name, attributes);
