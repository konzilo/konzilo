// A design from outside, read apart from the program that asks (ADR 0100): the program goes on
// meanwhile, whatever the design holds, and a design that takes too long, or too much memory, is refused.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readerApart } from '../src/design/read-apart.js';
import { zipFiles } from '../src/design/zip.js';
import { wordsIn } from '../src/refusals.js';

const RUNS = { runs: '0.45' };
const zipOf = (files, parts = { assets: { logo: 'mark.svg' } }) => zipFiles([{ name: 'design.json', content: JSON.stringify({ konzilo: '0.45', ...parts }) }, ...Object.entries(files).map(([name, content]) => ({ name, content }))]);
const svg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8">${inner}</svg>`;
const words = ({ refusals }) => refusals.map((refusal) => wordsIn('en', refusal));

// How often the program got to do something else while `work` went on.
async function meanwhile(work) {
  let turns = 0;
  const timer = setInterval(() => { turns += 1; }, 10);
  try {
    return { gave: await work(), turns };
  } finally {
    clearInterval(timer);
  }
}

test('a design read apart is read as it is here, its files whole', async () => {
  const { readDesign, checkedDesign } = readerApart();
  const mark = svg('<path d="M0 0h8v8H0z"/>');
  const { design, files } = await readDesign(zipOf({ 'mark.svg': mark }), RUNS);
  assert.deepEqual(design, { konzilo: '0.45', assets: { logo: 'mark.svg' } });
  assert.deepEqual([...files].map(([path, bytes]) => [path, Buffer.isBuffer(bytes), bytes.toString()]), [['mark.svg', true, mark]]);
  const again = await checkedDesign(Buffer.from(JSON.stringify(design)), files, RUNS);
  assert.deepEqual([...again.files].map(([path, bytes]) => [path, bytes.toString()]), [['mark.svg', mark]]);
  assert.deepEqual(words(await readDesign(Buffer.from('{"konzilo": "0.46"}'), RUNS)), ['the design is made for Konzilo 0.46, and this site runs 0.45; update Konzilo first']);
});

// A drawing with a style for each of its many parts, which the drawing's optimiser compares one by one.
const intricate = (parts) => svg(`<style>${Array.from({ length: parts }, (_, at) => `.a${at}{fill:red}`).join('')}</style>${Array.from({ length: parts }, (_, at) => `<path class="a${at}" d="M0 0L${at} 1L2 ${at}z"/>`).join('')}`);

test('a design that takes too long to look through is refused in time, and holds nobody up', { timeout: 60_000 }, async () => {
  const start = performance.now();
  const { gave, turns } = await meanwhile(() => readerApart({ within: 3_000 }).readDesign(zipOf({ 'mark.svg': intricate(20_000) }), RUNS));
  assert.deepEqual(words(gave), ['looking through the design took too much time or memory, as an intricate drawing among its pictures does; save its drawings again with fewer parts, or as PNG, and import it again']);
  assert.ok(performance.now() - start < 10_000);
  assert.ok(turns > 50, `${turns} turns`);
});

test('a design that takes too much memory to look through is refused, and the program goes on', { timeout: 60_000 }, async () => {
  const { gave } = await meanwhile(() => readerApart({ memory: 32 }).readDesign(zipOf({ 'mark.svg': svg('<g/>'.repeat(1_500_000)) }), RUNS));
  assert.deepEqual(gave.refusals.map(({ name }) => name), ['refusal.design-heavy']);
});
