// A site on a computer raised from the release before (ADR 0014), as its developer takes a release:
// made by that release's own `konzilo new-site`, by the command its computer's script installs, with
// the built-in templates written out as its own by `konzilo eject`, a dataset declared in them, and a
// backup destination with a schedule and a key of its own; filled with one of each thing a raise has
// to keep (raise/lib/filled.js), beside the demo content; then raised to this checkout's release by the
// path the two releases allow (raise/lib/plan.js), `konzilo up`, across a major once the site's files
// name the new one in a commit of their own; and held to what a raise keeps (raise/lib/kept.js): what
// the site answers its people and its visitors (raise/lib/held.js), its backup's snapshots
// (raise/lib/backed-up.js) and its own files; each service the release starts runs, on the image it
// names; and a save reaches the public page.
//
//   npm run raise                    from the release before, the newest one published before this
//                                    checkout's version, or from that version where it is out
//   npm run raise -- --within        from this checkout's release to the stand-in of its next patch,
//                                    the path within a major, which a release before may not allow
//
// scripts/raise.js runs it, outside the gate, in the machine's one turn. The release before is
// fetched from the release address with no token, each file checked against
// compose/image-signing-key.pub, and its images come from its own registry. This checkout's is made
// as a release is (server/lib/release.js), signed by the key KONZILO_SIGNING_KEY names, with
// COSIGN_PASSWORD, and checked against KONZILO_SIGNING_PUBLIC_KEY's where that is another than the
// core's maintainers'. A release address on the loopback lists both, the second once the site is
// filled. What it made goes with it, the images it pulled among it, at its end and where a signal
// stops it.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { after, before, describe, test as nodeTest } from 'node:test';
import { fileURLToPath } from 'node:url';

import { freePort } from '../acceptance/lib/taken-port.js';
import { runFolder } from '../scripts/run-folders.js';
import { removeByName } from '../scripts/teardown.js';
import { makeReleases } from '../server/lib/release.js';
import { removedOnce } from '../server/lib/run.js';
import { formerImports } from '../src/former-name.js';
import { majorOf } from '../src/launcher/pick.js';
import { backedUp, backupOf } from './lib/backed-up.js';
import { broughtForward } from './lib/brought.js';
import { commandIn } from './lib/command.js';
import { datasetFiles, fill, publishes } from './lib/filled.js';
import { countOf, heldBy } from './lib/held.js';
import { lostIn, notWhole, servicesOff } from './lib/kept.js';
import { nameMajor, writeImports } from './lib/made-for.js';
import { signIn } from './lib/person.js';
import { pathOf } from './lib/plan.js';
import { releasesOf, takenBefore } from './lib/releases.js';
import { runningIn } from './lib/running.js';
import { settled } from './lib/settled.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const within = process.env.KONZILO_RAISE_WITHIN === '1';
const PASSWORD = 'local-only-account-password';
// The site's backup, by its own settings, in a folder beside the site that `backup` alone mounts.
const BACKUP = {
  'compose.override.yaml': () => 'services:\n  backup:\n    volumes:\n      - ../destination:/destination\n',
  '.env': (text) => `${text.trimEnd()}\nKONZILO_BACKUP_1=/destination/site\nKONZILO_BACKUP_1_LEVEL=custom\nKONZILO_BACKUP_TIMES=02:30\nKONZILO_BACKUP_KEEP=daily=14 last=20\nKONZILO_BACKUP_KEY_FILE=./local-secrets/backup-key\n`,
  'local-secrets/backup-key': () => 'the key of this backup alone\n',
};

describe('a site on a computer, raised from the release before', () => {
  const work = realpathSync(runFolder('raise'));
  const name = `raise-${process.pid}`;
  const folder = join(work, name);
  const store = join(work, 'store');
  const registry = `konzilo-raise-${process.pid}`;
  const say = (line) => console.log(`raise: ${line}`);
  let raise;
  let made;
  let releases;
  let address;
  let konzilo;
  let site;
  let path;
  // What the site is read by, what it holds before the raise, what runs it then, what the new
  // release's own steps are to change of its source, and what its developer writes in its own files.
  let known;
  let held;
  let ran;
  let brought;
  let written = {};
  let pulled = [];
  let standing = true;
  // A test after one that failed says nothing of its own, and is skipped.
  const test = (title, run) => nodeTest(title, { timeout: 1_800_000 }, async (t) => {
    if (!standing) return t.skip('it stands on one that failed');
    standing = false;
    await run(t);
    standing = true;
    return undefined;
  });

  const runs = async (args, options) => {
    const done = await konzilo(args, { cwd: folder, ...options });
    assert.equal(done.status, 0, `konzilo ${args.join(' ')}: ${done.stdout}\n${done.stderr}`);
    return done;
  };
  const compose = async (command) => (await runs(['compose', ...command.split(' ')])).stdout;
  const commit = (message) => {
    execFileSync('git', ['add', '--all'], { cwd: folder });
    execFileSync('git', ['-c', 'user.name=Developer', '-c', 'user.email=developer@example.org', 'commit', '--quiet', '--message', message], { cwd: folder });
  };
  // Writes `files` into the site's folder, { path: change(text) }, each given the text it had, or null.
  const write = (files) => {
    for (const [file, change] of Object.entries(files)) {
      const at = join(folder, file);
      mkdirSync(dirname(at), { recursive: true });
      writeFileSync(at, change(existsSync(at) ? readFileSync(at, 'utf8') : null));
    }
  };
  // The site's own files, each its SHA-256 by its path, but Git's, and its package.json as parsed.
  const filesOf = () => ({
    files: Object.fromEntries(readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((one) => one.isFile())
      .map((one) => join(one.parentPath, one.name))
      .filter((file) => !relative(folder, file).startsWith('.git/'))
      .map((file) => [relative(folder, file), createHash('sha256').update(readFileSync(file)).digest('hex')])),
    manifest: JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')),
  });
  const everything = async () => ({ ...await heldBy(site, known), backup: await backupOf(compose), ...filesOf() });
  const running = () => runningIn(name, (script) => execFileSync('sh', ['-c', script], { encoding: 'utf8' }));
  // What of the site's services is not the release whose images are `wanted`, once they have settled.
  const off = (wanted, services, from) => settled('every service', async () => servicesOff({ running: await running(), before: from, wanted, services }), { within: 120_000, say });
  const servicesNow = async () => (await compose('config --services')).trim().split('\n');
  const isHere = (image) => spawnSync('docker', ['image', 'inspect', image], { stdio: 'ignore' }).status === 0;

  // What is left once all the run made is removed, a line each: at its end, or where a signal stops it,
  // while it makes the releases too, whose registries go by their names.
  const removeAll = removedOnce(async () => {
    await konzilo?.stop();
    const left = removeByName({ project: { name, directory: existsSync(folder) ? folder : work, env: process.env }, containers: [`${registry}-registry`, `${registry}-stage`] });
    if (pulled.length > 0) spawnSync('docker', ['image', 'rm', ...pulled.filter(isHere)], { stdio: 'ignore' });
    await address?.close();
    await made?.remove();
    rmSync(work, { recursive: true, force: true });
    say(left.length === 0 ? 'removed the site and what it was made of' : `left on this machine: ${left.join(', ')}`);
    return left;
  });

  before(async () => {
    const taken = await takenBefore({ within, core, folder: work, say });
    raise = taken.raise;
    say(`from Konzilo ${raise.from} to ${raise.to.version}`);
    const version = (one, role) => ({ version: one, role, scan: false });
    made = await makeReleases({ core, name: registry, versions: [...(raise.made ? [version(raise.from, raise.made)] : []), version(raise.to.version, raise.to.role)], say });
    releases = releasesOf({ taken, made, core, work: mkdtempSync(join(work, 'releases-')) });
    address = await releases.open();
    // What the run pulls goes with it, but not what was here already.
    pulled = [...new Set([...Object.values(releases.images.before), ...Object.values(releases.images.to)])].filter((image) => !isHere(image));
    const ports = {};
    for (const host of ['SITE', 'ADMIN', 'GIT', 'PREVIEW', 'MAIL', 'DEV']) ports[`KONZILO_PORT_${host}`] = String(await freePort());
    konzilo = commandIn(releases.before.package, { ...ports, KONZILO_STORE: store, KONZILO_RELEASE_ADDRESS: address.address, KONZILO_SIGNING_PUBLIC_KEY: releases.keys.before, KONZILO_VIDEO_SERVICES: 'off' });
    path = pathOf({ from: raise.from, to: raise.to.version, design: 'own', place: 'computer' });

    say(`making the site by Konzilo ${raise.from}, its templates its own, and starting it`);
    await runs(['new-site', name], { cwd: work });
    await runs(['eject']);
    mkdirSync(join(work, 'destination'));
    write({ ...datasetFiles(releases.before.name), ...BACKUP });
    commit('Write the built-in templates out as the site\'s own, with a dataset and a backup');
    await runs(['up', '--wait-timeout', '600']);
    const at = (host) => `http://localhost:${ports[`KONZILO_PORT_${host}`]}`;
    site = { origin: { site: at('SITE'), admin: at('ADMIN'), git: at('GIT') }, get: fetch, repository: `${name}/source` };

    say('filling it');
    const key = (await runs(['compose', 'run', '--rm', '--no-deps', '--entrypoint', 'cat', 'code', '/state/account-totp'])).stdout.trim();
    known = await fill(site, { admin: { login: 'anna', password: PASSWORD, key }, mailbox: at('MAIL'), dataset: true });
    await backedUp(compose);
    assert.deepEqual(await off(releases.images.before, await servicesNow()), [], `the site runs Konzilo ${raise.from}`);
    ran = await running();
    assert.deepEqual(await settled('all it was filled with', async () => notWhole(held = await everything()), { within: 120_000, say }), []);
    brought = await broughtForward(site, await signIn(site, known.people[0]), held.source);
    say(`it holds ${countOf(held)}`);
  }, { timeout: 2_400_000 });

  after(async () => assert.deepEqual(await removeAll(), []), { timeout: 300_000 });

  test('takes the release, by the path a developer takes', async () => {
    address.publish(`v${raise.to.version}`);
    // The launcher asks the address again ten minutes after it last did.
    rmSync(join(store, 'listed.json'), { force: true });
    const settings = { KONZILO_SIGNING_PUBLIC_KEY: releases.keys.to };
    const took = `took Konzilo ${raise.to.version}, the newest release of ${majorOf(raise.to.version)}`;
    const said = [];
    if (path.names) {
      nameMajor(folder, path.names);
      // A site that imports the core by its package's former name is told which imports to change, before
      // anything of it is started anew.
      const imports = formerImports(folder);
      if (imports.length > 0) {
        const refused = await konzilo(['up', '--wait-timeout', '600'], { cwd: folder, settings });
        assert.equal(refused.status, 1, refused.stderr);
        for (const { file, line, now } of imports) assert.ok(refused.stderr.includes(`${file}:${line}: import "${now}"`), refused.stderr);
        said.push(refused.stderr);
        written = writeImports(folder);
        say(`wrote the imports of ${Object.keys(written).length} files anew, as Konzilo ${raise.to.version} says to`);
      }
      commit(`Make the site for Konzilo ${path.names}`);
    }
    say(`${path.names ? `naming ${path.names} in the site's files, and ` : ''}raising it by konzilo up`);
    said.push((await runs(['up', '--wait-timeout', '600'], { settings })).stderr);
    assert.ok(said.some((one) => one.includes(took)), said.join(''));
  });

  test('runs each service the release starts, on the image it names', async () => {
    assert.deepEqual(await off(releases.images.to, await servicesNow(), ran), []);
  });

  test('holds what it held: its people, its source, its posts, its visitors\' records, its backup and its own files', async () => {
    const lost = await settled('what the site held', async () => lostIn(held, await everything(), { names: path.names, brought, written }), { say });
    assert.deepEqual(lost, []);
  });

  test('publishes a save', async () => {
    await publishes(site, await signIn(site, known.people[1]), 'Written after the raise');
  });

  test('would be told of, had it lost a consent record', async () => {
    const [id] = known.consentIds;
    await runs(['compose', 'exec', '-T', 'editors', 'node', '-e', `const { DatabaseSync } = require('node:sqlite'); new DatabaseSync('/service-data/service.sqlite').prepare('DELETE FROM consent_record WHERE consent_id = ?').run('${id}');`]);
    const [record] = held.consentRecords;
    assert.deepEqual(lostIn(held, await everything(), { names: path.names, brought, written }), [`the consent record ${id} of ${record.chosen} is gone`]);
  });
});
