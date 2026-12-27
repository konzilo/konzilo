// A plate finds its ground by CSS: a part the design puts on a plate of its own, written with the Surface surfaceOf()
// gives it without its ground, comes out as surfaceOf() would have it on the ground it stands on, nested three deep on
// every Surface, in light and dark mode; and a Surface written for its ground keeps the kind it names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { designStyles } from '../../src/design/draw.js';
import { SURFACE_KINDS } from '../../src/design/format.js';
import { testDesign } from '../lib/design.js';
import { inEngines } from './lib/engines.js';
import { comparePlates, plateGroundPage } from './lib/plate-ground.js';

const design = testDesign();
const css = designStyles(design);
// Every custom property a Surface or a component sets.
const names = [...new Set([...css.matchAll(/(--kz-[\w-]+)\s*:/g)].map(([, name]) => name))].filter((name) => !Object.hasOwn(design.values, name));
const browsers = inEngines();

test('a plate written without its ground comes out as surfaceOf() would have it on its ground, nested three deep on every Surface, in light and dark mode', { timeout: 600000 }, async () => {
  for (const mode of ['light', 'dark']) {
    const page = plateGroundPage(css, SURFACE_KINDS, mode);
    // What the browser must find: every plate written for its ground, and those whose Surface differs from the one
    // written without it.
    const written = [...page.matchAll(/<div data-case="[^"]*">(<section[^>]*data-version="without"[^>]*>[\s\S]*?<\/section>)(<section[^>]*data-version="with"[^>]*>[\s\S]*?<\/section>)<\/div>/g)]
      .map(([, without, known]) => [without, known].map((band) => [...band.matchAll(/data-konzilo-surface="([\w-]+)"/g)].slice(band.match(/^<section[^>]*data-konzilo-surface/) ? 1 : 0).map(([, kind]) => kind)));
    const plates = written.reduce((sum, [, known]) => sum + known.length, 0);
    const turned = written.reduce((sum, [without, known]) => sum + known.filter((kind, i) => kind !== without[i]).length, 0);
    assert.ok(turned > 0 && turned < plates);
    for (const [name, browser] of browsers) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const tab = await context.newPage();
      await tab.setContent(page);
      const found = await tab.evaluate(comparePlates, names);
      await context.close();
      assert.deepEqual(found.problems.slice(0, 12), [], `${name}, ${mode}: ${found.problems.length} problems`);
      assert.deepEqual([found.plates, found.turned], [plates, turned], `${name}, ${mode}`);
    }
  }
});

test('a Surface written for its ground keeps the kind it names, in every fixture', { timeout: 120000 }, async () => {
  for (const fixture of ['section', 'lists', 'cards', 'panels']) {
    const body = readFileSync(new URL(`fixtures/${fixture}.html`, import.meta.url), 'utf8');
    for (const [name, browser] of browsers) for (const mode of ['light', 'dark']) {
      const context = await browser.newContext();
      const tab = await context.newPage();
      await tab.setContent(`<!doctype html><html lang="en" data-konzilo-mode="${mode}"><head><style>${css}</style></head><body data-konzilo-surface="page">${body}</body></html>`);
      const moved = await tab.$$eval('[data-konzilo-surface]', (plates) => plates.filter((plate) => getComputedStyle(plate).getPropertyValue('--kz-surface-kind').trim() !== plate.dataset.konziloSurface).map((plate) => `${plate.className}: ${plate.dataset.konziloSurface}`));
      await context.close();
      assert.deepEqual(moved, [], `${fixture}, ${name}, ${mode}`);
    }
  }
});
