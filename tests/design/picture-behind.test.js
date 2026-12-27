// A picture behind a band's text: an <img> after the band's content, with the srcset and sizes it is given, so a browser
// loads a version near the band's width, where a CSS background would load the widest. It fills the band exactly as a
// background covering it would, under the scrim and the text.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { htmlToHast } from 'satteri';
import { designStyles } from '../../src/design/draw.js';
import { pageHtml } from '../../src/design/frame/page-html.js';
import { pictureSizes } from '../../src/design/images.js';
import { pageContext } from '../../src/design/render/context.js';
import { articleOpening } from '../../src/design/render/parts.js';
import { renderDirective } from '../../src/design/render/render.js';
import { testDesign } from '../lib/design.js';
import { inEngines } from './lib/engines.js';
import { ALIKE, apart, decodePng } from './lib/ink.js';
import { serve } from './lib/serve.js';
import { steady } from './lib/settle.js';

// A phone and a wide screen.
const WINDOWS = [[390, 844], [1440, 900]];
const HEIGHTS = ['third', 'half', 'two-thirds', 'full'];
// In the middle the even scrim covers the picture; at the top and the bottom the overlay fades.
const PLACES = ['center', 'top', 'bottom'];
const MODES = ['light', 'dark'];
// A picture of 1600 × 1000, so a phone's band crops its sides and a wide one its top and bottom.
const PICTURE = '/quiet-harbours-and-the-lantern-737b017c8a.webp';
const RATIO = 1.6;
// An article's opening, the same band drawn by another part of the renderer: at two heights, in the middle and at the
// bottom, in light mode.
const OPENING_HEIGHTS = ['half', 'full'];
const OPENING_PLACES = ['center', 'bottom'];
const TITLE = 'Make the next step clear';
const DECK = 'Practical support, useful information and a straightforward way to get started.';

const browsers = inEngines();
let server;
before(async () => {
  const styles = designStyles(testDesign());
  const pages = new Map();
  const next = '<section class="kz-band"><div class="kz-band-content"><h2>What follows</h2><p>Some words.</p></div></section>';
  const document = (hero, mode) => `<!doctype html><html lang="en" data-konzilo-mode="${mode}"><head><meta charset="utf-8"><title>Hero</title><style>${styles}</style></head><body>${pageHtml({}, { main: `${hero}${next}` })}</body></html>`;
  const contextOf = (height, place) => pageContext({ design: testDesign({ hero: { picture: 'behind', overlay: 'dark', height, place } }), title: TITLE, warn: () => {} });
  // Each picture has the sizes the renderer writes, as wide as the band draws the picture: with the band's width alone,
  // WebKit draws a picture taller in its proportions than its band from a version it has scaled down to the band's
  // width, and soft.
  const body = htmlToHast(`<p>${DECK}</p><p>A note under the deck.</p><figure><img src="${PICTURE}" srcset="${PICTURE} 1600w" sizes="100vw" alt="A harbour" width="1600" height="1000"></figure>`, { fragment: true });
  for (const height of HEIGHTS) for (const place of PLACES) {
    const hero = renderDirective('hero', {}, body, contextOf(height, place));
    for (const mode of MODES) pages.set(`/hero-${height}-${place}-${mode}.html`, document(hero, mode));
  }
  for (const height of OPENING_HEIGHTS) for (const place of OPENING_PLACES) {
    const ctx = contextOf(height, place);
    const opening = articleOpening(ctx, { data: { headline: TITLE, standfirst: DECK }, picture: { src: PICTURE, srcset: `${PICTURE} 1600w`, sizes: pictureSizes(ctx.design, 'band', { height, ratio: RATIO }), width: 1600, height: 1000, alt: 'A harbour' } });
    pages.set(`/opening-${height}-${place}-light.html`, document(opening, 'light'));
  }
  server = await serve(fileURLToPath(new URL('../../site-template/demo-content/media/', import.meta.url)), { pages });
}, { timeout: 120000 });
after(() => server?.close());

// That a page's hero, `/<page>.html`, draws its picture behind its text as a CSS background of the band would be, in each engine
// at a phone's and a wide window: the same box, crop and place, under the scrim and the text.
async function fillsAsBackground(t, pages) {
  for (const [name, browser] of browsers) for (const [width, height] of WINDOWS) {
    const context = await browser.newContext({ viewport: { width, height } });
    const tab = await context.newPage();
    try {
      for (const page of pages) {
        const label = `${name} ${width} × ${height}, ${page}`;
        await tab.goto(`${server.origin}/${page}.html`);
        // WebKit decodes a large picture apart from the page and draws it once it is done.
        await tab.evaluate(() => document.querySelector('.kz-band-picture').decode());
        const drawn = await tab.evaluate(() => {
          const hero = document.querySelector('.kz-hero');
          const image = hero.querySelector('.kz-band-picture');
          const box = (node) => {
            const { left, top, width, height } = node.getBoundingClientRect();
            return { left, top, width, height };
          };
          const heading = hero.querySelector('.kz-heading-group-heading').getBoundingClientRect();
          const { objectFit, objectPosition } = getComputedStyle(image);
          const met = document.elementFromPoint(heading.left + 4, heading.top + heading.height / 2);
          return {
            hero: box(hero), image: box(image), objectFit, objectPosition, onTop: Boolean(met?.closest('.kz-heading-group-heading')),
            // Covering the band, the picture runs past it across or down, whichever its proportions are narrower in.
            across: image.naturalWidth / image.naturalHeight > hero.clientWidth / hero.clientHeight,
          };
        });
        for (const side of ['left', 'top', 'width', 'height']) assert.ok(Math.abs(drawn.image[side] - drawn.hero[side]) < 0.5, `${label}: the picture's ${side} is the band's, ${drawn.image[side]}, not ${drawn.hero[side]}`);
        assert.equal(drawn.objectFit, 'cover', label);
        assert.equal(drawn.objectPosition, '50% 50%', label);
        assert.ok(drawn.onTop, `${label}: the heading stands over the picture`);
        const now = decodePng(await steady(tab.locator('.kz-hero'), { animations: 'disabled' }));
        // The same hero with its picture as a CSS background: the Surface's even scrim over the
        // picture in the middle, the picture alone under the fade at the top and the bottom, covering the band from its
        // centre. An engine starts a background at a whole pixel and may start an <img> between two, so the background is
        // also drawn up to half a pixel either way along the picture's run past the band, by quarters.
        await tab.evaluate(() => document.querySelector('.kz-hero .kz-band-picture').remove());
        // The background's picture decoded before it is set, so that the engine has it to draw at once.
        await tab.evaluate(async (source) => {
          const picture = new Image();
          picture.src = source;
          await picture.decode();
        }, PICTURE);
        let distance = Infinity;
        for (const shift of [0, 0.25, -0.25, 0.5, -0.5]) {
          await tab.evaluate(([source, offset, across]) => {
            const hero = document.querySelector('.kz-hero');
            const even = (hero.dataset.konziloPlace ?? 'center') === 'center';
            hero.style.backgroundImage = `${even ? 'linear-gradient(var(--kz-scrim), var(--kz-scrim)), ' : ''}url("${source}")`;
            hero.style.backgroundSize = 'cover';
            hero.style.backgroundPosition = across ? `calc(50% + ${offset}px) 50%` : `50% calc(50% + ${offset}px)`;
          }, [PICTURE, shift, drawn.across]);
          // Drawn alike twice, so the engine has drawn the background at its new place.
          distance = Math.min(distance, apart(now, decodePng(await steady(tab.locator('.kz-hero'), { animations: 'disabled' }))));
          if (distance <= ALIKE) break;
        }
        t.diagnostic(`${label}: ${distance.toFixed(2)}`);
        assert.ok(distance <= ALIKE, `${label}: a square of the hero is ${distance.toFixed(2)} levels from the background's`);
      }
    } finally {
      await context.close();
    }
  }
}

test('a picture behind a hero\'s text fills the band exactly as a CSS background would, under the scrim and the text, at every height and place, in both modes', { timeout: 600000 }, async (t) => {
  await fillsAsBackground(t, HEIGHTS.flatMap((share) => PLACES.flatMap((place) => MODES.map((mode) => `hero-${share}-${place}-${mode}`))));
});

test('an article opening\'s picture behind the text fills the band as a hero\'s does', { timeout: 600000 }, async (t) => {
  await fillsAsBackground(t, OPENING_HEIGHTS.flatMap((share) => OPENING_PLACES.map((place) => `opening-${share}-${place}-light`)));
});
