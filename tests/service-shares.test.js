// Share links (ADR 0032), through the service in its role for editors, against a stand-in for
// Forgejo, with a share's build written as the builder writes it: an editor makes a link to a post
// that is not yet published, and lists and revokes it; the store holds the secret's SHA-256 and
// never the secret; whoever follows the link gets the share's cookie for its own address alone,
// and the share's build, checked at every request; and a link ends at its third day, when revoked
// and when its post is published, each with 403 and a page that says nothing of the draft, the
// last leading to the published page. The timed duty tells the builder which links are open. An
// Admin lists every link of the site for the *Share links* page, and revokes another's there,
// while an Editor is told only that the page is an Admin's.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';

import { buildControl } from '../src/build/record.js';
import { editorsService } from '../src/service/editors.js';
import { localMailbox } from '../src/service/local-mailbox.js';
import { MAIL_SETTING } from '../src/service/mail.js';
import { SHARE_MAILS, shareMail } from '../src/service/share-pages.js';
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
  // The mails the service hands over, and whether the mail server takes them.
  let mails;
  let mailBreaks;
  // What a mail waits for before the mail server takes it, and what happens while it is sent.
  let mailHeld;
  let duringMail;
  // Whether Forgejo fails to give a file of the source.
  let broken = false;
  const deliver = async (settings, mail) => {
    if (mailHeld) await mailHeld;
    if (duringMail) await duringMail();
    if (mailBreaks) throw Object.assign(new Error('the mail server did not answer'), { kind: 'unreachable' });
    assert.equal(settings.adapter, 'smtp');
    mails.push(mail);
    return { refused: [] };
  };
  const MAIL_ON = { adapter: 'smtp', smtp: { host: 'smtp.example.com', port: 587, security: 'starttls', username: '', password: '', sender: 'site@example.com' } };

  // Whether Forgejo fails the list of titles, and a file's version, by its contents.
  let titlesBreak;
  const versionOf = (path) => createHash('sha1').update(files[path]).digest('hex');
  const answerOf = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const get = async (url, init = {}) => {
    const { pathname } = new URL(url);
    const person = PEOPLE[init.headers?.authorization];
    if (pathname === '/api/v1/user') return person ? answerOf({ ...person }) : answerOf({}, 401);
    if (pathname === '/api/v1/repos/org/source') return person ? answerOf({ permissions: { push: person.push, pull: true } }) : answerOf({}, 401);
    if (pathname === '/api/v1/orgs/org/teams') return answerOf([{ id: 7, name: 'admins' }]);
    if (pathname === '/api/v1/teams/7/members') return answerOf([{ login: 'anna' }]);
    // The source's branch, its files and their contents, as the list of titles reads them.
    if (titlesBreak && pathname.startsWith('/api/v1/repos/org/source/branches/')) return answerOf({ message: 'down' }, 500);
    if (pathname === '/api/v1/repos/org/source/branches/main') return answerOf({ commit: { id: 'head' } });
    if (pathname === '/api/v1/repos/org/source/git/trees/head' || pathname === '/api/v1/repos/org/source/git/trees/main') return answerOf({ tree: Object.keys(files).map((path) => ({ path, type: 'blob', sha: versionOf(path) })), truncated: false });
    if (pathname === '/api/v1/repos/org/source/git/blobs') {
      const shas = new URL(url).searchParams.get('shas').split(',');
      return answerOf(Object.keys(files).filter((path) => shas.includes(versionOf(path))).map((path) => ({ sha: versionOf(path), content: Buffer.from(files[path]).toString('base64') })));
    }
    if (pathname.startsWith('/api/v1/repos/org/source/contents/')) {
      if (broken) return answerOf({ message: 'down' }, 500);
      assert.equal(init.headers.authorization, 'token read-token');
      const path = decodeURIComponent(pathname.slice('/api/v1/repos/org/source/contents/'.length));
      if (!Object.hasOwn(files, path)) return answerOf({ message: 'not found' }, 404);
      return answerOf({ type: 'file', content: Buffer.from(files[path]).toString('base64') });
    }
    throw new Error(`nothing to say of ${url}`);
  };

  const start = async ({ preview = PREVIEW, kinds, ceilings, mailbox = null } = {}) => {
    service = editorsService({
      mailbox,
      forgejo: 'http://forgejo',
      repository: 'org/source',
      token: 'read-token',
      rolesToken: 'roles',
      control,
      store,
      isPost: (path) => /^(articles|pages)\/.+\.md$/.test(path),
      shares: { previewOrigin: preview, siteOrigin: SITE, releases, requests, ...(kinds ? { kinds } : {}), ...(ceilings ? { ceilings } : {}) },
      site: () => ({ language: 'en_GB', languages: [{ tag: 'en-GB' }], types: { article: { collection: 'articles', address: '/{slug}/' }, page: { collection: 'pages', address: '/{slug}/' } } }),
      deliver,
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
    folder = mkdtempSync(join(tmpdir(), `konzilo-shares-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));
  beforeEach(async () => {
    const own = mkdtempSync(join(folder, 'run-'));
    store = openStore(join(own, 'service.sqlite'));
    clock = new Date('2026-11-30T10:00:00Z');
    logged = [];
    mails = [];
    mailBreaks = false;
    mailHeld = null;
    duringMail = null;
    titlesBreak = false;
    store.setSetting(MAIL_SETTING, MAIL_ON);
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
  const stop = async () => {
    server.closeAllConnections();
    await new Promise((go) => server.close(go));
  };
  // The service started again, as a server whose settings changed starts it.
  const restart = async (options) => {
    await stop();
    await start(options);
  };
  afterEach(async () => {
    await stop();
    store.close();
    broken = false;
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

  test('a document its post names is served with a document\'s headers, under the share\'s own', async () => {
    const { link, share } = (await make(DRAFT)).body;
    const { cookie } = await follow(link);
    built(share.id);
    const pdf = '%PDF-1.7\nthe annual report\n%%EOF\n';
    mkdirSync(join(releases, share.id, 'pages', 'documents'));
    writeFileSync(join(releases, share.id, 'pages', 'documents', 'annual-report.pdf'), pdf);
    const about = JSON.parse(readFileSync(join(releases, share.id, 'built.json'), 'utf8'));
    writeFileSync(join(releases, share.id, 'built.json'), JSON.stringify({ ...about, documents: [{ address: '/documents/annual-report.pdf', name: 'annual-report.pdf', hash: 'a'.repeat(64) }] }));
    const answer = await ask('GET', `/share/${share.id}/documents/annual-report.pdf`, { headers: {}, cookie });
    assert.equal(answer.status, 200);
    assert.equal(answer.text, pdf);
    assert.equal(answer.headers.get('content-type'), 'application/pdf');
    assert.equal(answer.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(answer.headers.get('content-security-policy'), 'sandbox');
    assert.equal(answer.headers.get('content-disposition'), 'inline; filename="annual-report.pdf"');
    assert.equal(answer.headers.get('etag'), `"${'a'.repeat(64)}"`);
    assert.equal(answer.headers.get('x-frame-options'), 'SAMEORIGIN');
    // As every answer of the share's own address: never kept, never indexed.
    assert.equal(answer.headers.get('cache-control'), 'no-store');
    assert.equal(answer.headers.get('x-robots-tag'), 'noindex, nofollow');
    const head = await ask('HEAD', `/share/${share.id}/documents/annual-report.pdf`, { headers: {}, cookie });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('content-length'), String(pdf.length));
    // One the post does not name is not there.
    assert.equal((await ask('GET', `/share/${share.id}/documents/other.pdf`, { headers: {}, cookie })).status, 404);
  });

  test('over HTTPS the cookie has a __Secure- name and is Secure', async () => {
    server.closeAllConnections();
    await new Promise((go) => server.close(go));
    await start({ preview: 'https://preview.example.com' });
    const { link, share } = (await make(DRAFT)).body;
    assert.match(link, /^https:\/\/preview\.example\.com\/share\/#/);
    const { set } = await follow(link);
    assert.equal(set, `__Secure-konzilo-share=${secretOf(link)}; Path=/share/${share.id}/; Expires=Thu, 03 Dec 2026 10:00:00 GMT; HttpOnly; SameSite=Lax; Secure`);
    const personal = (await makePersonal(DRAFT)).body.share;
    const mailed = mails.at(-1).text.match(/https:\/\/preview\.example\.com\/share\/#[A-Za-z0-9_-]{43}/)[0];
    assert.equal((await follow(mailed)).set, `__Secure-konzilo-share-code=${secretOf(mailed)}; Path=/share/${personal.id}/; Expires=Thu, 03 Dec 2026 10:00:00 GMT; HttpOnly; SameSite=Lax; Secure`, 'and so has a personal link\'s while it asks for a code');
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
    await service.shareDuty();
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
    await service.shareDuty();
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
    await service.shareDuty();
    assert.deepEqual(listed().map(({ path }) => path), [DRAFT]);
    clock = new Date('2027-01-01T11:00:00Z');
    await service.shareDuty();
    assert.deepEqual((await ask('GET', '/_konzilo/shares?post=a1b2c3d4e5f6')).body.shares.map(({ state }) => state), ['expired']);
    assert.deepEqual((await ask('GET', '/_konzilo/shares?post=b1b2c3d4e5f6')).body.shares, []);
  });

  test('a purge deletes its post\'s links', async () => {
    const links = shareLinks({ store, releases, requests, previewOrigin: PREVIEW, personOf: async () => null, readSource: async () => null, now: () => clock });
    store.prepare("INSERT INTO share_link (id, kind, post, path, secret_hash, made_by, made_at, ends_at) VALUES ('AAAAAAAAAAAAAAAAAAAAAA', 'open', 'a1b2c3d4e5f6', ?, X'00', 'ebba', '2026-11-30T10:00:00.000Z', '2026-12-03T10:00:00.000Z')").run(DRAFT);
    await links.run();
    assert.equal(listed().length, 1);
    links.forgetPost('a1b2c3d4e5f6');
    assert.deepEqual(listed(), []);
  });

  test('the timed duty tells the builder which links are open before it waits for the site settings, which it waits for no longer than its own time', async () => {
    let asked;
    let signal;
    const links = shareLinks({ store, releases, requests, previewOrigin: PREVIEW, personOf: async () => null, settingsWait: 50, warn: (line) => logged.push(line), now: () => clock, readSource: (path, options) => {
      asked = path;
      signal = options?.signal;
      return new Promise(() => {});
    } });
    const insert = store.prepare("INSERT INTO share_link (id, kind, post, path, secret_hash, made_by, made_at, ends_at) VALUES (?, 'open', 'a1b2c3d4e5f6', ?, ?, 'ebba', '2026-11-30T10:00:00.000Z', ?)");
    insert.run('AAAAAAAAAAAAAAAAAAAAAA', DRAFT, Buffer.from([0]), '2026-12-03T10:00:00.000Z');
    await links.run().catch(() => {});
    insert.run('BBBBBBBBBBBBBBBBBBBBBB', DRAFT, Buffer.from([1]), '2026-12-03T10:00:00.000Z');
    clock = new Date('2026-12-02T10:00:00Z');
    store.prepare("UPDATE share_link SET ends_at = '2026-12-01T10:00:00.000Z' WHERE id = 'AAAAAAAAAAAAAAAAAAAAAA'").run();
    const running = links.run();
    assert.deepEqual(listed().map(({ id }) => id), ['BBBBBBBBBBBBBBBBBBBBBB'], 'the ended link\'s build goes while the source does not answer');
    const started = Date.now();
    await running;
    assert.ok(Date.now() - started < 5000, 'given up within its own time');
    assert.equal(asked, 'settings.json');
    assert.equal(signal?.aborted, true, 'the request given up too');
    assert.match(logged.join('\n'), /site settings could not be read.*not read within/);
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
  // A personal link (ADR 0032), made for one e-mail address and mailed there.
  const makePersonal = (path, address = 'adviser@example.org', headers = EDITOR) => ask('POST', '/_konzilo/shares', { headers, body: { path, kind: 'personal', address } });
  const linkIn = (mail) => mail.text.match(/http:\/\/localhost:4004\/share\/#[A-Za-z0-9_-]{43}/)?.[0];

  test('an editor makes a personal link for one address, which the service mails there in the site\'s language and shows no one else', async () => {
    const made = await makePersonal(DRAFT, ' adviser@example.org ');
    assert.equal(made.status, 201);
    assert.equal(made.body.link, undefined, 'the link goes to its recipient alone');
    assert.deepEqual({ ...made.body.share, id: 'id' }, { id: 'id', kind: 'personal', language: null, path: DRAFT, madeBy: 'ebba', madeAt: '2026-11-30T10:00:00.000Z', endsAt: '2026-12-03T10:00:00.000Z', revokedAt: null, publishedAt: null, state: 'open', buildFailed: false, address: 'adviser@example.org', openings: [] });
    assert.equal(mails.length, 1);
    const [mail] = mails;
    assert.equal(mail.from, 'site@example.com');
    assert.deepEqual(mail.to, ['adviser@example.org']);
    assert.equal(mail.language, 'en-GB');
    assert.ok(linkIn(mail), 'the mail holds the link');
    assert.match(mail.subject, /shared a draft with you/);
    assert.ok(!mail.text.includes('A draft'), 'and nothing of the draft');
    const list = await ask('GET', '/_konzilo/shares?post=a1b2c3d4e5f6');
    assert.deepEqual(list.body.shares.map(({ kind, address }) => [kind, address]), [['personal', 'adviser@example.org']]);
    assert.equal(list.body.personal, true, 'personal links can be made');
    assert.ok(!list.text.includes(secretOf(linkIn(mail))));
    assert.deepEqual(listed().map(({ path }) => path), [DRAFT], 'and the builder builds it');
  });

  test('no personal link is made for an address that is none, nor where the service cannot send mail, nor where its mail fails', async () => {
    assert.deepEqual((await makePersonal(DRAFT, 'not an address')).body, { address: 'not-email' });
    assert.equal((await makePersonal(DRAFT, 'not an address')).status, 400);
    assert.equal((await ask('POST', '/_konzilo/shares', { body: { path: DRAFT, kind: 'secret' } })).status, 400);
    mailBreaks = true;
    const failed = await makePersonal(DRAFT);
    assert.equal(failed.status, 502);
    assert.deepEqual(failed.body, { mailFailed: true });
    store.setSetting(MAIL_SETTING, { ...MAIL_ON, adapter: 'none' });
    mailBreaks = false;
    const off = await makePersonal(DRAFT);
    assert.equal(off.status, 409);
    assert.deepEqual(off.body, { mailOff: true });
    const list = await ask('GET', '/_konzilo/shares?post=a1b2c3d4e5f6');
    assert.deepEqual(list.body.shares, [], 'nothing was made');
    assert.equal(list.body.personal, false, 'and the form says so');
    assert.deepEqual(mails, []);
    assert.ok(!existsSync(requests) || listed().length === 0, 'and the builder builds nothing');
  });
  // A local copy's mailbox (ADR 0003) is the mail in use until an Admin keeps settings of their own.
  test('a local copy with a mailbox mails a personal link there before an Admin has kept any mail settings', async () => {
    store.setSetting(MAIL_SETTING, null);
    await restart({ mailbox: localMailbox({ KONZILO_LOCAL_MAILBOX: 'http://localhost:20005' }) });
    const made = await makePersonal(DRAFT);
    assert.equal(made.status, 201, JSON.stringify(made.body));
    assert.deepEqual(mails.map(({ from, to }) => [from, to]), [['konzilo@localhost.invalid', ['adviser@example.org']]]);
    assert.equal(store.setting(MAIL_SETTING), null);
  });

  test('a personal link whose mail fails leaves the builder\'s list at once, though the timed duty named it while the mail was sent', async () => {
    let named = null;
    duringMail = async () => {
      await service.shareDuty();
      named = listed().map(({ path }) => path);
    };
    mailBreaks = true;
    assert.equal((await makePersonal(DRAFT)).status, 502);
    assert.deepEqual(named, [DRAFT], 'the duty named the link while its mail was sent');
    assert.deepEqual(listed(), [], 'and the builder is told at once that it is gone');
  });

  // A browser that follows a personal link, as a browser does: the secret posted, then the page
  // that asks for a code, with the cookie that holds it while it asks; gives what it holds.
  const followPersonal = async (link) => {
    const { posted, cookie } = await follow(link);
    return { posted, asking: cookie };
  };
  const codeIn = (mail) => mail.text.match(/\b[0-9]{6}\b/)?.[0];
  const sendCode = (id, asking) => ask('POST', `/share/${id}/`, { headers: {}, cookie: asking, form: 'send=1' });
  const typeCode = (id, asking, code) => ask('POST', `/share/${id}/`, { headers: {}, cookie: asking, form: `code=${code}` });
  // A personal link made, mailed and built, its link as mailed.
  const personalMade = async () => {
    const { share } = (await makePersonal(DRAFT)).body;
    built(share.id);
    return { share, link: linkIn(mails.at(-1)) };
  };

  test('a personal link opens only after the right code, mailed to its address, and its form lists the opening', async () => {
    const { share, link } = await personalMade();
    const { posted, asking } = await followPersonal(link);
    assert.equal(posted.status, 303);
    assert.equal(posted.headers.get('location'), `/share/${share.id}/?post`);
    assert.equal(posted.headers.get('set-cookie'), `konzilo-share-code=${secretOf(link)}; Path=/share/${share.id}/; Expires=Thu, 03 Dec 2026 10:00:00 GMT; HttpOnly; SameSite=Lax`);
    assert.match(asking, /^konzilo-share-code=/, 'a cookie that opens nothing, while the browser asks for a code');

    // The page asks to send a code, and shows neither the address nor anything of the draft.
    const asked = await ask('GET', `/share/${share.id}/?post`, { headers: {}, cookie: asking });
    assert.equal(asked.status, 200);
    assert.match(asked.text, /<form method="post" action="\/share\/[A-Za-z0-9_-]{22}\/">/);
    assert.match(asked.text, /<button name="send" value="1"/);
    for (const hidden of ['adviser', 'example.org', 'A draft']) assert.ok(!asked.text.includes(hidden), hidden);
    assert.equal((await ask('GET', `/share/${share.id}/a-draft/`, { headers: {}, cookie: asking })).status, 200, 'any page of the share asks for the code');
    assert.ok(!(await ask('GET', `/share/${share.id}/a-draft/`, { headers: {}, cookie: asking })).text.includes('A draft'));
    assert.equal(mails.length, 1, 'no code until one is asked for');

    const sent = await sendCode(share.id, asking);
    assert.equal(sent.status, 200);
    assert.match(sent.text, /name="code"/);
    assert.match(sent.text, /autocomplete="one-time-code"/);
    assert.ok(!sent.text.includes('example.org'));
    assert.equal(mails.length, 2);
    const mail = mails.at(-1);
    assert.deepEqual(mail.to, ['adviser@example.org']);
    assert.match(mail.subject, /code/);
    assert.match(mail.text, /10 minutes/);
    const code = codeIn(mail);
    assert.ok(code, 'the mail holds a code of six digits');

    clock = new Date('2026-11-30T10:05:00Z');
    const typed = await typeCode(share.id, asking, code);
    assert.equal(typed.status, 303);
    assert.equal(typed.headers.get('location'), `/share/${share.id}/?post`);
    const cookies = typed.headers.getSetCookie();
    const opening = cookies.find((one) => one.startsWith('konzilo-share='));
    assert.match(opening, new RegExp(`^konzilo-share=[A-Za-z0-9_-]{43}; Path=/share/${share.id}/; Expires=Thu, 03 Dec 2026 10:00:00 GMT; HttpOnly; SameSite=Lax$`));
    assert.ok(!opening.includes(secretOf(link)), 'the browser\'s own cookie, not the link\'s secret');
    assert.ok(cookies.some((one) => one.startsWith(`konzilo-share-code=; Path=/share/${share.id}/; Max-Age=0`)), 'and the code\'s cookie gone');
    const cookie = opening.split(';')[0];
    assert.equal((await ask('GET', `/share/${share.id}/?post`, { headers: {}, cookie })).headers.get('location'), `/share/${share.id}/a-draft/`);
    assert.match((await ask('GET', `/share/${share.id}/a-draft/`, { headers: {}, cookie })).text, /<h1>A draft<\/h1>/);

    // The code is spent, and the form lists the opening.
    assert.equal((await typeCode(share.id, asking, code)).status, 200);
    const listedShare = (await ask('GET', '/_konzilo/shares?post=a1b2c3d4e5f6')).body.shares[0];
    assert.deepEqual(listedShare.openings, ['2026-11-30T10:05:00.000Z']);

    // Following the link again in the same browser opens it with no code.
    const again = await follow(link);
    assert.equal((await ask('GET', `/share/${share.id}/?post`, { headers: {}, cookie: `${cookie}; ${again.cookie}` })).status, 303);
    assert.equal(mails.length, 2);
    assert.deepEqual((await ask('GET', '/_konzilo/shares?post=a1b2c3d4e5f6')).body.shares[0].openings, ['2026-11-30T10:05:00.000Z'], 'a browser is recorded once');

    // Revoked, it opens nothing, and asks for no code.
    await ask('DELETE', `/_konzilo/shares/${share.id}`);
    assert.equal((await ask('GET', `/share/${share.id}/a-draft/`, { headers: {}, cookie })).status, 403);
    assert.equal((await sendCode(share.id, asking)).status, 403);
    assert.equal(mails.length, 2);
  });

  test('a second browser needs a code of its own, and each opening is recorded', async () => {
    const { share, link } = await personalMade();
    const first = await followPersonal(link);
    await sendCode(share.id, first.asking);
    const cookieOf = (answer) => answer.headers.getSetCookie().find((one) => one.startsWith('konzilo-share='))?.split(';')[0];
    const firstCookie = cookieOf(await typeCode(share.id, first.asking, codeIn(mails.at(-1))));
    clock = new Date('2026-11-30T12:00:00Z');
    const second = await followPersonal(link);
    assert.equal((await ask('GET', `/share/${share.id}/a-draft/`, { headers: {}, cookie: second.asking })).text.includes('A draft'), false);
    assert.equal((await ask('GET', `/share/${share.id}/a-draft/`, { headers: {}, cookie: 'konzilo-share=' + secretOf(link) })).status, 403, 'the link\'s secret opens nothing as a cookie');
    await sendCode(share.id, second.asking);
    const secondCookie = cookieOf(await typeCode(share.id, second.asking, codeIn(mails.at(-1))));
    assert.notEqual(firstCookie, secondCookie);
    for (const cookie of [firstCookie, secondCookie]) assert.equal((await ask('GET', `/share/${share.id}/a-draft/`, { headers: {}, cookie })).status, 200);
    assert.deepEqual((await ask('GET', '/_konzilo/shares?post=a1b2c3d4e5f6')).body.shares[0].openings, ['2026-11-30T10:00:00.000Z', '2026-11-30T12:00:00.000Z']);
    // A browser's cookie opens its own link alone.
    const other = await personalMade();
    assert.equal((await ask('GET', `/share/${other.share.id}/a-draft/`, { headers: {}, cookie: firstCookie })).status, 403);
  });

  test('every code mailed in the last 10 minutes opens, so a first mail that is slow can still be typed, and each opens once', async () => {
    const { share, link } = await personalMade();
    const { asking } = await followPersonal(link);
    await sendCode(share.id, asking);
    const first = codeIn(mails.at(-1));
    clock = new Date('2026-11-30T10:02:00Z');
    await sendCode(share.id, asking);
    const second = codeIn(mails.at(-1));
    clock = new Date('2026-11-30T10:09:00Z');
    const typed = await typeCode(share.id, asking, first);
    assert.equal(typed.status, 303, 'the first code, asked for before the second, opens');
    assert.deepEqual((await listOf()).shares[0].openings, ['2026-11-30T10:09:00.000Z']);
    const spent = await typeCode(share.id, asking, first);
    assert.equal(spent.headers.get('set-cookie'), null, 'a code opens once');
    clock = new Date('2026-11-30T10:12:01Z');
    if (second !== first) {
      const expired = await typeCode(share.id, asking, second);
      assert.equal(expired.headers.get('set-cookie'), null, 'nor a code after 10 minutes');
      assert.doesNotMatch(expired.text, /name="code"/, 'and a new one must be asked for');
    }
  });

  test('at most three codes are mailed for a link in 10 minutes, the page saying how long to wait, and a code that cannot be mailed counts none', async () => {
    const { share, link } = await personalMade();
    const { asking } = await followPersonal(link);
    mailBreaks = true;
    const broken = await sendCode(share.id, asking);
    assert.equal(broken.status, 503);
    assert.match(broken.text, /name="send"/, 'a code that cannot be mailed may be asked for again');
    mailBreaks = false;
    for (const minute of ['00', '02', '04']) {
      clock = new Date(`2026-11-30T10:${minute}:00Z`);
      assert.equal((await sendCode(share.id, asking)).status, 200, minute);
    }
    assert.equal(mails.length, 4, 'the link and three codes');
    clock = new Date('2026-11-30T10:05:30Z');
    const refused = await sendCode(share.id, asking);
    assert.equal(refused.status, 429);
    assert.equal(refused.headers.get('retry-after'), '270');
    assert.match(refused.text, /in 5 minutes/);
    assert.match(refused.text, /name="code"/, 'a code already mailed may still be typed');
    assert.doesNotMatch(refused.text, /name="send"/);
    assert.equal(mails.length, 4);
    assert.equal((await typeCode(share.id, asking, codeIn(mails.at(-1)))).status, 303);
    clock = new Date('2026-11-30T10:10:01Z');
    assert.equal((await sendCode(share.id, asking)).status, 200, 'once the first of them is 10 minutes old, another may be mailed');
  });

  test('requests in parallel mail no more than three codes, each recorded before its mail is sent', async () => {
    const { share, link } = await personalMade();
    const { asking } = await followPersonal(link);
    let release;
    mailHeld = new Promise((go) => {
      release = go;
    });
    const asked = Array.from({ length: 6 }, () => sendCode(share.id, asking));
    await new Promise((go) => setTimeout(go, 50));
    release();
    const statuses = (await Promise.all(asked)).map(({ status }) => status).sort();
    assert.deepEqual(statuses, [200, 200, 200, 429, 429, 429]);
    assert.equal(mails.length, 4, 'the link and three codes');
  });

  test('five wrong tries for a link in 10 minutes stop every try, the right code too, until that window passes', async () => {
    const { share, link } = await personalMade();
    const { asking } = await followPersonal(link);
    await sendCode(share.id, asking);
    const code = codeIn(mails.at(-1));
    const wrong = code === '000000' ? '111111' : '000000';
    for (let tried = 1; tried <= 4; tried += 1) {
      clock = new Date(`2026-11-30T10:0${tried}:00Z`);
      const typed = await typeCode(share.id, asking, wrong);
      assert.equal(typed.status, 200);
      assert.match(typed.text, /name="code"/, 'it may be typed again');
    }
    clock = new Date('2026-11-30T10:05:00Z');
    const fifth = await typeCode(share.id, asking, wrong);
    assert.equal(fifth.status, 429);
    assert.match(fifth.text, /in 6 minutes/, 'until the first of the five tries is 10 minutes old');
    assert.equal(fifth.headers.get('retry-after'), '360');
    const right = await typeCode(share.id, asking, code);
    assert.equal(right.status, 429);
    assert.equal(right.headers.get('set-cookie'), null, 'the right code opens nothing while tries are stopped');
    // Another browser holding the link is stopped alike: the tries are the link's.
    const other = await followPersonal(link);
    assert.equal((await typeCode(share.id, other.asking, code)).status, 429);

    clock = new Date('2026-11-30T10:11:01Z');
    await sendCode(share.id, asking);
    assert.equal((await typeCode(share.id, asking, codeIn(mails.at(-1)))).status, 303, 'once the window passes, a code opens again');
  });

  test('a personal link\'s record is removed by the timed duty 30 days after the link ends', async () => {
    const { share, link } = await personalMade();
    const { asking } = await followPersonal(link);
    await sendCode(share.id, asking);
    await typeCode(share.id, asking, codeIn(mails.at(-1)));
    clock = new Date('2027-01-02T09:59:00Z');
    await service.shareDuty();
    assert.deepEqual((await ask('GET', '/_konzilo/shares?post=a1b2c3d4e5f6')).body.shares.map(({ state, openings }) => [state, openings.length]), [['expired', 1]]);
    clock = new Date('2027-01-02T10:00:01Z');
    await service.shareDuty();
    assert.deepEqual((await ask('GET', '/_konzilo/shares?post=a1b2c3d4e5f6')).body.shares, []);
    const kept = (name) => (existsSync(join(releases, '..', name)) ? readFileSync(join(releases, '..', name)) : Buffer.alloc(0));
    assert.equal(store.prepare('SELECT COUNT(*) AS count FROM share_opening').get().count, 0);
    assert.equal(store.prepare('SELECT COUNT(*) AS count FROM share_code').get().count, 0);
    assert.equal(Buffer.concat([kept('service.sqlite'), kept('service.sqlite-wal')]).includes('adviser@example.org'), false, 'the address is overwritten where it stood');
  });

  // An Admin's site settings, as Sveltia saves the core's group `shareLinks`.
  const adminSets = (shareLinks) => {
    files['settings.json'] = JSON.stringify({ ...JSON.parse(files['settings.json']), shareLinks });
  };
  const listOf = async (post = 'a1b2c3d4e5f6') => (await ask('GET', `/_konzilo/shares?post=${post}`)).body;

  test('with personal links alone, no open link is made or opened, and an open one made before ends', async () => {
    const before = (await make(DRAFT)).body;
    built(before.share.id);
    const { cookie } = await follow(before.link);
    await restart({ kinds: ['personal'] });
    const refused = await make(DRAFT);
    assert.equal(refused.status, 409);
    assert.deepEqual(refused.body, { kindOff: true });
    assert.equal((await ask('GET', `/share/${before.share.id}/a-draft/`, { headers: {}, cookie })).status, 403, 'not opened, even before the timed duty');
    assert.equal((await follow(before.link)).posted.status, 403);
    await service.shareDuty();
    assert.deepEqual(listed(), [], 'its build removed');
    assert.equal(store.prepare('SELECT ends_at FROM share_link WHERE id = ?').get(before.share.id).ends_at, '2026-11-30T10:00:00.000Z', 'ended as the server started without its kind');
    const list = await listOf();
    assert.deepEqual(list.kinds, ['personal'], 'the form offers personal links alone');
    assert.deepEqual(list.shares, [], 'and lists no open link');
    const { share } = (await makePersonal(DRAFT)).body;
    assert.equal(share.state, 'open', 'while a personal link is made and mailed');
    assert.deepEqual((await ask('GET', '/_konzilo/shares', { headers: ADMIN })).body.shares.map(({ kind }) => kind), ['personal'], 'nor does the Share links page list the open one');
    assert.equal(mails.length, 1);
  });

  test('with none, nothing below /share/ answers but 404, no link is made, and every open link ends', async () => {
    const open = (await make(DRAFT)).body;
    built(open.share.id);
    const { cookie } = await follow(open.link);
    await makePersonal(SCHEDULED);
    await restart({ kinds: [] });
    assert.equal((await make(DRAFT)).status, 404);
    assert.equal((await makePersonal(DRAFT)).status, 404);
    assert.equal((await ask('GET', '/_konzilo/shares?post=a1b2c3d4e5f6')).status, 404);
    assert.deepEqual((await ask('GET', '/_konzilo/shares', { headers: ADMIN })).body, { shares: [], kinds: [] }, 'the Share links page lists no link still open');
    assert.equal((await ask('GET', '/_konzilo/shares', { headers: EDITOR })).status, 403);
    assert.equal((await ask('DELETE', `/_konzilo/shares/${open.share.id}`)).status, 404);
    for (const path of ['/share/', `/share/${open.share.id}/a-draft/`, `/share/${open.share.id}/?post`, `/share/${open.share.id}`]) {
      const answer = await ask('GET', path, { headers: {}, cookie });
      assert.equal(answer.status, 404, path);
      assert.ok(!answer.text.includes('A draft'), path);
    }
    assert.equal((await follow(open.link)).posted.status, 404);
    await service.shareDuty();
    assert.deepEqual(listed(), [], 'the builder builds none');
    assert.deepEqual(store.prepare('SELECT ends_at FROM share_link ORDER BY made_at').all().map(({ ends_at: ends }) => ends), ['2026-11-30T10:00:00.000Z', '2026-11-30T10:00:00.000Z']);
    assert.deepEqual((await ask('GET', '/_konzilo/shares', { headers: ADMIN })).body.shares.map(({ kind, state }) => [kind, state]), [['personal', 'expired']], 'a personal link\'s record is listed while it is kept, an open link not at all');
    clock = new Date('2026-12-30T10:00:01Z');
    await service.shareDuty();
    assert.deepEqual((await ask('GET', '/_konzilo/shares', { headers: ADMIN })).body.shares, [], 'and gone once forgotten');
  });

  test('with personal links turned off, the Share links page lists their ended links while their records are kept, and offers open links alone', async () => {
    const { share } = (await makePersonal(DRAFT)).body;
    clock = new Date('2026-11-30T11:00:00Z');
    const open = (await make(DRAFT)).body.share;
    await restart({ kinds: ['open'] });
    let list = (await ask('GET', '/_konzilo/shares', { headers: ADMIN })).body;
    assert.deepEqual(list.kinds, ['open']);
    assert.deepEqual(list.shares.map(({ id }) => id), [open.id], 'not the personal link, not yet ended');
    await service.shareDuty();
    list = (await ask('GET', '/_konzilo/shares', { headers: ADMIN })).body;
    assert.deepEqual(list.shares.map(({ id, state }) => [id, state]), [[open.id, 'open'], [share.id, 'expired']]);
    assert.equal(list.shares[1].address, 'adviser@example.org', 'with its recipient');
    assert.deepEqual((await listOf()).shares.map(({ id }) => id), [open.id], 'while the post\'s form lists the kinds it may make alone');
  });

  test('a link lasts the days an Admin sets, and a change holds for new links', async () => {
    adminSets({ days: 7 });
    const week = (await make(DRAFT)).body.share;
    assert.equal(week.endsAt, '2026-12-07T10:00:00.000Z');
    assert.equal((await listOf()).days, 7, 'which the field says');
    adminSets({ days: 1 });
    const day = (await makePersonal(DRAFT)).body.share;
    assert.equal(day.endsAt, '2026-12-01T10:00:00.000Z');
    await service.shareDuty();
    assert.deepEqual(Object.fromEntries((await listOf()).shares.map(({ id, endsAt }) => [id, endsAt])), { [week.id]: '2026-12-07T10:00:00.000Z', [day.id]: '2026-12-01T10:00:00.000Z' }, 'the first link keeps its days');
  });

  test('a link lasts no longer than the server\'s ceiling, 30 days where it sets none, whatever an Admin saved', async () => {
    adminSets({ days: 45 });
    assert.equal((await make(DRAFT)).body.share.endsAt, '2026-12-30T10:00:00.000Z');
    await restart({ ceilings: { days: 5, recordDays: null } });
    assert.equal((await make(DRAFT)).body.share.endsAt, '2026-12-05T10:00:00.000Z');
    assert.equal((await listOf()).days, 5);
  });

  test('a lowered ceiling shortens the open links, and ends one older than it', async () => {
    adminSets({ days: 20 });
    const old = (await make(DRAFT)).body;
    built(old.share.id);
    const { cookie } = await follow(old.link);
    clock = new Date('2026-12-02T10:00:00Z');
    const young = (await make(DRAFT)).body.share;
    clock = new Date('2026-12-04T10:00:00Z');
    await restart({ ceilings: { days: 3, recordDays: null } });
    await service.shareDuty();
    const ends = Object.fromEntries((await listOf()).shares.map(({ id, endsAt, state }) => [id, [endsAt, state]]));
    assert.deepEqual(ends, { [old.share.id]: ['2026-12-03T10:00:00.000Z', 'expired'], [young.id]: ['2026-12-05T10:00:00.000Z', 'open'] });
    assert.equal((await ask('GET', `/share/${old.share.id}/a-draft/`, { headers: {}, cookie })).status, 403);
    assert.deepEqual(listed().map(({ id }) => id), [young.id]);
  });

  // A personal link opened once, its record of the opening kept.
  const personalOpened = async () => {
    const { share, link } = await personalMade();
    const { asking } = await followPersonal(link);
    await sendCode(share.id, asking);
    await typeCode(share.id, asking, codeIn(mails.at(-1)));
    return share;
  };

  test('a personal link\'s record is kept the days an Admin sets after it ends, and 0 removes it as it ends', async () => {
    adminSets({ recordDays: 2 });
    await personalOpened();
    clock = new Date('2026-12-05T09:59:00Z');
    await service.shareDuty();
    assert.equal((await listOf()).shares[0].openings.length, 1);
    clock = new Date('2026-12-05T10:00:01Z');
    await service.shareDuty();
    assert.deepEqual((await listOf()).shares, []);

    clock = new Date('2026-12-10T10:00:00Z');
    adminSets({ recordDays: 0 });
    const share = await personalOpened();
    await ask('DELETE', `/_konzilo/shares/${share.id}`);
    clock = new Date('2026-12-10T10:01:00Z');
    await service.shareDuty();
    assert.deepEqual((await listOf()).shares, [], 'removed as it ended');
    assert.equal(store.prepare('SELECT COUNT(*) AS count FROM share_opening').get().count, 0);
  });

  test('a personal link\'s record is kept no longer than the server\'s ceiling, which removes one past its new time', async () => {
    await personalOpened();
    clock = new Date('2026-12-10T10:00:00Z');
    await service.shareDuty();
    assert.equal((await listOf()).shares.length, 1, 'kept 30 days by default');
    await restart({ ceilings: { days: 30, recordDays: 5 } });
    await service.shareDuty();
    assert.deepEqual((await listOf()).shares, [], 'past its new time, five days after it ended');
  });

  test('where the site settings cannot be read, the timed duty keeps the figures it last read', async () => {
    adminSets({ recordDays: 0 });
    await service.shareDuty();
    await personalOpened();
    clock = new Date('2026-12-03T10:01:00Z');
    broken = true;
    await service.shareDuty();
    broken = false;
    assert.deepEqual((await listOf()).shares, [], 'removed by the figures last read');
    assert.match(logged.join('\n'), /site settings could not be read/);
  });

  // How many personal links' records the store keeps.
  const personalKept = () => store.prepare("SELECT COUNT(*) AS count FROM share_link WHERE kind = 'personal'").get().count;

  test('a timed duty that has not read the site settings since the start forgets no personal link\'s record, though an open link\'s 30 days still hold', async () => {
    adminSets({ recordDays: 90 });
    await personalOpened();
    await make(DRAFT);
    clock = new Date('2027-01-10T10:00:00Z');
    await restart();
    broken = true;
    await service.shareDuty();
    assert.equal(personalKept(), 1, 'kept, since the 90 days an Admin set could not be read');
    assert.equal(store.prepare("SELECT COUNT(*) AS count FROM share_link WHERE kind = 'open'").get().count, 0, 'the open link forgotten');
    broken = false;
    await service.shareDuty();
    assert.equal(personalKept(), 1, 'kept once read, 90 days after it ended');
    clock = new Date('2027-03-04T10:00:01Z');
    await service.shareDuty();
    assert.equal(personalKept(), 0);
  });

  test('a settings.json that holds no JSON is a failed read: the figures last read hold, and none read forgets no record', async () => {
    adminSets({ recordDays: 90 });
    await service.shareDuty();
    await personalOpened();
    clock = new Date('2027-01-10T10:00:00Z');
    const good = files['settings.json'];
    files['settings.json'] = '{ "shareLinks": ';
    await service.shareDuty();
    assert.equal(personalKept(), 1, 'kept by the 90 days last read, not the 30 of no settings');
    assert.match(logged.join('\n'), /site settings could not be read/);
    await restart();
    clock = new Date('2027-03-04T10:00:01Z');
    await service.shareDuty();
    assert.equal(personalKept(), 1, 'none read since the start: none forgotten');
    files['settings.json'] = good;
    await service.shareDuty();
    assert.equal(personalKept(), 0);
  });

  test('the log holds neither a personal link\'s secret, a code nor a cookie, whatever the mail does', async () => {
    const { share, link } = await personalMade();
    const { asking } = await followPersonal(link);
    await sendCode(share.id, asking);
    const code = codeIn(mails.at(-1));
    const typed = await typeCode(share.id, asking, code);
    const cookie = typed.headers.getSetCookie().find((one) => one.startsWith('konzilo-share='));
    mailBreaks = true;
    await sendCode(share.id, asking);
    await makePersonal(DRAFT, 'another@example.org');
    const all = logged.join('\n');
    assert.match(all, /could not be mailed/);
    for (const held of [secretOf(link), code, asking, cookie.split(';')[0].split('=')[1], DRAFT, 'a1b2c3d4e5f6', 'adviser@example.org', 'another@example.org']) assert.ok(!all.includes(held), held);
  });

  // The *Share links* page (ADR 0032): every link of the site, an Admin's alone.
  const siteList = (headers = ADMIN) => ask('GET', '/_konzilo/shares', { headers });

  test('an Admin lists every link of the site, open and ended, each with its post\'s title, kind, maker, recipient and openings', async () => {
    const open = (await make(DRAFT)).body.share;
    clock = new Date('2026-11-30T11:00:00Z');
    const { share: personal, link } = await personalMade();
    const { asking } = await followPersonal(link);
    await sendCode(personal.id, asking);
    clock = new Date('2026-11-30T11:05:00Z');
    await typeCode(personal.id, asking, codeIn(mails.at(-1)));
    clock = new Date('2026-11-30T12:00:00Z');
    const legal = (await make(LEGAL, ADMIN)).body.share;
    clock = new Date('2026-11-30T13:00:00Z');
    const revoked = (await make(SCHEDULED)).body.share;
    await ask('DELETE', `/_konzilo/shares/${revoked.id}`);

    const list = await siteList();
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.shares.map(({ id, post, title, kind, madeBy, state }) => [id, post, title, kind, madeBy, state]), [
      [revoked.id, 'b1b2c3d4e5f6', 'Ahead', 'open', 'ebba', 'revoked'],
      [legal.id, 'd1b2c3d4e5f6', 'Privacy', 'open', 'anna', 'open'],
      [personal.id, 'a1b2c3d4e5f6', 'A draft', 'personal', 'ebba', 'open'],
      [open.id, 'a1b2c3d4e5f6', 'A draft', 'open', 'ebba', 'open'],
    ], 'the latest made first, a legal page\'s among them');
    const shownPersonal = list.body.shares.find(({ id }) => id === personal.id);
    assert.equal(shownPersonal.address, 'adviser@example.org', 'a personal link\'s recipient');
    assert.deepEqual(shownPersonal.openings, ['2026-11-30T11:05:00.000Z'], 'and who opened it when');
    assert.equal(shownPersonal.path, DRAFT, 'with the source file its form is found by');
    assert.equal(list.body.shares.find(({ id }) => id === open.id).address, undefined, 'an open link has no recipient');
    assert.equal(list.body.shares.find(({ id }) => id === revoked.id).revokedAt, '2026-11-30T13:00:00.000Z');
    assert.ok(!list.text.includes(secretOf(link)), 'and no secret');
  });

  test('an Editor is told only that the page is an Admin\'s, and whoever may not write nothing', async () => {
    await make(DRAFT);
    const editor = await siteList(EDITOR);
    assert.equal(editor.status, 403);
    assert.deepEqual(editor.body, { adminOnly: true });
    assert.equal((await siteList(REVIEWER)).status, 401);
    assert.equal((await siteList({})).status, 401);
  });

  test('an ended link is listed while its record is kept, and gone once it is forgotten', async () => {
    await make(DRAFT);
    await makePersonal(SCHEDULED);
    clock = new Date('2026-12-04T10:00:00Z');
    service.shareDuty();
    assert.deepEqual((await siteList()).body.shares.map(({ state }) => state), ['expired', 'expired']);
    clock = new Date('2027-01-02T10:00:01Z');
    service.shareDuty();
    assert.deepEqual((await siteList()).body.shares, []);
  });

  test('a link is listed by its post\'s ID where the titles cannot be read', async () => {
    await make(DRAFT);
    titlesBreak = true;
    const list = await siteList();
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.shares.map(({ post, title }) => [post, title]), [['a1b2c3d4e5f6', null]]);
    assert.match(logged.join('\n'), /titles/);
    assert.ok(!logged.join('\n').includes('a1b2c3d4e5f6'), 'the log names no post');
  });

  test('an Admin revokes another editor\'s link from the page, which ends it at the next request', async () => {
    const { link, share } = (await make(DRAFT)).body;
    built(share.id);
    const { cookie } = await follow(link);
    assert.equal((await ask('GET', `/share/${share.id}/a-draft/`, { headers: {}, cookie })).status, 200);
    const revoked = await ask('DELETE', `/_konzilo/shares/${share.id}`, { headers: ADMIN });
    assert.equal(revoked.status, 200);
    assert.equal(revoked.body.share.state, 'revoked');
    assert.equal((await ask('GET', `/share/${share.id}/a-draft/`, { headers: {}, cookie })).status, 403);
    assert.equal((await follow(link)).posted.status, 403);
    assert.deepEqual((await siteList()).body.shares.map(({ state }) => state), ['revoked']);
  });

  // A coming version of a published post (ADR 0098) is shared as an unpublished post is: its link
  // is made for its own file, whatever its status, and ends when it goes out.
  const VERSION = 'articles-coming/e1b2c3d4e5f6.md';
  const coming = (fields = {}) => sourcePost({ title: 'Out, as it will read', versionOf: 'c1b2c3d4e5f6', status: 'draft', ...fields }, 'The coming words.');
  // The source with a coming version of the published post, as the last build read both.
  const withVersion = (fields = {}, entry = { state: 'off' }) => {
    files[VERSION] = coming(fields);
    control.writeRecord({ posts: { [PUBLISHED]: { state: 'live', address: '/out/' }, [VERSION]: { versionOf: 'c1b2c3d4e5f6', address: null, ...entry } } });
  };

  test('an editor makes a link to a coming version, a draft, a scheduled or a published one, and lists it by the version\'s own ID', async () => {
    for (const [fields, entry] of [[{ status: 'draft' }, { state: 'off' }], [{ status: 'scheduled', moment: '2026-12-24T08:00:00Z' }, { state: 'waiting', at: '2026-12-24T08:00:00Z' }], [{ status: 'published' }, undefined]]) {
      withVersion(fields, entry);
      // One saved a moment ago, which no build has read.
      if (entry === undefined) control.writeRecord({ posts: { [PUBLISHED]: { state: 'live', address: '/out/' } } });
      const made = await make(VERSION);
      assert.equal(made.status, 201, JSON.stringify(fields));
      assert.equal(made.body.share.path, VERSION);
      assert.equal(made.body.share.state, 'open');
    }
    const list = await ask('GET', '/_konzilo/shares?post=e1b2c3d4e5f6');
    assert.deepEqual(list.body.shares.map(({ path, state }) => [path, state]), [[VERSION, 'open'], [VERSION, 'open'], [VERSION, 'open']]);
    assert.deepEqual((await ask('GET', '/_konzilo/shares?post=c1b2c3d4e5f6')).body.shares, [], 'the post itself has none');
    assert.deepEqual((await make(PUBLISHED)).body, { published: true }, 'and is refused one, as before');
    assert.deepEqual([...new Set(listed().map(({ path }) => path))], [VERSION], 'the builder is told its file');
  });

  test('no link is made for a coming version that has gone out, whose post is not published, or that has no post', async () => {
    withVersion({ status: 'published' }, { state: 'live', out: '2026-11-30T09:59:00Z' });
    assert.deepEqual((await make(VERSION)).body, { published: true });
    withVersion({ status: 'scheduled', moment: '2026-11-01T08:00:00Z' }, { state: 'off', why: 'replaced', out: '2026-11-01T08:00:00Z' });
    assert.deepEqual((await make(VERSION)).body, { published: true }, 'one another went out after went out too');

    withVersion({ status: 'scheduled', moment: '2026-12-24T08:00:00Z' }, { state: 'waiting', why: 'post-unpublished', at: '2026-12-24T08:00:00Z' });
    assert.deepEqual((await make(VERSION)).body, { postUnpublished: true });
    withVersion();
    for (const state of ['off', 'waiting', 'held-back']) {
      control.writeRecord({ posts: { [PUBLISHED]: { state, address: null }, [VERSION]: { state: 'off', versionOf: 'c1b2c3d4e5f6' } } });
      const refused = await make(VERSION);
      assert.equal(refused.status, 409);
      assert.deepEqual(refused.body, { postUnpublished: true }, `a draft coming version of a post that is ${state}`);
    }

    withVersion({ versionOf: 'f0f0f0f0f0f0' }, { state: 'off', versionOf: 'f0f0f0f0f0f0', why: 'no-post' });
    assert.deepEqual((await make(VERSION)).body, { noPost: true });
    withVersion({ versionOf: undefined }, { state: 'off', versionOf: null, why: 'no-post' });
    assert.deepEqual((await make(VERSION)).body, { noPost: true });
    // Its post deleted a moment ago, which no build has read.
    withVersion();
    delete files[PUBLISHED];
    assert.deepEqual((await make(VERSION)).body, { noPost: true });

    assert.equal((await make('articles-coming/f0f0f0f0f0f0.md')).status, 404);
    // One brought into its post's own file, asked for from a form opened before its file went.
    delete files[VERSION];
    control.writeRecord({ posts: { [PUBLISHED]: { state: 'live', address: '/out/', fromVersion: VERSION } } });
    const brought = await make(VERSION);
    assert.deepEqual([brought.status, brought.body], [409, { published: true }], 'it has gone out, and is no file that was never there');
    assert.equal((await make('settings-coming/e1b2c3d4e5f6.md')).status, 400, 'a folder that is no declared type\'s coming versions\'');
    assert.equal(existsSync(requests), false, 'and the builder is told of none');
  });

  test('a legal page\'s coming version is an Admin\'s alone to share, and its links to list and revoke', async () => {
    const LEGAL_VERSION = 'pages-coming/e1b2c3d4e5f6.md';
    files[LEGAL] = sourcePost({ title: 'Privacy', status: 'published' }, 'Words.');
    files[LEGAL_VERSION] = sourcePost({ title: 'Privacy, as it will read', versionOf: 'd1b2c3d4e5f6', status: 'draft' }, 'New words.');
    control.writeRecord({ posts: { [LEGAL]: { state: 'live', address: '/privacy/' }, [LEGAL_VERSION]: { state: 'off', versionOf: 'd1b2c3d4e5f6' } } });
    const refused = await make(LEGAL_VERSION);
    assert.equal(refused.status, 403);
    assert.deepEqual(refused.body, { adminOnly: true });
    assert.deepEqual((await ask('GET', '/_konzilo/shares?post=e1b2c3d4e5f6')).body, { adminOnly: true }, 'an Editor is told so before any link of it is made, by the post its file names');
    assert.deepEqual((await ask('GET', '/_konzilo/shares?post=e1b2c3d4e5f6', { headers: ADMIN })).body.shares, []);
    const made = await make(LEGAL_VERSION, ADMIN);
    assert.equal(made.status, 201);
    assert.deepEqual((await ask('GET', '/_konzilo/shares?post=e1b2c3d4e5f6')).body, { adminOnly: true });
    assert.deepEqual((await ask('DELETE', `/_konzilo/shares/${made.body.share.id}`)).body, { adminOnly: true });
    assert.deepEqual((await ask('GET', '/_konzilo/shares?post=e1b2c3d4e5f6', { headers: ADMIN })).body.shares.map(({ state }) => state), ['open']);
    assert.equal((await ask('DELETE', `/_konzilo/shares/${made.body.share.id}`, { headers: ADMIN })).body.share.state, 'revoked');
  });

  // The page of a coming version's link is its post's, which the builder says in `address`.
  const builtVersion = (id) => built(id, { address: '/out/', title: 'Out, as it will read' });

  test('a coming version\'s link opens its build at its post\'s address while the version waits', async () => {
    withVersion({ status: 'scheduled', moment: '2026-12-24T08:00:00Z' }, { state: 'waiting', at: '2026-12-24T08:00:00Z' });
    const { link, share } = (await make(VERSION)).body;
    builtVersion(share.id);
    const { posted, cookie } = await follow(link);
    assert.equal(posted.status, 303);
    const led = await ask('GET', `/share/${share.id}/?post`, { headers: {}, cookie });
    assert.equal(led.headers.get('location'), `/share/${share.id}/out/`);
    const page = await ask('GET', `/share/${share.id}/out/`, { headers: {}, cookie });
    assert.equal(page.status, 200);
    assert.ok(page.text.includes('Out, as it will read'));
    await service.shareDuty();
    assert.equal(listed().length, 1, 'and the timed duty leaves it open');
    assert.equal((await ask('GET', `/share/${share.id}/out/`, { headers: {}, cookie })).status, 200);
  });

  test('a coming version\'s link ends when the version goes out, and then leads to the post\'s published page', async () => {
    withVersion({ status: 'scheduled', moment: '2026-11-30T10:01:00Z' }, { state: 'waiting', at: '2026-11-30T10:01:00Z' });
    const { link, share } = (await make(VERSION)).body;
    builtVersion(share.id);
    const { cookie } = await follow(link);
    // The build that takes it out: its file still stands, and its post is written from it.
    control.writeRecord({ posts: { [PUBLISHED]: { state: 'live', address: '/out/', fromVersion: VERSION }, [VERSION]: { state: 'live', versionOf: 'c1b2c3d4e5f6', out: '2026-11-30T10:01:00Z', wentOut: true } } });
    const refused = await ask('GET', `/share/${share.id}/out/`, { headers: {}, cookie });
    assert.equal(refused.status, 403);
    assert.ok(refused.text.includes('What was shared through this link is published now'));
    assert.ok(refused.text.includes(`href="${SITE}/out/"`));
    assert.ok(!refused.text.includes('as it will read'));
    assert.equal((await ask('GET', '/_konzilo/shares?post=e1b2c3d4e5f6')).body.shares[0].state, 'published');
    assert.equal(listed().length, 1, 'a request reads it, and writes nothing');
    await service.shareDuty();
    assert.deepEqual(listed(), []);
    // The save that brings it into its post's own file removes its file, and it stays ended so.
    delete files[VERSION];
    control.writeRecord({ posts: { [PUBLISHED]: { state: 'live', address: '/out/', fromVersion: VERSION } } });
    const after = await ask('GET', `/share/${share.id}/out/`, { headers: {}, cookie });
    assert.equal(after.status, 403);
    assert.ok(after.text.includes(`href="${SITE}/out/"`));
    assert.equal((await follow(link)).posted.status, 403);
    assert.equal((await ask('GET', '/_konzilo/shares?post=e1b2c3d4e5f6')).body.shares[0].state, 'published');
  });

  test('it ends so too where the save that brings it into its post\'s file came before anything looked', async () => {
    withVersion({ status: 'published' });
    const { link, share } = (await make(VERSION)).body;
    const other = (await make(VERSION)).body;
    builtVersion(share.id);
    const { cookie } = await follow(link);
    // Two builds within the minute: the one that took it out, and the one of the save.
    delete files[VERSION];
    files[PUBLISHED] = sourcePost({ title: 'Out, as it will read', status: 'published' }, 'The coming words.');
    control.writeRecord({ posts: { [PUBLISHED]: { state: 'live', address: '/out/', fromVersion: VERSION } } });
    const refused = await ask('GET', `/share/${share.id}/out/`, { headers: {}, cookie });
    assert.equal(refused.status, 403);
    assert.ok(refused.text.includes(`href="${SITE}/out/"`));
    const posted = await follow(other.link);
    assert.equal(posted.posted.status, 403, 'a secret posted is answered the same');
    assert.ok(posted.posted.text.includes(`href="${SITE}/out/"`));
    await service.shareDuty();
    assert.deepEqual(listed(), []);
    assert.deepEqual((await ask('GET', '/_konzilo/shares?post=e1b2c3d4e5f6')).body.shares.map(({ state, publishedAt }) => [state, publishedAt]), [['published', '2026-11-30T10:00:00.000Z'], ['published', '2026-11-30T10:00:00.000Z']]);
    // A later save of the post by an editor, after which the record names no coming version.
    control.writeRecord({ posts: { [PUBLISHED]: { state: 'live', address: '/out/' } } });
    assert.ok((await ask('GET', `/share/${share.id}/out/`, { headers: {}, cookie })).text.includes('What was shared through this link is published now'));
  });

  test('it ends when the coming version is deleted, and says only that it has ended', async () => {
    withVersion();
    const { link, share } = (await make(VERSION)).body;
    builtVersion(share.id);
    const { cookie } = await follow(link);
    delete files[VERSION];
    control.writeRecord({ posts: { [PUBLISHED]: { state: 'live', address: '/out/' } } });
    clock = new Date('2026-11-30T10:05:00Z');
    await service.shareDuty();
    assert.deepEqual(listed(), []);
    const refused = await ask('GET', `/share/${share.id}/out/`, { headers: {}, cookie });
    assert.equal(refused.status, 403);
    assert.ok(refused.text.includes('This share link has ended'));
    assert.ok(!refused.text.includes(SITE));
    assert.deepEqual((await ask('GET', '/_konzilo/shares?post=e1b2c3d4e5f6')).body.shares.map(({ state, endsAt }) => [state, endsAt]), [['expired', '2026-11-30T10:05:00.000Z']]);
  });

  test('a coming version saved a moment ago, which no build has read, keeps its link, and so does one whose file cannot be read just now', async () => {
    withVersion();
    control.writeRecord({ posts: { [PUBLISHED]: { state: 'live', address: '/out/' } } });
    assert.equal((await make(VERSION)).status, 201);
    await service.shareDuty();
    assert.equal(listed().length, 1);
    delete files[VERSION];
    broken = true;
    await service.shareDuty();
    assert.equal(listed().length, 1);
    assert.match(logged.join('\n'), /shared coming version still stands could not be read/);
    assert.ok(!logged.join('\n').includes('e1b2c3d4e5f6'), 'the log names no coming version');
    broken = false;
    await service.shareDuty();
    assert.deepEqual(listed(), []);
  });

  test('it ends when its post is unpublished, and when its post is deleted', async () => {
    for (const posts of [
      // The post made a draft: a draft coming version is told nothing of it but by its post.
      { [PUBLISHED]: { state: 'off', address: null }, [VERSION]: { state: 'off', versionOf: 'c1b2c3d4e5f6' } },
      // One that is due says itself that it waits for its post.
      { [PUBLISHED]: { state: 'off', address: null }, [VERSION]: { state: 'waiting', versionOf: 'c1b2c3d4e5f6', why: 'post-unpublished', at: null } },
      // The post held as it is, since someone who may not changed it, so that the version waits.
      { [PUBLISHED]: { state: 'refused', address: '/out/', shown: true }, [VERSION]: { state: 'waiting', versionOf: 'c1b2c3d4e5f6', why: 'post-unpublished', at: null } },
      // The post's file gone.
      { [VERSION]: { state: 'off', versionOf: 'c1b2c3d4e5f6', why: 'no-post' } },
    ]) {
      clock = new Date('2026-11-30T10:00:00Z');
      withVersion();
      const { link, share } = (await make(VERSION)).body;
      builtVersion(share.id);
      const { cookie } = await follow(link);
      assert.equal((await ask('GET', `/share/${share.id}/out/`, { headers: {}, cookie })).status, 200);
      control.writeRecord({ posts });
      clock = new Date('2026-11-30T10:02:30Z');
      const refused = await ask('GET', `/share/${share.id}/out/`, { headers: {}, cookie });
      assert.equal(refused.status, 403, 'at the next request');
      assert.ok(refused.text.includes('This share link has ended'));
      assert.ok(!refused.text.includes(SITE));
      const [shown] = (await ask('GET', '/_konzilo/shares?post=e1b2c3d4e5f6')).body.shares;
      assert.deepEqual([shown.state, shown.endsAt], ['expired', '2026-11-30T10:02:30.000Z'], 'ended by now, though nothing has recorded it');
      assert.equal(listed().some(({ id }) => id === share.id), true, 'a request writes nothing');
      await service.shareDuty();
      assert.equal(listed().some(({ id }) => id === share.id), false);
      // Published again, it stays ended: a link is never extended.
      withVersion();
      assert.equal((await ask('GET', `/share/${share.id}/out/`, { headers: {}, cookie })).status, 403);
      assert.equal((await follow(link)).posted.status, 403);
    }
  });

  // A deleted coming version is restored from the *Deleted* page as a draft under its own ID, at
  // the path it had, so its file stands again where a link of it ended.
  test('a link ended by its coming version\'s deletion stays ended once the version is restored, and a new one is made then', async () => {
    withVersion();
    const { link, share } = (await make(VERSION)).body;
    builtVersion(share.id);
    const { cookie } = await follow(link);
    delete files[VERSION];
    control.writeRecord({ posts: { [PUBLISHED]: { state: 'live', address: '/out/' } } });
    clock = new Date('2026-11-30T10:05:00Z');
    await service.shareDuty();
    assert.deepEqual(listed(), []);
    // Restored, and read by a build.
    clock = new Date('2026-11-30T10:20:00Z');
    withVersion();
    await service.shareDuty();
    assert.deepEqual(listed(), [], 'the builder is told of none');
    assert.equal((await ask('GET', `/share/${share.id}/out/`, { headers: {}, cookie })).status, 403);
    assert.equal((await follow(link)).posted.status, 403);
    const again = await make(VERSION);
    assert.equal(again.status, 201);
    assert.deepEqual(listed().map(({ id }) => id), [again.body.share.id]);
    assert.deepEqual((await ask('GET', '/_konzilo/shares?post=e1b2c3d4e5f6')).body.shares.map(({ id, state, endsAt }) => [id, state, endsAt]), [[again.body.share.id, 'open', '2026-12-03T10:20:00.000Z'], [share.id, 'expired', '2026-11-30T10:05:00.000Z']]);
  });

  // A coming version restored while its post is deleted stays, and says that it has no post; its
  // post, restored after it, comes back as a draft (ADR 0077).
  test('a coming version restored while its post is deleted is refused a link, and so while its post is back as a draft, until the post is published again', async () => {
    withVersion();
    const { link, share } = (await make(VERSION)).body;
    builtVersion(share.id);
    // The post deleted, and its coming version with it.
    delete files[PUBLISHED];
    delete files[VERSION];
    control.writeRecord({ posts: {} });
    clock = new Date('2026-11-30T10:05:00Z');
    await service.shareDuty();
    assert.deepEqual(listed(), []);
    // The coming version restored alone, before a build has read it, and after.
    files[VERSION] = coming();
    assert.deepEqual((await make(VERSION)).body, { noPost: true });
    control.writeRecord({ posts: { [VERSION]: { state: 'off', versionOf: 'c1b2c3d4e5f6', address: null, why: 'no-post' } } });
    const refused = await make(VERSION);
    assert.equal(refused.status, 409);
    assert.deepEqual(refused.body, { noPost: true });
    // The post restored, a draft.
    files[PUBLISHED] = sourcePost({ title: 'Out', status: 'draft' }, 'Words.');
    control.writeRecord({ posts: { [PUBLISHED]: { state: 'off', address: null }, [VERSION]: { state: 'off', versionOf: 'c1b2c3d4e5f6', address: null } } });
    assert.deepEqual((await make(VERSION)).body, { postUnpublished: true });
    await service.shareDuty();
    assert.deepEqual(listed(), []);
    // Published again: a new link is made, and the old one stays ended.
    withVersion();
    const again = await make(VERSION);
    assert.equal(again.status, 201);
    assert.equal((await follow(link)).posted.status, 403);
    assert.deepEqual((await ask('GET', '/_konzilo/shares?post=e1b2c3d4e5f6')).body.shares.map(({ id, state }) => [id, state]), [[again.body.share.id, 'open'], [share.id, 'expired']]);
  });

  test('a purge of a coming version deletes its links, and a purge of a post those of its coming versions too', async () => {
    const links = shareLinks({ store, releases, requests, previewOrigin: PREVIEW, personOf: async () => null, readSource: async () => '', now: () => clock });
    const insert = store.prepare("INSERT INTO share_link (id, kind, post, path, secret_hash, made_by, made_at, ends_at, version_of) VALUES (?, 'open', ?, ?, ?, 'ebba', '2026-11-30T10:00:00.000Z', '2026-12-03T10:00:00.000Z', 'c1b2c3d4e5f6')");
    insert.run('AAAAAAAAAAAAAAAAAAAAAA', 'e1b2c3d4e5f6', VERSION, Buffer.from([0]));
    insert.run('BBBBBBBBBBBBBBBBBBBBBB', 'e2b2c3d4e5f6', 'articles-coming/e2b2c3d4e5f6.md', Buffer.from([1]));
    await links.run();
    assert.equal(listed().length, 2);
    links.forgetPost('e2b2c3d4e5f6');
    assert.deepEqual(listed().map(({ id }) => id), ['AAAAAAAAAAAAAAAAAAAAAA']);
    links.forgetPost('c1b2c3d4e5f6');
    assert.deepEqual(listed(), []);
  });

  test('the Share links page names a coming version\'s link by its post\'s title, with the post it is a coming version of', async () => {
    withVersion();
    const { share } = (await make(VERSION)).body;
    const [one] = (await siteList()).body.shares;
    assert.deepEqual({ id: one.id, post: one.post, path: one.path, title: one.title, versionOf: one.versionOf }, { id: share.id, post: 'e1b2c3d4e5f6', path: VERSION, title: 'Out', versionOf: 'c1b2c3d4e5f6' });
    await make(DRAFT);
    assert.equal(Object.hasOwn((await siteList()).body.shares.find(({ path }) => path === DRAFT), 'versionOf'), false);
  });
});

test('a personal link\'s mail names when the link ends in the site\'s time zone, named, in the site\'s language, and in UTC on a site that declares none', () => {
  const ends = new Date('2026-11-04T23:30:00Z');
  assert.match(shareMail(SHARE_MAILS.link, 'en', { name: 'Ebba', link: 'x', ends }, 'Europe/Stockholm').text, /It works until 5 November 2026 at 00:30 Europe\/Stockholm,/);
  assert.match(shareMail(SHARE_MAILS.link, 'sv', { name: 'Ebba', link: 'x', ends }, 'Europe/Stockholm').text, /5 november 2026 kl. 00:30 Europe\/Stockholm/);
  assert.match(shareMail(SHARE_MAILS.link, 'en', { name: 'Ebba', link: 'x', ends }).text, /It works until 4 November 2026 at 23:30 UTC,/);
});
