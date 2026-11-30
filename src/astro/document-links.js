// A link in body text to a document of the document library (ADR 0035): the page draws the
// document's type and size right after it, `<span class="kn-content-file">PDF, 2.4 MB</span>`,
// the class the design's document row uses, from the document's facts file in the content folder,
// `documents/<slug>.json`. The content file keeps a plain link, so a corrected file, whose size
// changes, rewrites no post: the words are drawn as the page is rendered, as `Body.astro` renders
// a body's HTML, and are no part of the body's own HTML. Every other byte stays as it was.

import { textsOf } from '../catalogues.js';
import { documentSizeText, slugOfAddress } from '../format/documents.js';
import { endOf, nextTag } from './directives.js';
import { factsIn } from './document-files.js';
import { contentFolder } from './languages.js';

// What a visitor reads of a document, in the catalogues (ADR 0066) under `site.document.`: its
// type, by its word in the facts file, and its type and size beside a link to it.
const TEXTS = 'site.document.';

// A document's type as a visitor reads it in `language`, a locale or a language tag, by its word
// in the facts file: `PDF`.
export const documentTypeText = (type, language) => textsOf(language, TEXTS)[`type.${type}`];

const escaped = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

// The slug of the document a link's `href` leads to on this site, below its `base`, or null.
function slugOf(href, base) {
  if (typeof href !== 'string') return null;
  const root = base.endsWith('/') ? base : `${base}/`;
  if (!href.startsWith(root)) return null;
  return slugOfAddress(`/${href.slice(root.length)}`);
}

// A part of a body's HTML with each link to a document followed by its label, its type and size.
// `locale`: the page's language; `facts(slug)`: the document's facts, or null, by default those of
// the content folder the site reads (factsIn()); `base`: the site's base, below which its
// addresses lie.
export function withDocumentLabels(html, { locale, facts = (slug) => factsIn(contentFolder(), slug), base = '/' }) {
  if (!html.includes('documents/')) return html;
  const { file } = textsOf(locale, TEXTS);
  const inserts = [];
  for (let at = 0; ;) {
    const tag = nextTag(html, at);
    if (!tag) break;
    at = tag.end;
    if (tag.name !== 'a' || tag.closing) continue;
    const slug = slugOf(tag.attributes.href, base);
    const known = slug === null ? null : facts(slug);
    if (!known) continue;
    const close = endOf(html, tag);
    const words = file.replace('{type}', documentTypeText(known.type, locale)).replace('{size}', documentSizeText(known.size, locale));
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
