// What the *Redirects* page asks of the service in its role for editors (ADR 0036): every post and
// term a rule may lead to, by title, with each post's other addresses as its source file holds
// them and the automatic old addresses of each post and term's page as the last build wrote them,
// to an Admin alone; an Editor is told only that, and whoever may not write nothing.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';

import { buildControl } from '../src/build/record.js';
import { editorsService } from '../src/service/editors.js';
import { siteDescription } from '../src/site-description.js';

const PEOPLE = {
  'token anna': { login: 'anna', is_admin: false, push: true },
  'token erik': { login: 'erik', is_admin: false, push: true },
  'token instance': { login: 'konzilo', is_admin: true, push: true },
  'token rita': { login: 'rita', is_admin: false, push: false },
};
const ROLES = 'token roles';
const READER = 'token read-token';

const SITE = siteDescription({
  language: 'en_GB',
  images: { smallestWidth: 400, displayWidth: 1280 },
  types: { article: { collection: 'articles', address: '/{slug}/', elements: ['paragraph'] } },
  taxonomies: { topics: { address: '/topics/{slug}/' } },
});

const post = (fields) => `---\n${Object.entries(fields).map(([name, value]) => `${name}: ${value}`).join('\n')}\n---\nText.\n`;

const SOURCE = {
  'articles/aaaaaaaaaaaa.md': post({ title: 'The harbour', status: 'published', otherAddresses: '[{ "address": "/campaign/", "answer": 302 }, { "address": "/harbour-again/", "answer": "show" }]' }),
  'articles/bbbbbbbbbbbb.md': post({ title: 'The lighthouse' }),
  'topics/eeeeeeeeeeee.json': '{ "name": "Harbours", "slug": "harbours" }',
};

const RECORD = {
  source: 'c1',
  posts: {
    'articles/aaaaaaaaaaaa.md': { id: 'aaaaaaaaaaaa', type: 'article', title: 'The harbour', state: 'live', address: '/the-harbour/', shown: true, oldAddresses: ['/harbour/'], lapsed: ['/harbour-once/'] },
    'articles/bbbbbbbbbbbb.md': { id: 'bbbbbbbbbbbb', type: 'article', title: 'The lighthouse', state: 'off', address: null, shown: false },
  },
  terms: { 'topics/eeeeeeeeeeee.json': '/topics/harbours/' },
  termOldAddresses: { 'topics/eeeeeeeeeeee.json': ['/topics/ports/'] },
};

describe('what the Redirects page lists, for Admins', () => {
  let folder;
  let server;
  let origin;

  const answerOf = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
  const blobOf = (path) => `blob-${createHash('sha1').update(SOURCE[path]).digest('hex')}`;
  const forgejo = async (url, { headers }) => {
    const { pathname, searchParams } = new URL(url);
    const person = PEOPLE[headers.authorization];
    if (pathname === '/api/v1/user') return person ? answerOf(person) : answerOf({}, 401);
    if (pathname === '/api/v1/repos/org/source' && headers.authorization !== READER) return person ? answerOf({ permissions: { push: person.push, pull: true } }) : answerOf({}, 401);
    if (headers.authorization === ROLES) {
      if (pathname === '/api/v1/orgs/org/teams') return answerOf([{ id: 7, name: 'admins' }]);
      if (pathname === '/api/v1/teams/7/members') return answerOf([{ login: 'anna' }]);
    }
    assert.equal(headers.authorization, READER, `${pathname} is asked with the service's own credential`);
    if (pathname === '/api/v1/repos/org/source/branches/main') return answerOf({ name: 'main', commit: { id: 'c1' } });
    if (pathname === '/api/v1/repos/org/source/git/trees/c1') return answerOf({ tree: Object.keys(SOURCE).map((path) => ({ path, type: 'blob', sha: blobOf(path) })), truncated: false });
    if (pathname === '/api/v1/repos/org/source/git/blobs') {
      return answerOf(searchParams.get('shas').split(',').map((sha) => ({ sha, content: Buffer.from(SOURCE[Object.keys(SOURCE).find((one) => blobOf(one) === sha)]).toString('base64'), encoding: 'base64' })));
    }
    throw new Error(`nothing to say of ${pathname}`);
  };

  const read = async (authorization, method = 'GET') => {
    const answer = await fetch(`${origin}/_konzilo/redirects`, { method, headers: authorization ? { authorization } : {} });
    const text = await answer.text();
    return { status: answer.status, body: text ? JSON.parse(text) : null, headers: answer.headers };
  };

  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-service-redirects-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  let count = 0;
  beforeEach(async () => {
    const control = buildControl(join(folder, `control-${(count += 1)}`));
    control.writeRecord(RECORD);
    const service = editorsService({ forgejo: 'http://forgejo', repository: 'org/source', token: 'read-token', rolesToken: 'roles', control, site: () => SITE, get: forgejo });
    server = createServer((incoming, outgoing) => service.request(incoming, outgoing));
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    origin = `http://127.0.0.1:${server.address().port}`;
  });
  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((go) => server.close(go));
  });

  test('gives each post and term by title, each post\'s other addresses from its source, and the old addresses the last build wrote', async () => {
    const { status, body, headers } = await read('token anna');
    assert.equal(status, 200);
    assert.equal(headers.get('cache-control'), 'no-store');
    assert.deepEqual(body, {
      posts: [
        { id: 'aaaaaaaaaaaa', type: 'article', collection: 'articles', title: 'The harbour', status: 'published', published: true, address: '/the-harbour/', others: [{ address: '/campaign/', answer: 302 }, { address: '/harbour-again/', answer: 'show' }], old: ['/harbour/'], lapsed: ['/harbour-once/'] },
        { id: 'bbbbbbbbbbbb', type: 'article', collection: 'articles', title: 'The lighthouse', status: 'draft', published: false, address: null, others: [], old: [], lapsed: [] },
      ],
      terms: [
        { id: 'eeeeeeeeeeee', taxonomy: 'topics', collection: 'topics', title: 'Harbours', published: true, address: '/topics/harbours/', old: ['/topics/ports/'] },
      ],
    });
  });

  test('answers the instance administrator too', async () => {
    assert.equal((await read('token instance')).status, 200);
  });

  test('is an Admin\'s alone: an Editor is told only that, and whoever may not write nothing', async () => {
    assert.deepEqual((await read('token erik')).status, 403);
    for (const who of ['token rita', 'token nobody', null]) assert.equal((await read(who)).status, 401, who);
    const posted = await read('token anna', 'POST');
    assert.equal(posted.status, 405);
    assert.equal(posted.headers.get('allow'), 'GET');
  });
});
