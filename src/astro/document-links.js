// A link in body text to a document of the document library (ADR 0035): the page draws the
// document's type and size right after it, `<span class="kn-content-file">PDF, 2.4 MB</span>`,
// the class the design's document row uses, from the document's facts file in the content folder,
// `documents/<slug>.json`. The content file keeps a plain link, so a corrected file, whose size
// changes, rewrites no post: the words are drawn as the page is rendered, as `Body.astro` renders
// a body's HTML, and are no part of the body's own HTML. Every other byte stays as it was. A
// component's body as a tree, `content` (ADR 0068), holds them as well, as the page draws them, so
// that a component drawing its items' text from the tree draws them as the body's text has them.

import { textsOf } from '../catalogues.js';
import { documentOfAddress, documentSizeText } from '../format/documents.js';
import { endOf, nextTag } from './directives.js';
import { factsIn } from './document-files.js';
import { contentFolder } from './languages.js';

// What a visitor reads of a document, in the catalogues (ADR 0066) under `site.document.`: its
// type, by its word in the facts file, and its type and size beside a link to it.
const TEXTS = 'site.document.';

// A document's type as a visitor reads it in `language`, a locale or a language tag, by its word
// in the facts file: `PDF`, `JPEG`, `PNG` or `WebP`.
export const documentTypeText = (type, language) => textsOf(language, TEXTS)[`type.${type}`];

const escaped = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

// The document a link's `href` leads to on this site, below its `base`, { slug, type, name }, or
// null.
function documentOf(href, base) {
  if (typeof href !== 'string') return null;
  const root = base.endsWith('/') ? base : `${base}/`;
  if (!href.startsWith(root)) return null;
  return documentOfAddress(`/${href.slice(root.length)}`);
}

// The words after a link to `href`, the document's type and size, or null where it leads to no
// document with facts of its type. `locale`, `facts` and `base` as withDocumentLabels() takes them.
function labelOf(href, { locale, facts = (slug) => factsIn(contentFolder(), slug), base = '/' }) {
  const document = documentOf(href, base);
  const known = document === null ? null : facts(document.slug);
  if (!known || known.type !== document.type) return null;
  return textsOf(locale, TEXTS).file.replace('{type}', documentTypeText(known.type, locale)).replace('{size}', documentSizeText(known.size, locale));
}

// A part of a body's HTML with each link to a document followed by its label, its type and size.
// `locale`: the page's language; `facts(slug)`: the document's facts, or null, by default those of
// the content folder the site reads (factsIn()); `base`: the site's base, below which its
// addresses lie.
export function withDocumentLabels(html, options) {
  if (!html.includes('documents/')) return html;
  const inserts = [];
  for (let at = 0; ;) {
    const tag = nextTag(html, at);
    if (!tag) break;
    at = tag.end;
    if (tag.name !== 'a' || tag.closing) continue;
    const words = labelOf(tag.attributes.href, options);
    if (words === null) continue;
    const close = endOf(html, tag);
    inserts.push([close.end, ` <span class="kn-content-file">${escaped(words)}</span>`]);
    at = close.end;
  }
  if (inserts.length === 0) return html;
  let out = '';
  let from = 0;
  for (const [where, text] of inserts) {
    out += html.slice(from, where) + text;
    from = where;
  }
  return out + html.slice(from);
}

/**
 * A component's body as a hast tree, `content` (ADR 0068), with each link to a document followed
 * by its label, as withDocumentLabels() follows it in HTML: a text of one space and the span. A new
 * tree where a label is added, the tree given, unchanged, where none is.
 * @param {object | null} tree The tree, or null for a component without a body.
 * @param {object} options As withDocumentLabels() takes them.
 * @param {{ top?: boolean }} [where] `top: false` adds no label among the nodes at the tree's top,
 *   which a container that has a slot for each block there by its index keeps as they are
 *   (`block-<index>`); a label after a link within a block is added all the same.
 */
export function treeWithDocumentLabels(tree, options, { top = true } = {}) {
  const label = (node, atTop) => {
    if (!Array.isArray(node?.children)) return node;
    let changed = false;
    const children = node.children.flatMap((child) => {
      const drawn = label(child, false);
      if (drawn !== child) changed = true;
      const words = child.type === 'element' && child.tagName === 'a' && !(atTop && !top) ? labelOf(child.properties?.href, options) : null;
      if (words === null) return [drawn];
      changed = true;
      return [drawn, { type: 'text', value: ' ' }, { type: 'element', tagName: 'span', properties: { className: ['kn-content-file'] }, children: [{ type: 'text', value: words }] }];
    });
    return changed ? { ...node, children } : node;
  };
  return label(tree, true);
}
