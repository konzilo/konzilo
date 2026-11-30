// A document (ADR 0022), in a site in Compose: a document library entry and its PDF, saved in the
// source, which keeps the PDF in Git LFS, and a published report that names it, which the build
// publishes as `documents/<slug>.pdf` beside its facts in the content repository, the PDF there in
// Git LFS too, its object pushed with it; and a draft that names another document, of which the
// build publishes nothing. And the document library in the editor (ADR 0063): a PDF uploaded in
// its form, saved in one commit with its page count and a WebP cover PDF.js drew of its first page;
// a corrected file, which keeps the entry and its slug; the list, which says each entry's size and
// the published posts that name it; and a deletion, refused while a published post names the
// document, and taking its PDF with it where only a draft does.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { openEditor, openNew, signIn } from './lib/editor.js';
import { makeSite } from './lib/site.js';
import { pdfOf } from '../tests/lib/pdf.js';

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

  describe('in the editor', () => {
    let session;
    let made;

    const page = () => session.page;
    const go = (hash) => page().evaluate((to) => {
      window.location.hash = to;
    }, hash);
    const entries = async () => {
      const listed = await api(`/repos/${site.name}/source/contents/document-library`);
      const found = [];
      for (const { path } of await listed.json()) {
        const { content } = await (await api(`/repos/${site.name}/source/contents/${path}`)).json();
        found.push({ path, ...JSON.parse(Buffer.from(content, 'base64').toString()) });
      }
      return found;
    };
    const entryTitled = (title) => until(`the entry ${title}`, async () => (await entries()).find((one) => one.title === title), 60_000);
    const lfsObject = async (path) => Buffer.from(await (await api(`/repos/${site.name}/source/media/${path}`)).arrayBuffer());
    const fileField = () => page().locator('.field[data-key-path="file"]');
    const coverField = () => page().locator('.field[data-key-path="cover"]');
    const save = () => page().getByRole('button', { name: 'Save', exact: true }).click();
    // Once the PDF is read, added, and its first page's picture added as the cover.
    const choosePdf = async (name, buffer, pages) => {
      await fileField().locator('.konzilo-document input[type=file]').setInputFiles({ name, mimeType: 'application/pdf', buffer });
      await page().waitForFunction((count) => {
        const about = document.querySelector('.field[data-key-path="file"] .konzilo-document-about')?.textContent;
        const cover = document.querySelector('.field[data-key-path="cover"] .konzilo-pick-picture img:not([hidden])');
        return about === `${count} pages` && cover?.src.startsWith('blob:') && document.querySelector('.field[data-key-path="cover"] .konzilo-pick-status').textContent === '';
      }, pages, { timeout: 60_000 });
      assert.equal(await fileField().locator('.konzilo-pick-note').textContent(), '');
    };
    const deleteOpen = async () => {
      await page().getByRole('button', { name: 'Show Editor Options' }).click();
      await page().getByRole('menuitem', { name: /Delete/ }).click();
      await page().getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click();
    };

    before(async () => {
      session = await openEditor('chromium', site);
      await signIn(session, site);
    }, { timeout: 300_000 });

    after(() => session?.browser.close());

    test('saves a PDF uploaded in the form in one commit with its page count and a WebP cover of its first page', { timeout: 300_000 }, async () => {
      await openNew(page(), 'document-library', '.field[data-key-path="file"] .konzilo-document');
      const pdf = pdfOf({ pages: 2 });
      await choosePdf('Quarterly report.pdf', pdf, 2);
      await page().getByRole('textbox', { name: 'Title', exact: true }).fill('Quarterly report');
      await page().getByRole('textbox', { name: 'Slug', exact: true }).fill('quarterly-report');
      await save();
      made = await entryTitled('Quarterly report');
      assert.match(made.path, /^document-library\/[0-9a-f]{12}\.json$/);
      assert.equal(made.slug, 'quarterly-report');
      assert.equal(made.pages, 2);
      assert.match(made.file, /^\/documents\/quarterly-report-[0-9a-f]{10}\.pdf$/);
      assert.match(made.cover.src, /^\/media\/quarterly-report-[0-9a-f]{10}\.webp$/);
      assert.deepEqual(Object.keys(made.cover), ['src'], 'its alt text empty, and the first page\'s');
      assert.match((await blobOf('source', made.file.slice(1))).toString(), pointerTo(pdf), 'the PDF in Git LFS');
      const cover = await lfsObject(made.cover.src.slice(1));
      assert.deepEqual([cover.subarray(0, 4).toString('latin1'), cover.subarray(8, 12).toString('latin1')], ['RIFF', 'WEBP'], 'the cover a WebP, in Git LFS');
      const [commit] = await (await api(`/repos/${site.name}/source/commits?path=${made.path}&limit=1`)).json();
      assert.deepEqual(commit.files.map(({ filename }) => filename).sort(), [made.cover.src.slice(1), made.file.slice(1), made.path].sort(), 'in one commit');
    });

    test('says in the list each entry\'s size and the published and scheduled posts that name it', { timeout: 120_000 }, async () => {
      await go('#/collections/document-library');
      const about = (title) => page().locator(`[data-konzilo-about][aria-label^="${title}"]`).first();
      await about('Annual report').waitFor({ timeout: 30_000 });
      assert.equal(await about('Annual report').getAttribute('data-konzilo-about'), `${PDF.length} B · Named by “The annual report”`);
      assert.equal(await about('Drafted').getAttribute('data-konzilo-about'), `${DRAFTED.length} B · Named by no published or scheduled post`, 'a draft names nothing');
      assert.match(await about('Quarterly report').getAttribute('data-konzilo-about'), /^\d+ B · Named by no published or scheduled post$/);
    });

    test('takes a corrected file, which keeps the entry and its slug, and draws a new cover', { timeout: 300_000 }, async () => {
      await go(`#/collections/document-library/entries/${made.path.split('/')[1].replace('.json', '')}`);
      await fileField().getByRole('button', { name: 'Choose a corrected file…' }).waitFor({ timeout: 30_000 });
      const corrected = pdfOf({ pages: 5, first: [0.8, 0.1, 0.1] });
      await choosePdf('Quarterly report.pdf', corrected, 5);
      await save();
      const now = await until('the corrected entry', async () => (await entries()).find((one) => one.path === made.path && one.pages === 5), 60_000);
      assert.equal(now.slug, 'quarterly-report');
      assert.notEqual(now.file, made.file);
      assert.match(now.file, /^\/documents\/quarterly-report-[0-9a-f]{10}\.pdf$/);
      assert.notEqual(now.cover.src, made.cover.src, 'a new cover, of the new first page');
      assert.match((await blobOf('source', now.file.slice(1))).toString(), pointerTo(corrected));
    });

    test('refuses to delete an entry a published post names, naming the post, and deletes one only a draft names, its PDF with it', { timeout: 300_000 }, async () => {
      await go('#/collections/document-library/entries/d0c000000001');
      await fileField().getByRole('button', { name: 'Choose a corrected file…' }).waitFor({ timeout: 30_000 });
      await deleteOpen();
      await page().getByText('“Annual report” was not deleted, since a published or scheduled post names it: “The annual report”. Take the document out of them first.').waitFor({ timeout: 30_000 });
      assert.ok((await entries()).some(({ path }) => path === 'document-library/d0c000000001.json'), 'the entry stands');

      await go('#/collections/document-library/entries/d0c000000002');
      await page().getByRole('textbox', { name: 'Title', exact: true }).waitFor({ timeout: 30_000 });
      await page().waitForFunction(() => document.querySelector('.field[data-key-path="title"] input')?.value === 'Drafted');
      await deleteOpen();
      await until('the deletion', async () => !(await entries()).some(({ path }) => path === 'document-library/d0c000000002.json'), 60_000);
      assert.equal(await blobOf('source', 'documents/drafted-0123456789.pdf'), null, 'its PDF went with it, which no other entry names');
      assert.ok(await blobOf('source', 'documents/annual-report-0123456789.pdf'), 'and no other');
      assert.deepEqual(session.seen.refused, []);
      assert.deepEqual(session.seen.outside, []);
    });
  });
});
