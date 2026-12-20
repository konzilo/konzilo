// A failure report (ADR 0101), taken of a real Compose project before it is removed: a test
// that fails leaves a report in the report folder that outlives the project and says whether the
// test failed or the infrastructure was lost; a run stopped by Ctrl-C leaves one and is still
// removed; a start or a setup that fails in a suite's setup leaves one that says so, and a start
// that fails as its test asks leaves none; a container killed for its memory at a start, which
// started again, leaves what it wrote before it ended, which what it wrote after would push out
// of the tail, and what the kernel of Docker's machine said of the kill; a report that cannot be
// written leaves the failure as it was, and the project is still removed; and no report keeps a
// token, a cookie, a one-time code, a query's value, a mail address or a secret of the project's,
// each planted in its log, its configuration and the failure.
//
// Each run is a test file of its own, run by `node --test` in a process of its own, as the gate
// runs the suite, on a project of two small containers of the pinned Node image, which the
// gate's check in Linux has pulled already, under siteIn(), as a site of the suite is.

import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const core = fileURLToPath(new URL('../', import.meta.url));
const version = (key) => execFileSync(join(core, 'scripts/versions'), [key], { encoding: 'utf8' }).trim();
const wait = (ms) => new Promise((go) => setTimeout(go, ms));

const PLANTED = {
  token: 'a3c9e1f7b2d4068a5c7e9f1b3d5a7c9e1f2b4d6a',
  cookie: 'PlantedCookie7Hq2',
  otp: '493817',
  query: 'planted-query-41',
  mail: 'planted.person@example.org',
  password: 'Planted-Password-7d2f9a',
  environment: 'Planted-Environment-5e8b1c',
};

// What the steady container writes as it starts, each line holding something no report may keep.
const LOG = [
  `GET /_konzilo/locks/articles%2Fone.md?tab=${PLANTED.query} 502`,
  `Cookie: i_like_gitea=${PLANTED.cookie}`,
  `Authorization: token ${PLANTED.token}`,
  `user_name=anna&passcode=${PLANTED.otp}`,
  `mail to ${PLANTED.mail}`,
  `signed in with ${PLANTED.password}`,
];

// The crashing container's program: its first life says why it is about to end and takes memory
// until its limit's killer ends it; each later one writes 500 lines and runs on.
const CRASHING = [
  "const fs = require('node:fs');",
  "if (!fs.existsSync('/var/tmp/lived')) { fs.writeFileSync('/var/tmp/lived', ''); console.log('the first life ends: the planted cause'); const held = []; setInterval(() => { for (let one = 0; one < 16; one += 1) held.push(Buffer.alloc(1048576, 1)); }, 10); }",
  'else { for (let line = 0; line < 500; line += 1) console.log(`a later life, line ${line}`); setInterval(() => {}, 1e9); }',
].join(' ');

const COMPOSE = (image) => `services:
  steady:
    image: ${image}
    init: true
    command: ["node", "-e", "console.log(process.env.PLANTED_LOG); setInterval(() => {}, 1e9)"]
    environment:
      PLANTED_LOG: ${JSON.stringify(LOG.join('\n'))}
      KONZILO_SECRET: ${PLANTED.environment}
    healthcheck:
      test: ["CMD", "node", "-e", "0"]
      interval: 1s
      retries: 30
  fragile:
    image: ${image}
    init: true
    command: ["node", "-e", "setInterval(() => {}, 1e9)"]
  # Ends by itself at its first start, killed for its memory, as Typesense may, and writes more at
  # its next than a log's tail keeps, never to be healthy: started only where a run asks for it.
  crashing:
    image: ${image}
    init: true
    profiles: [crash]
    restart: unless-stopped
    mem_limit: 128m
    memswap_limit: 128m
    command: ["node", "-e", ${JSON.stringify(CRASHING)}]
    healthcheck:
      test: ["CMD", "node", "-e", "process.exit(1)"]
      interval: 1s
      retries: 5
`;

// The test file each run runs: a site of the project, a test that fails as `HOW` says, and the
// site's removal after.
const CHILD = `import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { siteIn } from ${JSON.stringify(new URL('./lib/site.js', import.meta.url).href)};

describe('a small project', () => {
  let site;
  before(async () => {
    site = await siteIn({ folder: process.env.SITE_FOLDER, directory: process.env.SITE_DIRECTORY, name: process.env.SITE_NAME, project: process.env.SITE_NAME, images: false });
    site.up(...(process.env.HOW === 'start' ? ['no-such-service'] : []));
    if (process.env.HOW === 'setup') throw new Error('the setup failed');
  });
  after(() => site?.remove());

  test('a check that fails', async () => {
    if (process.env.HOW === 'refused') {
      assert.throws(() => site.up('no-such-service'));
      return;
    }
    if (process.env.HOW === 'lost') site.compose('kill', 'fragile');
    if (process.env.HOW === 'stopped') {
      writeFileSync(process.env.READY, 'ready');
      await new Promise((go) => setTimeout(go, 600_000));
    }
    assert.equal('asked /x?code=${PLANTED.query}', 'what was meant');
  });
});
`;

describe('a failure report', () => {
  let folder;
  let image;
  let runs = 0;

  before(() => {
    folder = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-failure-report-')));
    image = `node:${version('NODE_RELEASE')}-bookworm-slim@sha256:${version('NODE_DIGEST')}`;
    writeFileSync(join(folder, 'child.test.js'), CHILD);
    const template = join(folder, 'template');
    mkdirSync(join(template, 'local-secrets'), { recursive: true });
    writeFileSync(join(template, 'compose.yaml'), COMPOSE(image));
    writeFileSync(join(template, '.env'), '');
    writeFileSync(join(template, 'local-secrets/account-password'), `${PLANTED.password}\n`);
  });

  after(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  // Runs the child test file on a project of its own, its report in a folder of its own, as `how`
  // says, with `env` beside, `stop` stopping it once it is ready; gives what it printed, the
  // reports folder and the project's name.
  const runChild = async (how, { env = {}, stop = false } = {}) => {
    runs += 1;
    const name = `t323-${process.pid}-${runs}`;
    const site = join(folder, `site-${runs}`);
    cpSync(join(folder, 'template'), join(site, name), { recursive: true });
    const reports = join(folder, `reports-${runs}`);
    const ready = join(folder, `ready-${runs}`);
    // A runner of its own, as the gate's, which a test's process would otherwise not start.
    const environment = { ...process.env, KONZILO_GATE_REPORTS: reports, SITE_FOLDER: site, SITE_DIRECTORY: join(site, name), SITE_NAME: name, HOW: how, READY: ready, ...env };
    delete environment.NODE_TEST_CONTEXT;
    delete environment.KONZILO_GATE_RUN;
    const child = spawn(process.execPath, ['--test', '--test-concurrency=1', join(folder, 'child.test.js')], { cwd: folder, detached: true, env: environment });
    let printed = '';
    child.stdout.on('data', (chunk) => {
      printed += chunk;
    });
    child.stderr.on('data', (chunk) => {
      printed += chunk;
    });
    let over = false;
    const ended = new Promise((resolve) => child.on('close', (status) => {
      over = true;
      resolve(status);
    }));
    if (stop) {
      for (const deadline = Date.now() + 300_000; !existsSync(ready) && !over && Date.now() < deadline;) await wait(200);
      assert.ok(existsSync(ready), printed);
      // Ctrl-C, as a terminal sends it, to the run's every process.
      process.kill(-child.pid, 'SIGINT');
    }
    const status = await ended;
    return { status, printed, reports, name, site };
  };

  const left = (name) => spawnSync('docker', ['ps', '--all', '--quiet', '--filter', `label=com.docker.compose.project=${name}`], { encoding: 'utf8' }).stdout.trim();
  // The project's containers gone, waited for: a stopped run removes them after its runner ended.
  const gone = async (name) => {
    for (const deadline = Date.now() + 120_000; left(name) !== '' && Date.now() < deadline;) await wait(500);
    return left(name) === '';
  };
  const reportsIn = (reports) => (existsSync(reports) ? readdirSync(reports).flatMap((run) => (existsSync(join(reports, run, 'failures')) ? readdirSync(join(reports, run, 'failures')).map((file) => join(reports, run, 'failures', file)) : [])) : []);
  const everything = (path) => (statSync(path).isDirectory() ? readdirSync(path).map((name) => everything(join(path, name))).join('\n') : readFileSync(path, 'utf8'));
  const leaks = (reports) => Object.entries(PLANTED).filter(([, value]) => everything(reports).includes(value)).map(([which]) => which);

  test('of a test that failed outlives its project, says the test failed, and keeps none of what was planted', async () => {
    const { status, printed, reports, name } = await runChild('failed');
    assert.equal(status, 1, printed);
    assert.ok(await gone(name), 'the project was removed');
    const [path] = reportsIn(reports);
    assert.ok(path, printed);
    const report = JSON.parse(readFileSync(path, 'utf8'));
    assert.equal(report.verdict, 'test failed');
    assert.deepEqual(report.reasons, []);
    assert.equal(report.failing.step, 'test');
    assert.equal(report.failing.test, 'a small project > a check that fails');
    assert.match(report.failing.error.message, /asked \/x\?code=…/);
    assert.deepEqual(report.services.map(({ service, state }) => [service, state]).sort(), [['fragile', 'running'], ['steady', 'running']]);
    assert.equal(report.services.find(({ service }) => service === 'steady').health.status, 'healthy');
    assert.ok(report.logs.steady.some((line) => line.includes('/_konzilo/locks/articles%2Fone.md?tab=… 502')), report.logs.steady.join('\n'));
    assert.ok(report.events.some(({ service, action }) => service === 'steady' && action === 'start'), JSON.stringify(report.events));
    assert.deepEqual(leaks(reports), []);
  });

  test('of a project whose container was lost says the infrastructure was lost, and which', async () => {
    const { status, printed, reports, name } = await runChild('lost');
    assert.equal(status, 1, printed);
    assert.ok(await gone(name));
    const report = JSON.parse(readFileSync(reportsIn(reports)[0], 'utf8'));
    assert.equal(report.verdict, 'infrastructure lost');
    assert.deepEqual(report.reasons, ['fragile exited with 137']);
    assert.ok(report.events.some(({ service, action }) => service === 'fragile' && action === 'die'), JSON.stringify(report.events));
    assert.deepEqual(leaks(reports), []);
  });

  test('of a run stopped by Ctrl-C is taken, and the project is still removed', async () => {
    const { printed, reports, name } = await runChild('stopped', { stop: true });
    assert.ok(await gone(name), `the project was removed: ${printed}`);
    // The runner ends at once; the test's process writes the report before it removes the project.
    const report = JSON.parse(readFileSync(reportsIn(reports)[0], 'utf8'));
    assert.equal(report.verdict, 'interrupted');
    assert.equal(report.failing.step, 'interrupted');
    assert.deepEqual(leaks(reports), []);
  });

  test('of a start that failed in a suite\'s setup is taken before the site is removed, and says the start failed', async () => {
    const { status, printed, reports, name } = await runChild('start');
    assert.equal(status, 1, printed);
    assert.ok(await gone(name));
    const report = JSON.parse(readFileSync(reportsIn(reports)[0], 'utf8'));
    assert.equal(report.verdict, 'start failed');
    assert.match(report.failing.error.message, /no such service/);
  });

  test('of a start whose container was killed for its memory and started again keeps what it wrote before it ended, and what the kernel said', async () => {
    const { status, printed, reports, name } = await runChild('start-ended', { env: { COMPOSE_PROFILES: 'crash' } });
    assert.equal(status, 1, printed);
    assert.ok(await gone(name));
    const report = JSON.parse(readFileSync(reportsIn(reports)[0], 'utf8'));
    assert.equal(report.verdict, 'start failed');
    const [ended] = report.ended;
    assert.equal(report.ended.length, 1, JSON.stringify(report.ended));
    assert.equal(ended.service, 'crashing');
    assert.equal(ended.exitCode, 137);
    assert.equal(ended.oomKilled, true);
    assert.match(ended.log.at(-1), /the first life ends: the planted cause/, ended.log.join('\n'));
    assert.ok(!ended.log.some((line) => line.includes('a later life')), 'none of what it wrote after');
    assert.ok(report.events.some(({ service, action, exitCode }) => service === 'crashing' && action === 'die' && exitCode === 137), JSON.stringify(report.events));
    // The kernel of Docker Desktop's machine says the container met its own limit, not the
    // machine's; elsewhere there is no such log to read.
    if (process.platform === 'darwin') {
      const said = report.kernel.lines.map(({ line }) => line).join('\n');
      assert.match(said, /constraint=CONSTRAINT_MEMCG/, JSON.stringify(report.kernel));
      assert.match(said, /Memory cgroup out of memory: Killed process \d+ \(node[^)]*\)/);
    } else {
      assert.ok(report.kernel.missing, JSON.stringify(report.kernel));
    }
  });

  test('of a suite whose setup failed after its site started says the setup failed', async () => {
    const { status, printed, reports, name } = await runChild('setup');
    assert.equal(status, 1, printed);
    assert.ok(await gone(name));
    const report = JSON.parse(readFileSync(reportsIn(reports)[0], 'utf8'));
    assert.equal(report.verdict, 'setup failed');
    assert.equal(report.failing.step, 'setup');
  });

  test('is not taken where a start fails as the test asks, and the test passes', async () => {
    const { status, printed, reports, name } = await runChild('refused');
    assert.equal(status, 0, printed);
    assert.ok(await gone(name));
    assert.deepEqual(reportsIn(reports), []);
  });

  test('that cannot be written leaves the failure as it was, and the project is still removed', async () => {
    const blocked = join(folder, 'a-file-in-the-way');
    writeFileSync(blocked, '');
    const { status, printed, name } = await runChild('failed', { env: { KONZILO_GATE_REPORTS: join(blocked, 'reports') } });
    assert.equal(status, 1);
    assert.ok(await gone(name));
    assert.match(printed, /failure report: could not be taken/);
    assert.match(printed, /what was meant/, 'the failure itself');
  });
});
