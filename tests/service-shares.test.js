// Share links (ADR 0032), through the service in its role for editors, against a stand-in for
// Forgejo, with a share's build written as the builder writes it: an editor makes a link to a post
// that is not yet published, and lists and revokes it; the store holds the secret's SHA-256 and
// never the secret; whoever follows the link gets the share's cookie for its own address alone,
// and the share's build, checked at every request; and a link ends at its third day, when revoked
// and when its post is published, each with 403 and a page that says nothing of the draft, the
// last leading to the published page. The timed duty tells the builder which links are open.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';

import { buildControl } from '../src/build/record.js';
import { editorsService } from '../src/service/editors.js';
import { shareLinks } from '../src/service/shares.js';
import { openStore } from '../src/service/store.js';
import { sourcePost } from './lib/intake.js';

const PEOPLE = {
  'token anna': { login: 'anna', is_admin: false, push: true },
  'token ebba': { login: 'ebba', is_admin: false, push: true },
  'token rut': { login: 'rut', is_admin: false, push: false },
};
const ADMIN = { authorization: 'token anna' };
const EDITOR = { authorization: 'token ebba' };
const REVIEWER = { authorization: 'token rut' };
const PREVIEW = 'http://localhost:4004';
const SITE = 'http://localhost:4001';

const DRAFT = 'articles/a1b2c3d4e5f6.md';
const SCHEDULED = 'articles/b1b2c3d4e5f6.md';
const PUBLISHED = 'articles/c1b2c3d4e5f6.md';
const LEGAL = 'pages/d1b2c3d4e5f6.md';

describe('share links', () => {
  let folder;
  let store;
  let server;
  let origin;
  let clock;
  let files;
  let control;
  let releases;
  let requests;
  let service;
  let logged;

  const answerOf = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const get = async (url, init = {}) => {
    const { pathname } = new URL(url);
    const person = PEOPLE[init.headers?.authorization];
    if (pathname === '/api/v1/user') return person ? answerOf({ ...person }) : answerOf({}, 401);
    if (pathname === '/api/v1/repos/org/source') return person ? answerOf({ permissions: { push: person.push, pull: true } }) : answerOf({}, 401);
    if (pathname === '/api/v1/orgs/org/teams') return answerOf([{ id: 7, name: 'admins' }]);
    if (pathname === '/api/v1/teams/7/members') return answerOf([{ login: 'anna' }]);
    if (pathname.startsWith('/api/v1/repos/org/source/contents/')) {
      assert.equal(init.headers.authorization, 'token read-token');
      const path = decodeURIComponent(pathname.slice('/api/v1/repos/org/source/contents/'.length));
      if (!Object.hasOwn(files, path)) return answerOf({ message: 'not found' }, 404);
      return answerOf({ type: 'file', content: Buffer.from(files[path]).toString('base64') });
    }
    throw new Error(`nothing to say of ${url}`);
  };

  const start = async ({ preview = PREVIEW } = {}) => {
    service = editorsService({
      forgejo: 'http://forgejo',
      repository: 'org/source',
      token: 'read-token',
      rolesToken: 'roles',
      control,
      store,
      isPost: (path) => /^(articles|pages)\/.+\.md$/.test(path),
      shares: { previewOrigin: preview, siteOrigin: SITE, releases, requests },
      site: () => ({ language: 'en_GB' }),
      get,
      now: () => clock,
      warn: (line) => logged.push(line),
    });
    server = createServer((incoming, outgoing) => service.request(incoming, outgoing));
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    origin = `http://127.0.0.1:${server.address().port}`;
  };

  const ask = async (method, path, { headers = EDITOR, body, form, cookie } = {}) => {
    const answer = await fetch(`${origin}${path}`, {
      method,
      redirect: 'manual',
      headers: {
        ...headers,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(form === undefined ? {} : { 'content-type': 'application/x-www-form-urlencoded' }),
        ...(cookie === undefined ? {} : { cookie }),
      },
      body: body !== undefined ? JSON.stringify(body) : form,
    });
    const text = await answer.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // A page.
    }
    return { status: answer.status, headers: answer.headers, text, body: json };
  };
  const make = (path, headers = EDITOR) => ask('POST', '/_konzilo/shares', { headers, body: { path } });
  const secretOf = (link) => link.split('#')[1];
  // Follows a link as a browser does: the page, then its secret posted, and gives the cookie.
  const follow = async (link) => {
    const posted = await ask('POST', '/share/', { headers: {}, form: `secret=${encodeURIComponent(secretOf(link))}` });
    const set = posted.headers.get('set-cookie');
    return { posted, set, cookie: set ? set.split(';')[0] : null };
  };
  // A share's build, as the builder writes it.
  const built = (id, { address = '/a-draft/', title = 'A draft' } = {}) => {
    mkdirSync(join(releases, id, 'pages', address), { recursive: true });
    writeFileSync(join(releases, id, 'pages', address, 'index.html'), `<!doctype html><title>${title}</title><h1>${title}</h1>`);
    writeFileSync(join(releases, id, 'pages', '404.html'), '<!doctype html><title>Not here</title>');
    writeFileSync(join(releases, id, 'pages', 'style.css'), 'body{}');
    writeFileSync(join(releases, id, 'built.json'), JSON.stringify({ path: DRAFT, version: 'v1', address, headers: [['Content-Security-Policy', "default-src 'self'"], ['X-Frame-Options', 'SAMEORIGIN']] }));
  };
  const listed = () => JSON.parse(readFileSync(requests, 'utf8'));

  before(() => {
    folder = mkdtempSync(join(tmpdir(), 'konzilo-shares-'));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));
  beforeEach(async () => {
    const own = mkdtempSync(join(folder, 'run-'));
    store = openStore(join(own, 'service.sqlite'));
    clock = new Date('2026-11-30T10:00:00Z');
    logged = [];
    files = {
      [DRAFT]: sourcePost({ title: 'A draft', status: 'draft' }, 'The draft\'s words.'),
      [SCHEDULED]: sourcePost({ title: 'Ahead', status: 'scheduled', date: '2026-12-24T08:00:00Z' }, 'Words.'),
      [PUBLISHED]: sourcePost({ title: 'Out', status: 'published' }, 'Words.'),
      [LEGAL]: sourcePost({ title: 'Privacy', status: 'draft' }, 'Words.'),
      'settings.json': JSON.stringify({ legalPages: { privacyPolicy: 'd1b2c3d4e5f6' } }),
    };
    control = buildControl(join(own, 'control'));
    control.writeRecord({ posts: { [DRAFT]: { state: 'off', address: null }, [SCHEDULED]: { state: 'waiting' } } });
    releases = join(own, 'share-releases');
    requests = join(own, 'control', 'shares.json');
    await start();
  });
  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((go) => server.close(go));
    store.close();
  });

  test('an editor makes a link to a draft and to a scheduled post, shown once, and lists them without it', async () => {
    const made = await make(DRAFT);
    assert.equal(made.status, 201);
    assert.match(made.body.link, /^http:\/\/localhost:4004\/share\/#[A-Za-z0-9_-]{43}$/);
    assert.deepEqual({ ...made.body.share, id: 'id' }, { id: 'id', kind: 'open', language: null, path: DRAFT, madeBy: 'ebba', madeAt: '2026-11-30T10:00:00.000Z', endsAt: '2026-12-03T10:00:00.000Z', revokedAt: null, publishedAt: null, state: 'open', buildFailed: false });
    assert.equal((await make(SCHEDULED, ADMIN)).status, 201);
    const list = await ask('GET', '/_konzilo/shares?post=a1b2c3d4e5f6');
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.shares.map(({ path, state }) => [path, state]), [[DRAFT, 'open']]);
    assert.ok(!list.text.includes(secretOf(made.body.link)));
    assert.equal(list.body.days, 3, 'with how many days a link lasts, which the field says');
    assert.deepEqual(listed().map(({ path }) => path).sort(), [DRAFT, SCHEDULED]);
  });

  test('the store holds the secret\'s SHA-256, and never the secret', async () => {
    const { link } = (await make(DRAFT)).body;
    const kept = (name) => (existsSync(join(releases, '..', name)) ? readFileSync(join(releases, '..', name)) : Buffer.alloc(0));
    const database = Buffer.concat([kept('service.sqlite'), kept('service.sqlite-wal')]);
    const secret = secretOf(link);
    assert.equal(database.includes(secret), false);
    assert.equal(database.includes(Buffer.from(secret, 'base64url')), false);
    assert.equal(JSON.stringify(listed()).includes(secret), false);
  });

  test('whoever may not write makes and lists nothing, an Editor shares no legal page, and nothing published is shared', async () => {
    assert.equal((await make(DRAFT, REVIEWER)).status, 401);
    assert.equal((await ask('GET', '/_konzilo/shares?post=a1b2c3d4e5f6', { headers: REVIEWER })).status, 401);
    assert.equal((await ask('GET', '/_konzilo/shares?post=a1b2c3d4e5f6', { headers: {} })).status, 401);
    assert.deepEqual((await make(LEGAL)).body, { adminOnly: true });
    assert.equal((await make(LEGAL, ADMIN)).status, 201);
    assert.deepEqual((await make(PUBLISHED)).body, { published: true });
    control.writeRecord({ posts: { [DRAFT]: { state: 'live', address: '/a-draft/' } } });
    assert.deepEqual((await make(DRAFT)).body, { published: true });
    assert.equal((await make('articles/f0f0f0f0f0f0.md')).status, 404);
    assert.equal((await make('settings.json')).status, 400);
  });

  test('a legal page\'s links are an Admin\'s alone to list and revoke too, while any writer lists and revokes another post\'s', async () => {
    const legal = (await make(LEGAL, ADMIN)).body.share;
    assert.deepEqual((await ask('GET', '/_konzilo/shares?post=d1b2c3d4e5f6')).body, { adminOnly: true });
    assert.equal((await ask('GET', '/_konzilo/shares?post=d1b2c3d4e5f6')).status, 403);
    const refused = await ask('DELETE', `/_konzilo/shares/${legal.id}`);
    assert.equal(refused.status, 403);
    assert.deepEqual(refused.body, { adminOnly: true });
    assert.deepEqual((await ask('GET', '/_konzilo/shares?post=d1b2c3d4e5f6', { headers: ADMIN })).body.shares.map(({ state }) => state), ['open'], 'still open');
    assert.equal((await ask('DELETE', `/_konzilo/shares/${legal.id}`, { headers: ADMIN })).body.share.state, 'revoked');

    const other = (await make(SCHEDULED, ADMIN)).body.share;
    assert.equal((await ask('GET', '/_konzilo/shares?post=b1b2c3d4e5f6')).body.shares.length, 1);
    assert.equal((await ask('DELETE', `/_konzilo/shares/${other.id}`)).body.share.state, 'revoked');
  });

  test('following a link: a page that loads nothing, then the share\'s cookie for its own address alone, and its build', async () => {
    const { link, share } = (await make(DRAFT)).body;
    const opening = await ask('GET', '/share/', { headers: {} });
    assert.equal(opening.status, 200);
    assert.match(opening.headers.get('content-security-policy'), /^default-src 'none'; style-src 'sha256-[^']+'; script-src 'sha256-[^']+'; form-action 'self'/);
    assert.equal(opening.headers.get('cache-control'), 'no-store');
    assert.equal(opening.headers.get('referrer-policy'), 'no-referrer');
    assert.ok(!opening.text.includes('A draft'));

    const { posted, set, cookie } = await follow(link);
    assert.equal(posted.status, 303);
    assert.equal(posted.headers.get('location'), `/share/${share.id}/?post`);
    assert.equal(set, `konzilo-share=${secretOf(link)}; Path=/share/${share.id}/; Expires=Thu, 03 Dec 2026 10:00:00 GMT; HttpOnly; SameSite=Lax`);

    // While its build is being made, the page says so and loads itself again.
    const waiting = await ask('GET', `/share/${share.id}/?post`, { headers: {}, cookie });
    assert.equal(waiting.status, 503);
    assert.match(waiting.text, /<meta http-equiv="refresh" content="2">/);

    built(share.id);
    const led = await ask('GET', `/share/${share.id}/?post`, { headers: {}, cookie });
    assert.equal(led.status, 303);
    assert.equal(led.headers.get('location'), `/share/${share.id}/a-draft/`);
    const page = await ask('GET', `/share/${share.id}/a-draft/`, { headers: {}, cookie });
    assert.equal(page.status, 200);
    assert.match(page.text, /<h1>A draft<\/h1>/);
    assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(page.headers.get('content-security-policy'), "default-src 'self'");
    assert.equal(page.headers.get('cache-control'), 'no-store');
    assert.equal((await ask('GET', `/share/${share.id}/a-draft`, { headers: {}, cookie })).headers.get('location'), `/share/${share.id}/a-draft/`);
    assert.equal((await ask('GET', `/share/${share.id}/style.css`, { headers: {}, cookie })).headers.get('content-type'), 'text/css; charset=utf-8');
    assert.equal((await ask('GET', `/share/${share.id}/nothing/`, { headers: {}, cookie })).status, 404);
    assert.equal((await ask('GET', `/share/${share.id}/a%2f..%2f..%2fbuilt.json`, { headers: {}, cookie })).status, 404);

    // Without the cookie, or with another, nothing of it.
    for (const other of [undefined, 'konzilo-share=nothing', `konzilo-share=${'A'.repeat(43)}`]) {
      const refused = await ask('GET', `/share/${share.id}/a-draft/`, { headers: {}, cookie: other });
      assert.equal(refused.status, 403);
      assert.ok(!refused.text.includes('A draft'));
    }
    assert.equal((await ask('POST', '/share/', { headers: {}, form: `secret=${'B'.repeat(43)}` })).status, 403);
  });

  test('over HTTPS the cookie has a __Secure- name and is Secure', async () => {
    server.closeAllConnections();
    await new Promise((go) => server.close(go));
    await start({ preview: 'https://preview.example.com' });
    const { link, share } = (await make(DRAFT)).body;
    assert.match(link, /^https:\/\/preview\.example\.com\/share\/#/);
    const { set } = await follow(link);
    assert.equal(set, `__Secure-konzilo-share=${secretOf(link)}; Path=/share/${share.id}/; Expires=Thu, 03 Dec 2026 10:00:00 GMT; HttpOnly; SameSite=Lax; Secure`);
  });

  test('a link revoked gets 403 at the next request, and is listed as revoked', async () => {
    const { link, share } = (await make(DRAFT)).body;
    built(share.id);
    const { cookie } = await follow(link);
    assert.equal((await ask('GET', `/share/${share.id}/a-draft/`, { headers: {}, cookie })).status, 200);
    assert.equal((await ask('DELETE', `/_konzilo/shares/${share.id}`, { headers: REVIEWER })).status, 401);
    const revoked = await ask('DELETE', `/_konzilo/shares/${share.id}`);
    assert.equal(revoked.body.share.state, 'revoked');
    const refused = await ask('GET', `/share/${share.id}/a-draft/`, { headers: {}, cookie });
    assert.equal(refused.status, 403);
    assert.ok(!refused.text.includes('A draft'));
    assert.match(refused.text, /has ended/);
    assert.equal((await follow(link)).posted.status, 403);
    assert.deepEqual(listed(), []);
    assert.equal((await ask('DELETE', '/_konzilo/shares/nothing')).status, 404);
  });

  test('a link ends at its third day', async () => {
    const { link, share } = (await make(DRAFT)).body;
    built(share.id);
    const { cookie } = await follow(link);
    clock = new Date('2026-12-03T09:59:00Z');
    assert.equal((await ask('GET', `/share/${share.id}/a-draft/`, { headers: {}, cookie })).status, 200);
    clock = new Date('2026-12-03T10:00:00Z');
    assert.equal((await ask('GET', `/share/${share.id}/a-draft/`, { headers: {}, cookie })).status, 403);
    service.shareDuty();
    assert.deepEqual(listed(), []);
    assert.equal((await ask('GET', '/_konzilo/shares?post=a1b2c3d4e5f6')).body.shares[0].state, 'expired');
  });

  test('a link ends when its post is published, and then leads to the published page', async () => {
    const { link, share } = (await make(DRAFT)).body;
    built(share.id);
    const { cookie } = await follow(link);
    control.writeRecord({ posts: { [DRAFT]: { state: 'live', address: '/a-draft/' } } });
    const refused = await ask('GET', `/share/${share.id}/a-draft/`, { headers: {}, cookie });
    assert.equal(refused.status, 403);
    assert.ok(refused.text.includes(`href="${SITE}/a-draft/"`));
    assert.ok(!refused.text.includes('The draft'));
    assert.equal(listed().length, 1, 'a request reads it, and writes nothing');
    assert.equal((await ask('GET', '/_konzilo/shares?post=a1b2c3d4e5f6')).body.shares[0].state, 'published');
    assert.equal(listed().length, 1);
    // The timed duty records it, and it stays ended, should the post be taken off again.
    service.shareDuty();
    assert.deepEqual(listed(), []);
    control.writeRecord({ posts: { [DRAFT]: { state: 'off', address: null } } });
    assert.equal((await ask('GET', `/share/${share.id}/a-draft/`, { headers: {}, cookie })).status, 403);
    assert.equal((await ask('GET', '/_konzilo/shares?post=a1b2c3d4e5f6')).body.shares[0].state, 'published');
  });

  test('a link whose build failed is marked so in its post\'s form, while its page says it is being prepared', async () => {
    const { link, share } = (await make(DRAFT)).body;
    const other = (await make(DRAFT)).body.share;
    mkdirSync(releases, { recursive: true });
    writeFileSync(join(releases, 'failed.json'), JSON.stringify({ [share.id]: 'v1' }));
    const list = await ask('GET', '/_konzilo/shares?post=a1b2c3d4e5f6');
    assert.deepEqual(Object.fromEntries(list.body.shares.map(({ id, buildFailed }) => [id, buildFailed])), { [share.id]: true, [other.id]: false });
    const { cookie } = await follow(link);
    assert.equal((await ask('GET', `/share/${share.id}/?post`, { headers: {}, cookie })).status, 503);
    await ask('DELETE', `/_konzilo/shares/${share.id}`);
    assert.equal((await ask('GET', '/_konzilo/shares?post=a1b2c3d4e5f6')).body.shares.find(({ id }) => id === share.id).buildFailed, false, 'an ended link is no longer marked');
  });

  test('the timed duty ends a link whose post was published, and forgets one ended 30 days ago', async () => {
    await make(DRAFT);
    await make(SCHEDULED);
    control.writeRecord({ posts: { [SCHEDULED]: { state: 'live', address: '/ahead/' } } });
    service.shareDuty();
    assert.deepEqual(listed().map(({ path }) => path), [DRAFT]);
    clock = new Date('2027-01-01T11:00:00Z');
    service.shareDuty();
    assert.deepEqual((await ask('GET', '/_konzilo/shares?post=a1b2c3d4e5f6')).body.shares.map(({ state }) => state), ['expired']);
    assert.deepEqual((await ask('GET', '/_konzilo/shares?post=b1b2c3d4e5f6')).body.shares, []);
  });

  test('a purge deletes its post\'s links', () => {
    const links = shareLinks({ store, releases, requests, previewOrigin: PREVIEW, personOf: async () => null, readSource: async () => null, now: () => clock });
    store.prepare("INSERT INTO share_link (id, kind, post, path, secret_hash, made_by, made_at, ends_at) VALUES ('AAAAAAAAAAAAAAAAAAAAAA', 'open', 'a1b2c3d4e5f6', ?, X'00', 'ebba', '2026-11-30T10:00:00.000Z', '2026-12-03T10:00:00.000Z')").run(DRAFT);
    links.run();
    assert.equal(listed().length, 1);
    links.forgetPost('a1b2c3d4e5f6');
    assert.deepEqual(listed(), []);
  });

  test('the log holds neither a secret, a cookie nor the post', async () => {
    const { link, share } = (await make(DRAFT)).body;
    built(share.id);
    const { cookie } = await follow(link);
    await ask('GET', `/share/${share.id}/a-draft/`, { headers: {}, cookie });
    await ask('DELETE', `/_konzilo/shares/${share.id}`);
    await ask('GET', `/share/${share.id}/a-draft/`, { headers: {}, cookie });
    const all = logged.join('\n');
    for (const held of [secretOf(link), cookie, DRAFT, 'a1b2c3d4e5f6']) assert.ok(!all.includes(held), held);
  });
});
