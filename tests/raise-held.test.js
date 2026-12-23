// What a raise reads of a site before it and after it (raise/lib/held.js), and what it then says is
// lost (raise/lib/kept.js), against a stand-in of the site's addresses: each thing a site can lose
// while its pages still answer is told of by name.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, test } from 'node:test';

import { heldBy } from '../raise/lib/held.js';
import { lostIn } from '../raise/lib/kept.js';

const HOSTS = { site: 'http://site', admin: 'http://admin', git: 'http://git' };
const PREVIEW = 'http://preview';
const PDF = Buffer.from('%PDF-1.7 the price list');

// What the stand-in holds, as a site's own answers say it.
const fresh = () => ({
  tree: { 'articles/a.md': 'a1', 'articles/d.md': 'd1', 'articles/s.md': 's1', 'menus/main.json': 'm1', 'media/hill.png': 'h1', 'settings.json': 'e1' },
  posts: [
    { file: 'articles/a.md', version: 'a1', status: 'live', title: 'Bread & salt', address: '/a/' },
    { file: 'articles/d.md', version: 'd1', status: 'draft', title: 'A draft', address: null },
    { file: 'articles/s.md', version: 's1', status: 'scheduled', title: 'Later', address: null, at: '2099-01-01T10:00:00.000Z' },
  ],
  coming: [{ file: 'pages-coming/v.md', version: 'v1', status: 'scheduled', title: 'Bread', at: '2099-02-01T10:00:00.000Z', versionOf: 'a' }],
  commits: [{ sha: 'k2', commit: { message: 'Add the list', author: { name: 'Adam' } } }, { sha: 'k1', commit: { message: 'Start', author: { name: 'Konzilo' } } }],
  pages: {
    '/': [200, '<nav><a href="/a/">Our bread</a></nav>'],
    '/a/': [200, '<h1>Bread &amp; salt</h1><p>The words of A.</p>'],
    '/hill/': [200, '<img srcset="x" src="/media/hill-1280.webp" alt="A hill">'],
    '/old/': [301, '', { location: '/a/' }],
    '/media/hill-1280.webp': [200, 'a picture', { 'content-type': 'image/webp' }],
    '/documents/prices.pdf': [200, PDF, { 'content-type': 'application/pdf' }],
  },
  originals: { 'media/hill.png': 'the hill as it was uploaded' },
  shares: [{ id: 's1', kind: 'open', post: 'd', path: 'articles/d.md', state: 'open', endsAt: '2099-01-01T00:00:00.000Z', buildFailed: false }],
  shared: 'The words of the draft.',
  mail: { adapter: 'smtp', forms: [{ name: 'contact', label: 'Contact', recipients: ['desk@example.org'], retention: 30 }] },
  purges: [{ at: '2026-01-01T00:00:00.000Z', by: { login: 'adam', name: 'Adam' } }],
  people: [{ login: 'adam', role: 'admin', name: 'Adam', email: 'adam@example.org' }, { login: 'erik', role: 'editor', name: 'Erik', email: 'erik@example.org' }],
  writes: { adam: true, erik: true },
  submissions: [{ id: 1, fields: [] }],
  records: [{ id: 'c1', chosen: 'x' }],
});

// A site that answers `state` at the addresses a raise asks.
function siteOf(state) {
  const reply = (status, body = '', headers = {}) => new Response([302, 303].includes(status) ? null : typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body), { status, headers });
  const get = async (address, { headers = {}, body } = {}) => {
    const { href, pathname, searchParams, origin } = new URL(address);
    const who = /Bearer (\w+)/.exec(headers.authorization ?? '')?.[1];
    if (href === 'http://git/user/login') return reply(303, '', { location: '/user/two_factor', 'set-cookie': `who=${new URLSearchParams(body).get('user_name')}; Path=/` });
    if (href === 'http://git/user/two_factor') return reply(303, '', { location: '/' });
    if (href === 'http://admin/config.json') return reply(200, { backend: { app_id: 'id' } });
    if (pathname === '/login/oauth/authorize') return reply(302, '', { location: `http://admin/?code=${/who=(\w+)/.exec(headers.cookie)[1]}&state=${searchParams.get('state')}` });
    if (pathname === '/login/oauth/access_token') return reply(200, { access_token: new URLSearchParams(body).get('code') });
    if (origin === HOSTS.site) return reply(...(state.pages[pathname] ?? [404, 'Not here']));
    if (origin === PREVIEW && pathname === '/share/') return new URLSearchParams(body).get('secret') === 'the-secret' && state.shares.length > 0 ? reply(303, '', { location: '/share/s1/?post', 'set-cookie': 'konzilo-share=held; Path=/share/s1/' }) : reply(404, 'This share link has ended');
    if (href === `${PREVIEW}/share/s1/?post`) return reply(303, '', { location: '/share/s1/d/' });
    if (href === `${PREVIEW}/share/s1/d/`) return headers.cookie.includes('konzilo-share=held') ? reply(200, `<p>${state.shared}</p>`) : reply(403, '');
    if (!who) return reply(401, {});
    const asked = pathname.replace('/api/v1/repos/site/source', '');
    if (origin === HOSTS.git && asked === '') return reply(200, { permissions: { pull: true, push: state.writes[who] } });
    if (origin === HOSTS.git && asked === '/git/trees/main') {
      const every = Object.entries(state.tree).map(([path, sha]) => ({ path, sha, type: 'blob' }));
      const [page, limit] = [Number(searchParams.get('page')), 4];
      return reply(200, { tree: every.slice((page - 1) * limit, page * limit), total_count: every.length, truncated: page * limit < every.length });
    }
    if (origin === HOSTS.git && asked === '/commits') return reply(200, searchParams.get('page') === '1' ? state.commits : []);
    if (origin === HOSTS.git && asked.startsWith('/media/')) return asked.slice(7) in state.originals ? reply(200, state.originals[asked.slice(7)]) : reply(404, {});
    if (pathname === '/_konzilo/shares') return reply(200, { shares: state.shares, kinds: ['open'] });
    if (pathname === '/_konzilo/mail') return reply(200, state.mail);
    if (pathname === '/_konzilo/purge') return reply(200, { purge: null, purges: state.purges, open: [] });
    if (pathname === '/_konzilo/status') return reply(200, { posts: state.posts, coming: state.coming });
    if (pathname === '/_konzilo/users') return reply(200, { people: state.people });
    if (pathname === '/_konzilo/submissions/contact') return reply(200, { submissions: state.submissions });
    if (pathname === '/_konzilo/consent-records') return reply(200, { records: state.records });
    throw new Error(`the stand-in was asked for ${href}`);
  };
  return { origin: HOSTS, get, repository: 'site/source' };
}

const known = () => ({
  people: ['adam', 'erik'].map((login) => ({ login, password: 'x', key: 'JBSWY3DPEHPK3PXP' })),
  consentIds: ['c1'],
  words: { 'articles/a.md': 'The words of A.' },
  meets: [
    { what: 'the menu', address: '/', shows: ['Our bread'] },
    { what: 'the redirect', address: '/old/' },
    { what: 'the document', address: '/documents/prices.pdf', whole: true },
    { what: 'the picture', address: '/hill/', picture: 'A hill' },
  ],
  originals: ['media/hill.png'],
  share: { link: `${PREVIEW}/share/#the-secret`, words: 'The words of the draft.' },
});
// The site's own files and its backup are read another way, and are as they were.
const beside = { files: { 'package.json': 'aa' }, manifest: {}, backup: [{ destination: '/destination/site', snapshots: [] }] };
const read = async (state) => ({ ...await heldBy(siteOf(state), known()), ...beside });
// What is lost where `change` was done to what the site held.
const after = async (change) => {
  const state = fresh();
  change(state);
  return lostIn(await read(fresh()), await read(state));
};

describe('what a raise reads of a site', () => {
  test('loses nothing where the site is as it was', async () => {
    assert.deepEqual(await after(() => {}), []);
  });

  test('tells of a draft and of a scheduled post that is gone, or that goes live', async () => {
    assert.deepEqual(await after((site) => site.posts.splice(1, 1)), ['the post articles/d.md is gone']);
    assert.deepEqual(await after((site) => site.posts.splice(2, 1)), ['the post articles/s.md is gone']);
    assert.deepEqual(await after((site) => { site.posts[2].status = 'draft'; }), ['the post articles/s.md has another status: "draft", not "scheduled"']);
    assert.deepEqual(await after((site) => { site.posts[2].at = '2098-01-01T10:00:00.000Z'; }), ['the post articles/s.md has another at: "2098-01-01T10:00:00.000Z", not "2099-01-01T10:00:00.000Z"']);
  });

  test('tells of a post whose page answers and shows something else', async () => {
    const lost = ['the post articles/a.md has another shown: false, not true'];
    assert.deepEqual(await after((site) => { site.pages['/a/'] = [200, '']; }), lost);
    assert.deepEqual(await after((site) => { site.pages['/a/'] = [200, '<h1>Bread &amp; salt</h1>']; }), lost, 'its words');
    assert.deepEqual(await after((site) => { site.pages['/a/'] = [200, '<p>The words of A.</p>']; }), lost, 'its title');
  });

  test('tells of a person in another role, as the site itself counts it', async () => {
    assert.deepEqual(await after((site) => { site.people[1].role = 'admin'; }), ['the person erik has another role: "admin", not "editor"']);
    assert.equal((await after((site) => site.people.pop()))[0], 'the person erik has another role: null, not "editor"');
  });

  test('tells of a file of the source that is gone or changed, whatever holds it, and of none that came', async () => {
    assert.deepEqual(await after((site) => { delete site.tree['settings.json']; }), ['the source file settings.json is gone']);
    assert.deepEqual(await after((site) => { site.tree['media/hill.png'] = 'h2'; }), ['the source file media/hill.png changed']);
    assert.deepEqual(await after((site) => { site.tree['migrations.json'] = 'n1'; }), []);
  });

  test('tells of a coming version that is gone, or that goes out at another moment', async () => {
    assert.deepEqual(await after((site) => site.coming.pop()), ['the coming version pages-coming/v.md is gone']);
    assert.deepEqual(await after((site) => { site.coming[0].at = '2099-03-01T10:00:00.000Z'; }), ['the coming version pages-coming/v.md has another at: "2099-03-01T10:00:00.000Z", not "2099-02-01T10:00:00.000Z"']);
  });

  test('tells of a save the history no longer holds, and of none made since', async () => {
    assert.deepEqual(await after((site) => site.commits.shift()), ['the save k2 is gone']);
    assert.deepEqual(await after((site) => site.commits.unshift({ sha: 'k3', commit: { message: 'More', author: { name: 'Migrator' } } })), []);
  });

  test('tells of what visitors no longer meet at an address: a menu\'s entry, a redirect, a document as it was, a picture', async () => {
    assert.deepEqual(await after((site) => { site.pages['/'] = [200, '<nav></nav>']; }), ['the menu, at /, has another shown: false, not true']);
    assert.deepEqual(await after((site) => { site.pages['/old/'] = [404, '']; }), ['the redirect, at /old/, has another status: 404, not 301', 'the redirect, at /old/, has another location: null, not "/a/"']);
    assert.match((await after((site) => { site.pages['/documents/prices.pdf'][1] = Buffer.from('%PDF-1.7 other'); })).join(), /^the document, at \/documents\/prices\.pdf, has another sha256: /);
    assert.deepEqual(await after((site) => { delete site.pages['/media/hill-1280.webp']; }), ['the picture, at /hill/, has another picture: null, not "image/webp"']);
  });

  test('tells of an original Git LFS no longer gives as it was', async () => {
    assert.equal((await after((site) => { site.originals = {}; }))[0], 'the original media/hill.png has another status: 404, not 200');
    assert.match((await after((site) => { site.originals['media/hill.png'] = 'version https://git-lfs.github.com/spec/v1'; })).join(), /^the original media\/hill\.png has another sha256: /);
  });

  test('tells of a share link that is gone, that ended, and of one that opens another draft', async () => {
    assert.deepEqual(await after((site) => site.shares.pop()), ['the draft behind the share link has another shown: false, not true', 'the share link s1 is gone']);
    assert.deepEqual(await after((site) => { site.shares[0].state = 'expired'; }), ['the share link s1 has another state: "expired", not "open"']);
    assert.deepEqual(await after((site) => { site.shared = 'Nothing'; }), ['the draft behind the share link has another shown: false, not true']);
  });

  test('tells of a form\'s recipients and retention, and of how the site mails', async () => {
    assert.deepEqual(await after((site) => { site.mail.forms[0].recipients = []; }), ['the form contact has another recipients: [], not ["desk@example.org"]']);
    assert.deepEqual(await after((site) => { site.mail.forms[0].retention = 90; }), ['the form contact has another retention: 90, not 30']);
  });

  test('tells of a purge the record no longer holds', async () => {
    assert.deepEqual(await after((site) => site.purges.pop()), ['the purge of 2026-01-01T00:00:00.000Z is gone']);
  });
});
