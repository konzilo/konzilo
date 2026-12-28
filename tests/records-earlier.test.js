// What this version writes of how a site stands, as the version before reads it where an update is
// undone, or has yet to be made (ADR 0013): the last build's record, by each reason there is for a
// refusal, a warning or a failure, on the *Publishing* page, in the editor's lists and in the mail of
// an update that failed its trial; how each backup destination stands; and the small pictures of
// originals. The version before is the last release's own code (lib/last-release.js), which has not
// every name this version writes, and each reason is held to this version's words for it, in both
// languages. So a reason added to the catalogues is held to them too, with nothing to add here.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, describe, test } from 'node:test';

import sharp from 'sharp';

import { CATALOGUES, INTERFACE_LANGUAGES } from '../src/catalogues.js';
import { backupDestinations } from '../src/backup/destinations.js';
import { backupProgram } from '../src/backup/program.js';
import { ResticFailure } from '../src/backup/restic.js';
import { REASON, reasonWords } from '../src/backup/reasons.js';
import { buildControl } from '../src/build/record.js';
import { failure, named, say } from '../src/intake/words.js';
import { carryingWords, PARTS, placeholdersIn, reasonIn } from '../src/refusals.js';
import { thumbnails } from '../src/service/thumbnails.js';
import { lastRelease } from './lib/last-release.js';
import { aReact, find, textOf } from './lib/react.js';

const ID = 'aaaaaaaaaaaa';
const FILE = `articles/${ID}.md`;
const POST = { id: ID, type: 'article', title: 'A post' };
const ADDRESS = { path: '2.1', name: 'list' };

let folder;
let earlier;
let count = 0;
before(() => {
  folder = mkdtempSync(join(tmpdir(), `konzilo-records-earlier-${process.pid}-`));
  earlier = lastRelease(join(folder, 'earlier'));
});
after(() => rmSync(folder, { recursive: true, force: true }));
const newFolder = () => {
  const made = join(folder, String(count += 1));
  mkdirSync(made);
  return made;
};

const waits = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout, fetch: globalThis.fetch };
afterEach(() => {
  Object.assign(globalThis, waits);
  delete globalThis.__SVELTIA_CMS_REACT__;
});

// Each text of the catalogues by its name in the area `area`, but one that is a part of another's, with
// a value for each it takes.
const isPart = (name) => PARTS.some((part) => name.endsWith(`.${part}`) && Object.hasOwn(CATALOGUES.en, name.slice(0, -part.length - 1)));
const filled = (name) => say(name, Object.fromEntries(placeholdersIn(CATALOGUES.en[name]).map((key) => [key, `the ${key}`])));
const reasonsOf = (area) => Object.keys(CATALOGUES.en).filter((name) => name.startsWith(`${area}.`) && !isPart(name)).map(filled);
const refusals = [
  ...reasonsOf('refusal'),
  // What a reason says by a text of its own among its values.
  ...reasonsOf('about').map((what) => say('refusal.svg', { what })),
  say('refusal.svg', { what: { and: [say('about.quoted', { value: 'one' }), say('about.svg-script'), { number: 5000 }] } }),
];
const warnings = reasonsOf('warning');
const failures = reasonsOf('failure').map(({ name, values }) => failure(name, values));

// The record a build of this version leaves, as the version before reads it from the same folder.
async function left(record) {
  const control = newFolder();
  buildControl(control).writeRecord({ source: 'c0ffee', at: '2026-12-28T08:00:00Z', outcome: 'failed', reason: null, next: null, release: null, posts: {}, refusals: [], warnings: [], unconfirmed: [], ...record });
  const { buildControl: controlBefore } = await earlier('src/build/record.js');
  return controlBefore(control);
}

describe('the last build\'s record, as the version before reads it', () => {
  // The *Publishing* page of the version before, as its service answers an Admin of `control`, in `language`.
  async function publishing(control, language) {
    const { editorsService } = await earlier('src/service/editors.js');
    const { publishingPage } = await earlier('src/cms/publishing/view.js');
    const { useInterfaceLanguage } = await earlier('src/cms/interface-language.js');
    const answerOf = (body) => ({ ok: true, status: 200, json: async () => body });
    const get = async (url) => {
      const { pathname } = new URL(url);
      if (pathname.endsWith('/user')) return answerOf({ login: 'anna', full_name: 'Anna Admin', is_admin: false });
      if (pathname.endsWith('/git/trees/main')) return answerOf({ tree: Object.keys(control.record().posts).map((path) => ({ path, type: 'blob', sha: 'v1' })), truncated: false });
      if (pathname.endsWith('/repos/org/source')) return answerOf({ permissions: { push: true, pull: true } });
      if (pathname.endsWith('/orgs/org/teams')) return answerOf([{ id: 1, name: 'admins' }]);
      if (pathname.endsWith('/teams/1/members')) return answerOf([{ login: 'anna' }]);
      throw new Error(`nothing to say of ${pathname}`);
    };
    const service = editorsService({ forgejo: 'http://forgejo', repository: 'org/source', token: 'read-token', rolesToken: 'roles-token', control, get, warn: (said) => assert.fail(said) });
    const server = createServer((incoming, outgoing) => service.request(incoming, outgoing));
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    try {
      const answer = await (await waits.fetch(`http://127.0.0.1:${server.address().port}/_konzilo/status`, { headers: { authorization: 'token anna' } })).json();
      const { react, draw } = aReact();
      globalThis.__SVELTIA_CMS_REACT__ = react;
      globalThis.fetch = async () => answerOf(answer);
      Object.assign(globalThis, { setTimeout: () => null, clearTimeout: () => {} });
      useInterfaceLanguage(language);
      return textOf(await draw(publishingPage({ site: 'https://www.example.com', collectionOf: (name) => name, credential: () => 'token anna' })));
    } finally {
      Object.assign(globalThis, waits);
      server.closeAllConnections();
      await new Promise((go) => server.close(go));
    }
  }
  const says = (page, language, reasons) => {
    for (const reason of reasons) assert.ok(page.includes(reasonIn(language, reason)), `${language} ${reason.name}: ${reasonIn(language, reason)}`);
  };

  test('says on the Publishing page why each post and file is refused, or would be, and is warned of, in this version\'s words', async () => {
    const of = (list, about) => list.map((reason) => named({ ...about, reason }));
    const posts = {
      [FILE]: { ...POST, state: 'refused', version: 'v1', shown: false, refusals: of(refusals, { post: POST, file: FILE, block: ADDRESS }), warnings: [] },
      'articles/bbbbbbbbbbbb.md': { ...POST, state: 'live', version: 'v1', shown: true, address: '/b/', refusals: [], warnings: of(warnings, { post: POST, file: FILE }) },
      'articles/cccccccccccc.md': { ...POST, state: 'waiting', version: 'v1', shown: false, at: '2027-01-01T08:00:00Z', refusals: [], warnings: [], foreseen: of(refusals, { post: POST, file: FILE, foreseen: true, at: '2027-01-01T08:00:00Z' }) },
    };
    const held = { 'articles/bbbbbbbbbbbb.md': 'v1' };
    const ofPosts = await left({ posts, release: { source: 'c0ffee', held } });
    const ofFiles = await left({ refusals: of(refusals, { file: 'settings.json' }), warnings: of(warnings, { file: 'redirects.json' }) });
    for (const language of INTERFACE_LANGUAGES) {
      says(await publishing(ofPosts, language), language, [...refusals, ...warnings]);
      says(await publishing(ofFiles, language), language, [...refusals, ...warnings]);
    }
  });

  test('says on the Publishing page why no release could be made', async () => {
    for (const reason of failures) {
      const control = await left({ reason });
      for (const language of INTERFACE_LANGUAGES) says(await publishing(control, language), language, [reason]);
    }
  });

  test('says each in the editor\'s lists and on the Design page, by what it is about, as this version does', async () => {
    const { fileRefusalShown, reasonShown, refusalShown } = await earlier('src/cms/refusals.js');
    const { useInterfaceLanguage } = await earlier('src/cms/interface-language.js');
    const now = { ...await import('../src/cms/refusals.js'), ...await import('../src/cms/interface-language.js') };
    const written = [...refusals, ...warnings].map((reason) => named({ post: POST, file: FILE, block: ADDRESS, reason }));
    const read = (await left({ refusals: written })).record().refusals;
    try {
      for (const language of INTERFACE_LANGUAGES) {
        useInterfaceLanguage(language);
        now.useInterfaceLanguage(language);
        for (const [at, one] of read.entries()) {
          assert.equal(reasonShown(one), now.reasonShown(written[at]));
          assert.equal(refusalShown(one), now.refusalShown(written[at]));
          assert.equal(fileRefusalShown(one), now.fileRefusalShown(written[at]));
        }
      }
    } finally {
      now.useInterfaceLanguage('en');
    }
  });

  test('says each in the mail of an update that failed its trial, which the version before sends', async () => {
    const { updateMail } = await earlier('src/update/timer-mail.js');
    // What the trial of this version answers, a line of JSON (bin/konzilo-trial.js).
    const answered = (worse) => JSON.parse(JSON.stringify(worse, carryingWords));
    const mail = (language, worse) => updateMail('failed', { language, site: 'example.org', from: '1.4.2', version: '1.4.3', worse: answered(worse), commands: { update: 'konzilo update', major: '', start: '', log: '' } }).text;
    for (const language of INTERFACE_LANGUAGES) {
      for (const reason of [...refusals, ...warnings]) says(mail(language, [{ post: { file: FILE, title: 'A post', address: '/a/' }, refusals: [named({ post: POST, file: FILE, reason })] }]), language, [reason]);
      for (const reason of failures) says(mail(language, [{ reason }]), language, [reason]);
    }
  });
});

describe('how the site\'s backup stands, as the version before reads it', () => {
  const PLACES = { KONZILO_BACKUP_1: 'sftp:b@example.org:/a', KONZILO_BACKUP_2: 's3:s3.example.com/b', KONZILO_BACKUP_3: 'sftp:c@example.org:/c' };
  const WRONG = { key: '4f3a21bc'.repeat(8), created: Date.parse('2026-12-01T08:00:00Z') };
  // restic for a destination, in memory, which each version's program asks as its own; `fails`: with what
  // it fails.
  const standIn = ({ fails = null, keys = [] } = {}) => {
    const snapshots = [];
    let onKeys = () => {};
    const look = async () => {
      if (fails) throw fails;
      for (const told of keys.splice(0)) onKeys(told);
      return 'opened';
    };
    return {
      told: (given) => { onKeys = given?.onKeys ?? onKeys; },
      snapshots: async () => snapshots,
      look,
      ready: look,
      async send(_, { time }) {
        snapshots.push({ id: `s${snapshots.length}`, time: new Date(time).toISOString() });
        return { snapshot: snapshots.at(-1).id, added: 1 };
      },
      forget: async () => {},
      notePurge: async () => {},
      forgetPurges: async () => {},
    };
  };
  // A version's program over the destinations, from `at`, for as many rounds; gives { states, said }.
  async function ran(program, { restic, at, rounds, recall = () => null }) {
    const { destinations } = backupDestinations({ KONZILO_BACKUP_KEY_FILE: '/run/secrets/backup-key', ...PLACES });
    const clock = { now: Date.parse(at) };
    const states = [];
    const said = [];
    let more = rounds;
    await program({
      destinations,
      timeZone: 'UTC',
      archive: async () => ({ file: '/a.tar', at: new Date(clock.now), done: () => {} }),
      resticFor: ({ number }, given) => {
        restic[number].told(given);
        return restic[number];
      },
      handedOver: newFolder(),
      writeState: (state) => states.push(JSON.parse(JSON.stringify(state))),
      recall,
      now: () => new Date(clock.now),
      sleep: async (ms) => { clock.now += ms; },
      going: () => (more -= 1) >= 0,
      log: (line) => said.push(line),
      warn: (line) => said.push(line),
    }).run();
    return { states, said };
  }

  test('says of each destination that failed, for a reason only this version has too, that it did, and backs up to it again', async () => {
    const says = 'nothing there was changed';
    const { states } = await ran(backupProgram, {
      restic: { 1: standIn({ fails: new ResticFailure(REASON.damaged, says) }), 2: standIn({ fails: new ResticFailure(REASON.foreign, says) }), 3: standIn({ keys: [{ ...WRONG, lost: 'b2c3d4e5' }, { ...WRONG, removed: true }] }) },
      at: '2026-12-17T02:58:00Z',
      rounds: 10,
    });
    const state = states.at(-1);
    assert.deepEqual(state.destinations.map(({ failing, mended }) => [failing?.reason ?? null, mended !== null]), [[REASON.damaged, false], [REASON.foreign, false], [null, true]]);

    const { backupShown } = await earlier('src/service/backup-shown.js');
    const { backupReasonShown } = await earlier('src/cms/publishing/backup.js');
    const { failingChecks } = await earlier('src/service/status-address.js');
    (await earlier('src/cms/interface-language.js')).useInterfaceLanguage('en');
    const shown = backupShown(state);
    assert.deepEqual([shown.none, shown.refused, shown.failing.map(({ destination }) => destination)], [false, [], [PLACES.KONZILO_BACKUP_1, PLACES.KONZILO_BACKUP_2]]);
    // One the version before has no words for is said to be in the backup's log.
    for (const { reason } of shown.failing) assert.ok([reasonWords(reason), 'backup.reasonOther'].some((name) => backupReasonShown(reason) === CATALOGUES.en[name]), backupReasonShown(reason));
    const builds = { asked: null, building: null, held: null, started: null, limit: 600_000, last: null, released: true };
    assert.ok(failingChecks({ now: Date.parse(state.at), builds, programs: {}, backup: state }).includes('backup-failed'), 'a monitor is told');

    const { backupProgram: programBefore } = await earlier('src/backup/program.js');
    const again = await ran(programBefore, { restic: { 1: standIn(), 2: standIn(), 3: standIn() }, at: '2026-12-18T02:58:00Z', rounds: 10, recall: () => state });
    assert.equal(again.said.filter((line) => line.includes(says)).length, 2, 'its log says why, as the page says that it does');
    assert.deepEqual(again.states[0].destinations.map(({ failing, last }) => [failing?.reason ?? null, last?.at ?? null]), state.destinations.map(({ failing, last }) => [failing?.reason ?? null, last?.at ?? null]));
    assert.ok(again.states.at(-1).destinations.every(({ failing, last }) => failing === null && last !== null), 'and none has failed once a backup there succeeds');
  });
});

describe('the small pictures of originals, as the version before finds them', () => {
  test('are shown as this version kept them, and one it found too large is tried anew', async () => {
    const photo = await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#336699' } }).jpeg().toBuffer();
    const originals = { 'photo.jpg': { sha: 'a1', bytes: photo }, 'drawing.svg': { sha: 'a2', bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>') }, 'heavy.png': { sha: 'a3', bytes: await sharp({ create: { width: 9000, height: 9000, channels: 3, background: '#336699' } }).png({ progressive: true }).toBuffer() } };
    const at = newFolder();
    const over = (make, { fetched = [], ...more } = {}) => make({
      forgejo: 'http://forgejo',
      repository: 'org/source',
      token: 'a-token',
      folder: at,
      ...more,
      get: async (url) => {
        const [, kind, name] = /\/(contents|media)\/media\/([^?]+)/.exec(url);
        if (kind === 'contents') return Response.json({ name, sha: originals[name].sha, type: 'file' });
        fetched.push(name);
        return new Response(originals[name].bytes);
      },
    });
    const now = over(thumbnails);
    // The last release answers with the picture's bytes, up to 0.45.0, or with what reads them, as this
    // version does, which is itself the last release once it is tagged.
    const read = async ({ bytes, read: stream }) => bytes ?? Buffer.concat(await stream().toArray());
    const pictures = { 'photo.jpg': await read(await now.of('photo.jpg')), 'drawing.svg': await read(await now.of('drawing.svg')) };
    assert.equal((await over(thumbnails, { limits: { memory: 200 } }).of('heavy.png')).status, 413);
    // This version has the last release's number until it is released, and by it a release knows its own mark.
    const mark = join(at, 'a3.too-large');
    assert.ok(readFileSync(mark, 'utf8').length > 0);
    writeFileSync(mark, 'the next release');
    // One the version before opens at a fraction of the memory, so that the test does.
    originals['heavy.png'].bytes = photo;

    const { thumbnails: before } = await earlier('src/service/thumbnails.js');
    const fetched = [];
    const theirs = over(before, { fetched });
    for (const [name, bytes] of Object.entries(pictures)) assert.deepEqual(await read(await theirs.of(name)), bytes, name);
    assert.deepEqual(fetched, [], 'none is made again');
    assert.equal((await theirs.of('heavy.png')).status, 200);
    assert.deepEqual(fetched, ['heavy.png']);
    theirs.forget();
    assert.deepEqual(readdirSync(at), [], 'and all go with a purge');
  });
});
