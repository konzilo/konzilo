// Data sources (ADR 0044), in a site in Compose, against a stand-in for the interface a source
// reads, in a container of the project's own on the data sources' network, so that no run reaches
// an outside address: a site that declares no source has `sources` prepare nothing and run
// nothing; once it declares sources, `sources` prepares the site's code without a restart, and a
// run handed in by the service for editors, through the folder the two alone share, comes back
// whole, or as `threw` or `too-large`; a process the module starts, in a session of its own or
// not, does not outlive the run, while what the run did not start runs on; a source's fetch
// reaches the host the setting names, and neither a private address nor one a redirect leads
// there; and the container holds no credential, none of the service's data, no network to the
// site's other containers, and no source's settings but those of the run; and the service for editors runs a source at its interval and writes what it gives in
// one commit under the source's own account, and a run that changes nothing writes none.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { makeSite } from './lib/site.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const version = (key) => execFileSync(join(core, 'scripts/versions'), [key], { encoding: 'utf8' }).trim();
const inspect = (id) => JSON.parse(execFileSync('docker', ['inspect', id], { encoding: 'utf8' }))[0];

const MODULES = {
  echo: `export async function read({ state, settings, now }) {
    return {
      posts: [{ key: 'report-1', type: 'report', title: 'Year-end report', date: now.toISOString(), body: 'Net sales rose by **12 percent**.' }],
      state: { before: state, settings, now: now.toISOString() },
    };
  }`,
  probe: `import { existsSync, readdirSync } from 'node:fs';
  import { lookup } from 'node:dns/promises';
  const tried = async (fetch, address) => {
    try {
      const answer = await fetch(address);
      return { status: answer.status, body: await answer.text() };
    } catch (error) {
      return { refused: error.message };
    }
  };
  const found = async (host) => lookup(host).then(() => true, () => false);
  export async function read({ settings, fetch }) {
    return { state: {
      environment: process.env,
      handIn: readdirSync('/sources-control'),
      // The image makes each program's folders, empty; none of them holds anything here.
      folders: ['/secret', '/service-data', '/state', '/run/secrets', '/control', '/editors-secret', '/thumbnails'].filter((folder) => existsSync(folder) && readdirSync(folder).length > 0),
      settings,
      named: await tried(fetch, 'http://source-stand-in:8080/prices'),
      unnamed: await tried(fetch, 'http://private-stand-in:8080/prices'),
      inward: await tried(fetch, 'http://source-stand-in:8080/inward'),
      hosts: Object.fromEntries(await Promise.all(['forgejo', 'editors', 'web', 'visitors', 'builder'].map(async (host) => [host, await found(host)]))),
    } };
  }`,
  throws: 'export function read() { throw new Error(\'the distributor refused the key\'); }',
  large: 'export const read = () => ({ state: null, posts: [{ key: \'k\', body: \'x\'.repeat(10_000_001) }] });',
  detached: `import { spawn } from 'node:child_process';
  export function read() {
    // A shell in a session of its own, with a process of its own under it, and one under the run.
    const left = spawn('sh', ['-c', 'sleep 600 & wait'], { stdio: 'ignore', detached: true });
    left.unref();
    spawn('sleep', ['600'], { stdio: 'ignore' }).unref();
    return { state: left.pid };
  }`,
};
const declared = (name) => ({ label: name, module: `sources/${name}.js`, types: ['report'], every: 1440, staleAfter: 1440, settings: { apiKey: { label: 'API key', secret: true } } });

describe('data sources', () => {
  let site;

  // Whether a command in a container succeeds, as `docker compose exec` gives it.
  const succeeds = (...args) => {
    try {
      site.compose('exec', '-T', ...args);
      return true;
    } catch {
      return false;
    }
  };
  const healthyWithin = async (service, within) => {
    const deadline = Date.now() + within;
    while (!site.compose('ps', '--format', 'json', service).includes('"Health":"healthy"')) {
      assert.ok(Date.now() < deadline, `${service} became healthy in time`);
      await new Promise((go) => setTimeout(go, 2000));
    }
  };
  // What the service for editors keeps of the data sources, the rows `sql` reads from its data, as
  // JSON (src/service/source-records.js).
  const serviceData = (sql) => JSON.parse(site.compose('exec', '-T', 'editors', 'node', '--input-type=module', '-e', [
    'const { DatabaseSync } = await import(\'node:sqlite\');',
    'const data = new DatabaseSync(\'/service-data/service.sqlite\', { readOnly: true });',
    'process.stdout.write(JSON.stringify(data.prepare(process.argv[1]).all()));',
  ].join('\n'), sql));
  // How many of the sources the service has run itself, at their interval.
  const ranByService = () => serviceData('SELECT COUNT(*) AS ran FROM source WHERE run_at IS NOT NULL')[0].ran;
  // A hand-in of the test's own waits until the service has run each declared source once, as it
  // does at the first minute, since the folder they share holds one run at a time.
  const untilServiceRan = async (count, within = 600_000) => {
    const deadline = Date.now() + within;
    while (ranByService() < count) {
      assert.ok(Date.now() < deadline, `the service ran its ${count} sources in time`);
      await new Promise((go) => setTimeout(go, 5000));
    }
  };
  // A run, handed in as the service for editors hands one in, from its own container.
  const run = (given) => JSON.parse(site.compose('exec', '-T', 'editors', 'node', '--input-type=module', '-e', [
    'const { sourcesControl } = await import(\'/konzilo/src/sources/control.js\');',
    'process.stdout.write(JSON.stringify(await sourcesControl(\'/sources-control\').run(JSON.parse(process.argv[1]))));',
  ].join('\n'), JSON.stringify({ state: null, settings: {}, now: '2026-12-05T17:30:00Z', ...given })));

  before(async () => {
    site = await makeSite({ name: `accept-sources-${process.pid}` });
    const standIn = join(site.directory, 'source-stand-in');
    mkdirSync(standIn, { recursive: true });
    copyFileSync(join(core, 'acceptance/lib/source-stand-in.mjs'), join(standIn, 'serve.mjs'));
    writeFileSync(join(site.directory, 'compose.override.yaml'), [
      'services:',
      '  source-stand-in:',
      `    image: node:${version('NODE_RELEASE')}-bookworm-slim@sha256:${version('NODE_DIGEST')}`,
      '    command: ["node", "/stand-in/serve.mjs"]',
      '    volumes:',
      '      - ./source-stand-in:/stand-in:ro',
      // On the data sources' network, whose addresses are private, by a name the setting names
      // and one it does not.
      '    networks:',
      '      sources:',
      '        aliases: [private-stand-in]',
      '',
    ].join('\n'));
    site.set('KONZILO_SOURCE_PRIVATE_HOSTS', 'source-stand-in');
    site.up('--build');
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  test('a site that declares no source has sources prepare nothing, take no run and reach nothing', async () => {
    await healthyWithin('sources', 60_000);
    assert.match(site.compose('logs', 'sources'), /declares no data source yet, so sources prepares nothing/);
    assert.equal(succeeds('sources', 'test', '-e', '/work/site'), false, 'no copy of the site\'s code');
    assert.deepEqual(site.compose('exec', '-T', 'sources', 'ls', '-A', '/sources-control').trim(), '');
  }, { timeout: 120_000 });

  test('a site that comes to declare sources has sources prepare its code without a restart, and gives a run\'s answer back whole', async () => {
    const description = JSON.parse(readFileSync(join(site.directory, 'site-description.json'), 'utf8'));
    description.sources = Object.fromEntries(Object.keys(MODULES).map((name) => [name, declared(name)]));
    writeFileSync(join(site.directory, 'site-description.json'), `${JSON.stringify(description, null, 2)}\n`);
    mkdirSync(join(site.directory, 'sources'), { recursive: true });
    for (const [name, text] of Object.entries(MODULES)) writeFileSync(join(site.directory, 'sources', `${name}.js`), `${text}\n`);
    const deadline = Date.now() + 600_000;
    while (!/sources runs echo/.test(site.compose('logs', 'sources'))) {
      assert.ok(Date.now() < deadline, 'sources prepared the site\'s code in time');
      await new Promise((go) => setTimeout(go, 2000));
    }
    await untilServiceRan(Object.keys(MODULES).length);
    assert.ok(succeeds('sources', 'test', '-e', '/work/site/sources/echo.js'), 'its own copy of the site\'s code');
    assert.deepEqual(run({ name: 'echo', state: { since: 'yesterday' }, settings: { apiKey: 'echo-key' } }), {
      answer: {
        posts: [{ key: 'report-1', type: 'report', title: 'Year-end report', date: '2026-12-05T17:30:00.000Z', body: 'Net sales rose by **12 percent**.' }],
        state: { before: { since: 'yesterday' }, settings: { apiKey: 'echo-key' }, now: '2026-12-05T17:30:00.000Z' },
      },
    });
  }, { timeout: 720_000 });

  test('a module that throws gives threw with its message, and one whose answer is too large gives too-large', () => {
    assert.deepEqual(run({ name: 'throws' }), { failure: 'threw', message: 'the distributor refused the key' });
    const large = run({ name: 'large' });
    assert.equal(large.failure, 'too-large');
    assert.deepEqual(large.reasons.map(({ at, reason }) => [at, reason.name]), [['answer', 'sourceAnswer.tooLargeAnswer']]);
  }, { timeout: 180_000 });

  test('a process the module starts, in a session of its own or not, does not outlive the run, while what the run did not start runs on', async () => {
    // The processes in the container, by their IDs, with their command lines and whether each
    // carries a run's mark (src/sources/run.js).
    const processes = () => JSON.parse(site.compose('exec', '-T', 'sources', 'node', '--input-type=module', '-e', [
      'const { readdirSync, readFileSync } = await import(\'node:fs\');',
      'const read = (pid, file) => { try { return readFileSync(`/proc/${pid}/${file}`, \'latin1\').split(\'\\0\'); } catch { return []; } };',
      'process.stdout.write(JSON.stringify(readdirSync(\'/proc\').filter((name) => /^\\d+$/.test(name)).map((pid) => ({ pid: Number(pid), command: read(pid, \'cmdline\').join(\' \').trim(), marked: read(pid, \'environ\').some((line) => line.startsWith(\'KONZILO_SOURCE_RUN=\')) }))));',
    ].join('\n')));
    const marked = () => processes().filter((one) => one.marked);
    const spared = () => processes().filter(({ command }) => command === 'sleep 600');
    // A program of the container's that the run did not start, run in it from outside.
    site.compose('exec', '-d', 'sources', 'sleep', '600');
    for (const started = Date.now() + 5000; spared().length === 0; await new Promise((go) => setTimeout(go, 250))) assert.ok(Date.now() < started, 'the program started in time');
    const { state: pid } = run({ name: 'detached' }).answer;
    assert.ok(Number.isInteger(pid));
    // Once whatever took them in has reaped them.
    const deadline = Date.now() + 5000;
    while (succeeds('sources', 'test', '-e', `/proc/${pid}`) || marked().length > 0) {
      assert.ok(Date.now() < deadline, `processes of the run left running after it: ${JSON.stringify(marked())}`);
      await new Promise((go) => setTimeout(go, 250));
    }
    assert.match(site.compose('top', 'sources'), /konzilo-sources/, 'the program itself runs on');
    const [left] = spared();
    assert.ok(left, 'what the run did not start runs on');
    site.compose('exec', '-T', 'sources', 'sh', '-c', `kill ${left.pid}`);
  }, { timeout: 180_000 });

  test('a source\'s fetch reaches the host the setting names, and neither a private address nor a redirect to one', () => {
    const { state } = run({ name: 'probe', settings: { apiKey: 'probe-key' } }).answer;
    assert.deepEqual(state.named, { status: 200, body: '{"close":118.25}' });
    assert.match(state.unnamed.refused, /private-stand-in:8080 leads to a private network/);
    assert.match(state.inward.refused, /private-stand-in:8080 leads to a private network/);
  }, { timeout: 180_000 });

  test('the container holds no credential, none of the service\'s data, no way to the site\'s other containers, and no other source\'s settings', () => {
    const { state } = run({ name: 'probe', settings: { apiKey: 'probe-key' } }).answer;
    // The module's own process has nothing of the program's environment, but the mark of its run.
    assert.deepEqual(Object.keys(state.environment).sort(), ['KONZILO_SOURCE_RUN', 'PATH']);
    assert.deepEqual(state.settings, { apiKey: 'probe-key' });
    assert.deepEqual(state.handIn, [], 'the run, with its settings, taken as it was read');
    assert.deepEqual(state.folders, []);
    assert.deepEqual(state.hosts, { forgejo: false, editors: false, web: false, visitors: false, builder: false });

    const container = inspect(site.compose('ps', '-q', 'sources').trim());
    const environment = container.Config.Env.map((line) => line.split('=')[0]);
    assert.deepEqual(environment.filter((name) => /TOKEN|PASSWORD|SECRET|KEY/.test(name)), []);
    assert.ok(environment.includes('KONZILO_SOURCE_PRIVATE_HOSTS'));
    const mounts = container.Mounts.map(({ Destination }) => Destination).sort();
    assert.deepEqual(mounts, ['/site', '/sources-control', '/work', core.replace(/\/$/, '')].sort());
    for (const { Name, Type } of container.Mounts) if (Type === 'volume') assert.match(Name, /_sources-(work|control)$/, Name);
    assert.deepEqual(Object.keys(container.NetworkSettings.Networks), [`${site.name}_sources`]);
    assert.equal(container.HostConfig.ReadonlyRootfs, true);
    assert.deepEqual(container.HostConfig.CapDrop, ['ALL']);
    // Nothing of a run is kept between runs.
    assert.equal(site.compose('exec', '-T', 'sources', 'ls', '-A', '/sources-control').trim(), '');
    assert.equal(site.compose('exec', '-T', 'editors', 'node', '-e', "console.log(require('node:fs').readdirSync('/sources-control').join('\\n'))").trim(), '');
  }, { timeout: 180_000 });

  test('the service runs a source at its interval and writes what it gives in one commit under its account, and a run that changes nothing writes none', async () => {
    const token = site.state('instance-token');
    const api = async (path) => {
      const answer = await fetch(`${site.origin.git}/api/v1/repos/${site.name}/source${path}`, { headers: { authorization: `token ${token}` } });
      return answer.ok ? answer.json() : null;
    };
    const description = JSON.parse(readFileSync(join(site.directory, 'site-description.json'), 'utf8'));
    description.sources.scheduled = { label: 'Scheduled', module: 'sources/scheduled.js', types: ['report'], every: 1, staleAfter: 5 };
    writeFileSync(join(site.directory, 'site-description.json'), `${JSON.stringify(description, null, 2)}\n`);
    writeFileSync(join(site.directory, 'sources/scheduled.js'), [
      'export function read({ state }) {',
      '  return { posts: [{ key: \'q4\', type: \'report\', title: \'Quarterly report\', date: \'2026-12-01T07:00:00Z\', body: \'Sales rose.\' }], state: { runs: (state?.runs ?? 0) + 1 } };',
      '}',
      '',
    ].join('\n'));
    // The seed makes the new source's account and token as the site starts again, and `sources`
    // prepares the site's code anew, without a restart, as the description changes.
    site.up();
    const prepared = Date.now() + 600_000;
    while (!/sources runs [^\n]*\bscheduled\b/.test(site.compose('logs', 'sources'))) {
      assert.ok(Date.now() < prepared, 'sources prepared the site\'s code anew in time');
      await new Promise((go) => setTimeout(go, 2000));
    }
    const deadline = Date.now() + 300_000;
    let written;
    while (!(written = (await api('/contents/reports?ref=main') ?? []).find(({ name }) => name.endsWith('.md')))) {
      assert.ok(Date.now() < deadline, 'the source\'s post was written in time');
      await new Promise((go) => setTimeout(go, 5000));
    }
    const file = await api(`/contents/${written.path}?ref=main`);
    assert.match(Buffer.from(file.content, 'base64').toString(), /\nsource: \{"name":"scheduled","item":"q4","version":"[0-9a-f]{64}"\}\n/);
    const commits = async () => api(`/commits?path=${encodeURIComponent(written.path)}&sha=main`);
    const [commit] = await commits();
    assert.equal(commit.author?.login, 'source-scheduled', 'under the source\'s own account');
    assert.equal(commit.commit.message.trim(), 'Run the data source scheduled');
    // More runs, a minute apart, each handed the state of the one before, give the same post, and
    // write nothing.
    const runs = () => JSON.parse(serviceData('SELECT state FROM source WHERE name = \'scheduled\'')[0].state).runs;
    const before = runs();
    // A run keeps its state once what it gave is committed, where it changed anything, so two more
    // runs kept are two more commits that could have come.
    const ranTwice = Date.now() + 240_000;
    while (runs() < before + 2) {
      assert.ok(Date.now() < ranTwice, `ran ${runs() - before} times more in four minutes`);
      await new Promise((go) => setTimeout(go, 2000));
    }
    assert.equal((await commits()).length, 1, 'a run that changes nothing writes no commit');
  }, { timeout: 1_200_000 });
});
