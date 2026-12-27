// A checkout of the source repository, as the intake reads its originals from it
// (source-checkout.js): a folder in no Git repository gives each as its file there is, and any other
// failure of Git throws, so that a checkout is never read as a folder of files.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { MOST_BYTES } from '../src/format/originals.js';
import { documentsIn, imageOriginalsIn } from '../src/source-checkout.js';

const PDF = Buffer.from('%PDF-1.7\nthe report\n%%EOF\n');

test('a folder in no Git repository gives an original as its file there is', (t) => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-no-git-${process.pid}-`));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(join(folder, 'documents'));
  writeFileSync(join(folder, 'documents/report.pdf'), PDF);
  const original = documentsIn(folder)('documents/report.pdf');
  assert.equal(original.hash, createHash('sha256').update(PDF).digest('hex'));
  assert.equal(original.size, PDF.length);
});

test('a checkout Git cannot read throws, rather than be read as a folder of files', (t) => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-broken-git-${process.pid}-`));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  execFileSync('git', ['init', '--quiet', folder]);
  mkdirSync(join(folder, 'documents'));
  writeFileSync(join(folder, 'documents/report.pdf'), PDF);
  writeFileSync(join(folder, '.git/config'), '[core\nthis is no config\n');
  assert.throws(() => documentsIn(folder), /git rev-parse failed/);
});

test('an image larger than an original may be is read no further than tells that it is', (t) => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-large-image-${process.pid}-`));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(join(folder, 'media/2026'), { recursive: true });
  writeFileSync(join(folder, 'media/2026/small.png'), 'small');
  writeFileSync(join(folder, 'media/large.png'), 'large');
  // More than a buffer holds, and none of it on the disk.
  truncateSync(join(folder, 'media/large.png'), 12 * 1024 ** 3);
  const read = Object.fromEntries(imageOriginalsIn(folder).map(({ path, contents }) => [path, contents()]));
  assert.equal(read['media/2026/small.png'].toString(), 'small');
  assert.equal(read['media/large.png'].length, MOST_BYTES + 1);
});
