// A document (ADR 0022), in a site in Compose: a document library entry and its PDF, saved in the
// source, which keeps the PDF in Git LFS, and a published report that names it, which the build
// publishes as `documents/<slug>.pdf` beside its facts in the content repository, the PDF there in
// Git LFS too, its object pushed with it; and a draft that names another document, of which the
// build publishes nothing. The public site serves the document at its address with its headers and
// its hash as its ETag (ADR 0051); a corrected file keeps the address and changes the ETag; a new
// slug leaves the old address leading to the new, and once nothing names it each address it had
// answers 410, while one never live answers 404 (ADR 0036). A share link's build of the draft
// holds its document and no other post's, and the live preview shows a scheduled report's
// document at the moment it goes out, each with a document's headers, while the public site
// answers 404 for it (ADR 0032).

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { makeSite } from './lib/site.js';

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
});
