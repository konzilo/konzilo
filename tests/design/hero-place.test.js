// Where a hero's text and its picture stand, in every picture, height and place a design offers, and how high the hero
// grows for them: each drawn as the design's own choice, in Chromium, on a wide window and a phone.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { designStyles } from '../../src/design/draw.js';
import { headerHtml } from '../../src/design/frame/header-html.js';
import { pageHtml } from '../../src/design/frame/page-html.js';
import { renderMarkdown, testDesign } from '../lib/design.js';
import { picture as drawn } from './lib/designs.js';
import { openBrowser } from './lib/engines.js';

const BESIDE = ['start', 'end', 'start-bleed', 'end-bleed'];
const PICTURES = ['none', 'behind', ...BESIDE];
const SHARES = { third: 1 / 3, half: 1 / 2, 'two-thirds': 2 / 3, full: 1 };
const PLACES = ['top', 'center', 'bottom'];
const WIDE = [1440, 900];
const PHONE = [390, 844];

let browser;
before(async () => { browser = await openBrowser('chromium'); }, { timeout: 120_000 });
after(() => browser.close());

const PICTURE = drawn(1600, 900, '#58716a');
const WORDS = '::eyebrow[A clear direction]\n\nPractical support, useful information and a straightforward way to get started, for a small garden and a large one.\n\n- **[Get started](#go)**';
const hero = ({ picture, height = 'half', place = 'center', align = 'start' }, { title = 'Make the next step clear', words = WORDS } = {}) => renderMarkdown(
  `::::hero\n\n${words}${picture === 'none' ? '' : '\n\n![](../media/garden.png)'}\n\n::::`,
  { design: testDesign({ hero: { picture, height, place, align } }), title },
).replace('/_astro/garden.png', PICTURE);

// Draws each hero in turn as a page's opening and reads where its parts stand.
async function measured(heroes, [width, height], { header = false, dir = 'ltr' } = {}) {
  const context = await browser.newContext({ viewport: { width, height } });
  try {
    const tab = await context.newPage();
    const above = header ? headerHtml({ identity: { label: 'Example', href: '#home', name: 'Example' }, menu: [{ label: 'Products', href: '#products' }], linkMenu: true, attachment: 'sticky', start: 'under' }) : '';
    const next = '<section class="kz-band"><div class="kz-band-content"><h2>What follows</h2><p>Some words.</p></div></section>';
    await tab.setContent(`<!doctype html><html lang="en" dir="${dir}" data-konzilo-mode="light"><head><meta charset="utf-8"><title>Hero</title><style>${designStyles(testDesign())}</style></head><body data-konzilo-surface="page">${pageHtml({}, { header: above, main: next })}</body></html>`);
    return await tab.evaluate((all) => {
      const rect = (part) => {
        if (!part) return null;
        const { left, right, top, bottom, width, height } = part.getBoundingClientRect();
        return { left, right, top, bottom, width, height };
      };
      const main = document.querySelector('main');
      const probe = main.appendChild(document.createElement('div'));
      const block = (length) => { probe.style.cssText = `block-size: ${length}`; return probe.getBoundingClientRect().height; };
      const header = block('var(--kz-header-height)');
      probe.style.cssText = 'inline-size: var(--kz-layout-content-area); margin-inline: auto';
      const { left, right } = probe.getBoundingClientRect();
      probe.remove();
      return all.map((html) => {
        main.querySelector('.kz-hero')?.remove();
        main.insertAdjacentHTML('afterbegin', html);
        const node = main.querySelector('.kz-hero');
        const style = getComputedStyle(node);
        const media = node.querySelector('.kz-hero-media');
        return {
          hero: rect(node),
          text: rect(node.querySelector('.kz-hero-text')),
          heading: rect(node.querySelector('.kz-heading-group-heading')),
          deck: rect(node.querySelector('.kz-heading-group-deck')),
          media: rect(media),
          mediaOver: media && getComputedStyle(media, '::after').backgroundImage,
          textAlign: getComputedStyle(node.querySelector('.kz-hero-text')).textAlign,
          above: parseFloat(style.paddingBlockStart),
          below: parseFloat(style.paddingBlockEnd),
          area: { left, right },
          bar: rect(document.querySelector('.kz-header')),
          screen: innerHeight - header,
        };
      });
    }, heroes);
  } finally {
    await context.close();
  }
}
const near = (actual, expected, message, within = 1) => assert.ok(Math.abs(actual - expected) < within, `${message}: ${actual}, not ${expected}`);

// What a picture above the text adds to a hero on a phone: at least 16:9 of its width and the gap under it, less the
// padding a bleeding one reaches through.
const leastPicture = ({ media, text, above }, picture) => media.width * 9 / 16 + (text.top - media.bottom) - (picture.endsWith('-bleed') ? above : 0);

test('a hero has its chosen height unless its text needs more, with even space above and below, and its text stands at its place', { timeout: 120_000 }, async () => {
  const states = PICTURES.flatMap((picture) => Object.keys(SHARES).flatMap((height) => PLACES.map((place) => ({ picture, height, place }))));
  for (const [text, written] of Object.entries({ whole: {}, short: { title: 'Short', words: 'Words.' } })) for (const window of [WIDE, PHONE]) {
    const found = await measured(states.map((state) => hero(state, written)), window);
    for (const [at, { picture, height, place }] of states.entries()) {
      const shown = found[at];
      const label = `${text} text, ${window[0]} px, ${picture}, ${height}, ${place}`;
      const stacked = window === PHONE && BESIDE.includes(picture);
      const [above, below] = [shown.text.top - shown.hero.top, shown.hero.bottom - shown.text.bottom];
      near(shown.above, shown.below, `${label}: even padding`);
      // Beside the text a picture adds nothing; above it, on a phone, its least height and the gap under it.
      const needed = shown.text.height + 2 * shown.below + (stacked ? leastPicture(shown, picture) : 0);
      const wanted = shown.screen * SHARES[height];
      near(shown.hero.height, Math.max(wanted, needed), `${label}: the chosen ${wanted} or what it holds, ${needed}`);
      if (text === 'short' && !stacked) near(shown.hero.height, wanted, `${label}: short text leaves the chosen height`);
      assert.ok(above >= shown.above - 1 && below >= shown.below - 1, `${label}: the text keeps the padding`);
      // On a phone a picture above the text takes the rest, so the text stands at the foot whatever its place.
      if (stacked || place === 'bottom') near(below, shown.below, `${label}: at the foot`);
      else if (place === 'top') near(above, shown.above, `${label}: at the top`);
      else near(above, below, `${label}: in the middle`, 2);
    }
  }
});

test('a picture beside the text has its half of the content width or runs out to the window, and right to left mirrors both', { timeout: 120_000 }, async () => {
  const states = BESIDE.flatMap((picture) => ['half', 'full'].flatMap((height) => PLACES.map((place) => ({ picture, height, place }))));
  const heroes = states.map((state) => hero(state));
  for (const dir of ['ltr', 'rtl']) {
    const found = await measured(heroes, WIDE, { dir });
    for (const [at, { picture, height, place }] of states.entries()) {
      const shown = found[at];
      const label = `${dir}, ${picture}, ${height}, ${place}`;
      const bleeds = picture.endsWith('-bleed');
      const right = picture.startsWith('end') === (dir === 'ltr');
      const [inner, outer, farText, farArea] = right
        ? [shown.media.left - shown.text.right, bleeds ? shown.hero.right : shown.area.right, shown.text.left, shown.area.left]
        : [shown.text.left - shown.media.right, bleeds ? shown.hero.left : shown.area.left, shown.text.right, shown.area.right];
      near(farText, farArea, `${label}: the text stands at the other end of the content width`, 2);
      assert.ok(inner > 0, `${label}: beside the picture`);
      near(right ? shown.media.right : shown.media.left, outer, `${label}: the picture's outer edge`);
      const middle = (shown.area.left + shown.area.right) / 2;
      near((right ? shown.media.left : shown.media.right) - middle, (right ? 1 : -1) * inner / 2, `${label}: the two meet round the middle of the content width`, 2);
      near(shown.media.top, shown.hero.top + (bleeds ? 0 : shown.above), `${label}: the picture's top`);
      near(shown.media.bottom, shown.hero.bottom - (bleeds ? 0 : shown.below), `${label}: the picture's foot`);
    }
  }
});

test('on a phone a picture stands above the text, never less than 16:9 of its width, and takes what the text leaves', { timeout: 120_000 }, async () => {
  for (const width of [390, 320]) for (const picture of BESIDE) {
    const found = await measured(Object.keys(SHARES).map((height) => hero({ picture, height })), [width, PHONE[1]]);
    for (const [at, height] of Object.keys(SHARES).entries()) {
      const shown = found[at];
      const label = `${width} px, ${picture}, ${height}`;
      const least = shown.media.width * 9 / 16;
      assert.ok(shown.media.bottom <= shown.text.top - 1, `${label}: above the text, with a gap`);
      assert.ok(shown.media.height >= least - 1, `${label}: ${shown.media.height} high and ${shown.media.width} wide`);
      if (shown.hero.height > shown.text.height + 2 * shown.below + leastPicture(shown, picture) + 1) assert.ok(shown.media.height > least + 1, `${label}: it takes the rest`);
      if (picture.endsWith('-bleed')) {
        near(shown.media.width, shown.hero.width, `${label}: out to both edges`);
        near(shown.media.top, shown.hero.top, `${label}: and the hero's top`);
      } else {
        near(shown.media.left, shown.area.left, `${label}: inside the content width`);
        near(shown.media.right, shown.area.right, `${label}: inside the content width`);
        near(shown.media.top, shown.hero.top + shown.above, `${label}: below the padding`);
      }
    }
    assert.ok(found.at(-1).hero.height > found[0].hero.height, `${width} px, ${picture}: a larger share makes a taller hero`);
  }
});

test('with no picture beside it the text moves across the content width as one block, its lines beginning together', { timeout: 120_000 }, async () => {
  for (const picture of ['none', 'behind']) for (const dir of ['ltr', 'rtl']) {
    const [start, centre, end] = await measured(['start', 'center', 'end'].map((align) => hero({ picture, align, height: 'two-thirds' })), WIDE, { dir });
    const [first, last] = dir === 'ltr' ? ['left', 'right'] : ['right', 'left'];
    near(start.text[first], start.area[first], `${dir}, ${picture}: at the start`);
    near((centre.text.left + centre.text.right) / 2, (centre.area.left + centre.area.right) / 2, `${dir}, ${picture}: in the middle`);
    near(end.text[last], end.area[last], `${dir}, ${picture}: at the end`);
    for (const shown of [start, centre, end]) {
      near(shown.heading[first], shown.text[first], `${dir}, ${picture}: the heading begins with the block`);
      near(shown.deck[first], shown.text[first], `${dir}, ${picture}: and so does the deck`);
      near(shown.text.width, start.text.width, `${dir}, ${picture}: the block keeps its width`);
      assert.equal(shown.textAlign, 'start');
    }
  }
  const [start, end] = await measured(['start', 'end'].map((align) => hero({ picture: 'end', align })), WIDE);
  assert.deepEqual(end.text, start.text, 'beside a picture the text has its half, whatever the design says of the block');
});

test('under a header that lies over the hero, the text and a picture in the content width clear it, and a picture out to the window runs under it', { timeout: 120_000 }, async () => {
  const states = PICTURES.flatMap((picture) => PLACES.map((place) => ({ picture, place, height: 'two-thirds' })));
  const found = await measured(states.map((state) => hero(state)), WIDE, { header: true });
  for (const [at, { picture, place }] of states.entries()) {
    const shown = found[at];
    const label = `${picture}, ${place}`;
    near(shown.hero.top, 0, `${label}: the header lies over the hero`);
    assert.ok(shown.bar.bottom > 50, `${label}: the header takes its room`);
    assert.ok(shown.text.top >= shown.bar.bottom + 10, `${label}: the text clears the header`);
    if (picture.endsWith('-bleed')) {
      near(shown.media.top, 0, `${label}: the picture runs to the hero's top`);
      near(shown.media.bottom, shown.hero.bottom, `${label}: and to its foot`);
      assert.match(shown.mediaOver, /linear-gradient/, `${label}: and the header's words have the hero's colour to stand on`);
    } else if (BESIDE.includes(picture)) {
      assert.ok(shown.media.top >= shown.bar.bottom + 10, `${label}: the picture stays below the header`);
      assert.equal(shown.mediaOver, 'none');
    }
  }
});
