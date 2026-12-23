// What the update timer does at a tick on a server (ADR 0013), over the ticks that follow, against
// stand-ins for the site, the update and the mail, its own notes in a real file: what it takes, whom
// it tells of what and how often, and what it leaves alone. What it chooses is
// tests/update-timer-choice.test.js's, the mails' words tests/update-mail.test.js's.

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { TrialFailure, UpdateFailure, UpdateRefusal } from '../src/update/refusals.js';
import { SiteHeld } from '../src/update/site-hold.js';
import { tick } from '../src/update/update-timer.js';

const FILES = 'a'.repeat(40);

// A refusal by its name, as the update gives one (src/update/refusals.js).
const refusal = (what, message) => Object.assign(new UpdateRefusal(message), { what });

// A server's site whose tick is run by at(), a moment of 2026-12-23 in the server's time, and what
// came of it: `did`, each thing asked of the site in turn; `told`, each mail the Admins got; and
// `said`, the journal's lines. `site`'s properties may change between two ticks.
function given(t, start = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-update-timer-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const site = { settings: {}, releases: ['1.4.2'], inUse: '1.4.2', named: '1', failures: [], files: FILES, runs: true, builtIn: true, unfinished: null, restoring: null, held: null, mail: true, post: null, update: null, ...start };
  const did = [];
  const told = [];
  const said = [];
  const notes = join(folder, 'update-timer.json');
  const stand = {
    notes,
    settings: () => site.settings,
    releases: async () => {
      did.push('asked');
      if (site.releases instanceof Error) throw site.releases;
      return site.releases;
    },
    inUse: () => site.inUse,
    named: () => site.named,
    failures: () => site.failures,
    files: () => site.files,
    runs: () => site.runs,
    builtIn: () => site.builtIn,
    unfinishedUpdate: () => {
      if (site.unfinished instanceof Error) throw site.unfinished;
      return site.unfinished;
    },
    restoreUnfinished: () => site.restoring,
    hold: async () => {
      if (site.held) throw new SiteHeld(site.held);
      did.push('held');
    },
    update: async (options) => {
      did.push(`updated ${JSON.stringify(options)}`);
      const result = site.update;
      if (result instanceof Error) throw result;
      if (typeof result === 'function') return result();
      const from = site.inUse;
      site.inUse = result;
      return { from: FILES, to: FILES, release: result, updated: from !== result };
    },
    about: () => ({ language: 'en', site: 'example.org' }),
    command: (args) => ['konzilo', ...args].join(' '),
    mailServer: () => (site.mail ? {} : null),
    tell: async ({ mail, known }) => {
      if (!mail) return { addresses: ['anna@example.org'], refused: [] };
      if (site.post) throw site.post;
      told.push(mail.subject);
      did.push(`told ${known.join(' ')}`.trim());
      return { addresses: ['anna@example.org'], refused: [] };
    },
  };
  // Each tick's own, taken out of what the ones before it left.
  const at = async (clock, day = 23) => {
    did.length = 0;
    told.length = 0;
    said.length = 0;
    const [hours, minutes] = clock.split(':').map(Number);
    const status = await tick(stand, { now: new Date(2026, 11, day, hours, minutes), log: (line) => said.push(line) });
    return { status, did: [...did], told: [...told], said: said.join('\n') };
  };
  return { site, at, notes };
}

const PATCH = { releases: ['1.4.3', '1.4.2'], update: '1.4.3' };
const TOOK = 'updated {"releaseOnly":true,"bound":"minor"}';

test('asks for the releases at a tick with nothing newer, and does and says nothing more', async (t) => {
  const { at, notes } = given(t);
  assert.deepEqual(await at('14:20'), { status: 0, did: ['asked'], told: [], said: '' });
  assert.equal(existsSync(notes), false);
});

test('takes a patch, the site\'s files left as they are, and tells the Admins at the next tick, by the release it took', async (t) => {
  const { at, notes } = given(t, PATCH);
  const took = await at('14:20');
  assert.deepEqual(took.did, ['asked', 'held', TOOK]);
  assert.deepEqual([took.status, took.told], [0, []]);
  assert.equal(statSync(notes).mode & 0o777, 0o600, 'it names the Admins');
  const next = await at('14:25');
  assert.deepEqual(next.did, ['asked', 'held', 'told anna@example.org']);
  assert.deepEqual(next.told, ['example.org now runs Konzilo 1.4.3']);
  assert.deepEqual(await at('14:30'), { status: 0, did: ['asked'], told: [], said: '' });
  assert.doesNotMatch(readFileSync(notes, 'utf8'), /anna/, 'nobody\'s address is kept once they are told');
});

test('takes a minor in the window of the server\'s settings', async (t) => {
  const { site, at } = given(t, { releases: ['1.5.0', '1.4.2'], update: '1.5.0', settings: { KONZILO_AUTO_UPDATE_WINDOW: '13:00-14:00' } });
  assert.deepEqual((await at('03:30')).did, ['asked']);
  assert.deepEqual((await at('13:05')).did, ['asked', 'held', 'updated {"releaseOnly":true,"bound":null}']);
  assert.equal(site.inUse, '1.5.0');
});

test('tells the Admins at once why a new version failed its trial, and does not try it again', async (t) => {
  const { site, at } = given(t, { ...PATCH, update: new TrialFailure('news/12.md, which the live site shows, is refused') });
  const failed = await at('14:20');
  assert.deepEqual([failed.status, failed.told], [0, ['example.org: Konzilo 1.4.3 was not installed']]);
  assert.match(failed.said, /news\/12\.md, which the live site shows, is refused/);
  // As the update records it.
  site.failures = [{ version: '1.4.3', files: FILES, by: 'trial' }];
  assert.deepEqual(await at('14:25'), { status: 0, did: ['asked'], told: [], said: '' });
});

test('tells the Admins where the version before was brought back, and where it could not be, which fails the run', async (t) => {
  const back = given(t, { ...PATCH, update: new UpdateFailure('did not come up', { broughtBack: true }) });
  const { status, told } = await back.at('14:20');
  assert.deepEqual([status, told], [0, ['example.org: the update to Konzilo 1.4.3 was undone']]);
  const down = given(t, { ...PATCH, update: () => {
    down.site.runs = false;
    throw new UpdateFailure('did not come up, nor did the one before', { broughtBack: false });
  } });
  const failed = await down.at('14:20');
  assert.deepEqual([failed.status, failed.told], [4, ['example.org may be down: an update failed']]);
  assert.equal(failed.did.at(-1), 'told anna@example.org', 'to those known before, should Forgejo be down too');
});

test('goes away where a person\'s command runs on the site, saying so in the journal alone', async (t) => {
  const { site, at } = given(t, { ...PATCH, held: 'konzilo update, begun at 2026-12-23T14:18:00Z, still runs on this site' });
  const met = await at('14:20');
  assert.deepEqual([met.status, met.did, met.told], [0, ['asked'], []]);
  assert.match(met.said, /konzilo update, begun at/);
  site.held = null;
  assert.ok((await at('14:25')).did.includes(TOOK));
});

test('chooses again once it holds the site, since a person\'s update may have failed or passed meanwhile', async (t) => {
  const { site, at } = given(t, PATCH);
  Object.defineProperty(site, 'failures', { get: (() => {
    let asked = 0;
    return () => ((asked += 1) === 1 ? [] : [{ version: '1.4.3', files: FILES, by: 'trial' }]);
  })() });
  assert.deepEqual((await at('14:20')).did, ['asked', 'held']);
});

test('says in the journal where the release address does not answer, and asks again at the next tick', async (t) => {
  const { site, at } = given(t, { ...PATCH, releases: refusal('address', 'the release address does not answer: ENOTFOUND, so nothing is updated') });
  const silent = await at('14:20');
  assert.deepEqual([silent.status, silent.did, silent.told], [0, ['asked'], []]);
  assert.match(silent.said, /does not answer: ENOTFOUND/);
  assert.equal((await at('14:25')).did.length, 1);
  site.releases = PATCH.releases;
  assert.ok((await at('14:30')).did.includes(TOOK));
});

test('writes a mail that cannot be sent in the journal, goes on, and tries again at each tick, a week at the most', async (t) => {
  const { site, at } = given(t, { ...PATCH, update: new TrialFailure('worse'), post: new Error('smtp.example.org answered 421') });
  const unsent = await at('14:20');
  assert.equal(unsent.status, 0);
  assert.match(unsent.said, /"example\.org: Konzilo 1\.4\.3 was not installed" could not be sent.*421/);
  site.failures = [{ version: '1.4.3', files: FILES, by: 'trial' }];
  assert.match((await at('14:25')).said, /421/);
  site.post = null;
  assert.deepEqual((await at('14:30')).told, ['example.org: Konzilo 1.4.3 was not installed']);
  assert.deepEqual((await at('14:35')).told, []);
  // And one no server ever takes.
  site.releases = ['2.0.0', '1.4.3', '1.4.2'];
  site.post = new Error('refused');
  assert.match((await at('14:40')).said, /could not be sent/);
  assert.match((await at('14:45', 30)).said, /for a week.*given up/);
  assert.equal((await at('14:50', 30)).said, '');
});

test('tells in the mode tell of each release that waits, once, and takes nothing', async (t) => {
  const { site, at } = given(t, { ...PATCH, settings: { KONZILO_AUTO_UPDATE: 'tell' } });
  assert.deepEqual((await at('03:30')).told, ['example.org: Konzilo 1.4.3 is ready to install']);
  assert.deepEqual(await at('03:35'), { status: 0, did: ['asked'], told: [], said: '' });
  site.releases = ['1.5.0', ...site.releases];
  assert.deepEqual((await at('03:40')).told, ['example.org: Konzilo 1.5.0 is ready to install']);
  assert.equal(site.inUse, '1.4.2');
});

test('tells once of a new major, naming the owner\'s command only where the site has the built-in design', async (t) => {
  for (const builtIn of [true, false]) {
    const { at } = given(t, { releases: ['2.0.0', '1.4.2'], builtIn });
    const first = await at('03:30');
    assert.deepEqual([first.told, first.did.some((one) => one.startsWith('updated'))], [['example.org: Konzilo 2 is out, a new major version'], false]);
    assert.match(first.said, builtIn ? /konzilo update --major 2/ : /developer/);
    assert.deepEqual((await at('03:35')).told, []);
  }
});

test('asks nothing and takes nothing in the mode off, and where a setting is one it does not know', async (t) => {
  const off = await given(t, { ...PATCH, settings: { KONZILO_AUTO_UPDATE: 'off' } }).at('14:20');
  assert.deepEqual([off.status, off.did, off.told], [0, [], []]);
  const wrong = await given(t, { ...PATCH, settings: { KONZILO_AUTO_UPDATE: 'yes' } }).at('14:20');
  assert.deepEqual([wrong.status, wrong.did], [1, []]);
  assert.match(wrong.said, /KONZILO_AUTO_UPDATE in server\.env is "yes"/);
});

test('leaves a site that is stopped, or half restored, alone until it runs, saying so once', async (t) => {
  for (const [state, back, words] of [[{ runs: false }, { runs: true }, /does not run/], [{ restoring: '/srv/konzilo/restore-unfinished' }, { restoring: null }, /restore/]]) {
    const { site, at } = given(t, { ...PATCH, ...state });
    const first = await at('14:20');
    assert.deepEqual([first.status, first.did, first.told], [0, ['asked'], []]);
    assert.match(first.said, words);
    assert.deepEqual(await at('14:25'), { status: 0, did: ['asked'], told: [], said: '' });
    Object.assign(site, back);
    assert.ok((await at('14:30')).did.includes(TOOK));
    // Said anew where it is stopped again.
    Object.assign(site, state, { releases: ['1.4.4', '1.4.3'], update: '1.4.4' });
    assert.match((await at('14:40')).said, words);
  }
});

test('tells once while what only a person can put right stands in the way, and again where the reason is another', async (t) => {
  const { site, at } = given(t, { ...PATCH, update: refusal('room', 'the trial needs 2.1 GB on the disk, which has 0.8 GB left') });
  const first = await at('08:00');
  assert.deepEqual([first.status, first.told], [0, ['example.org: Konzilo 1.4.3 cannot be installed yet']]);
  assert.match(first.said, /2\.1 GB on the disk/);
  site.update = refusal('room', 'the trial needs 2.1 GB on the disk, which has 0.7 GB left');
  site.releases = ['1.4.4', ...site.releases];
  const second = await at('08:05');
  assert.deepEqual([second.did.includes(TOOK), second.told], [true, []]);
  assert.match(second.said, /0\.7 GB left/, 'the journal has it each time');
  site.update = refusal('files', 'package.json was changed by hand');
  assert.equal((await at('09:00')).told.length, 1);
  // Back to the first reason, which they have been told of.
  site.update = refusal('room', 'the trial needs 2.1 GB on the disk, which has 0.8 GB left');
  assert.equal((await at('11:00')).told.length, 0);
  // Put right, and wrong again another time: news again.
  site.update = '1.4.4';
  await at('13:00');
  Object.assign(site, { releases: ['1.4.5', '1.4.4'], update: refusal('room', 'the trial needs 2.1 GB on the disk, which has 0.8 GB left') });
  assert.deepEqual((await at('15:00')).told, ['example.org now runs Konzilo 1.4.4', 'example.org: Konzilo 1.4.5 cannot be installed yet']);
});

test('tries again ever more seldom, an hour apart at the most, where an update is refused for what may pass by itself, and tells once it has for a day', async (t) => {
  const { at } = given(t, { ...PATCH, update: refusal('packages', 'npm could not reach its registry') });
  const tried = [];
  const told = [];
  for (let minute = 0; minute < 25 * 60; minute += 5) {
    const done = await at(`${Math.floor(minute / 60) % 24}:${minute % 60}`, 23 + Math.floor(minute / 1440));
    if (done.did.some((one) => one.startsWith('updated'))) tried.push(minute);
    if (done.told.length > 0) told.push(minute);
  }
  assert.deepEqual(tried.slice(0, 7), [0, 5, 15, 35, 75, 135, 195]);
  assert.equal(told.length, 1);
  assert.ok(told[0] >= 23 * 60 && told[0] <= 24 * 60 + 5, `told after ${told[0]} minutes`);
});

test('tells once of a trial that has ended three times running with no clear cause, however its words change, and goes on trying', async (t) => {
  const { site, at } = given(t, PATCH);
  const ends = async (what, words, time) => {
    site.update = refusal(what, words);
    const { did, told } = await at(time);
    assert.ok(did.includes(TOOK), `tried at ${time}`);
    return told;
  };
  assert.deepEqual(await ends('trial', 'the trial build ended with 1: Error response from daemon', '08:00'), []);
  assert.deepEqual(await ends('trial', 'the trial build ended with 143', '08:05'), []);
  // Another reason between them, so that the three are not running.
  assert.deepEqual(await ends('packages', 'npm could not reach its registry', '08:15'), []);
  assert.deepEqual(await ends('trial', 'the trial build ended with 1', '09:15'), []);
  assert.deepEqual(await ends('trial', 'the trial build ended with 1', '10:15'), []);
  assert.deepEqual(await ends('trial', 'the trial build ended with 2: no answer', '11:15'), ['example.org: Konzilo 1.4.3 cannot be installed yet']);
  for (const time of ['12:15', '13:15', '14:15', '15:15']) assert.deepEqual(await ends('trial', 'the trial build ended with 1', time), []);
});

test('tries at each night\'s window a minor that was refused in the one before, and counts the days of it', async (t) => {
  const { at } = given(t, { releases: ['1.5.0', '1.4.2'], update: refusal('backup', 'no backup destination took the backup') });
  assert.deepEqual((await at('03:00', 23)).told, []);
  assert.deepEqual((await at('14:00', 23)).did, ['asked']);
  assert.deepEqual((await at('03:00', 24)).told, ['example.org: Konzilo 1.5.0 cannot be installed yet']);
});

test('finishes an update that was stopped before anything else, though the site is down by it, and tells what came of it', async (t) => {
  const UNFINISHED = { from: FILES, to: FILES, inUse: '1.4.2', version: '1.4.3' };
  const { site, at } = given(t, { runs: false, unfinished: UNFINISHED, update: () => {
    Object.assign(site, { unfinished: null, runs: true, inUse: '1.4.3' });
    return { release: '1.4.3', updated: true };
  } });
  assert.deepEqual((await at('14:20')).did, ['asked', 'held', 'updated {"releaseOnly":true,"bound":"minor"}']);
  assert.deepEqual((await at('14:25')).told, ['example.org now runs Konzilo 1.4.3']);
  // A person's, which took the site's files alone, is no news of a version.
  const files = given(t, { unfinished: { ...UNFINISHED, version: '1.4.2' }, update: () => {
    files.site.unfinished = null;
    return { release: '1.4.2', updated: true };
  } });
  await files.at('14:20');
  assert.deepEqual((await files.at('14:25')).told, []);
});

test('tells once of an interrupted update that only a person can settle, a mark it cannot read among them', async (t) => {
  const UNFINISHED = { from: FILES, to: FILES, inUse: '1.4.2', version: '1.4.3' };
  for (const start of [{ unfinished: UNFINISHED, update: refusal('unfinished', 'the backup would take the place of what was saved since') }, { unfinished: new Error('the mark cannot be read') }]) {
    const { at } = given(t, start);
    const first = await at('14:20');
    assert.deepEqual(first.told, ['example.org: an update was interrupted']);
    const later = await at('16:20');
    assert.deepEqual(later.told, []);
    assert.match(later.said, /the backup would take|cannot be read/);
  }
});

test('takes updates all the same on a server that sends no mail, and keeps none to send', async (t) => {
  const { at, notes } = given(t, { ...PATCH, mail: false });
  const took = await at('14:20');
  assert.ok(took.did.includes(TOOK));
  assert.match(took.said, /sends no mail/);
  assert.equal(existsSync(notes), false);
});

test('goes on where its notes cannot be read, as after a fault of the disk', async (t) => {
  const { at, notes } = given(t, PATCH);
  writeFileSync(notes, '{"told":');
  assert.ok((await at('14:20')).did.includes(TOOK));
});

test('says a fault of its own with where it happened, tries again later, and fails the run', async (t) => {
  const { at } = given(t, { ...PATCH, update: new TypeError('x is not a function') });
  const broke = await at('14:20');
  assert.equal(broke.status, 1);
  assert.match(broke.said, /TypeError: x is not a function\n\s+at /);
  assert.deepEqual(broke.told, []);
});
