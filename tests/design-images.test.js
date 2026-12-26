// The widths and sizes a design draws images in (ADR 0100, ADR 0022): the default design's, by the
// contexts of the core and in each presentation of a post list, against what they are to be, kept
// as data (fixtures/design/image-sizes.json), at every window from a phone's to a wide screen's;
// and those of designs whose values are written otherwise, or cannot be read.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { imageContexts as contextsOf } from '../src/astro/image-versions.js';
import defaultDesign from '../src/design/default/design.json' with { type: 'json' };
import { imageContexts, teaserPictures } from '../src/design/images.js';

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
    // They are what the core takes.
    assert.equal(contextsOf(contexts).body.sizes, contexts.body.sizes);
  });

  test('draws each teaser of a post list in the widths and sizes it is to, by its presentation, its number and its place', () => {
    for (const { presentation, count, ratios, options, pictures } of expected.teasers) {
      const found = teaserPictures(defaultDesign, presentation, count, ratios, options);
      assert.equal(found.length, count);
      found.forEach((picture, i) => assertDrawnAlike(picture, pictures[i], `${presentation}, teaser ${i + 1} of ${count}, ${JSON.stringify(options)}`));
    }
  });
});
