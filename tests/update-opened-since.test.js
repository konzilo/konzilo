// Whether people may have saved on a server's site since the new version of an update was stopped
// (src/update/opened-since.js), by which bringing the previous version back after an update that did
// not finish asks before it puts a backup in place of what is on the site: only where its web
// server, through which people save, has been up since, or where that cannot be told.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { dockerOf } from '../src/archive/compose-project.js';
import { openedSince, webStopped } from '../src/update/opened-since.js';

const BEFORE = '2026-12-17T12:00:00.1Z';
const NEVER = '0001-01-01T00:00:00Z';
const container = (Service, State = 'running', more = {}) => ({ ID: `${Service}-1`, Service, State, ExitCode: 0, Health: '', StartedAt: BEFORE, ...more });
const startedAt = ({ StartedAt }) => StartedAt;
// The web server as it was once the site was stopped.
const STOPPED = [{ id: 'web-1', startedAt: BEFORE }];
// What is said of `containers`, where the web server stood as `stopped`, and `kept` whether the
// volume of its data is there.
const asked = (containers, { stopped = STOPPED, kept = false } = {}) => openedSince({ look: () => containers, stopped, startedAt, keptData: () => kept });
// Whether that is told, and why.
const RUNS = { told: true, why: 'it runs now' };
const HAS_RUN = { told: true, why: 'it has run since the new version was stopped' };
const untold = (why) => ({ told: false, why });
const MADE_ANEW = untold('the container of its web server has been made anew');
const REMOVED = untold('the container of its web server has been removed');

test('marks each container of the web server once the site is stopped, by its ID and when Docker last started it, but one that is up all the same', () => {
  const marked = (containers) => webStopped({ look: () => containers, startedAt });
  assert.deepEqual(marked([container('web', 'exited'), container('forgejo', 'exited')]), STOPPED);
  assert.deepEqual(marked([container('web', 'created', { StartedAt: NEVER })]), [{ id: 'web-1', startedAt: NEVER }]);
  assert.deepEqual(marked([container('web'), container('forgejo', 'exited')]), []);
  assert.deepEqual(marked([]), []);
});

test('takes nothing for saved where the web server has not been up since, whatever else Docker started again by itself', () => {
  assert.equal(asked([]), null);
  assert.equal(asked([container('forgejo')]), null);
  assert.equal(asked([container('forgejo'), container('forgejo-init', 'exited')]), null);
  assert.equal(asked([container('forgejo-secrets'), container('forgejo-init', 'exited')]), null);
  assert.equal(asked([container('web', 'exited'), container('forgejo')]), null);
  assert.equal(asked([container('web', 'created', { StartedAt: NEVER }), container('forgejo')], { stopped: [{ id: 'web-1', startedAt: NEVER }] }), null, 'there at the stop, and never started');
});

test('says that the site runs where its web server is up, however it stands and whenever it was started', () => {
  for (const state of ['running', 'restarting', 'paused', 'removing']) assert.deepEqual(asked([container('web', state)]), RUNS, state);
  assert.deepEqual(asked([container('web', 'running', { Health: 'unhealthy' })]), RUNS);
});

test('says that it has run where its web server has been started since, though it is down again, whatever the clock said', () => {
  for (const state of ['exited', 'dead']) for (const StartedAt of ['2026-12-17T12:10:00.600123456Z', '2026-12-17T11:00:00Z']) assert.deepEqual(asked([container('web', state, { StartedAt }), container('forgejo')]), HAS_RUN, `${state}, ${StartedAt}`);
  assert.deepEqual(asked([container('web', 'exited', { ID: 'web-2' })]), HAS_RUN, 'another container, which was started');
  assert.deepEqual(asked([container('web', 'exited')], { stopped: [] }), HAS_RUN, 'one that was up as the site was stopped, or was made since');
});

// What the one that was there did before it was taken away is gone with it.
test('takes it for opened where its web server was made anew since, though that has not been started', () => {
  assert.deepEqual(asked([container('web', 'created', { ID: 'web-2', StartedAt: NEVER }), container('forgejo', 'restarting')]), MADE_ANEW);
  assert.deepEqual(asked([container('web', 'created', { StartedAt: NEVER })], { stopped: [] }), MADE_ANEW);
});

// Taking a backup in removes the web server with its data, and bringing it up makes both, so that one
// whose data is there without it was taken down by hand, as by docker compose down, after nobody
// knows what.
test('takes it for opened where its web server was taken away and its data was not', () => {
  for (const containers of [[], [container('forgejo')]]) assert.deepEqual(asked(containers, { kept: true }), REMOVED);
});

test('takes it for opened where it cannot be told', () => {
  // A web server taken away, though the rest of the site runs.
  assert.deepEqual(asked([container('forgejo'), container('editors')]), untold('its web server has no container, though editors runs'));
  assert.deepEqual(asked([container('editors'), container('visitors')]), untold('its web server has no container, though editors and visitors run'));
  // Docker that says no moment.
  assert.deepEqual(asked([container('web', 'exited', { StartedAt: '' })], { stopped: [{ id: 'web-1', startedAt: '' }] }), untold('Docker does not say when its web server was started'));
  // A mark that holds nothing of it: Docker could not be asked as the site was stopped, or an earlier
  // release made it.
  assert.deepEqual(asked([container('web', 'exited')], { stopped: null }), untold('the update\'s mark does not say how the site\'s web server stood when the new version was stopped'));
});

// Each command as compose-project.js runs it, by a Docker that fails it.
test('takes it for opened where Docker does not answer, and says Docker\'s own last words, without the command\'s', () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-opened-since-${process.pid}-`));
  try {
    mkdirSync(join(folder, 'bin'));
    writeFileSync(join(folder, 'bin/docker'), '#!/bin/sh\necho "$SAYS" >&2\nexit 1\n', { mode: 0o755 });
    const asks = (SAYS) => dockerOf({ folder, env: { PATH: `${join(folder, 'bin')}:${process.env.PATH}`, SAYS } });
    const gone = 'Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?';
    for (const says of [gone, `time="2026-12-17T12:00:00Z" level=warning msg="a setting is not set"\n${gone}`]) {
      const docker = asks(says);
      const look = () => [container('web', 'exited')];
      assert.deepEqual(openedSince({ look: () => docker.compose('ps', '--all', '--format', 'json'), stopped: STOPPED, startedAt, keptData: () => false }), untold(gone), 'the containers');
      assert.deepEqual(openedSince({ look, stopped: STOPPED, startedAt: ({ ID }) => docker.startedAt(ID), keptData: () => false }), untold(gone), 'when one was started');
      assert.deepEqual(openedSince({ look: () => [], stopped: STOPPED, startedAt, keptData: () => docker.existing(['acme_caddy-data']) }), untold(gone), 'the volume');
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

// A restore took the web server and its data away, and nobody has started one since.
test('takes nothing for saved where a restore took the web server away, though the mark holds nothing of it', () => {
  for (const containers of [[], [container('forgejo')]]) assert.equal(asked(containers, { stopped: null }), null);
});
