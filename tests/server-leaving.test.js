// How the server test takes a site off its server for the exit test (server/lib/leaving.js, ADR 0014):
// what a visitor gave it planted, what it holds read, the archive its owner's command writes brought
// here whole, and nothing of it left on the site; and an export that is refused, or comes here cut
// short, leaves nothing to import. By a stand-in site and a stand-in server, whose shell is this
// machine's.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { leave, lostOf } from '../server/lib/leaving.js';

const work = mkdtempSync(join(tmpdir(), `konzilo-server-leaving-${process.pid}-`));
after(() => rmSync(work, { recursive: true, force: true }));

const ARCHIVE = 'the bytes of an archive\n'.repeat(5000);
const consent = JSON.stringify({ revision: 'r1', categories: { statistics: ['counter'] } }).replaceAll('"', '&quot;');

// A site that holds one post, one person and what its forms and its banner are sent.
function standInSite() {
  const held = { submissions: [], consents: new Map() };
  const answers = {
    'GET https://site.test/': () => `<html data-konzilo-consent="${consent}">`,
    'GET https://site.test/_konzilo/forms/contact/token': () => ({ token: 't' }),
    'POST https://site.test/_konzilo/forms/contact': ({ message }) => {
      held.submissions.unshift({ id: held.submissions.length + 1, sentAt: 1, language: 'en-GB', fields: [{ name: 'message', value: message }] });
      return {};
    },
    'POST https://site.test/_konzilo/consent': (record) => {
      held.consents.set(record.id, record);
      return {};
    },
    'GET https://git.test/api/v1/repos/site/source/branches/main': () => ({ commit: { id: 'c0ffee' } }),
    'GET https://cms.test/_konzilo/users': () => ({ people: [{ login: 'adam', name: 'Adam Admin', role: 'admin', signedIn: false }] }),
    'GET https://cms.test/_konzilo/status': () => ({ posts: [{ file: 'articles/a.md', version: 'v1', title: 'A', address: '/a/', status: 'live', at: 7 }, { file: 'articles/b.md', version: 'v2', title: 'B', address: null, status: 'draft' }] }),
    'GET https://cms.test/_konzilo/submissions/contact': () => ({ submissions: held.submissions }),
    'GET https://cms.test/_konzilo/consent-records': (_, query) => ({ records: [held.consents.get(query.get('id'))].filter(Boolean) }),
    'DELETE https://cms.test/_konzilo/personal-data': (_, query) => {
      const gone = query.get('ids').split(',').map(Number);
      held.submissions = held.submissions.filter(({ id }) => !gone.includes(id));
      return {};
    },
  };
  const get = async (address, { method = 'GET', body, headers = {} } = {}) => {
    const url = new URL(address);
    if (url.host !== 'site.test') assert.equal(headers.authorization, 'token the-instance', address);
    const answer = answers[`${method} ${url.origin}${url.pathname}`] ?? assert.fail(`the site was asked ${method} ${address}`);
    const said = answer(body ? JSON.parse(body) : undefined, url.searchParams);
    const text = typeof said === 'string' ? said : JSON.stringify(said);
    return { ok: true, status: 200, headers: new Headers(), text: async () => text, json: async () => JSON.parse(text) };
  };
  return { held, site: { origin: { site: 'https://site.test', admin: 'https://cms.test', git: 'https://git.test' }, get, repository: 'site/source' } };
}

// A server whose owner's `konzilo export` runs `exports(file)`, and gives { status, said }; every other
// script, and every line `asOperator` runs, is this machine's shell's.
function standInServer(folder, exports) {
  const ran = [];
  return {
    ran,
    asOperator: ['sh', '-c'],
    async run(script) {
      ran.push(script);
      const [, file] = /konzilo export --scrubbed --unlocked (\S+?)['\s]/.exec(script) ?? [];
      if (!file) return execFileSync('sh', ['-c', script], { encoding: 'utf8' });
      const { status, said } = exports(join(folder, 'on-the-server.konzilo'));
      return `${said}\nstatus=${status}\n`;
    },
  };
}

const leaving = async (name, exports) => {
  const folder = mkdtempSync(join(work, `${name}-`));
  const into = join(folder, 'exit');
  const { held, site } = standInSite();
  const remote = standInServer(folder, exports);
  const done = leave({ site, remote, credential: 'token the-instance', person: 'adam', version: '1.2.3', into, there: join(folder, 'on-the-server.konzilo'), say: () => {} });
  return { into, held, remote, given: await done.then((left) => ({ left }), (error) => ({ error })) };
};

test('brings the archive here whole, with what the site held as it was made, and leaves nothing it planted on the site', async () => {
  const { into, held, remote, given } = await leaving('whole', (file) => {
    writeFileSync(file, ARCHIVE);
    return { status: 0, said: 'warning: this archive is not locked' };
  });
  assert.equal(given.error, undefined);
  assert.equal(readFileSync(join(into, 'site.konzilo'), 'utf8'), ARCHIVE);
  const left = JSON.parse(readFileSync(join(into, 'left.json'), 'utf8'));
  assert.deepEqual({ version: left.version, person: left.person, site: left.site }, { version: '1.2.3', person: 'adam', site: 'site' });
  assert.equal(left.held.source, 'c0ffee');
  assert.deepEqual(left.held.people, [{ login: 'adam', name: 'Adam Admin', role: 'admin' }]);
  assert.deepEqual(left.held.posts, [{ file: 'articles/a.md', version: 'v1', title: 'A', address: '/a/' }]);
  assert.deepEqual(left.held.submissions.map(({ fields }) => fields[0].value), ['Message 2 of 2.', 'Message 1 of 2.']);
  assert.deepEqual(left.held.consentRecords.map(({ id }) => id), left.consentIds);
  assert.equal(left.consentIds.length, 2);
  assert.deepEqual(held.submissions, [], 'the submissions are erased from the site, whose own tests count theirs');
  assert.equal(existsSync(join(into, '..', 'on-the-server.konzilo')), false, 'the archive is gone from the server');
  assert.equal(remote.ran.filter((script) => script.includes('konzilo export')).length, 1);
});

test('an export that is refused says why, leaves nothing to import, and nothing it planted on the site', async () => {
  const { into, held, given } = await leaving('refused', () => ({ status: 1, said: 'konzilo: a purge waits' }));
  assert.match(given.error.message, /a purge waits/);
  assert.equal(existsSync(join(into, 'left.json')), false);
  assert.equal(existsSync(into), true, 'which says that it began');
  assert.deepEqual(held.submissions, []);
});

test('an archive that does not come here whole is refused', async () => {
  const folder = mkdtempSync(join(work, 'cut-'));
  const { site } = standInSite();
  const remote = standInServer(folder, (file) => {
    writeFileSync(file, ARCHIVE);
    return { status: 0, said: '' };
  });
  remote.asOperator = ['sh', '-c', 'eval "$0" | head -c 100'];
  await assert.rejects(leave({ site, remote, credential: 'token the-instance', person: 'adam', version: '1.2.3', into: join(folder, 'exit'), there: join(folder, 'on-the-server.konzilo'), say: () => {} }), /did not come here whole/);
  assert.equal(existsSync(join(folder, 'exit', 'left.json')), false);
});

test('tells each post of the server\'s that is gone, or reads otherwise, once the new machine has built the site, and none saved since', () => {
  const held = [['a', 'v1'], ['b', 'v2'], ['c', 'v3']].map(([name, version]) => ({ file: `articles/${name}.md`, version, title: name, address: `/${name}/` }));
  const saved = { file: 'articles/new.md', version: 'v9', title: 'new', address: '/new/' };
  assert.deepEqual(lostOf(held, [saved, ...held]), []);
  assert.deepEqual(lostOf(held, [saved, held[0], { ...held[2], address: '/elsewhere/' }]), ['articles/b.md, which is no longer out', 'articles/c.md, which was {"version":"v3","title":"c","address":"/c/"} and is {"version":"v3","title":"c","address":"/elsewhere/"}']);
});

test('where the server goes in the middle of it, says what stopped the export and not what its cleanup then met', async () => {
  const folder = mkdtempSync(join(work, 'gone-'));
  const { site } = standInSite();
  const remote = { asOperator: ['sh', '-c'], run: async (script) => {
    throw new Error(script.includes('konzilo export') ? 'the connection was closed during the export' : 'the server answers nothing');
  } };
  await assert.rejects(leave({ site, remote, credential: 'token the-instance', person: 'adam', version: '1.2.3', into: join(folder, 'exit'), say: () => {} }), /closed during the export/);
});
