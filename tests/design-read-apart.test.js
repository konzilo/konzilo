// A design from outside, read apart from the program that asks (ADR 0100): the program goes on
// meanwhile, whatever the design holds, and a design that takes too long, or too much memory, is refused.

import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { test } from 'node:test';
import sharp from 'sharp';

import { handedOver, handOver } from '../src/design/handed.js';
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

test('two designs asked for at once are each read, one after the other', async () => {
  const { readDesign } = readerApart();
  const both = await Promise.all(['a.svg', 'b.svg'].map((logo) => readDesign(zipOf({ [logo]: svg('<path d="M0 0h8v8H0z"/>') }, { assets: { logo } }), RUNS)));
  assert.deepEqual(both.map(({ files }) => [...files.keys()]), [['a.svg'], ['b.svg']]);
});

test('a fault of the program\'s own while a design is read is no refusal of the design', async () => {
  await assert.rejects(readerApart().checkedDesign(Buffer.from('{"konzilo": "0.45"}'), null, RUNS), /ended without an answer: [\s\S]*TypeError/);
});

test('files are handed over as they are, an empty one among them, and one cut short is told of', async () => {
  const given = ['name', null, Buffer.from('zip'), new Map([['a', Buffer.alloc(0)], ['b/c', Buffer.alloc(200_000, 7)]]), { runs: '0.45' }];
  const pipe = new PassThrough();
  const [taken] = await Promise.all([handedOver(pipe), handOver(pipe, given)]);
  assert.deepEqual(taken, given);
  const sent = new PassThrough();
  const [whole] = await Promise.all([buffer(sent), handOver(sent, given)]);
  const cut = new PassThrough();
  cut.end(whole.subarray(0, 100_000));
  await assert.rejects(handedOver(cut), /ended before all had come/);
});

// A drawing with a style for each of its many parts, which the drawing's optimiser compares one by one.
const intricate = (parts) => svg(`<style>${Array.from({ length: parts }, (_, at) => `.a${at}{fill:red}`).join('')}</style>${Array.from({ length: parts }, (_, at) => `<path class="a${at}" d="M0 0L${at} 1L2 ${at}z"/>`).join('')}`);

test('a design that takes too long to look through is refused in time, and holds nobody up', { timeout: 60_000 }, async () => {
  const start = performance.now();
  const { gave, turns } = await meanwhile(() => readerApart({ within: 3_000 }).readDesign(zipOf({ 'mark.svg': intricate(20_000) }), RUNS));
  assert.deepEqual(words(gave), ['looking through the design took too much time or memory, as a very large picture or an intricate drawing does; save the picture with fewer pixels, or the drawing with fewer parts or as PNG, and import the design with the new file']);
  assert.ok(performance.now() - start < 10_000);
  assert.ok(turns > 50, `${turns} turns`);
});

// A photograph of 24 million pixels, written so that its first line is known only once the whole file has
// been read: whoever opens it holds all of it at once, outside what JavaScript holds.
const photograph = await sharp({ create: { width: 6000, height: 4000, channels: 3, background: '#7a8b9c' } }).jpeg({ progressive: true, chromaSubsampling: '4:4:4' }).toBuffer();

test('a design whose pictures take more memory to open than it may have is refused, and is taken where it may have it', { timeout: 60_000 }, async () => {
  const pictured = () => zipOf({ 'mark.jpg': photograph }, { assets: { logo: 'mark.jpg' } });
  const { gave } = await meanwhile(() => readerApart({ memory: 200 }).readDesign(pictured(), RUNS));
  assert.deepEqual(gave.refusals?.map(({ name }) => name), ['refusal.design-heavy']);
  const { files } = await readerApart({ memory: 600 }).readDesign(pictured(), RUNS);
  assert.ok(files.get('mark.jpg').equals(photograph));
});

test('a drawing that takes more memory to look through than it may have is refused, and the program goes on', { timeout: 60_000 }, async () => {
  const { gave } = await meanwhile(() => readerApart({ memory: 200 }).readDesign(zipOf({ 'mark.svg': svg(`<path d="M0 0${'L1.5 2.25'.repeat(200_000)}z"/>`) }), RUNS));
  assert.deepEqual(gave.refusals.map(({ name }) => name), ['refusal.design-heavy']);
});
