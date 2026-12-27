// The editor's files that follow the site's design, written again after a build in another one
// (src/build/editor-files.js).

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { editorFiles } from '../src/build/editor-files.js';

const PUBLISHED = { reason: null };
let folder;
let written;
let warned;
let fails;
let files;

const put = (path, contents) => {
  mkdirSync(dirname(join(folder, path)), { recursive: true });
  writeFileSync(join(folder, path), contents);
};
const design = (size) => put('design/design.json', JSON.stringify({ konzilo: '0.45', values: { '--kz-type-body-size': size } }));

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), `konzilo-editor-files-${process.pid}-`));
  written = 0;
  warned = [];
  fails = false;
  files = editorFiles({
    content: folder,
    write: async () => {
      if (fails) throw new Error('it broke');
      written += 1;
    },
    warn: (message) => warned.push(message),
  });
});

afterEach(() => rmSync(folder, { recursive: true, force: true }));

test('are written as the builder starts, and not again by a build in the same design', async () => {
  design('1rem');
  await files.write();
  assert.equal(written, 1);
  put('articles/first.md', 'Another word.');
  await files.follow(PUBLISHED);
  assert.equal(written, 1);
});

test('are written again after the build of an imported design, and after that of the one before it, or of none', async () => {
  await files.write();
  design('1rem');
  await files.follow(PUBLISHED);
  assert.equal(written, 2, 'the first design');
  design('2rem');
  await files.follow(PUBLISHED);
  assert.equal(written, 3, 'another');
  design('1rem');
  await files.follow(PUBLISHED);
  await files.follow(PUBLISHED);
  assert.equal(written, 4, 'the one before, once');
  rmSync(join(folder, 'design'), { recursive: true });
  await files.follow(PUBLISHED);
  assert.equal(written, 5, 'the default design');
});

test('are written again where a typeface alone has changed, under the name it had', async () => {
  design('1rem');
  put('design/typefaces/text.woff2', 'one');
  await files.write();
  put('design/typefaces/text.woff2', 'two');
  await files.follow(PUBLISHED);
  assert.equal(written, 2);
});

test('are written as the first build brings a site its content, design and all, to a server that had none', async () => {
  rmSync(folder, { recursive: true });
  await files.write();
  design('1rem');
  await files.follow(PUBLISHED);
  assert.equal(written, 2);
});

test('stay as they are after a build that gave visitors nothing new, until one does', async () => {
  await files.write();
  design('1rem');
  await files.follow({ reason: { reason: 'The site could not be built.' } });
  assert.equal(written, 1);
  await files.follow(PUBLISHED);
  assert.equal(written, 2);
});

test('that cannot be written fail no build, and are tried again by the next', async () => {
  await files.write();
  design('1rem');
  fails = true;
  await files.follow(PUBLISHED);
  assert.deepEqual([written, warned.length], [1, 1]);
  assert.match(warned[0], /it broke/);
  fails = false;
  await files.follow(PUBLISHED);
  assert.equal(written, 2);
});

test('that cannot be written as the builder starts stop it', async () => {
  fails = true;
  await assert.rejects(files.write(), /it broke/);
});
