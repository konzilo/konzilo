// The data sources' modules, which an update's trial build loads and never runs (ADR 0013).

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { unloadedSources } from '../src/trial/sources.js';

test('names each data source whose module cannot be loaded, and why, and runs none', async () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-trial-sources-${process.pid}-`));
  try {
    writeFileSync(join(folder, 'package.json'), '{ "type": "module" }');
    mkdirSync(join(folder, 'sources'));
    const ran = join(folder, 'ran');
    const module = (name, text) => {
      writeFileSync(join(folder, 'sources', `${name}.js`), text);
      return { module: `sources/${name}.js` };
    };
    const sources = {
      whole: module('whole', `import { writeFileSync } from 'node:fs';\nexport async function read() { writeFileSync(${JSON.stringify(ran)}, ''); }\nsetInterval(() => {}, 1000);\n`),
      gone: module('gone', "import { fetched } from '@konzilo/core/no-such-part';\nexport const read = () => fetched;\n"),
      other: module('other', 'export const fetchAll = () => [];\n'),
      slow: module('slow', 'await new Promise(() => setInterval(() => {}, 1000));\n'),
    };
    const unloaded = await unloadedSources({ sources }, folder, { limit: 3000 });
    assert.deepEqual(unloaded.map(({ source }) => source), ['gone', 'other', 'slow']);
    assert.match(unloaded[0].message, /@konzilo\/core/);
    assert.equal(unloaded[1].message, 'the module exports no function read({ state, settings, now, fetch })');
    assert.equal(unloaded[2].message, 'it had not loaded after 3 seconds');
    assert.equal(existsSync(ran), false);
    assert.deepEqual(await unloadedSources({}, folder), []);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
