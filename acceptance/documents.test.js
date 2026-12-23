// A document (ADR 0022), in a site in Compose: a source seeded before documents had a folder, whose
// `.gitattributes` the seed's next start gives their LFS line; a document library entry and its PDF,
// saved in the source, which keeps the PDF in Git LFS, and a published report that names it, which the build
// publishes as `documents/<slug>.pdf` beside its facts in the content repository, the PDF there in
// Git LFS too, its object pushed with it; and a draft that names another document, of which the
// build publishes nothing. The public site serves the document at its address with its headers and
// its hash as its ETag (ADR 0051); a corrected file keeps the address and changes the ETag; a new
// slug leaves the old address leading to the new, and once nothing names it each address it had
// answers 410, while one never live answers 404 (ADR 0036). A share link's build of the draft
// holds its document and no other post's, and the live preview shows a scheduled report's
// document at the moment it goes out, each with a document's headers, while the public site
// answers 404 for it (ADR 0032). And the document library in the editor (ADR 0063), before any of
// that: a PDF uploaded in its form, saved in one commit with its page count and a WebP cover
// PDF.js drew of its first page; a corrected file, which keeps the entry and its slug; a scheduled
// report that names it, which stops its deletion, its address answering 404 until the report goes
// out and 200 with every document header from then on; the list, which says each entry's size and
// the published posts that name it; and a deletion, refused while a published post names the
// document, and taking its PDF with it where only a draft does. Last, a
// document library entry deleted while a published post names it: listed among the deleted entries
// with its PDF and its cover, restored with them, deleted again and purged by an Admin (ADR 0077,
// ADR 0078), after which neither repository, cloned anew, holds any of its files, Forgejo holds
// none of its LFS objects in either, the post that names it is refused, naming its field, and its
// address answers 410.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import sharp from 'sharp';

import { errorsMet, openNew, reported } from './lib/editor.js';
import { makeSite, openEditor, signIn } from './lib/site.js';
import { restoreDeleted } from '../src/cms/deleted/restore.js';
import { pdfOf } from '../tests/lib/pdf.js';
import { MOST_DOCUMENT_BYTES } from '../src/format/documents.js';

const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
const DRAFTED = Buffer.from('%PDF-1.7\n% a draft\'s document\n%%EOF\n');
const CORRECTED = Buffer.from('%PDF-1.7\n% corrected\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
const ENTRY = 'document-library/d0c000000001.json';
const REPORT = 'reports/aaaaaaaaaaaa.md';
const entry = (more = {}) => JSON.stringify({ title: 'Annual report', slug: 'annual-report', file: '/documents/annual-report-0123456789.pdf', pages: 1, ...more });
const report = (named = true) => `---\ntitle: The annual report\nslug: the-annual-report\nstatus: published\n${named ? 'file: d0c000000001\n' : ''}---\n\nThe year in figures.\n`;
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
// What a document is served with wherever it is (ADR 0051), its ETag its hash.
const servedAsDocument = (response, name, bytes) => {
  assert.equal(response.headers.get('Content-Type'), 'application/pdf');
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.match(response.headers.get('Content-Security-Policy'), /^sandbox(;|$)/);
  assert.equal(response.headers.get('Content-Disposition'), `inline; filename="${name}"`);
  assert.equal(response.headers.get('ETag'), `"${sha(bytes)}"`);
};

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
  // A save of these files, by their paths, each made or changed, as an editor's is.
  const save = async (message, files) => {
    const operations = [];
    for (const [path, contents] of Object.entries(files)) {
      const listed = await api(`/repos/${site.name}/source/contents/${path}`);
      const existing = listed.ok ? (await listed.json()).sha : null;
      operations.push({ operation: existing ? 'update' : 'create', path, content: Buffer.from(contents).toString('base64'), ...(existing ? { sha: existing } : {}) });
    }
    const saved = await api(`/repos/${site.name}/source/contents?sudo=anna`, { method: 'POST', body: JSON.stringify({ message, files: operations }) });
    assert.ok(saved.ok, `${message}: ${saved.status} ${await saved.text()}`);
  };
  const DOCUMENT = (address) => `${site.origin.site}${address}`;
  const pointerTo = (bytes) => new RegExp(`^version https://git-lfs\\.github\\.com/spec/v1\\noid sha256:${sha(bytes)}\\nsize ${bytes.length}\\n$`);
  // What the source's `.gitattributes` became, and the commits on main, over the seed's starts.
  const reseeded = {};
  const headOf = async () => (await (await api(`/repos/${site.name}/source/branches/main`)).json()).commit.id;

  before(async () => {
    site = await makeSite({ name: `accept-documents-${process.pid}` });
    // A type of the site's own whose posts name documents, at the site template's address for its
    // reports, which it draws, a share link and the live preview showing one.
    const described = join(site.directory, 'site-description.json');
    const description = JSON.parse(readFileSync(described, 'utf8'));
    description.types.report = { label: 'Report', plural: 'Reports', collection: 'reports', address: '/reports/{slug}/', elements: ['paragraph'], fields: { date: {}, file: { label: 'File', type: 'document', control: 'document', most: 1 } } };
    writeFileSync(described, `${JSON.stringify(description, null, 2)}\n`);
    site.up('--build');
    token = site.state('instance-token');
    // A source seeded before documents had a folder, whose `.gitattributes` keeps media alone in
    // LFS, and the seed's next start, and the one after.
    const MEDIA_ONLY = 'media/** filter=lfs diff=lfs merge=lfs -text\n';
    await save('As a site seeded before documents', { '.gitattributes': MEDIA_ONLY });
    reseeded.before = await headOf();
    site.compose('run', '--rm', 'seed');
    reseeded.attributes = (await blobOf('source', '.gitattributes')).toString();
    reseeded.after = await headOf();
    const kept = await (await api(`/repos/${site.name}/source/git/commits/${reseeded.after}`)).json();
    reseeded.message = kept.commit?.message;
    reseeded.parent = kept.parents?.[0]?.sha;
    site.compose('run', '--rm', 'seed');
    reseeded.again = await headOf();
    const files = [
      [ENTRY, entry()],
      ['documents/annual-report-0123456789.pdf', PDF],
      ['document-library/d0c000000002.json', JSON.stringify({ title: 'Drafted', slug: 'drafted', file: '/documents/drafted-0123456789.pdf', pages: 1 })],
      ['documents/drafted-0123456789.pdf', DRAFTED],
      [REPORT, report()],
      ['reports/bbbbbbbbbbbb.md', '---\ntitle: A draft\nslug: a-draft\nstatus: draft\nfile: d0c000000002\n---\n\nNot yet.\n'],
    ];
    const saved = await api(`/repos/${site.name}/source/contents?sudo=anna`, {
      method: 'POST',
      body: JSON.stringify({ message: 'Add a report and its document', files: files.map(([path, contents]) => ({ operation: 'create', path, content: Buffer.from(contents).toString('base64') })) }),
    });
    assert.ok(saved.ok, `the save: ${saved.status} ${await saved.text()}`);
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  test('a source seeded before documents had a folder gets their LFS line at the next start, in one commit, and none at the one after', () => {
    assert.equal(reseeded.attributes, 'media/** filter=lfs diff=lfs merge=lfs -text\ndocuments/** filter=lfs diff=lfs merge=lfs -text\n');
    assert.equal(reseeded.parent, reseeded.before, 'one commit');
    assert.match(reseeded.message, /^Keep every original in Git LFS/);
    assert.equal(reseeded.again, reseeded.after, 'and none at the next start');
  });

  // Uploaded after the start that kept the line, through Forgejo's contents API, as the editor's
  // upload is.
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

  // ADR 0081: an image document goes the way of a PDF, its own type in its address and its headers.
  test('an image document a published report names is published at its slug and its type, in Git LFS in the content repository, and served with its own Content-Type', { timeout: 900_000 }, async () => {
    const CHART = await sharp({ create: { width: 4, height: 3, channels: 3, background: '#2a6f97' } }).png().toBuffer();
    await save('Add a report and its chart', {
      'document-library/d0c0000000a1.json': JSON.stringify({ title: 'Share price chart', slug: 'share-price-chart', file: '/documents/share-price-chart-0123456789.png' }),
      'documents/share-price-chart-0123456789.png': CHART,
      'reports/ffffffffffff.md': '---\ntitle: The chart\nslug: the-chart\nstatus: published\nfile: d0c0000000a1\n---\n\nThe price in a picture.\n',
    });
    assert.match((await blobOf('source', 'documents/share-price-chart-0123456789.png')).toString(), pointerTo(CHART), 'the source keeps it in Git LFS');
    const facts = await until('the chart\'s facts in the content repository', () => blobOf('content', 'documents/share-price-chart.json'), 600_000);
    assert.deepEqual(JSON.parse(facts.toString()), { title: 'Share price chart', type: 'png', size: CHART.length, pages: null, hash: sha(CHART), cover: null });
    assert.match((await blobOf('content', 'documents/share-price-chart.png')).toString(), pointerTo(CHART), 'an LFS pointer in the content repository');
    const object = await api(`/repos/${site.name}/content/media/documents/share-price-chart.png`);
    assert.equal(object.status, 200);
    assert.ok(Buffer.from(await object.arrayBuffer()).equals(CHART), 'its LFS object was pushed with it');
    assert.match((await blobOf('content', '.gitattributes')).toString(), /^documents\/\*\.png filter=lfs diff=lfs merge=lfs -text$/m);
    const response = await until('the chart on the public site', async () => {
      const answer = await get(DOCUMENT('/documents/share-price-chart.png'));
      return answer.status === 200 ? answer : null;
    }, 600_000);
    assert.ok(Buffer.from(await response.arrayBuffer()).equals(CHART));
    assert.equal(response.headers.get('Content-Type'), 'image/png');
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.equal(response.headers.get('Content-Security-Policy'), 'sandbox');
    assert.equal(response.headers.get('Content-Disposition'), 'inline; filename="share-price-chart.png"');
    assert.equal(response.headers.get('Cache-Control'), 'public, no-cache');
    assert.equal(response.headers.get('ETag'), `"${sha(CHART)}"`);
  });

  test('a share link\'s build of the draft holds its document, with a document\'s headers, and no other post\'s', async () => {
    const made = await get(`${site.origin.admin}/_konzilo/shares`, { method: 'POST', headers: { authorization: `token ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ path: 'reports/bbbbbbbbbbbb.md' }) });
    assert.equal(made.status, 201, await made.clone().text());
    const secret = (await made.json()).link.split('#')[1];
    const opened = await get(`${site.origin.preview}/share/`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `secret=${encodeURIComponent(secret)}` });
    assert.equal(opened.status, 303);
    const id = /^\/share\/([A-Za-z0-9_-]{22})\//.exec(opened.headers.get('location'))[1];
    const cookie = opened.headers.get('set-cookie').split(';')[0];
    const shared = (path) => get(`${site.origin.preview}/share/${id}${path}`, { headers: { cookie } });
    const response = await until('the share\'s build', async () => {
      const answer = await shared('/documents/drafted.pdf');
      return answer.status === 200 ? answer : null;
    });
    assert.ok(Buffer.from(await response.arrayBuffer()).equals(DRAFTED));
    servedAsDocument(response, 'drafted.pdf', DRAFTED);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal((await shared('/documents/annual-report.pdf')).status, 404, 'the published report\'s document is not the share\'s');
    assert.equal((await get(DOCUMENT('/documents/drafted.pdf'))).status, 404);
  });

  test('the live preview shows a scheduled report\'s document at the moment it goes out, while the public site answers 404', async () => {
    const SCHEDULED = Buffer.from('%PDF-1.7\n% a scheduled report\'s document\n%%EOF\n');
    const AT = '2099-03-01T08:00:00Z';
    const PATH = 'reports/cccccccccccc.md';
    await save('Schedule a report and its document', {
      'document-library/d0c000000003.json': JSON.stringify({ title: 'Scheduled', slug: 'scheduled', file: '/documents/scheduled-0123456789.pdf', pages: 1 }),
      'documents/scheduled-0123456789.pdf': SCHEDULED,
      [PATH]: `---\ntitle: A scheduled report\nslug: a-scheduled-report\nstatus: scheduled\ndate: ${AT}\nfile: d0c000000003\n---\n\nNot yet.\n`,
    });
    const session = await get(`${site.origin.preview}/_konzilo/preview/session`, { method: 'POST', headers: { origin: site.origin.admin, authorization: `token ${token}` } });
    assert.equal(session.status, 200);
    const cookie = session.headers.get('set-cookie').split(';')[0];
    // Opened in a tab of its own at the moment the report goes out, as a link on its page is.
    const response = await until('the document in the live preview', async () => {
      const answer = await get(`${site.origin.preview}/documents/scheduled.pdf?konzilo-moment=${AT}`, { headers: { cookie, accept: 'text/html,*/*;q=0.8', 'sec-fetch-dest': 'document', 'sec-fetch-mode': 'navigate' } });
      return answer.status === 200 ? answer : null;
    }, 600_000);
    assert.ok(Buffer.from(await response.arrayBuffer()).equals(SCHEDULED));
    servedAsDocument(response, 'scheduled.pdf', SCHEDULED);
    assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow');
    await until('the public site built from the scheduled report', async () => {
      const answer = await get(`${site.origin.admin}/_konzilo/status`, { headers: { authorization: `token ${token}` } });
      const { posts } = answer.status === 200 ? await answer.json() : { posts: [] };
      return posts.find(({ file }) => file === PATH)?.status === 'scheduled';
    });
    assert.equal((await get(DOCUMENT('/documents/scheduled.pdf'))).status, 404);
  });

  describe('in the editor', () => {
    let session;
    let made;
    let corrected;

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
    const saveForm = () => page().getByRole('button', { name: 'Save', exact: true }).click();
    // Once the PDF is read, added, and its first page's picture added as the cover; `buffer` its
    // bytes, or the path of a file too large for Playwright to hand over as bytes.
    const choosePdf = async (name, buffer, pages) => {
      await fileField().locator('.konzilo-document input[type=file]').setInputFiles(typeof buffer === 'string' ? buffer : { name, mimeType: 'application/pdf', buffer });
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

    // Each file a save adds, looked for in the source before it is uploaded, where it is not yet.
    const absent = (...sources) => sources.map((source) => `404 ${site.origin.git}/api/v1/repos/${site.name}/source/contents${source}?ref=main`);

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
      await saveForm();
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
      assert.deepEqual(errorsMet(session.seen).sort(), absent(made.file, made.cover.src).sort());
    });

    test('says in the list each entry\'s size and the published and scheduled posts that name it', { timeout: 120_000 }, async () => {
      await go('#/collections/document-library');
      const row = (title) => page().locator(`[role=row][aria-label^="${title}"]`).first();
      const about = (title) => row(title).locator('[data-konzilo-about]');
      await about('Annual report').waitFor({ timeout: 30_000 });
      assert.equal(await about('Annual report').getAttribute('data-konzilo-about'), `${PDF.length}\u00a0B · Named by ‘The annual report’`);
      assert.equal(await about('Drafted').getAttribute('data-konzilo-about'), `${DRAFTED.length}\u00a0B · Named by no published or scheduled post`, 'a draft names nothing');
      assert.match(await about('Quarterly report').getAttribute('data-konzilo-about'), /^\d+\u00a0B · Named by no published or scheduled post$/);
      assert.equal(await row('Annual report').getAttribute('aria-label'), `Annual report, ${PDF.length}\u00a0B · Named by ‘The annual report’`, 'and the row is named by them');
      // Drawn in the row, for a sighted editor too, wide enough to be read.
      for (const title of ['Annual report', 'Drafted', 'Quarterly report']) {
        const drawn = await about(title).evaluate((cell) => {
          const mark = getComputedStyle(cell, '::before');
          return { content: mark.content, width: Number.parseFloat(mark.width), visible: cell.checkVisibility({ visibilityProperty: true, opacityProperty: true }) };
        });
        assert.match(drawn.content, /^(?:attr\(data-konzilo-about\)|".+")/, `${title}: ${drawn.content}`);
        assert.ok(drawn.visible, `${title}'s mark is shown`);
        assert.ok(drawn.width > 100, `${title}: the mark is ${drawn.width} pixels wide`);
      }
      if (process.env.KONZILO_SHOT) await page().screenshot({ path: process.env.KONZILO_SHOT });
    });

    test('takes a corrected file, which keeps the entry and its slug, and draws a new cover', { timeout: 300_000 }, async () => {
      await go(`#/collections/document-library/entries/${made.path.split('/')[1].replace('.json', '')}`);
      await fileField().getByRole('button', { name: 'Choose a corrected file…' }).waitFor({ timeout: 30_000 });
      corrected = pdfOf({ pages: 5, first: [0.8, 0.1, 0.1] });
      await choosePdf('Quarterly report.pdf', corrected, 5);
      await saveForm();
      const now = await until('the corrected entry', async () => (await entries()).find((one) => one.path === made.path && one.pages === 5), 60_000);
      assert.equal(now.slug, 'quarterly-report');
      assert.notEqual(now.file, made.file);
      assert.match(now.file, /^\/documents\/quarterly-report-[0-9a-f]{10}\.pdf$/);
      assert.notEqual(now.cover.src, made.cover.src, 'a new cover, of the new first page');
      assert.match((await blobOf('source', now.file.slice(1))).toString(), pointerTo(corrected));
      assert.deepEqual(errorsMet(session.seen).sort(), absent(now.file, now.cover.src).sort());
    });

    test('is named by a scheduled report, which stops its deletion, and answers 404 at its address until the report goes out, then 200 with every header', { timeout: 600_000 }, async () => {
      const PATH = 'reports/eeeeeeeeeeee.md';
      const id = made.path.split('/')[1].replace('.json', '');
      const ADDRESS = '/documents/quarterly-report.pdf';
      // Far enough ahead for the build of the save and the refused deletion to be done before it.
      const at = Math.ceil((Date.now() + 120_000) / 1000) * 1000;
      const moment = new Date(at).toISOString().replace('.000', '');
      await save('Schedule the quarterly report', { [PATH]: `---\ntitle: The quarterly report\nslug: the-quarterly-report\nstatus: scheduled\ndate: ${moment}\nfile: ${id}\n---\n\nThe quarter in figures.\n` });
      const status = async () => {
        const answer = await get(`${site.origin.admin}/_konzilo/status`, { headers: { authorization: `token ${token}` } });
        return (answer.status === 200 ? (await answer.json()).posts : []).find(({ file }) => file === PATH)?.status;
      };
      await until('the scheduled report built', async () => (await status()) === 'scheduled', 90_000);
      assert.equal((await get(DOCUMENT(ADDRESS))).status, 404, 'not before the report goes out');

      await go(`#/collections/document-library/entries/${id}`);
      await fileField().getByRole('button', { name: 'Choose a corrected file…' }).waitFor({ timeout: 30_000 });
      await deleteOpen();
      await page().getByText('‘Quarterly report’ was not deleted, since a published or scheduled post names it: ‘The quarterly report’ (scheduled). Take the document out of them first.').waitFor({ timeout: 30_000 });
      assert.ok((await entries()).some(({ path }) => path === made.path), 'the entry stands');
      assert.ok(Date.now() < at, 'the report was still scheduled');
      assert.equal((await get(DOCUMENT(ADDRESS))).status, 404, 'still not before the report goes out');
      // Sveltia logs the refusal it showed.
      assert.deepEqual(errorsMet(session.seen), ['Error: ‘Quarterly report’ was not deleted, since a published or scheduled post names it: ‘The quarterly report’ (scheduled). Take the document out of them first.']);

      // The clock looks at the start of each minute, and the build takes some seconds.
      const response = await until('the document out with its report', async () => {
        const answer = await get(DOCUMENT(ADDRESS));
        if (answer.status === 200) return answer;
        await answer.arrayBuffer();
        return null;
      }, 300_000);
      assert.ok(Date.now() >= at, 'not before its moment');
      assert.ok(Buffer.from(await response.arrayBuffer()).equals(corrected));
      servedAsDocument(response, 'quarterly-report.pdf', corrected);
      assert.equal(response.headers.get('Content-Security-Policy'), 'sandbox');
      assert.equal(response.headers.get('Cache-Control'), 'public, no-cache');
      // The build writes its record once the release it made is current, a moment after the
      // document is served from it.
      await until('the report live in the build\'s record', async () => (await status()) === 'live', 30_000);
    });

    test('refuses to delete an entry a published post names, naming the post, and deletes one only a draft names, its PDF with it', { timeout: 300_000 }, async () => {
      await go('#/collections/document-library/entries/d0c000000001');
      await fileField().getByRole('button', { name: 'Choose a corrected file…' }).waitFor({ timeout: 30_000 });
      await deleteOpen();
      await page().getByText('‘Annual report’ was not deleted, since a published or scheduled post names it: ‘The annual report’. Take the document out of them first.').waitFor({ timeout: 30_000 });
      assert.ok((await entries()).some(({ path }) => path === 'document-library/d0c000000001.json'), 'the entry stands');
      assert.deepEqual(errorsMet(session.seen), ['Error: ‘Annual report’ was not deleted, since a published or scheduled post names it: ‘The annual report’. Take the document out of them first.']);

      await go('#/collections/document-library/entries/d0c000000002');
      await page().getByRole('textbox', { name: 'Title', exact: true }).waitFor({ timeout: 30_000 });
      await page().waitForFunction(() => document.querySelector('.field[data-key-path="title"] input')?.value === 'Drafted');
      await deleteOpen();
      await until('the deletion', async () => !(await entries()).some(({ path }) => path === 'document-library/d0c000000002.json'), 60_000);
      assert.equal(await blobOf('source', 'documents/drafted-0123456789.pdf'), null, 'its PDF went with it, which no other entry names');
      assert.ok(await blobOf('source', 'documents/annual-report-0123456789.pdf'), 'and no other');
      assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
    });

    test('takes a PDF just under the largest a document may be, through Forgejo, and publishes it', { timeout: 1_200_000 }, async () => {
      const folder = mkdtempSync(join(tmpdir(), 'konzilo-full-size-'));
      try {
        const size = MOST_DOCUMENT_BYTES - 1000;
        const pdf = pdfOf({ pages: 2, size });
        const file = join(folder, 'Full size.pdf');
        writeFileSync(file, pdf);
        await openNew(page(), 'document-library', '.field[data-key-path="file"] .konzilo-document');
        await choosePdf('Full size.pdf', file, 2);
        await page().getByRole('textbox', { name: 'Title', exact: true }).fill('Full size');
        await page().getByRole('textbox', { name: 'Slug', exact: true }).fill('full-size');
        await saveForm();
        const full = await until('the full-size entry', async () => (await entries()).find((one) => one.title === 'Full size'), 600_000);
        assert.match((await blobOf('source', full.file.slice(1))).toString(), pointerTo(pdf), 'the PDF in Git LFS, whole');
        assert.deepEqual(errorsMet(session.seen).sort(), absent(full.file, full.cover.src).sort());
        assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
        const id = full.path.split('/')[1].replace('.json', '');
        await save('Publish a report of the full-size document', { 'reports/dddddddddddd.md': `---\ntitle: The full report\nslug: the-full-report\nstatus: published\nfile: ${id}\n---\n\nAll of it.\n` });
        const response = await until('the full-size document on the public site', async () => {
          const answer = await get(DOCUMENT('/documents/full-size.pdf'), { method: 'HEAD' });
          return answer.status === 200 ? answer : null;
        }, 900_000);
        assert.equal(response.headers.get('Content-Length'), String(size));
        assert.equal(response.headers.get('ETag'), `"${sha(pdf)}"`);
        // Named no longer, so that the builds after it carry nothing of it.
        await save('Name no document in the full report', { 'reports/dddddddddddd.md': '---\ntitle: The full report\nslug: the-full-report\nstatus: published\n---\n\nAll of it.\n' });
        await until('the full-size document gone', async () => (await get(DOCUMENT('/documents/full-size.pdf'), { method: 'HEAD' })).status === 410, 600_000);
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    });
  });

  test('the public site serves it at its address with its headers and its hash as its ETag, 304 to a request that has it, and a draft\'s not at all', async () => {
    const response = await until('the document on the public site', async () => {
      const answer = await get(DOCUMENT('/documents/annual-report.pdf'));
      return answer.status === 200 ? answer : null;
    });
    assert.ok(Buffer.from(await response.arrayBuffer()).equals(PDF));
    assert.equal(response.headers.get('Content-Type'), 'application/pdf');
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.equal(response.headers.get('Content-Security-Policy'), 'sandbox');
    assert.equal(response.headers.get('Content-Disposition'), 'inline; filename="annual-report.pdf"');
    assert.equal(response.headers.get('Cache-Control'), 'public, no-cache');
    assert.equal(response.headers.get('ETag'), `"${sha(PDF)}"`);
    assert.equal((await get(DOCUMENT('/documents/annual-report.pdf'), { headers: { 'If-None-Match': `"${sha(PDF)}"` } })).status, 304);
    assert.equal((await get(DOCUMENT('/documents/drafted.pdf'))).status, 404);
  });

  test('a corrected file keeps its address and changes its ETag', async () => {
    await save('Correct the annual report', { 'documents/annual-report-abcdef0123.pdf': CORRECTED, [ENTRY]: entry({ file: '/documents/annual-report-abcdef0123.pdf' }) });
    const response = await until('the corrected document', async () => {
      const answer = await get(DOCUMENT('/documents/annual-report.pdf'), { headers: { 'If-None-Match': `"${sha(PDF)}"` } });
      return answer.status === 200 ? answer : null;
    });
    assert.equal(response.headers.get('ETag'), `"${sha(CORRECTED)}"`);
    assert.ok(Buffer.from(await response.arrayBuffer()).equals(CORRECTED));
  });

  test('a new slug leaves its old address leading to the new one', async () => {
    await save('Rename the annual report', { [ENTRY]: entry({ slug: 'annual-report-2026', file: '/documents/annual-report-abcdef0123.pdf' }) });
    await until('the document at its new address', async () => (await get(DOCUMENT('/documents/annual-report-2026.pdf'))).status === 200);
    const moved = await get(DOCUMENT('/documents/annual-report.pdf'), { redirect: 'manual' });
    assert.deepEqual([moved.status, moved.headers.get('Location')], [301, '/documents/annual-report-2026.pdf']);
  });

  test('once nothing names it, each address it had answers 410, and one never live 404', async () => {
    await save('Name no document in the report', { [REPORT]: report(false) });
    await until('the document gone', async () => (await get(DOCUMENT('/documents/annual-report-2026.pdf'))).status === 410);
    assert.equal((await get(DOCUMENT('/documents/annual-report.pdf'), { redirect: 'manual' })).status, 410);
    assert.equal((await get(DOCUMENT('/documents/never-published.pdf'))).status, 404);
  });

  describe('deleted, restored and purged', () => {
    const PURGED = 'document-library/d0c000000003.json';
    const POST = 'reports/cccccccccccc.md';
    const FIRST = Buffer.from('%PDF-1.7\n% the report to purge, with a mistake\n%%EOF\n');
    const SECOND = Buffer.from('%PDF-1.7\n% the report to purge, corrected\n%%EOF\n');
    const named = (file, cover) => JSON.stringify({ title: 'Report to purge', slug: 'report-to-purge', file: `/${file}`, pages: 1, cover: { src: `/${cover}`, alt: '' } });
    const files = { first: 'documents/report-to-purge-1111111111.pdf', second: 'documents/report-to-purge-2222222222.pdf', firstCover: 'media/report-to-purge-cover-1.webp', secondCover: 'media/report-to-purge-cover-2.webp' };
    // A purge waits for Forgejo to let go of what went, and an LFS object only a minute after it came.
    const PURGED_WITHIN = 600_000;
    let credential;
    let covers;

    const service = async (path, init = {}) => {
      const answer = await get(`${site.origin.admin}${path}`, { ...init, headers: { authorization: credential, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
      const text = await answer.text();
      return { status: answer.status, body: text ? JSON.parse(text) : null };
    };
    const remove = async (message, paths) => {
      const operations = [];
      for (const path of paths) operations.push({ operation: 'delete', path, sha: (await (await api(`/repos/${site.name}/source/contents/${path}`)).json()).sha });
      const saved = await api(`/repos/${site.name}/source/contents?sudo=anna`, { method: 'POST', body: JSON.stringify({ message, files: operations }) });
      assert.ok(saved.ok, `${message}: ${saved.status}`);
    };
    const object = (bytes) => ({ oid: sha(bytes), size: bytes.length });
    // Whether Forgejo holds each LFS object in a repository, as its batch API answers the instance's
    // account, asked inside the copy, as the proxy lets only the source's LFS through.
    const held = (repository, objects) => {
      const script = `const token = require('fs').readFileSync('/secret/token', 'utf8').trim();
fetch('http://forgejo:3000/${site.name}/${repository}.git/info/lfs/objects/batch', { method: 'POST', headers: { authorization: 'Basic ' + Buffer.from('konzilo:' + token).toString('base64'), accept: 'application/vnd.git-lfs+json', 'content-type': 'application/vnd.git-lfs+json' }, body: process.argv[1] })
  .then(async (answer) => { if (!answer.ok) throw new Error('the LFS batch: ' + answer.status); console.log(JSON.stringify((await answer.json()).objects.map(({ error }) => error?.code !== 404))); })
  .catch((error) => { console.error(error.message); process.exit(1); });`;
      const said = site.compose('run', '--rm', '--no-deps', '-T', '--entrypoint', 'node', 'purge', '-e', script, JSON.stringify({ operation: 'download', transfers: ['basic'], objects }));
      return JSON.parse(said.trim().split('\n').at(-1));
    };
    // A repository cloned anew from Forgejo, inside the copy, where Git reaches it: every path any
    // commit of any branch holds.
    const pathsAnew = (name) => new Set(site.compose('run', '--rm', '--no-deps', '-T', '--entrypoint', 'sh', 'purge', '-c', [
      'set -e',
      'cd /tmp',
      `H="Authorization: Basic $(printf 'konzilo:%s' "$(cat /secret/token)" | base64 -w0)"`,
      `GIT_LFS_SKIP_SMUDGE=1 git -c http.extraHeader="$H" clone --quiet --mirror http://forgejo:3000/${site.name}/${name}.git r`,
      'cd r',
      'git log --all --format= --name-only | sort -u',
    ].join('\n')).split('\n').filter(Boolean));
    const record = () => JSON.parse(site.compose('exec', '-T', 'builder', 'cat', '/control/published.json'));
    const etag = async () => {
      const answer = await get(DOCUMENT('/documents/report-to-purge.pdf'));
      await answer.arrayBuffer();
      return answer.status === 200 ? answer.headers.get('ETag') : null;
    };

    before(async () => {
      const session = await openEditor('chromium', site);
      try {
        await signIn(session, site);
        // Once the editor holds what Sveltia signed in with.
        await session.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
        const user = await session.page.waitForFunction(() => {
          try {
            return JSON.parse(localStorage.getItem('sveltia-cms.user'))?.token ?? false;
          } catch {
            return false;
          }
        }, null, { timeout: 60_000 });
        credential = `token ${await user.jsonValue()}`;
        assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
      } finally {
        await session.browser.close();
      }
      const cover = (red) => sharp({ create: { width: 1600, height: 1200, channels: 3, background: { r: red, g: 40, b: 40 } } }).webp().toBuffer();
      covers = { first: await cover(200), second: await cover(90) };
      await save('Add a report to purge', { [files.first]: FIRST, [files.firstCover]: covers.first, [PURGED]: named(files.first, files.firstCover), [POST]: '---\ntitle: The report to purge\nslug: the-report-to-purge\nstatus: published\nfile: d0c000000003\n---\n\nA report.\n' });
      await until('the document published', async () => (await etag()) === `"${sha(FIRST)}"`);
      // A corrected file, with a new cover; the first file and cover stay, named by no entry.
      await save('Correct the report to purge', { [files.second]: SECOND, [files.secondCover]: covers.second, [PURGED]: named(files.second, files.secondCover) });
      await until('the corrected document published', async () => (await etag()) === `"${sha(SECOND)}"`);
      // Deleted with its file and its cover, as the document library deletes it, while the post
      // still names it.
      await remove('Delete the report to purge', [PURGED, files.second, files.secondCover]);
    }, { timeout: 1_200_000 });

    test('is listed among the deleted entries with its PDF and its cover, and restored with them', { timeout: 600_000 }, async () => {
      const listed = await until('the deleted entry listed', async () => (await service('/_konzilo/deleted?collection=document-library')).body?.deleted?.find(({ path }) => path === PURGED), 120_000);
      assert.deepEqual(listed.along, [files.second, files.secondCover]);
      const restored = await restoreDeleted({
        entry: listed,
        api: `${site.origin.git}/api/v1`,
        repository: `${site.name}/source`,
        branch: 'main',
        credential: () => credential,
        ask: get,
        lock: { beforeRestoring: async () => ({ done: async () => {} }) },
        latestSave: async () => null,
      });
      assert.deepEqual(restored, { restored: true });
      assert.match((await blobOf('source', files.second)).toString(), pointerTo(SECOND), 'its PDF back in Git LFS');
      assert.ok(Buffer.from(await (await api(`/repos/${site.name}/source/media/${files.second}`)).arrayBuffer()).equals(SECOND));
      assert.ok(Buffer.from(await (await api(`/repos/${site.name}/source/media/${files.secondCover}`)).arrayBuffer()).equals(covers.second), 'its cover back');
      assert.equal(JSON.parse((await blobOf('source', PURGED)).toString()).file, `/${files.second}`);
      await until('the document published again', async () => (await etag()) === `"${sha(SECOND)}"`);
    });

    test('is purged by an Admin while a post names it: no commit of either repository reaches its files, Forgejo holds none of its LFS objects, the post is refused and its address answers 410', { timeout: 1_200_000 }, async () => {
      await remove('Delete the report to purge again', [PURGED, files.second, files.secondCover]);
      await until('the deleted entry listed', async () => (await service('/_konzilo/deleted?collection=document-library')).body?.deleted?.some(({ path }) => path === PURGED), 120_000);
      assert.deepEqual(held('source', [object(FIRST), object(SECOND)]), [true, true]);
      assert.deepEqual(held('content', [object(FIRST), object(SECOND)]), [true, true], 'both files were published');

      const asked = await service('/_konzilo/purge', { method: 'POST', body: JSON.stringify({ path: PURGED, course: 'anyway' }) });
      assert.equal(asked.status, 202, JSON.stringify(asked.body));
      const { id } = asked.body.purge;
      const ended = await until('the purge ended', async () => {
        const now = (await service('/_konzilo/purge')).body.purge;
        return now?.id === id && ['done', 'failed'].includes(now.state) ? now : null;
      }, PURGED_WITHIN);
      assert.equal(ended.state, 'done', JSON.stringify(ended));

      const source = pathsAnew('source');
      for (const path of [PURGED, ...Object.values(files)]) assert.ok(!source.has(path), `no source commit holds ${path}`);
      assert.ok(source.has(POST), 'the post that names it stays');
      const content = pathsAnew('content');
      for (const path of ['documents/report-to-purge.pdf', 'documents/report-to-purge.json']) assert.ok(!content.has(path), `no content commit holds ${path}`);
      assert.ok(![...content].some((path) => path.startsWith('media/report-to-purge-cover-')), 'nor a master of its covers');
      assert.deepEqual(held('source', [object(FIRST), object(SECOND), object(covers.first), object(covers.second)]), [false, false, false, false], 'its LFS objects are gone from the source');
      assert.deepEqual(held('content', [object(FIRST), object(SECOND)]), [false, false], 'and from the content repository');

      await until('its address gone', async () => {
        const answer = await get(DOCUMENT('/documents/report-to-purge.pdf'));
        await answer.arrayBuffer();
        return answer.status === 410;
      });
      const refused = record().posts[POST];
      assert.equal(refused.state, 'refused', JSON.stringify(refused));
      assert.ok(refused.refusals.some(({ name, field }) => name === 'refusal.document-gone' && (field?.name ?? field) === 'file'), JSON.stringify(refused.refusals));
    });
  });
});
