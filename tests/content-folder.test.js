// The content folder as the intake writes it (content-folder.js): a file that changes is written
// whole beside it and put in its place, so that whatever has it open, as a dev server streaming a
// document does, reads the whole of the file it opened.

import assert from 'node:assert/strict';
import { closeSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { writeContent } from '../src/intake/content-folder.js';

const site = { types: {}, taxonomies: {} };

// A content folder of the test `t`'s own, which goes with it.
const contentOf = (t) => {
  const content = mkdtempSync(join(tmpdir(), `konzilo-content-folder-${process.pid}-`));
  t.after(() => rmSync(content, { recursive: true, force: true }));
  return content;
};

test('puts a changed file in place whole, so that a reader that opened the one before reads all of it', (t) => {
  const content = contentOf(t);
  mkdirSync(join(content, 'documents'));
  const before = Buffer.alloc(64 * 1024, 'a');
  const after = Buffer.alloc(16 * 1024, 'b');
  writeFileSync(join(content, 'documents/report.pdf'), before);
  const inode = statSync(join(content, 'documents/report.pdf')).ino;

  const reader = openSync(join(content, 'documents/report.pdf'), 'r');
  try {
    const { written } = writeContent(content, site, { files: [{ path: 'documents/report.pdf', contents: after }], keep: [] });
    assert.deepEqual(written, ['documents/report.pdf']);
    const read = Buffer.alloc(before.length + 1);
    assert.deepEqual(read.subarray(0, readSync(reader, read, 0, read.length, 0)), before, 'the reader reads the file it opened, whole');
  } finally {
    closeSync(reader);
  }
  assert.deepEqual(readFileSync(join(content, 'documents/report.pdf')), after);
  assert.notEqual(statSync(join(content, 'documents/report.pdf')).ino, inode, 'a new file took its place');
  assert.deepEqual(readdirSync(join(content, 'documents')), ['report.pdf'], 'nothing is left beside it');
});

test('takes off a document of every type that nothing keeps, and leaves another file there alone', (t) => {
  const content = contentOf(t);
  mkdirSync(join(content, 'documents'));
  for (const name of ['report.pdf', 'report.json', 'photo.jpeg', 'photo.json', 'chart.png', 'chart.json', 'scan.webp', 'scan.json', 'notes.txt']) writeFileSync(join(content, 'documents', name), name);
  const { removed } = writeContent(content, site, { files: [{ path: 'documents/chart.png', contents: 'chart.png' }, { path: 'documents/chart.json', contents: 'chart.json' }], keep: [] });
  assert.deepEqual(removed, ['documents/photo.jpeg', 'documents/photo.json', 'documents/report.json', 'documents/report.pdf', 'documents/scan.json', 'documents/scan.webp']);
  assert.deepEqual(readdirSync(join(content, 'documents')).sort(), ['chart.json', 'chart.png', 'notes.txt']);
});

test('leaves an image document alone whose facts already say its hash', (t) => {
  const content = contentOf(t);
  mkdirSync(join(content, 'documents'));
  const hash = 'a'.repeat(64);
  writeFileSync(join(content, 'documents/chart.png'), 'the file');
  writeFileSync(join(content, 'documents/chart.json'), JSON.stringify({ title: 'A chart', type: 'png', size: 8, pages: null, hash, cover: null }));
  let read = false;
  const { written } = writeContent(content, site, { files: [{ path: 'documents/chart.png', contents: () => { read = true; return 'another'; }, hash }], keep: ['documents/chart.json'] });
  assert.deepEqual(written, []);
  assert.equal(read, false);
});
