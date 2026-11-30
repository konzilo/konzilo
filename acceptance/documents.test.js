// A document (ADR 0022), in a site in Compose: a document library entry and its PDF, saved in the
// source, which keeps the PDF in Git LFS, and a published report that names it, which the build
// publishes as `documents/<slug>.pdf` beside its facts in the content repository, the PDF there in
// Git LFS too, its object pushed with it; and a draft that names another document, of which the
// build publishes nothing.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { makeSite } from './lib/site.js';

const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
const DRAFTED = Buffer.from('%PDF-1.7\n% a draft\'s document\n%%EOF\n');
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

describe('a document', () => {
  let site;
  let token;

  const get = async (url, init) => {
    try {
      return await fetch(url, init);
    } catch (error) {
      if (!['ECONNRESET', 'UND_ERR_SOCKET'].includes(error.cause?.code)) throw error;
      return fetch(url, init);
    }
  };
  const api = (path, init = {}) => get(`${site.origin.git}/api/v1${path}`, { ...init, headers: { authorization: `token ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
  const until = async (what, check, within = 300_000) => {
    const deadline = Date.now() + within;
    for (;;) {
      const found = await check();
      if (found) return found;
      assert.ok(Date.now() < deadline, `waited in vain for ${what}`);
      await new Promise((go) => setTimeout(go, 2000));
    }
  };
  // A file's blob in a repository as Git holds it, a pointer where it is in LFS, or null.
  const blobOf = async (repository, path) => {
    const listed = await api(`/repos/${site.name}/${repository}/contents/${path}`);
    if (!listed.ok) return null;
    const { sha: blob } = await listed.json();
    const answer = await api(`/repos/${site.name}/${repository}/git/blobs/${blob}`);
    assert.ok(answer.ok, `${repository}:${path}: ${answer.status}`);
    return Buffer.from((await answer.json()).content, 'base64');
  };
  const pointerTo = (bytes) => new RegExp(`^version https://git-lfs\\.github\\.com/spec/v1\\noid sha256:${sha(bytes)}\\nsize ${bytes.length}\\n$`);

  before(async () => {
    site = await makeSite({ name: `accept-documents-${process.pid}` });
    // A type of the site's own whose posts name documents, with no page of its own, which the
    // site template does not draw.
    const described = join(site.directory, 'site-description.json');
    const description = JSON.parse(readFileSync(described, 'utf8'));
    description.types.report = { label: 'Report', plural: 'Reports', collection: 'reports', elements: ['paragraph'], fields: { file: { label: 'File', type: 'document', control: 'document', most: 1 } } };
    writeFileSync(described, `${JSON.stringify(description, null, 2)}\n`);
    site.up('--build');
    token = site.state('instance-token');
    const files = [
      ['document-library/d0c000000001.json', JSON.stringify({ title: 'Annual report', slug: 'annual-report', file: '/documents/annual-report-0123456789.pdf', pages: 1 })],
      ['documents/annual-report-0123456789.pdf', PDF],
      ['document-library/d0c000000002.json', JSON.stringify({ title: 'Drafted', slug: 'drafted', file: '/documents/drafted-0123456789.pdf', pages: 1 })],
      ['documents/drafted-0123456789.pdf', DRAFTED],
      ['reports/aaaaaaaaaaaa.md', '---\ntitle: The annual report\nslug: the-annual-report\nstatus: published\nfile: d0c000000001\n---\n\nThe year in figures.\n'],
      ['reports/bbbbbbbbbbbb.md', '---\ntitle: A draft\nslug: a-draft\nstatus: draft\nfile: d0c000000002\n---\n\nNot yet.\n'],
    ];
    const saved = await api(`/repos/${site.name}/source/contents?sudo=anna`, {
      method: 'POST',
      body: JSON.stringify({ message: 'Add a report and its document', files: files.map(([path, contents]) => ({ operation: 'create', path, content: Buffer.from(contents).toString('base64') })) }),
    });
    assert.ok(saved.ok, `the save: ${saved.status} ${await saved.text()}`);
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  test('the source keeps the PDF in Git LFS', async () => {
    assert.match((await blobOf('source', 'documents/annual-report-0123456789.pdf')).toString(), pointerTo(PDF));
  });

  test('a published report\'s document is published at its slug, beside its facts, its file in Git LFS in the content repository', async () => {
    const facts = await until('the document\'s facts in the content repository', () => blobOf('content', 'documents/annual-report.json'));
    assert.deepEqual(JSON.parse(facts.toString()), { title: 'Annual report', type: 'pdf', size: PDF.length, pages: 1, hash: sha(PDF), cover: null });
    assert.match((await blobOf('content', 'documents/annual-report.pdf')).toString(), pointerTo(PDF));
    const object = await api(`/repos/${site.name}/content/media/documents/annual-report.pdf`);
    assert.equal(object.status, 200);
    assert.ok(Buffer.from(await object.arrayBuffer()).equals(PDF), 'its LFS object was pushed with it');
    assert.match((await blobOf('content', 'reports/the-annual-report.md')).toString(), /^file: "\/documents\/annual-report\.pdf"$/m);
    assert.match((await blobOf('content', '.gitattributes')).toString(), /^documents\/\*\.pdf filter=lfs diff=lfs merge=lfs -text$/m);
  });

  test('a draft\'s document is published nowhere', async () => {
    assert.equal(await blobOf('content', 'documents/drafted.json'), null);
    assert.equal(await blobOf('content', 'documents/drafted.pdf'), null);
  });
});
