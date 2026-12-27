// A document as Astro's dev server gives it from the content folder (document-files.js), which the
// live preview streams on: the file it opened, whole, at the length it said, though another is put
// in its place while it is sent.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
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

// A content folder of the test `t`'s own, which goes with it.
const contentOf = (t) => {
  const content = mkdtempSync(join(tmpdir(), `konzilo-dev-documents-${process.pid}-`));
  t.after(() => rmSync(content, { recursive: true, force: true }));
  return content;
};

test('gives the file it opened, whole and at the length it said, though another takes its place at once', async (t) => {
  const content = contentOf(t);
  mkdirSync(join(content, 'documents'));
  const before = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(256 * 1024, 'a')]);
  const after = Buffer.from('%PDF-1.7\nshort\n');
  writeFileSync(join(content, 'documents/report.pdf'), before);
  writeFileSync(join(content, 'documents/report.json'), factsText({ title: 'Report', type: 'pdf', size: before.length, pages: null, hash: 'a'.repeat(64), cover: null }));

  const { response, headers, body } = responseOf();
  devDocuments(() => content)({ method: 'GET', url: '/documents/report.pdf', headers: {} }, response, () => assert.fail('it is the document\'s'));
  writeFileSync(join(content, 'documents/.next'), after);
  renameSync(join(content, 'documents/.next'), join(content, 'documents/report.pdf'));

  const sent = await body;
  assert.equal(headers['content-length'], String(before.length));
  assert.equal(sent.length, before.length);
  assert.ok(sent.equals(before));
});

test('gives an image document with its own type, and nothing at an address of another type', async (t) => {
  const content = contentOf(t);
  mkdirSync(join(content, 'documents'));
  const bytes = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.from('a chart')]);
  writeFileSync(join(content, 'documents/chart.png'), bytes);
  writeFileSync(join(content, 'documents/chart.json'), factsText({ title: 'Chart', type: 'png', size: bytes.length, pages: null, hash: 'b'.repeat(64), cover: null }));
  const { response, headers, body } = responseOf();
  devDocuments(() => content)({ method: 'GET', url: '/documents/chart.png', headers: {} }, response, () => assert.fail('it is the document\'s'));
  assert.ok((await body).equals(bytes));
  assert.equal(headers['content-type'], 'image/png');
  assert.equal(headers['content-disposition'], 'inline; filename="chart.png"');
  assert.equal(headers['content-security-policy'], 'sandbox');
  assert.equal(headers['x-content-type-options'], 'nosniff');
  let passed = false;
  devDocuments(() => content)({ method: 'GET', url: '/documents/chart.pdf', headers: {} }, responseOf().response, () => { passed = true; });
  assert.equal(passed, true, 'chart.pdf is no document of the folder');
});
