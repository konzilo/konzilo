// What the update timer does at a tick on a server (ADR 0013), over the ticks that follow, against
// stand-ins for the site, the update and the mail, its own notes in a real file: what it takes, whom
// it tells of what and how often, and what it leaves alone. What it chooses is
// tests/update-timer-choice.test.js's, the mails' words tests/update-mail.test.js's.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { AddressSilence } from '../src/launcher/address.js';
import { TrialFailure, UpdateFailure, UpdateRefusal } from '../src/update/refusals.js';
import { SiteHeld } from '../src/update/site-hold.js';
import { timerNotes } from '../src/update/timer-notes.js';
import { tick } from '../src/update/update-timer.js';

const FILES = 'a'.repeat(40);

// A refusal by its name, as the update gives one (src/update/refusals.js).
const refusal = (what, message) => Object.assign(new UpdateRefusal(message), { what });

// A server's site whose tick is run by at(), a moment of 2026-12-23 in the server's time, and what
// came of it: `did`, each thing asked of the site in turn; `told`, each mail the Admins got; and
// `said`, the journal's lines. `site`'s properties may change between two ticks.
function given(t, start = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-update-timer-'));
  t.after(() => {
    // Those a test let nothing be written in.
    for (const one of [folder, join(folder, 'run')]) chmodSync(one, 0o700);
    rmSync(folder, { recursive: true, force: true });
  });
  const site = { settings: {}, releases: ['1.4.2'], inUse: '1.4.2', named: '1', failures: [], files: FILES, runs: true, builtIn: true, unfinished: null, restoring: null, held: null, mail: true, post: null, update: null, answers: [], forgejo: ['anna@example.org'], later: [], units: true, node: null, whole: null, backup: null, ...start };
  const did = [];
  const told = [];
  const said = [];
  const texts = [];
  const tries = [];
  const notes = join(folder, 'update-timer.json');
  mkdirSync(join(folder, 'run'));
  const stand = {
    notes,
    spare: join(folder, 'run', 'update-timer.json'),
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
    answers: async () => site.answers,
    // As src/update/whole-again.js has them, `site.whole` the release a site left by an update is whole on.
    whole: async () => site.whole !== null,
    settle: async () => {
      if (site.whole !== null) Object.assign(site, { unfinished: null, runs: true, inUse: site.whole });
      return site.whole;
    },
    backup: () => site.backup,
    units: () => site.units,
    node: () => site.node,
    leavesArchive: () => site.left,
    removeLeftArchive: () => {
      did.push('removed what was left');
      site.left = false;
    },
    tidy: () => {
      did.push('tidied');
      site.onTidy?.();
    },
    hold: async () => {
      if (site.held) throw new SiteHeld(site.held);
      site.onHold?.();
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
    // As src/update/tell-admins.js answers.
    tell: async ({ mail, known, only = null, first = false }) => {
      const asked = site.forgejo !== null;
      if (!mail) return { addresses: site.forgejo ?? known, asked, refused: [], later: [] };
      tries.push(mail.subject);
      if (site.post) throw site.post;
      site.onTell?.();
      const addresses = only ?? site.forgejo ?? (known.length > 0 ? known : first ? ['first@example.org'] : []);
      if (addresses.length === 0) throw new Error('no Admin of the site is known to mail, since Forgejo did not say who they are: fetch failed');
      told.push(mail.subject);
      texts.push(mail.text);
      did.push(`told ${addresses.join(' ')}`);
      const later = addresses.filter((one) => site.later.includes(one));
      return { addresses, asked: asked && !only, refused: later, later };
    },
  };
  // Each tick's own, taken out of what the ones before it left; `tries`: each mail tried, sent or not.
  const at = async (clock, day = 23) => {
    tries.length = 0;
    did.length = 0;
    told.length = 0;
    said.length = 0;
    texts.length = 0;
    const [hours, minutes] = clock.split(':').map(Number);
    const status = await tick(stand, { now: new Date(2026, 11, day, hours, minutes), log: (line) => said.push(line) });
    return { status, did: [...did], told: [...told], said: said.join('\n'), text: texts.join('\n') };
  };
  // Each tick from the clock `from` on, as `at` gives it, `minutes` apart, `many` of them.
  const run = async (from, many, { minutes = 5, day = 23 } = {}) => {
    const [hours, first] = from.split(':').map(Number);
    const done = [];
    for (let one = 0; one < many; one += 1) done.push(await at(`${hours}:${first + one * minutes}`, day));
    return done;
  };
  return { folder, site, at, run, notes, tries };
}

const QUIET = { status: 0, did: ['asked'], told: [], said: '', text: '' };
const PATCH = { releases: ['1.4.3', '1.4.2'], update: '1.4.3' };
const TOOK = 'updated {"releaseOnly":true,"bound":"minor"}';

test('asks for the releases at a tick with nothing newer, and does and says nothing more', async (t) => {
  const { at, notes } = given(t);
  assert.deepEqual(await at('14:20'), QUIET);
  assert.equal(existsSync(notes), false);
});

test('removes at its next tick the archives an update that was killed left, with nothing newer to take, and leaves them while another command holds the site', async (t) => {
  const { at, site } = given(t);
  // The one that runs has archives of its own noted too.
  Object.assign(site, { left: true, held: 'konzilo update, since 14:18, holds the site' });
  assert.deepEqual((await at('14:20')).did, ['asked']);
  assert.equal(site.left, true);
  site.held = null;
  const { status, did, told } = await at('14:25');
  assert.deepEqual([status, did, told], [0, ['asked', 'held', 'removed what was left'], []]);
  assert.deepEqual(await at('14:30'), QUIET);
});

test('takes a patch, the site\'s files left as they are, and tells the Admins at the next tick, by the release it took', async (t) => {
  const { at, notes } = given(t, PATCH);
  const took = await at('14:20');
  assert.deepEqual(took.did, ['asked', 'held', TOOK, 'tidied']);
  assert.deepEqual([took.status, took.told], [0, []]);
  assert.equal(statSync(notes).mode & 0o777, 0o600, 'it names the Admins');
  const next = await at('14:25');
  assert.deepEqual(next.did, ['asked', 'held', 'told anna@example.org']);
  assert.deepEqual(next.told, ['example.org now runs Konzilo 1.4.3']);
  assert.deepEqual(await at('14:30'), QUIET);
});

test('takes a minor in the window of the server\'s settings', async (t) => {
  const { site, at } = given(t, { releases: ['1.5.0', '1.4.2'], update: '1.5.0', settings: { KONZILO_AUTO_UPDATE_WINDOW: '13:00-14:00' } });
  assert.deepEqual((await at('03:30')).did, ['asked']);
  assert.deepEqual((await at('13:05')).did, ['asked', 'held', 'updated {"releaseOnly":true,"bound":null}', 'tidied']);
  assert.equal(site.inUse, '1.5.0');
});

// The state the backup's program writes, of a destination it is at rest at and of one whose backup has
// run since the clock `since` of the same day, or none has, null.
const backingUp = (since) => {
  const [hours, minutes] = since?.split(':').map(Number) ?? [];
  return { destinations: [{ number: 1, trying: null }, { number: 2, trying: since && new Date(2026, 11, 23, hours, minutes).toISOString() }], refused: [] };
};

test('leaves an update for a later tick while a backup is under way, says so once, and counts it as no try', async (t) => {
  // Both begin at 03:00, as the levels and the window have it.
  const { site, at, run } = given(t, { releases: ['1.5.0', '1.4.2'], update: '1.5.0', backup: backingUp('3:00') });
  const [first, ...later] = await run('3:00', 5);
  assert.deepEqual([first.status, first.did, first.told], [0, ['asked'], []], 'the site is not even held');
  assert.match(first.said, /^Konzilo 1\.5\.0 is out, and waits for the backup that has been under way since [^\n]*$/);
  assert.deepEqual(later, [QUIET, QUIET, QUIET, QUIET]);
  site.backup = backingUp(null);
  const after = await at('3:25');
  assert.deepEqual([after.did, after.told], [['asked', 'held', 'updated {"releaseOnly":true,"bound":null}', 'tidied'], []]);
  // The next night's is said anew.
  Object.assign(site, { releases: ['1.6.0', '1.5.0'], update: '1.6.0', backup: backingUp('3:30') });
  assert.match((await at('3:30')).said, /Konzilo 1\.6\.0 is out, and waits for the backup/);
});

test('waits two hours at the most for a backup, so that a first one that takes a day keeps no patch out', async (t) => {
  const { run } = given(t, { ...PATCH, backup: backingUp('14:00') });
  const ticks = await run('14:00', 26);
  assert.deepEqual(ticks.flatMap(({ did }, one) => (did.includes(TOOK) ? [one * 5] : [])), [120]);
  assert.deepEqual(ticks.flatMap(({ told }) => told), ['example.org now runs Konzilo 1.4.3']);
});

test('finishes an update left half done whatever the backup does, and is held back by no state it cannot read', async (t) => {
  const half = given(t, { ...PATCH, unfinished: { ...MARK }, backup: backingUp('14:15'), update: () => {
    Object.assign(half.site, { unfinished: null, inUse: '1.4.3' });
    return { release: '1.4.3', updated: true };
  } });
  assert.ok((await half.at('14:20')).did.includes(TOOK));
  for (const backup of [null, {}, 'none', { destinations: 'none' }, { destinations: [null, {}, { trying: 'soon' }, { trying: null }] }]) {
    assert.ok((await given(t, { ...PATCH, backup }).at('14:20')).did.includes(TOOK), JSON.stringify(backup));
  }
});

test('tells what there is to tell while an update waits for a backup, and waits for one begun as the site was being held', async (t) => {
  const { site, at } = given(t, { ...PATCH, units: false, backup: backingUp('14:15') });
  assert.deepEqual((await at('14:20')).told, ['example.org: the server’s setup needs to be renewed']);
  assert.deepEqual(await at('14:25'), QUIET);
  site.backup = null;
  assert.ok((await at('14:30')).did.includes(TOOK));
  const between = given(t, { ...PATCH, onHold: () => { between.site.backup = backingUp('14:20'); } });
  const met = await between.at('14:20');
  assert.deepEqual([met.status, met.did, met.told], [0, ['asked', 'held'], []]);
  assert.match(met.said, /waits for the backup/);
});

test('tells the Admins at once why a new version failed its trial, and does not try it again', async (t) => {
  const { site, at } = given(t, { ...PATCH, update: new TrialFailure('news/12.md, which the live site shows, is refused') });
  const failed = await at('14:20');
  assert.deepEqual([failed.status, failed.told], [0, ['example.org: Konzilo 1.4.3 was not installed']]);
  assert.match(failed.said, /news\/12\.md, which the live site shows, is refused/);
  // As the update records it.
  site.failures = [{ version: '1.4.3', files: FILES, by: 'trial' }];
  assert.deepEqual(await at('14:25'), QUIET);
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
  assert.equal(failed.did.at(-1), 'told anna@example.org');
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
  const { site, at } = given(t, { ...PATCH, releases: new AddressSilence('https://example.org/releases', 'ENOTFOUND') });
  const silent = await at('14:20');
  assert.deepEqual([silent.status, silent.did, silent.told], [0, ['asked'], []]);
  assert.match(silent.said, /did not answer: ENOTFOUND/);
  assert.equal((await at('14:25')).did.length, 1);
  site.releases = PATCH.releases;
  assert.ok((await at('14:30')).did.includes(TOOK));
});

test('writes a mail that cannot be sent in the journal, goes on, and tries again at each tick, a week at the most', async (t) => {
  const { site, at, run } = given(t, { ...PATCH, update: new TrialFailure('worse'), post: new Error('smtp.example.org answered 421') });
  const unsent = await at('14:20');
  assert.equal(unsent.status, 0);
  assert.match(unsent.said, /"example\.org: Konzilo 1\.4\.3 was not installed" could not be sent.*421/);
  site.failures = [{ version: '1.4.3', files: FILES, by: 'trial' }];
  assert.match((await at('14:25')).said, /421/);
  site.post = null;
  assert.deepEqual((await at('14:30')).told, ['example.org: Konzilo 1.4.3 was not installed']);
  assert.deepEqual((await at('14:35')).told, []);
  // And one no server ever takes, given up once it is a week old and has been tried for a day's
  // worth of ticks, so that a server that was off, or whose clock was wrong, gives none up unsent.
  site.releases = ['2.0.0', '1.4.3', '1.4.2'];
  site.post = new Error('refused');
  assert.match((await at('14:40')).said, /could not be sent/);
  assert.match((await at('14:45', 31)).said, /tried again at the next tick/);
  const later = await run('15:00', 290, { day: 31 });
  assert.equal(later.filter(({ said }) => /for a week.*given up/.test(said)).length, 1);
  assert.deepEqual({ ...later.at(-1), did: ['asked'] }, QUIET);
});

test('tells in the mode tell of each release that waits, once, and takes nothing', async (t) => {
  const { site, at } = given(t, { ...PATCH, settings: { KONZILO_AUTO_UPDATE: 'tell' } });
  assert.deepEqual((await at('03:30')).told, ['example.org: Konzilo 1.4.3 is ready to install']);
  assert.deepEqual(await at('03:35'), QUIET);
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

test('leaves a site that is stopped, or being restored, alone until it runs, saying so once', async (t) => {
  for (const [state, back, words] of [[{ runs: false }, { runs: true }, /does not run/], [{ restoring: '/srv/konzilo/restore-unfinished' }, { restoring: null }, /restore/]]) {
    const { site, at } = given(t, { ...PATCH, ...state });
    const first = await at('14:20');
    assert.deepEqual([first.status, first.did, first.told], [0, ['asked'], []]);
    assert.match(first.said, words);
    assert.deepEqual(await at('14:25'), QUIET);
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
  const second = await at('08:05');
  assert.deepEqual([second.did.includes(TOOK), second.told], [true, []]);
  assert.match(second.said, /0\.7 GB left/, 'the journal has it each time');
  // A newer patch that waits is news, once.
  site.releases = ['1.4.4', ...site.releases];
  assert.deepEqual((await at('08:10')).told, ['example.org: Konzilo 1.4.4 cannot be installed yet']);
  assert.deepEqual((await at('08:15')).told, []);
  site.update = refusal('files', 'package.json was changed by hand');
  assert.equal((await at('09:00')).told.length, 1);
  // Back to the first reason, which they have been told of.
  site.update = refusal('room', 'the trial needs 2.1 GB on the disk, which has 0.8 GB left');
  assert.equal((await at('11:00')).told.length, 0);
  assert.equal((await at('11:00', 31)).told.length, 0);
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
  assert.deepEqual((await at('14:20')).did, ['asked', 'held', TOOK, 'tidied']);
  assert.deepEqual((await at('14:25')).told, ['example.org now runs Konzilo 1.4.3']);
  // A person's, which took the site's files alone, is no news of a version.
  const files = given(t, { unfinished: { ...UNFINISHED, version: '1.4.2' }, update: () => {
    files.site.unfinished = null;
    return { release: '1.4.2', updated: true };
  } });
  await files.at('14:20');
  assert.deepEqual((await files.at('14:25')).told, []);
  // One that had passed, and was stopped before its mark was gone, is news all the same.
  const passed = given(t, { releases: ['1.4.3', '1.4.2'], inUse: '1.4.3', unfinished: UNFINISHED, update: () => {
    passed.site.unfinished = null;
    return { release: '1.4.3', updated: false };
  } });
  assert.deepEqual((await passed.run('14:20', 4)).flatMap(({ told }) => told), ['example.org now runs Konzilo 1.4.3']);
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

test('tells of the version the site runs, and not that it runs as before, where a fault came once the update had passed, or before it has', async (t) => {
  const passed = given(t, { ...PATCH, update: () => {
    passed.site.inUse = '1.4.3';
    throw new Error('write EPIPE');
  } });
  assert.deepEqual((await passed.run('14:20', 3)).map(({ told }) => told), [[], ['example.org now runs Konzilo 1.4.3'], []]);
  // A fault past the switch is told of after a day, as any, but as an update that was interrupted.
  const midway = given(t, { ...PATCH, update: () => {
    midway.site.unfinished = { ...MARK };
    throw new TypeError('x is not a function');
  } });
  const told = [];
  for (let hour = 0; hour < 30; hour += 1) told.push(...(await midway.at(`${hour % 24}:00`, 23 + Math.floor(hour / 24))).told);
  assert.deepEqual(told, ['example.org: an update was interrupted']);
  // One a full disk stopped, where Docker does not even say what runs.
  const full = given(t, { ...PATCH, update: () => {
    full.site.unfinished = { ...MARK };
    Object.defineProperty(full.site, 'runs', { get() { throw new Error('docker compose ps failed (1): no daemon'); } });
    throw new UpdateFailure('the update did not finish, since the server\'s disk is full', { broughtBack: false, what: 'unfinished' });
  } });
  assert.deepEqual((await full.at('14:20')).told, ['example.org may be down: an update failed']);
});

// A site whose update failed, and whose version before does not come up again, `why` what stops it,
// as src/update/stopped-update.js throws it, its mark left where it began.
const MARK = { at: '2026-12-23T03:00:00Z', from: FILES, to: FILES, inUse: '1.4.2', version: '1.4.3' };
function downWith(t, why, start = {}) {
  const made = given(t, { ...PATCH, ...start });
  made.site.update = () => {
    Object.assign(made.site, { unfinished: { ...MARK, ...start.mark, stopped: true }, runs: false });
    throw new UpdateFailure(`Konzilo 1.4.3 did not come up, and Konzilo 1.4.2 did not come up again either: ${why()}`, { broughtBack: false, why: why() });
  };
  return made;
}
const triesIn = (ticks) => ticks.map(({ did }, at) => (did.some((one) => one.startsWith('updated')) ? at * 5 : null)).filter((one) => one !== null);

test('tells once of a site it cannot bring back, waits ever longer between its tries, and after three that end alike leaves the site to a person, saying so at each tick', async (t) => {
  const { site, at, run } = downWith(t, () => 'no space left on device');
  const ticks = await run('03:00', 24);
  assert.deepEqual(triesIn(ticks), [0, 5, 15]);
  assert.deepEqual(ticks.flatMap(({ told }) => told), ['example.org may be down: an update failed', 'example.org may be down, and the server has stopped trying']);
  for (const { said, status } of ticks.slice(4)) {
    assert.match(said, /A person has to see to it.*konzilo start/);
    assert.equal(status, 4);
  }
  // Some of it runs while the update is still unfinished, in the mode `tell` too, which finishes none.
  Object.assign(site, { runs: true, settings: { KONZILO_AUTO_UPDATE: 'tell' } });
  assert.deepEqual((await at('05:00')).told, ['example.org: Konzilo 1.4.3 is ready to install']);
  site.settings = {};
  // A person brings it back, which it tells of once, and goes on taking updates.
  Object.assign(site, { unfinished: null, runs: true, releases: ['1.4.2'] });
  assert.deepEqual((await at('05:05')).told, ['example.org runs again']);
  assert.deepEqual(await at('05:10'), QUIET);
});

test('goes on trying to bring a site back, an hour apart at the most, while what stops it is another each time', async (t) => {
  let tries = 0;
  const { run } = downWith(t, () => `it stopped at step ${'abcdefghijklmnop'[(tries += 1) % 16]}`);
  const ticks = await run('03:00', 60);
  assert.deepEqual(triesIn(ticks), [0, 5, 15, 35, 75, 135, 195, 255]);
  assert.deepEqual(ticks.flatMap(({ told }) => told), ['example.org may be down: an update failed']);
});

test('never stops a site again that answers in part, once bringing it back has failed, and tells once that a person has to see to it', async (t) => {
  const { site, run } = downWith(t, () => 'no space left on device', { answers: ['example.org'] });
  const ticks = await run('03:00', 12);
  assert.deepEqual(triesIn(ticks), [0]);
  assert.deepEqual(ticks.map(({ told }) => told).filter((told) => told.length > 0), [['example.org may be down: an update failed'], ['example.org may be down, and the server has stopped trying']]);
  assert.equal(site.inUse, '1.4.2');
  // Nor where the notes know nothing of it, as after a restart in the middle of bringing it back,
  // when it may be about to come up, so that nobody is told before the third tick it has not.
  const met = given(t, { ...PATCH, unfinished: { ...MARK, stopped: true }, answers: ['example.org'] });
  const seen = await met.run('03:00', 6);
  assert.deepEqual(triesIn(seen), []);
  assert.deepEqual(seen.map(({ told }) => told.length), [0, 0, 0, 1, 0, 0]);
});

test('tells of the site\'s files, and not of a version, where the update it could not undo was of them alone, and that the site runs again', async (t) => {
  const { site, at } = downWith(t, () => 'no space left on device', { unfinished: { ...MARK, version: '1.4.2' }, mark: { version: '1.4.2' }, releases: ['1.4.2'] });
  const failed = await at('03:00');
  assert.deepEqual(failed.told, ['example.org may be down: an update failed']);
  assert.match(failed.text, /site’s files/);
  assert.doesNotMatch(failed.text, /new version/);
  site.update = () => {
    Object.assign(site, { unfinished: null, runs: true });
    throw new UpdateFailure('runs again', { broughtBack: true });
  };
  assert.deepEqual((await at('03:05')).told, ['example.org runs again']);
});

test('sends the mail that waits on a site left half restored too, and tells once of one that a person\'s restore has left so for an hour', async (t) => {
  const { site, at, run } = downWith(t, () => 'restic: no space left on device', { post: new Error('smtp.example.org answered 421') });
  assert.match((await at('03:00')).said, /could not be sent/);
  // The restore's mark alone, as where the update's was taken away.
  Object.assign(site, { unfinished: null, restoring: '/srv/konzilo/restore-unfinished', post: null });
  const ticks = await run('03:05', 14);
  assert.deepEqual(ticks.map(({ told }) => told).filter((told) => told.length > 0), [['example.org may be down: an update failed'], ['example.org may be down: bringing it back was not finished']]);
  assert.ok(ticks.findIndex(({ told }) => told[0]?.includes('bringing it back')) >= 11, 'not while a person is at it');
  assert.deepEqual(triesIn(ticks), []);
  Object.assign(site, { restoring: null, runs: true, releases: ['1.4.2'] });
  assert.deepEqual((await at('05:00')).told, ['example.org runs again']);
});

test('keeps a mail for the next tick where Forgejo does not say who the Admins are and nobody knows, and writes to those it named last where somebody does', async (t) => {
  const { site, at } = given(t, { releases: ['2.0.0', '1.4.2'], forgejo: null });
  const silent = await at('14:20');
  assert.deepEqual(silent.told, []);
  assert.match(silent.said, /Forgejo did not say who they are.*|tried again at the next tick/);
  site.forgejo = ['berit@example.org'];
  assert.deepEqual((await at('14:25')).did.at(-1), 'told berit@example.org');
  // Another mail, while it is silent again.
  site.forgejo = null;
  site.releases = ['3.0.0', '1.4.2'];
  assert.deepEqual((await at('14:30')).did.at(-1), 'told berit@example.org');
});

test('writes to the first Admin of the settings only of a site that may be down, or once nobody else has been known for a day, and says so', async (t) => {
  const down = downWith(t, () => 'no space left on device', { forgejo: null });
  const failed = await down.at('03:00');
  assert.equal(failed.did.at(-1), 'told first@example.org');
  assert.match(failed.said, /to the first Admin of server\.env/);
  const { at } = given(t, { releases: ['2.0.0', '1.4.2'], forgejo: null });
  assert.deepEqual((await at('03:00', 23)).told, []);
  assert.deepEqual((await at('02:30', 24)).did.at(-1), 'told first@example.org');
});

test('takes updates again at once after a clock that was years ahead has been set right', async (t) => {
  const { site, at } = given(t, { ...PATCH, update: refusal('backup', 'no backup destination took the backup') });
  // A date long after December 2026, as a server's clock may have until it asks the time.
  await at('12:00', 1500);
  Object.assign(site, { update: '1.4.3' });
  assert.ok((await at('10:00', 24)).did.includes(TOOK));
});

test('counts the day an update is refused from the first refusal, whatever the reasons, and tells again after a month', async (t) => {
  const { site, at } = given(t, PATCH);
  let n = 0;
  site.update = () => {
    n += 1;
    throw n % 2 ? refusal('release', 'the images could not be pulled') : refusal('packages', 'npm could not reach its registry');
  };
  const days = [];
  for (let hour = 0; hour < 24 * 45; hour += 1) if ((await at(`${hour % 24}:00`, 1 + Math.floor(hour / 24))).told.length > 0) days.push(Math.floor(hour / 24));
  assert.equal(days.length, 2);
  assert.ok(days[0] <= 1 && days[1] >= 30, `told on the days ${days.join(' and ')}`);
});

test('tells of too little memory, which may pass by itself, only once it has lasted for a day', async (t) => {
  const { at } = given(t, { ...PATCH, update: refusal('memory', 'the trial needs 1.5 GB of memory, and 0.9 GB is free') });
  assert.deepEqual((await at('08:00', 23)).told, []);
  assert.deepEqual((await at('08:00', 24)).told, ['example.org: Konzilo 1.4.3 cannot be installed yet']);
});

test('takes an update that something held the site\'s builds from by itself once they are let go, and tells of it only once it has lasted for a day', async (t) => {
  const { site, at } = given(t, { ...PATCH, update: refusal('builds', 'the export that runs has held the site\'s builds back for 30 minutes, so nothing is updated') });
  assert.deepEqual((await at('08:00', 23)).told, []);
  assert.ok((await at('08:05', 23)).did.includes(TOOK), 'tried again');
  assert.deepEqual((await at('08:00', 24)).told, ['example.org: Konzilo 1.4.3 cannot be installed yet']);
  site.update = null;
  const { did } = await at('09:00', 24);
  assert.ok(did.includes(TOOK), did.join(', '));
});

test('sends no mail twice where its notes cannot be written to the disk, and keeps them until the server starts again', async (t) => {
  const { folder, site, at, run } = given(t, { ...PATCH, update: refusal('room', 'the trial needs 2.1 GB on the disk, which has 0.8 GB left') });
  chmodSync(folder, 0o500);
  const ticks = await run('08:00', 12);
  assert.deepEqual(ticks.flatMap(({ told }) => told), ['example.org: Konzilo 1.4.3 cannot be installed yet']);
  assert.match(ticks[0].said, /notes could not be written/);
  // Room again, where the notes are the disk's once more.
  chmodSync(folder, 0o700);
  site.update = '1.4.3';
  await at('10:00');
  assert.equal(existsSync(join(folder, 'run', 'update-timer.json')), false);
  assert.deepEqual((await at('10:05')).told, ['example.org now runs Konzilo 1.4.3']);
});

test('sends nothing where its notes can be kept nowhere, since the same mail would go out at each tick', async (t) => {
  const { folder, run } = given(t, { ...PATCH, update: refusal('room', 'the disk is full') });
  chmodSync(folder, 0o500);
  chmodSync(join(folder, 'run'), 0o500);
  const ticks = await run('08:00', 3);
  assert.deepEqual(ticks.flatMap(({ told }) => told), []);
  assert.match(ticks[0].said, /so no mail is sent/);
});

test('reads its notes again once it holds the site, so that a mail another run has sent meanwhile is not sent again', async (t) => {
  const { site, at, notes } = given(t, { ...PATCH, update: new TrialFailure('worse'), post: new Error('421') });
  await at('14:20');
  site.failures = [{ version: '1.4.3', files: FILES, by: 'trial' }];
  site.post = null;
  site.onHold = () => writeFileSync(notes, JSON.stringify({ ...JSON.parse(readFileSync(notes, 'utf8')), mails: [] }));
  assert.deepEqual((await at('14:25')).told, []);
});

test('has the mail written before the images no longer needed are removed, which takes a while', async (t) => {
  for (const update of ['1.4.3', new TrialFailure('worse'), new UpdateFailure('did not come up', { broughtBack: true })]) {
    const { site, at, notes } = given(t, { ...PATCH, update, post: new Error('421') });
    let mails;
    site.onTidy = () => ({ mails } = JSON.parse(readFileSync(notes, 'utf8')));
    await at('14:20');
    assert.equal(mails?.length, 1);
  }
  // Not after a refusal, whose release is taken again.
  const refused = given(t, { ...PATCH, update: refusal('backup', 'x') });
  assert.ok(!(await refused.at('14:20')).did.includes('tidied'));
});

test('tells once of a release address that has been silent for a week, and leaves it be for as long as it asks', async (t) => {
  const { site, at, run } = given(t, { releases: new AddressSilence('https://example.org/releases', 'it answered 503') });
  const told = [];
  for (let day = 1; day <= 9; day += 1) told.push(...(await run('00:00', 144, { minutes: 10, day })).flatMap((one) => one.told.map(() => day)));
  assert.deepEqual(told, [8]);
  site.releases = ['1.4.2'];
  await at('08:00', 10);
  // Silent again, and asked to wait: it asks nothing meanwhile, and no longer than an hour on its word.
  site.releases = new AddressSilence('https://example.org/releases', 'it answered 403', { until: new Date(2026, 11, 10, 8, 32).getTime() });
  assert.match((await at('08:05', 10)).said, /it answered 403: asking again at .*08:32|asking again/);
  assert.deepEqual((await run('08:10', 5, { day: 10 })).map(({ did }) => did.length), [0, 0, 0, 0, 0]);
  assert.deepEqual((await at('08:35', 10)).did, ['asked']);
  site.releases = new AddressSilence('https://example.org/releases', 'it answered 429', { until: new Date(2031, 0, 1).getTime() });
  await at('08:40', 10);
  assert.deepEqual([(await at('09:35', 10)).did, (await at('09:41', 10)).did], [[], ['asked']]);
});

test('takes a patch at once though a minor was refused just before', async (t) => {
  const { site, at } = given(t, { releases: ['1.5.0', '1.4.2'], update: refusal('backup', 'no backup destination took the backup') });
  await at('03:00');
  Object.assign(site, { releases: ['1.5.0', '1.4.3', '1.4.2'], update: '1.4.3' });
  assert.ok((await at('03:02')).did.includes(TOOK));
});

test('mails again, to those alone, whom the mail server put off for the moment', async (t) => {
  const { site, at } = given(t, { releases: ['2.0.0', '1.4.2'], forgejo: ['anna@example.org', 'berit@example.org'], later: ['berit@example.org'] });
  const first = await at('14:20');
  assert.equal(first.did.at(-1), 'told anna@example.org berit@example.org');
  assert.match(first.said, /put off for 1 of them, .*again at the next tick/);
  site.later = [];
  assert.equal((await at('14:25')).did.at(-1), 'told berit@example.org');
  assert.deepEqual(await at('14:30'), QUIET);
});

test('says once in the journal that it takes nothing while the site\'s files name a newer major than the site runs', async (t) => {
  const { at } = given(t, { releases: ['2.0.0', '1.4.3', '1.4.2'], named: '2' });
  const first = await at('14:20');
  assert.deepEqual([first.did, first.told], [['asked'], []]);
  assert.match(first.said, /the site's files name 2, and the site runs Konzilo 1\.4\.2.*konzilo update/);
  assert.deepEqual(await at('14:25'), QUIET);
});

test('tells once that the install line is to be run again, where the timer\'s units are older than the release in use wants', async (t) => {
  const { site, at } = given(t, { units: false });
  const told = await at('14:20');
  assert.deepEqual(told.told, ['example.org: the server’s setup needs to be renewed']);
  assert.deepEqual(await at('14:25'), QUIET);
  site.units = true;
  assert.deepEqual(await at('14:30'), QUIET);
  // A launcher's Node behind the release's is said in the journal, once for each release's.
  site.node = '24.1.0';
  const node = await at('14:35');
  assert.match(node.said, /^Konzilo's command starts on Node 24\.1\.0, and Konzilo 1\.4\.2 runs on .*: run the install line again/);
  assert.deepEqual([node.told, await at('14:40')], [[], QUIET]);
});

const mailOf = (subject, tries = 0) => ({ kind: 'kept', subject, text: 'x', language: 'en', at: new Date(2026, 11, 23, 14, 0).getTime(), tries, only: null });
const waiting = (notes) => JSON.parse(readFileSync(notes, 'utf8')).mails;

test('tries each mail once a tick, and none after the first where the mail server cannot be reached', async (t) => {
  const { site, at, notes, tries } = given(t, { ...PATCH, update: new TrialFailure('worse'), post: Object.assign(new Error('the server did not answer in time'), { unreached: true }) });
  writeFileSync(notes, JSON.stringify({ mails: ['a', 'b', 'c'].map((one) => mailOf(one)) }));
  await at('14:20');
  assert.deepEqual(tries, ['a']);
  // Its own mail waits for the next tick, and a try of the server is one of each that waited for it.
  assert.deepEqual(waiting(notes).map((one) => one.tries), [1, 1, 1, 0]);
  site.failures = [{ version: '1.4.3', files: FILES, by: 'trial' }];
  await at('14:25');
  assert.deepEqual([tries, waiting(notes).map((one) => one.tries)], [['a'], [2, 2, 2, 1]]);
  // A server that answers, but not for one mail, is asked to take the next.
  site.post = new Error('smtp.example.org answered 552 to the message');
  await at('14:30');
  assert.deepEqual(tries, ['a', 'b', 'c', 'example.org: Konzilo 1.4.3 was not installed']);
  site.post = null;
  assert.equal((await at('14:35')).told.length, 4);
  assert.deepEqual(await at('14:40'), QUIET);
});

test('sends a mail once more where the server went down as it was being sent, and not a third time', async (t) => {
  const { site, at, notes, tries } = given(t, PATCH);
  await at('14:20');
  // The process is gone in the middle of it, the notes as they are then.
  const goneAsItIsSent = async (time) => {
    let left = null;
    site.onTell = () => (left ??= readFileSync(notes, 'utf8'));
    await at(time);
    site.onTell = null;
    if (left) writeFileSync(notes, left);
    return tries.length;
  };
  assert.deepEqual([await goneAsItIsSent('14:25'), await goneAsItIsSent('14:30'), await goneAsItIsSent('14:35')], [1, 1, 0]);
  assert.deepEqual(await at('14:40'), QUIET);
  // One that was sent, or refused, is not being sent any more.
  const refused = given(t, { ...PATCH, update: '1.4.3' });
  await refused.at('14:20');
  refused.site.post = new Error('smtp.example.org answered 421');
  await refused.run('14:25', 5);
  refused.site.post = null;
  assert.deepEqual((await refused.at('14:50')).told, ['example.org now runs Konzilo 1.4.3']);
});

test('tells of a site that runs again alone, where the mails of its being down had not gone out', async (t) => {
  for (const back of [{ unfinished: null, runs: true }, { whole: '1.4.2' }]) {
    const { site, at, run } = downWith(t, () => 'no space left on device', { post: new Error('smtp.example.org answered 421') });
    await run('03:00', 6);
    Object.assign(site, back, { releases: ['1.4.2'] });
    await at('08:00');
    site.post = null;
    assert.deepEqual((await at('09:00', 26)).told, ['example.org runs again']);
    assert.deepEqual(await at('09:05', 26), QUIET);
  }
});

test('tells again each month of a site that is left to a person, or to whoever began to restore it', async (t) => {
  const days = async ({ at }) => {
    const told = [];
    for (let hour = 0; hour < 24 * 70; hour += 1) for (const subject of (await at(`${hour % 24}:00`, 1 + Math.floor(hour / 24))).told) told.push([Math.floor(hour / 24), subject]);
    return told;
  };
  const [LEFT, RESTORING] = ['example.org may be down, and the server has stopped trying', 'example.org may be down: bringing it back was not finished'];
  assert.deepEqual(await days(downWith(t, () => 'no space left on device')), [[0, 'example.org may be down: an update failed'], [0, LEFT], [30, LEFT], [60, LEFT]]);
  assert.deepEqual(await days(given(t, { restoring: '/srv/konzilo/restore-unfinished' })), [[0, RESTORING], [30, RESTORING], [60, RESTORING]]);
});

test('leaves no file behind where the disk takes nothing of its notes, and none that another account may read', async (t) => {
  const { folder } = given(t);
  const file = join(folder, 'update-timer.json');
  // A file may be made, and nothing be written in it, as on a full disk.
  const program = `const { timerNotes } = await import(${JSON.stringify(new URL('../src/update/timer-notes.js', import.meta.url))});
const kept = timerNotes({ file: ${JSON.stringify(file)} });
try { kept.write({ ...kept.read(0), admins: ['anna@example.org'] }); } catch (error) { process.exitCode = error.code === 'EFBIG' ? 7 : 1; }`;
  for (let tick = 0; tick < 3; tick += 1) assert.equal(spawnSync('sh', ['-c', 'ulimit -f 0; exec "$0" --input-type=module -e "$1"', process.execPath, program], { stdio: 'ignore' }).status, 7);
  assert.deepEqual(readdirSync(folder), ['run']);
  // Nor what a write that was stopped half way left.
  writeFileSync(`${file}.new-4711`, '{"admins":["anna@example.org"', { mode: 0o644 });
  const modes = [];
  const kept = timerNotes({ file });
  const umask = process.umask(0);
  try {
    kept.write({ ...kept.read(0), said: 'x' });
  } finally {
    process.umask(umask);
  }
  modes.push(statSync(file).mode & 0o777);
  assert.deepEqual([readdirSync(folder).sort(), modes], [['run', 'update-timer.json'], [0o600]]);
});
