// An SVG as the site's build makes a sharing image of it (src/astro/image-service.js): of the size asked
// for, whatever the drawing's proportions and its own size, since one that failed would stop every page.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import service from '../src/astro/image-service.js';
import { drawSvg } from '../src/format/draw-svg.js';
import { sharp } from './lib/images.js';

const svg = (size) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" ${size}><rect width="100%" height="100%" fill="#0f5c4d"/></svg>`);
const shared = async (bytes, options = {}) => (await service.transform(bytes, { src: '/media/a.svg', width: 1200, height: 630, fit: 'cover', format: 'jpeg', background: '#ffffff', ...options }, { service: { config: {} } })).data;

for (const [what, size] of [
  ['an ordinary drawing', 'viewBox="0 0 400 300"'],
  ['one in millimetres', 'width="210mm" height="297mm" viewBox="0 0 210 297"'],
  ['one far wider than it is high', 'viewBox="0 0 1200 2"'],
  ['one far higher than it is wide', 'viewBox="0 0 10 300"'],
  ['one of more pixels than sharp opens', 'viewBox="0 0 21000 29700"'],
  ['one of a longer side than sharp draws', 'viewBox="0 0 400000 300000"'],
]) test(`${what} is a sharing image of its full size, all of it the drawing`, async () => {
  for (const options of [{}, { position: 'konzilo-focus 0.3,0.6' }]) {
    const { data, info } = await sharp(await shared(svg(size), options)).raw().toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.width, info.height], [1200, 630]);
    const middle = (315 * 1200 + 600) * info.channels;
    assert.ok([0x0f, 0x5c, 0x4d].every((value, at) => Math.abs(data[middle + at] - value) < 6), [...data.subarray(middle, middle + 3)].join(' '));
  }
});

test('a drawing is drawn at least as large as asked for, and no larger than it need be', async () => {
  const { width, height } = await sharp(await drawSvg(svg('viewBox="0 0 400 300"'), { width: 1200, height: 630 })).metadata();
  assert.deepEqual([width, height], [1200, 900]);
});
