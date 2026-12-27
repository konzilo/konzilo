// Which originals took more than there is for one, kept from run to run, so that a build tries one once
// and not each time (ADR 0114).

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { heavyOriginals } from '../src/intake/heavy-originals.js';
import { imagesFrom } from '../src/intake/images.js';

const folder = mkdtempSync(join(tmpdir(), `konzilo-heavy-${process.pid}-`));
after(() => rmSync(folder, { recursive: true, force: true }));
const HEAVY = { name: 'refusal.svg-heavy', values: {} };
let count = 0;
const newFile = () => join(folder, `heavy-${(count += 1)}.json`);

test('one noted is known in the next run, by the same release alone', () => {
  const file = newFile();
  const first = heavyOriginals(file, { release: '1.0.0' });
  assert.equal(first.reasonOf('aa'), null);
  first.note('aa', HEAVY);
  assert.deepEqual(first.reasonOf('aa'), HEAVY);
  // Kept at once, for a run that is stopped before its end.
  assert.deepEqual(heavyOriginals(file, { release: '1.0.0' }).reasonOf('aa'), HEAVY);
  assert.equal(heavyOriginals(file, { release: '1.0.1' }).reasonOf('aa'), null);
  assert.deepEqual(readdirSync(folder).filter((name) => name.endsWith('.part')), []);
});

test('one no run has asked about is let go of, and a run that found none leaves no file', () => {
  const file = newFile();
  const first = heavyOriginals(file, { release: '1.0.0' });
  for (const hash of ['aa', 'bb']) first.note(hash, HEAVY);
  first.settle();
  const second = heavyOriginals(file, { release: '1.0.0' });
  second.reasonOf('bb');
  second.settle();
  const third = heavyOriginals(file, { release: '1.0.0' });
  assert.deepEqual([third.reasonOf('aa'), third.reasonOf('bb')], [null, HEAVY]);
  const none = newFile();
  heavyOriginals(none).settle();
  assert.equal(existsSync(none), false);
});

test('a file that says nothing, or cannot be written, costs a run nothing', () => {
  for (const text of ['', '[]', '{"release":"1.0.0"}', '{"release":"1.0.0","originals":{"aa":"x"}}']) {
    const file = newFile();
    writeFileSync(file, text);
    assert.equal(heavyOriginals(file, { release: '1.0.0' }).reasonOf('aa'), null, text);
  }
  const nowhere = heavyOriginals(join(folder, 'none', 'heavy.json'), { release: '1.0.0', warn: () => {} });
  nowhere.note('aa', HEAVY);
  assert.deepEqual(nowhere.reasonOf('aa'), HEAVY);
});

test('an original that took too long is not tried again by the next run', { timeout: 60_000 }, async () => {
  const parts = 6_000;
  const intricate = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><style>${Array.from({ length: parts }, (_, at) => `.a${at}{fill:red}`).join('')}</style>${Array.from({ length: parts }, (_, at) => `<path class="a${at}" d="M0 0L${at} 1L2 ${at}z"/>`).join('')}</svg>`);
  const file = newFile();
  const run = async () => {
    const start = performance.now();
    const images = await imagesFrom([{ path: 'media/a.svg', contents: () => intricate }], new Map(), { heavy: heavyOriginals(file), limits: { work: 1_500 } });
    return { reason: images('media/a.svg').reason, took: performance.now() - start };
  };
  const [first, second] = [await run(), await run()];
  assert.deepEqual([first.reason, second.reason], [HEAVY, HEAVY]);
  assert.ok(first.took > 1_000 && second.took < 200, `${Math.round(first.took)} ms, then ${Math.round(second.took)} ms`);
  assert.equal(Object.keys(JSON.parse(readFileSync(file, 'utf8')).originals).length, 1);
});
