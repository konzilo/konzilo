// A document as Astro's dev server gives it from the content folder (document-files.js), which the
// live preview streams on: the file it opened, whole, at the length it said, though another is put
// in its place while it is sent.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';

import { devDocuments } from '../src/astro/document-files.js';
import { factsText } from '../src/format/documents.js';

// A response as the middleware writes to it, its body gathered.
function responseOf() {
  const response = new PassThrough();
  const headers = {};
  response.setHeader = (name, value) => {
    headers[name.toLowerCase()] = value;
  };
  response.removeHeader = (name) => {
    delete headers[name.toLowerCase()];
  };
  const parts = [];
  response.on('data', (part) => parts.push(part));
  const body = new Promise((done, failed) => {
    response.on('end', () => done(Buffer.concat(parts)));
    response.on('error', failed);
  });
  return { response, headers, body };
}

test('gives the file it opened, whole and at the length it said, though another takes its place at once', async () => {
  const content = mkdtempSync(join(tmpdir(), 'konzilo-dev-documents-'));
  mkdirSync(join(content, 'documents'));
  const before = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(256 * 1024, 'a')]);
  const after = Buffer.from('%PDF-1.7\nshort\n');
  writeFileSync(join(content, 'documents/report.pdf'), before);
  writeFileSync(join(content, 'documents/report.json'), factsText({ title: 'Report', size: before.length, pages: null, hash: 'a'.repeat(64), cover: null }));

  const { response, headers, body } = responseOf();
  devDocuments(() => content)({ method: 'GET', url: '/documents/report.pdf', headers: {} }, response, () => assert.fail('it is the document\'s'));
  writeFileSync(join(content, 'documents/.next'), after);
  renameSync(join(content, 'documents/.next'), join(content, 'documents/report.pdf'));

  const sent = await body;
  assert.equal(headers['content-length'], String(before.length));
  assert.equal(sent.length, before.length);
  assert.ok(sent.equals(before));
});
