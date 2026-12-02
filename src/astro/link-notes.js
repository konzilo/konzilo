// A built page as it is printed (ADR 0085): its links as numbered notes, and
// a paged list's printed line.
//
// Link notes. Each link of the page's main content, found as its Markdown
// alternate finds it (html-to-markdown.js), to another page of the site, to
// another site or to a file, gets a number after its words, `[1]`, and a list
// of the whole addresses, a number each, closes the main content, under a
// heading in the page's language. Numbers run in the order of first
// appearance, and one address has one number however often it is linked. An
// address is resolved from the page's own, and one of the site's is written on
// the public host's origin, without the base a preview is built below
// (ADR 0041). No number for a link in what the main content leaves out
// (`nav`, `dialog`, `script`, `style`, `template`, the consent objection and a
// figure's whole image), so none for breadcrumbs, a table of contents or a
// pager, which does not print, whatever element holds it; none for a link to a place on the same page, such as a footnote's
// mark and its way back; none for a link that is neither http nor https, such
// as `mailto:` and `tel:`; and none for a link whose words are its address,
// compared once both are resolved, ignoring the scheme and a trailing slash,
// as an embed's link is. A page with no link that takes one has neither list
// nor heading.
//
// The printed line of a paged list. After each pager in the main content,
// `.konzilo-pager`, whoever drew it, Pager.astro or a presentation's own
// markup from the pager's data, comes a line that says which page of how
// many is printed and gives the address of the list's first page, whole, on
// the public origin, in the page's language. A pager says its page by the
// element marked `aria-current="page"`, its count by its highest number, and
// its first page by the link numbered 1, which every pager holds but on the
// first page, where the current page may be no link. A pager that does not
// say all three gets no line. The line is written whether the
// notes are on or off.
//
// What it writes carries PRINT_MARK, which the Markdown alternate leaves out,
// and the page gets PRINT_STYLE in its head, the core's own rule, which hides
// the notes and the line on screen, and so from assistive technology, and the
// pager on paper, so that a site without a design system's styles shows none
// of the notes on screen and prints no pager. The design system draws them on
// paper. A page whose main content cannot be told, or that has neither a link
// that takes a note nor a pager, is given back as it came; and so is a page
// that already holds what this writes.
//
// The rest of the page stays byte for byte as it was: what is written is put
// in at the places the parser found, and nothing is serialised again.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'parse5';
import { catalogueFor, text } from '../catalogues.js';
import { chosenMain, LEFT_OUT, LEFT_OUT_MARKS, MAIN_MARK, PRINT_MARK } from './html-to-markdown.js';
import { holdHtml } from './markdown-alternates.js';

export { PRINT_MARK };

// The classes of what is written, which docs/site-design.md names for a design to draw, and
// which the markup below writes out in full, as tests/site-design.test.js reads them.
const NOTE = 'konzilo-link-note';
const NOTES = 'konzilo-link-notes';
const LINE = 'konzilo-printed-page';
const PAGER = 'konzilo-pager';

// The core's rule: the notes and the line on paper alone, the pager on screen alone.
export const PRINT_STYLE = `@media not print{.${NOTE},.${NOTES},.${LINE}{display:none!important}}@media print{.${PAGER}{display:none!important}}`;

const escaped = (value) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const attributeOf = (node, name) => node.attrs?.find((attribute) => attribute.name === name)?.value;
const hasAttribute = (node, name) => node.attrs?.some((attribute) => attribute.name === name) ?? false;
const classesOf = (node) => (attributeOf(node, 'class') ?? '').split(/\s+/);
const isElement = (node) => typeof node.tagName === 'string';
const isLeftOut = (node) => LEFT_OUT.has(node.tagName) || LEFT_OUT_MARKS.some((mark) => hasAttribute(node, mark));

// Every element below `node`, in the page's order, `visit` deciding for each
// whether to go into it; a template's content is never gone into.
function walk(node, visit) {
  for (const child of node.childNodes ?? []) {
    if (isElement(child) && visit(child) !== false) walk(child, visit);
  }
}

const wordsOf = (node) => (node.nodeName === '#text' ? node.value : (node.childNodes ?? []).map(wordsOf).join(''));

// A link's address on the public host: resolved from the page's, and one of
// the site's, below `base`, without it, on `origin`.
function publicAddress(href, pageUrl, origin, base) {
  let url;
  try {
    url = new URL(href.trim(), pageUrl);
  } catch {
    return null;
  }
  if (url.origin === origin && base !== '/' && (url.pathname.startsWith(base) || `${url.pathname}/` === base)) {
    url = new URL(`/${url.pathname.slice(base.length)}${url.search}${url.hash}`, origin);
  }
  return url;
}

// An address as words and links are compared: its host, path, query and
// fragment, without the scheme and a trailing slash.
const compared = (url) => `${url.host}${url.pathname.replace(/\/$/, '')}${url.search}${url.hash}`;

// Whether a link's words are its address: the words read as an address, with
// or without a scheme, resolve to the same as the link.
function wordsAreAddress(words, url) {
  const said = words.trim();
  if (said === '' || /\s/.test(said)) return false;
  for (const candidate of [said, `https://${said}`]) {
    try {
      const read = new URL(candidate);
      if (['http:', 'https:'].includes(read.protocol) && compared(read) === compared(url)) return true;
    } catch {
      // Not an address in this form.
    }
  }
  return false;
}

// An address as paper shows it: readable, its escapes decoded where they decode.
function shown(url) {
  try {
    return decodeURI(url.href);
  } catch {
    return url.href;
  }
}

// What a pager says: { page, count, first }, the page printed, by the element
// marked `aria-current="page"`, a link or not; the number of pages, its
// highest number; and the address of the first page, its link numbered 1, or
// `own`, the page's own address, on the first page where that is no link. Null
// where it does not say all three.
function pagerSays(pager, own) {
  const numbered = [];
  let page = null;
  walk(pager, (node) => {
    const words = wordsOf(node).trim();
    if (!/^\d+$/.test(words)) return true;
    if (attributeOf(node, 'aria-current') === 'page') page = Number(words);
    if (node.tagName === 'a') {
      numbered.push({ number: Number(words), href: attributeOf(node, 'href') });
      return false;
    }
    return true;
  });
  const first = numbered.find(({ number }) => number === 1)?.href ?? (page === 1 ? own : undefined);
  const count = Math.max(page ?? 0, ...numbered.map(({ number }) => number));
  return page === null || first === undefined || count < 2 ? null : { page, count, first };
}

// The page `html`, served at `path` (below `base`, as a browser asks for it),
// as it is printed: its main content's links as notes, where `notes` is on,
// and each pager's printed line. `origin` is the public host's; `language`, the
// site's, which a page that does not say its own in `<html lang>` is in.
export function printedPage(html, { path, origin, base = '/', notes = true, language = null }) {
  const tree = parse(html, { sourceCodeLocationInfo: true });
  const marked = [];
  const mains = [];
  let root = null;
  let head = null;
  walk(tree, (node) => {
    if (node.tagName === 'html') root = node;
    if (node.tagName === 'head' && head === null) head = node;
    if (hasAttribute(node, MAIN_MARK)) marked.push(node);
    if (node.tagName === 'main') mains.push(node);
    return true;
  });
  const { node: main } = chosenMain(marked, mains);
  if (!main?.sourceCodeLocation?.endTag) return html;
  let written = false;
  walk(main, (node) => {
    if (hasAttribute(node, PRINT_MARK)) written = true;
    return !written;
  });
  if (written) return html;

  const lang = catalogueFor((root && attributeOf(root, 'lang')) || language);
  // The page's own address, on the public host without the base.
  const pageUrl = publicAddress(path, origin, origin, base);
  const insertions = [];
  const numbers = new Map();
  let pagers = 0;
  walk(main, (node) => {
    if (classesOf(node).includes(PAGER)) {
      pagers += 1;
      const says = pagerSays(node, path);
      const first = says && publicAddress(says.first, pageUrl, origin, base);
      if (first) insertions.push({ at: node.sourceCodeLocation.endOffset, html: `<p class="konzilo-printed-page" ${PRINT_MARK}>${escaped(text(lang, 'site.print.page', { page: says.page, count: says.count, address: shown(first) }))}</p>` });
      // A pager does not print, so its links take no note, whatever element holds them.
      return false;
    }
    if (isLeftOut(node)) return false;
    if (!notes || node.tagName !== 'a' || !hasAttribute(node, 'href')) return true;
    const url = publicAddress(attributeOf(node, 'href'), pageUrl, origin, base);
    if (url === null || !['http:', 'https:'].includes(url.protocol)) return true;
    const samePage = url.origin === pageUrl.origin && url.pathname === pageUrl.pathname && url.search === pageUrl.search;
    if (samePage || wordsAreAddress(wordsOf(node), url)) return true;
    const address = shown(url);
    if (!numbers.has(address)) numbers.set(address, numbers.size + 1);
    insertions.push({ at: node.sourceCodeLocation.endOffset, html: `<span class="konzilo-link-note" ${PRINT_MARK}>[${numbers.get(address)}]</span>` });
    return true;
  });
  if (insertions.length === 0 && pagers === 0) return html;

  if (numbers.size > 0) {
    const items = [...numbers].map(([address, number]) => `<p class="konzilo-link-notes-item"><span class="konzilo-link-notes-number">[${number}]</span> ${escaped(address)}</p>`).join('');
    insertions.push({ at: main.sourceCodeLocation.endTag.startOffset, html: `<div class="konzilo-link-notes" ${PRINT_MARK}><p class="konzilo-link-notes-heading">${escaped(text(lang, 'site.print.links'))}</p>${items}</div>` });
  }
  const style = `<style>${PRINT_STYLE}</style>`;
  const headEnd = head?.sourceCodeLocation?.endTag?.startOffset;
  insertions.push(headEnd === undefined ? { at: main.sourceCodeLocation.endTag.startOffset, html: style } : { at: headEnd, html: style });

  // From the end, so that each place found stays where it was; at one place,
  // in the order written.
  const ordered = insertions.map((insertion, order) => ({ ...insertion, order })).sort((a, b) => b.at - a.at || b.order - a.order);
  let result = html;
  for (const { at, html: piece } of ordered) result = `${result.slice(0, at)}${piece}${result.slice(at)}`;
  return result;
}

// The address a built page is served at, below `base`, from its file's path
// in the release: `about/index.html` at `<base>about/`.
const servedAt = (file, base) => `${base}${file.replace(/\\/g, '/').replace(/(^|\/)index\.html$/, '$1')}`;

// Every HTML page of the release `dir` (a file URL) as it is printed
// (printedPage()), written in place; `options` as printedPage() takes them,
// but `path`. Gives the number of pages it changed.
export function writePrintedPages(dir, { origin, base = '/', notes = true, language = null }) {
  const release = fileURLToPath(dir);
  let changed = 0;
  for (const file of readdirSync(release, { recursive: true }).sort()) {
    if (!file.endsWith('.html')) continue;
    const html = readFileSync(join(release, file), 'utf8');
    const printed = printedPage(html, { path: servedAt(file, base), origin, base, notes, language });
    if (printed === html) continue;
    writeFileSync(join(release, file), printed);
    changed += 1;
  }
  return changed;
}

// Astro's dev server's answer of a page, the live preview's among them, as a
// build writes it: each HTML page it answers with 2xx as it is printed
// (printedPage()); `options` as writePrintedPages() takes them.
export function devPrintedPages({ origin, base = '/', notes = true, language = null }) {
  return (req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method)) return next();
    const path = new URL(req.url, 'http://localhost').pathname;
    holdHtml(res, (html) => ({ html: printedPage(html, { path, origin, base, notes, language }) }));
    return next();
  };
}
