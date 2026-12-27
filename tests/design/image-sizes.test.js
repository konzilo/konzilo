// The widths a page's pictures say they are drawn at, in their `sizes`, against the browsers' own layout: each context of
// the core, each picture Konzilo draws from a body in each place it may stand, a post list's teasers in each
// presentation, and an article's opening, on each side of every window where one of them changes. The same worked out by
// hand is tests/design-image-widths.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { htmlToHast } from 'satteri';
import { WIDEST } from '../../src/astro/image-versions.js';
import { designStyles } from '../../src/design/draw.js';
import { cornerToCorner, imageContexts, masterWidths } from '../../src/design/images.js';
import { pageContext } from '../../src/design/render/context.js';
import { articleBody, articleOpening, openingPicture, pageBody, recommendedReading, recommendedReadingPicture, titleBand } from '../../src/design/render/parts.js';
import { renderDirective } from '../../src/design/render/render.js';
import { presentationHtml, teaserCard, teaserImageOf, teaserOf } from '../../src/design/render/teasers.js';
import { bodyHtml, renderBody } from '../lib/design.js';
import { picture } from './lib/designs.js';
import { inEngines } from './lib/engines.js';
import { DESIGNS } from './lib/image-widths.js';
import { cardsMd, contextFor, imagesIn, lastPage, pic, plain, withVersions } from './lib/pictures.js';

const browsers = inEngines();
const MODAL = readFileSync(new URL('../../src/astro/modal.css', import.meta.url), 'utf8');

// No classic scrollbar, so the window a sizes reads is the one the page is cut from.
const documentOf = (r, body) => `<!doctype html><html lang="en" data-konzilo-mode="light"><head><meta charset="utf-8"><style>${designStyles(r)}${MODAL}:root { scrollbar-width: none; }</style></head><body data-konzilo-surface="page">${body}</body></html>`;

// A picture as the core writes it, at its widest version's size, in the button that opens the lightbox.
const shown = (id, width = 2520, height = 1680) => `<button class="kz-lightbox-open" type="button"><img id="${id}" alt="" width="${width}" height="${height}" src="${picture(width, height)}"></button>`;
const gallery = (count) => `<figure class="kz-gallery">${Array.from({ length: count }, (_, i) => `<figure>${shown(`gallery-${count}-${i}`, 1600, 1200)}</figure>`).join('')}<figcaption>A gallery.</figcaption></figure>`;
const cards = (count) => `<section class="kz-band kz-section"><div class="kz-band-content"><div class="kz-section-body kz-body-text"><div class="kz-card-grid kz-cards" id="cards-${count}">${
  Array.from({ length: count }, () => teaserCard({ href: '/a/', headline: 'A teaser', text: 'Its words.', picture: { src: picture(1600, 900), alt: '', width: 1600, height: 900 } })).join('')}</div></div></div></section>`;

async function page(r) {
  const ctx = contextFor(r);
  // A design with no picture in its hero puts the one a page gives at the end.
  const image = (id, width, height) => `<figure><img id="${id}" src="${picture(width, height)}" alt="A bed" width="${width}" height="${height}"></figure>`;
  const hero = renderDirective('hero', {}, htmlToHast(`<h2>A heading</h2>${image('hero-image', 1600, 900)}`, { fragment: true }), ctx).replace(/<section /, '$&id="hero" ');
  const body = articleBody(`<p>Words.</p><figure>${shown('body')}<figcaption>A caption.</figcaption></figure>${gallery(2)}${gallery(3)}${gallery(4)}`, ctx);
  const lightbox = `<dialog class="kz-modal kz-lightbox" id="lightbox" aria-label="Image"><ul class="kz-lightbox-strip" tabindex="0"><li><figure><img id="whole" alt="" width="4000" height="1000" src="${picture(4000, 1000)}"></figure></li></ul></dialog>`;
  return documentOf(r, `<main>${hero}${body}${cards(2)}${cards(3)}${lightbox}</main>`);
}

// The width a sizes says, as the browser reads it: an image of one candidate 1000 px wide, `1000w`, is drawn at its
// density-corrected width, which is the sizes' width, wherever nothing else sizes it. Chromium draws it at a density
// it rounds, 281.25 px for 288, so there it is read as the image's natural width, which is the sizes' to the pixel.
const said = (tab, all, engine) => tab.evaluate(async ([all, engine]) => {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [1000, 1];
  const candidate = `${canvas.toDataURL()} 1000w`;
  const box = document.createElement('div');
  box.style.cssText = 'position: fixed; inset: 0; overflow: hidden; visibility: hidden;';
  document.body.append(box);
  const widths = {};
  for (const [name, sizes] of Object.entries(all)) {
    const probe = new Image();
    probe.style.cssText = 'position: absolute; inset-block-start: 0; inset-inline-start: 0; display: block; inline-size: auto; block-size: auto; max-inline-size: none;';
    probe.sizes = sizes;
    probe.srcset = candidate;
    box.append(probe);
    await probe.decode();
    widths[name] = engine === 'chromium' ? probe.naturalWidth : probe.getBoundingClientRect().width;
  }
  box.remove();
  return widths;
}, [all, engine]);

// The widths the CSS draws each context's picture at. A hero's is a picture of 16:9, which the context counts, cropped
// to cover its box, which is its media beside the text and the band behind it: as wide as the box, or as the box's height
// makes it where that is wider.
const drawn = (tab) => tab.evaluate(() => {
  const width = (selector) => document.querySelector(selector).getBoundingClientRect().width;
  const box = document.querySelector('#hero .kz-hero-media img') ?? document.querySelector('#hero > .kz-band-picture');
  const hero = Math.max(box.getBoundingClientRect().width, box.getBoundingClientRect().height * 16 / 9);
  const lightbox = document.querySelector('#lightbox');
  lightbox.showModal();
  const whole = width('#whole');
  lightbox.close();
  return {
    body: width('#body'), gallery: width('#gallery-2-0'), gallery3: width('#gallery-3-0'), gallery4: width('#gallery-4-0'),
    hero, card: width('#cards-2 .kz-card-picture'), card3: width('#cards-3 .kz-card-picture'), lightbox: whole,
  };
});

for (const name of ['default', 'other', 'small', 'large']) {
  test(`in every engine each context's sizes is the width the CSS draws its picture at, on each side of every breakpoint: ${name}`, { timeout: 300000 }, async () => {
    const r = DESIGNS[name];
    const contexts = imageContexts(r);
    const sizes = Object.fromEntries(Object.entries(contexts).map(([context, { sizes: text }]) => [context, text]));
    const edges = Object.values(sizes).flatMap((text) => [...text.matchAll(/\(min-width: ([\d.]+)rem\)/g)].map((match) => Number(match[1]) * 16));
    const windows = [...new Set([320, 360, 390, 430, 600, 768, 1024, 1280, 1440, 1920, 2560, ...edges.flatMap((edge) => [Math.floor(edge) - 1, Math.floor(edge), Math.ceil(edge) + 1])])].sort((a, b) => a - b);
    const html = await page(r);
    await Promise.all(browsers.map(async ([engine, browser]) => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const tab = await context.newPage();
      await tab.setContent(html);
      for (const px of windows) {
        await tab.setViewportSize({ width: px, height: 900 });
        const [is, says] = [await drawn(tab), await said(tab, sizes, engine)];
        const where = (context) => `${engine}, ${name}, ${context} at ${px}px: drawn ${is[context]}, sizes says ${says[context]}`;
        // Chromium's reading is a natural width, a whole pixel, and its layout a 64th of one.
        const near = engine === 'chromium' ? 1 + 1 / 64 : 0.6;
        for (const context of ['body', 'gallery', 'card']) assert.ok(Math.abs(is[context] - says[context]) <= near, where(context));
        // A hero's picture is cropped to cover a box as tall as a share of the window, whose layout's rounding a picture
        // of 16:9 takes 16/9 times; beside the text above it on a phone, or bleeding, the sizes says no less than is
        // drawn, by the text's height or the header's, which it cannot know.
        const nearHero = engine === 'chromium' ? 1 + 6 / 64 : 0.6;
        if (atLeast(r, 'hero-picture', px)) assert.ok(says.hero >= is.hero - nearHero, where('hero'));
        else assert.ok(Math.abs(is.hero - says.hero) <= nearHero, where('hero'));
        // A gallery of three or four, and a series of three, have narrower columns than the widest a sizes says.
        for (const [context, more] of [['gallery', 'gallery3'], ['gallery', 'gallery4'], ['card', 'card3']]) assert.ok(is[more] <= says[context] + near, where(more));
        // The core's lightbox leaves room for its arrows beside the picture on a wide window.
        assert.ok(is.lightbox <= says.lightbox + near && is.lightbox >= says.lightbox - 8 * 16 - near, where('lightbox'));
      }
      await context.close();
    }));
  });
}

const COUNTS = [2, 3, 4, 7];
// Each place a series stands in, as a body holds it, for a series of `count`: its first card's picture is `s-<place>-<count>-0`.
// A section knows each of them, by its layout.
const SERIES_PLACES = {
  band: (count) => `::::section\n\n## Plans\n\n${cardsMd(`s-band-${count}`, count)}\n\n::::`,
  beside: (count) => `::::section\n\n${pic(`p-beside-${count}`)}\n\n${pic(`b-beside-${count}`, 800, 400)}\n\n## Plans\n\n${cardsMd(`s-beside-${count}`, count)}\n\n::::`,
  cropped: (count) => `::::section\n\n${pic(`p-cropped-${count}`)}\n\n## Plans\n\n${cardsMd(`s-cropped-${count}`, count)}\n\n::::`,
  form: (count) => `::::section\n\n## Order\n\n::form{name="contact"}\n\n${cardsMd(`s-form-${count}`, count)}\n\n::::`,
  narrow: (count) => `::::section{align="center"}\n\n## Plans\n\n${cardsMd(`s-narrow-${count}`, count)}\n\n::::`,
  columns: (count) => `::::section{body="columns"}\n\n## Plans\n\n${cardsMd(`s-columns-${count}`, count)}\n\n> A quotation.\n\n::::`,
  accordion: (count) => `:::::section\n\n::::accordion{first="open"}\n\n### Plans\n\n${cardsMd(`s-accordion-${count}`, count)}\n\n::::\n\n:::::`,
  questions: (count) => `:::::section\n\n::::accordion{first="open"}\n\n### Which plan?\n\n${cardsMd(`s-questions-${count}`, count)}\n\n::::\n\n:::::`,
  head: (count) => `:::::section\n\n## Plans\n\n::::accordion{first="open"}\n\n### Plans\n\n${cardsMd(`s-head-${count}`, count)}\n\n::::\n\n:::::`,
  headQuestions: (count) => `:::::section\n\n## Plans\n\n::::accordion{first="open"}\n\n### Which plan?\n\n${cardsMd(`s-headQuestions-${count}`, count)}\n\n::::\n\n:::::`,
};
// The places a page part puts a series in, each a body of its own: a page's loose blocks, a series alone and a head with
// an accordion alone, in a section of their own (pageBody()); and an article's reading column, a series and one in an
// accordion there (articleBody()).
const accordionMd = (heading, cards) => `::::accordion{first="open"}\n\n### ${heading}\n\n${cards}\n\n::::`;
const PART_PLACES = {
  loose: (count, ctx) => pageBody(renderBody(withVersions(bodyHtml(cardsMd(`s-loose-${count}`, count))), ctx), ctx, { title: false }),
  looseHead: (count, ctx) => pageBody(renderBody(withVersions(bodyHtml(`## Plans\n\n${accordionMd('Plans', cardsMd(`s-looseHead-${count}`, count))}`)), ctx), ctx, { title: false }),
  article: (count, ctx) => articleBody(renderBody(withVersions(bodyHtml(`Words.\n\n${cardsMd(`s-article-${count}`, count)}\n\n${accordionMd('Plans', cardsMd(`s-articleAccordion-${count}`, count))}`)), ctx), ctx, { menu: false }),
};
// The other pictures, by id: a section's photo cropped, beside short words and beside words taller than it may grow,
// with badges and offered; a figure in a section's body in each layout; a hero's logo and its picture beside or behind
// its text, where the design puts it; badges, logos and symbols of several proportions; a series of cards with its
// pictures behind their text, one of navigation, one of people and one of panoramas, each across a band; and the
// pictures a part passes through and a series in a tab, deeper than the places a series is counted in, a figure in a
// card's words in an accordion of questions beside a section's photo among them, whose card is as wide as a series'
// item in any place.
const TALL = Array.from({ length: 40 }, (_, i) => `Words, line ${i}.`).join('\n\n');
const OTHERS_MD = [
  `::::hero\n\n${pic('hero-logo', 1000, 250)}\n\nStart small.\n\n${pic('hero-picture')}\n\n::::`,
  `::::section\n\n${pic('photo-offered')}\n\n## Order\n\n::form{name="contact"}\n\n::::`,
  `::::section\n\n${pic('photo-badged')}\n\n${pic('badge-wide', 1200, 400)}\n\n${pic('badge-narrow', 600, 400)}\n\n## Plans\n\nWords.\n\n${pic('figure-beside')}\n\n::::`,
  `::::section\n\n${pic('photo-cropped')}\n\n## Plans\n\nWords.\n\n${pic('figure-cropped')}\n\n::::`,
  `::::section\n\n${pic('photo-tall')}\n\n## Plans\n\n${TALL}\n\n::::`,
  `::::section\n\n${pic('photo-short')}\n\n## Plans\n\nWords.\n\n::::`,
  `::::section\n\n## Plans\n\n${cardsMd('behind-3', 3, 3, { attributes: '{picture="behind"}' })}\n\n::::`,
  `::::section\n\n## Plans\n\n${cardsMd('nav-3', 3, 3, { attributes: '{type="navigation"}' })}\n\n::::`,
  `::::section\n\n## Our team\n\n${cardsMd('people-3', 3, 3, { attributes: '{type="people"}' })}\n\n::::`,
  `::::section\n\n## Plans\n\n${cardsMd('wide-3', 3, 3, { width: 2880, height: 1080 })}\n\n::::`,
  `:::::section\n\n::::accordion{first="open"}\n\n### Plans\n\nWords.\n\n${pic('f-answer')}\n\n::::\n\n:::::`,
  `:::::section\n\n::::tabs\n\n### Plans\n\n${pic('f-tab')}\n\n### Prices\n\nWords.\n\n::::\n\n:::::`,
  `::::::section\n\n:::::tabs\n\n### Plans\n\n::::accordion{first="open"}\n\n#### Plans\n\n${pic('f-deep')}\n\n::::\n\n### Prices\n\n${cardsMd('d-tab-3', 3, 4)}\n\n:::::\n\n::::::`,
  `::::section\n\n:::cards\n\n### One\n\n${pic('f-lead', 1600, 900)}\n\nWords.\n\n${pic('f-card')}\n\n### Two\n\nWords.\n\n:::\n\n::::`,
  `:::::section\n\n${pic('p-cropped-accordion')}\n\n## Plans\n\n::::accordion{first="open"}\n\n### Which plan?\n\n:::cards\n\n### One\n\n${pic('f-accordion-lead', 1600, 900)}\n\nWords.\n\n${pic('f-accordion-card')}\n\n:::\n\n::::\n\n:::::`,
  `::::section\n\n## Plans\n\nWords.\n\nMore words.\n\n${pic('figure-across')}\n\n::::`,
  `::::section{align="center"}\n\n## Plans\n\nWords.\n\nMore words.\n\n${pic('figure-narrow')}\n\n::::`,
  `::::section\n\n## Order\n\n::form{name="contact"}\n\n${pic('figure-form')}\n\n::::`,
  `::::section\n\n:::list{type="logos"}\n\nTrusted by\n\n- ${pic('logo-wide', 900, 300)}\n- ${pic('logo-long', 1800, 200)}\n- ${pic('logo-tall', 300, 600)}\n\n:::\n\n::::`,
  `::::section\n\n:::cards{symbol="item"}\n\n### One\n\n${pic('symbol-item', 1600, 800)}\n\nWords.\n\n### Two\n\n${pic('symbol-tall', 400, 800)}\n\nWords.\n\n:::\n\n:::cards{symbol="heading"}\n\n### One\n\n${pic('symbol-heading', 1600, 800)}\n\nWords.\n\n:::\n\n::::`,
].join('\n\n');

// A figure in a title band's body, which the band reads as a section's: under the title alone and under a
// deck, across the content area; after a form under the title alone, in three fifths beside it; and after a form under a
// deck, at Narrow.
const TITLE_BANDS = {
  'title-across': [undefined, `Words.\n\n${pic('title-across')}`],
  'title-deck': ['A deck.', `Words.\n\n${pic('title-deck')}`],
  'title-form': [undefined, `::form{name="contact"}\n\n${pic('title-form')}`],
  'title-narrow': ['A deck.', `::form{name="contact"}\n\n${pic('title-narrow')}`],
};
const titleBands = (ctx) => Object.values(TITLE_BANDS).map(([deck, markdown]) => titleBand(ctx, { deck, body: renderBody(withVersions(bodyHtml(markdown)), ctx) })).join('');

async function picturesPage(r) {
  const ctx = pageContext({ design: r, title: 'A page', warn: () => {} });
  const markdown = [OTHERS_MD, ...COUNTS.flatMap((count) => Object.values(SERIES_PLACES).map((place) => place(count)))].join('\n\n');
  const html = renderBody(withVersions(bodyHtml(markdown)), ctx) + COUNTS.flatMap((count) => Object.values(PART_PLACES).map((place) => place(count, ctx))).join('') + titleBands(ctx);
  // What each picture's sizes says, by its id; and the page with every one of them so wide that the CSS alone draws
  // each picture, one it draws at its own width at the most the CSS lets it be.
  // The lightbox's dialog after a figure holds the picture again, which keeps the body's sizes, and stands after it.
  const sizes = {};
  for (const image of imagesIn(html)) if (image.id && image.srcset && !(image.id in sizes)) sizes[image.id] = image.sizes;
  const page = html.replace(/ sizes="[^"]*"/g, ' sizes="10000px"');
  return { sizes, html: documentOf(r, `<main class="kz-page-main">${page}</main>`) };
}

// The width each picture is drawn at, by its id: the picture's own within its box, where the box is not as wide as its
// proportions make it at its height, as wider where the CSS crops it to cover its box, and narrower where it shows it
// whole within it, as a symbol's.
const drawnPictures = (tab, ids, boxes = []) => tab.evaluate(([ids, boxes]) => Object.fromEntries(ids.map((id) => {
  const image = document.getElementById(id);
  const { width, height } = image.getBoundingClientRect();
  // Its proportions, its width and height as written, which its version has, loaded or, lazy, not yet.
  const own = height * Number(image.getAttribute('width')) / Number(image.getAttribute('height'));
  const fit = boxes.includes(id) ? 'fill' : getComputedStyle(image).objectFit;
  return [id, fit === 'cover' ? Math.max(width, own) : fit === 'contain' ? Math.min(width, own) : width];
})), [ids, boxes]);

// The pictures whose sizes says no less than they are drawn, but more on this page: by a part of
// their box's height the sizes cannot know, a hero's picture beside its text above it on a phone, or bleeding, the
// header's height, and a section's photo beside words shorter than it may grow; and by the places they may stand in,
// deeper than a section knows, a picture in a card's words, as wide as the widest item of its series anywhere, and a
// series in a tab, as wide as its widest item in any row the tab leaves room for.
function atLeast(r, id, px) {
  if (id === 'hero-picture') return r.settings.hero.picture !== 'behind' && (r.settings.hero.picture.endsWith('-bleed') || px <= 40 * 16);
  if (['photo-cropped', 'photo-short', 'f-card', 'f-accordion-card'].includes(id)) return true;
  return ['p-cropped-', 'd-tab-'].some((prefix) => id.startsWith(prefix));
}

for (const name of ['default', 'other', 'small', 'large', 'inverted']) {
  test(`in every engine each picture Konzilo draws from a body says the width the CSS draws it at, on each side of every breakpoint: ${name}`, { timeout: 900000 }, async () => {
    const r = DESIGNS[name];
    const { sizes, html } = await picturesPage(r);
    const ids = Object.keys(sizes);
    for (const required of ['hero-logo', 'hero-picture', 'photo-offered', 'photo-badged', 'photo-cropped', 'photo-tall', 'photo-short', 'badge-wide', 'figure-across', 'figure-narrow', 'figure-form', 'figure-beside', 'logo-wide', 'symbol-item', 'symbol-heading', 's-band-3-0', 's-head-7-0', 'behind-3-0', 'nav-3-0', 'people-3-0', 'wide-3-0', 'f-answer', 'f-tab', 'f-deep', 'f-card', 'f-accordion-lead', 'f-accordion-card', 'd-tab-3-0', ...Object.keys(TITLE_BANDS)]) assert.ok(ids.includes(required), `${name}: ${required} is drawn with versions`);
    // Corner to corner, a photo beside words taller than 85% of the window, as beside the tall words, a figure or a
    // series, is drawn wider than its sizes says, which the sizes leaves out, since it cannot know the words' height;
    // beside short words it is drawn no wider.
    const corners = r.settings.section['picture-side'].startsWith('corners');
    const checked = ids.filter((id) => !(corners && (['photo-tall', 'photo-cropped'].includes(id) || id.startsWith('p-cropped-'))));
    const panorama = (2880 / 1080) * 9 / 16;
    // Each series in each place Konzilo knows, by a section's layout or a page part.
    const places = [...Object.keys(SERIES_PLACES), ...Object.keys(PART_PLACES), 'articleAccordion'];
    for (const count of COUNTS) for (const place of places) assert.ok(ids.includes(`s-${place}-${count}-0`), `${name}: a series of ${count} ${place} is drawn with versions`);
    const distinct = Object.fromEntries([...new Set(Object.values(sizes))].map((text, i) => [i, text]));
    const edges = Object.values(distinct).flatMap((text) => [...text.matchAll(/\(min-width: ([\d.]+)rem\)/g)].map((match) => Number(match[1]) * 16));
    // A pixel either side of every edge; on the edge of 48rem itself, where the section sets its picture beside its text,
    // the sizes says the wider stacked width for a 32nd of a pixel, as every narrowing does.
    const windows = [...new Set([320, 390, 600, 1024, 1440, 1920, 2560, ...edges.flatMap((edge) => [Math.floor(edge) - 1, Math.ceil(edge) + 1])])].filter((px) => px >= 320 && px <= 3200).sort((a, b) => a - b);
    await Promise.all(browsers.map(async ([engine, browser]) => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const tab = await context.newPage();
      await tab.setContent(html);
      for (const px of windows) {
        await tab.setViewportSize({ width: px, height: 900 });
        const read = await said(tab, distinct, engine);
        const told = Object.fromEntries(ids.map((id) => [id, read[Object.keys(distinct).find((key) => distinct[key] === sizes[id])]]));
        const drawn = await drawnPictures(tab, ids);
        // Chromium's reading is a natural width, a whole pixel, and its layout a 64th of one, which a picture cropped to
        // cover its box takes times its proportions, up to three times here.
        const near = engine === 'chromium' ? 1 + 6 / 64 : 0.6;
        const where = (id, is) => `${engine}, ${name}, ${id} at ${px}px: drawn ${is}, sizes ${sizes[id] ?? ''} says ${told[id]}`;
        // Each series in a place Konzilo knows says exactly the width an item is drawn at there.
        for (const id of checked) {
          if (atLeast(r, id, px)) assert.ok(told[id] >= drawn[id] - near, where(id, drawn[id]));
          else assert.ok(Math.abs(drawn[id] - told[id]) <= near, where(id, drawn[id]));
        }
        // A series of navigation is laid out as any series, and a panorama's crop as wide as its proportions make it; a
        // card with its picture of 16:9 behind its text, and words shorter than it, is 20rem high.
        assert.ok(Math.abs(drawn['nav-3-0'] - drawn['s-band-3-0']) <= near, where('nav-3-0', drawn['nav-3-0']));
        // A person's portrait of 16:9 is cropped to a square of its item, so drawn as wide as its proportions make it.
        assert.ok(Math.abs(drawn['people-3-0'] - drawn['s-band-3-0'] * 16 / 9) <= near * 2, where('people-3-0', drawn['people-3-0']));
        assert.ok(Math.abs(drawn['behind-3-0'] - Math.max(drawn['s-band-3-0'], 20 * 16 * 16 / 9)) <= near, where('behind-3-0', drawn['behind-3-0']));
        assert.ok(Math.abs(told['wide-3-0'] - panorama * told['s-band-3-0']) <= 2 * near, where('wide-3-0', drawn['wide-3-0']));
      }
      await context.close();
    }));
  });
}

// A post list by its presentation and number of posts, as an editor places it, in each place a post list stands in: a
// band's section; beside a section's photo, with badges and cropped; after a form beside the heading; centred, at
// Narrow; and in two columns beside a quotation, each of which the section knows and tells the presentation
// as it renders the list's slot. `featured` and `filtered` stand there too, though the checks refuse them
// beside a quotation, since a list's sizes says that place whatever its presentation. In an item: in an
// accordion's answer alone beside a section's head, which the accordion is told, and in a tab, deeper than any place
// known, where it says an upper bound. Beside them, lists in an article's reading column and in a page's loose blocks,
// whose presentation no part tells, and "Read more".
// A list of one post asked for alone, `[presentation, 1, 1]`, draws its teaser across its row, as one that
// found one does; the others stand on the last of a list's three pages, where a lone teaser keeps its column.
const LISTS = [['cards', 1], ['cards', 2], ['cards', 3], ['cards', 4], ['cards', 7], ['filtered', 1], ['filtered', 4], ['featured', 3], ['cards', 1, 1], ['featured', 1, 1]];
const listMd = ([presentation, count]) => `::post-list{type="article" number="${count}" presentation="${presentation}"}`;
const LIST_PLACES = {
  band: (list) => `::::section\n\n## Plans\n\n${listMd(list)}\n\n::::`,
  beside: (list, id) => `::::section\n\n${pic(`p-${id}`)}\n\n${pic(`b-${id}`, 800, 400)}\n\n## Plans\n\n${listMd(list)}\n\n::::`,
  cropped: (list, id) => `::::section\n\n${pic(`p-${id}`)}\n\n## Plans\n\n${listMd(list)}\n\n::::`,
  form: (list) => `::::section\n\n## Order\n\n::form{name="contact"}\n\n${listMd(list)}\n\n::::`,
  narrow: (list) => `::::section{align="center"}\n\n## Plans\n\n${listMd(list)}\n\n::::`,
  columns: (list) => `::::section{body="columns"}\n\n## Plans\n\n${listMd(list)}\n\n> A quotation.\n\n::::`,
  answer: (list) => `:::::section\n\n## Plans\n\n::::accordion{first="open"}\n\n### Our plans\n\n${listMd(list)}\n\n::::\n\n:::::`,
  tab: (list) => `:::::section\n\n## Plans\n\n::::tabs\n\n### Our plans\n\n${listMd(list)}\n\n### Others\n\nWords.\n\n::::\n\n:::::`,
};
// The places deeper than a place known, where a teaser says no less than it is drawn.
const DEEPER = ['tab'];
// Astro's getImage() for a teaser, here one version 720 px wide of a master 1600 × 900, which a card crops to 16:9.
const teaserImage = async ({ widths }) => {
  assert.ok(widths.length > 0);
  return { src: plain(720, 405), srcSet: { attribute: `${plain(720, 405)} 720w` }, attributes: { width: 1600, height: 900 } };
};
// The same, noting the widths each teaser's picture is asked for in, by its post's name.
const notingImage = (asked) => async (options) => {
  asked.push(options.widths);
  return teaserImage(options);
};
const openingImage = async () => ({ src: plain(720, 480), srcSet: { attribute: `${plain(720, 480)} 720w` }, attributes: { width: 1620, height: 1080 } });
const teaserPosts = (count) => Array.from({ length: count }, (_, i) => ({ entry: { id: `post-${i}`, collection: 'articles', data: { title: `Post ${i}`, excerpt: 'Its words.', image: { src: { name: `post-${i}`, width: 1600, height: 900 }, alt: '' } } }, url: `/post-${i}/` }));

async function teasersPage(r) {
  const ctx = pageContext({ design: r, title: 'A page', warn: () => {} });
  // The lists in the order they stand, each its teasers' pictures `t-<presentation>-<count>-<place>-<n>`, drawn by their
  // presentations before the section that holds them, as the core draws a section's slot.
  // Each list is given the place the part around it says, as the core gives its presentation the place its slot was
  // rendered with: read from a first drawing of the body, and the widths each teaser's picture is asked for noted.
  const placed = Object.entries(LIST_PLACES).flatMap(([place, markdown]) => LISTS.map((list) => ({ list, id: `${list.join('-')}-${place}`, markdown: markdown(list, `${list.join('-')}-${place}`) })));
  const widths = {};
  const drawnList = async ([presentation, count, number], id, place) => {
    let n = 0;
    const asked = [];
    // The core's list and pager: one post asked for of four, or the last of three pages.
    const shown = number === 1 ? { list: { number: 1, total: 4 } } : lastPage(count);
    const html = (await presentationHtml(presentation, { posts: teaserPosts(count), options: {}, ...shown, place }, ctx, { getImage: notingImage(asked) }))
      .replace(/<img class="kz-card-picture"/g, () => `<img id="t-${id}-${n++}" class="kz-card-picture"`);
    asked.forEach((one, at) => { widths[`t-${id}-${at}`] = one; });
    return html;
  };
  const markdown = withVersions(bodyHtml(placed.map((one) => one.markdown).join('\n\n')));
  const told = [];
  renderBody(markdown, ctx, { dialogs: 0, postList: (attributes, place) => told.push(place) && '' });
  const lists = await Promise.all(placed.map(({ list, id }, at) => drawnList(list, id, told[at])));
  const places = Object.fromEntries(placed.map(({ id }, at) => [id, told[at]]));
  let body = renderBody(markdown, ctx, { dialogs: 0, postList: () => lists.shift() });
  // In an article's reading column, and in a page's loose blocks, each list a body of its own.
  for (const list of LISTS) {
    body += articleBody(await drawnList(list, `${list.join('-')}-article`), ctx, { menu: false });
    body += pageBody(await drawnList(list, `${list.join('-')}-loose`), ctx, { title: false });
  }
  // "Read more" of three posts, across a band.
  const more = await Promise.all(teaserPosts(3).map((post) => teaserOf(post, { getImage: teaserImage, picture: recommendedReadingPicture(ctx, 3, teaserImageOf(post.entry)) })));
  body += recommendedReading(ctx, { teasers: more.map((teaser, n) => ({ ...teaser, picture: { ...teaser.picture, id: `t-more-3-${n}` } })) });
  // An article's opening, its main image where the design puts a hero's picture, its master of 3:2.
  const picture = await openingPicture({ src: { name: 'soil', width: 1620, height: 1080 }, alt: '' }, ctx, openingImage);
  const html = articleOpening(ctx, { data: { headline: 'Know your soil', standfirst: 'All about soil.' }, picture: { ...picture, id: 'opening' } }) + body;
  const sizes = {};
  for (const image of imagesIn(html)) if (image.id && image.srcset && !(image.id in sizes)) sizes[image.id] = image.sizes;
  // Every sizes so wide that the CSS alone draws each picture.
  const page = html.replace(/ sizes="[^"]*"/g, ' sizes="10000px"');
  return { sizes, widths, places, html: documentOf(r, `<main class="kz-page-main">${page}</main>`) };
}

for (const name of ['default', 'other', 'small', 'large']) {
  test(`in every engine a teaser's sizes in each presentation, in each place Konzilo knows, and an article opening's, is the width the CSS draws it at, on each side of every breakpoint: ${name}`, { timeout: 900000 }, async () => {
    const r = DESIGNS[name];
    const { sizes, widths, places, html } = await teasersPage(r);
    const ids = Object.keys(sizes);
    // Each list in a section's body or an item is told its place: its section's row, an accordion's answer
    // in it, or the parts it stands within; one in an article's reading column or a page's loose blocks none.
    for (const list of LISTS) {
      const of = (place) => places[`${list.join('-')}-${place}`];
      assert.deepEqual([of('band'), of('beside'), of('cropped'), of('form'), of('narrow'), of('columns'), of('answer'), of('tab')],
        ['across', 'beside', cornerToCorner(r) ? 'corners' : 'beside', 'form', 'narrow', 'columns', { accordion: 'head' }, { within: ['tabs'] }], `${name}: ${list}`);
    }
    // Each teaser's picture, the first of a series and the latest and the next of `featured`, in each place, and "Read
    // more"'s.
    const where = [...Object.keys(LIST_PLACES), 'article', 'loose'];
    const teasers = LISTS.flatMap((list) => where.flatMap((place) => (list[0] === 'featured' && list[1] > 1 ? [0, 1] : [0]).map((n) => `t-${list.join('-')}-${place}-${n}`)));
    const deeper = (id) => DEEPER.some((place) => id.endsWith(`-${place}-0`) || id.endsWith(`-${place}-1`));
    // The widest each teaser told its place is drawn at, as the browser reads its sizes, which says exactly that width.
    const widest = {};
    teasers.push('t-more-3-0', 't-more-3-2');
    for (const id of teasers) assert.ok(ids.includes(id), `${name}: ${id} is drawn with versions`);
    const latest = ids.filter((id) => id.startsWith('t-featured-') && id.endsWith('-0'));
    assert.ok(ids.includes('opening'), `${name}: the opening's picture`);
    const distinct = Object.fromEntries([...new Set(Object.values(sizes))].map((text, i) => [i, text]));
    const edges = Object.values(distinct).flatMap((text) => [...text.matchAll(/\(min-width: ([\d.]+)rem\)/g)].map((match) => Number(match[1]) * 16));
    // A pixel either side of every edge.
    const windows = [...new Set([320, 390, 600, 1024, 1440, 1920, 2560, ...edges.flatMap((edge) => [Math.floor(edge) - 1, Math.ceil(edge) + 1])])].filter((px) => px >= 320 && px <= 3200).sort((a, b) => a - b);
    await Promise.all(browsers.map(async ([engine, browser]) => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const tab = await context.newPage();
      await tab.setContent(html);
      for (const px of windows) {
        await tab.setViewportSize({ width: px, height: 900 });
        const read = await said(tab, distinct, engine);
        const told = (id) => read[Object.keys(distinct).find((key) => distinct[key] === sizes[id])];
        // The latest post of `featured` grows to the height of the two beside it from a list of 50rem, by their words,
        // which a sizes cannot know, so it says its 16:9 crop's width, its box's.
        const drawn = await drawnPictures(tab, ids, latest);
        // Chromium's reading is a natural width, a whole pixel, and its layout a 64th of one, which a picture cropped to
        // cover its box takes times its proportions, up to three times here.
        const near = engine === 'chromium' ? 1 + 6 / 64 : 0.6;
        const opening = `${engine}, ${name}, the opening at ${px}px: drawn ${drawn.opening}, sizes ${sizes.opening} says ${told('opening')}`;
        if (atLeast(r, 'hero-picture', px)) assert.ok(told('opening') >= drawn.opening - near, opening);
        else assert.ok(Math.abs(drawn.opening - told('opening')) <= near, opening);
        // A teaser says exactly the width it is drawn at in the place it stands in, and deeper than a place
        // known, no less.
        for (const id of teasers) {
          const why = `${engine}, ${name}, ${id} at ${px}px: drawn ${drawn[id]}, sizes ${sizes[id]} says ${told(id)}`;
          if (deeper(id)) assert.ok(told(id) >= drawn[id] - near, why);
          else assert.ok(Math.abs(drawn[id] - told(id)) <= near, why);
          widest[id] = Math.max(widest[id] ?? 0, told(id));
        }
      }
      await context.close();
    }));
    // A teaser told its place is made in no step of the ladder wider than the one that covers its widest drawing there at
    // density 2.
    const ladder = imageContexts(r).lightbox.widths;
    for (const id of teasers.filter((one) => places[one.slice(2).replace(/-\d+$/, '')] !== undefined && !deeper(one))) {
      // As its master, 1600 px wide, is made in it: its own width in place of a step within a tenth below it or above.
      const most = masterWidths([ladder.find((step) => step >= Math.min(2 * widest[id], WIDEST)) ?? WIDEST], 1600).at(-1);
      assert.ok(widths[id].at(-1) <= most, `${name}, ${id}: made up to ${widths[id].at(-1)} px, drawn at most ${widest[id]} px`);
    }
  });
}
