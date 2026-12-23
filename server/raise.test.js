// Sites on servers of their own raised from the release before (ADR 0014), each as whoever runs the
// server takes a release: installed by the line of the release before, filled with posts, people with
// a second factor each, submissions and consent records, and raised to this checkout's release by
// the path the two releases allow (raise/lib/plan.js): two sites, each on a server, side by side.
//
//   on the built-in design   a release that does not come up first, which the release before brings
//                            back from, and then, across a major, the owner's `konzilo update --major`
//   on a design of its own   from its site repository, whose templates the release before wrote out:
//                            across a major, a commit of the developer's that names the new one, and
//                            then `konzilo update`
//
// Within a major both sites take it by the update timer, where the release before has one, else by
// `konzilo update`. After each, the whole map of service to image is the release's, and after the one
// brought back it is the map from before; and each site is held to what a raise keeps
// (raise/lib/kept.js): each person signs in with the same second factor, every post is as it was and
// published, the submissions and the consent records are there, the site's files are as they were
// but those the path changes, and a save reaches the public page.
//
//   npm run server                              beside the site test's file, in a run with no focus
//   npm run server -- --focus raise             this file alone
//   npm run server -- --focus raise-within      this file alone, from this checkout's release to the
//                                               stand-in of its next patch, the path within a major
//
// with the environment server/site.test.js says, and always the staging CA, so that a release's run
// takes no production certificate for it. The release before is fetched from the release address with
// no token, each file checked against compose/image-signing-key.pub, and its images come from its own
// registry. The servers and their names go whatever happened.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test as nodeTest } from 'node:test';
import { fileURLToPath } from 'node:url';

import { standInMail } from '../acceptance/lib/own-server.js';
import { freePort } from '../acceptance/lib/taken-port.js';
import { commandIn } from '../raise/lib/command.js';
import { fetchBy } from '../raise/lib/fetch-by.js';
import { fill, heldBy, linkTo, publishes } from '../raise/lib/filled.js';
import { imagesOff, lostIn } from '../raise/lib/kept.js';
import { comeIn, signIn } from '../raise/lib/person.js';
import { pathOf } from '../raise/lib/plan.js';
import { planned, releasesOf } from '../raise/lib/releases.js';
import { runningIn } from '../raise/lib/running.js';
import { givenRun } from '../scripts/gate-report.js';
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

describe('sites on servers of their own, raised from the release before', { skip: outside(focus, 'raise'), concurrency: true }, () => {
  const work = mkdtempSync(join(tmpdir(), 'konzilo-raise-test-'));
  const log = process.env.KONZILO_TEST_LOG ? `${process.env.KONZILO_TEST_LOG}.raise` : join(tmpdir(), `konzilo-raise-test-${process.pid}.log`);
  const say = (line) => {
    appendFileSync(log, `\n# ${new Date().toISOString()} ${line}\n`);
    console.log(`raise: ${line}`);
  };
  const timer = timerOf({ file: 'raise', run });
  let lab;
  let making;
  let raise;
  let releases;
  let made;
  let repository;
  // Each site by its design: { names, address, tunnels, remote, site }, its hosts' names, its own
  // release address, the ways to and from its server, the server and the site as raise/lib/filled.js
  // takes one; { timed, path }, whether the release before has a timer and the path it takes; and
  // { known, images, held }, the people it is read by, and what it ran and held before the raise.
  const sites = {};
  const lookups = lookupsOf({ file: 'raise', zoneName: () => lab.names.zone, note: (mark, line) => {
    run?.mark(mark);
    say(line);
  } });
  const ask = asking(TRUSTED, { find: lookups.find });

  const removeAll = removedOnce(async () => {
    for (const { tunnels } of Object.values(sites)) for (const tunnel of tunnels) tunnel.close();
    try {
      await making?.remove();
    } finally {
      repository?.remove();
      for (const { address } of Object.values(sites)) await address?.close();
      made?.remove();
    }
    rmSync(work, { recursive: true, force: true });
  });

  const nameOf = (design) => (design === 'own' ? `${lab.label}-own` : lab.label);

  // Makes the site on the design `design`, on a server of its own, by the line of the release before,
  // and fills it.
  const siteOn = async (design) => {
    const server = nameOf(design);
    const names = siteNames(`${design === 'own' ? 'own.' : ''}${lab.label}.${lab.names.zone}`);
    const one = sites[design] = { names, tunnels: [], address: await releases.open() };
    const key = join(work, server);
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', `${server}-key`, '-f', key]);
    const { ipv4 } = await timer.time('setup', 'servers', () => making.server(server, readFileSync(`${key}.pub`, 'utf8').trim(), { ipv6: false }));
    await timer.time('setup', 'names', () => making.point(Object.values(names), ipv4));
    const remote = one.remote = remoteServer({ address: ipv4, key, knownHosts: join(work, 'known_hosts'), log });
    await timer.time('setup', 'servers', () => remote.reachable());
    await remote.run(`mkdir -p -m 0700 ${PLACES.test} && mkdir -p -m 0755 ${PLACES.shared}`, { quiet: true });
    await remote.write(`${PLACES.shared}/server-test.yaml`, ['services:', ...standInMail({ page: '127.0.0.1:8025:8025' }), ''].join('\n'));
    await remote.write(`${PLACES.shared}/to.pub`, readFileSync(releases.keys.to, 'utf8'), '0644');
    await remote.write(`${PLACES.test}/certificate-roots.pem`, TRUSTED.join('\n'));
    const ports = [made.port, one.address.port, ...(design === 'own' ? [repository.port] : [])];
    one.tunnels.push(await remote.reverse(Object.fromEntries(ports.map((port) => [port, port]))));
    await timer.time('setup', 'names', () => making.served());
    say(`installing the site on ${design === 'own' ? 'a design of its own' : 'the built-in design'} by the line of Konzilo ${raise.from}`);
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
      '--backup', 'none',
      '--setting', `COMPOSE_FILE=${PLACES.shared}/server-test.yaml`,
      '--setting', `KONZILO_RELEASE_ADDRESS=${one.address.address}`,
    ], { publicKey: readFileSync(releases.keys.before, 'utf8') }));
    assert.equal(installed.status, 0, installed.said);
    // The test raises the site at its own moment, so the timer, where the release before has one,
    // takes nothing until then.
    one.timed = await quiet(one, `systemctl cat ${TIMER}.timer >/dev/null 2>&1 && echo yes || true`) === 'yes';
    if (one.timed) await owns(one, 'konzilo auto-update off');
    one.path = pathOf({ from: raise.from, to: raise.to.version, design, place: 'server', timer: one.timed });
    const port = await freePort();
    one.tunnels.push(await remote.tunnel({ [port]: 8025 }));
    one.site = { origin: { site: `https://${names.site}`, admin: `https://${names.admin}`, git: `https://${names.git}` }, get: fetchBy(ask), repository: `${SITE}/source` };
    await timer.time('setup', 'certificates', () => certified(one));

    say(`filling the site on ${design === 'own' ? 'a design of its own' : 'the built-in design'}`);
    const mailbox = `http://127.0.0.1:${port}`;
    await timer.time('setup', 'filling', async () => {
      const admin = await comeIn(one.site, { login: ADMIN.login, password: PASSWORD }, await linkTo(mailbox, ADMIN.email));
      one.known = await fill(one.site, { admin, mailbox });
    });
    one.images = await running(one);
    assert.deepEqual(imagesOff({ running: one.images, before: [], wanted: releases.images.before }), [], `the site runs Konzilo ${raise.from}`);
    one.held = await everything(one);
    say(`it holds ${one.held.people.length} people, ${one.held.posts.length} posts, ${one.held.submissions.length} submissions and ${one.held.consentRecords.length} consent records`);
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
  // The site's own files, each its SHA-256 by its path, its server.env among them, but Git's.
  const filesOf = async (one) => Object.fromEntries((await quiet(one, `cd ${folder} && find . -path ./.git -prune -o -type f -print0 | sort -z | xargs -0 sha256sum`)).split('\n').map((line) => [line.slice(68), line.slice(0, 64)]));
  // The image each of the site's services runs, but the test's own.
  const running = async (one) => {
    const { 'stand-in-mail': mail, ...images } = await runningIn(SITE, (script) => quiet(one, script));
    return images;
  };
  const everything = async (one) => ({ ...await heldBy(one.site, one.known), files: await filesOf(one) });
  // What the site `one` has lost of what it held, `changes` the files that were to change. A build of
  // the release's own may still be under way as its hosts answer, so it is asked until nothing is.
  const lost = async (one, changes) => {
    let left = null;
    await until('state with nothing lost', async () => {
      left = lostIn(one.held, await everything(one), { changes });
      return left.length === 0;
    }, 300_000).catch((error) => {
      if (left === null) throw error;
    });
    return left;
  };
  // Publishes `version` at the site's own release address.
  const publish = (one, version) => one.address.publish(`v${version}`);
  // The option that names the key of the release raised to, where the server holds another.
  const withKey = () => (readFileSync(releases.keys.to, 'utf8').trim() === readFileSync(releases.keys.before, 'utf8').trim() ? '' : ` --key ${PLACES.shared}/to.pub`);

  before(async () => {
    lab = labFrom(process.env, 'raise');
    run?.mark({ mark: 'lab', file: 'raise', label: lab.label });
    say(`the log is ${log}; making ${DESIGNS.map(nameOf).join(' and ')} below ${lab.names.zone}, ${lab.servers.where}, with Let's Encrypt's staging CA`);
    making = makings(lab, { log: say });
    raise = await planned({ within: focus === 'raise-within', say });
    say(`from Konzilo ${raise.from} to ${raise.to.version}, and first to ${raise.broken}, which does not come up`);
    const wanted = [...(raise.made ? [{ version: raise.from, role: raise.made }] : []), raise.to, { version: raise.broken, role: 'after' }].map((one) => ({ ...one, scan: false }));
    made = process.env.KONZILO_SERVER_RELEASES
      ? handedReleases(process.env.KONZILO_SERVER_RELEASES, { wanted, input: inputOf(core), publicKey: process.env.KONZILO_SIGNING_PUBLIC_KEY || join(core, 'compose/image-signing-key.pub') })
      : await timer.time('setup', 'images', () => makeReleases({ core, name: `konzilo-server-test-${lab.label}`, versions: wanted, say }));
    releases = await releasesOf({ raise, made, core, work, say });
    // The site repository, which the release before's own command makes, as its developer has it.
    const address = await releases.open();
    try {
      const store = join(work, 'store');
      const konzilo = commandIn(releases.before.package, { KONZILO_STORE: store, KONZILO_RELEASE_ADDRESS: address.address, KONZILO_SIGNING_PUBLIC_KEY: releases.keys.before });
      mkdirSync(join(work, 'nowhere'));
      const taken = await konzilo(['--version'], { cwd: join(work, 'nowhere') });
      assert.equal(taken.status, 0, taken.stderr);
      repository = await siteRepository({ core: dirname(dirname(commandOf(store, raise.from))), name: SITE, version: raise.from });
    } finally {
      await address.close();
    }
  }, { timeout: 3_600_000 });

  after(async () => {
    try {
      for (const [design, one] of Object.entries(sites)) {
        if (one.remote) await compose(one.remote, folder, 'logs --no-color', { quiet: true }).then((said) => appendFileSync(log, `\n# Compose's logs on the ${design} design\n${said}`), () => {});
      }
    } finally {
      const failed = await timer.time('cleanup', 'removal', () => removeAll()).then(() => null, (error) => error);
      let left = [];
      if (lab) {
        for (const design of DESIGNS) await lab.servers.remove({ name: nameOf(design) });
        left = await leftOf(lab);
      }
      for (const line of [...summaryOf(timer.marks), lookupsLine(lookups.marks)].filter(Boolean)) say(line);
      if (failed) throw failed;
      assert.deepEqual(left, [], 'nothing of the run left in the lab');
      say('removed the servers and their names');
    }
  }, { timeout: 600_000 });

  for (const design of DESIGNS) {
    describe(design === 'own' ? 'a site on a design of its own' : 'a site on the built-in design', { concurrency: false }, () => {
      const test = standing(nodeTest, RAISE_TESTS[design]);

      before(() => siteOn(design), { timeout: 5_400_000 });

      if (design === 'built-in') {
        test('is brought back from a release that does not come up, every service on the image it ran before, with all it held', { key: 'brought back' }, async () => {
          const one = sites[design];
          publish(one, raise.broken);
          say(`raising the site on the built-in design to ${raise.broken}, which does not come up`);
          const { status, said } = await asOwner(one.remote, `konzilo update --major ${majorOf(raise.broken)}${withKey()}`);
          assert.equal(status, 3, said);
          one.address.withdraw(`v${raise.broken}`);
          assert.deepEqual(await running(one), one.images);
          assert.equal(await inUse(one), raise.from);
          await certified(one);
          assert.deepEqual(await lost(one, []), []);
        });
      }

      test('takes the release by the path the release before knows, and runs the image it names for each service', { key: 'raised' }, async () => {
        const one = sites[design];
        const { way, names } = one.path;
        if (way === 'files') repository.nameMajor(names);
        if (way === 'timer') {
          if (withKey()) await quiet(one, `cp ${PLACES.shared}/to.pub /etc/konzilo/image-signing-key.pub`);
          // A window of two hours around the hour it is, in the server's time, for a minor.
          const hour = Number(await quiet(one, 'date +%-H'));
          const window = [23, 25].map((more) => `${String((hour + more) % 24).padStart(2, '0')}:00`).join('-');
          await owns(one, `sed -i '/^KONZILO_AUTO_UPDATE_WINDOW=/d' server.env && echo 'KONZILO_AUTO_UPDATE_WINDOW=${window}' >> server.env && konzilo auto-update take`);
          one.held.files = await filesOf(one);
        }
        publish(one, raise.to.version);
        say(`raising the site on ${design === 'own' ? 'a design of its own' : 'the built-in design'} to ${raise.to.version}, by ${way}`);
        if (way === 'timer') {
          await one.remote.run(`systemctl start ${TIMER}.service`);
          await until(`${raise.to.version} in use`, async () => (await inUse(one)) === raise.to.version, 1_800_000, 5000);
        } else {
          const { status, said } = await asOwner(one.remote, `konzilo update${way === 'owner' ? ` --major ${names}` : ''}${withKey()}`);
          assert.equal(status, 0, said);
        }
        assert.equal(await inUse(one), raise.to.version);
        assert.deepEqual(imagesOff({ running: await running(one), before: Object.keys(one.images), wanted: releases.images.to }), []);
        run?.mark({ mark: 'reached', file: 'raise', ...(await reached(one.remote, raise.to.version)) });
      });

      test('holds what it held: each person by the same second factor, every post published as it was, the submissions, the consent records and its own files', { key: 'kept' }, async () => {
        const one = sites[design];
        assert.deepEqual(await lost(one, one.path.changes), []);
      });

      test('publishes a save', { key: 'saves' }, async () => {
        const one = sites[design];
        await publishes(one.site, await signIn(one.site, one.known.people[1]), 'Written after the raise');
      });
    });
  }
});
