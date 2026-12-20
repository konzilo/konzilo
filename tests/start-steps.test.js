// The profiles a site of the acceptance suite runs under, and the steps of its start as Docker and
// the builder's files tell them (acceptance/lib/start-steps.js, ADR 0104).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { composeFileIn, composeFilesOf, CORE_COMPOSE, FREE, PROFILES, profileNamed, profiling, stepsOfStart } from '../acceptance/lib/start-steps.js';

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

test("keeps, free of the ceilings, the Compose files a site's env files name, as a server's settings name its overlay", () => {
  const server = `compose.yaml:/core/compose/server.yaml:own-server.yaml`;
  // Compose takes the last of the env files to name them, and the shell's before any.
  assert.equal(composeFileIn(['KONZILO_SITE=one\n', `# the server's\nCOMPOSE_FILE="${server}"\n`]), server);
  assert.equal(composeFileIn(['COMPOSE_FILE=a.yaml\n', 'COMPOSE_FILE=b.yaml\n', 'KONZILO_PORT=1\n']), 'b.yaml');
  assert.equal(composeFileIn(["COMPOSE_FILE='a.yaml:b.yaml' \n"]), 'a.yaml:b.yaml');
  assert.equal(composeFileIn(['KONZILO_SITE=one\n', '']), null);
  assert.equal(composeFilesOf('free', { directory: '/sites/one', named: server }), `${server}:${FREE}`);
  assert.equal(composeFilesOf('free', { directory: '/sites/one', given: 'compose.yaml:compose.backup.yaml', named: server }), `compose.yaml:compose.backup.yaml:${FREE}`);
  // Under the ceilings Compose reads them itself.
  assert.equal(composeFilesOf('ceilings', { directory: '/sites/one', named: server }), null);
});

// A site's folder holds no Compose file of Konzilo's: Konzilo's command runs it on the core's, with
// the site's own override after it where it has one (src/site-compose.js), and so does the suite.
test("runs a site whose folder holds no Compose file on the core's, under either profile, with its override after it", () => {
  const files = new Set();
  const exists = (file) => files.has(file);
  for (const [profile, after] of [['ceilings', []], ['free', [FREE]]]) {
    files.clear();
    const env = {};
    const again = profiling(env, { profile, directory: '/sites/one', read: () => '', exists });
    assert.equal(env.COMPOSE_FILE, [CORE_COMPOSE, ...after].join(':'), profile);
    files.add('compose.override.yaml');
    again();
    assert.equal(env.COMPOSE_FILE, [CORE_COMPOSE, '/sites/one/compose.override.yaml', ...after].join(':'), profile);
  }
  assert.match(CORE_COMPOSE, /\/compose\/compose\.yaml$/);
});

test("keeps a site's environment naming the profile's files before each command, after a test's own and its env files'", () => {
  const server = 'compose.yaml:/core/compose/server.yaml:own-server.yaml';
  const texts = { '.env': 'KONZILO_SITE=one\n', 'server.env': `COMPOSE_FILE=${server}\n` };
  const read = (file) => texts[file] ?? '';
  const env = { KONZILO_SITE: 'one' };
  const again = profiling(env, { profile: 'free', directory: '/sites/one', read });
  assert.equal(env.COMPOSE_FILE, `${CORE_COMPOSE}:${FREE}`);
  // A server's settings, as an own server's test names them after the site is made.
  env.COMPOSE_ENV_FILES = '.env,server.env';
  again();
  assert.equal(env.COMPOSE_FILE, `${server}:${FREE}`);
  again();
  assert.equal(env.COMPOSE_FILE, `${server}:${FREE}`);
  // A test's own, in the shell's, go before the env files'.
  env.COMPOSE_FILE = 'compose.yaml:compose.backup.yaml';
  again();
  assert.equal(env.COMPOSE_FILE, `compose.yaml:compose.backup.yaml:${FREE}`);
  delete env.COMPOSE_FILE;
  again();
  assert.equal(env.COMPOSE_FILE, `${server}:${FREE}`);

  const ceilings = {};
  const once = profiling(ceilings, { profile: 'ceilings', directory: '/sites/one', read });
  ceilings.COMPOSE_ENV_FILES = '.env,server.env';
  once();
  assert.equal('COMPOSE_FILE' in ceilings, false);
  ceilings.COMPOSE_FILE = 'compose.yaml:compose.backup.yaml';
  once();
  assert.equal(ceilings.COMPOSE_FILE, 'compose.yaml:compose.backup.yaml');
});

test("keeps, free of the ceilings, the site's override that a test writes after the site is made, where Compose would find it", () => {
  const files = new Set(['compose.yaml']);
  const exists = (file) => files.has(file);
  assert.equal(composeFilesOf('free', { directory: '/sites/one', found: ['compose.yaml', 'compose.override.yml'] }), `/sites/one/compose.yaml:/sites/one/compose.override.yml:${FREE}`);
  const env = {};
  const again = profiling(env, { profile: 'free', directory: '/sites/one', read: () => '', exists });
  assert.equal(env.COMPOSE_FILE, `/sites/one/compose.yaml:${FREE}`);
  files.add('compose.override.yaml');
  again();
  assert.equal(env.COMPOSE_FILE, `/sites/one/compose.yaml:/sites/one/compose.override.yaml:${FREE}`);
  // A test's own files go before it, as in Compose, which then finds no override of itself.
  env.COMPOSE_FILE = 'compose.yaml:compose.backup.yaml';
  again();
  assert.equal(env.COMPOSE_FILE, `compose.yaml:compose.backup.yaml:${FREE}`);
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
