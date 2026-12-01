// The content folder as the intake writes it (content-folder.js): a file that changes is written
// whole beside it and put in its place, so that whatever has it open, as a dev server streaming a
// document does, reads the whole of the file it opened.

import assert from 'node:assert/strict';
import { closeSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { writeContent } from '../src/intake/content-folder.js';

const site = { types: {}, taxonomies: {} };

test('puts a changed file in place whole, so that a reader that opened the one before reads all of it', () => {
  const content = mkdtempSync(join(tmpdir(), 'konzilo-content-folder-'));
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
