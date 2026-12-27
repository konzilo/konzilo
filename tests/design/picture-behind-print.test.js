// A picture behind a band's, a hero's or a card's text, in print.
//
// A browser prints an <img> whether or not it prints backgrounds, and the scrim is a background, which it prints only
// where the reader asks for backgrounds. So in print a picture behind a band's or a card's text is an ordinary picture
// above the text, whole and without the scrim, and the text takes the page's colours, which need no background to be
// read.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { htmlToHast } from 'satteri';
import { designStyles } from '../../src/design/draw.js';
import { SURFACE_ROLES } from '../../src/design/format.js';
import { headerHtml } from '../../src/design/frame/header-html.js';
import { pageHtml } from '../../src/design/frame/page-html.js';
import { pictureSizes } from '../../src/design/images.js';
import { pageContext } from '../../src/design/render/context.js';
import { articleOpening } from '../../src/design/render/parts.js';
import { renderDirective } from '../../src/design/render/render.js';
import { renderMarkdown, testDesign } from '../lib/design.js';
import { picture } from './lib/designs.js';
import { inEngines, openBrowser } from './lib/engines.js';
import { ALIKE, apart, channelsOf, contrast, decodePng } from './lib/ink.js';
import { serve } from './lib/serve.js';
import { steady } from './lib/settle.js';

const MODES = ['light', 'dark'];
// A sheet of A4, 210 × 297 mm, at 96 CSS pixels to the inch, as a browser lays a page out on it.
const SHEET = { width: 794, height: 1123 };
// On it, each band with its picture behind, under the site's header and with a band on the page after it: a hero with
// its text at each place, one under a header the page starts under, an article's opening, a band of a template's own, and
// one with a picture taller than half the sheet; and a series of cards with their pictures behind, on the page and in a
// band of another colour.
const PRINTED = ['hero-top', 'hero-center', 'hero-bottom', 'hero-under', 'opening', 'band', 'tall'];
const PICTURES = ['/quiet-harbours-and-the-lantern-737b017c8a.webp', '/patient-rivers-and-the-meadow-48f5709f6b.webp', '/hidden-meadows-and-the-bridge-f3cd184b52.webp'];
const [PICTURE] = PICTURES;
const TITLE = 'Make the next step clear';
const DECK = 'Practical support, useful information and a straightforward way to get started.';
const CARDS = `::::section\n\n## Plans\n\n:::cards{picture="behind"}\n\n${['Plan the first week', 'What a visit costs', 'Tools we rely on'].map((heading, i) => `### ${heading}\n\n![A landscape](${PICTURES[i]})\n\nThe words of the card.`).join('\n\n')}\n\n### No picture\n\nThe words of the card.\n\n:::\n\n::::`;

const browsers = inEngines();
let server;
before(async () => {
  const styles = designStyles(testDesign());
  const next = '<section class="kz-band"><div class="kz-band-content"><h2>What follows</h2><p>Some words.</p></div></section>';
  const document = (header, band, mode) => `<!doctype html><html lang="en" data-konzilo-mode="${mode}"><head><meta charset="utf-8"><title>Hero</title><style>${styles}</style></head><body>${pageHtml({}, { header, main: `${band}${next}` })}</body></html>`;
  const headerOf = (start) => headerHtml({ identity: { label: 'Example', href: '#home', name: 'Example' }, menu: [{ label: 'Products', href: '#products' }], linkMenu: true, attachment: 'sticky', start });
  const below = headerOf('below');
  const contextOf = (hero) => pageContext({ design: testDesign({ hero: { picture: 'behind', overlay: 'dark', height: 'half', ...hero }, breadcrumbs: { separator: 'slash', current: true, narrow: 'whole' } }), title: TITLE, breadcrumbs: [{ name: 'Example', href: '#home' }, { name: 'Services', href: '#services' }], warn: () => {} });
  const body = htmlToHast(`<p>${DECK}</p><p>A note under the deck.</p><figure><img src="${PICTURE}" srcset="${PICTURE} 1600w" sizes="100vw" alt="A harbour" width="1600" height="1000"></figure>`, { fragment: true });
  const hero = (settings) => renderDirective('hero', {}, body, contextOf(settings));
  const band = (surface, words, image) => `<section class="kz-band" data-konzilo-surface="${surface}"><div class="kz-band-content">${words}</div>${image}</section>`;
  const ctx = contextOf({});
  const printed = {
    'hero-top': [below, hero({ place: 'top' })],
    'hero-center': [below, hero({ place: 'center' })],
    'hero-bottom': [below, hero({ place: 'bottom' })],
    'hero-under': [headerOf('under'), hero({ place: 'bottom', height: 'full' })],
    opening: [below, articleOpening(ctx, { data: { headline: TITLE, standfirst: DECK }, picture: { src: PICTURE, srcset: `${PICTURE} 1600w`, sizes: pictureSizes(ctx.design, 'band', { height: 'half', ratio: 1.6 }), width: 1600, height: 1000, alt: 'A harbour' } })],
    band: [below, band('picture-dark', '<h2>Raised beds</h2><p>Start small, and let the beds widen year by year.</p>', `<img class="kz-band-picture" src="${PICTURE}" alt="A harbour" loading="eager">`)],
    tall: [below, band('picture-light', '<h2>A tall picture</h2><p>Taller than half the sheet.</p>', `<img class="kz-band-picture" src="${picture(900, 1600, '#5a7d5a')}" alt="" loading="eager">`)],
    cards: [below, renderMarkdown(CARDS)],
    'cards-band': [below, renderMarkdown(CARDS.replace('::::section', '::::section{surface="inverse"}'))],
  };
  const pages = new Map(Object.entries(printed).flatMap(([name, [header, drawn]]) => MODES.map((mode) => [`/print-${name}-${mode}.html`, document(header, drawn, mode)])));
  server = await serve(fileURLToPath(new URL('../../site-template/demo-content/media/', import.meta.url)), { pages });
}, { timeout: 120000 });
after(() => server?.close());

// A layer's paint as `content` or `background-color background-image`, and whether it paints nothing.
const clear = (layer) => layer === 'none' || /(?:, 0\)|\/ 0\)|transparent) none$/.test(layer);

// What a printed page shows of its first band with a picture behind: the boxes of the band, its picture, its content
// and the header, the picture's own proportions, the band's paddings, the space a band without a picture has, its scrim
// and the hero's fade, and the colours of the heading, the band, the header and the page, every role by its token.
function readBand(roles) {
  const band = document.querySelector('.kz-band:has(> .kz-band-picture)');
  const picture = band.querySelector(':scope > .kz-band-picture');
  const content = band.querySelector(':scope > .kz-band-content');
  const header = document.querySelector('.kz-header');
  const page = document.querySelector('.kz-page');
  const box = (node) => {
    const { left, top, right, bottom, width, height } = node.getBoundingClientRect();
    return { left, top, right, bottom, width, height };
  };
  const words = document.createRange();
  words.selectNodeContents(content);
  const probe = band.parentElement.appendChild(document.createElement('section'));
  probe.className = 'kz-band';
  const space = parseFloat(getComputedStyle(probe).paddingBlockStart);
  probe.remove();
  const layer = (node, pseudo) => {
    const style = getComputedStyle(node, pseudo);
    return style.content === 'none' ? 'none' : `${style.backgroundColor} ${style.backgroundImage}`;
  };
  const colours = (node) => {
    const style = getComputedStyle(node);
    return { color: style.color, background: style.backgroundColor, scheme: style.colorScheme, roles: roles.map((role) => style.getPropertyValue(`--kz-${role}`).trim()) };
  };
  const style = getComputedStyle(band);
  const next = band.nextElementSibling;
  return {
    band: box(band), picture: box(picture), content: box(content), words: words.getBoundingClientRect().top, header: box(header),
    proportions: picture.naturalWidth / picture.naturalHeight, padding: [parseFloat(style.paddingBlockStart), parseFloat(style.paddingBlockEnd)], space,
    layers: [layer(band, '::after'), layer(content, '::before')], image: style.backgroundImage,
    heading: getComputedStyle(content.querySelector('h1, h2, .kz-heading-group-heading')).color,
    colours: colours(band), headerColours: colours(header), page: colours(page),
    next: next.dataset.konziloSurface ? null : parseFloat(getComputedStyle(next).paddingBlockStart),
  };
}

// How far the picture at `selector` is drawn from the same picture alone in its box, inside an inset that leaves out
// rounded corners: a copy of it laid over everything there. Anything drawn over the picture, a scrim or a fade, or the
// text, sets them tens of levels apart; the same picture drawn twice, none.
async function bare(tab, selector, inset) {
  const clip = await tab.evaluate(([selector, inset]) => {
    const { left, top, width, height } = document.querySelector(selector).getBoundingClientRect();
    return { x: left + inset, y: top + inset, width: width - 2 * inset, height: height - 2 * inset };
  }, [selector, inset]);
  const drawn = decodePng(await steady(tab, { clip, animations: 'disabled' }));
  await tab.evaluate(async (selector) => {
    const picture = document.querySelector(selector);
    const { left, top, width, height } = picture.getBoundingClientRect();
    const { objectFit, objectPosition } = getComputedStyle(picture);
    const copy = picture.cloneNode();
    copy.removeAttribute('class');
    copy.style.cssText = `position: absolute; left: ${left + scrollX}px; top: ${top + scrollY}px; width: ${width}px; height: ${height}px; max-width: none; max-height: none; margin: 0; object-fit: ${objectFit}; object-position: ${objectPosition}; z-index: 2147483647`;
    document.body.append(copy);
    await copy.decode();
  }, selector);
  const alone = decodePng(await steady(tab, { clip, animations: 'disabled' }));
  await tab.evaluate(() => document.body.lastElementChild.remove());
  return apart(drawn, alone);
}

test('in print a picture behind a band\'s text stands whole above all of it, within the content area and at most half the sheet high, with no scrim, the text in the page\'s colours, in both modes', { timeout: 600000 }, async (t) => {
  for (const [name, browser] of browsers) {
    const tab = await browser.newPage({ viewport: SHEET });
    try {
      await tab.emulateMedia({ media: 'print' });
      for (const printed of PRINTED) for (const mode of MODES) {
        const label = `${name}, ${printed} in ${mode} mode`;
        await tab.goto(`${server.origin}/print-${printed}-${mode}.html`);
        await tab.evaluate(() => document.querySelector('.kz-band-picture').decode());
        const seen = await tab.evaluate(readBand, SURFACE_ROLES);
        const { band, picture, content } = seen;
        // First in the band, before the breadcrumbs, under the space a band without a picture has, the hero's height and the
        // header's room gone: the band is as tall as its space, its picture and its text.
        assert.ok(picture.bottom <= seen.words + 0.5, `${label}: the picture, to ${picture.bottom}, stands above the band's first text, at ${seen.words}`);
        assert.ok(Math.abs(picture.top - band.top - seen.padding[0]) < 0.5 && Math.abs(band.bottom - seen.padding[1] - content.bottom) < 0.5, `${label}: the band has no height of its own, ${JSON.stringify([band, picture, content, seen.padding])}`);
        assert.ok(Math.abs(seen.padding[0] - seen.space) < 0.5 && Math.abs(band.top - seen.header.bottom) < 0.5, `${label}: no more space above the picture than a band without one has, ${seen.padding[0]} under the header's ${seen.header.bottom}, not ${seen.space}`);
        if (seen.next !== null) assert.equal(seen.next, 0, `${label}: a band after it on the page shares its space`);
        // Whole, at its own proportions, as wide as the content area or half the sheet high, centred.
        assert.ok(picture.left >= content.left - 0.5 && picture.right <= content.right + 0.5, `${label}: within the content area`);
        assert.ok(Math.abs(picture.left + picture.right - content.left - content.right) < 1, `${label}: centred`);
        assert.ok(Math.abs(picture.width / picture.height / seen.proportions - 1) < 0.005, `${label}: at its own proportions, ${picture.width} × ${picture.height}, not ${seen.proportions}`);
        assert.ok(picture.height <= SHEET.height / 2 + 0.5, `${label}: at most half the sheet high, ${picture.height}`);
        assert.ok(Math.abs(picture.width - content.width) < 0.5 || Math.abs(picture.height - SHEET.height / 2) < 0.5, `${label}: across the content area, or half the sheet high`);
        // No scrim and no fade over it, nor anything else.
        assert.ok(seen.layers.every(clear) && seen.image === 'none', `${label}: no scrim or fade, ${seen.layers}, ${seen.image}`);
        const distance = await bare(tab, '.kz-band-picture', 1);
        t.diagnostic(`${label}: ${distance.toFixed(2)}`);
        assert.ok(distance <= ALIKE, `${label}: the picture is drawn ${distance.toFixed(2)} levels from itself alone`);
        // The page's colours, every role, in its scheme, and the header's that the page starts under with them.
        assert.equal(seen.heading, seen.page.color, `${label}: the heading in the page's text colour`);
        // On the page's background, or none of its own where the band's Surface is dark.
        assert.ok([seen.page.background, 'rgba(0, 0, 0, 0)'].includes(seen.colours.background), `${label}: on the page's background, not ${seen.colours.background}`);
        assert.ok(contrast(channelsOf(seen.heading), channelsOf(seen.page.background)) >= 4.5, `${label}: at the design's contrast`);
        assert.deepEqual([seen.colours.scheme, seen.colours.roles], [seen.page.scheme, seen.page.roles], `${label}: every role the page's`);
        assert.deepEqual([seen.headerColours.color, seen.headerColours.roles], [seen.page.color, seen.page.roles], `${label}: the header in the page's colours`);
      }
    } finally {
      await tab.close();
    }
  }
});

test('in print a card\'s picture behind its text stands above it, 16:9 of the card\'s width, with no scrim and in the page\'s colours, in both modes', { timeout: 300000 }, async (t) => {
  for (const [name, browser] of browsers) {
    const tab = await browser.newPage({ viewport: SHEET });
    try {
      await tab.emulateMedia({ media: 'print' });
      for (const mode of MODES) {
        const label = `${name} in ${mode} mode`;
        await tab.goto(`${server.origin}/print-cards-${mode}.html`);
        await tab.evaluate(() => Promise.all([...document.querySelectorAll('.kz-card-picture')].map((picture) => picture.decode())));
        const seen = await tab.evaluate((roles) => {
          const page = getComputedStyle(document.querySelector('.kz-page'));
          const rolesOf = (style) => roles.map((role) => style.getPropertyValue(`--kz-${role}`).trim());
          return { page: { color: page.color, background: page.backgroundColor, roles: rolesOf(page) }, cards: [...document.querySelectorAll('.kz-card:has(> .kz-card-picture)')].map((card) => {
            const picture = card.querySelector(':scope > .kz-card-picture').getBoundingClientRect();
            const style = getComputedStyle(card);
            const scrim = getComputedStyle(card, '::after');
            return {
              card: card.getBoundingClientRect().toJSON(), picture: picture.toJSON(), fit: getComputedStyle(card.querySelector('.kz-card-picture')).objectFit,
              words: Math.min(...[...card.children].filter((child) => !child.matches('.kz-card-picture')).map((child) => child.getBoundingClientRect().top)),
              scrim: scrim.content === 'none' ? 'none' : `${scrim.backgroundColor} ${scrim.backgroundImage}`,
              image: style.backgroundImage,
              heading: getComputedStyle(card.querySelector('.kz-card-heading')).color, background: style.backgroundColor, roles: rolesOf(style),
            };
          }) };
        }, SURFACE_ROLES);
        assert.equal(seen.cards.length, 3, label);
        for (const [i, { card, picture, fit, words, scrim, image, heading, background, roles }] of seen.cards.entries()) {
          const which = `${label}, card ${i + 1}`;
          assert.ok(Math.abs(picture.top - card.top) < 0.5 && picture.bottom <= words + 0.5, `${which}: the picture first, above the card's text`);
          assert.ok(Math.abs(picture.left - card.left) < 0.5 && Math.abs(picture.width - card.width) < 0.5, `${which}: as wide as the card`);
          assert.ok(Math.abs(picture.height - picture.width * 9 / 16) < 0.5 && fit === 'cover', `${which}: cropped to 16:9, ${picture.width} × ${picture.height}`);
          assert.ok(clear(scrim), `${which}: no scrim, ${scrim}`);
          // Nor the Surface's own under the picture, a background a browser prints with backgrounds.
          assert.equal(image, 'none', `${which}: no scrim under the picture either`);
          assert.equal(heading, seen.page.color, `${which}: the heading in the page's text colour`);
          assert.ok([seen.page.background, 'rgba(0, 0, 0, 0)'].includes(background), `${which}: on the page's background, not ${background}`);
          assert.ok(contrast(channelsOf(heading), channelsOf(seen.page.background)) >= 4.5, `${which}: at the design's contrast`);
          assert.deepEqual(roles, seen.page.roles, `${which}: every role the page's`);
          const distance = await bare(tab, `.kz-cards > .kz-card:nth-child(${i + 1}) > .kz-card-picture`, 12);
          t.diagnostic(`${which}: ${distance.toFixed(2)}`);
          assert.ok(distance <= ALIKE, `${which}: the picture is drawn ${distance.toFixed(2)} levels from itself alone`);
        }
      }
    } finally {
      await tab.close();
    }
  }
});

// A card with its picture behind, in a dark band, prints in the page's light colours, as the band itself and an ordinary
// card there do, none with a background of its own, so that whether or not backgrounds print, the text is dark on the
// paper.
test('in print a card\'s picture behind its text in a dark band leaves the card in the page\'s colours, as the band and an ordinary card there, in both modes', { timeout: 300000 }, async () => {
  for (const [name, browser] of browsers) {
    const tab = await browser.newPage({ viewport: SHEET });
    try {
      await tab.emulateMedia({ media: 'print' });
      for (const mode of MODES) {
        const label = `${name} in ${mode} mode`;
        await tab.goto(`${server.origin}/print-cards-band-${mode}.html`);
        const seen = await tab.evaluate((roles) => {
          const colours = (node) => {
            const style = getComputedStyle(node);
            return { color: style.color, background: style.backgroundColor, scheme: style.colorScheme, roles: roles.map((role) => style.getPropertyValue(`--kz-${role}`).trim()) };
          };
          const heading = (card) => getComputedStyle(card.querySelector('.kz-card-heading')).color;
          const cards = [...document.querySelectorAll('.kz-band[data-konzilo-surface] .kz-card')];
          return {
            band: colours(document.querySelector('.kz-band[data-konzilo-surface]')),
            page: colours(document.querySelector('.kz-page')),
            behind: cards.filter((card) => card.querySelector(':scope > .kz-card-picture')).map((card) => ({ ...colours(card), heading: heading(card) })),
            ordinary: cards.filter((card) => !card.querySelector(':scope > .kz-card-picture')).map(heading),
          };
        }, SURFACE_ROLES);
        assert.equal(seen.behind.length, 3, label);
        assert.equal(seen.ordinary.length, 1, label);
        assert.deepEqual([seen.band.color, seen.band.background, seen.band.roles], [seen.page.color, 'rgba(0, 0, 0, 0)', seen.page.roles], `${label}: the band in the page's colours, with no background`);
        for (const [i, card] of seen.behind.entries()) {
          const which = `${label}, card ${i + 1}`;
          assert.equal(card.heading, seen.page.color, `${which}: the heading in the page's text colour`);
          assert.equal(card.heading, seen.ordinary[0], `${which}: as an ordinary card's heading in the band`);
          assert.equal(card.background, 'rgba(0, 0, 0, 0)', `${which}: no background of its own`);
          assert.ok(contrast(channelsOf(card.heading), channelsOf(seen.page.background)) >= 4.5, `${which}: at the design's contrast`);
          assert.deepEqual([card.scheme, card.roles], [seen.page.scheme, seen.page.roles], `${which}: every role the page's`);
        }
      }
    } finally {
      await tab.close();
    }
  }
});

// A PDF's first page as Firefox's own pdf.js draws it at 100%, where a pixel is a CSS pixel of the page as it was laid
// out on the sheet. Playwright turns pdf.js off, and a preference turns it on again.
async function firstPage(viewer, pdf) {
  const tab = await viewer.newPage({ viewport: { width: 1000, height: 1300 } });
  try {
    await tab.route('**/sheet.pdf', (route) => route.fulfill({ body: pdf, contentType: 'application/pdf' }));
    await tab.goto('http://sheet.test/sheet.pdf#zoom=100');
    const canvas = tab.locator('.page[data-page-number="1"][data-loaded="true"] .canvasWrapper > canvas');
    // pdf.js draws a sheet in a second, and on a loaded machine in tens of them.
    await canvas.waitFor({ timeout: 120000 });
    return decodePng(await canvas.screenshot());
  } finally {
    await tab.close();
  }
}
// The pixels of a box, a whole number of pixels in from its edges.
function within(image, { left, top, right, bottom }, inset = 0) {
  const pixels = [];
  for (let y = Math.ceil(top) + inset; y < Math.floor(bottom) - inset; y++) for (let x = Math.ceil(left) + inset; x < Math.floor(right) - inset; x++) {
    const at = (y * image.width + x) * image.channels;
    pixels.push([image.pixels[at], image.pixels[at + 1], image.pixels[at + 2]]);
  }
  return pixels;
}
const lightness = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
// What a line of text prints as: the paper, its commonest colour, and the ink, the pixel least like the paper.
function inkOf(pixels) {
  const counts = new Map();
  for (const pixel of pixels) counts.set(pixel.join(), (counts.get(pixel.join()) ?? 0) + 1);
  const paper = [...counts].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number);
  const ink = pixels.reduce((most, pixel) => Math.abs(lightness(pixel) - lightness(paper)) > Math.abs(lightness(most) - lightness(paper)) ? pixel : most, paper);
  return { paper, ink };
}
const near = (one, other, tolerance) => one.every((channel, i) => Math.abs(channel - other[i]) <= tolerance);
const rgb = (colour) => `rgb(${colour.join(', ')})`;

test('Chromium\'s PDF shows the picture above a heading in the page\'s colours, readable whether or not it prints backgrounds', { timeout: 300000 }, async (t) => {
  const [, maker] = browsers.find(([name]) => name === 'chromium');
  const viewer = await openBrowser('firefox', { firefoxUserPrefs: { 'pdfjs.disabled': false } });
  const tab = await maker.newPage({ viewport: SHEET });
  try {
    await tab.emulateMedia({ media: 'print' });
    for (const printed of ['opening', 'hero-under']) for (const mode of MODES) {
      await tab.goto(`${server.origin}/print-${printed}-${mode}.html`);
      await tab.evaluate(() => document.querySelector('.kz-band-picture').decode());
      // Where the page lays out its picture and its heading on the sheet, and the heading of the band after it.
      const boxes = await tab.evaluate(() => Object.fromEntries(Object.entries({ picture: '.kz-band-picture', heading: '.kz-band:has(> .kz-band-picture) .kz-heading-group-heading', after: '.kz-band:has(> .kz-band-picture) + .kz-band h2' }).map(([part, selector]) => [part, document.querySelector(selector).getBoundingClientRect().toJSON()])));
      assert.ok(boxes.picture.bottom < boxes.heading.top && boxes.after.bottom < SHEET.height, `${printed} in ${mode} mode: ${JSON.stringify(boxes)}`);
      const sheets = [];
      for (const printBackground of [false, true]) {
        const label = `${printed} in ${mode} mode, ${printBackground ? 'with' : 'without'} backgrounds`;
        const sheet = await firstPage(viewer, await tab.pdf({ format: 'A4', printBackground }));
        assert.deepEqual([sheet.width, sheet.height], [SHEET.width, SHEET.height], label);
        sheets.push(sheet);
        // The picture, as varied as a photo, not the paper.
        const shades = within(sheet, boxes.picture, 4).map(lightness);
        const mean = shades.reduce((sum, shade) => sum + shade, 0) / shades.length;
        const spread = Math.sqrt(shades.reduce((sum, shade) => sum + (shade - mean) ** 2, 0) / shades.length);
        assert.ok(spread > 20, `${label}: the picture shows above the heading, its shades spread ${spread.toFixed(1)}`);
        // The heading prints as the page's own text, the band's after it: in light mode dark on the paper.
        const heading = inkOf(within(sheet, boxes.heading));
        const after = inkOf(within(sheet, boxes.after));
        t.diagnostic(`${label}: the picture's shades spread ${spread.toFixed(1)}, the heading ${rgb(heading.ink)} on ${rgb(heading.paper)}, the next ${rgb(after.ink)} on ${rgb(after.paper)}`);
        assert.ok(near(heading.paper, after.paper, 2) && near(heading.ink, after.ink, 8), `${label}: the heading prints as the page's text, ${rgb(heading.ink)} on ${rgb(heading.paper)}, where it is ${rgb(after.ink)} on ${rgb(after.paper)}`);
        if (mode === 'light') assert.ok(contrast(heading.ink, heading.paper) >= 4.5, `${label}: the heading reads, ${rgb(heading.ink)} on ${rgb(heading.paper)}`);
      }
      // In light mode the paper is the page's, so the heading prints the same whether or not backgrounds are.
      if (mode === 'light') {
        const around = (sheet) => {
          const { left, top, width, height } = boxes.heading;
          const x = Math.floor(left) - 16, y = Math.floor(top) - 16, w = Math.ceil(width) + 32, h = Math.ceil(height) + 32;
          const pixels = Buffer.alloc(w * h * sheet.channels);
          for (let row = 0; row < h; row++) sheet.pixels.copy(pixels, row * w * sheet.channels, ((y + row) * sheet.width + x) * sheet.channels, ((y + row) * sheet.width + x + w) * sheet.channels);
          return { width: w, height: h, channels: sheet.channels, pixels };
        };
        const distance = apart(around(sheets[0]), around(sheets[1]));
        t.diagnostic(`${printed}: the heading prints ${distance.toFixed(2)} levels apart with and without backgrounds`);
        assert.ok(distance <= ALIKE, `${printed}: the heading prints ${distance.toFixed(2)} levels apart with and without backgrounds`);
      }
    }
  } finally {
    await tab.close();
    await viewer.close();
  }
});
