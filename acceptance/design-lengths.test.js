// The lengths Konzilo reads in a design (ADR 0100), against what a browser makes of the same values:
// each length of the default design an image or the reading area could stand on, its layout, its
// spacing and its type scale, and formulas a design written by hand may hold, in Chromium, on a page
// of the test's own that holds nothing but them, in ten windows from a phone's to a wide screen's.
// Both must come to the same length to within a hundredth of a rem.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import defaultDesign from '../src/design/default/design.json' with { type: 'json' };
import { lengthOf } from '../src/design/lengths.js';
import { ENGINES } from './lib/editor.js';

const WINDOWS = [320, 390, 600, 768, 1003, 1024, 1280, 1440, 1920, 2560];

const DEFAULT = Object.keys(defaultDesign.values).filter((name) => /^--kz-(layout|space|radius)-|^--kz-type-[\w-]+-size$|^--kz-header-logo-height$/.test(name));

// Formulas a design may hold, beside the default design's values, which they name.
const WRITTEN = {
  '--kz-tried-pixels': '37px',
  '--kz-tried-area': 'min(calc(100vw - 2 * var(--kz-layout-side-margin)), var(--kz-layout-wide))',
  '--kz-tried-precedence': 'calc(1rem + 2 * (10vw - 8px) / 4 - 0.5rem)',
  '--kz-tried-clamp-crossed': 'clamp(3rem, 1vw, 2rem)',
  '--kz-tried-text': '1rem + 1vw',
  '--kz-tried-text-goes-in': 'calc(3 * var(--kz-tried-text))',
  '--kz-tried-held': 'var(--kz-tried-none, calc(var(--kz-space-band) / 2))',
  '--kz-tried-angle': 'calc(2rem * tan(30deg) + 1rem * tan(0.125turn))',
  '--kz-tried-ratio': 'calc(1rem * tan(atan2(100vw, 10rem)))',
  '--kz-tried-step': 'clamp(1rem, (100vw - 48rem) * 999, 9rem)',
  '--kz-tried-power': 'max(2vw, calc(1rem * pow(1.25, tan(atan2(100vw, 40rem)))))',
  '--kz-tried-comment': ' CALC( 1.5e1rem/* of */ / 2 ) ',
};
const TRIED = [...DEFAULT, ...Object.keys(WRITTEN).filter((name) => name !== '--kz-tried-text')];

let browser;
before(async () => {
  browser = await ENGINES.chromium.launch();
});
after(() => browser?.close());

test('reads each length of a design as a browser does, in every window', async () => {
  assert.ok(TRIED.length >= 30, `${TRIED.length} values`);
  const values = { ...defaultDesign.values, ...WRITTEN };
  const page = await browser.newPage();
  const boxes = TRIED.map((name) => `<div data-name="${name}" style="position: absolute; inline-size: var(${name})"></div>`).join('');
  await page.setContent(`<!doctype html><style>:root { ${Object.entries(values).map(([name, value]) => `${name}: ${value};`).join('\n')} } body { margin: 0; overflow: hidden }</style>${boxes}`);
  const apart = [];
  for (const width of WINDOWS) {
    await page.setViewportSize({ width, height: 800 });
    const drawn = await page.$$eval('[data-name]', (all) => Object.fromEntries(all.map((box) => [box.dataset.name, parseFloat(getComputedStyle(box).inlineSize) / 16])));
    for (const name of TRIED) {
      const read = lengthOf(values, name)(width / 16);
      if (!(Math.abs(read - drawn[name]) <= 0.01)) apart.push(`${name} at ${width} px: read as ${read}rem, drawn as ${drawn[name]}rem`);
    }
  }
  assert.deepEqual(apart, []);
});
