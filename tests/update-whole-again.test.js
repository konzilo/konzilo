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
    inUse: () => '1.4.2', hosts: () => ['example.org'], answering: async () => ['example.org'], dataVersions: () => DATA, failedReleases: () => [],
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
  const back = given({ stopped: true, repository: true }, { up: '1.4.2' });
  assert.equal(await back.looks(), true);
  assert.deepEqual([back.did, back.marked()], [[], true], 'looking changes nothing');
  assert.equal(await back.end(), '1.4.2');
  assert.deepEqual([back.did, back.marked()], [['failed 1.4.3 true', 'unname'], false]);
  // With the backup taken in again, whole.
  assert.equal(await given({ stopped: true, failed: true, backIn: { moved: ['forgejo'], done: true } }, { up: '1.4.2' }).end(), '1.4.2');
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
    [{ stopped: true }, { up: '1.4.2', head: TO }],
    [{}, { up: '1.4.2', head: TO }],
    // The new one runs though it failed, or on the files before it, or its own files are gone.
    [{ failed: true }, { up: '1.4.3', head: TO }],
    [{ stopped: true }, { up: '1.4.3' }],
    [{}, { up: '1.4.3', head: TO, stored: false }],
    // Another release has been taken since.
    [{ stopped: true }, { up: '1.4.2', inUse: () => '1.4.1' }],
    [{ stopped: true }, { up: '1.4.2', dataVersions: () => ({ ...DATA, service: 2 }) }],
    [{ stopped: true }, { up: '1.4.2', dataVersions: () => { throw new Error('docker compose run failed (1): no space left on device'); } }],
    // Docker says nothing.
    [{ stopped: true }, { up: '1.4.2', notUp: async () => { throw new Error('docker compose config failed (1): x'); } }],
  ]) {
    const { did, marked, end } = given(state, site);
    assert.deepEqual([await end({ start: true }), did, marked()], [null, [], true], JSON.stringify([state, site]));
  }
});
