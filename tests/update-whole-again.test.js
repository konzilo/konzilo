// Whether a server's site is whole though an update of it has not finished (ADR 0013), by the mark the
// update left, on a stand-in for the server: which version it may be whole on, and what ending the
// update there does. How the update timer uses it, tick by tick, is
// tests/update-timer-bring-back.test.js's.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { looksWhole, settleWhole } from '../src/update/whole-again.js';

const [FROM, TO] = ['a'.repeat(40), 'b'.repeat(40)];
const DATA = { forgejo: { version: 1 }, service: 1 };
const MARK = { at: '2026-12-23T03:00:00Z', from: FROM, to: TO, inUse: '1.4.2', version: '1.4.3', data: DATA, hosts: ['example.org'], backup: { destination: 1, snapshot: 'f'.repeat(64) }, moved: true };

// A server whose containers are all of the release `up`, over the update marked `state`, its folder at
// `head`: { server, did, end }, `did` what changed, and end() what settleWhole() gives.
function given(state, { up, head = FROM, stored = true, lost = [], since = [], ...more }) {
  const did = [];
  let mark = { ...MARK, ...state };
  const server = {
    core: '1.4.2', coreOf: (version) => version, composeFiles: () => [stored ? 'services:' : ''],
    inUse: () => '1.4.2', hosts: () => ['example.org'], answering: async () => ['example.org'], failedReleases: () => [],
    // Asked while the site runs, it may say what the version that runs has written.
    dataVersions: () => assert.fail('the data is asked while the site runs'),
    up: () => assert.fail('the whole site is started'), startBuilder: () => did.push('builder'),
    git: { head: () => head, contains: (one, at) => one === at, follow: () => did.push('follow'), unname: () => did.push('unname') },
    notUp: async (at, options) => {
      since.push([at, options.since]);
      assert.equal(options.within, 0, 'nothing is waited for');
      return at === up ? [] : [{ said: `web runs another version, ${up}`, again: false }];
    },
    trial: { lost: async () => lost },
    record: (version) => did.push(`record ${version}`), recordFailed: (version, { files }) => did.push(`failed ${version} ${files === TO}`),
    unfinishedUpdate: () => mark, unmarkUpdate: () => { mark = null; }, forget: () => did.push('forget'),
    ...more,
  };
  return { did, since, marked: () => mark !== null, looks: () => looksWhole(server), end: (options) => settleWhole(server, options) };
}

test('ends an update by a person whose version before runs again, its files back, keeps its backup and records what failed', async () => {
  const back = given({ stopped: true, unmoved: true, repository: true, backup: { file: '/srv/konzilo/updates/www.konzilo' } }, { up: '1.4.2' });
  const said = [];
  assert.equal(await back.looks(), true);
  assert.deepEqual([back.did, back.marked()], [[], true], 'looking changes nothing');
  assert.equal(await back.end({ log: (line) => said.push(line) }), '1.4.2');
  assert.deepEqual([back.did, back.marked()], [['failed 1.4.3 true', 'unname'], false]);
  assert.match(said.at(-1), /the backup taken before the update is the archive \/srv\/konzilo\/updates\/www\.konzilo$/);
  // With the backup taken in again, whole.
  assert.equal(await given({ stopped: true, failed: true, backIn: { moved: ['forgejo'], done: true } }, { up: '1.4.2' }).end(), '1.4.2');
});

test('takes the version before for whole where all that is down was down before the update, and says so, but never the new one', async () => {
  const LACKING = async () => [{ service: 'builder', said: 'builder stopped with status 1', again: true }];
  const back = given({ stopped: true, unmoved: true, down: ['builder'] }, { up: '1.4.2', notUp: LACKING });
  const said = [];
  assert.equal(await back.looks(), true);
  assert.equal(await back.end({ start: true, log: (line) => said.push(line) }), '1.4.2');
  assert.deepEqual([back.did, back.marked()], [['failed 1.4.3 true'], false]);
  assert.match(said.at(-1), /runs again: every container of it is up but for what was down before the update and still is \(builder stopped with status 1\), each host/);
  const other = given({ stopped: true, unmoved: true, down: ['preview'] }, { up: '1.4.2', notUp: LACKING });
  assert.deepEqual([await other.end(), other.marked()], [null, true]);
  const finished = given({ down: ['builder'] }, { up: '1.4.3', head: TO, notUp: LACKING });
  assert.deepEqual([await finished.end(), finished.marked()], [null, true]);
});

test('finishes one whose new version is up, the programs that read the site\'s files made since, unless it lost a post', async () => {
  const up = given({ repository: true, proven: ['news/12'] }, { up: '1.4.3', head: TO });
  assert.equal(await up.end(), '1.4.3');
  assert.deepEqual([up.did, up.since[0], up.marked()], [['record 1.4.3', 'follow', 'forget'], ['1.4.3', MARK.at], false]);
  const lost = given({ proven: ['news/12'] }, { up: '1.4.3', head: TO, lost: ['news/12 is gone'] });
  const said = [];
  assert.equal(await lost.end({ log: (line) => said.push(line) }), null);
  assert.deepEqual([lost.did, lost.marked(), said], [[], true, ['the site is not whole: news/12 is gone']]);
});

test('takes a site for whole on neither version where that would keep files, data or a release that do not go together', async () => {
  for (const [state, site] of [
    // The version before runs on the update's files, or was never stopped.
    [{ stopped: true, unmoved: true }, { up: '1.4.2', head: TO }],
    [{ unmoved: true }, { up: '1.4.2', head: TO }],
    // The new one runs though it failed, or on the files before it, or its own files are gone.
    [{ failed: true }, { up: '1.4.3', head: TO }],
    [{ stopped: true }, { up: '1.4.3' }],
    [{}, { up: '1.4.3', head: TO, stored: false }],
    // Another release has been taken since.
    [{ stopped: true, unmoved: true }, { up: '1.4.2', inUse: () => '1.4.1' }],
    // Its data was not looked at with the site stopped, or had moved, the backup not taken in whole.
    [{ stopped: true }, { up: '1.4.2' }],
    [{ stopped: true, unheld: true }, { up: '1.4.2' }],
    [{ stopped: true, unmoved: true, backIn: { moved: ['service'], done: false } }, { up: '1.4.2' }],
    // Docker says nothing.
    [{ stopped: true, unmoved: true }, { up: '1.4.2', notUp: async () => { throw new Error('docker compose config failed (1): x'); } }],
  ]) {
    const { did, marked, end } = given(state, site);
    assert.deepEqual([await end({ start: true }), did, marked()], [null, [], true], JSON.stringify([state, site]));
  }
});

test('starts the builder alone, and does not wait for it, where that is all a site lacks whose data is known to be right', async () => {
  const BUILDER = async () => [{ said: 'builder stopped with status 255', again: true }];
  const site = given({ stopped: true, unmoved: true }, { up: '1.4.2', notUp: BUILDER });
  assert.deepEqual([await site.end(), site.did], [null, []], 'not where it is only looked at');
  assert.deepEqual([await site.end({ start: true }), site.did, site.marked()], [null, ['builder'], true]);
  const unknown = given({ stopped: true }, { up: '1.4.2', notUp: BUILDER });
  assert.deepEqual([await unknown.end({ start: true }), unknown.did], [null, []]);
});
