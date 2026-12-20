// What a failure report keeps of a site's containers (acceptance/lib/failure-report.js): chosen
// fields of `docker inspect`, never its configuration, a verdict that tells a test that failed
// from a site whose containers were lost, a start that failed and a run that was stopped, and
// which containers ended by themselves, whose log up to that end it keeps; and, for a red that waits
// on a push, when the builder read each push and when Forgejo's feed named it, or that it did not.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { browserNote, endsOf, pushesOf, servicesOf, verdictOf } from '../acceptance/lib/failure-report.js';

const PLANTED = 'Planted-Env-Secret-4c3b2a';

// A container as `docker inspect` gives it, with what it says beside: `service`, its state, its
// restart policy and whether it has a health check.
const inspected = ({ service, status = 'running', exitCode = 0, oom = false, restarts = 0, health = 'healthy', policy = 'unless-stopped', check = true }) => ({
  Id: `${service}0123456789abcdef`,
  Name: `/accept-1-${service}-1`,
  RestartCount: restarts,
  State: {
    Status: status,
    ExitCode: exitCode,
    OOMKilled: oom,
    Error: '',
    StartedAt: '2026-12-20T09:00:00.000000000Z',
    FinishedAt: status === 'running' ? '0001-01-01T00:00:00Z' : '2026-12-20T09:01:00.000000000Z',
    ...(check ? { Health: { Status: health, FailingStreak: health === 'unhealthy' ? 3 : 0, Log: [{ Start: '2026-12-20T09:00:58Z', End: '2026-12-20T09:00:59Z', ExitCode: health === 'unhealthy' ? 1 : 0, Output: `asked /health?token=${PLANTED}` }] } } : {}),
  },
  Config: { Image: `konzilo-${service}:accept-1`, Env: [`KONZILO_SECRET=${PLANTED}`], Labels: { 'com.docker.compose.service': service }, ...(check ? { Healthcheck: { Test: ['CMD', 'true'] } } : {}) },
  HostConfig: { Memory: 512 * 1048576, NanoCpus: 1e9, CpuShares: 128, PidsLimit: 256, RestartPolicy: { Name: policy } },
  Mounts: [{ Source: `/secret/${PLANTED}` }],
});

test('keeps of each container its state, exit, memory kill, restarts, health and limits, and none of its configuration', () => {
  const [one] = servicesOf([inspected({ service: 'typesense', status: 'exited', exitCode: 137, oom: true, restarts: 2, health: 'unhealthy' })], { secrets: [PLANTED] });
  assert.deepEqual(one, {
    service: 'typesense',
    container: 'accept-1-typesense-1',
    image: 'konzilo-typesense:accept-1',
    state: 'exited',
    exitCode: 137,
    oomKilled: true,
    restarts: 2,
    error: null,
    startedAt: '2026-12-20T09:00:00.000000000Z',
    finishedAt: '2026-12-20T09:01:00.000000000Z',
    health: { status: 'unhealthy', failingStreak: 3, log: [{ start: '2026-12-20T09:00:58Z', end: '2026-12-20T09:00:59Z', exitCode: 1, output: 'asked /health?token=…' }] },
    limits: { memoryMiB: 512, cpus: 1, cpuShares: 128, pids: 256, restart: 'unless-stopped' },
    oneShot: false,
  });
  assert.doesNotMatch(JSON.stringify(one), new RegExp(PLANTED));
});

test('says the test failed where every container stood as it should, a one-shot that ended well among them', () => {
  const services = servicesOf([inspected({ service: 'web' }), inspected({ service: 'seed', status: 'exited', policy: 'no', check: false })]);
  assert.deepEqual(verdictOf({ step: 'test', services, answered: true }), { verdict: 'test failed', reasons: [] });
});

test('says the infrastructure was lost where a container ended, was killed for memory, started again or fell ill, or Docker did not answer', () => {
  const lost = (container) => verdictOf({ step: 'test', services: servicesOf([inspected({ service: 'web' }), container]), answered: true });
  assert.deepEqual(lost(inspected({ service: 'typesense', status: 'exited', exitCode: 137, oom: true })), { verdict: 'infrastructure lost', reasons: ['typesense exited with 137', 'typesense was killed for memory'] });
  assert.deepEqual(lost(inspected({ service: 'typesense', status: 'restarting', restarts: 1 })), { verdict: 'infrastructure lost', reasons: ['typesense is restarting', 'typesense started again 1 time'] });
  assert.deepEqual(lost(inspected({ service: 'editors', health: 'unhealthy' })), { verdict: 'infrastructure lost', reasons: ['editors is unhealthy'] });
  assert.deepEqual(lost(inspected({ service: 'seed', status: 'exited', exitCode: 1, policy: 'no', check: false })), { verdict: 'infrastructure lost', reasons: ['seed exited with 1'] });
  assert.deepEqual(verdictOf({ step: 'test', services: [], answered: true }), { verdict: 'infrastructure lost', reasons: ['no container of the project is left'] });
  assert.deepEqual(verdictOf({ step: 'test', services: [], answered: false }), { verdict: 'infrastructure lost', reasons: ['Docker did not answer'] });
});

test('says a suite\'s setup failed where no test ran on a site that stood as it should', () => {
  assert.deepEqual(verdictOf({ step: 'setup', services: servicesOf([inspected({ service: 'web' })]), answered: true }), { verdict: 'setup failed', reasons: [] });
  assert.deepEqual(verdictOf({ step: 'setup', services: servicesOf([inspected({ service: 'web', health: 'unhealthy' })]), answered: true }), { verdict: 'infrastructure lost', reasons: ['web is unhealthy'] });
});

test('says a start failed, or the run was stopped, whatever the containers', () => {
  const services = servicesOf([inspected({ service: 'typesense', health: 'unhealthy' })]);
  assert.deepEqual(verdictOf({ step: 'start', services, answered: true }), { verdict: 'start failed', reasons: ['typesense is unhealthy'] });
  assert.deepEqual(verdictOf({ step: 'interrupted', services: servicesOf([inspected({ service: 'web' })]), answered: true }), { verdict: 'interrupted', reasons: [] });
});

test('notes a browser\'s error with its stack and the frame it came from, and an answer\'s method, path and status, sanitised', () => {
  const origins = { admin: 'http://localhost:51234' };
  const error = new Error(`Transition was aborted at http://localhost:51234/x?tab=${PLANTED}`);
  error.stack = `Error: Transition was aborted\n    at go (http://localhost:51234/assets/app.js?v=${PLANTED}:1:200)`;
  const at = new Date('2026-12-20T09:00:00Z');
  assert.deepEqual(browserNote({ kind: 'pageerror', engine: 'chromium', error, frame: 'http://localhost:51234/#/collections/articles', origins, at }), {
    at: '2026-12-20T09:00:00.000Z',
    engine: 'chromium',
    kind: 'pageerror',
    message: 'Transition was aborted at http://localhost:51234/x?tab=…',
    stack: ['Error: Transition was aborted', '    at go (http://localhost:51234/assets/app.js?v=…:1:200)'],
    frame: 'admin /#/collections/articles',
  });
  assert.deepEqual(browserNote({ kind: 'response', engine: 'webkit', method: 'PUT', url: `http://localhost:51234/_konzilo/locks/articles%2Fone.md?tab=${PLANTED}`, status: 502, frame: 'http://localhost:51234/', origins, at }), {
    at: '2026-12-20T09:00:00.000Z',
    engine: 'webkit',
    kind: 'response',
    method: 'PUT',
    path: 'admin /_konzilo/locks/articles%2Fone.md?tab=…',
    status: 502,
    frame: 'admin /',
  });
});

// An event of Docker's for the container of `service`, as `docker events --format '{{json .}}'`
// gives it, `seconds` after 09:00:00.
const event = (service, action, seconds, attributes = {}) => ({
  status: action,
  id: `${service}0123456789abcdef`,
  Type: 'container',
  Action: action,
  Actor: { ID: `${service}0123456789abcdef`, Attributes: { name: `accept-1-${service}-1`, 'com.docker.compose.service': service, ...attributes } },
  time: 1797757200 + Math.floor(seconds),
  timeNano: (1797757200 + seconds) * 1e9,
});

test('names each container that ended by itself, at its last end, with its exit and whether memory killed it, and none that was stopped', () => {
  const containers = [
    inspected({ service: 'typesense', restarts: 1, health: 'starting' }),
    inspected({ service: 'builder' }),
    inspected({ service: 'web' }),
    inspected({ service: 'seed', status: 'exited', policy: 'no', check: false }),
    inspected({ service: 'accounts', status: 'exited', exitCode: 1, policy: 'no', check: false }),
  ];
  const events = [
    // Typesense ended by itself twice, the second time for memory, and started again each time.
    event('typesense', 'start', 1),
    event('typesense', 'die', 4.25, { exitCode: '139' }),
    event('typesense', 'start', 4.5),
    event('typesense', 'oom', 9),
    event('typesense', 'die', 9.5, { exitCode: '137' }),
    event('typesense', 'start', 10),
    // The builder was stopped, as `down` or a test stops one, and started again.
    event('builder', 'start', 1),
    event('builder', 'kill', 6, { signal: '15' }),
    event('builder', 'die', 7, { exitCode: '0' }),
    event('builder', 'stop', 7),
    event('builder', 'start', 8),
    // The seed ended as it should; the accounts' program, a one-shot too, did not.
    event('seed', 'start', 0.5),
    event('seed', 'die', 3, { exitCode: '0' }),
    event('accounts', 'start', 2),
    event('accounts', 'die', 5, { exitCode: '1' }),
    // A container of the web server's that a start before removed, which has the same name.
    { ...event('web', 'die', 0.25, { exitCode: '2' }), id: 'gone', Actor: { ...event('web', 'die', 0.25).Actor, ID: 'gone' } },
  ];
  // Its log up to its next start, where it started again, so that what it wrote last is not lost
  // behind what it wrote after.
  assert.deepEqual(endsOf(containers, events), [
    { service: 'typesense', container: 'accept-1-typesense-1', at: '2026-12-20T09:00:09.500Z', exitCode: 137, oomKilled: true, until: '2026-12-20T09:00:10.000Z' },
    { service: 'accounts', container: 'accept-1-accounts-1', at: '2026-12-20T09:00:05.000Z', exitCode: 1, oomKilled: false, until: null },
  ]);
  assert.deepEqual(endsOf(containers, []), []);
});

// ADR 0008: the builder's log names, of each build, the pushes it read, and its folder those it
// still waits for the feed to name.
test('keeps, of each build in the log\'s tail that read a push, when it read it and when the feed named it, or that it did not, and the pushes still waited for', () => {
  const log = [
    JSON.stringify({ at: '2026-12-20T12:00:16.000Z', site: 'a-site', outcome: 'live', failures: [], unconfirmed: ['settings.json'], pushes: [{ commit: 'c2', seen: '2026-12-20T12:00:00.000Z', named: null, waiting: true }] }),
    JSON.stringify({ at: '2026-12-20T12:00:30.000Z', site: 'a-site', outcome: 'live', failures: [] }),
    'not a line of the log',
    JSON.stringify({ at: '2026-12-20T12:00:42.000Z', site: 'a-site', outcome: 'live', failures: [], pushes: [{ commit: 'c2', seen: '2026-12-20T12:00:00.000Z', named: '2026-12-20T12:00:40.000Z', late: true }] }),
  ].join('\n');
  const waiting = JSON.stringify({ '3cffd45f5e67093ea966f5ad988865275b4cb9eb': { seen: '2026-12-20T12:01:00.000Z' } });
  assert.deepEqual(pushesOf(log, waiting), {
    builds: [
      { at: '2026-12-20T12:00:16.000Z', outcome: 'live', unconfirmed: ['settings.json'], pushes: [{ commit: 'c2', seen: '2026-12-20T12:00:00.000Z', named: null, waiting: true }] },
      { at: '2026-12-20T12:00:42.000Z', outcome: 'live', pushes: [{ commit: 'c2', seen: '2026-12-20T12:00:00.000Z', named: '2026-12-20T12:00:40.000Z', late: true }] },
    ],
    waiting: [{ commit: '3cffd45f…', seen: '2026-12-20T12:01:00.000Z' }],
  }, 'a commit kept to its first characters, as everywhere in a report');
  assert.deepEqual(pushesOf('', null), { builds: [], waiting: [] }, 'a builder that waits for none');
});
