// Sites on servers of their own raised from the release before (ADR 0014), each as whoever runs the
// server takes a release: installed by the line of the release before, with a backup destination, its
// schedule and its key; filled with one of each thing a raise has to keep (raise/lib/filled.js); and
// raised to this checkout's release by the path the two releases allow (raise/lib/plan.js): two sites,
// each on a server, side by side where the lab has room for both, else one after the other, since each
// gives its server back as soon as its own tests are done.
//
//   on the built-in templates   a release that does not come up first, which the release before brings
//                               back from, and then, across a major, the owner's
//                               `konzilo update --major`
//   on templates of its own     from its site repository, whose templates the release before wrote
//                               out, a dataset and a component of its own declared in them: across a
//                               major, a commit of the developer's that names the new one and changes
//                               what the release says is to change (raise/lib/made-for.js), and then
//                               `konzilo update`
//
// Within a major both sites take it by the update timer, where the release before sets one up, else by
// `konzilo update`. After each, every service the release starts runs, on the image it names, and
// after the one brought back each is on the image from before; and each site is held to what a raise
// keeps (raise/lib/kept.js): what it answers its people and its visitors (raise/lib/held.js), its
// backup's snapshots (raise/lib/backed-up.js) and its own files; its pages hold no name of a class or
// a custom property that Konzilo had before (raise/lib/drawn.js); and a save reaches the public page.
//
//   npm run server                              beside the site test's file, once that has its servers,
//                                               in a run with no focus
//   npm run server -- --focus raise             this file alone
//   npm run server -- --focus raise-within      this file alone, from this checkout's release to the
//                                               stand-in of its next patch, the path within a major
//
// with the environment server/site.test.js says, and always the staging CA, so that a release's run
// takes no production certificate for it. The release before is fetched from the release address with
// no token, each file checked against compose/image-signing-key.pub, by whoever starts the run, which
// hands it over by KONZILO_RAISE_BEFORE (raise/lib/releases.js), else by this file; its images come from
// its own registry. The servers and their names go whatever happened.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test as nodeTest } from 'node:test';
import { fileURLToPath } from 'node:url';

import { standInMail } from '../acceptance/lib/own-server.js';
import { freePort } from '../acceptance/lib/taken-port.js';
import { backedUp, backupOf } from '../raise/lib/backed-up.js';
import { broughtForward } from '../raise/lib/brought.js';
import { commandIn } from '../raise/lib/command.js';
import { fetchBy } from '../raise/lib/fetch-by.js';
import { fill, linkTo, ownFiles, publishes } from '../raise/lib/filled.js';
import { formerlyNamed } from '../raise/lib/drawn.js';
import { countOf, heldBy, UNREAD } from '../raise/lib/held.js';
import { lostIn, notWhole, servicesOff } from '../raise/lib/kept.js';
import { makeFor } from '../raise/lib/made-for.js';
import { comeIn, signIn } from '../raise/lib/person.js';
import { pathOf } from '../raise/lib/plan.js';
import { handedBefore, releasesOf, takenBefore } from '../raise/lib/releases.js';
import { runningIn } from '../raise/lib/running.js';
import { settled } from '../raise/lib/settled.js';
import { givenRun } from '../scripts/gate-report.js';
import { runFolder } from '../scripts/run-folders.js';
import { majorOf } from '../src/launcher/pick.js';
import { commandOf } from '../src/launcher/store.js';
import { handedReleases, inputOf } from './lib/candidate.js';
import { siteNames } from './lib/certificates.js';
import { labFrom, leftOf, made as makings } from './lib/lab.js';
import { lookupsLine, lookupsOf } from './lib/lookups.js';
import { asOwner, compose, install, PLACES, reached } from './lib/prepare.js';
import { summaryOf, timerOf } from './lib/record.js';
import { makeReleases } from './lib/release.js';
import { remoteServer } from './lib/remote.js';
import { asking, certificateAuthority, removedOnce, until } from './lib/run.js';
import { focusFrom, outside, RAISE_TESTS } from './lib/scenarios.js';
import { siteRepository } from './lib/site-repository.js';
import { standing } from './lib/standing.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const { directory: CA, trusted: TRUSTED } = certificateAuthority(core, {});
const focus = focusFrom(process.env);
const run = givenRun();
const SITE = 'site';
const ADMIN = { login: 'adam', name: 'Adam Admin', email: 'adam@example.org' };
const PASSWORD = 'The-first-Admin-chose-this-1';
const TIMER = 'konzilo-auto-update';
const DESIGNS = ['built-in', 'own'];
const { site: folder } = PLACES;
const called = (design) => (design === 'own' ? 'the site on templates of its own' : 'the site on the built-in templates');
// The folder on a server that stands for the backup's destination, which `backup` alone mounts.
const DESTINATION = `${PLACES.shared}/destination`;

describe('sites on servers of their own, raised from the release before', { skip: outside(focus, 'raise'), concurrency: true }, () => {
  const work = runFolder('raise-test');
  const log = process.env.KONZILO_TEST_LOG ? `${process.env.KONZILO_TEST_LOG}.raise` : join(tmpdir(), `konzilo-raise-test-${process.pid}.log`);
  const say = (line) => {
    appendFileSync(log, `\n# ${new Date().toISOString()} ${line}\n`);
    console.log(`raise: ${line}`);
  };
  const timer = timerOf({ file: 'raise', run });
  let lab;
  let raise;
  let releases;
  let made;
  let repository;
  // Each site by its design: { making, names, address, tunnels, remote, site }, what it has in the
  // lab, its hosts' names, its own release address, the ways to and from its server, the server and
  // the site as raise/lib/filled.js takes one; `path`, the path it takes; and { known, ran, held,
  // brought, written }, what it is read by, what it ran and held before the raise, what the new
  // release's own steps are to change of its source, and what its developer writes in its own files.
  const sites = {};
  const lookups = lookupsOf({ file: 'raise', zoneName: () => lab.names.zone, note: (mark, line) => {
    run?.mark(mark);
    say(line);
  } });
  const ask = asking(TRUSTED, { find: lookups.find });

  // Removes the server of the site of `design` and its names, once its own tests are done, so that the
  // room it had in the lab is the other's, where that waits for some.
  const removeSite = async (design) => {
    const one = sites[design];
    if (!one) return;
    for (const tunnel of one.tunnels.splice(0)) tunnel.close();
    await (one.removal ??= one.making.remove());
  };
  const removeAll = removedOnce(async () => {
    try {
      const failed = (await Promise.allSettled(DESIGNS.map(removeSite))).find(({ status }) => status === 'rejected');
      if (failed) throw failed.reason;
    } finally {
      repository?.remove();
      for (const { address } of Object.values(sites)) await address?.close();
      made?.remove();
    }
    rmSync(work, { recursive: true, force: true });
  });

  const nameOf = (design) => (design === 'own' ? `${lab.label}-own` : lab.label);

  // Makes the site of `design`, `own` or `built-in`, on a server of its own, by the line of the release before,
  // and fills it.
  const siteOn = async (design) => {
    const server = nameOf(design);
    const names = siteNames(`${design === 'own' ? 'own.' : ''}${lab.label}.${lab.names.zone}`);
    const making = makings(lab, { log: say });
    const one = sites[design] = { making, names, tunnels: [], address: await releases.open() };
    const key = join(work, server);
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', `${server}-key`, '-f', key]);
    const { ipv4 } = await timer.time('setup', 'servers', () => making.server(server, readFileSync(`${key}.pub`, 'utf8').trim(), { ipv6: false }));
    await timer.time('setup', 'names', () => making.point(Object.values(names), ipv4));
    // A list of known hosts of each server's own: where the lab has room for one at a time, the later is
    // often given the address of the earlier, whose key it does not have.
    const remote = one.remote = remoteServer({ address: ipv4, key, knownHosts: `${key}-known_hosts`, log });
    await timer.time('setup', 'servers', () => remote.reachable());
    await remote.run(`mkdir -p -m 0700 ${PLACES.test} && mkdir -p -m 0755 ${PLACES.shared} && install -d -m 0777 ${DESTINATION}`, { quiet: true });
    await remote.write(`${PLACES.shared}/server-test.yaml`, ['services:', ...standInMail({ page: '127.0.0.1:8025:8025' }), '  backup:', '    volumes:', `      - ${DESTINATION}:/destination`, ''].join('\n'));
    await remote.write(`${PLACES.shared}/to.pub`, readFileSync(releases.keys.to, 'utf8'), '0644');
    await remote.write(`${PLACES.test}/certificate-roots.pem`, TRUSTED.join('\n'));
    const ports = [made.port, one.address.port, ...(design === 'own' ? [repository.port] : [])];
    one.tunnels.push(await remote.reverse(Object.fromEntries(ports.map((port) => [port, port]))));
    await timer.time('setup', 'names', () => making.served());
    say(`installing ${called(design)} by the line of Konzilo ${raise.from}`);
    const installed = await timer.time('setup', 'install', () => install(remote, releases.before.line, [
      ...(design === 'own' ? ['--repository', repository.address] : []),
      '--public-host', names.site,
      '--admin-host', names.admin,
      '--certificate-email', `${lab.label}@${lab.names.zone}`,
      '--certificate-ca', CA,
      '--certificate-roots', `${PLACES.test}/certificate-roots.pem`,
      '--smtp', 'stand-in-mail:1025',
      '--smtp-protocol', 'smtp',
      '--mail-from', `konzilo@${names.site}`,
      '--first-admin-username', ADMIN.login,
      '--first-admin-name', ADMIN.name,
      '--first-admin-email', ADMIN.email,
      '--backup', '/destination/site',
      '--backup-level', 'standard',
      '--setting', `COMPOSE_FILE=${PLACES.shared}/server-test.yaml`,
      '--setting', `KONZILO_RELEASE_ADDRESS=${one.address.address}`,
    ], { publicKey: readFileSync(releases.keys.before, 'utf8') }));
    assert.equal(installed.status, 0, installed.said);
    // The test raises the site at its own moment, so the timer, where the release before sets one up,
    // takes nothing until then.
    const { timer: timed } = releases.before;
    if (timed) {
      assert.equal(await quiet(one, `systemctl is-enabled ${TIMER}.timer || true`), 'enabled', `the timer the line of Konzilo ${raise.from} sets up`);
      await owns(one, 'konzilo auto-update off');
    }
    one.path = pathOf({ from: raise.from, to: raise.to.version, design, place: 'server', timer: timed });
    const port = await freePort();
    one.tunnels.push(await remote.tunnel({ [port]: 8025 }));
    one.site = { origin: { site: `https://${names.site}`, admin: `https://${names.admin}`, git: `https://${names.git}` }, get: fetchBy(ask, { say }), repository: `${SITE}/source` };
    await timer.time('setup', 'certificates', () => certified(one));

    say(`filling ${called(design)}`);
    const mailbox = `http://127.0.0.1:${port}`;
    await timer.time('setup', 'filling', async () => {
      const admin = await comeIn(one.site, { login: ADMIN.login, password: PASSWORD }, await linkTo(mailbox, ADMIN.email));
      one.known = await fill(one.site, { admin, mailbox, description: JSON.parse(readFileSync(join(design === 'own' ? repository.work : releases.before.templates, 'site-description.json'), 'utf8')) });
      await backedUp(composeIn(one));
    });
    assert.deepEqual(await off(one, releases.images.before), [], `${called(design)} runs Konzilo ${raise.from}`);
    one.ran = await running(one);
    assert.deepEqual(await settled(`all ${called(design)} was filled with`, async () => notWhole(one.held = await everything(one)), { within: 120_000, say }), []);
    one.brought = await broughtForward(one.site, await signIn(one.site, one.known.people[0]), one.held.source, { builtIn: design === 'built-in' });
    say(`${called(design)} holds ${countOf(one.held)}`);
  };

  const quiet = async ({ remote }, script) => (await remote.run(script, { quiet: true })).trim();
  // What `command` said, run in the site's folder as the account that owns the site, which ended well.
  const owns = async ({ remote }, command) => {
    const { status, said } = await asOwner(remote, command);
    assert.equal(status, 0, said);
    return said.trim();
  };
  const inUse = async (one) => (await owns(one, 'konzilo --version')).split('\n').at(-1);
  // A certificate for each of the site's names, which comes a moment after a start that has none.
  const certified = async ({ names }) => {
    for (const name of Object.values(names)) await until(`a certificate for ${name}`, async () => (await ask({ name, path: name === names.git ? '/api/healthz' : '/' })).status > 0, 600_000, 5000);
  };
  // The site's own files, each its SHA-256 by its path, its server.env among them, but Git's, and its
  // package.json as parsed.
  const filesOf = async (one) => ({
    files: Object.fromEntries((await quiet(one, `cd ${folder} && find . -path ./.git -prune -o -type f -print0 | sort -z | xargs -0 sha256sum`)).split('\n').map((line) => [line.slice(68), line.slice(0, 64)])),
    manifest: JSON.parse(await quiet(one, `cat ${folder}/package.json`)),
  });
  const composeIn = (one) => (command) => compose(one.remote, folder, command, { quiet: true });
  // What each of the site's services runs, but the test's own.
  const mine = (service) => service !== 'stand-in-mail';
  const running = async (one) => Object.fromEntries(Object.entries(await runningIn(SITE, (script) => quiet(one, script))).filter(([service]) => mine(service)));
  // What of the site's services is not the release whose images are `wanted`, once they have settled.
  const off = async (one, wanted) => {
    const services = (await composeIn(one)('config --services')).trim().split('\n').filter(mine);
    return settled('every service', async () => servicesOff({ running: await running(one), before: one.ran, wanted, services }), { within: 120_000, say });
  };
  const everything = async (one) => ({ ...await heldBy(one.site, one.known), backup: await backupOf(composeIn(one)), ...await filesOf(one) });
  // What the site `one` has lost of what it held, `more` as lostIn() takes it: the major its files were
  // to name, what the release's own steps were to change, and what its developer wrote.
  const lost = (one, more = {}) => settled(`what ${one.names.site} held`, async () => lostIn(one.held, await everything(one), more), { say });
  // Publishes `version` at the site's own release address.
  const publish = (one, version) => one.address.publish(`v${version}`);
  // The option that names the key of the release raised to, where the server holds another.
  const withKey = () => (readFileSync(releases.keys.to, 'utf8').trim() === readFileSync(releases.keys.before, 'utf8').trim() ? '' : ` --key ${PLACES.shared}/to.pub`);

  before(async () => {
    lab = labFrom(process.env, 'raise');
    run?.mark({ mark: 'lab', file: 'raise', label: lab.label });
    say(`the log is ${log}; making ${DESIGNS.map(nameOf).join(' and ')} below ${lab.names.zone}, ${lab.servers.where}, with Let's Encrypt's staging CA`);
    const taken = process.env.KONZILO_RAISE_BEFORE ? handedBefore(process.env.KONZILO_RAISE_BEFORE) : await takenBefore({ within: focus === 'raise-within', core, folder: work, say });
    raise = taken.raise;
    say(`from Konzilo ${raise.from} to ${raise.to.version}, and first to ${raise.broken}, which does not come up`);
    const wanted = [...(raise.made ? [{ version: raise.from, role: raise.made }] : []), raise.to, { version: raise.broken, role: 'after' }].map((one) => ({ ...one, scan: false }));
    made = process.env.KONZILO_SERVER_RELEASES
      ? handedReleases(process.env.KONZILO_SERVER_RELEASES, { wanted, input: inputOf(core), publicKey: process.env.KONZILO_SIGNING_PUBLIC_KEY || join(core, 'compose/image-signing-key.pub') })
      : await timer.time('setup', 'images', () => makeReleases({ core, name: `konzilo-server-test-${lab.label}`, versions: wanted, say }));
    releases = releasesOf({ taken, made, core, work: mkdtempSync(join(work, 'releases-')) });
    // The site repository, which the release before's own command makes, as its developer has it.
    const address = await releases.open();
    try {
      const store = join(work, 'store');
      const konzilo = commandIn(releases.before.package, { KONZILO_STORE: store, KONZILO_RELEASE_ADDRESS: address.address, KONZILO_SIGNING_PUBLIC_KEY: releases.keys.before });
      mkdirSync(join(work, 'nowhere'));
      const taken = await konzilo(['--version'], { cwd: join(work, 'nowhere') });
      assert.equal(taken.status, 0, taken.stderr);
      repository = await siteRepository({ core: dirname(dirname(commandOf(store, raise.from))), name: SITE, version: raise.from });
      repository.commit('Declare a dataset and a component, with what shows them', (files) => {
        for (const [path, change] of Object.entries(ownFiles(releases.before.name))) writeFileSync(join(files, path), change(existsSync(join(files, path)) ? readFileSync(join(files, path), 'utf8') : null));
      });
    } finally {
      await address.close();
    }
  }, { timeout: 3_600_000 });

  after(async () => {
    const failed = await timer.time('cleanup', 'removal', () => removeAll()).then(() => null, (error) => error);
    let left = [];
    if (lab) {
      for (const design of DESIGNS) await lab.servers.remove({ name: nameOf(design) });
      left = await leftOf(lab);
    }
    for (const line of [...summaryOf(timer.marks), lookupsLine(lookups.marks)].filter(Boolean)) say(line);
    if (failed) throw failed;
    assert.deepEqual(left, [], 'nothing of the run left in the lab');
    say(`removed the servers and their names; not looked at: ${UNREAD.join(', ')}, and, on the built-in templates, a dataset and a component of the site's own`);
  }, { timeout: 600_000 });

  for (const design of DESIGNS) {
    describe(called(design), { concurrency: false }, () => {
      const test = standing(nodeTest, RAISE_TESTS[design]);

      before(() => siteOn(design), { timeout: 5_400_000 });

      after(async () => {
        const { remote } = sites[design] ?? {};
        if (remote) await compose(remote, folder, 'logs --no-color', { quiet: true }).then((said) => appendFileSync(log, `\n# Compose's logs of ${called(design)}\n${said}`), () => {});
        await timer.time('cleanup', 'removal', () => removeSite(design), { of: design });
      }, { timeout: 600_000 });

      if (design === 'built-in') {
        test('is brought back from a release that does not come up, every service on the image it ran before, with all it held', { key: 'brought back' }, async () => {
          const one = sites[design];
          publish(one, raise.broken);
          say(`raising ${called(design)} to ${raise.broken}, which does not come up`);
          const { status, said } = await asOwner(one.remote, `konzilo update --major ${majorOf(raise.broken)}${withKey()}`);
          assert.equal(status, 3, said);
          one.address.withdraw(`v${raise.broken}`);
          assert.deepEqual(await off(one, releases.images.before), []);
          assert.equal(await inUse(one), raise.from);
          await certified(one);
          assert.deepEqual(await lost(one), []);
        });
      }

      test('takes the release by the path the release before knows, and runs each service it starts, on the image it names', { key: 'raised' }, async () => {
        const one = sites[design];
        const { way, names } = one.path;
        if (way === 'files') {
          const { written, step } = await makeFor(repository.work, names);
          one.written = written;
          if (step) one.brought = await broughtForward(one.site, await signIn(one.site, one.known.people[0]), one.held.source, { step });
          repository.commit(`Make the site for Konzilo ${names}`, () => {});
        }
        if (way === 'timer') {
          if (withKey()) await quiet(one, `cp ${PLACES.shared}/to.pub /etc/konzilo/image-signing-key.pub`);
          // A window of two hours around the hour it is, in the server's time, for a minor.
          const hour = Number(await quiet(one, 'date +%-H'));
          const window = [23, 25].map((more) => `${String((hour + more) % 24).padStart(2, '0')}:00`).join('-');
          await owns(one, `sed -i '/^KONZILO_AUTO_UPDATE_WINDOW=/d' server.env && echo 'KONZILO_AUTO_UPDATE_WINDOW=${window}' >> server.env && konzilo auto-update take`);
          Object.assign(one.held, await filesOf(one));
        }
        publish(one, raise.to.version);
        say(`raising ${called(design)} to ${raise.to.version}, by ${way}`);
        if (way === 'timer') {
          await one.remote.run(`systemctl start ${TIMER}.service`);
          await until(`${raise.to.version} in use`, async () => (await inUse(one)) === raise.to.version, 1_800_000, 5000);
        } else {
          const option = { owner: ` --major ${names}`, update: ' --release-only' }[way] ?? '';
          const { status, said } = await asOwner(one.remote, `konzilo update${option}${withKey()}`);
          assert.equal(status, 0, said);
          assert.doesNotMatch(said, /: warning: /);
        }
        assert.equal(await inUse(one), raise.to.version);
        assert.deepEqual(await off(one, releases.images.to), []);
        run?.mark({ mark: 'reached', file: 'raise', ...(await reached(one.remote, raise.to.version)) });
      });

      test('holds what it held: its people, its source, its posts, its visitors\' records, its backup and its own files, and draws its pages by the names Konzilo has now', { key: 'kept' }, async () => {
        const one = sites[design];
        assert.deepEqual(await lost(one, { names: one.path.names, brought: one.brought, written: one.written }), []);
        assert.deepEqual(await formerlyNamed(one.site, one.known.meets), []);
      });

      test('publishes a save', { key: 'saves' }, async () => {
        const one = sites[design];
        await publishes(one.site, await signIn(one.site, one.known.people[1]), 'Written after the raise');
      });
    });
  }
});
