// A link in body text to a document of the document library (ADR 0035): the page draws the
// document's type and size right after it, `<span class="kn-content-file">PDF, 2.4 MB</span>`,
// the class the design's document row uses, from the document's facts file in the content folder,
// `documents/<slug>.json`. The content file keeps a plain link, so a corrected file, whose size
// changes, rewrites no post: the words are drawn as the page is rendered, as `Body.astro` renders
// a body's HTML, and are no part of the body's own HTML. Every other byte stays as it was.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { textsOf } from '../catalogues.js';
import { documentSizeText, factsFile, PDF, slugOfAddress } from '../format/documents.js';
import { endOf, nextTag } from './directives.js';
import { contentFolder } from './languages.js';

// What a visitor reads of a document beside a link to it, in the catalogues (ADR 0066) under
// `site.document.`.
const TEXTS = 'site.document.';

const escaped = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

// A document's facts, by its slug, from the content folder the site reads, or null where it has
// none. Read anew each time, so that the live preview draws a corrected file's size.
export function documentFacts(slug, folder = contentFolder()) {
  try {
    return JSON.parse(readFileSync(join(folder, factsFile(slug)), 'utf8'));
  } catch {
    return null;
  }
}

// The slug of the document a link's `href` leads to on this site, below its `base`, or null.
function slugOf(href, base) {
  if (typeof href !== 'string') return null;
  const root = base.endsWith('/') ? base : `${base}/`;
  if (!href.startsWith(root)) return null;
  return slugOfAddress(`/${href.slice(root.length)}`);
}

// A part of a body's HTML with each link to a document followed by its type and size. `locale`:
// the page's language; `facts(slug)`: the document's facts, or null; `base`: the site's base, below
// which its addresses lie.
export function withDocumentFiles(html, { locale, facts = documentFacts, base = '/' }) {
  if (!html.includes('documents/')) return html;
  const texts = textsOf(locale, TEXTS);
  const inserts = [];
  for (let at = 0; ;) {
    const tag = nextTag(html, at);
    if (!tag) break;
    at = tag.end;
    if (tag.name !== 'a' || tag.closing) continue;
    const slug = slugOf(tag.attributes.href, base);
    const known = slug === null ? null : facts(slug);
    if (!known || !Number.isSafeInteger(known.size)) continue;
    const close = endOf(html, tag);
    const type = known.type === PDF ? texts['type.pdf'] : String(known.type ?? '').toUpperCase();
    const words = texts.file.replace('{type}', type).replace('{size}', documentSizeText(known.size, locale));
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
