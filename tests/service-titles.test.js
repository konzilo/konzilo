// The list of titles internal links are chosen from (ADR 0035), in the service's role for editors,
// against a stand-in for Forgejo: each post of a type with an address and each term of a taxonomy
// with one, drafts among them, read from the source repository and read again when the source's
// latest commit changes, with what the last build published, to whoever may read the source.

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
import { working } from './lib/worked.js';

const PEOPLE = {
  'token anna': { login: 'anna', permissions: { push: true, pull: true } },
  'token ebba': { login: 'ebba', permissions: { push: true, pull: true } },
  'token rut': { login: 'rut', permissions: { push: false, pull: true } },
  'token olle': { login: 'olle', permissions: { push: false, pull: false } },
};

const IMAGES = { smallestWidth: 400, displayWidth: 1280 };
const NOTES = { label: 'Note', plural: 'Notes', collection: 'notes', elements: ['paragraph'], fields: {} };
const ONE_LANGUAGE = siteDescription({
  language: 'en_GB',
  images: IMAGES,
  types: { article: { collection: 'articles', address: '/{slug}/', elements: ['paragraph', 'heading'] }, note: NOTES },
  taxonomies: { topics: { address: '/topics/{slug}/' } },
});

const PUBLISHED = 'articles/aaaaaaaaaaaa.md';
const DRAFT = 'articles/bbbbbbbbbbbb.md';
const SCHEDULED = 'articles/cccccccccccc.md';
const NOTE = 'notes/dddddddddddd.md';
const TOPIC = 'topics/eeeeeeeeeeee.json';
const AUTHOR = 'authors/ffffffffffff.json';
const ENTRY = 'image-library/gggggggggggg.json';
const DOCUMENT = 'document-library/d0c000000001.json';

const post = (fields, body = 'Text.\n') => `---\n${Object.entries(fields).map(([name, value]) => `${name}: ${value}`).join('\n')}\n---\n${body}`;

const SOURCE = {
  [PUBLISHED]: post({ title: 'The harbour', headline: 'The harbour opens at dawn', status: 'published' }, '## <a id="the-quay"></a>The *quay*\n\nText.\n\n### No anchor\n\n```\n## <a id="in-code"></a>Not a heading\n```\n\n:::section\n## <a id="inside"></a>Inside a section\n:::\n'),
  [DRAFT]: post({ title: 'The lighthouse' }),
  [SCHEDULED]: post({ title: 'The ferry', status: 'scheduled', date: '2026-12-24T08:00:00Z' }),
  [NOTE]: post({ title: 'A note', status: 'published' }),
  [TOPIC]: '{ "name": "Harbours", "slug": "harbours" }',
  [AUTHOR]: '{ "name": "Anna" }',
  [ENTRY]: '{ "src": "/media/a.webp", "alt": "A" }',
  [DOCUMENT]: '{ "title": "Annual report 2026", "slug": "annual-report-2026", "file": "/documents/annual-report-2026-0123456789.pdf", "pages": 48 }',
  'settings.json': '{}',
};

// What the last build published: the published article at its address, and the topic's page.
const RECORD = {
  source: 'c1',
  posts: {
    [PUBLISHED]: { id: 'aaaaaaaaaaaa', type: 'article', title: 'The harbour', state: 'live', address: '/the-harbour/', shown: true },
    [DRAFT]: { id: 'bbbbbbbbbbbb', type: 'article', title: 'The lighthouse', state: 'off', address: null, shown: false },
    [SCHEDULED]: { id: 'cccccccccccc', type: 'article', title: 'The ferry', state: 'waiting', address: null, shown: false },
  },
  terms: { [TOPIC]: '/topics/harbours/' },
};

describe('the list of titles', () => {
  let folder;
  let count = 0;

  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-titles-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  const answerOf = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });

  const running = async ({ site = ONE_LANGUAGE, files = SOURCE, record = RECORD } = {}) => {
    const source = { head: 1, files: { ...files } };
    const asked = [];
    // A file's version follows its contents, as Git's does.
    const blobOf = (path) => `blob-${createHash('sha1').update(source.files[path]).digest('hex')}`;
    const blobsAsked = [];
    const get = async (url, { headers }) => {
      const { pathname, searchParams } = new URL(url);
      asked.push(pathname);
      if (pathname === '/api/v1/user') return PEOPLE[headers.authorization] ? answerOf({ login: PEOPLE[headers.authorization].login, is_admin: false }) : answerOf({}, 401);
      if (pathname === '/api/v1/repos/org/source' && headers.authorization !== 'token read-token') return PEOPLE[headers.authorization] ? answerOf({ permissions: PEOPLE[headers.authorization].permissions }) : answerOf({}, 404);
      assert.equal(headers.authorization, 'token read-token', `${pathname} is asked with the service's own credential`);
      if (pathname === '/api/v1/repos/org/source/branches/main') return answerOf({ name: 'main', commit: { id: `c${source.head}` } });
      if (pathname === `/api/v1/repos/org/source/git/trees/c${source.head}`) {
        return answerOf({ tree: Object.keys(source.files).map((path) => ({ path, type: 'blob', sha: blobOf(path) })), truncated: false });
      }
      if (pathname === '/api/v1/repos/org/source/git/blobs') {
        const shas = searchParams.get('shas').split(',');
        blobsAsked.push(...shas);
        assert.ok(shas.length <= 30, 'blobs are asked for 30 at a time at most');
        return answerOf(shas.map((sha) => {
          const path = Object.keys(source.files).find((one) => blobOf(one) === sha);
          return { sha, content: Buffer.from(source.files[path]).toString('base64'), encoding: 'base64' };
        }));
      }
      throw new Error(`nothing to say of ${pathname}`);
    };
    const control = buildControl(join(folder, `control-${(count += 1)}`));
    if (record) control.writeRecord(record);
    const service = editorsService({ forgejo: 'http://forgejo', repository: 'org/source', token: 'read-token', control, site: () => site, get });
    const server = createServer((incoming, outgoing) => service.request(incoming, outgoing));
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const titles = async (who, method = 'GET', query = '') => {
      const answer = await fetch(`${origin}/_konzilo/titles${query}`, { method, headers: who ? { authorization: `token ${who}` } : {} });
      const text = await answer.text();
      return { status: answer.status, body: text ? JSON.parse(text) : null, headers: answer.headers };
    };
    // A save: a new commit, with these files changed, a file given as undefined removed.
    const save = (changes) => {
      source.head += 1;
      for (const [path, text] of Object.entries(changes)) {
        if (text === undefined) delete source.files[path];
        else source.files[path] = text;
      }
    };
    return {
      titles,
      save,
      asked,
      blobsAsked,
      control,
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

  test('lists each post of a type with an address and each term of a taxonomy with one, drafts and scheduled posts among them', withService({}, async ({ titles }) => {
    const answer = await titles('ebba');
    assert.equal(answer.status, 200);
    assert.equal(answer.headers.get('cache-control'), 'no-store');
    assert.deepEqual(answer.body, {
      titles: [
        { id: 'aaaaaaaaaaaa', type: 'article', title: 'The harbour', status: 'published', published: true, address: '/the-harbour/', anchors: [{ anchor: 'the-quay', text: 'The quay' }, { anchor: 'inside', text: 'Inside a section' }] },
        { id: 'bbbbbbbbbbbb', type: 'article', title: 'The lighthouse', status: 'draft', published: false, address: null, anchors: [] },
        { id: 'cccccccccccc', type: 'article', title: 'The ferry', status: 'scheduled', published: false, address: null, anchors: [] },
        { id: 'd0c000000001', kind: 'document', title: 'Annual report 2026', address: '/documents/annual-report-2026.pdf' },
        { id: 'eeeeeeeeeeee', taxonomy: 'topics', title: 'Harbours', published: true, address: '/topics/harbours/' },
      ],
    });
  }));
  // One file never keeps the list from every editor, however deep, long or broken it is.
  const MENUS = siteDescription({ language: 'en_GB', images: IMAGES, types: { article: { collection: 'articles', address: '/{slug}/', elements: ['paragraph', 'heading'], fields: {} } }, taxonomies: { topics: { address: '/topics/{slug}/' } }, menus: { main: { label: 'Main menu' } } });
  const deep = (depth) => `${'['.repeat(depth)}${']'.repeat(depth)}`;
  test('lists every other post and term beside files nobody could write', withService({
    site: MENUS,
    files: {
      ...SOURCE,
      'articles/iiiiiiiiiiii.md': post({ title: 'Deep quotes', status: 'published' }, `${'> '.repeat(5000)}Deep\n`),
      'articles/jjjjjjjjjjjj.md': post({ title: 'Deep fields', status: 'published', x: deep(5000) }),
      'articles/kkkkkkkkkkkk.md': post({ title: '*Unknown', status: 'published' }),
      'articles/llllllllllll.md': post({ title: '{ toString: 1 }', status: '{ toString: 1 }', otherAddresses: '[{ address: { toString: 1 }, answer: { toString: 1 } }]' }),
      'articles/mmmmmmmmmmmm.md': `---\n${Array.from({ length: 100_000 }, (_, at) => `k${at}: 1`).join('\n')}\n---\n`,
      'topics/nnnnnnnnnnnn.json': `{ "name": ${deep(20_000)} }`,
      'document-library/d0c000000002.json': `{ "title": ${deep(20_000)}, "slug": ${deep(20_000)}, "file": ${deep(20_000)} }`,
      'menus/main.json': `{ "items": [${'{ "title": "A", "post": { "toString": 1 }, "items": ['.repeat(5000)}${']}'.repeat(5000)}] }`,
    },
  }, async ({ titles }) => {
    const worked = working();
    const answer = await titles('ebba', 'GET', '?posts=every');
    assert.equal(answer.status, 200);
    assert.ok(worked() < 5000);
    for (const id of ['aaaaaaaaaaaa', 'bbbbbbbbbbbb', 'eeeeeeeeeeee', 'd0c000000001']) assert.ok(answer.body.titles.some((one) => one.id === id && one.title), id);
    assert.equal(answer.body.titles.find(({ id }) => id === 'iiiiiiiiiiii').title, 'Deep quotes');
  }));

  // A coming version is no post of its own (ADR 0098): no link and no chosen post may name it.
  test('lists no coming version, whatever its status, also where every post is asked for', withService({
    files: { ...SOURCE, 'articles-coming/hhhhhhhhhhhh.md': post({ title: 'The harbour, rebuilt', status: 'scheduled', moment: '2026-12-24T08:00:00Z', versionOf: 'aaaaaaaaaaaa' }), 'notes-coming/iiiiiiiiiiii.md': post({ title: 'A note, corrected', status: 'published', versionOf: 'dddddddddddd' }) },
  }, async ({ titles }) => {
    for (const query of ['', '?posts=every']) {
      const answer = await titles('ebba', 'GET', query);
      assert.deepEqual(answer.body.titles.filter(({ id }) => ['hhhhhhhhhhhh', 'iiiiiiiiiiii'].includes(id)), [], query);
    }
  }));

  // What a post's field of the type `post` chooses among (ADR 0088), which a type without an address
  // may be.
  test('lists the posts of a type without an address too where every post is asked for, with no address and no headings', withService({}, async ({ titles }) => {
    const answer = await titles('ebba', 'GET', '?posts=every');
    assert.equal(answer.status, 200);
    assert.deepEqual(answer.body.titles.filter((one) => one.type !== undefined).map(({ id, type, title, status, address }) => [id, type, title, status, address]), [
      ['aaaaaaaaaaaa', 'article', 'The harbour', 'published', '/the-harbour/'],
      ['bbbbbbbbbbbb', 'article', 'The lighthouse', 'draft', null],
      ['cccccccccccc', 'article', 'The ferry', 'scheduled', null],
      ['dddddddddddd', 'note', 'A note', 'published', null],
    ]);
    assert.equal((await titles('ebba')).body.titles.some((one) => one.type === 'note'), false, 'and only then');
  }));

  // The name a field of the type `post` shows a post by (ADR 0088): its name in breadcrumbs, by the
  // site's one rule (breadcrumbOf() of article-parts.js), its own, else the label of the first menu
  // entry that leads to it, of the menus in the order the site description declares them, else its
  // title.
  test('gives each post its name in breadcrumbs where every post is asked for: its own, else a menu entry\'s label, else its title', withService({
    site: siteDescription({
      language: 'en_GB',
      images: IMAGES,
      types: { article: { collection: 'articles', address: '/{slug}/', elements: ['paragraph'] }, industry: { label: 'Industry', plural: 'Industries', collection: 'industries', elements: ['paragraph'], fields: {} } },
      taxonomies: {},
      menus: { main: { label: 'Main' }, footer: { label: 'Footer' } },
    }),
    files: {
      'articles/aaaaaaaaaaaa.md': post({ title: 'Energy for distribution centres and their fleets', breadcrumb: 'Energy', status: 'published' }),
      'articles/bbbbbbbbbbbb.md': post({ title: 'The harbour opens at dawn', breadcrumb: '""' }),
      'articles/cccccccccccc.md': post({ title: 'The ferry' }),
      'articles/eeeeeeeeeeee.md': post({ title: 'The quay' }),
      'industries/dddddddddddd.md': post({ title: 'Retail', breadcrumb: 'Shops' }),
      'menus/footer.json': JSON.stringify({ items: [{ title: 'Port', post: 'bbbbbbbbbbbb' }, { title: 'Energy news', post: 'aaaaaaaaaaaa' }] }),
      'menus/main.json': JSON.stringify({ items: [{ title: 'About', url: '/about/', items: [{ title: ' Harbour ', post: 'bbbbbbbbbbbb' }] }, { post: 'cccccccccccc' }, { title: 'Quay', url: '/the-quay/' }] }),
    },
    record: {},
  }, async ({ titles, save }) => {
    const names = async (query) => (await titles('ebba', 'GET', query)).body.titles.map(({ id, title, breadcrumb }) => [id, title, breadcrumb]);
    assert.deepEqual(await names('?posts=every'), [
      ['aaaaaaaaaaaa', 'Energy for distribution centres and their fleets', 'Energy'],
      ['bbbbbbbbbbbb', 'The harbour opens at dawn', 'Harbour'],
      ['cccccccccccc', 'The ferry', 'The ferry'],
      ['eeeeeeeeeeee', 'The quay', 'The quay'],
      ['dddddddddddd', 'Retail', 'Retail'],
    ], 'by its own, by the first menu\'s entry before the next menu\'s, by its title where the entry has no label, and by its title where an entry only links to its address or its type has no name in breadcrumbs');
    assert.deepEqual((await names('')).map(([, , breadcrumb]) => breadcrumb), [undefined, undefined, undefined, undefined], 'a list of titles not for choosing posts gives none');
    save({ 'menus/main.json': JSON.stringify({ items: [{ title: 'Ports', post: 'bbbbbbbbbbbb' }] }) });
    assert.deepEqual((await names('?posts=every')).map(([, , breadcrumb]) => breadcrumb), ['Energy', 'Ports', 'The ferry', 'The quay', 'Retail'], 'a menu\'s new label shows once the list is read again');
  }));

  test('gives each post its name in breadcrumbs in its own language on a site in several', withService({
    site: siteDescription({
      languages: ['en_GB', 'sv_SE'],
      images: IMAGES,
      types: { page: { collection: 'pages', address: '/{slug}/', elements: ['paragraph'] } },
      taxonomies: {},
      menus: { main: { label: 'Main' } },
    }),
    files: {
      'pages/en-GB/aaaaaaaaaaaa.md': post({ title: 'About the company and its people' }),
      'pages/sv-SE/aaaaaaaaaaaa.md': post({ title: 'Om företaget och dess folk', breadcrumb: 'Om oss' }),
      'pages/en-GB/bbbbbbbbbbbb.md': post({ title: 'Contact the company' }),
      'pages/sv-SE/bbbbbbbbbbbb.md': post({ title: 'Kontakta företaget' }),
      'menus/en-GB/main.json': JSON.stringify({ items: [{ title: 'About us', post: 'aaaaaaaaaaaa' }] }),
      'menus/sv-SE/main.json': JSON.stringify({ items: [{ title: 'Kontakt', post: 'bbbbbbbbbbbb' }, { title: 'Företaget', post: 'aaaaaaaaaaaa' }] }),
    },
    record: {},
  }, async ({ titles }) => {
    assert.deepEqual((await titles('ebba', 'GET', '?posts=every')).body.titles.map(({ id, language, breadcrumb }) => [id, language, breadcrumb]), [
      ['aaaaaaaaaaaa', 'en-GB', 'About us'],
      ['bbbbbbbbbbbb', 'en-GB', 'Contact the company'],
      ['aaaaaaaaaaaa', 'sv-SE', 'Om oss'],
      ['bbbbbbbbbbbb', 'sv-SE', 'Kontakt'],
    ]);
  }));

  test('answers a Reviewer, who may read the source, and tells whoever may not nothing', withService({}, async ({ titles }) => {
    assert.equal((await titles('rut')).status, 200);
    assert.equal((await titles('anna')).body.titles.length, 5);
    for (const who of ['olle', 'nobody', null]) {
      const answer = await titles(who);
      assert.equal(answer.status, 401);
      assert.deepEqual(answer.body, {});
    }
    const posted = await titles('ebba', 'POST');
    assert.equal(posted.status, 405);
    assert.equal(posted.headers.get('allow'), 'GET');
  }));

  test('reads the source again once its latest commit has moved, and only the files whose version is new', withService({}, async ({ titles, save, asked, blobsAsked }) => {
    await titles('ebba');
    assert.equal(blobsAsked.length, 5, 'only the posts, terms and documents a link may lead to are read');
    asked.length = 0;
    blobsAsked.length = 0;
    await titles('ebba');
    assert.deepEqual(asked.filter((path) => !path.endsWith('/user') && path !== '/api/v1/repos/org/source'), ['/api/v1/repos/org/source/branches/main'], 'nothing more is read while the source stands still');
    save({ [DRAFT]: post({ title: 'The new lighthouse' }), 'articles/hhhhhhhhhhhh.md': post({ title: 'The pier', status: 'published' }), [SCHEDULED]: undefined });
    const answer = await titles('ebba');
    assert.equal(blobsAsked.length, 2, 'only the files whose version is new are read');
    assert.deepEqual(answer.body.titles.map(({ id, title, status }) => [id, title, status]), [
      ['aaaaaaaaaaaa', 'The harbour', 'published'],
      ['bbbbbbbbbbbb', 'The new lighthouse', 'draft'],
      ['hhhhhhhhhhhh', 'The pier', 'published'],
      ['d0c000000001', 'Annual report 2026', null],
      ['eeeeeeeeeeee', 'Harbours', null],
    ].map(([id, title, status]) => (status === null ? [id, title, undefined] : [id, title, status])));
    assert.equal(answer.body.titles[2].published, false, 'a post no build has published is not published yet');
  }));

  test('says what the last build published, and nothing is published before a build has finished', withService({ record: null }, async ({ titles, control }) => {
    assert.deepEqual((await titles('ebba')).body.titles.filter((one) => one.kind !== 'document').map(({ published, address }) => [published, address]), [[false, null], [false, null], [false, null], [false, null]]);
    control.writeRecord({ ...RECORD, posts: { ...RECORD.posts, [PUBLISHED]: { ...RECORD.posts[PUBLISHED], address: '/harbour/' } } });
    assert.equal((await titles('ebba')).body.titles[0].address, '/harbour/', 'a new build is read at the next request');
  }));

  test('names each post\'s and term\'s language on a site in several, its ID where it has no title', withService({
    site: siteDescription({
      languages: ['en_GB', 'sv_SE'],
      images: IMAGES,
      types: { page: { collection: 'pages', address: '/{slug}/', elements: ['paragraph'] } },
      taxonomies: {},
    }),
    files: {
      'pages/en-GB/aaaaaaaaaaaa.md': post({ title: 'About us', status: 'published' }),
      'pages/sv-SE/aaaaaaaaaaaa.md': post({ title: 'Om oss', status: 'published' }),
      'pages/sv-SE/bbbbbbbbbbbb.md': post({ status: 'draft' }),
      'pages/de-DE/cccccccccccc.md': post({ title: 'Über uns' }),
      'pages/dddddddddddd.md': post({ title: 'No language' }),
      'document-library/d0c000000001.json': '{ "title": { "sv_SE": "Årsredovisning", "en_GB": "Annual report" }, "slug": "annual-report", "file": "/documents/a.pdf" }',
      'document-library/d0c000000002.json': '{ "title": { "sv_SE": "Bara svenska" }, "slug": "Not A Slug", "file": "/documents/b.pdf" }',
      'document-library/sv-SE/d0c000000003.json': '{ "title": "In a folder no entry is in", "slug": "c", "file": "/documents/c.pdf" }',
      'document-library/d0c000000004.json': '{ "title": "A chart", "slug": "chart", "file": "/documents/chart-0123456789.webp" }',
    },
    record: { posts: { 'pages/sv-SE/aaaaaaaaaaaa.md': { state: 'live', address: '/sv/om-oss/', shown: true } } },
  }, async ({ titles }) => {
    assert.deepEqual((await titles('ebba')).body.titles.filter((one) => one.kind !== 'document'), [
      { id: 'aaaaaaaaaaaa', language: 'en-GB', type: 'page', title: 'About us', status: 'published', published: false, address: null, anchors: [] },
      { id: 'aaaaaaaaaaaa', language: 'sv-SE', type: 'page', title: 'Om oss', status: 'published', published: true, address: '/sv/om-oss/', anchors: [] },
      { id: 'bbbbbbbbbbbb', language: 'sv-SE', type: 'page', title: 'bbbbbbbbbbbb', status: 'draft', published: false, address: null, anchors: [] },
    ]);
    assert.deepEqual((await titles('ebba')).body.titles.filter((one) => one.kind === 'document'), [
      { id: 'd0c000000001', kind: 'document', title: 'Annual report', address: '/documents/annual-report.pdf' },
      { id: 'd0c000000002', kind: 'document', title: 'Bara svenska', address: null },
      { id: 'd0c000000004', kind: 'document', title: 'A chart', address: '/documents/chart.webp' },
    ], 'a document in its main language\'s title, else another\'s, at the address of its file\'s type, and with no address where its slug is none');
  }));
});

test('what the Redirects page lists leaves the documents out, which have no page of their own', async () => {
  const { titleList } = await import('../src/service/titles.js');
  const blob = (path) => `blob-${path}`;
  const ask = async (path) => {
    const body = path.startsWith('/branches/') ? { commit: { id: 'c1' } }
      : path.startsWith('/git/trees/') ? { tree: Object.keys(SOURCE).map((one) => ({ path: one, type: 'blob', sha: blob(one) })), truncated: false }
        : new URL(`http://x${path}`).searchParams.get('shas').split(',').map((sha) => ({ sha, content: Buffer.from(SOURCE[sha.slice('blob-'.length)]).toString('base64') }));
    return { json: async () => body };
  };
  const { posts, terms } = await titleList({ ask, site: () => ONE_LANGUAGE, record: () => RECORD }).addresses();
  assert.deepEqual(posts.map(({ id }) => id), ['aaaaaaaaaaaa', 'bbbbbbbbbbbb', 'cccccccccccc']);
  assert.deepEqual(terms.map(({ id }) => id), ['eeeeeeeeeeee']);
});
