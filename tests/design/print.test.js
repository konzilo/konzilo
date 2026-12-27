// Print, in each engine: a page in dark Mode prints in its light Mode, and a band, a hero, a section or a card on a dark
// Surface in the page's light colours with no background of its own; type is fixed at the type scale's narrow end; the
// header prints its identity alone and the footer nothing; what works only on screen is left out; and the link notes and
// a paged list's line (src/astro/link-notes.js) are drawn in small type. Chromium's PDF, read back by Firefox's own
// pdf.js, holds the same on A4 and Letter, with two margins, with and without backgrounds.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { PRINT_STYLE } from '../../src/astro/link-notes.js';
import { designStyles } from '../../src/design/draw.js';
import { footerHtml } from '../../src/design/frame/footer-html.js';
import { headerHtml } from '../../src/design/frame/header-html.js';
import { pageHtml } from '../../src/design/frame/page-html.js';
import { pageContext } from '../../src/design/render/context.js';
import { oneColor } from '../../src/design/render/one-color.js';
import { presentationHtml } from '../../src/design/render/teasers.js';
import { mathML } from '../../src/format/mathml.js';
import { render } from '../lib/astro-component.js';
import { renderMarkdown, testDesign } from '../lib/design.js';
import { designWith, picture } from './lib/designs.js';
import { inEngines, openBrowser } from './lib/engines.js';
import { channelsOf, contrast } from './lib/ink.js';
import { serve } from './lib/serve.js';

const DESIGN = testDesign();
// The default design's scale at its narrow end, its body text 17 px and each step 1.067 times the one below, and one of
// another design's; and each text style's step on it, none of them smaller than 12 px.
const SCALE = { body: 17, ratio: 1.067 };
const OTHER = { body: 15, ratio: 1.2 };
const OTHER_SCALE = designWith({ values: { '--kz-type-body-size': 'calc(0.9375rem + 0.3125rem * var(--kz-type-window))', '--kz-type-base': 'calc(1.2 + 0.1 * var(--kz-type-window))' } });
const STEPS = { body: 0, lead: 1, small: -2, 'heading-1': 7, 'heading-2': 4, 'heading-3': 3, 'heading-4': 2, 'heading-5': 1, 'heading-6': 0, display: 10, label: -3, mono: 0 };
const sizeAt = (name, { body, ratio }) => Math.max(12, body * ratio ** STEPS[name]);
const PICTURES = ['/quiet-harbours-and-the-lantern-737b017c8a.webp', '/patient-rivers-and-the-meadow-48f5709f6b.webp', '/hidden-meadows-and-the-bridge-f3cd184b52.webp'];

// The printable width of A4 and of Letter, at 96 CSS pixels to the inch, with Chromium's default margins of 1 cm.
const CM = 96 / 2.54;
const SHEETS = { A4: { width: 794, height: 1123 }, Letter: { width: 816, height: 1056 } };
const WIDTHS = Object.fromEntries(Object.entries(SHEETS).map(([name, { width, height }]) => [name, { width: Math.floor(width - 2 * CM), height: Math.floor(height - 2 * CM) }]));
const MODES = ['light', 'dark'];

const ref = (collection, id) => ({ collection, id });
const NAMES = { 'categories/guides': 'Guides', 'categories/news': 'News', 'topics/soil': 'Soil', 'topics/tools': 'Tools', 'topics/water': 'Water' };
const getEntry = async ({ collection, id }) => ({ id, collection, data: { name: NAMES[`${collection}/${id}`] } });
const getImage = async ({ src }) => ({ src: `/${src.name}.webp`, srcSet: { attribute: `/${src.name}.webp 1200w` }, attributes: { width: 1200, height: 800 } });
const post = (id, data) => ({ entry: { id, collection: 'articles', data: { title: id, ...data } }, url: `/${id}/` });
const POSTS = [
  post('soil', { headline: 'Know your soil', date: new Date('2026-10-01T08:00:00Z'), excerpt: 'What lies below.', category: [ref('categories', 'guides')], topics: [ref('topics', 'soil')], image: { src: { name: 'landscape-1', width: 1200, height: 800 }, alt: 'A field' } }),
  post('tools', { headline: 'The right tools', date: new Date('2026-09-14T08:00:00Z'), excerpt: 'Fewer, better.', category: [ref('categories', 'guides')], topics: [ref('topics', 'tools')] }),
  post('water', { headline: 'Water early', date: new Date('2026-09-01T08:00:00Z'), excerpt: 'Before the heat.', category: [ref('categories', 'news')], topics: [ref('topics', 'water')] }),
];
const PAGER = { label: 'Pages', items: [{ number: 1, url: '/news/', label: 'Page 1', current: false }, { number: 2, url: '/news/page/2/', label: 'Page 2', current: true }, { number: 3, url: '/news/page/3/', label: 'Page 3', current: false }], previous: { url: '/news/', label: 'Previous page' }, next: { url: '/news/page/3/', label: 'Next page' } };
// The line the core writes after each pager.
const LINE = '<p class="kz-printed-page" data-konzilo-print>Page 2 of 3 of the list at https://www.example.com/news/</p>';
const PRESENTATIONS = ['cards', 'featured', 'filtered', 'rows'];

// A body's text with its links' numbers, a footnote and the list of addresses, as the core writes them.
const NOTED = '<p class="print-noted">Read <a href="https://example.org/guide/">the guide</a><span class="kz-link-note" data-konzilo-print>[1]</span> and <a href="/pages/legal/">our terms</a><span class="kz-link-note" data-konzilo-print>[2]</span>, a note<sup><a href="#user-content-fn-1" id="user-content-fnref-1" data-footnote-ref>1</a></sup>, and <a href="https://example.org/guide/">the guide again</a><span class="kz-link-note" data-konzilo-print>[1]</span>.</p><section data-footnotes class="footnotes"><h2 class="sr-only" id="footnote-label">Footnotes</h2><ol><li id="user-content-fn-1"><p>A footnote. <a href="#user-content-fnref-1" data-footnote-backref aria-label="Back to reference 1">↩</a></p></li></ol></section>';
const NOTES = '<div class="kz-link-notes" data-konzilo-print><p class="kz-link-notes-heading">Links</p><p class="kz-link-notes-item"><span class="kz-link-notes-number">[1]</span> https://example.org/guide/</p><p class="kz-link-notes-item"><span class="kz-link-notes-number">[2]</span> https://www.example.com/pages/legal/a-rather-long-address-that-runs-on-and-on-past-the-end-of-any-line-on-a-sheet-of-paper/</p></div>';
// The core's embed, before consent and once allowed, with the address it keeps for paper.
const CORE_EMBEDS = '<figure class="kz-embed" data-embed="sample-video"><p class="kz-embed-question">Allow Sample Video to play this content?</p><p class="kz-embed-storage">Sample Video may store data in your browser.</p><button type="button" class="kz-embed-allow">Allow and play</button><a href="https://video.example/watch/1">https://video.example/watch/1</a></figure>'
  + '<figure class="kz-embed" data-embed="sample-video"><iframe title="Sample Video" style="display: block; width: 100%; aspect-ratio: 16 / 9; border: 0"></iframe><a href="https://video.example/watch/2" class="kz-embed-printed-address" data-konzilo-print>https://video.example/watch/2</a></figure>';
// The core's form, with its button to send.
const CORE_FORM = '<form class="kz-form" id="kz-form-contact" method="post" action="/_konzilo/forms/contact" aria-label="Contact us"><div class="kz-form-fields"><button type="submit" class="kz-form-send">Send it</button></div></form>';
// A site's own stylesheet, unlayered, so that it goes before every rule of the core's: it keeps a button of its own on
// paper.
const SITE_RULE = '@media print { .print-site-kept { display: inline-flex; } }';
const SPECIMEN = (names) => names.map((name) => `<p class="print-type" data-konzilo-type="${name}">The ${name} style</p>`).join('');
const CARDS = `::::section{surface="inverse"}\n\n## Plans\n\n:::cards{picture="behind"}\n\n${['Plan the first week', 'What a visit costs', 'Tools we rely on'].map((heading, i) => `### ${heading}\n\n![A landscape](${PICTURES[i]})\n\nThe words of the card.`).join('\n\n')}\n\n:::\n\n::::`;

// A page of every component, in each Mode, in a design.
async function printPage(design, mode) {
  const ctx = pageContext({ design, title: 'Print', warn: () => {} });
  const band = (surface, content, attributes = '') => `<section class="kz-band"${surface ? ` data-konzilo-surface="${surface}"` : ''}${attributes}><div class="kz-band-content">${content}</div></section>`;
  const card = (surface, heading, name) => `<article class="kz-card ${name}" data-konzilo-surface="${surface}"><h3 class="kz-card-heading" data-konzilo-type="heading-5">${heading}</h3><p class="kz-card-text" data-konzilo-type="small">Its words.</p></article>`;
  const hero = (markdown, settings, name, title) => renderMarkdown(`::::hero\n\n${markdown}\n\n::::`, { design: testDesign({ hero: settings }), title }).replace('class="kz-band kz-hero"', `class="kz-band kz-hero ${name}"`);
  const header = headerHtml({ identity: { label: 'Example', href: '#home', name: 'Example Gardens' }, menu: ['Products', 'Services'].map((label, i) => ({ label, href: `#m${i}`, linkMenu: true })), linkMenu: true, search: { action: '#search' }, cta: { label: 'Get in touch', href: '#contact' }, attachment: 'sticky' });
  const footer = footerHtml({ upper: { surface: 'brand', cells: { a1: { text: 'Footer words' }, b2: { links: [{ label: 'About us', href: '#about' }] } } }, lower: { surface: 'inverse', cells: { a1: { text: 'Street 1' } } } });
  const lists = [];
  for (const name of PRESENTATIONS) {
    const html = await presentationHtml(name, { posts: POSTS, options: name === 'filtered' ? { filters: 'category topics search' } : {}, pager: PAGER, list: { number: 3, total: 9 } }, ctx, { getEntry, getImage });
    lists.push(html.replace('</nav>', `</nav>${LINE}`));
  }
  const main = [
    // The page's opening at a height of its own, a share of the window that means nothing on paper.
    hero('::eyebrow[On paper]\n\nA deck on the brand.\n\n:::list{type="actions"}\n\n- **[Get started](#go)**\n- [Learn more](#more)\n\n:::', { surface: 'brand', height: 'two-thirds', picture: 'none' }, 'print-hero', 'Print a clear page'),
    band(undefined, `<div class="kz-body-text">${NOTED}${SPECIMEN(Object.keys(STEPS))}
      ${await render('components/Callout', { status: 'warning', heading: 'A useful note', level: 3 }, { default: '<p>Bring a notebook.</p>' })}
      ${renderMarkdown('| Season | Days |\n| --- | --- |\n| Spring | 6 |\n| Autumn | 4 |')}
      ${await render('components/Figure', { src: PICTURES[1], alt: 'A landscape', caption: 'A caption.' })}
      ${await render('components/KeyFigures', { figures: ['1,200', '98 %', '24', '7'].map((value, i) => ({ value, label: `Figure ${i + 1}` })) })}
      ${await render('components/VideoPlayer', { title: 'A garden walk', poster: PICTURES[2], sources: [{ src: '/walk.webm', type: 'video/webm' }] })}
      ${CORE_EMBEDS}
      ${CORE_FORM}
      <p>A site's own button, which its stylesheet keeps on paper: <button type="button" class="kz-button print-site-kept">A kept term</button></p></div>`, ' id="content"'),
    hero(`Words.\n\n![A landscape](${PICTURES[0]})`, { picture: 'end', height: 'half' }, 'print-hero-beside', 'A picture beside'),
    band('inverse', '<h2 class="print-inverse">An inverse band</h2><p class="print-inverse-text">Its words, and <a href="#x">a link</a>.</p>'),
    renderMarkdown('::::section{surface="brand"}\n\n## A brand section\n\nIts words.\n\n:::cards\n\n### A card\n\nIts words, [read on](/on/).\n\n### Another card\n\nMore words.\n\n:::\n\n::::'),
    band(undefined, card('brand', 'A card on the brand', 'print-dark-card')),
    renderMarkdown(CARDS),
    renderMarkdown(':::cards{markers="heading"}\n\n### 2024\n\nWords.\n\n### 2025\n\nMore words.\n\n:::'),
    renderMarkdown(':::aside\n\n### In short\n\nThe facts in a box.\n\n:::'),
    // A part of the page in dark Mode, whatever Mode the page has: a band, and a card on a light Surface in it.
    band(undefined, `<h2 class="print-dark-mode">A band in dark Mode</h2>${card('raised', 'A raised card', 'print-dark-mode-card')}`, ' data-konzilo-mode="dark"'),
    band(undefined, lists.join('')),
    NOTES,
  ].join('');
  return `<!doctype html><html lang="en" data-konzilo-mode="${mode}"><head><meta charset="utf-8"><title>Print</title><style>${designStyles(design)}</style><style>${PRINT_STYLE}</style><style>${SITE_RULE}</style></head><body>${pageHtml({}, { header, main, footer })}</body></html>`;
}

// The header's own steps (header-fit.js), as a window as wide as the sheet takes them for the links beside the identity,
// and none where the page's script has not run.
const HEADER_STEPS = [undefined, 'none', 'name', 'links', 'search', 'scale'];
const LONG_NAME = 'The Society for Gardens, Orchards and Harbours of the Northern Counties and their Islands';
const headersPage = () => {
  const header = (step, name) => headerHtml({
    'data-konzilo-header-step': step, identity: { label: 'Example', href: '#home', name, logo: { light: picture(300, 60, '#000') } },
    menu: Array.from({ length: 9 }, (_, i) => ({ label: `A long link ${i + 1}`, href: `#m${i}`, linkMenu: true })), linkMenu: true, search: { action: '#search' }, cta: { label: 'Get in touch', href: '#contact' },
  });
  return `<!doctype html><html lang="en" data-konzilo-mode="light"><head><meta charset="utf-8"><title>Headers</title><style>${designStyles(DESIGN)}</style></head><body data-konzilo-surface="page">${HEADER_STEPS.map((step) => header(step, 'Example Gardens') + header(step, LONG_NAME)).join('')}</body></html>`;
};

test('the header prints the site\'s name beside its logo, whatever step its links take on a screen as wide, and a long name in lines of its own', { timeout: 120000 }, async () => {
  for (const [engine, browser] of browsers) {
    const tab = await browser.newPage({ viewport: { width: WIDTHS.A4.width, height: 900 } });
    await tab.emulateMedia({ media: 'print' });
    await tab.setContent(headersPage());
    await tab.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
    const headers = await tab.evaluate(() => [...document.querySelectorAll('.kz-header')].map((header) => {
      const box = (node) => { const { left, right, top, bottom } = node.getBoundingClientRect(); return { left, right, top, bottom }; };
      const range = document.createRange();
      range.selectNodeContents(header.querySelector('.kz-brand-name > span'));
      const lines = [...range.getClientRects()];
      return { step: header.dataset.konziloHeaderStep, bar: box(header.querySelector('.kz-header-bar')), logo: box(header.querySelector('.kz-brand-logo img')), lines: lines.map(({ left, right, top, bottom }) => ({ left, right, top, bottom })) };
    }));
    assert.equal(headers.length, 2 * HEADER_STEPS.length);
    const height = headers[2].logo.bottom - headers[2].logo.top;
    headers.forEach(({ step, bar, logo, lines }, at) => {
      const where = `${engine}, step ${step}, ${at % 2 ? 'a long name' : 'a short name'}: ${JSON.stringify({ bar, logo, lines })}`;
      assert.equal(lines.length, at % 2 ? 2 : 1, where);
      assert.ok(Math.abs(logo.bottom - logo.top - height) < 0.5 && logo.right - logo.left > 4 * height, `${where}: the logo is whole, in its own size`);
      for (const line of lines) assert.ok(line.left > logo.right && line.right <= bar.right && line.top >= bar.top && line.bottom <= bar.bottom, where);
    });
    await tab.close();
  }
});

// What draws content by a background, which must print with backgrounds off, each on a sheet of its own: a One-colour
// picture on the page and in a dark band, a white shape, so that only its fill in the text colour inks the sheet, and a formula's enclosure, `\cancel{\phantom{MMMM}}`,
// whose stroke Chromium draws by a background, and whose phantom has no ink of its own.
const drawing = (shape) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" width="10" height="10">${shape}</svg>`)}`;
const oneColorOf = (src) => {
  const { class: className, style } = oneColor(src);
  return `<div class="${className}" style="${style.replace(/"/g, '&quot;')}; inline-size: 12rem"><img src="${src}" alt="" width="192" height="192" style="display: block; inline-size: 100%; block-size: auto"></div>`;
};
const ONE_COLOR = oneColorOf(drawing('<circle cx="5" cy="5" r="4" fill="#fff"/>'));
// A picture with no transparency, as a photo, which is drawn as it is (one-color.css): a light one, so that a fill drawn
// over it would show as ink.
const OPAQUE = oneColorOf(drawing('<rect width="10" height="10" fill="#ff0"/>'));
const CANCEL = `<p style="font-size: 4rem">${mathML('\\cancel{\\phantom{MMMM}}', false)}</p>`;
const INKED = ['a One-colour picture', 'a One-colour picture in a dark band', "a formula's enclosure"];
function inkPage(design, mode) {
  const band = (content, surface) => `<section class="kz-band"${surface ? ` data-konzilo-surface="${surface}"` : ''}><div class="kz-band-content">${content}</div></section>`;
  const sheet = (html) => `<div style="break-before: page">${html}</div>`;
  const main = [
    band(ONE_COLOR),
    sheet(band(ONE_COLOR, 'inverse')),
    sheet(band(CANCEL)),
    sheet(band(OPAQUE)),
  ].join('');
  return `<!doctype html><html lang="en" data-konzilo-mode="${mode}"><head><meta charset="utf-8"><title>Ink</title><style>${designStyles(design)}</style></head><body>${pageHtml({}, { main })}</body></html>`;
}

const browsers = inEngines();
let server;
before(async () => {
  const pages = new Map();
  for (const mode of MODES) {
    pages.set(`/print-${mode}.html`, await printPage(DESIGN, mode));
    pages.set(`/scale-${mode}.html`, await printPage(OTHER_SCALE, mode));
    pages.set(`/ink-${mode}.html`, inkPage(DESIGN, mode));
  }
  server = await serve(fileURLToPath(new URL('../../site-template/demo-content/media/', import.meta.url)), { pages });
}, { timeout: 120000 });
after(() => server?.close());

// What paper leaves out, and what it shows.
const LEFT_OUT = {
  'Visitor Filters': '.kz-visitor-filters',
  'the search box': '.kz-search-panel',
  pager: '.kz-pager',
  'skip link': '.kz-skip-link',
  "an embed's player and what asks for consent": 'figure.kz-embed > :not(a)',
  'screen-only buttons': 'button:not(:has(img)):not(.print-site-kept)',
  "a video's player": '.kz-video video',
  footer: '.kz-footer',
  "the header's menu, controls and call to action": '.kz-header-link-menu, .kz-header-control, .kz-header-cta, .kz-header-panel',
};
const SHOWN = {
  "the header's identity": '.kz-header-identity',
  "an embed's link": 'figure.kz-embed > a',
  "a video's poster": '.kz-video .kz-video-poster',
  "a video's link": '.kz-video-address',
  "a link's number": '.kz-link-note',
  'the list of addresses': '.kz-link-notes, .kz-link-notes-item',
  "a paged list's line": '.kz-printed-page',
  'a button a site keeps by its own unlayered rule': '.print-site-kept',
};
const KEPT = { card: '.kz-card', figure: '.kz-figure', 'key figure': '.kz-key-figures-item', callout: '.kz-callout', 'fact box': '.kz-fact-box', "a table's row": '.kz-table tr' };
// The parts on a dark Surface, and parts of the page's own, whose colours paper must hold.
const DARK = { hero: '.print-hero', 'hero heading': '.print-hero .kz-heading-group-heading', 'inverse band': '.print-inverse', section: '.kz-section[data-konzilo-surface="brand"]', 'section heading': '.kz-section[data-konzilo-surface="brand"] h2', 'card on the brand': '.print-dark-card', 'card behind in a dark band': '.kz-cards[data-konzilo-picture="behind"] .kz-card', 'dark band of cards': '.kz-section[data-konzilo-surface="inverse"]', 'heading in a band in dark Mode': '.print-dark-mode' };
// A card on a light Surface in a band in dark Mode, which takes the Surface's light colours on paper.
const lightOf = (kind) => (role) => DESIGN.values[`--kz-${kind}-${role}-light`];
const RAISED = lightOf('raised');
const OWN = { 'raised card in dark Mode': '.print-dark-mode-card', body: '.print-noted', heading: '.print-type[data-konzilo-type="heading-2"]', link: '.print-noted a', 'filled button': '.print-hero .kz-action[data-konzilo-main-action]', 'outline button': '.print-hero .kz-action:not([data-konzilo-main-action])', 'timeline mark': '.kz-timeline-heading', 'card in the brand section': '.kz-section[data-konzilo-surface="brand"] .kz-card' };

function readPrint({ left, shown, kept, dark, own }) {
  const rendered = (node) => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden';
  const nodes = (selector) => [...document.querySelectorAll(selector)];
  const style = (node) => {
    const s = getComputedStyle(node);
    return { color: s.color, background: s.backgroundColor, image: s.backgroundImage, border: [s.borderBlockStartWidth, s.borderBlockStartStyle, s.borderBlockStartColor].join(' '), scheme: s.colorScheme };
  };
  const pageStyle = getComputedStyle(document.querySelector('.kz-page'));
  const header = document.querySelector('.kz-header');
  // What the header shows that is not its identity: any element with words or a picture of its own.
  const headerParts = [...header.querySelectorAll('*')].filter((node) => rendered(node) && !node.closest('.kz-header-identity') && ([...node.childNodes].some((child) => child.nodeType === 3 && child.textContent.trim()) || node.matches('img, svg')));
  const size = (selector) => parseFloat(getComputedStyle(document.querySelector(selector)).fontSize);
  return {
    page: { color: pageStyle.color, background: pageStyle.backgroundColor, small: size('.print-type[data-konzilo-type="small"]'), muted: getComputedStyle(document.querySelector('.kz-link-notes')).color },
    left: Object.fromEntries(Object.entries(left).map(([name, selector]) => [name, nodes(selector).filter(rendered).map((node) => node.outerHTML.slice(0, 120))])),
    found: Object.fromEntries(Object.entries({ ...left, ...shown }).map(([name, selector]) => [name, nodes(selector).length])),
    shown: Object.fromEntries(Object.entries(shown).map(([name, selector]) => [name, nodes(selector).filter((node) => !rendered(node)).map((node) => node.outerHTML.slice(0, 120))])),
    kept: Object.fromEntries(Object.entries(kept).map(([name, selector]) => [name, [...new Set(nodes(selector).map((node) => getComputedStyle(node).breakInside))]])),
    headings: [...new Set(nodes('h2, h3, [data-konzilo-type^="heading-"]').map((node) => getComputedStyle(node).breakAfter))],
    // Each hero's height, and what it holds: its content and its own padding and borders.
    heroes: nodes('.kz-hero').map((node) => {
      const s = getComputedStyle(node);
      const edges = ['paddingBlockStart', 'paddingBlockEnd', 'borderBlockStartWidth', 'borderBlockEndWidth'].reduce((sum, key) => sum + parseFloat(s[key]), 0);
      return { hero: node.className, height: node.getBoundingClientRect().height, holds: node.querySelector(':scope > .kz-hero-content').getBoundingClientRect().height + edges };
    }),
    dark: Object.fromEntries(Object.entries(dark).map(([name, selector]) => [name, nodes(selector).map(style)])),
    own: Object.fromEntries(Object.entries(own).map(([name, selector]) => [name, nodes(selector).map(style)])),
    headerParts: headerParts.map((node) => node.outerHTML.slice(0, 120)),
    type: Object.fromEntries(nodes('.print-type').map((node) => [node.dataset.konziloType, parseFloat(getComputedStyle(node).fontSize)])),
    notes: {
      note: nodes('.kz-link-note').map((node) => { const s = getComputedStyle(node); return { size: parseFloat(s.fontSize), align: s.verticalAlign, text: node.textContent }; }),
      mark: (() => { const s = getComputedStyle(document.querySelector('[data-footnote-ref]').parentElement); return { align: s.verticalAlign }; })(),
      list: nodes('.kz-link-notes-item').map((node) => { const box = node.getBoundingClientRect(); return { size: parseFloat(getComputedStyle(node).fontSize), right: box.right, width: document.documentElement.clientWidth }; }),
      // Where each line of an item's address starts, the space before it left out: the first line's and a wrapped one's.
      hang: nodes('.kz-link-notes-item').map((node) => {
        const words = node.lastChild;
        const range = document.createRange();
        range.setStart(words, words.textContent.length - words.textContent.trimStart().length);
        range.setEnd(words, words.textContent.length);
        return [...new Set([...range.getClientRects()].filter((box) => box.width > 0).map((box) => Math.round(box.left * 10) / 10))];
      }),
      line: nodes('.kz-printed-page').map((node) => ({ size: parseFloat(getComputedStyle(node).fontSize), list: node.closest('.kz-post-list')?.dataset.konziloPresentation })),
    },
  };
}
const PROBES = { left: LEFT_OUT, shown: SHOWN, kept: KEPT, dark: DARK, own: OWN };

// Each engine's print media at A4's and Letter's printable width, for both Modes of a page.
async function printed(page) {
  const seen = [];
  for (const [engine, browser] of browsers) for (const [sheet, viewport] of Object.entries(WIDTHS)) {
    const tab = await browser.newPage({ viewport });
    try {
      await tab.emulateMedia({ media: 'print' });
      const modes = {};
      for (const mode of MODES) {
        await tab.goto(`${server.origin}/${page}-${mode}.html`);
        modes[mode] = await tab.evaluate(readPrint, PROBES);
      }
      seen.push({ label: `${engine}, ${sheet}`, ...modes });
    } finally {
      await tab.close();
    }
  }
  return seen;
}

const TRANSPARENT = 'rgba(0, 0, 0, 0)';
const hex = (color) => `#${channelsOf(color).slice(0, 3).map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
const rgbOf = (color) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
const LIGHT = lightOf('page');

test('in print, in each engine at the width of A4 and Letter, every component prints as paper takes it', { timeout: 600000 }, async (t) => {
  const seen = await printed('print');
  for (const { label, light, dark } of seen) {
    for (const [mode, report] of Object.entries({ light, dark })) {
      const at = `${label}, ${mode} mode`;
      await t.test(`${at}: what works only on screen is left out, the footer and all of the header but its identity`, () => {
        for (const [name, selector] of Object.entries(LEFT_OUT)) {
          assert.ok(report.found[name] > 0, `${at}: the page holds ${name} (${selector})`);
          assert.deepEqual(report.left[name], [], `${at}: ${name} prints`);
        }
        assert.deepEqual(report.headerParts, [], `${at}: the header prints its identity alone`);
      });
      await t.test(`${at}: an embed and a video print their poster and link, and the core's notes and line show`, () => {
        for (const [name, selector] of Object.entries(SHOWN)) {
          assert.ok(report.found[name] > 0, `${at}: the page holds ${name} (${selector})`);
          assert.deepEqual(report.shown[name], [], `${at}: ${name} does not print`);
        }
      });
      await t.test(`${at}: a card, a figure, a key figure, a callout, a fact box and a table's row stay on one sheet, and no heading ends one`, () => {
        for (const [name, values] of Object.entries(report.kept)) assert.deepEqual(values, ['avoid'], `${at}: ${name}`);
        assert.ok(report.headings.every((value) => value === 'avoid' || value === 'avoid-page'), `${at}: headings break after as ${report.headings}`);
      });
      await t.test(`${at}: a hero, with or without a picture beside it, is as tall as what it holds, whatever its height on screen`, () => {
        assert.deepEqual(report.heroes.map(({ hero }) => hero), ['kz-band kz-hero print-hero', 'kz-band kz-hero print-hero-beside'], `${at}: the page holds both heroes`);
        for (const { hero, height, holds } of report.heroes) assert.ok(Math.abs(height - holds) < 1, `${at}: ${hero} is ${height} px tall, holding ${holds} px`);
      });
      await t.test(`${at}: a band, a hero, a section and a card on a dark Surface print in the page's light colours, with no background`, () => {
        assert.equal(hex(report.page.color), LIGHT('text'), `${at}: the page's text`);
        assert.equal(hex(report.page.background), LIGHT('background'), `${at}: the page's background`);
        for (const [name, styles] of Object.entries(report.dark)) {
          assert.ok(styles.length > 0, `${at}: the page holds ${name}`);
          for (const style of styles) {
            assert.equal(hex(style.color), LIGHT('text'), `${at}: ${name} in the page's text colour`);
            assert.equal(style.background, TRANSPARENT, `${at}: ${name} has no background colour`);
            assert.equal(style.image, 'none', `${at}: ${name} has no background picture`);
          }
        }
        for (const style of report.own['raised card in dark Mode']) assert.deepEqual([hex(style.color), hex(style.background), style.scheme], [RAISED('text'), RAISED('background'), 'light'], `${at}: a raised card in a band in dark Mode takes the light Mode's colours`);
        assert.equal(report.own['raised card in dark Mode'].length, 1, `${at}: the page holds a raised card in a band in dark Mode`);
        // A plate whose fill is gone keeps its edge.
        for (const style of report.dark['card on the brand']) assert.match(style.border, /^1px solid/, `${at}: a card on a dark Surface has a hairline`);
      });
      await t.test(`${at}: a filled button's label and a step's mark print in the text colour, with a hairline for their shape`, () => {
        for (const name of ['filled button', 'outline button', 'timeline mark']) {
          for (const style of report.own[name]) {
            assert.ok(contrast(channelsOf(style.color), rgbOf(LIGHT('background'))) >= contrast(rgbOf(LIGHT('text-muted')), rgbOf(LIGHT('background'))) - 0.01, `${at}: ${name} prints ${style.color}`);
            assert.equal(style.background, TRANSPARENT, `${at}: ${name} has no fill`);
            assert.match(style.border, /^1px solid/, `${at}: ${name} has a hairline`);
          }
        }
      });
      await t.test(`${at}: type is fixed at the type scale's narrow Breakpoint`, () => {
        assert.equal(report.type.body, 17, `${at}: body text`);
        for (const name of Object.keys(STEPS)) {
          const expected = sizeAt(name, SCALE);
          assert.ok(Math.abs(report.type[name] - expected) < 0.05, `${at}: ${name} is ${report.type[name]} px, not ${expected}`);
        }
      });
      await t.test(`${at}: the link notes and a paged list's line are in small type, the numbers not raised as a footnote's mark is`, () => {
        assert.ok(report.notes.note.length === 3 && report.notes.note.every(({ size, align, text }) => size === report.page.small && align === 'baseline' && /^\[\d\]$/.test(text)), `${at}: ${JSON.stringify(report.notes.note)}`);
        assert.notEqual(report.notes.mark.align, 'baseline', `${at}: a footnote's mark is raised`);
        assert.ok(report.notes.list.length === 2 && report.notes.list.every(({ size, right, width }) => size === report.page.small && right <= width + 0.5), `${at}: the list's items in small type within the sheet, ${JSON.stringify(report.notes.list)}`);
        // The numbers hang: every line of an address, the first and a wrapped one, starts at the same place.
        assert.ok(report.notes.hang.length === 2 && report.notes.hang.every((starts) => starts.length === 1), `${at}: an address's lines start at ${JSON.stringify(report.notes.hang)}`);
        assert.deepEqual(report.notes.line.map(({ list }) => list), PRESENTATIONS, `${at}: a line in each presentation`);
        assert.ok(report.notes.line.every(({ size }) => size === report.page.small), `${at}: the line in small type`);
      });
    }
    await t.test(`${label}: a page in dark Mode prints its light Mode's colours`, () => {
      for (const group of ['dark', 'own']) assert.deepEqual(dark[group], light[group], `${label}: ${group}`);
      assert.deepEqual(dark.page, light.page, label);
    });
  }
});

test('in print a design whose type scale differs from the default prints at its own sizes at its narrow Breakpoint, in each engine', { timeout: 300000 }, async () => {
  for (const { label, light, dark } of await printed('scale')) for (const report of [light, dark]) {
    assert.equal(report.type.body, 15, `${label}: body text`);
    for (const name of Object.keys(STEPS)) {
      const expected = sizeAt(name, OTHER);
      assert.ok(Math.abs(report.type[name] - expected) < 0.05, `${label}: ${name} is ${report.type[name]} px, not ${expected}`);
    }
  }
});

test('on screen the core\'s notes, list, line and an embed\'s kept address stay hidden, and the pager and the footer show, in each engine', { timeout: 300000 }, async () => {
  for (const [engine, browser] of browsers) {
    const tab = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    try {
      await tab.goto(`${server.origin}/print-light.html`);
      const seen = await tab.evaluate(() => {
        const rendered = (selector) => [...document.querySelectorAll(selector)].filter((node) => node.getClientRects().length > 0).length;
        return Object.fromEntries(['.kz-link-note', '.kz-link-notes', '.kz-printed-page', '.kz-embed-printed-address', '.kz-video-poster', '.kz-video-address', '.kz-pager', '.kz-footer'].map((selector) => [selector, rendered(selector)]));
      });
      assert.deepEqual(seen, { '.kz-link-note': 0, '.kz-link-notes': 0, '.kz-printed-page': 0, '.kz-embed-printed-address': 0, '.kz-video-poster': 0, '.kz-video-address': 0, '.kz-pager': 4, '.kz-footer': 1 }, engine);
    } finally {
      await tab.close();
    }
  }
});

// ---------- In Chromium's PDF ----------

// Every line of text on every sheet of a PDF as Firefox's own pdf.js reads it: its words, its size in CSS pixels, and
// the ink and the paper it prints as, the pixel least like the paper and the commonest one in its box, drawn at twice
// the size. Playwright turns pdf.js off, and a preference turns it on again.
async function readPdf(viewer, pdf) {
  const tab = await viewer.newPage({ viewport: { width: 1000, height: 1300 } });
  try {
    await tab.route('**/sheet.pdf', (route) => route.fulfill({ body: pdf, contentType: 'application/pdf' }));
    await tab.goto('http://sheet.test/sheet.pdf');
    // pdf.js opens a document of a dozen sheets in seconds, and on a loaded machine in tens of them.
    await tab.waitForFunction(() => window.PDFViewerApplication?.pdfDocument, undefined, { timeout: 120000 });
    return await tab.evaluate(async () => {
      const documentOf = window.PDFViewerApplication.pdfDocument;
      const lines = [];
      for (let number = 1; number <= documentOf.numPages; number++) {
        const page = await documentOf.getPage(number);
        const viewport = page.getViewport({ scale: 2 });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        await page.render({ canvasContext: context, viewport }).promise;
        const { items } = await page.getTextContent();
        // One run of type may come as several items, broken within a word: they are one line's where the next begins within
        // its own size of where the one before ends, on its baseline and in its size.
        const runs = [];
        for (const { str, width, transform } of items) {
          if (!str) continue;
          const last = runs.at(-1);
          const [, , , size, x, y] = transform;
          const goesOn = last && Math.abs(size - last.transform[3]) < 0.01 && Math.abs(y - last.transform[5]) < size / 20 && x > last.transform[4] && x - last.transform[4] - last.width < size;
          if (goesOn) {
            last.str += str;
            last.width = x + width - last.transform[4];
          } else runs.push({ str, width, transform });
        }
        for (const item of runs) {
          if (!item.str.trim()) continue;
          const [, , , size, x, y] = item.transform;
          const [left, bottom] = viewport.convertToViewportPoint(x, y);
          const [right, top] = viewport.convertToViewportPoint(x + item.width, y + size);
          const box = { left: Math.floor(Math.min(left, right)), top: Math.floor(Math.min(top, bottom)), width: Math.max(1, Math.ceil(Math.abs(right - left))), height: Math.max(1, Math.ceil(Math.abs(bottom - top))) };
          const pixels = context.getImageData(box.left, box.top, box.width, box.height).data;
          const counts = new Map();
          const lightness = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
          for (let i = 0; i < pixels.length; i += 4) {
            const key = `${pixels[i]},${pixels[i + 1]},${pixels[i + 2]}`;
            counts.set(key, (counts.get(key) ?? 0) + 1);
          }
          const paper = [...counts].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number);
          let ink = paper;
          for (let i = 0; i < pixels.length; i += 4) {
            if (Math.abs(lightness(pixels[i], pixels[i + 1], pixels[i + 2]) - lightness(...paper)) > Math.abs(lightness(...ink) - lightness(...paper))) ink = [pixels[i], pixels[i + 1], pixels[i + 2]];
          }
          // A point is 4/3 of a CSS pixel.
          lines.push({ page: number, text: item.str, size: Math.round(size * 4 / 3 * 100) / 100, ink, paper });
        }
      }
      return lines;
    });
  } finally {
    await tab.close();
  }
}
const lightnessOf = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const MARGINS = { default: '1cm', narrow: '0.25in' };

test('Chromium\'s PDF on A4 and Letter, with either margin and with or without backgrounds, holds what print media does, read from the PDF', { timeout: 600000 }, async (t) => {
  const [, maker] = browsers.find(([name]) => name === 'chromium');
  const viewer = await openBrowser('firefox', { firefoxUserPrefs: { 'pdfjs.disabled': false } });
  const muted = lightnessOf(rgbOf(LIGHT('text-muted')));
  const tab = await maker.newPage();
  // The design's own typefaces, whose headings draw their a by a glyph with no code of its own, which a reader of the PDF
  // still copies and finds as an a. The type of the machine, where they are missing, may have it by the glyph of ɑ.
  await tab.route('**/typefaces/*', (route) => route.fulfill({ path: fileURLToPath(new URL(`../../src/design/default${new URL(route.request().url()).pathname}`, import.meta.url)), contentType: 'font/woff2' }));
  // Everything the sheets hold wrong, told together.
  const wrong = [];
  const holds = (right, words) => { if (!right) wrong.push(words); };
  try {
    for (const mode of MODES) {
      await tab.goto(`${server.origin}/print-${mode}.html`);
      assert.ok(await tab.evaluate(async () => { await document.fonts.ready; return [...document.fonts].some(({ family, style, status }) => family.includes('Mona Sans') && style === 'normal' && status === 'loaded'); }), 'the design\'s typeface is loaded');
      // Every picture loaded, as a browser loads them all before it prints. A picture decodes in a moment, and on a
      // loaded machine in seconds, so one that has not in a minute is not coming, and is named.
      await tab.evaluate(() => Promise.all([...document.images].map((image) => {
        image.loading = 'eager';
        return Promise.race([
          image.decode().catch(() => {}),
          new Promise((_, refuse) => setTimeout(() => refuse(new Error(`${image.currentSrc || image.src} did not decode in 60 s`)), 60000)),
        ]);
      })));
      for (const format of Object.keys(SHEETS)) for (const [margins, margin] of Object.entries(MARGINS)) for (const printBackground of [false, true]) {
        const label = `${mode} mode, ${format}, ${margins} margins, ${printBackground ? 'with' : 'without'} backgrounds`;
        const pdf = await tab.pdf({ format, printBackground, margin: { top: margin, right: margin, bottom: margin, left: margin } });
        const lines = await readPdf(viewer, pdf);
        const text = lines.map((line) => line.text).join('\n');
        const line = (words) => lines.find((one) => one.text.includes(words));
        // Type at the narrow Breakpoint: the body text 17 px, each heading its size there.
        holds(line('Read ')?.size === 17, `${label}: body text is ${line('Read ')?.size}, not 17`);
        for (const name of ['heading-1', 'heading-2', 'heading-4', 'small']) {
          const expected = sizeAt(name, SCALE);
          const found = line(`The ${name} style`)?.size;
          holds(Math.abs(found - expected) < 0.1, `${label}: ${name} is ${found}, not ${expected}`);
        }
        holds(!text.includes('ɑ'), `${label}: a letter is copied as another`);
        // The header's identity alone, no footer, no pager, no filters; the notes and the line.
        holds(text.includes('Example Gardens'), `${label}: the identity`);
        for (const absent of ['Products', 'Get in touch', 'Footer words', 'About us', 'Next page', 'Category', 'Allow and play', 'Skip to', 'Send it']) holds(!text.includes(absent), `${label}: ${absent} prints`);
        for (const present of ['[1]', 'https://example.org/guide/', 'Page 2 of 3 of the list at', 'https://video.example/watch/1', 'https://video.example/watch/2', 'A garden walk', 'A kept term']) holds(text.includes(present), `${label}: ${present} does not print`);
        holds(lines.filter((one) => one.text.includes('Page 2 of 3')).length === PRESENTATIONS.length, `${label}: a line for each list`);
        // No text lighter than the page's muted text, and none on a dark fill: on the paper, or with backgrounds on a light
        // Surface's.
        for (const one of lines) {
          holds(lightnessOf(one.paper) >= (printBackground ? 200 : 250), `${label}: "${one.text}" prints on ${one.paper}`);
          holds(lightnessOf(one.ink) <= muted + 24, `${label}: "${one.text}" prints in ${one.ink}, lighter than the muted text`);
        }
        t.diagnostic(`${label}: ${lines.length} lines on ${lines.at(-1).page} sheets`);
      }
    }
    assert.deepEqual(wrong, []);
  } finally {
    await tab.close();
    await viewer.close();
  }
});

// The ink on each sheet of a PDF as pdf.js draws it at twice the size: the number of its pixels darker than mid-grey.
async function inkOf(viewer, pdf) {
  const tab = await viewer.newPage({ viewport: { width: 1000, height: 1300 } });
  try {
    await tab.route('**/sheet.pdf', (route) => route.fulfill({ body: pdf, contentType: 'application/pdf' }));
    await tab.goto('http://sheet.test/sheet.pdf');
    // pdf.js opens a document of a dozen sheets in seconds, and on a loaded machine in tens of them.
    await tab.waitForFunction(() => window.PDFViewerApplication?.pdfDocument, undefined, { timeout: 120000 });
    return await tab.evaluate(async () => {
      const documentOf = window.PDFViewerApplication.pdfDocument;
      const sheets = [];
      for (let number = 1; number <= documentOf.numPages; number++) {
        const page = await documentOf.getPage(number);
        const viewport = page.getViewport({ scale: 2 });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        await page.render({ canvasContext: context, viewport }).promise;
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
        let dark = 0;
        for (let i = 0; i < data.length; i += 4) if (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2] < 128) dark += 1;
        sheets.push(dark);
      }
      return sheets;
    });
  } finally {
    await tab.close();
  }
}

test('Chromium\'s PDF without backgrounds prints a One-colour picture in one colour, in a dark band too, and a formula\'s enclosure, which draw by a background', { timeout: 300000 }, async () => {
  const [, maker] = browsers.find(([name]) => name === 'chromium');
  const viewer = await openBrowser('firefox', { firefoxUserPrefs: { 'pdfjs.disabled': false } });
  const tab = await maker.newPage();
  try {
    for (const mode of MODES) {
      await tab.goto(`${server.origin}/ink-${mode}.html`);
      const sheets = await inkOf(viewer, await tab.pdf({ format: 'A4', printBackground: false }));
      assert.equal(sheets.length, INKED.length + 1, `${mode} mode: a sheet for each`);
      // The circle, 12rem across at twice the size, is some 40,000 pixels; the stroke some 2,000.
      INKED.forEach((name, i) => assert.ok(sheets[i] > 1000, `${mode} mode: ${name} prints ${sheets[i]} dark pixels`));
      // And a picture with no transparency prints as itself, with no fill over it.
      assert.ok(sheets[INKED.length] < 100, `${mode} mode: a One-colour picture with no transparency prints ${sheets[INKED.length]} dark pixels`);
    }
  } finally {
    await tab.close();
    await viewer.close();
  }
});
