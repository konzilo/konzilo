// What the document library shows of each entry, and what refuses its deletion (ADR 0063), in the
// service's role for editors, against a stand-in for Forgejo: each entry's title, its file's size
// from its LFS pointer, and the published and scheduled posts that name it, by a field of kind
// `document` or a link in a body, never a draft, read from the source as its branch stands, to
// whoever may write.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { buildControl } from '../src/build/record.js';
import { editorsService } from '../src/service/editors.js';
import { siteDescription } from '../src/site-description.js';

const PEOPLE = {
  'token ebba': { login: 'ebba', permissions: { push: true, pull: true } },
  'token rut': { login: 'rut', permissions: { push: false, pull: true } },
};

const IMAGES = { smallestWidth: 400, displayWidth: 1280 };
const REPORTS = { label: 'Report', plural: 'Reports', collection: 'reports', elements: ['paragraph'], fields: { file: { label: 'File', type: 'document', control: 'document', most: 1 }, annexes: { label: 'Annexes', type: 'document', control: 'document' } } };
const SITE = siteDescription({ language: 'en_GB', images: IMAGES, types: { article: { collection: 'articles', address: '/{slug}/', elements: ['paragraph'] }, report: REPORTS } });

const ANNUAL = 'd0c000000001';
const ANNEX = 'd0c000000002';
const UNNAMED = 'd0c000000003';
const pointer = (size) => `version https://git-lfs.github.com/spec/v1\noid sha256:${'a'.repeat(64)}\nsize ${size}\n`;
const post = (fields, body = 'Text.\n') => `---\n${Object.entries(fields).map(([name, value]) => `${name}: ${value}`).join('\n')}\n---\n${body}`;

const SOURCE = {
  [`document-library/${ANNUAL}.json`]: JSON.stringify({ title: 'Annual report', slug: 'annual-report', file: '/documents/annual-report-0123456789.pdf', pages: 48 }),
  [`document-library/${ANNEX}.json`]: JSON.stringify({ title: 'Annex', slug: 'annex', file: '/documents/annex-abcdef0123.pdf', pages: 2 }),
  [`document-library/${UNNAMED}.json`]: JSON.stringify({ title: 'Unnamed', slug: 'unnamed', file: '/documents/gone-0000000000.pdf' }),
  'documents/annual-report-0123456789.pdf': pointer(2_516_582),
  'documents/annex-abcdef0123.pdf': pointer(31_000),
  'reports/aaaaaaaaaaaa.md': post({ title: 'The annual report', status: 'published', file: ANNUAL, annexes: `[${ANNEX}]` }),
  'reports/bbbbbbbbbbbb.md': post({ title: 'Next year', status: 'scheduled', date: '2027-01-01T08:00:00Z', file: ANNUAL }),
  'reports/cccccccccccc.md': post({ title: 'A draft', file: UNNAMED }),
  'articles/dddddddddddd.md': post({ title: 'Read the annex', status: 'published' }, 'See [the annex](konzilo:d0c000000002).\n'),
  'articles/eeeeeeeeeeee.md': post({ title: 'Not a field', status: 'published', other: UNNAMED }),
};

describe('the document library\'s entries', () => {
  let folder;
  let count = 0;

  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-documents-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  const answerOf = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });

  const running = async ({ site = SITE, files = SOURCE } = {}) => {
    const source = { head: 1, files: { ...files } };
    const blobOf = (path) => `blob-${createHash('sha1').update(source.files[path]).digest('hex')}`;
    const blobsAsked = [];
    // The blobs Forgejo leaves out of its answer.
    const leftOut = new Set();
    const get = async (url, { headers }) => {
      const { pathname, searchParams } = new URL(url);
      if (pathname === '/api/v1/user') return PEOPLE[headers.authorization] ? answerOf({ login: PEOPLE[headers.authorization].login, is_admin: false }) : answerOf({}, 401);
      if (pathname === '/api/v1/repos/org/source' && headers.authorization !== 'token read-token') return PEOPLE[headers.authorization] ? answerOf({ permissions: PEOPLE[headers.authorization].permissions }) : answerOf({}, 404);
      assert.equal(headers.authorization, 'token read-token');
      if (pathname === '/api/v1/repos/org/source/branches/main') return answerOf({ name: 'main', commit: { id: `c${source.head}` } });
      if (pathname === `/api/v1/repos/org/source/git/trees/c${source.head}`) return answerOf({ tree: Object.keys(source.files).map((path) => ({ path, type: 'blob', sha: blobOf(path) })), truncated: false });
      if (pathname === '/api/v1/repos/org/source/git/blobs') {
        const shas = searchParams.get('shas').split(',');
        blobsAsked.push(...shas);
        return answerOf(shas.filter((sha) => !leftOut.has(sha)).map((sha) => ({ sha, content: Buffer.from(source.files[Object.keys(source.files).find((one) => blobOf(one) === sha)]).toString('base64'), encoding: 'base64' })));
      }
      throw new Error(`nothing to say of ${pathname}`);
    };
    const control = buildControl(join(folder, `control-${(count += 1)}`));
    const service = editorsService({ forgejo: 'http://forgejo', repository: 'org/source', token: 'read-token', control, site: () => site, get });
    const server = createServer((incoming, outgoing) => service.request(incoming, outgoing));
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const documents = async (who, method = 'GET') => {
      const answer = await fetch(`${origin}/_konzilo/documents`, { method, headers: who ? { authorization: `token ${who}` } : {} });
      const text = await answer.text();
      return { status: answer.status, body: text ? JSON.parse(text) : null, headers: answer.headers };
    };
    const save = (changes) => {
      source.head += 1;
      for (const [path, text] of Object.entries(changes)) {
        if (text === undefined) delete source.files[path];
        else source.files[path] = text;
      }
    };
    return {
      documents,
      save,
      blobsAsked,
      leaveOut: (path) => leftOut.add(blobOf(path)),
      giveAll: () => leftOut.clear(),
      close: () => new Promise((go) => {
        server.closeAllConnections();
        server.close(go);
      }),
    };
  };

  const withService = (options, work) => async () => {
    const one = await running(options);
    try {
      await work(one);
    } finally {
      await one.close();
    }
  };

  test('gives each entry\'s title, its file\'s size from its pointer, and the published and scheduled posts that name it', withService({}, async ({ documents }) => {
    const answer = await documents('ebba');
    assert.equal(answer.status, 200);
    assert.equal(answer.headers.get('cache-control'), 'no-store');
    assert.deepEqual(answer.body, {
      documents: [
        {
          id: ANNUAL,
          title: 'Annual report',
          size: 2_516_582,
          names: [
            { id: 'aaaaaaaaaaaa', type: 'report', title: 'The annual report', status: 'published' },
            { id: 'bbbbbbbbbbbb', type: 'report', title: 'Next year', status: 'scheduled' },
          ],
        },
        {
          id: ANNEX,
          title: 'Annex',
          size: 31_000,
          names: [
            { id: 'dddddddddddd', type: 'article', title: 'Read the annex', status: 'published' },
            { id: 'aaaaaaaaaaaa', type: 'report', title: 'The annual report', status: 'published' },
          ],
        },
        // Named by a draft, and by a field of no kind `document`, which name nothing.
        { id: UNNAMED, title: 'Unnamed', size: null, names: [] },
      ],
      unread: [],
    });
  }));

  test('answers whoever may write, who may delete an entry, and tells anyone else nothing', withService({}, async ({ documents }) => {
    for (const who of ['rut', 'nobody', null]) {
      const answer = await documents(who);
      assert.equal(answer.status, 401);
      assert.deepEqual(answer.body, {});
    }
    const posted = await documents('ebba', 'POST');
    assert.equal(posted.status, 405);
    assert.equal(posted.headers.get('allow'), 'GET');
  }));

  test('reads the source again once its latest commit has moved, and only the files whose version is new', withService({}, async ({ documents, save, blobsAsked }) => {
    await documents('ebba');
    const first = blobsAsked.length;
    assert.equal(first, Object.keys(SOURCE).length);
    blobsAsked.length = 0;
    save({ 'reports/aaaaaaaaaaaa.md': post({ title: 'The annual report', status: 'draft', file: ANNUAL }) });
    const answer = await documents('ebba');
    assert.equal(blobsAsked.length, 1);
    assert.deepEqual(answer.body.documents[0].names.map(({ id }) => id), ['bbbbbbbbbbbb'], 'a post made a draft names nothing');
    assert.deepEqual(answer.body.documents[1].names.map(({ id }) => id), ['dddddddddddd']);
  }));

  test('names each post\'s language on a site in several, and gives an entry\'s title in the main language', withService({
    site: siteDescription({ languages: ['sv_SE', 'en_GB'], images: IMAGES, types: { report: REPORTS } }),
    files: {
      [`document-library/${ANNUAL}.json`]: JSON.stringify({ title: { en_GB: 'Annual report', sv_SE: 'Årsredovisning' }, slug: 'annual-report', file: '/documents/annual-report-0123456789.pdf' }),
      'documents/annual-report-0123456789.pdf': pointer(100),
      'reports/sv-SE/aaaaaaaaaaaa.md': post({ title: 'Årsredovisningen', status: 'published', file: ANNUAL }),
      'reports/en-GB/aaaaaaaaaaaa.md': post({ title: 'The annual report', status: 'draft', file: ANNUAL }),
    },
  }, async ({ documents }) => {
    assert.deepEqual((await documents('ebba')).body.documents, [
      { id: ANNUAL, title: 'Årsredovisning', size: 100, names: [{ id: 'aaaaaaaaaaaa', type: 'report', language: 'sv-SE', title: 'Årsredovisningen', status: 'published' }] },
    ]);
  }));

  test('counts a link in a body as the body reads it, and none in a code block', withService({
    files: {
      [`document-library/${ANNUAL}.json`]: SOURCE[`document-library/${ANNUAL}.json`],
      'articles/dddddddddddd.md': post({ title: 'Code', status: 'published' }, '```\n[the report](konzilo:d0c000000001)\n```\n'),
      'articles/eeeeeeeeeeee.md': post({ title: 'In a box', status: 'published' }, ':::note\nSee [it](<konzilo:en/d0c000000001#figures>).\n:::\n'),
    },
  }, async ({ documents }) => {
    assert.deepEqual((await documents('ebba')).body.documents[0].names.map(({ id }) => id), ['eeeeeeeeeeee']);
  }));

  test('names each post it cannot read, which may name any document, and reads again a file Forgejo left out', withService({}, async ({ documents, save, leaveOut, giveAll }) => {
    save({ 'reports/ffffffffffff.md': '---\ntitle: [broken\nstatus: published\n---\nText.\n' });
    leaveOut('articles/dddddddddddd.md');
    const answer = await documents('ebba');
    assert.equal(answer.status, 200);
    assert.deepEqual(answer.body.unread, ['articles/dddddddddddd.md', 'reports/ffffffffffff.md']);
    giveAll();
    assert.deepEqual((await documents('ebba')).body.unread, ['reports/ffffffffffff.md'], 'a file left out is read the next time');
  }));

  // ADR 0098: a coming version is a source file of its own beside its post, and one that is scheduled
  // or published holds a document as a post does, named by its post's title, as a coming version.
  test('names a scheduled or published coming version that names a document by its post\'s title, with the post\'s ID, and never a draft one or one with no post', withService({
    files: {
      [`document-library/${ANNUAL}.json`]: SOURCE[`document-library/${ANNUAL}.json`],
      [`document-library/${ANNEX}.json`]: SOURCE[`document-library/${ANNEX}.json`],
      'reports/aaaaaaaaaaaa.md': post({ title: 'The annual report', status: 'published' }),
      'reports-coming/cccccccccccc.md': post({ title: 'The annual report, corrected', status: 'scheduled', moment: '2027-01-01T08:00:00Z', versionOf: 'aaaaaaaaaaaa', file: ANNUAL }),
      'reports-coming/dddddddddddd.md': post({ title: 'A draft of it', status: 'draft', versionOf: 'aaaaaaaaaaaa', file: ANNEX }),
      'reports-coming/eeeeeeeeeeee.md': post({ title: 'Of no post', status: 'scheduled', moment: '2027-01-01T08:00:00Z', versionOf: 'gone00000000', file: ANNEX }),
      'articles-coming/ffffffffffff.md': post({ title: 'Of another type', status: 'published', versionOf: 'aaaaaaaaaaaa' }, 'See [the annex](konzilo:d0c000000002).\n'),
    },
  }, async ({ documents, save }) => {
    const first = await documents('ebba');
    assert.deepEqual(first.body, {
      documents: [
        { id: ANNUAL, title: 'Annual report', size: null, names: [{ id: 'cccccccccccc', type: 'report', title: 'The annual report', status: 'scheduled', versionOf: 'aaaaaaaaaaaa' }] },
        { id: ANNEX, title: 'Annex', size: null, names: [] },
      ],
      unread: [],
    });
    save({ 'reports-coming/dddddddddddd.md': post({ title: 'A draft of it', status: 'published', versionOf: 'aaaaaaaaaaaa', file: ANNEX }), 'reports-coming/gggggggggggg.md': '---\ntitle: [broken\n---\nText.\n' });
    const second = await documents('ebba');
    assert.deepEqual(second.body.documents[1].names, [{ id: 'dddddddddddd', type: 'report', title: 'The annual report', status: 'published', versionOf: 'aaaaaaaaaaaa' }]);
    assert.deepEqual(second.body.unread, ['reports-coming/gggggggggggg.md'], 'a coming version that cannot be read may name any document');
  }));

  test('names a coming version\'s language on a site in several, by its post\'s title in that language', withService({
    site: siteDescription({ languages: ['sv_SE', 'en_GB'], images: IMAGES, types: { report: REPORTS } }),
    files: {
      [`document-library/${ANNUAL}.json`]: JSON.stringify({ title: { en_GB: 'Annual report', sv_SE: 'Årsredovisning' }, slug: 'annual-report', file: '/documents/annual-report-0123456789.pdf' }),
      'reports/sv-SE/aaaaaaaaaaaa.md': post({ title: 'Årsredovisningen', status: 'published' }),
      'reports/en-GB/aaaaaaaaaaaa.md': post({ title: 'The annual report', status: 'published' }),
      'reports-coming/en-GB/cccccccccccc.md': post({ title: 'Corrected', status: 'scheduled', moment: '2027-01-01T08:00:00Z', versionOf: 'aaaaaaaaaaaa', file: ANNUAL }),
    },
  }, async ({ documents }) => {
    assert.deepEqual((await documents('ebba')).body.documents[0].names, [{ id: 'cccccccccccc', type: 'report', language: 'en-GB', title: 'The annual report', status: 'scheduled', versionOf: 'aaaaaaaaaaaa' }]);
  }));
});
