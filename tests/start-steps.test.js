// The profiles a site of the acceptance suite runs under, and the steps of its start as Docker and
// the builder's files tell them (acceptance/lib/start-steps.js, ADR 0104).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { composeFilesOf, FREE, PROFILES, profileNamed, stepsOfStart } from '../acceptance/lib/start-steps.js';

test('knows two profiles, and refuses any other, naming both', () => {
  assert.deepEqual(PROFILES, ['ceilings', 'free']);
  for (const profile of PROFILES) assert.equal(profileNamed(profile), profile);
  assert.throws(() => profileNamed('fast'), /no profile "fast": a site runs under ceilings or free/);
  assert.throws(() => composeFilesOf(undefined, { directory: '/s' }), /no profile/);
});

test("runs the site's own Compose files under the ceilings, and the override after them free of them", () => {
  assert.equal(composeFilesOf('ceilings', { directory: '/sites/one' }), null);
  assert.equal(composeFilesOf('ceilings', { directory: '/sites/one', given: 'compose.yaml:compose.backup.yaml' }), 'compose.yaml:compose.backup.yaml');
  assert.equal(composeFilesOf('free', { directory: '/sites/one' }), `/sites/one/compose.yaml:${FREE}`);
  // A test's own files keep the override after them, once.
  assert.equal(composeFilesOf('free', { directory: '/sites/one', given: 'compose.yaml:compose.backup.yaml' }), `compose.yaml:compose.backup.yaml:${FREE}`);
  assert.equal(composeFilesOf('free', { directory: '/sites/one', given: `/sites/one/compose.yaml:${FREE}` }), `/sites/one/compose.yaml:${FREE}`);
  assert.equal(composeFilesOf('free', { directory: '/sites/one', given: `${FREE}:compose.yaml` }), `compose.yaml:${FREE}`);
  assert.match(FREE, /\/acceptance\/lib\/profile-free\.yaml$/);
});

const container = (service, { started, finished = '0001-01-01T00:00:00Z', exit = 0, running = false }) => ({
  Config: { Labels: { 'com.docker.compose.service': service, 'com.docker.compose.project': 'accept-1' } },
  State: { StartedAt: started, FinishedAt: finished, ExitCode: exit, Running: running },
});
const ms = (moment) => Date.parse(moment);

const START = [
  container('forgejo-init', { started: '2026-12-20T10:00:00.100000000Z', finished: '2026-12-20T10:00:02.000000000Z' }),
  container('forgejo', { started: '2026-12-20T10:00:02.200000000Z', running: true }),
  container('web', { started: '2026-12-20T10:00:09.100000000Z', running: true }),
  container('seed', { started: '2026-12-20T10:00:09.300000000Z', finished: '2026-12-20T10:00:15.300000000Z' }),
  container('typesense', { started: '2026-12-20T10:00:15.500000000Z', running: true }),
  container('builder', { started: '2026-12-20T10:00:20.000000000Z', running: true }),
  container('editors', { started: '2026-12-20T10:00:15.600000000Z', running: true }),
];

test("tells Forgejo, the seed, search, the builder's install and its first build of a start apart, in the order they ran", () => {
  const steps = stepsOfStart({ containers: START, installed: ms('2026-12-20T10:00:41.000Z'), built: ms('2026-12-20T10:00:52.500Z') });
  assert.deepEqual(steps.map(({ step, ms: took }) => [step, took]), [
    ['forgejo', 9000],
    ['seed', 6000],
    ['search', 4700],
    ['install', 21000],
    ['first build', 11500],
  ]);
  assert.deepEqual(steps[0], { step: 'forgejo', ms: 9000, from: ms('2026-12-20T10:00:00.100Z'), to: ms('2026-12-20T10:00:09.100Z') });
});

test("counts an install that found nothing changed in the first build's time, and leaves out what it cannot tell", () => {
  // The record of the last install is older than the builder's start: nothing was installed.
  const again = stepsOfStart({ containers: START, installed: ms('2026-12-20T09:00:00.000Z'), built: ms('2026-12-20T10:00:30.000Z') });
  assert.deepEqual(again.map(({ step, ms: took }) => [step, took]), [['forgejo', 9000], ['seed', 6000], ['search', 4700], ['first build', 10000]]);
  // No file of the builder's read, a seed that failed, and no Forgejo's first container.
  const failed = START.map((one) => (one.Config.Labels['com.docker.compose.service'] === 'seed' ? container('seed', { started: '2026-12-20T10:00:09.300000000Z', finished: '2026-12-20T10:00:10.000000000Z', exit: 1 }) : one))
    .filter((one) => one.Config.Labels['com.docker.compose.service'] !== 'forgejo-init');
  assert.deepEqual(stepsOfStart({ containers: failed }).map(({ step, ms: took }) => [step, took]), [['forgejo', 6900]]);
  assert.deepEqual(stepsOfStart({ containers: [] }), []);
  // A project of other services, which has no step of a site's start.
  assert.deepEqual(stepsOfStart({ containers: [container('steady', { started: '2026-12-20T10:00:00Z', running: true })] }), []);
});
