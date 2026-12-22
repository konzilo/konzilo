// Whether people may have saved on a server's site since a moment (src/update/opened-since.js), by
// which bringing the previous version back after an update that did not finish asks before it puts a
// backup in place of what is on the site: only where its web server, through which all is saved, has
// been up since, or where that cannot be told.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { openedSince } from '../src/update/opened-since.js';

const STOPPED = '2026-12-17T12:10:00.500Z';
const NEVER = '0001-01-01T00:00:00Z';
const container = (Service, State = 'running') => ({ ID: `${Service}-1`, Service, State, ExitCode: 0, Health: '' });
// What is said of `containers`, each web server's started at `at`, and `kept` whether the volume of
// its data is there.
const said = (containers, { at = '2026-12-17T12:00:00.1Z', since = STOPPED, kept = false } = {}) => openedSince({ look: () => containers, since, startedAt: () => at, keptData: () => kept });

test('takes nothing for saved where the web server has not been up since, whatever else Docker started again by itself', () => {
  assert.equal(said([]), null);
  assert.equal(said([container('forgejo')]), null);
  assert.equal(said([container('forgejo'), container('forgejo-init', 'exited')]), null);
  assert.equal(said([container('web', 'exited'), container('forgejo')]), null);
  assert.equal(said([container('web', 'created'), container('forgejo')], { at: NEVER }), null, 'made, and never started');
});

test('says that the site runs where its web server is up, however it stands and whenever it was started', () => {
  for (const state of ['running', 'restarting', 'paused', 'removing']) assert.equal(said([container('web', state)]), 'the site runs now', state);
  assert.equal(said([{ ...container('web'), Health: 'unhealthy' }]), 'the site runs now');
});

test('says that it has run where its web server has been up since, though it is down again', () => {
  for (const state of ['exited', 'dead']) assert.equal(said([container('web', state), container('forgejo')], { at: '2026-12-17T12:10:00.600123456Z' }), 'the site has run since', state);
});

// Taking a backup in removes the web server with its data, and bringing it up makes both, so that one
// whose data is there without it was taken down by hand, as by docker compose down, after nobody
// knows what.
test('takes it for opened where its web server was taken away and its data was not', () => {
  for (const containers of [[], [container('forgejo')]]) assert.match(said(containers, { kept: true }), /^whether the site has run since cannot be told: the container of its web server has been removed$/);
});

test('takes it for opened where it cannot be told', () => {
  // A web server taken away, though the rest of the site runs.
  assert.match(said([container('forgejo'), container('editors')]), /^whether the site has run since cannot be told: its web server has no container, though editors runs$/);
  assert.match(said([container('editors'), container('visitors')]), /though editors and visitors run$/);
  // Docker that does not say when it was started, or says no moment.
  assert.match(openedSince({ look: () => [container('web', 'exited')], since: STOPPED, startedAt: () => { throw new Error('docker inspect failed (1): the daemon is gone'); }, keptData: () => false }), /^whether the site has run since cannot be told: the daemon is gone$/);
  assert.match(openedSince({ look: () => { throw new Error('docker compose failed (1): the daemon is gone'); }, since: STOPPED, startedAt: () => NEVER, keptData: () => false }), /^whether the site has run since cannot be told: the daemon is gone$/);
  assert.match(said([container('web', 'exited')], { at: '' }), /^whether the site has run since cannot be told: Docker does not say when its web server was started$/);
  // An update marked with no moment it was stopped at.
  assert.match(said([container('web', 'exited')], { since: null }), /^whether the site has run since cannot be told: the update's mark does not say when it was stopped$/);
});
