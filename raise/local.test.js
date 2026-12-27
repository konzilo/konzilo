// Sites on a computer raised from the release before (ADR 0014), each as its developer takes a release:
// made by that release's own `konzilo new-site`, by the command its computer's script installs, with a
// backup destination with a schedule and a key of its own; filled with one of each thing a raise has
// to keep (raise/lib/filled.js), beside the demo content; then raised to this checkout's release by the
// path the two releases allow (raise/lib/plan.js), `konzilo up`, across a major once the site's files
// name the new one in a commit of their own; and held to what a raise keeps (raise/lib/kept.js): what
// the site answers its people and its visitors (raise/lib/held.js), its backup's snapshots
// (raise/lib/backed-up.js) and its own files; each service the release starts runs, on the image it
// names; its pages hold no name of a class or a custom property that Konzilo had before; a save reaches
// the public page; and Forgejo keeps people's second factors locked with a key of the site's own
// (raise/lib/locked.js), by which they sign in with the authenticators they had, after a restart too,
// and once the backup made before the raise is restored. Two sites, one after the other:
//
//   on templates of its own     the built-in ones written out by `konzilo eject`, with a dataset and a
//                               component of its own declared in them; across a major, its developer
//                               changes what `konzilo up` tells them to, all of it told at once
//                               (raise/lib/made-for.js)
//   on the built-in templates   for which its owner does nothing but name the major, the lists its
//                               posts name by a presentation the templates had brought forward by the
//                               release's own steps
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
import { formerStyles } from '../src/former-styles.js';
import { majorOf } from '../src/launcher/pick.js';
import { siteRefusal } from '../src/site-packages.js';
import { backedUp, backupOf } from './lib/backed-up.js';
import { broughtForward } from './lib/brought.js';
import { commandIn } from './lib/command.js';
import { formerlyNamed } from './lib/drawn.js';
import { fill, ownFiles, publishes } from './lib/filled.js';
import { countOf, heldBy } from './lib/held.js';
import { lostIn, notWhole, servicesOff } from './lib/kept.js';
import { lockedIn } from './lib/locked.js';
import { makeFor, nameMajor } from './lib/made-for.js';
import { signIn } from './lib/person.js';
import { pathOf } from './lib/plan.js';
import { releasesOf, takenBefore } from './lib/releases.js';
import { runningIn } from './lib/running.js';
import { settled } from './lib/settled.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const within = process.env.KONZILO_RAISE_WITHIN === '1';
const PASSWORD = 'local-only-account-password';
// The site's backup, by its own settings, in a folder beside the site that `backup` alone mounts.
const backupTo = (destination) => ({
  'compose.override.yaml': () => `services:\n  backup:\n    volumes:\n      - ../${destination}:/destination\n`,
  '.env': (text) => `${text.trimEnd()}\nKONZILO_BACKUP_1=/destination/site\nKONZILO_BACKUP_1_LEVEL=custom\nKONZILO_BACKUP_TIMES=02:30\nKONZILO_BACKUP_KEEP=daily=14 last=20\nKONZILO_BACKUP_KEY_FILE=./local-secrets/backup-key\n`,
  'local-secrets/backup-key': () => 'the key of this backup alone\n',
});
const DESIGNS = ['own', 'built-in'];
const called = (design) => (design === 'own' ? 'the site on templates of its own' : 'the site on the built-in templates');

describe('sites on a computer, raised from the release before', () => {
  const work = realpathSync(runFolder('raise'));
  const registry = `konzilo-raise-${process.pid}`;
  const say = (line) => console.log(`raise: ${line}`);
  let raise;
  let made;
  let releases;
  let pulled = [];
  // How each site made so far is removed, which gives what is left of it, by its design.
  const removals = {};

  // What is left once all the run made is removed, a line each: at its end, or where a signal stops it,
  // while it makes the releases too, whose registries go by their names.
  const removeAll = removedOnce(async () => {
    const left = [];
    for (const remove of Object.values(removals)) left.push(...await remove());
    left.push(...removeByName({ containers: [`${registry}-registry`, `${registry}-stage`] }));
    const isHere = (image) => spawnSync('docker', ['image', 'inspect', image], { stdio: 'ignore' }).status === 0;
    if (pulled.length > 0) spawnSync('docker', ['image', 'rm', ...pulled.filter(isHere)], { stdio: 'ignore' });
    await made?.remove();
    rmSync(work, { recursive: true, force: true });
    say(left.length === 0 ? 'removed the sites and what they were made of' : `left on this machine: ${left.join(', ')}`);
    return left;
  });

  before(async () => {
    const taken = await takenBefore({ within, core, folder: work, say });
    raise = taken.raise;
    say(`from Konzilo ${raise.from} to ${raise.to.version}`);
    const version = (one, role) => ({ version: one, role, scan: false });
    made = await makeReleases({ core, name: registry, versions: [...(raise.made ? [version(raise.from, raise.made)] : []), version(raise.to.version, raise.to.role)], say });
    releases = releasesOf({ taken, made, core, work: mkdtempSync(join(work, 'releases-')) });
    // What the run pulls goes with it, but not what was here already.
    pulled = [...new Set([...Object.values(releases.images.before), ...Object.values(releases.images.to)])].filter((image) => spawnSync('docker', ['image', 'inspect', image], { stdio: 'ignore' }).status !== 0);
  }, { timeout: 2_400_000 });

  after(async () => assert.deepEqual(await removeAll(), []), { timeout: 300_000 });

  for (const design of DESIGNS) describe(called(design), () => {
    const name = `raise-${design}-${process.pid}`;
    const folder = join(work, name);
    const store = join(work, `store-${design}`);
    let address;
    let konzilo;
    let site;
    let path;
    // What the site is read by, what it holds before the raise, what runs it then, what the release's
    // steps, its own and its developer's, are to change of its source, and what its developer writes in
    // its own files.
    let known;
    let held;
    let ran;
    let credential;
    let brought = {};
    let written = {};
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
    const shell = (script) => execFileSync('sh', ['-c', script], { encoding: 'utf8' });
    const running = () => runningIn(name, shell);
    // Holds the site to a key of its own, by which each person signs in.
    const signedInByItsOwnKey = async (when) => {
      const { hasOwnKey, people, openToAll, shut } = await lockedIn(name, shell);
      assert.deepEqual({ hasOwnKey, openToAll, shut }, { hasOwnKey: true, openToAll: [], shut: [] }, when);
      assert.deepEqual(known.people.map(({ login }) => login).filter((login) => !people.includes(login)), [], when);
      for (const person of known.people) await signIn(site, person);
    };
    // What of the site's services is not the release whose images are `wanted`, once they have settled.
    const off = (wanted, services, from) => settled('every service', async () => servicesOff({ running: await running(), before: from, wanted, services }), { within: 120_000, say });
    const servicesNow = async () => (await compose('config --services')).trim().split('\n');
    let removing = null;
    const remove = () => (removing ??= (async () => {
      await konzilo?.stop();
      const left = removeByName({ project: { name, directory: existsSync(folder) ? folder : work, env: process.env } });
      await address?.close();
      return left;
    })());

    before(async () => {
      removals[design] = remove;
      address = await releases.open();
      const ports = {};
      for (const host of ['SITE', 'ADMIN', 'GIT', 'PREVIEW', 'MAIL', 'DEV']) ports[`KONZILO_PORT_${host}`] = String(await freePort());
      konzilo = commandIn(releases.before.package, { ...ports, KONZILO_STORE: store, KONZILO_RELEASE_ADDRESS: address.address, KONZILO_SIGNING_PUBLIC_KEY: releases.keys.before, KONZILO_VIDEO_SERVICES: 'off' });
      path = pathOf({ from: raise.from, to: raise.to.version, design, place: 'computer' });

      say(`making ${called(design)} by Konzilo ${raise.from}, and starting it`);
      await runs(['new-site', name], { cwd: work });
      const destination = `destination-${design}`;
      mkdirSync(join(work, destination));
      if (design === 'own') {
        await runs(['eject']);
        write(ownFiles(releases.before.name));
      }
      write(backupTo(destination));
      commit('Give the site a backup, and what is its own');
      await runs(['up', '--wait-timeout', '600']);
      const at = (host) => `http://localhost:${ports[`KONZILO_PORT_${host}`]}`;
      site = { origin: { site: at('SITE'), admin: at('ADMIN'), git: at('GIT') }, get: fetch, repository: `${name}/source` };

      say(`filling ${called(design)}`);
      const key = (await runs(['compose', 'run', '--rm', '--no-deps', '--entrypoint', 'cat', 'code', '/state/account-totp'])).stdout.trim();
      known = await fill(site, { admin: { login: 'anna', password: PASSWORD, key }, mailbox: at('MAIL'), description: JSON.parse(readFileSync(join(design === 'own' ? folder : releases.before.templates, 'site-description.json'), 'utf8')) });
      await backedUp(compose);
      assert.deepEqual(await off(releases.images.before, await servicesNow()), [], `${called(design)} runs Konzilo ${raise.from}`);
      ran = await running();
      assert.deepEqual(await settled(`all ${called(design)} was filled with`, async () => notWhole(held = await everything()), { within: 120_000, say }), []);
      credential = await signIn(site, known.people[0]);
      brought = await broughtForward(site, credential, held.source, { builtIn: design === 'built-in' });
      say(`${called(design)} holds ${countOf(held)}`);
      const { hasOwnKey, people, openToAll } = await lockedIn(name, shell);
      say(`Forgejo keeps ${people.length} second factors locked with ${hasOwnKey ? 'a key of the site\'s own' : 'no key of the site\'s own'}, ${openToAll.length} of them open to anyone`);
    }, { timeout: 2_400_000 });

    after(async () => assert.deepEqual(await remove(), []), { timeout: 300_000 });

    test('takes the release, by the path a developer takes', async () => {
      address.publish(`v${raise.to.version}`);
      // The launcher asks the address again ten minutes after it last did.
      rmSync(join(store, 'listed.json'), { force: true });
      const settings = { KONZILO_SIGNING_PUBLIC_KEY: releases.keys.to };
      const took = `took Konzilo ${raise.to.version}, the newest release of ${majorOf(raise.to.version)}`;
      const said = [];
      if (path.names) {
        // A site with something of its own to change for the release is told all of it at once, by its
        // file and line, before anything of it is started anew.
        const toChange = [...(siteRefusal(folder)?.split('\n') ?? []), ...formerStyles(folder)];
        if (toChange.length > 0) {
          nameMajor(folder, path.names);
          const refused = await konzilo(['up', '--wait-timeout', '600'], { cwd: folder, settings });
          assert.equal(refused.status, 1, refused.stderr);
          for (const line of toChange) assert.ok(refused.stderr.includes(line), `${line}\n\nis not in\n\n${refused.stderr}`);
          said.push(refused.stderr);
        }
        const { step, ...rest } = await makeFor(folder, path.names);
        written = rest.written;
        if (step) brought = await broughtForward(site, credential, held.source, { step });
        if (toChange.length > 0) say(`wrote ${Object.keys(written).length} files anew, for the ${toChange.length} lines Konzilo ${raise.to.version} said`);
        commit(`Make the site for Konzilo ${path.names}`);
      }
      say(`${path.names ? `naming ${path.names} in the site's files, and ` : ''}raising ${called(design)} by konzilo up`);
      const raised = await runs(['up', '--wait-timeout', '600'], { settings });
      said.push(raised.stderr);
      assert.ok(said.some((one) => one.includes(took)), said.join(''));
      assert.doesNotMatch(raised.stderr, /: warning: /);
    });

    test('runs each service the release starts, on the image it names', async () => {
      assert.deepEqual(await off(releases.images.to, await servicesNow(), ran), []);
    });

    test('holds what it held: its people, its source, its posts, its visitors\' records, its backup and its own files', async () => {
      const lost = await settled(`what ${called(design)} held`, async () => lostIn(held, await everything(), { names: path.names, brought, written }), { say });
      assert.deepEqual(lost, []);
    });

    test('draws its pages by the names Konzilo has now, in its own styles too', async () => {
      assert.deepEqual(await formerlyNamed(site, known.meets), []);
    });

    test('publishes a save', async () => {
      await publishes(site, await signIn(site, known.people[1]), 'Written after the raise');
    });

    test('locks people\'s second factors with a key of the site\'s own, by which they sign in, after a restart too', async () => {
      await signedInByItsOwnKey('after the raise');
      await runs(['compose', 'stop']);
      await runs(['up', '--wait-timeout', '600'], { settings: { KONZILO_SIGNING_PUBLIC_KEY: releases.keys.to } });
      await signedInByItsOwnKey('after a restart');
    });

    if (design === 'built-in') test('does so once the backup made before the raise is restored', async () => {
      const [{ snapshots }] = held.backup;
      say(`restoring ${called(design)} from the backup made before the raise`);
      const settings = { KONZILO_SIGNING_PUBLIC_KEY: releases.keys.to };
      await runs(['restore', snapshots.at(-1).id, '--replace'], { settings });
      await runs(['up', '--wait-timeout', '600'], { settings });
      await signedInByItsOwnKey('after the restore');
    });

    if (design === 'own') test('would be told of, had it lost a consent record', async () => {
      const [id] = known.consentIds;
      await runs(['compose', 'exec', '-T', 'editors', 'node', '-e', `const { DatabaseSync } = require('node:sqlite'); new DatabaseSync('/service-data/service.sqlite').prepare('DELETE FROM consent_record WHERE consent_id = ?').run('${id}');`]);
      const [record] = held.consentRecords;
      assert.deepEqual(lostIn(held, await everything(), { names: path.names, brought, written }), [`the consent record ${id} of ${record.chosen} is gone`]);
    });
  });
});
