// The widths and sizes in which a design draws its pictures: what Konzilo says of each, against how wide the design's
// stylesheets draw it, worked out by hand at every window from a phone's to a very wide screen's, and the lengths both
// stand on against the stylesheets themselves. That the browsers draw them so is held by tests/design/image-sizes.test.js,
// and what each part of a page writes on its pictures by design-image-parts.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WIDEST } from '../src/astro/image-versions.js';
import defaultDesign from '../src/design/default/design.json' with { type: 'json' };
import {
  ACCORDION, BADGE, CARD, FEATURED, GALLERY, HEADER, HERO_HEIGHTS, HERO_STACKED, LOGO, LOGOS, OFFER, ONE_POST, ROW,
  SECTION, SWITCH, SYMBOL, bandPictureSizes, heroPictureOf, imageContexts, pictureSizes, seriesPicture,
  teaserPictures,
} from '../src/design/images.js';
import {
  A4, bodySize, contentArea, DESIGNS, DRAWN, featuredItem, gaps, KNOWN, knownPlaces, knownRow, ladderOf, listPlaces,
  onePost, otherPictures, PHOTO, photos, rowCover, rowPicture, seriesItem, sizesAt, sizesIn, teaserIn, TEASERS,
  widestItem, widestWithin,
} from './design/lib/image-widths.js';

const css = (file) => readFileSync(new URL(`../src/design/css/${file}`, import.meta.url), 'utf8');
// What a function gives for the same arguments, worked out once: the same picture is held in many windows.
const once = (work) => {
  const done = new Map();
  return (...given) => {
    const key = JSON.stringify(given);
    if (!done.has(key)) done.set(key, work(...given));
    return done.get(key);
  };
};

test('a body\'s image is as wide as the reading column, Narrow on a wide window', () => {
  const { body } = imageContexts(defaultDesign);
  assert.equal(body.sizes, '(min-width: 48.6363rem) 45rem, calc(94.2858vw - 0.8572rem)');
  assert.equal(body.ratio, undefined, 'a body\'s image is drawn whole');
});

// The windows' heights a context's drawing is held at: the hero's grows with the window's height, the others do not.
const HEIGHTS = { hero: [420, 900, 1600] };
test('each context\'s sizes is the width the design draws its image at, at every window from a phone to a wide screen', () => {
  for (const [name, r] of Object.entries(DESIGNS)) {
    const contexts = imageContexts(r);
    for (const [context, drawn] of Object.entries(DRAWN)) {
      for (const high of HEIGHTS[context] ?? [900]) {
        for (let px = 320; px <= 3200; px += 0.25) {
          const said = sizesAt(contexts[context].sizes, px, high);
          const why = `${name}, ${context} at ${px} × ${high}px: sizes says ${said}, the design draws ${drawn(r, px, high)}`;
          assert.ok(said > drawn(r, px, high) - 0.05, why);
          // Where the drawing jumps, as a series changes its columns, the CSS's rounded numbers and the words' exact
          // ones may part by a hair, and there the wider of the two holds.
          const jumps = Math.abs(drawn(r, px - 0.1, high) - drawn(r, px + 0.1, high)) > 1;
          if (!jumps) assert.ok(said < drawn(r, px, high) + 0.05, why);
        }
      }
    }
  }
});

// The hero context counts a picture of 16:9, cropped to cover the hero's box at the design's height, as an article's
// opening draws one, so a hero the core draws loads a version that covers any picture no wider.
test('the hero context says how wide a picture of 16:9 is drawn, cropped to cover the hero\'s box at the design\'s height', () => {
  const r = DESIGNS.default;
  // Behind the text, half the window high: on a phone 390 × 844 the picture is drawn 750 px wide, nearly twice the
  // band's width, and on a wide screen 1440 × 900 as wide as the band.
  const { hero: context } = imageContexts(r);
  assert.equal(context.sizes, 'max(100vw, 88.8889vh)');
  assert.equal(Math.round(sizesAt(context.sizes, 390, 844)), 750);
  assert.equal(sizesAt(context.sizes, 1440, 900), 1440);
  assert.deepEqual(context, heroPictureOf(r, { ratio: 16 / 9 }));
  for (const name of ['other', 'small', 'large', 'none']) assert.deepEqual(imageContexts(DESIGNS[name]).hero, heroPictureOf(DESIGNS[name], { ratio: 16 / 9 }), name);
});

test('each context\'s picture is so wide on a phone and on a wide screen, in the default design with a hero half the window high', () => {
  const said = (px, high) => Object.fromEntries(Object.entries(imageContexts(DESIGNS.default)).map(([context, { sizes }]) => [context, Math.round(sizesAt(sizes, px, high))]));
  assert.deepEqual(said(390, 844), { body: 354, gallery: 354, lightbox: 390, hero: 750, card: 354 });
  assert.deepEqual(said(1440, 900), { body: 720, gallery: 350, lightbox: 1440, hero: 1440, card: 575 });
});

test('a gallery\'s pictures are drawn in its widest columns, cropped to 4:3, as the design crops them', () => {
  const { gallery } = imageContexts(DESIGNS.default);
  // One column up to a window of 27.5585rem, then two, from a 32nd of a pixel on, which every engine tells apart, until the column is Narrow, and the gap still grows to 90rem.
  assert.equal(gallery.sizes, '(min-width: 89.9776rem) 21.875rem, (min-width: 48.6363rem) calc(21.9553rem - 0.0893vw), (min-width: 27.5604rem) calc(47.0536vw - 0.9733rem), calc(94.2858vw - 0.8572rem)');
  assert.equal(gallery.ratio, '4:3');
  assert.deepEqual(gallery.widths, [360, 509, 720, 1018]);
});

test('a card\'s, a hero\'s and the lightbox\'s pictures are cropped to no ratio, the lightbox\'s and a hero\'s behind its text across the window', () => {
  const { lightbox, hero: opening, card } = imageContexts(DESIGNS.default);
  assert.ok(!('ratio' in lightbox) && !('ratio' in opening), 'the core takes no ratio for the lightbox, and none means the image\'s own');
  // A card crops its picture to 16:9, but a person's card to a square and a card with its picture behind to the card's
  // own height, so a crop to any one ratio would be cropped again, and a square lose its sides.
  assert.ok(!('ratio' in card), 'a card\'s picture is cropped by its card alone');
  assert.match(css('card.css'), /\.kz-card\[data-konzilo-variant="person"\] > \.kz-card-picture \{ aspect-ratio: 1; \}/);
  assert.match(css('cards.css'), /\.kz-cards\[data-konzilo-picture="behind"\] \.kz-card > \.kz-card-picture \{ aspect-ratio: auto; \}/);
  assert.match(css('band.css'), /\.kz-cards\[data-konzilo-picture="behind"\] \.kz-card > \.kz-card-picture \{ z-index: -2; max-inline-size: none; object-fit: cover; object-position: center; \}/);
  assert.equal(lightbox.sizes, '100vw');
  // The context counts a picture of 16:9 behind the text, the band's width or as wide as half the window's height makes
  // it, as a Hero of that height says for one.
  assert.equal(opening.sizes, bandPictureSizes({ height: 'half', ratio: 16 / 9 }));
  // Up to the cap, the master's longest side, which a hero across a wide, dense screen gets and no more.
  assert.deepEqual(lightbox.widths, [360, 509, 720, 1018, 1440, 2036, 2520]);
  assert.deepEqual(opening.widths, lightbox.widths);
  // Two columns of the content area at the most, 575 px on a wide window, so 1150 at density 2.
  assert.deepEqual(card.widths, [360, 509, 720, 1018, 1440]);
  // Beside the text too, a picture of 16:9 grows with the window's height, up to the cap.
  assert.deepEqual(imageContexts(DESIGNS.none).hero.widths, lightbox.widths);
});

test('a sizes says its windows by min-width alone, which every engine reads and which holds no angle bracket for a reader of the HTML to stop at', () => {
  for (const [name, r] of Object.entries(DESIGNS)) {
    for (const [context, { sizes }] of Object.entries(imageContexts(r))) assert.doesNotMatch(sizes, /[<>]/, `${name}, ${context}: ${sizes}`);
  }
});

test('a sizes has no stretch of windows narrower than a hundredth of a rem, where two of the design\'s clamps end together', () => {
  for (const [name, r] of Object.entries(DESIGNS)) {
    for (const [context, { sizes }] of Object.entries(imageContexts(r))) {
      const edges = [...sizes.matchAll(/\(min-width: ([\d.]+)rem\)/g)].map((match) => Number(match[1]));
      edges.forEach((edge, i) => assert.ok(i === 0 || edges[i - 1] - edge >= 0.01, `${name}, ${context}: ${sizes}`));
    }
  }
});

test('a body\'s widths are steps of one ladder from Narrow, from a phone at density 1 to the widest drawing at density 2', () => {
  assert.deepEqual(imageContexts(DESIGNS.default).body.widths, [360, 509, 720, 1018, 1440]);
  assert.deepEqual(imageContexts(DESIGNS.other).body.widths, [396, 560, 792, 1120]);
});

test('the lengths the CSS draws by, not the design file, are the CSS\'s own', () => {
  const gallery = css('core.css');
  assert.match(gallery, new RegExp(`\\.kz-gallery \\{\\n\\s+--kz-series-minimum: ${GALLERY.minimum}rem;`));
  assert.match(gallery, new RegExp(`\\.kz-gallery > figure img \\{[^}]*aspect-ratio: ${GALLERY.ratio.replace(':', ' / ')};[^}]*object-fit: cover;`));
  assert.match(css('cards.css'), new RegExp(`:is\\(\\.kz-card-grid\\.kz-cards, \\.kz-timeline, \\.kz-reasons\\) \\{\\n\\s+--kz-series-minimum: ${CARD.minimum}rem;`));
  for (const file of ['core.css', 'cards.css']) {
    assert.ok(css(file).includes(`min(100%, (2 * var(--kz-series-minimum) + var(--kz-series-gap) - 100%) * ${SWITCH})`), file);
  }
  assert.match(css('hero.css'), new RegExp(`@media \\(width <= ${HERO_STACKED}rem\\) \\{\\n\\s+\\.kz-hero\\[data-konzilo-picture\\] > \\.kz-hero-content`));
});

test('the lengths the CSS draws the pictures from a body by are the CSS\'s own', () => {
  const sectionCss = css('section.css');
  assert.match(sectionCss, new RegExp(`@media \\(width >= ${SECTION.beside}rem\\) \\{\\n\\s+/\\* Rule 1: a picture first\\.`));
  assert.match(sectionCss, new RegExp(`@media \\(width >= ${SECTION.wide}rem\\) \\{\\n\\s+/\\* Rule 4: a head and an accordion alone\\.`));
  assert.equal(SECTION.share, 3 / 5);
  assert.equal((sectionCss.match(/grid-template-columns: minmax\(0, 2fr\) minmax\(0, 3fr\);/g) ?? []).length, 3, 'rules 2, 4 and 5');
  assert.ok(sectionCss.includes(`grid-template-columns: repeat(auto-fit, minmax(min(100%, ${SECTION.columns}rem), 1fr));`));
  assert.match(sectionCss, new RegExp(`max-inline-size: min\\(100%, var\\(--kz-section-offer-size, ${OFFER.narrow}rem\\)\\)`));
  assert.ok(sectionCss.includes(`--kz-section-offer-size: ${OFFER.wide}rem;`));
  assert.ok(sectionCss.includes(`.kz-section-badges img { display: block; inline-size: auto; block-size: auto; max-block-size: ${BADGE.height}rem; max-inline-size: ${BADGE.widest}rem;`));
  assert.ok(css('hero.css').includes(`.kz-hero-logo { display: block; justify-self: start; inline-size: auto; block-size: auto; max-block-size: ${LOGO.height}rem; max-inline-size: min(100%, ${LOGO.widest}rem);`));
  const logos = css('logos.css');
  assert.ok(logos.includes(`--kz-logo-height: ${LOGOS.height};`));
  assert.ok(logos.includes(`max-inline-size: min(${LOGOS.widest} * var(--kz-logo-height), 100%)`));
  const cards = css('cards.css');
  assert.ok(cards.includes(`inline-size: calc(${SYMBOL.itemBox} * ${SYMBOL.size} * var(--kz-type-heading-2-size));\n    block-size: calc(${SYMBOL.size} * var(--kz-type-heading-2-size));`));
  assert.ok(cards.includes(`inline-size: ${SYMBOL.size}em;\n    block-size: ${SYMBOL.size}em;`));
  const accordion = css('accordion.css');
  // An answer pads with the inline padding it states for a table to reach across.
  assert.ok(accordion.includes(`.kz-accordion-content { --kz-part-inline-start: ${ACCORDION.padding / 2}em; --kz-part-inline-end: ${ACCORDION.padding / 2}em; padding-block-end: 1em; padding-inline: var(--kz-part-inline-start) var(--kz-part-inline-end); }`));
  const indent = ACCORDION.questions - ACCORDION.padding / 2;
  assert.ok(accordion.includes(`--kz-part-inline-start: calc(${indent}em - var(--kz-accordion-rule-place) - var(--kz-accordion-rule-width));\n    position: relative;\n    padding-inline: ${indent}em var(--kz-part-inline-end);`));
  // A picture cropped to cover its box: a card's at 16:9, or behind its text at least 20rem high; a section's photo up to
  // a square and 85svh beside the text, and corner to corner as tall as its band, up to 85svh beside text no taller; and
  // a hero's at least its share of the window less the header (card.css, cards.css, section.css, hero.css).
  assert.ok(css('card.css').includes('.kz-card-picture { display: block; inline-size: 100%; aspect-ratio: 16 / 9; object-fit: cover;'));
  assert.equal(CARD.box, 9 / 16);
  assert.ok(cards.includes(`justify-content: flex-end;\n    min-block-size: ${CARD.behind}rem;`));
  assert.ok(sectionCss.includes(`min-block-size: min(100%, 100cqi, ${SECTION.most * 100}svh);`));
  assert.ok(sectionCss.includes(`max-block-size: ${SECTION.most * 100}svh;`));
  const heroCss = css('hero.css');
  for (const [height, share] of Object.entries(HERO_HEIGHTS)) {
    const written = { 1: '', [1 / 3]: ' / 3', [1 / 2]: ' / 2', [2 / 3]: ' * 2 / 3' }[share];
    assert.ok(heroCss.includes(`.kz-hero[data-konzilo-height="${height}"] { --kz-hero-height: ${written ? 'calc(' : ''}var(--kz-hero-screen, calc(100svh - var(--kz-header-height)))${written}${written ? ')' : ''}; }`), height);
  }
  // The header's height, which a hero's picture bleeding beside its text reaches over (header.css).
  const header = css('header.css');
  assert.ok(header.includes(`--kz-header-height: calc(max(${HEADER.least}rem, var(--kz-header-identity) + ${2 * HEADER.padding}rem) + ${HEADER.hairline}rem);`));
  assert.ok(header.includes(`--kz-header-cap: ${HEADER.cap};`));
  assert.ok(header.includes(`--kz-header-slogan-gap: ${HEADER.gap}rem;`) && header.includes(`calc(var(--kz-header-logo) + ${HEADER.gap}rem + var(--kz-header-name))`));
});

test('every context\'s widths cover it from the narrowest window at density 1 to its widest drawing at density 2, up to the cap, and no two widths of a design are near duplicates', () => {
  for (const [name, r] of Object.entries(DESIGNS)) {
    const contexts = imageContexts(r);
    const all = [...new Set(Object.values(contexts).flatMap(({ widths }) => widths))].sort((a, b) => a - b);
    all.forEach((one, i) => assert.ok(i === 0 || all[i - 1] < 0.9 * one, `${name}: ${all[i - 1]} and ${one} are within a tenth`));
    assert.equal(all.at(-1), WIDEST, `${name}: the cap is the widest`);
    for (const [context, drawn] of Object.entries(DRAWN)) {
      const { widths } = contexts[context];
      // At its narrowest on the narrowest window, and the lowest, where a hero's picture is drawn as wide as its box;
      // growing with the window's width or, a hero's, its height, up to the cap.
      const narrowest = drawn(r, 320, 0);
      let widest = 0;
      for (let px = 320; px <= 3200; px += 1) widest = Math.max(widest, drawn(r, px));
      const growing = drawn(r, 3200) > drawn(r, 3100) || drawn(r, 3200, 1e4) > drawn(r, 3200, 900);
      const most = growing ? WIDEST : Math.min(2 * widest, WIDEST);
      const why = `${name}, ${context}: ${widths} for ${narrowest} at the narrowest and ${most} at the most`;
      assert.ok(widths[0] >= narrowest && all.filter((one) => one < widths[0]).every((one) => one < narrowest), why);
      assert.ok(widths.at(-1) >= most && widths.slice(0, -1).every((one) => one < most), why);
      assert.deepEqual(widths, all.filter((one) => one >= widths[0] && one <= widths.at(-1)), `${name}, ${context}: every step between`);
    }
  }
});

test('a series\' picture says the widest an item of so many is drawn in any place a series stands in, at every window', () => {
  for (const [name, r] of Object.entries(DESIGNS)) {
    for (const count of [1, 2, 3, 4, 5, 6, 7, 9, 10, 12]) {
      const { sizes } = seriesPicture(r, count, { ratio: PHOTO });
      for (let px = 320; px <= 3200; px += 1.25) {
        const [said, drawn] = [sizesAt(sizes, px), widestItem(r, px, count)];
        const why = `${name}, a series of ${count} at ${px}px: sizes says ${said}, the widest item is ${drawn}`;
        // An answer's 2.5em takes the body size's clamp, whose vw the CSS rounds to four places, two and a half times.
        assert.ok(said > drawn - 0.1, why);
        // Where the widest place changes its columns, the next widest may be a fraction of a pixel narrower, and a
        // width never grows by more than a fifth of a pixel over a fifth of one where it does not jump.
        const jumps = Math.abs(widestItem(r, px - 0.1, count) - widestItem(r, px + 0.1, count)) > 0.3;
        if (!jumps) assert.ok(said < drawn + 0.1, why);
      }
    }
  }
});

test('a series of three or four in a band across a wide window says about as wide as it draws its items, where the card context says two columns', () => {
  const r = DESIGNS.default;
  // 22.9rem and 16.4rem across the band at 90rem; an accordion draws three a little wider, and
  // a section at Narrow draws four in two.
  assert.equal(Math.round(sizesAt(seriesPicture(r, 3, { ratio: PHOTO }).sizes, 1440)), Math.round(widestItem(r, 1440, 3)));
  assert.ok(sizesAt(seriesPicture(r, 3, { ratio: PHOTO }).sizes, 1440) < 24 * 16);
  assert.ok(sizesAt(seriesPicture(r, 4, { ratio: PHOTO }).sizes, 1440) < 21 * 16);
  assert.ok(sizesAt(imageContexts(r).card.sizes, 1440) > 35 * 16);
  // One item takes a column of three, so it says as three do.
  assert.equal(seriesPicture(r, 1, { ratio: PHOTO }).sizes, seriesPicture(r, 3, { ratio: PHOTO }).sizes);
  // Its widths are the ladder's steps that cover it from the narrowest window at density 1 to its widest at density 2.
  const steps = imageContexts(r).lightbox.widths;
  for (const count of [1, 2, 3, 4, 7]) {
    let widest = 0;
    for (let px = 320; px <= 3200; px += 1) widest = Math.max(widest, widestItem(r, px, count));
    const { widths } = seriesPicture(r, count, { ratio: PHOTO });
    const why = `a series of ${count}: ${widths}, for ${widestItem(r, 320, count)} at the narrowest and ${widest} at the widest`;
    assert.equal(widths[0], steps.find((step) => step >= widestItem(r, 320, count)), why);
    assert.equal(widths.at(-1), steps.find((step) => step >= 2 * widest), why);
    assert.deepEqual(widths, steps.filter((step) => step >= widths[0] && step <= widths.at(-1)), why);
  }
  assert.throws(() => seriesPicture(r, 0), /a series of at least one item/);
});

test('a series whose place Konzilo knows says exactly the width an item of so many is drawn at there, at every window, and the widest where it does not', () => {
  for (const name of ['default', 'other', 'small', 'large']) {
    const r = DESIGNS[name];
    for (let count = 1; count <= 12; count++) {
      for (const place of [...KNOWN, undefined]) {
        const { sizes } = seriesPicture(r, count, { ratio: PHOTO, place });
        const at = (px) => (place === undefined ? widestItem(r, px, count) : seriesItem(...knownRow(r, px, place), count));
        for (let px = 320; px <= 3200; px += 1.5) {
          const [said, drawn] = [sizesAt(sizes, px), at(px)];
          const why = `${name}, a series of ${count} ${JSON.stringify(place) ?? 'in an unknown place'} at ${px}px: sizes says ${said}, an item is drawn ${drawn}`;
          // An answer's 2.5em takes the body size's clamp, whose vw the CSS rounds to four places, two and a half times.
          assert.ok(said > drawn - 0.1, why);
          // Where the row changes its columns, the width jumps, and the sizes says the wider for a 32nd of a pixel.
          const jumps = Math.abs(at(px - 0.1) - at(px + 0.1)) > 0.3;
          if (!jumps) assert.ok(said < drawn + 0.1, why);
        }
      }
    }
  }
  // Three cards across a band on a 64rem window are drawn 17.9rem wide, where the widest of their places is a narrower
  // row's one column, 31.11rem.
  const r = DESIGNS.default;
  assert.equal(Math.round(sizesAt(seriesPicture(r, 3, { ratio: PHOTO, place: 'across' }).sizes, 1024) / 16 * 10) / 10, 17.9);
  assert.equal(Math.round(sizesAt(seriesPicture(r, 3, { ratio: PHOTO }).sizes, 1024) / 16 * 100) / 100, 31.11);
  // Its widths are the ladder's steps for that drawing, from the one that covers it on the narrowest window at density 1
  // to the one that covers its widest at density 2: steps √2 apart from Narrow, below it too, and the cap.
  const steps = ladderOf(r);
  for (const place of KNOWN) {
    for (const count of [1, 2, 4, 7]) {
      let widest = 0;
      for (let px = 320; px <= 3200; px += 1) widest = Math.max(widest, seriesItem(...knownRow(r, px, place), count));
      const { widths } = seriesPicture(r, count, { ratio: PHOTO, place });
      const narrowest = seriesItem(...knownRow(r, 320, place), count);
      const why = `${JSON.stringify(place)}, a series of ${count}: ${widths}, for ${narrowest} at the narrowest and ${widest} at the widest`;
      assert.deepEqual(widths, steps.filter((step) => step >= steps.find((one) => one >= narrowest) && step <= steps.find((one) => one >= 2 * widest)), why);
    }
  }
  assert.throws(() => seriesPicture(r, 3, { ratio: PHOTO, place: 'aside' }), /a series stands in no place aside/);
});

test('a series whose place no part says says at least the width an item of so many is drawn at in every place Konzilo knows, at every window', () => {
  for (const [name, r] of Object.entries(DESIGNS)) {
    const places = knownPlaces(r);
    for (let count = 1; count <= 12; count++) {
      const { sizes } = seriesPicture(r, count, { ratio: PHOTO });
      for (let px = 320; px <= 3200; px += 2.5) {
        const said = sizesAt(sizes, px);
        for (const place of places) {
          const drawn = seriesItem(...knownRow(r, px, place), count);
          // An answer's 2.5em takes the body size's clamp, whose vw the CSS rounds to four places, two and a half times.
          assert.ok(said > drawn - 0.1, `${name}, a series of ${count} at ${px}px: sizes says ${said}, an item is drawn ${drawn} ${JSON.stringify(place)}`);
        }
      }
    }
  }
});

test('a teaser whose list\'s place Konzilo knows says exactly the width it is drawn at there, by its presentation', () => {
  for (const name of ['default', 'other', 'small']) {
    const r = DESIGNS[name];
    for (const place of ['across', 'beside', 'corners', 'form', 'narrow', 'columns']) {
      for (const count of [1, 2, 3, 4, 7]) {
        for (const presentation of ['cards', 'filtered', 'featured']) {
          const pictures = teaserPictures(r, presentation, count, photos(count), { place });
          pictures.forEach(({ sizes }, n) => {
            const at = (px) => {
              const [row, gap] = knownRow(r, px, place);
              if (presentation === 'featured') return featuredItem(row, gap, n === 0);
              // A lone teaser of `cards` fills its column beside a quotation (section.css, body="columns").
              if (presentation === 'cards' && count === 1 && place === 'columns') return row;
              return seriesItem(row, gap, count);
            };
            for (let px = 320; px <= 3200; px += 2.5) {
              const [said, drawn] = [sizesAt(sizes, px), at(px)];
              const why = `${name}, ${presentation} of ${count} ${place}, teaser ${n} at ${px}px: sizes says ${said}, drawn ${drawn}`;
              assert.ok(said > drawn - 0.1, why);
              if (Math.abs(at(px - 0.1) - at(px + 0.1)) <= 0.3) assert.ok(said < drawn + 0.1, why);
            }
          });
        }
      }
      // A row's picture in `rows`, by its list's width there, whatever the number of posts, and a document's
      // cover there, which stays beside its words on a phone.
      const [{ sizes: photo }, { sizes: coverSizes }] = teaserPictures(r, 'rows', 2, [PHOTO, A4], { place, covers: [false, true] });
      for (const [kind, sizes, at] of [['picture', photo, (v) => rowPicture(knownRow(r, v, place)[0], v)], ['cover', coverSizes, (v) => rowCover(knownRow(r, v, place)[0])]]) {
        for (let px = 320; px <= 3200; px += 2.5) {
          const [said, drawn] = [sizesAt(sizes, px), at(px)];
          const why = `${name}, rows' ${kind} ${place} at ${px}px: sizes says ${said}, drawn ${drawn}`;
          assert.ok(said > drawn - 0.1, why);
          if (Math.abs(at(px - 0.1) - at(px + 0.1)) <= 0.3) assert.ok(said < drawn + 0.1, why);
        }
      }
    }
  }
  // A list of three across a band on a 64rem window: 17.9rem, as three cards.
  const r = DESIGNS.default;
  assert.equal(teaserPictures(r, 'cards', 3, photos(3), { place: 'across' })[0].sizes, seriesPicture(r, 3, { ratio: PHOTO, place: 'across' }).sizes);
});

test('a teaser in an item says exactly the width it is drawn at in an accordion\'s answer whose place is known, and deeper at least the widest its room lets it be drawn', () => {
  for (const name of ['default', 'other', 'small']) {
    const r = DESIGNS[name];
    for (const place of KNOWN.filter((one) => typeof one !== 'string')) {
      for (const count of [1, 2, 3, 7]) {
        for (const presentation of ['cards', 'filtered', 'featured']) {
          teaserPictures(r, presentation, count, photos(count), { place }).forEach(({ sizes }, n) => {
            const at = (px) => teaserIn(presentation, count, n, ...knownRow(r, px, place), r, px);
            for (let px = 320; px <= 3200; px += 2.5) {
              const [said, drawn] = [sizesAt(sizes, px), at(px)];
              const why = `${name}, ${presentation} of ${count} ${JSON.stringify(place)}, teaser ${n} at ${px}px: sizes says ${said}, drawn ${drawn}`;
              assert.ok(said > drawn - 0.1, why);
              if (Math.abs(at(px - 0.1) - at(px + 0.1)) <= 0.3) assert.ok(said < drawn + 0.1, why);
            }
          });
        }
      }
    }
  }
  const r = DESIGNS.default;
  const deeperPictures = once((presentation, count, within) => teaserPictures(r, presentation, count, photos(count), { place: { within } }));
  for (const px of [320, 390, 600, 768, 1024, 1280, 1440, 1920]) {
    const area = contentArea(r, px);
    const body = bodySize(px);
    const { column } = gaps(r, px);
    for (const count of [1, 2, 3, 4]) {
      for (const presentation of ['cards', 'filtered', 'featured']) {
        // In an accordion whose place no part says, any place an accordion stands in; in a tab, a fact box in a tab, an
        // answer in a tab and a card's words, any row up to its room.
        const accordion = KNOWN.filter((one) => typeof one !== 'string').map((place) => knownRow(r, px, place));
        for (const [within, rows] of [
          [['accordion'], accordion],
          [['tabs'], [[area, column]]], [['tabs', 'aside'], [[area, column]]], [['tabs', 'accordion'], [[area - 1.5 * body, column]]], [[{ series: 2 }], [[widestItem(r, px, 2), column]]],
        ]) {
          deeperPictures(presentation, count, within).forEach(({ sizes }, n) => {
            const said = sizesAt(sizes, px);
            let most = 0;
            for (const [room, gap] of rows) {
              const deeper = within.length > 1 || typeof within[0] !== 'string' || within[0] !== 'accordion';
              for (let row = deeper ? Math.min(room, 100) : room; row <= room; row += 0.25) most = Math.max(most, teaserIn(presentation, count, n, row, gap, r, px));
            }
            assert.ok(said >= most - 0.5, `${presentation} of ${count} ${JSON.stringify(within)}, teaser ${n} at ${px}px: says ${said}, drawn up to ${most}`);
          });
        }
      }
    }
  }
  // An item's place is Konzilo's: one of SERIES_ROWS, an accordion in one of them, or the parts a list stands within.
  assert.throws(() => teaserPictures(r, 'cards', 3, photos(3), { place: 'aside' }), /a series stands in no place aside/);
});

test('a teaser whose place is said is made in the ladder\'s steps from its narrowest drawing at density 1 to its widest there at density 2, no wider', () => {
  for (const name of ['default', 'other']) {
    const r = DESIGNS[name];
    const steps = ladderOf(r);
    for (const place of ['across', 'beside', 'form', 'narrow', 'columns', { accordion: 'beside' }, { accordion: 'head', questions: true }]) {
      for (const [presentation, count] of [['cards', 1], ['cards', 3], ['filtered', 4], ['featured', 3]]) {
        teaserPictures(r, presentation, count, photos(count), { place }).forEach(({ widths }, n) => {
          const at = (px) => {
            const [row, gap] = knownRow(r, px, place);
            return presentation === 'cards' && count === 1 && place === 'columns' ? row : teaserIn(presentation, count, n, row, gap, r, px);
          };
          let most = 0;
          for (let px = 320; px <= 3200; px += 0.5) most = Math.max(most, at(px));
          const why = `${name}, ${presentation} of ${count} ${JSON.stringify(place)}, teaser ${n}: ${widths}, for ${at(320)} at the narrowest and ${most} at the widest`;
          assert.equal(widths[0], steps.find((step) => step >= at(320)), why);
          assert.equal(widths.at(-1), steps.find((step) => step >= Math.min(2 * most, WIDEST)), why);
        });
      }
    }
  }
  // The latest post of `featured` beside a section's photo is drawn at most 36rem wide in the default design, so it needs
  // no step above 1440 px at density 2, where the widest place a list stands in, across a band, asks for 2036 px.
  const r = DESIGNS.default;
  const [beside, widest] = [teaserPictures(r, 'featured', 3, photos(3), { place: 'beside' })[0], teaserPictures(r, 'featured', 3, photos(3))[0]];
  assert.deepEqual([beside.widths.at(-1), widest.widths.at(-1)], [1440, 2036]);
});

test('the teaser of a list that asked for one post says exactly the width it is drawn at beside its words or stacked, in each place known, and at least the widest where none is or deeper', () => {
  for (const name of ['default', 'other', 'small', 'large']) {
    const r = DESIGNS[name];
    for (const presentation of ['cards', 'featured']) {
      for (const place of [...KNOWN, undefined, { within: ['tabs'] }, { within: ['accordion'] }]) {
        const [{ sizes, widths }] = teaserPictures(r, presentation, 1, [PHOTO], { place, number: 1 });
        const rows = (px) => {
          if (place === undefined) return listPlaces(r, px);
          if (place.within?.[0] === 'tabs') return Array.from({ length: 200 }, (_, k) => contentArea(r, px) * (k + 1) / 200);
          if (place.within) return knownPlaces(r).map((one) => knownRow(r, px, one)[0]);
          return [knownRow(r, px, place)[0]];
        };
        const at = (px) => Math.max(...rows(px).map((row) => onePost(row, gaps(r, px).column)));
        let most = 0;
        for (let px = 320; px <= 3200; px += 2.5) {
          const [said, drawn] = [sizesAt(sizes, px), at(px)];
          most = Math.max(most, drawn);
          const why = `${name}, ${presentation} of one asked ${JSON.stringify(place)} at ${px}px: sizes says ${said}, drawn ${drawn}`;
          assert.ok(said > drawn - 0.5, why);
          const exact = place !== undefined && !place.within;
          if (exact && Math.abs(at(px - 0.1) - at(px + 0.1)) <= 0.3) assert.ok(said < drawn + 0.1, why);
        }
        if (place !== undefined && !place.within) {
          const steps = ladderOf(r);
          const why = `${name}, ${presentation} ${JSON.stringify(place)}: ${widths}`;
          assert.equal(widths[0], steps.find((step) => step >= at(320)), why);
          assert.equal(widths.at(-1), steps.find((step) => step >= Math.min(2 * most, WIDEST)), why);
        }
      }
    }
  }
  // Across a band on a 90rem window in the default design: half its 75rem less half the column gap, where a lone card
  // of a series takes a third of it.
  const r = DESIGNS.default;
  const [one] = teaserPictures(r, 'cards', 1, [16 / 9], { place: 'across', number: 1 });
  assert.equal(Math.round(sizesAt(one.sizes, 1440) / 16 * 100) / 100, Math.round((75 * 16 - gaps(r, 1440).column) / 2 / 16 * 100) / 100);
  assert.equal(teaserPictures(r, 'featured', 1, [16 / 9], { place: 'across', number: 1 })[0].sizes, one.sizes);
  // A list that asked for one post and drew more, which no core does, or filtered, draws as every other list.
  assert.equal(teaserPictures(r, 'filtered', 1, [PHOTO], { place: 'across', number: 1 })[0].sizes, teaserPictures(r, 'filtered', 1, [PHOTO], { place: 'across' })[0].sizes);
  assert.deepEqual(teaserPictures(r, 'cards', 2, photos(2), { place: 'across', number: 1 }), teaserPictures(r, 'cards', 2, photos(2), { place: 'across' }));
});

test('each other picture Konzilo draws from a body says the width its CSS draws it at, at every window', () => {
  for (const [name, r] of Object.entries(DESIGNS)) {
    for (const { picture, options, drawn } of otherPictures(r)) {
      const sizes = pictureSizes(r, picture, options);
      // Every half pixel of a window 900 px tall, and every few pixels of a short and a tall one.
      for (const [high, step] of [[900, 0.5], [420, 3.25], [1600, 3.25]]) {
        for (let px = 320; px <= 3200; px += step) {
          const said = sizesAt(sizes, px, high);
          const why = `${name}, ${picture} ${JSON.stringify(options)} at ${px} × ${high}px: sizes ${sizes} says ${said}, the CSS draws ${drawn(px, high)}`;
          // Where the drawing jumps, a sizes holds the side whose box is the wider a 32nd of a pixel past the edge, which beside a picture cropped to cover a box as tall as a share of the window may be the narrower.
          const [before, after] = [drawn(px - 0.1, high), drawn(px + 0.1, high)];
          const jumps = Math.abs(before - after) >= 1;
          assert.ok(said > (jumps ? Math.min(before, after, drawn(px, high)) : drawn(px, high)) - 0.05, why);
          if (!jumps) assert.ok(said < drawn(px, high) + 0.05, why);
        }
      }
    }
  }
});

test('a picture cropped to cover a box as tall as a share of the window says how wide its proportions make it there, in vh', () => {
  const r = DESIGNS.default;
  // The default design's hero, half the window's height, its picture behind the text: on a phone 390 × 844 a picture of
  // 1920 × 1281 is drawn 632 px wide, 422 px of its height times its proportions, where the band is 390 px wide.
  const sizes = pictureSizes(r, 'band', { height: 'half', ratio: 1920 / 1281 });
  assert.equal(sizes, 'max(100vw, 74.9415vh)');
  assert.equal(Math.round(sizesAt(sizes, 390, 844)), 633);
  assert.equal(sizesAt(sizes, 1440, 900), 1440);
  // A band as tall as its text says the window's width, whatever the picture's proportions.
  assert.equal(pictureSizes(r, 'band', { ratio: 3 }), '100vw');
  assert.equal(bandPictureSizes(), '100vw');
  assert.equal(bandPictureSizes({ height: 'third', ratio: 1.5 }), pictureSizes(DESIGNS.small, 'band', { height: 'third', ratio: 1.5 }), 'whatever the design');
  // A section's photo beside its text crops a portrait to no more than its own width.
  assert.equal(pictureSizes(r, 'section-photo', { layout: 'cropped', ratio: 0.75 }), pictureSizes(r, 'section-photo', { layout: 'badges' }));
  // A picture whose box grows with the window's height is made in every step up to the cap.
  assert.deepEqual(heroPictureOf(r, { ratio: 1.5 }).widths, [360, 509, 720, 1018, 1440, 2036, 2520]);
  assert.deepEqual(heroPictureOf(DESIGNS.other, { ratio: 1.5 }), { widths: imageContexts(DESIGNS.other).lightbox.widths, sizes: pictureSizes(DESIGNS.other, 'hero', { side: 'end', height: 'half', ratio: 1.5 }) });
});

// A picture the CSS crops to cover its box is drawn by its proportions, which every picture Konzilo draws so has:
// one from a body by the width and height the core writes on every raster image it makes, one made through getImage()
// by its master's, and a Band's or a Hero's by the width and height it requires. So none is guessed: a sizes asked for without them is refused, and a picture made through getImage() whose proportions are
// not known is no master, made in no versions, and is written as given.
test('a picture cropped to cover its box is never taken to have proportions it was not given', () => {
  const r = DESIGNS.default;
  for (const [picture, options] of [['band', { height: 'half' }], ['hero', { side: 'end' }], ['section-photo', { layout: 'cropped' }], ['series', { count: 3 }], ['series', { count: 3, behind: true }]]) {
    assert.throws(() => pictureSizes(r, picture, options), /needs its proportions, its width over its height/, `${picture} ${JSON.stringify(options)}`);
  }
  assert.throws(() => bandPictureSizes({ height: 'full' }), /needs its proportions/);
  // What draws a picture whole takes one of unknown proportions at the widest it may be.
  assert.equal(pictureSizes(r, 'badge', {}), '8rem');
  // A picture made through getImage() has none where its proportions are not given.
  assert.equal(seriesPicture(r, 3), null);
  assert.equal(heroPictureOf(r), null);
  assert.deepEqual(teaserPictures(r, 'cards', 3, [1.6, undefined, 1.5]).map((picture) => picture?.sizes ?? null), [teaserPictures(r, 'cards', 3, [1.6, 1.6, 1.6])[0].sizes, null, teaserPictures(r, 'cards', 3, [1.6, 1.6, 1.6])[0].sizes]);
});

test('a card\'s picture says as wide as its proportions make its 16:9 crop, and behind its text the card\'s, at least 20rem high', () => {
  for (const [name, r] of Object.entries(DESIGNS)) {
    for (const count of [1, 2, 3, 4, 7]) {
      for (const [ratio, behind] of [[2.8, false], [1.5, false], [16 / 9, true], [0.75, true]]) {
        const { sizes } = seriesPicture(r, count, { ratio, behind });
        for (let px = 320; px <= 3200; px += 2.5) {
          const item = widestItem(r, px, count);
          const drawn = behind ? Math.max(item, 20 * 16 * ratio) : item * Math.max(1, ratio * 9 / 16);
          const jumps = Math.abs(widestItem(r, px - 0.1, count) - widestItem(r, px + 0.1, count)) > 0.3;
          const said = sizesAt(sizes, px);
          const why = `${name}, ${count} cards of ${ratio}${behind ? ' behind' : ''} at ${px}px: says ${said}, drawn ${drawn}`;
          assert.ok(said > drawn - 0.2, why);
          if (!jumps) assert.ok(said < drawn + 0.2, why);
        }
      }
    }
  }
});

// A person's card crops its portrait to a square (card.css), so a picture wider than that is drawn as wide as its
// proportions make the square's crop, and one narrower at the item's width.
test('a person\'s portrait says as wide as its proportions make its square crop', () => {
  for (const [name, r] of Object.entries(DESIGNS)) {
    for (const count of [1, 2, 3, 4, 7]) {
      for (const ratio of [1.5, 1, 0.75]) {
        const { sizes } = seriesPicture(r, count, { ratio, person: true });
        for (let px = 320; px <= 3200; px += 2.5) {
          const drawn = widestItem(r, px, count) * Math.max(1, ratio);
          const jumps = Math.abs(widestItem(r, px - 0.1, count) - widestItem(r, px + 0.1, count)) > 0.3;
          const said = sizesAt(sizes, px);
          const why = `${name}, ${count} people of ${ratio} at ${px}px: says ${said}, drawn ${drawn}`;
          assert.ok(said > drawn - 0.2, why);
          if (!jumps) assert.ok(said < drawn + 0.2, why);
        }
      }
    }
  }
});

test('a series or a figure deeper in a part than the places a series is counted in says at least the widest the room it stands in lets it be drawn', () => {
  const r = DESIGNS.default;
  const sizesWithin = once((count, within) => seriesPicture(r, count, { within, ratio: PHOTO }).sizes);
  for (const px of [320, 390, 600, 768, 1024, 1280, 1440, 1920]) {
    const area = contentArea(r, px);
    const body = bodySize(px);
    for (const count of [1, 2, 3, 4, 10]) {
      // In a tab, a choice's panel or a fact box, the content area at most; in an answer of an accordion in a tab, 1.5em
      // less; and in a card's words, the widest item of its own series.
      for (const [within, room] of [[['tabs'], area], [['choice', 'aside'], area], [['tabs', 'accordion'], area - 1.5 * body], [[{ series: 2 }], widestItem(r, px, 2)]]) {
        const said = sizesAt(sizesWithin(count, within), px);
        const most = widestWithin(r, px, room, count);
        assert.ok(said >= most - 0.5, `${JSON.stringify(within)}, ${count} at ${px}px: says ${said}, drawn up to ${most}`);
        assert.ok(said <= room + 0.5, `${JSON.stringify(within)}, ${count} at ${px}px: says ${said}, wider than its room ${room}`);
      }
    }
    // A figure the part passes through fills the room, at most its own width.
    assert.ok(Math.abs(sizesAt(pictureSizes(r, 'figure', { within: ['accordion'] }), px) - (area - 1.5 * body)) < 0.1, `an answer's figure at ${px}px`);
    assert.ok(Math.abs(sizesAt(pictureSizes(r, 'figure', { within: ['tabs'] }), px) - area) < 0.1, `a tab's figure at ${px}px`);
    assert.ok(Math.abs(sizesAt(pictureSizes(r, 'figure', { within: [{ series: 3 }] }), px) - widestItem(r, px, 3)) < 0.1, `a card's figure at ${px}px`);
    assert.ok(Math.abs(sizesAt(pictureSizes(r, 'figure', { within: ['tabs'], display: 300 }), px) - Math.min(area, 300)) < 0.1, `a tab's figure of 300 px at ${px}px`);
  }
  // A series in an accordion at the top of a section's body is one of the places counted, so it says what it says there.
  assert.equal(seriesPicture(r, 3, { within: ['accordion'], ratio: PHOTO }).sizes, seriesPicture(r, 3, { ratio: PHOTO }).sizes);
});

// The core gives a body's image the body's widths and the lightbox's (its versionsInBody()), so a picture Konzilo
// draws from a body finds a version near its own width wherever it is wider than the body's narrowest version.
test('a body\'s image has a version that covers each picture Konzilo draws from it at its widest on a dense screen, up to the cap', () => {
  for (const [name, r] of Object.entries(DESIGNS)) {
    const { body, lightbox } = imageContexts(r);
    const srcset = [...new Set([...body.widths, ...lightbox.widths])].sort((a, b) => a - b);
    const all = [...otherPictures(r).map(({ picture, options }) => [`${picture} ${JSON.stringify(options)}`, pictureSizes(r, picture, options)]),
      ...[1, 2, 3, 4, 7].map((count) => [`a series of ${count}`, seriesPicture(r, count, { ratio: PHOTO }).sizes])];
    for (const [what, sizes] of all) {
      let widest = 0;
      for (let px = 320; px <= 3200; px += 1) widest = Math.max(widest, sizesAt(sizes, px));
      assert.ok(srcset.some((step) => step >= Math.min(2 * widest, WIDEST)), `${name}, ${what}: ${widest} px at the widest, versions ${srcset}`);
    }
    // From the body's narrowest version to the cap, every step of the ladder, each √2 wider than the one before.
    assert.equal(srcset.at(-1), WIDEST, name);
    srcset.slice(0, -1).forEach((step, i) => assert.ok(i === 0 || Math.abs(step / srcset[i - 1] - Math.SQRT2) < 0.01, `${name}: ${srcset}`));
  }
});

test('a picture the editor gave a display width says each size no wider where the CSS draws it no wider than its width, and not where it stretches it', () => {
  const r = DESIGNS.default;
  // A badge, a hero's logo, a picture beside a form and a figure in a section's body are drawn at most their own width.
  assert.equal(pictureSizes(r, 'badge', { ratio: 3, display: 100 }), 'min(8rem, 100px)');
  for (const [picture, options] of [['hero-logo', { ratio: 2 }], ['section-photo', { layout: 'offered' }], ['section-body', { layout: 'across' }], ['section-body', { layout: 'narrow' }], ['section-body', { layout: 'beside' }]]) {
    const plain = sizesIn(pictureSizes(r, picture, options));
    const capped = sizesIn(pictureSizes(r, picture, { ...options, display: 200 }));
    assert.deepEqual(capped, plain.map((size) => size.replace(/^(\(min-width: [\d.]+rem\) )?(.+)$/, '$1min($2, 200px)')), picture);
  }
  // A section's photo, a hero's picture beside its text, a logo in a list, a card's symbol and its picture are stretched to
  // their boxes, whatever their width.
  for (const [picture, options] of [['section-photo', { layout: 'cropped', ratio: PHOTO }], ['section-photo', { layout: 'badges' }], ['hero', { side: 'end', ratio: PHOTO }], ['logo', { ratio: 2 }], ['symbol', { layout: 'item', ratio: 1 }]]) {
    assert.equal(pictureSizes(r, picture, { ...options, display: 200 }), pictureSizes(r, picture, options), picture);
  }
  assert.throws(() => pictureSizes(r, 'gallery', {}), /draws no picture gallery from a body/);
});

const teaserOfKind = (r, kind) => {
  const [presentation, which] = kind.split('-');
  if (presentation === 'featured') return teaserPictures(r, presentation, 3, photos(3))[which === 'first' ? 0 : 1];
  if (which === 'cover') return teaserPictures(r, presentation, 2, [PHOTO, A4], { covers: [false, true] })[1];
  return teaserPictures(r, presentation, Number(which), photos(Number(which)))[0];
};

test('a teaser\'s picture says the widest it is drawn in any place a post list stands in, at every window, by its presentation and number of posts', () => {
  for (const [name, r] of Object.entries(DESIGNS)) {
    for (const [kind, widest] of Object.entries(TEASERS)) {
      const { sizes, widths } = teaserOfKind(r, kind);
      // A cover, at least 5rem wide on a phone, takes the ladder's steps below the narrowest version too, since the
      // package makes it itself through getImage().
      // The ladder starts from Narrow, or from Wide where Wide is the narrower.
      const steps = kind === 'rows-cover' ? ladderOf({ layout: { narrow: Math.min(r.layout.narrow, r.layout.wide) } }) : imageContexts(r).lightbox.widths;
      let most = 0;
      for (let px = 320; px <= 3200; px += 0.5) {
        const [said, drawn] = [sizesAt(sizes, px), widest(r, px)];
        most = Math.max(most, drawn);
        const why = `${name}, ${kind} at ${px}px: sizes says ${said}, the widest teaser is ${drawn}`;
        assert.ok(said > drawn - 0.1, why);
        const jumps = Math.abs(widest(r, px - 0.1) - widest(r, px + 0.1)) > 0.3;
        if (!jumps) assert.ok(said < drawn + 0.1, why);
      }
      // The ladder's steps that cover it from the narrowest window at density 1 to its widest at density 2.
      const why = `${name}, ${kind}: ${widths}, for ${widest(r, 320)} at the narrowest and ${most} at the widest`;
      assert.equal(widths[0], steps.find((step) => step >= widest(r, 320)), why);
      assert.equal(widths.at(-1), steps.find((step) => step >= Math.min(2 * most, WIDEST)), why);
      assert.deepEqual(widths, steps.filter((step) => step >= widths[0] && step <= widths.at(-1)), why);
    }
  }
});

test('the lengths the CSS draws a post list\'s teasers by are the CSS\'s own', () => {
  const postList = css('post-list.css');
  assert.ok(postList.includes(`@container (width >= ${FEATURED.two}rem) {\n    .kz-featured { grid-template-columns: repeat(2, minmax(0, 1fr)); }\n    .kz-featured > .kz-card:first-child { grid-column: 1 / -1; }`));
  assert.ok(postList.includes(`@container (width >= ${FEATURED.three}rem) {\n    .kz-featured { grid-template-columns: repeat(3, minmax(0, 1fr)); }\n    .kz-featured > .kz-card:first-child { grid-column: span 2;`));
  assert.ok(postList.includes('.kz-featured { display: grid; gap: var(--kz-space-column-gap);'));
  // The one post a list asked for stands beside its words from a list of 40rem, each half the list less half the column
  // gap, its picture cropped to 16:9 of its width.
  assert.ok(postList.includes(`@container (width >= ${ONE_POST.beside}rem) {\n    .kz-post-list[data-konzilo-number="1"] .kz-card:has(> .kz-card-picture) {\n      display: grid;\n      grid-template-columns: repeat(2, minmax(0, 1fr));\n      column-gap: var(--kz-space-column-gap);`));
  assert.ok(postList.includes('.kz-post-list[data-konzilo-number="1"] .kz-card[data-konzilo-surface] > .kz-card-picture {\n      inline-size: 100%;\n      margin: 0;'));
  // A row's picture, in `rows`, by Content Row's own lengths.
  const loop = css('content-loop.css');
  assert.ok(loop.includes(`.kz-content-row > .kz-content-picture { flex: 0 0 clamp(${ROW.least}rem, ${ROW.share * 100}%, ${ROW.most}rem); }`));
  assert.ok(loop.includes(`@media (width <= ${ROW.stacked}rem) { .kz-content-row { flex-wrap: wrap; } .kz-content-row > .kz-content-picture { flex-basis: 100%; } }`));
  assert.ok(loop.includes('.kz-content-picture { display: block; min-inline-size: 0; min-block-size: 0; border-radius: var(--kz-radius-card); overflow: clip; background: var(--kz-background-alt); aspect-ratio: 3 / 2; }'));
  assert.equal(ROW.box, 2 / 3);
  // A document's cover, in the same column whole, which stays beside its words on a phone.
  assert.ok(loop.includes(`.kz-content-row > .kz-content-picture[data-konzilo-cover] { flex-basis: clamp(${ROW.least}rem, ${ROW.share * 100}%, ${ROW.most}rem); }`));
  assert.ok(loop.includes('.kz-content-picture[data-konzilo-cover] { aspect-ratio: auto; background: none; }'));
  assert.ok(loop.includes('.kz-content-picture[data-konzilo-cover] img { box-sizing: border-box; block-size: auto; object-fit: contain;'));
  // A lone teaser of `cards` fills its column beside a quotation.
  assert.ok(css('section.css').includes('.kz-section[data-konzilo-body="columns"] > .kz-band-content > .kz-section-body > .kz-post-list[data-konzilo-presentation="cards"] > .kz-cards:has(> :only-child) {\n    grid-template-columns: minmax(0, 1fr);'));
});
