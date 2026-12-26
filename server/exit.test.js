// The exit test's import (ADR 0014): a site taken off its server, scrubbed (server/lib/leaving.js),
// and brought up in a fresh Compose project on this machine as its archive's own instruction says
// (ADR 0006), by a person with no login of any kind (server/lib/signed-out.js): Konzilo's command by
// the script for a computer, the package, the Compose files and the images of the release the server
// ran, the archive unpacked, its site repository cloned, the archive imported, and the site started.
// It then holds the site to what it held on its server: its source and every revision, its people and
// their roles, every post visitors meet, its submissions and its consent records; and has its first
// Admin given a first password, in whose place they choose their own, with a second factor, sign in
// to the editor in a browser, save a post that visitors then meet, and find a form's submission
// beside the server's.
//
// It makes no server and takes no certificate: the server test's invocation runs it, in this
// machine's turn, once the server the archive came from is gone (server/lib/exit-run.js), and names
// the archive's folder in KONZILO_EXIT_ARCHIVE and the releases it made in KONZILO_SERVER_RELEASES:
//
//   npm run server                       at a release, with all the rest (docs/agents/release.md)
//   npm run server -- --focus exit       by itself
//   npm run server -- --focus live-exit  with the live run, on one server
//
// What it makes, the Compose project with its volumes, the images this machine did not hold, and the
// person's home with the site in it, goes whether it passes, fails or is stopped.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test as nodeTest } from 'node:test';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

import { ENGINES, openEditor, signIn } from '../acceptance/lib/editor.js';
import { choosesOwn } from '../acceptance/lib/first-password.js';
import { signInOf } from '../acceptance/lib/site.js';
import { freePort } from '../acceptance/lib/taken-port.js';
import { publishes, sendsForm } from '../raise/lib/filled.js';
import { runningIn } from '../raise/lib/running.js';
import { givenRun } from '../scripts/gate-report.js';
import { pinsNow } from '../scripts/pins.js';
import { runFolder } from '../scripts/run-folders.js';
import { removeByName } from '../scripts/teardown.js';
import { takeTurn } from '../scripts/turn.js';
import { cosignImage, dockerHere, verifyImages } from '../src/core-signatures.js';
import { totp } from '../src/totp.js';
import { releaseAddress } from '../tests/lib/launcher-releases.js';
import { handedReleases, inputOf, THIS, VERSIONS } from './lib/candidate.js';
import { LEFT } from './lib/exit-run.js';
import { ARCHIVE, holdsNow, lostOf } from './lib/leaving.js';
import { summaryOf, timerOf } from './lib/record.js';
import { removedOnce, until } from './lib/run.js';
import { focusFrom, wantedReleases } from './lib/scenarios.js';
import { homeWithNoLogin, loginsIn } from './lib/signed-out.js';
import { standing } from './lib/standing.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const run = givenRun();
const byDigest = (reference) => reference.replace(/:[^:/@]+@/, '@');
const spoken = (args, what) => {
  const { status, stdout, stderr, error } = spawnSync('docker', args, { encoding: 'utf8' });
  if (status !== 0) throw new Error(`${what}: ${error?.message ?? stderr.trim()}`);
  return stdout.trim();
};

// The first build on this machine, of every post the archive holds, whatever machine it is. It comes
// after the start, which shows the release the archive holds, as the server built it.
const BUILT_WITHIN = 2_700_000;
// A browser, which Ctrl-C ends with the rest, once that is removed.
const launch = (engine) => ENGINES[engine].launch({ handleSIGINT: false });
const PASSWORD = `The-password-chosen-after-leaving-${randomBytes(6).toString('hex')}`;

const test = standing(nodeTest, {
  'no login': { on: [] },
  fetched: { on: ['no login'] },
  up: { on: ['fetched'] },
  held: { on: ['up'] },
  'let in': { on: ['held'] },
  used: { on: ['let in'] },
  'still none': { on: [] },
});

describe(`a site taken off its server and brought up on this machine by ${THIS}, with no login of any kind`, { concurrency: false }, () => {
  const log = process.env.KONZILO_TEST_LOG || join(tmpdir(), `konzilo-exit-test-${process.pid}.log`);
  const say = (line) => {
    appendFileSync(log, `\n# ${new Date().toISOString()} ${line}\n`);
    console.log(`exit: ${line}`);
  };
  const timer = timerOf({ file: 'exit', run });
  const step = (name, work) => timer.time('import', name, work);
  const project = `konzilo-exit-${process.pid}`;

  // What the export left; the releases; the person's home, environment and site.
  let folder;
  let left;
  let releases;
  let address;
  let home;
  let person;
  let directory;
  let site;
  // The images the site's Compose files name that this machine did not hold before.
  let brought = [];
  // The Admin's credential, once they have signed in.
  let credential;
  // The command under way, which leads a process group of its own.
  let child;

  // What `program` with `args` gives, run in `cwd` by the person, in their environment alone: { status,
  // stdout, stderr }.
  const asPerson = (program, args, { cwd = home } = {}) => new Promise((resolve, reject) => {
    appendFileSync(log, `\n$ ${[program, ...args].join(' ')}\n`);
    child = spawn(program, args, { cwd, env: person, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const said = { stdout: '', stderr: '' };
    for (const name of ['stdout', 'stderr']) {
      child[name].setEncoding('utf8').on('data', (chunk) => {
        said[name] += chunk;
        appendFileSync(log, chunk);
      });
    }
    child.on('error', reject);
    child.on('close', (code, signal) => {
      child = null;
      resolve({ status: code ?? signal, ...said });
    });
  });
  const does = async (program, args, options) => {
    const ended = await asPerson(program, args, options);
    assert.equal(ended.status, 0, `${program} ${args.join(' ')}: ${ended.stderr.trim().slice(-3000)}`);
    return ended;
  };
  const konzilo = (...args) => does(join(home, '.local/bin/konzilo'), args, { cwd: directory });

  const removeAll = removedOnce(async () => {
    if (child) {
      const ending = child;
      const ended = new Promise((done) => ending.once('close', done));
      try {
        process.kill(-ending.pid, 'SIGTERM');
      } catch {
        // Gone already.
      }
      await Promise.race([ended, new Promise((go) => setTimeout(go, 20_000))]);
    }
    const lines = [];
    if (site) await asPerson(join(home, '.local/bin/konzilo'), ['compose', 'down', '--volumes', '--remove-orphans', '--timeout', '2'], { cwd: directory }).catch(() => {});
    if (home) lines.push(...removeByName({ project: site ? { name: project, directory, env: person } : undefined, folders: [home] }));
    if (brought.length > 0) spawnSync('docker', ['image', 'rm', ...brought.map(byDigest)], { stdio: 'ignore' });
    for (const image of brought) if (spawnSync('docker', ['image', 'inspect', byDigest(image)], { stdio: 'ignore' }).status === 0) lines.push(`image ${image}`);
    await address?.close();
    return lines;
  });

  before(async () => {
    folder = process.env.KONZILO_EXIT_ARCHIVE;
    if (!folder || !process.env.KONZILO_SERVER_RELEASES) throw new Error('the server test runs this file, once it has taken a site off its server: npm run server -- --focus exit');
    await takeTurn();
    left = JSON.parse(readFileSync(join(folder, LEFT), 'utf8'));
    assert.equal(left.version, THIS, 'the archive was made by this release');
    releases = handedReleases(process.env.KONZILO_SERVER_RELEASES, { wanted: wantedReleases({ focus: focusFrom(process.env), versions: VERSIONS, file: 'budgets' }), input: inputOf(core), publicKey: process.env.KONZILO_SIGNING_PUBLIC_KEY || join(core, 'compose/image-signing-key.pub') });
    address = await releaseAddress({ folder: releases.releases, published: [`v${THIS}`] });
    say(`the log is ${log}; bringing the site up as the Compose project ${project}`);
    home = realpathSync(runFolder('exit'));
    // The computer's own programs, by where they are, from which no folder of theirs follows.
    const found = (name) => spawnSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8' }).stdout.trim() || assert.fail(`${name} is not on this machine's PATH`);
    const plugins = JSON.parse(spoken(['info', '--format', '{{json .ClientInfo.Plugins}}'], 'docker, naming its plugins'));
    person = homeWithNoLogin(home, {
      programs: { docker: realpathSync(found('docker')), node: process.execPath, npm: realpathSync(found('npm')) },
      plugins: { compose: plugins.find(({ Name }) => Name === 'compose').Path },
      dockerHost: process.env.DOCKER_HOST || spoken(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], 'docker, saying where it answers'),
      releaseAddress: address.address,
      publicKey: process.env.KONZILO_SIGNING_PUBLIC_KEY && realpathSync(process.env.KONZILO_SIGNING_PUBLIC_KEY),
    });
  }, { timeout: 14_400_000 });

  after(async () => {
    const lines = await timer.time('cleanup', 'removal', () => removeAll());
    for (const line of summaryOf(timer.marks)) say(line);
    assert.deepEqual(lines, [], 'nothing of the test left on this machine');
    say('removed the site, its images and the home it was in');
  }, { timeout: 600_000 });

  test('has no login of any kind within reach, by name, by value or by file', { key: 'no login' }, () => {
    assert.deepEqual(loginsIn(person, process.env), []);
  });

  test('takes Konzilo\'s command, its package, its Compose files and its images signed out, each checked against the key', { key: 'fetched', timeout: 1_800_000 }, async () => {
    await step('the command', () => does('sh', [join(core, 'compose/konzilo-computer.sh')]));
    assert.equal((await does(join(home, '.local/bin/konzilo'), ['--version'])).stdout.trim(), THIS);
    for (const file of [`kntnt-konzilo-${THIS}.tgz`, `konzilo-compose-${THIS}.tgz`]) {
      for (const asked of [file, `${file}.sigstore.json`]) assert.ok(address.asked.includes(`/download/v${THIS}/${asked}`), `${asked} was fetched from the release address: ${address.asked.join(' ')}`);
    }
    const registry = spoken(['ps', '--filter', `publish=${releases.port}`, '--format', '{{.Names}}'], 'docker, naming the registry');
    await step('the signatures', () => verifyImages({
      references: Object.values(releases.made[THIS].images).map(({ reference }) => reference),
      key: realpathSync(releases.publicKey),
      cosign: cosignImage(pinsNow()),
      network: `container:${registry}`,
      docker: (args, what) => dockerHere(args, what, { env: person }),
    }));
  });

  test('comes up from the archive as its instruction says, every service of Konzilo\'s on the image its release names', { key: 'up', timeout: 3_600_000 }, async () => {
    await step('the archive unpacked', async () => {
      mkdirSync(join(home, 'archive'));
      await does('tar', ['-x', '-f', join(folder, ARCHIVE), '-C', join(home, 'archive')]);
      await does('git', ['clone', '--quiet', join(home, 'archive', 'site.bundle'), join(home, left.site)]);
    });
    directory = join(home, left.site);
    const ports = {};
    for (const host of ['SITE', 'ADMIN', 'GIT', 'PREVIEW', 'MAIL', 'DEV']) ports[host] = await freePort();
    // This machine's settings and secrets, as the instruction has a person write them, and the name of
    // the Compose project, which is the site's own where two copies of it are not to meet. A test's
    // copy asks no video's service anything (ADR 0090).
    appendFileSync(join(directory, '.env'), `\n${[
      ...Object.entries(ports).map(([host, port]) => `KONZILO_PORT_${host}=${port}`),
      `COMPOSE_PROJECT_NAME=${project}`,
      'KONZILO_VIDEO_SERVICES=off',
    ].join('\n')}\n`);
    mkdirSync(join(directory, 'local-secrets'), { recursive: true });
    writeFileSync(join(directory, 'local-secrets/instance-password'), `${randomBytes(18).toString('base64url')}\n`);
    const at = (port) => `http://localhost:${port}`;
    site = { origin: { site: at(ports.SITE), admin: at(ports.ADMIN), git: at(ports.GIT), preview: at(ports.PREVIEW), mail: at(ports.MAIL), dev: at(ports.DEV) }, get: fetch, repository: `${left.site}/source` };

    const named = (await konzilo('compose', '--profile', '*', 'config', '--images')).stdout.trim().split('\n').filter(Boolean);
    brought = [...new Set(named)].filter((image) => spawnSync('docker', ['image', 'inspect', byDigest(image)], { stdio: 'ignore' }).status !== 0);
    const imported = await step('the import', () => konzilo('import', join(folder, ARCHIVE)));
    assert.match(imported.stderr, /Start it with: konzilo up$/m);
    assert.match(imported.stderr, /held no password/);
    await step('the start', () => konzilo('up'));

    const made = Object.values(releases.made[THIS].images).map(({ reference }) => reference);
    const running = await runningIn(project, async (script) => spawnSync('sh', ['-c', script], { encoding: 'utf8' }).stdout);
    const ours = Object.entries(running).filter(([, { image }]) => image.startsWith(releases.registry));
    assert.deepEqual(ours.filter(([, { image }]) => !made.includes(image)), []);
    for (const service of ['web', 'builder', 'editors', 'visitors']) assert.ok(ours.some(([name]) => name === service), `${service} runs the release's image: ${JSON.stringify(running)}`);
  });

  // The local copy's instance token, which the import made anew, asks until the Admin has signed in.
  test('holds what its server held: the source, its people, its posts, the submissions and the consent records', { key: 'held', timeout: 900_000 }, async () => {
    const token = (await konzilo('compose', 'run', '--rm', '--no-deps', '--entrypoint', 'cat', 'code', '/state/instance-token')).stdout.trim();
    const now = () => holdsNow(site, { credential: `token ${token}`, consentIds: left.consentIds });
    const { held } = left;
    let last;
    await step('the server\'s release', () => until(`release of the server's, with its ${held.posts.length} posts`, async () => {
      last = await now();
      return isDeepStrictEqual(last.posts, held.posts);
    }, 600_000, 5000)).catch((error) => {
      assert.deepEqual(last?.posts, held.posts, error.message);
      throw error;
    });
    assert.equal(last.source, held.source, 'its source, and every revision before it');
    for (const one of held.people) assert.deepEqual(last.people.find(({ login }) => login === one.login), one, `${one.login}, by name and role`);
    assert.deepEqual(last.submissions, held.submissions);
    assert.deepEqual(last.consentRecords, held.consentRecords);
    assert.equal(last.consentRecords.length, left.consentIds.length);
    const [post] = held.posts;
    const page = await fetch(`${site.origin.site}${post.address}`);
    assert.equal(page.status, 200, post.address);
  });

  test('lets an Admin in by a first password, who chooses their own, sets up a second factor and signs in to the editor', { key: 'let in', timeout: 600_000 }, async () => {
    const first = (await konzilo('first-password', left.person)).stdout.trim();
    assert.match(first, /^[\w-]{24}$/);
    await step('the sign-in', async () => {
      let key;
      const choosing = await openEditor('chromium', site, { launch });
      try {
        key = await choosesOwn(choosing, site, { login: left.person, first, password: PASSWORD });
      } finally {
        await choosing.browser.close();
      }
      const session = await openEditor('chromium', site, { launch });
      try {
        await signIn(session, site, { login: left.person, password: PASSWORD, code: () => totp(key) });
        await session.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
        credential = `token ${JSON.parse(await signInOf(session.page)).token}`;
      } finally {
        await session.browser.close();
      }
    });
  });

  test('publishes what they save, in a build of this machine\'s own that keeps every post of the server\'s, and takes a form beside the server\'s', { key: 'used', timeout: BUILT_WITHIN + 600_000 }, async () => {
    const { file } = await step('a save, and the first build here', () => publishes(site, credential, 'Written after leaving', { within: BUILT_WITHIN }));
    await step('a form', () => sendsForm(site, 1));
    const { posts, submissions, consentRecords } = await holdsNow(site, { credential, consentIds: left.consentIds });
    assert.deepEqual(lostOf(left.held.posts, posts), []);
    assert.deepEqual(posts.filter((post) => !left.held.posts.some((one) => one.file === post.file)).map((post) => post.file), [file]);
    for (const { address } of [left.held.posts[0], left.held.posts.at(-1)]) assert.equal((await fetch(`${site.origin.site}${address}`)).status, 200, address);
    assert.equal(submissions.length, left.held.submissions.length + 1);
    assert.deepEqual(submissions.slice(1), left.held.submissions);
    assert.deepEqual(consentRecords, left.held.consentRecords);
  });

  test('had no login within reach to the end', { key: 'still none' }, () => {
    assert.deepEqual(loginsIn(person, process.env), []);
  });
});
