// The widths and sizes a design draws images in (ADR 0100, ADR 0022): the default design's, by the
// contexts of the core and in each presentation of a post list, against what they are to be, kept
// as data (fixtures/design/image-sizes.json), at every window from a phone's to a wide screen's;
// and those of designs whose values are written otherwise, or cannot be read.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { imageContexts as contextsOf } from '../src/astro/image-versions.js';
import defaultDesign from '../src/design/default/design.json' with { type: 'json' };
import { bandPictureSizes, heroPictureOf, imageContexts, imageSizes, masterWidths, pictureSizes, portraitPictureOf, seriesPicture, teaserPictures } from '../src/design/images.js';

const expected = JSON.parse(readFileSync(new URL('./fixtures/design/image-sizes.json', import.meta.url), 'utf8'));

// The parts of `text` between the commas outside any parentheses.
function partsOf(text) {
  const parts = [''];
  let depth = 0;
  for (const character of text) {
    depth += { '(': 1, ')': -1 }[character] ?? 0;
    if (character === ',' && depth === 0) parts.push('');
    else parts[parts.length - 1] += character;
  }
  return parts.map((part) => part.trim());
}

// A length a `sizes` holds, in pixels in a window `wide` and `high`, as a browser reads it: one in
// rem, vw, vh or px, a sum of them in calc(), or the least or the greatest of several.
function lengthIn(text, wide, high) {
  const call = /^(calc|min|max)\((.*)\)$/.exec(text);
  if (call?.[1] === 'calc') {
    const sum = call[2].replace(/(-?[\d.]+)(rem|vw|vh|px)/g, (length) => lengthIn(length, wide, high));
    assert.match(sum, /^-?[\d.e-]+(?: [+-] [\d.e-]+)*$/, `a sum of lengths: ${text}`);
    return sum.split(/ (?=[+-] )/).reduce((total, part) => total + Number(part.replace(' ', '')), 0);
  }
  if (call) return Math[call[1]](...partsOf(call[2]).map((part) => lengthIn(part, wide, high)));
  const [, number, unit] = /^(-?[\d.]+)(rem|vw|vh|px)$/.exec(text) ?? assert.fail(`a length: ${text}`);
  return Number(number) * { rem: 16, vw: wide / 100, vh: high / 100, px: 1 }[unit];
}

// What a `sizes` says at each window from 320 to 2,560 px wide, and at a hero's heights, in pixels.
function sizesAt(sizes, high) {
  const said = partsOf(sizes).map((part) => /^(?:\(min-width: ([\d.]+)rem\) )?(.+)$/.exec(part)).map(([, from = 0, length]) => ({ from: from * 16, length }));
  return (wide) => lengthIn(said.find(({ from }) => wide >= from).length, wide, high);
}
const HEIGHTS = [420, 900, 1600];
function assertDrawnAlike(found, wanted, what, off = 0.01) {
  assert.deepEqual(found.widths, wanted.widths, `${what}: the widths`);
  if (found.sizes === wanted.sizes) return;
  for (const high of wanted.sizes.includes('vh') || found.sizes.includes('vh') ? HEIGHTS : [900]) {
    const [says, should] = [sizesAt(found.sizes, high), sizesAt(wanted.sizes, high)];
    for (let wide = 320; wide <= 2560; wide += 1) assert.ok(Math.abs(says(wide) - should(wide)) < off, `${what} at ${wide} × ${high} px: ${says(wide)}, not ${should(wide)}, in ${found.sizes}, not ${wanted.sizes}`);
  }
}

describe('the default design', () => {
  test('draws an image of each context in the widths and sizes it is to', () => {
    const contexts = imageContexts(defaultDesign);
    assert.deepEqual(Object.keys(contexts), Object.keys(expected.contexts));
    for (const [name, wanted] of Object.entries(expected.contexts)) {
      assertDrawnAlike(contexts[name], wanted, name);
      assert.equal(contexts[name].ratio, wanted.ratio, name);
    }
    // They hold what a site may give as images of its own.
    assert.equal(contextsOf(contexts, contexts).body.sizes, contexts.body.sizes);
  });

  test('draws each teaser of a post list in the widths and sizes it is to, by its presentation, its number and its place', () => {
    for (const { presentation, count, ratios, options, pictures } of expected.teasers) {
      const found = teaserPictures(defaultDesign, presentation, count, ratios, options);
      assert.equal(found.length, count);
      found.forEach((picture, i) => assertDrawnAlike(picture, pictures[i], `${presentation}, teaser ${i + 1} of ${count}, ${JSON.stringify(options)}`));
    }
  });

  test('draws each picture of a body as wide as it is to, by the part it stands in and the settings of the design', () => {
    for (const { settings, picture, options, sizes } of expected.pictures) {
      const design = { ...defaultDesign, settings: { ...defaultDesign.settings, ...Object.fromEntries(Object.entries(settings).map(([component, set]) => [component, { ...defaultDesign.settings[component], ...set }])) } };
      // A symbol follows the type scale, a curve, which a sizes says in straight pieces.
      assertDrawnAlike({ sizes: pictureSizes(design, picture, options) }, { sizes }, `${picture} ${JSON.stringify({ ...options, ...settings })}`, picture === 'symbol' ? 0.02 : 0.01);
    }
  });
});

// The default design with `values` and `settings` in place of its own.
const designOf = (values, settings = {}) => ({ ...defaultDesign, values: { ...defaultDesign.values, ...values }, settings: { ...defaultDesign.settings, ...settings } });

describe('a design written by hand', () => {
  test('draws its images by lengths written as anything Konzilo reads', () => {
    const contexts = imageContexts(designOf({
      '--kz-layout-side-margin': '2rem', '--kz-layout-narrow': '640px', '--kz-layout-wide': 'calc(5 * 16rem)', '--kz-space-column-gap': 'max(2rem, 4vw)', '--kz-space-component-gap': '1rem',
    }));
    assert.equal(contexts.body.sizes, '(min-width: 44rem) 40rem, calc(100vw - 4rem)');
    assert.deepEqual(contexts.body.widths, [320, 453, 640, 905, 1280]);
    // One column up to two of 12rem and a gap, then two.
    assert.equal(contexts.gallery.sizes, '(min-width: 44rem) 19.5rem, (min-width: 28.9899rem) calc(50vw - 2.5rem), calc(100vw - 4rem)');
    // Two columns of 15rem, 2rem apart up to a window of 50rem and 4vw from there, in 80rem at the most.
    assert.equal(contexts.card.sizes, '(min-width: 84rem) calc(40rem - 2vw), (min-width: 50rem) calc(48vw - 2rem), (min-width: 35.9869rem) calc(50vw - 3rem), calc(100vw - 4rem)');
  });

  test('draws a hero\'s picture where its settings put it', () => {
    const { hero } = imageContexts(designOf({ '--kz-layout-side-margin': '2rem', '--kz-space-column-gap': '2rem', '--kz-space-band': '3rem' }, { hero: { ...defaultDesign.settings.hero, picture: 'end', height: 'half' } }));
    // Half of 75rem less the gap, or half the window's height less the band's space, times 16:9 where that is more; and
    // above the text on a window up to 40rem.
    assert.equal(hero.sizes, '(min-width: 79rem) max(36.5rem, calc(88.8889vh - 10.6667rem)), (min-width: 40.002rem) max(calc(50vw - 3rem), calc(88.8889vh - 10.6667rem)), max(calc(100vw - 4rem), calc(88.8889vh - 14.2222rem))');
    assert.deepEqual(heroPictureOf(designOf({}, { hero: { ...defaultDesign.settings.hero, picture: 'none' } }), { ratio: 16 / 9 }), imageContexts(designOf({}, { hero: { ...defaultDesign.settings.hero, picture: 'end' } })).hero);
  });

  test('whose lengths cannot be read, or make no sense, still draws its images, and says which it cannot read', (t) => {
    const warn = t.mock.method(console, 'warn', () => {});
    const unread = designOf({ '--kz-layout-wide': 'fit-content', '--kz-layout-narrow': '60ch', '--kz-layout-side-margin': 'var(--kz-layout-side-margin)' });
    assert.deepEqual(imageContexts(unread), imageContexts(defaultDesign));
    assert.deepEqual(teaserPictures(unread, 'cards', 3, [1.5, 1.5, 1.5]), teaserPictures(defaultDesign, 'cards', 3, [1.5, 1.5, 1.5]));
    assert.deepEqual(warn.mock.calls.map(({ arguments: [message] }) => /--[\w-]+/.exec(message)[0]), ['--kz-layout-wide', '--kz-layout-narrow', '--kz-layout-side-margin']);
    const LAYOUT = ['--kz-layout-wide', '--kz-layout-narrow', '--kz-layout-side-margin', '--kz-space-column-gap', '--kz-space-component-gap', '--kz-space-band', '--kz-type-body-size', '--kz-header-logo-height'];
    for (const value of ['0', '-3rem', '100vw', '1000rem', 'calc(1rem + 200vw)', 'calc((100vw - 48rem) * 999)', '1px', '']) {
      for (const some of [LAYOUT, ...LAYOUT.map((name) => [name])]) {
        const design = designOf(Object.fromEntries(some.map((name) => [name, value])), { hero: { ...defaultDesign.settings.hero, picture: 'end-bleed' } });
        const pictures = [...Object.values(imageContexts(design)), ...teaserPictures(design, 'featured', 2, [1.5, 1.5], { place: 'beside' }), portraitPictureOf(design, 'term', { ratio: 1 })];
        for (const { widths, sizes } of pictures) {
          assert.ok(widths.length > 0 && widths.every((width) => Number.isInteger(width) && width > 0 && width <= 2520), `${some} as ${value}: ${widths}`);
          assert.ok(Number.isFinite(sizesAt(sizes, 900)(1280)), `${some} as ${value}: ${sizes}`);
        }
      }
    }
  });
});

describe('a picture the core draws', () => {
  test('needs its proportions where the CSS crops it, and is made in no versions without them', () => {
    assert.throws(() => pictureSizes(defaultDesign, 'hero', { side: 'end' }), /needs its proportions/);
    assert.equal(seriesPicture(defaultDesign, 3), null);
    assert.deepEqual(teaserPictures(defaultDesign, 'cards', 2, [1.5]).map((picture) => picture === null), [false, true]);
    assert.equal(portraitPictureOf(defaultDesign, 'byline', { ratio: 1.5 }).sizes, '2.25rem');
    assert.equal(bandPictureSizes({ height: 'full', ratio: 2 }), 'max(100vw, 200vh)');
  });

  test('says its sizes by the attributes the core wrote on it, no wider than the display width an editor gave it', () => {
    const image = { srcset: 'a.webp 360w', sizes: '(min-width: 48rem) min(45rem, 400px), min(100vw, 400px)', width: '1500', height: '1000' };
    assert.deepEqual(imageSizes(image, defaultDesign, 'section-body', { layout: 'narrow' }), { sizes: '(min-width: 48.6363rem) min(45rem, 400px), min(calc(94.2858vw - 0.8572rem), 400px)' });
    assert.deepEqual(imageSizes({ width: '40', height: '40' }, defaultDesign, 'badge'), {}, 'an SVG, which has no versions');
  });

  test('is worked out once for a design, however many times a site draws it', () => {
    const design = designOf({ '--kz-layout-wide': '71rem' });
    const timed = (times) => {
      const from = performance.now();
      for (let i = 0; i < times; i += 1) for (const options of [{ count: 3, ratio: 1.5 }, { count: 4, ratio: 1.5, within: ['accordion'] }]) pictureSizes(design, 'series', options);
      return performance.now() - from;
    };
    const [once, again] = [timed(1), timed(100)];
    assert.ok(again < 10 * once, `${again} ms for a hundred times what took ${once} ms`);
  });

  test('is asked for in no width within a tenth below its master, the master\'s own in its place', () => {
    assert.deepEqual(masterWidths([360, 509, 720, 1018], 1100), [360, 509, 720, 1100]);
    assert.deepEqual(masterWidths([360, 509], 1100), [360, 509]);
    assert.deepEqual(masterWidths([1440, 2520], 4000), [1440, 2520]);
    assert.deepEqual(masterWidths([360, 509], undefined), [360, 509]);
  });
});
