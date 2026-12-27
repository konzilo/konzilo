// The *Design* page's answers (ADR 0100), through the service in its role for editors, against a
// stand-in for Forgejo that holds the source repository: an Admin alone sees which design the site
// has, imports another, exports it and brings back the one before, each save made by the Admin's own
// credential. An Editor is told that the page is an Admin's, and a Reviewer nothing. What a design is
// refused for is design-refusals.test.js's, and how one is saved design-store.test.js's.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, test } from 'node:test';

import { buildControl } from '../src/build/record.js';
import { savedMark } from '../src/design/files.js';
import { unzip, zipFiles } from '../src/design/zip.js';
import { editorsService } from '../src/service/editors.js';
import { sourceForgejo } from './lib/source-forgejo.js';

const PEOPLE = {
  'token anna': { login: 'anna', full_name: 'Anna Admin', push: true },
  'Bearer anna': { login: 'anna', full_name: 'Anna Admin', push: true },
  'token alva': { login: 'alva', full_name: '', push: true },
  'token ebba': { login: 'ebba', full_name: 'Ebba Editor', push: true },
  'token rut': { login: 'rut', full_name: 'Rut Reviewer', push: false },
  'token operator': { login: 'operator', full_name: '', push: true, instance: true },
};
const PAGE = '/_konzilo/design';
const TEAL = JSON.stringify({ konzilo: '0.45', values: { '--kz-page-background-light': 'teal' } });
const PLUM = JSON.stringify({ konzilo: '0.45', values: { '--kz-page-background-light': 'plum' } });
const mark = (color) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path fill="${color}" d="M0 0h8v8z"/></svg>`;
const json = async (answer) => ({ status: answer.status, body: await answer.json() });

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
});

// The service for editors on a site whose source holds `files`. `purging`: an Admin's purge waits.
// `held()`: whether a backup holds the saves.
async function running({ files = { 'settings.json': '{"title":"Harbour"}\n' }, held, sleep, most } = {}) {
  const forgejo = sourceForgejo(files);
  const saves = [];
  const feed = [];
  const answerOf = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const repository = '/api/v1/repos/harbour/source';
  const get = async (address, init = {}) => {
    const { pathname, searchParams } = new URL(address);
    const { authorization } = init.headers ?? {};
    const person = PEOPLE[authorization];
    if (pathname === '/api/v1/user') return person ? answerOf({ login: person.login, full_name: person.full_name, is_admin: person.instance === true }) : answerOf({}, 401);
    if (pathname === repository) return person ? answerOf({ permissions: { push: person.push, pull: true } }) : answerOf({}, 401);
    if (pathname === '/api/v1/orgs/harbour/teams') return answerOf([{ id: 7, name: 'admins' }]);
    if (pathname === '/api/v1/teams/7/members') return answerOf([{ login: 'anna' }, { login: 'alva' }]);
    if (pathname === `${repository}/activities/feeds`) return answerOf(searchParams.get('page') === '1' ? [...feed].reverse() : []);
    if (person === undefined && authorization !== 'token read-token') return answerOf({}, 401);
    if (init.method === 'POST') {
      if (person?.push !== true) return answerOf({}, 403);
      saves.push(authorization);
    }
    return forgejo.get(address, { ...init, headers: { ...init.headers, authorization: 'token secret' } });
  };
  const folder = mkdtempSync(join(tmpdir(), `konzilo-design-page-${process.pid}-`));
  const control = buildControl(join(folder, 'control'));
  const service = editorsService({ forgejo: 'http://forgejo', repository: 'harbour/source', token: 'read-token', rolesToken: 'roles', control, get, warn: () => {}, designs: { held, sleep, most }, revisions: { sleep: async () => {} } });
  const server = createServer((incoming, outgoing) => service.request(incoming, outgoing));
  await new Promise((go) => server.listen(0, '127.0.0.1', go));
  open.push(async () => {
    server.closeAllConnections();
    await new Promise((go) => server.close(go));
    rmSync(folder, { recursive: true, force: true });
  });
  const ask = (path, { who = 'token anna', headers = {}, ...init } = {}) => fetch(`http://127.0.0.1:${server.address().port}${path}`, { ...init, headers: { ...(who ? { authorization: who } : {}), ...headers } });
  // Forgejo's feed as it stands once it has recorded a push of the latest commit by `login`.
  const pushed = (login, name = '') => {
    const [latest, before] = forgejo.commits();
    feed.push({ id: feed.length + 1, op_type: 'commit_repo', act_user: { login, full_name: name }, created: '2027-03-01T09:00:00Z', content: JSON.stringify({ HeadCommit: { Sha1: latest }, CompareURL: before ? `harbour/source/compare/${before}...${latest}` : '' }) });
  };
  pushed('konzilo');
  return {
    forgejo,
    saves,
    control,
    ask,
    shown: async (who) => json(await ask(PAGE, { who })),
    imported: async (bytes, { who, file = 'teal.zip' } = {}) => json(await ask(`${PAGE}/import?file=${encodeURIComponent(file)}`, { who, method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: bytes })),
    broughtBack: async (from, { who } = {}) => json(await ask(`${PAGE}/previous`, { who, method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ from }) })),
    pushed,
  };
}

describe('the Design page', () => {
  test('tells an Admin which design the site has, Konzilo\'s own before the first import', async () => {
    const { shown } = await running();
    const { status, body } = await shown();
    assert.equal(status, 200);
    assert.deepEqual([body.now, body.before], [{ standard: true }, null]);
    assert.equal(body.most, 50_000_000);
  });

  // What the editor asks as it loads, to put this page and *Sources* in an Admin's menu alone: an
  // answer to everyone, so that no other's browser logs a request refused at each load.
  test('/_konzilo/is-admin says whether the one asking is an Admin, and no more of anyone else', async () => {
    const { ask } = await running();
    for (const [who, admin] of [['token anna', true], ['token operator', true], ['token ebba', false], ['token rut', false], ['token nobody', false], [null, false]]) {
      assert.deepEqual([who, await json(await ask('/_konzilo/is-admin', { who }))], [who, { status: 200, body: { admin } }]);
    }
    assert.equal((await ask('/_konzilo/is-admin', { method: 'POST' })).status, 405);
  });

  const routes = [['GET', ''], ['POST', '/import?file=teal.json'], ['GET', '/export'], ['POST', '/previous']];
  for (const [method, path] of routes) {
    const body = method === 'GET' ? undefined : path === '/previous' ? '{"from":null}' : TEAL;
    const headers = { 'content-type': path === '/previous' ? 'application/json' : 'application/octet-stream' };
    test(`${method} ${PAGE}${path.split('?')[0]} is an Admin's alone: an Editor is told so, and a Reviewer or anyone else nothing`, async () => {
      const { ask, saves, forgejo } = await running();
      for (const [who, status] of [['token ebba', 403], ['token rut', 401], ['token nobody', 401], [null, 401]]) {
        const answer = await ask(`${PAGE}${path}`, { who, method, body, headers });
        assert.deepEqual([who, answer.status, await answer.text()], [who, status, '{}']);
      }
      assert.deepEqual(saves, []);
      assert.equal(forgejo.log().length, 1);
      assert.ok([200, 422].includes((await ask(`${PAGE}${path}`, { method, body, headers })).status), 'and an Admin reaches it');
    });
  }

  test('imports a design by the Admin\'s own credential, whichever way it is written, never by the service\'s', async () => {
    const { imported, forgejo, saves, shown } = await running();
    const { status, body } = await imported(TEAL);
    assert.equal(status, 200);
    assert.deepEqual(body.saved.images, []);
    assert.match(forgejo.files()['design/design.json'], /teal/);
    assert.equal(forgejo.log()[0], 'Import the design teal.zip');
    assert.equal((await shown()).body.now.commit, body.saved.commit);
    assert.equal((await imported(PLUM, { who: 'Bearer anna', file: 'plåt & plum.json' })).status, 200);
    assert.deepEqual(saves, ['token anna', 'token anna']);
    assert.equal((await shown()).body.now.file, 'plåt & plum.json');
  });

  test('says which of the site\'s logos and icon a design replaced', async () => {
    const { imported, forgejo } = await running();
    const zip = zipFiles([['design.json', JSON.stringify({ konzilo: '0.45', assets: { logo: 'logo.svg', icon: 'icon.svg' } })], ['logo.svg', mark('teal')], ['icon.svg', mark('gold')]].map(([name, content]) => ({ name, content })));
    assert.deepEqual((await imported(zip)).body.saved.images, ['logo', 'icon']);
    assert.match(JSON.parse(forgejo.files()['settings.json']).logo.src, /^\/media\/logo/);
  });

  test('a refused design shows every reason, and changes nothing', async () => {
    const { imported, forgejo, shown } = await running();
    const { status, body } = await imported(JSON.stringify({ konzilo: '0.45', values: { '--kz-unknown': '1px', '--kz-nothing': '1px' } }));
    assert.equal(status, 422);
    assert.ok(body.refusals.length >= 2, JSON.stringify(body));
    for (const { name } of body.refusals) assert.match(name, /^refusal\.design-/);
    assert.equal(forgejo.log().length, 1);
    assert.deepEqual((await shown()).body.now, { standard: true });
  });

  test('takes no file larger than a design\'s may be, and none whose length is not said', async () => {
    const { ask, forgejo } = await running({ most: 100 });
    const sent = (body, init = {}) => ask(`${PAGE}/import?file=a.json`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body, ...init });
    assert.equal((await sent('x'.repeat(101))).status, 413);
    assert.equal((await sent(new Blob([TEAL]).stream(), { duplex: 'half' })).status, 411);
    assert.equal(forgejo.log().length, 1);
    assert.equal((await sent(TEAL)).status, 200, 'and one of its most is taken');
  });

  test('imports one design at a time: another Admin is told so, and may try again', async () => {
    const { imported, forgejo } = await running();
    let second;
    forgejo.before(1, async () => {
      second = await imported(PLUM, { who: 'token alva', file: 'plum.json' });
    });
    assert.equal((await imported(TEAL)).status, 200);
    assert.deepEqual(second, { status: 409, body: { busy: true } });
    assert.match(forgejo.files()['design/design.json'], /teal/);
    assert.equal((await imported(PLUM, { who: 'token alva', file: 'plum.json' })).status, 200);
    assert.match(forgejo.files()['design/design.json'], /plum/);
  });

  test('an import broken off lets the next one in', async () => {
    const { ask, imported } = await running();
    const stop = new AbortController();
    const broken = ask(`${PAGE}/import?file=a.json`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'content-length': '5000' }, body: new ReadableStream({ start: (stream) => stream.enqueue(Buffer.from('{')) }), duplex: 'half', signal: stop.signal });
    setTimeout(() => stop.abort(), 50);
    await assert.rejects(broken);
    let answer;
    for (let tried = 0; tried < 50; tried += 1) {
      answer = await imported(TEAL);
      if (answer.status !== 409) break;
      await new Promise((go) => setTimeout(go, 20));
    }
    assert.equal(answer.status, 200);
  });

  test('exports the design the site has as a zip to download', async () => {
    const { ask, imported } = await running();
    await imported(TEAL);
    const answer = await ask(`${PAGE}/export`);
    assert.equal(answer.status, 200);
    assert.equal(answer.headers.get('content-type'), 'application/zip');
    assert.equal(answer.headers.get('content-disposition'), 'attachment; filename="harbour-design.zip"');
    const files = unzip(Buffer.from(await answer.arrayBuffer()));
    assert.match(files.get('design.json').toString('utf8'), /teal/);
  });

  test('brings back the design before the one the Admin was shown, and no other', async () => {
    const { imported, broughtBack, shown, saves, forgejo } = await running();
    await imported(TEAL);
    await imported(PLUM, { file: 'plum.json' });
    const { now, before } = (await shown()).body;
    assert.equal(before.file, 'teal.zip');
    await imported(TEAL.replace('teal', 'gold'), { who: 'token alva', file: 'gold.json' });
    const late = await broughtBack(now.commit);
    assert.equal(late.status, 422);
    assert.deepEqual(late.body.refusals.map(({ name }) => name), ['refusal.design-moved']);
    assert.match(forgejo.files()['design/design.json'], /gold/);
    const again = await broughtBack((await shown()).body.now.commit);
    assert.deepEqual([again.status, again.body.saved.file], [200, 'plum.json']);
    assert.equal(saves.at(-1), 'token anna');
  });

  test('says of Konzilo\'s own design, brought back, when and by whom too, and holds a next one to it', async () => {
    const { imported, broughtBack, shown } = await running();
    await imported(TEAL);
    await broughtBack((await shown()).body.now.commit);
    const { now, before } = (await shown()).body;
    assert.deepEqual([now.standard, now.by, before.file], [true, 'Anna Admin', 'teal.zip']);
    assert.match(now.at, /^2027-03-01T/);
    await imported(PLUM, { who: 'token alva' });
    assert.equal((await broughtBack(now.commit)).body.refusals[0].name, 'refusal.design-moved');
  });

  test('says who saved a design by who pushed it, not by what the save says of itself, and takes an Admin\'s alone', async () => {
    const { imported, ask, forgejo, shown, pushed } = await running();
    await imported(TEAL);
    assert.equal((await shown('token alva')).body.now.by, 'Anna Admin', 'known here before Forgejo has recorded the push');
    pushed('anna', 'Anna A. Admin');
    assert.equal((await shown()).body.now.by, 'Anna A. Admin');
    forgejo.push({ 'design/design.json': PLUM }, { message: 'Import the design plum.zip\n\nImported by The Mayor' });
    const stands = async () => {
      const { now } = (await shown()).body;
      const design = unzip(Buffer.from(await (await ask(`${PAGE}/export`)).arrayBuffer())).get('design.json');
      return [now.file, now.by, JSON.parse(design).values['--kz-page-background-light']];
    };
    assert.deepEqual(await stands(), ['teal.zip', 'Anna A. Admin', 'teal'], 'nobody is known to have pushed the later one');
    pushed('ebba', 'Ebba Editor');
    assert.deepEqual(await stands(), ['teal.zip', 'Anna A. Admin', 'teal']);
    forgejo.push({ 'design/design.json': PLUM.replace('plum', 'gold') }, { message: 'Import the design gold.zip\n\nImported by The Mayor' });
    pushed('alva', 'Alva Admin');
    assert.deepEqual(await stands(), ['gold.zip', 'Alva Admin', 'gold']);
    // A machine account's, as the command's: the message is Konzilo's own.
    forgejo.push({ 'design/design.json': TEAL }, { message: 'Import the design teal.zip\n\nImported by Olle Operator' });
    pushed('konzilo');
    assert.equal((await shown()).body.now.by, 'Olle Operator');
  });

  test('says how far the design is on its way to visitors', async () => {
    const { imported, shown, control, forgejo } = await running();
    assert.equal((await shown()).body.build, null, 'nothing to build before a first import');
    const first = forgejo.commits()[0];
    const release = (source) => ({ name: `r-${source}`, source });
    control.writeRecord({ source: first, release: release(first), reason: null, refusals: [], unconfirmed: [] });
    const { commit } = (await imported(TEAL)).body.saved;
    assert.deepEqual((await shown()).body.build, { state: 'building' });
    const later = forgejo.push({ 'pages/a.md': 'x' });
    const file = 'design/design.json';
    control.writeRecord({ source: later, release: release(first), reason: null, refusals: [], unconfirmed: [{ file, commit }] });
    assert.deepEqual((await shown()).body.build, { state: 'unconfirmed' });
    const reason = { name: 'failure.not-built', values: {} };
    control.writeRecord({ source: later, release: release(first), reason, refusals: [], unconfirmed: [] });
    assert.deepEqual((await shown()).body.build, { state: 'failed', reason });
    const refusal = { file, name: 'refusal.not-an-admin', values: { by: 'ebba' } };
    control.writeRecord({ source: later, release: release(later), reason: null, refusals: [{ file: 'pages/a.md', name: 'x' }, refusal], unconfirmed: [] });
    assert.deepEqual((await shown()).body.build, { state: 'refused', refusals: [refusal] });
    // The refusal is of what another has pushed since, where the site is drawn in the Admin's.
    const taken = [savedMark('anna', forgejo.files()[file], new Map())];
    control.writeRecord({ source: later, release: release(later), reason: null, refusals: [refusal], unconfirmed: [], design: { taken } });
    assert.deepEqual((await shown()).body.build, { state: 'live' });
    control.writeRecord({ source: later, release: release(later), reason: null, refusals: [], unconfirmed: [] });
    assert.deepEqual((await shown()).body.build, { state: 'live' });
    control.writeRecord({ source: 'gone', release: release('gone'), reason: null, refusals: [], unconfirmed: [] });
    assert.deepEqual((await shown()).body.build, { state: 'building' }, 'a build of a history purged since says nothing of it');
  });

  test('waits with a save while a backup holds the saves, and gives up where it goes on', async () => {
    let looks = 0;
    const { imported, forgejo } = await running({ held: () => (looks += 1) < 4, sleep: async () => {} });
    assert.equal((await imported(TEAL)).status, 200);
    assert.equal(looks, 4);
    const kept = await running({ held: () => true, sleep: async () => {} });
    const answer = await kept.imported(TEAL);
    assert.deepEqual([answer.status, answer.body.refusals.map(({ name }) => name)], [422, ['refusal.design-held']]);
    assert.equal(kept.forgejo.log().length, 1);
    assert.equal(forgejo.log().length, 2);
  });

  test('says so where Forgejo does not answer, and answers no path or method it has not', async () => {
    const { ask, forgejo } = await running();
    forgejo.before(1, () => {
      throw new Error('gone');
    });
    assert.equal((await ask(`${PAGE}/import?file=a.json`, { method: 'POST', body: TEAL })).status, 502);
    assert.equal((await ask(`${PAGE}/other`)).status, 404);
    for (const [method, path, allow] of [['POST', '', 'GET'], ['GET', '/import', 'POST'], ['DELETE', '/export', 'GET'], ['GET', '/previous', 'POST']]) {
      const answer = await ask(`${PAGE}${path}`, { method });
      assert.deepEqual([path, answer.status, answer.headers.get('allow')], [path, 405, allow]);
    }
  });
});
