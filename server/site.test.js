// The server test (ADR 0002, ADR 0014): a site on a throwaway server of its own, with fresh names in
// a test zone, installed by the line that installs a site, compose/konzilo-install.sh, run with
// flags as anyone runs it, with no repository, so that the site is the server's own, on Konzilo's
// built-in templates, from a release of this checkout that the test makes as a release is made
// (ADR 0005, ADR 0011): the core's images for both platforms, in a registry the test runs on this
// machine, listed, scanned and signed, and the release's files, signed, at a release address the
// test serves from this machine, which the launcher the line installs takes the release from,
// having checked their signatures, with no checkout of the core on the server; the line checks the
// images' signatures and the lists of their contents against the public key before it starts them.
// It proves there what no local copy can:
// the server as the line prepares it, Docker with user namespaces, a firewall that lets in SSH, 80
// and 443 alone, for containers' published ports too, and unattended security updates, and a second
// run of the line that changes nothing;
// HTTPS on every host with a certificate from a public CA's ACME, checked against the CA's root and
// never ignored, Let's Encrypt's staging CA in an ordinary run and its production CA at a release;
// `www` leading to the public host for good and a foreign name refused; Forgejo's `__Host-`
// cookies; a seed with no person and no demo content; the first Admin's mail, to a stand-in SMTP
// server the test runs on the server, and their sign-in with a second factor; a second start that
// adds nobody; sign-in, save and publish in Chromium, on which the later stages stand, as the live
// run does them in all three engines (server/lib/live-part.js); the tag manager loaded once the
// site is launched, and not before; updates by `konzilo update` (ADR 0013), from
// stand-ins the test makes after this release, each after a trial build beside the live site: within
// the major, after a backup, which keeps the content, the people and their second factors, and the
// site's files byte for byte, on a site with a post its builds refuse already, and whose first
// build takes the trial's pages over; a repository named later whose developer's files take a newer
// major, which goes no further than the trial, the live site untouched, where its design does not
// build and where the release refuses a post the site shows, and whose version else does not come up,
// which brings the files, the folder's repository, none, and the release before it back together,
// its images service by service, and takes the backup in again, since that version had moved the
// service's data forward, with no save taken meanwhile that it loses; a backup by SFTP to a
// destination on a second throwaway server, restored onto that server by the line with the same answers and the backup's key and no
// repository, which takes the site's names, and the site's files from the backup, at the newest
// release of the major they name, older than the newest, which the restore hands itself to,
// making again the purge of a passage made after the backup, where the first Admin signs in with
// the same second factor (ADR 0099); there, root refused each command that changes the site, with
// nothing written in its home, and given the list of its backups by the release the site runs; a
// newer major said to be out, taken by the owner's --major, with a save made while its trial builds
// and one held while it moves the site's data there after it, and an older one refused, and the
// site's files from a repository named later, and a commit of it that names an older major refused;
// and a data source held to public addresses, by fetch and by node:http, but a private host the
// settings name, and to its own settings. It removes the servers and their names whatever happened.
//
// A test that stands on one that failed, or that was skipped for one, is skipped, saying which, and
// makes nothing: no release is published, no server installed and no name moved for it. What each
// stands on is told beside the stages, in server/lib/scenarios.js: from the update on, each test on
// those before it, but none on the check of another account, and in the install only what reads the
// first Admin or the post published in Chromium. Every other test runs, so that it gives evidence
// of its own. In a run with the production CA, a red here ends the run before the budgets' server
// is made (server/lib/files.js).
//
//   npm run server                              with server/budgets.test.js after it
//   npm run server -- --focus <scenario>        its stages up to one, a focused check, which
//                                               certifies no release (server/lib/scenarios.js)
//
// with, in its environment (server/lib/lab.js): KONZILO_TEST_SERVERS and its adapter's settings,
// such as HCLOUD_TOKEN; KONZILO_TEST_DNS and its adapter's, such as CLOUDNS_SUB_AUTH_USER and
// CLOUDNS_AUTH_PASSWORD, with the zone, KONZILO_TEST_ZONE; KONZILO_TEST_LABELS; and
// KONZILO_SIGNING_KEY, the key the release's images are signed by, with its password in
// COSIGN_PASSWORD, which are checked against compose/image-signing-key.pub, or the public key
// KONZILO_SIGNING_PUBLIC_KEY names where another key signs them (server/lib/release.js). With
// KONZILO_TEST_CA=production it takes Let's Encrypt's production certificates, so only a release
// does: a whole run obtains 20 certificates, one for each of a site's five hosts each time a web
// server starts with no data of Caddy's, this file's names at the install, the rollback and the
// restore, and the budgets' own at theirs (server/lib/certificates.js); Let's Encrypt counts 10 of
// them, one for each name, against the zone's 50 new certificates a week, leaving 40 of the 50, and
// the rest as renewals, of which each of this file's names takes 3 of the 5 a week a name may have.
// What it does on the server is in the log it names as it starts, KONZILO_TEST_LOG where that is
// given. It times each step of its setup and cleanup, and counts the certificates its sites
// obtained, into the run's record (server/lib/record.js). It finds its hosts' addresses from the
// zone's own name servers, and records each lookup that fails, with what every one asked said, and
// each that is slow (server/lib/lookups.js).

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test as nodeTest } from 'node:test';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

import { mailsTo } from '../acceptance/lib/mailbox.js';
import { openEditor, openNew, signIn, usedCode } from '../acceptance/lib/editor.js';
import { handIn, serviceRuns, shellWords, sourceProbe, standInMail, version } from '../acceptance/lib/own-server.js';
import { freePort } from '../acceptance/lib/site.js';
import { givenRun } from '../scripts/gate-report.js';
import { runFolder } from '../scripts/run-folders.js';
import { totp } from '../src/totp.js';
import { serverBrowsers } from './lib/browsers.js';
import { majorOf } from '../src/launcher/pick.js';
import { releaseAddress } from '../tests/lib/launcher-releases.js';
import { handedReleases, inputOf, VERSIONS } from './lib/candidate.js';
import { siteNames } from './lib/certificates.js';
import { labFrom, leftOf, made as makings } from './lib/lab.js';
import { lookupsLine, lookupsOf } from './lib/lookups.js';
import { asOwner, compose, COMPOSE, install, PLACES, reached, start } from './lib/prepare.js';
import { certificateCount, certificateJournal, certificatesLine, summaryOf, timerOf } from './lib/record.js';
import { makeReleases } from './lib/release.js';
import { remoteServer } from './lib/remote.js';
import { asking, certificateAuthority, forgejoApi, refused, removedOnce, until } from './lib/run.js';
import { focusFrom, outside, SITE_TESTS, wantedReleases } from './lib/scenarios.js';
import { REFUSED } from './lib/changed-core.js';
import { siteRepository } from './lib/site-repository.js';
import { noteUpdate } from './lib/update-steps.js';
import { standing } from './lib/standing.js';

const core = fileURLToPath(new URL('../', import.meta.url));

// The CA, and the roots its certificates are checked against: the staging CA's, kept here, or, at a
// release, the production CA's, which every system trusts.
const { production: PRODUCTION, directory: CA, roots: ROOTS, trusted: TRUSTED } = certificateAuthority(core, process.env);

// The release this checkout is, THIS, which the line installs the site from, and the stand-ins
// after it: PATCH, within its major, NEXT, the first of the next major, and AFTER, that major's
// patch, which does not come up (server/lib/candidate.js); and the majors of THIS and NEXT.
const { this: THIS, patch: PATCH, major: NEXT, after: AFTER } = VERSIONS;
const [MAJOR, NEXT_MAJOR] = [majorOf(THIS), majorOf(NEXT)];
const focus = focusFrom(process.env);
// The options of the test `key` of the account in server/lib/scenarios.js: whether the focus leaves
// its stage out; and a test, skipped where one it stands on by that account failed or was skipped.
const at = (key) => ({ key, skip: outside(focus, 'site', SITE_TESTS[key].stage) });
const test = standing(nodeTest, SITE_TESTS);
// The run's record, where the invocation gives one (scripts/server.js).
const run = givenRun();

// The site's name, which the line's `konzilo new-site` gives it and the site repository has too,
// which names its Compose project and Forgejo's organisation.
const SITE = 'site';
const ADMIN = { login: 'adam', name: 'Adam Admin', email: 'adam@example.org' };
const PASSWORD = 'The-first-Admin-chose-this-1';
// The words of the link beside the recovery key, which the editor gives (ADR 0007).
const GO_ON = 'I have kept my single-use recovery key – go to the editor';
// The name a data source reaches the stand-in SMTP server's page by, a private host the server's
// settings name (ADR 0087).
const PRIVATE_HOST = 'source-stand-in';
// A tag manager in the site settings, whose instance a launched release's policy names (ADR 0050).
const TAG_MANAGER = { manager: 'Matomo Tag Manager', address: 'https://matomo.example.com/', container: 'aBcD1234' };

describe('a site on a server of its own', { skip: outside(focus, 'site', 'install') }, () => {
  const keys = runFolder('server-test');
  const log = process.env.KONZILO_TEST_LOG || join(tmpdir(), `konzilo-server-test-${process.pid}.log`);
  const say = (line) => {
    appendFileSync(log, `\n# ${new Date().toISOString()} ${line}\n`);
    console.log(`server test: ${line}`);
  };
  let lab;
  let making;
  let remote;
  // The server the site runs on: the first, and the second once the restore has brought it there.
  let live;
  // The test's releases, the address that lists those published, and the site repository, which
  // the site's files come from once `konzilo update --repository` names it.
  let releases;
  let address;
  let repository;
  let tunnelBack;
  // The core's images the Compose file of the release in use names, each by its digest.
  let released;
  // The patch's first build, as the build log says it.
  let patchBuild;
  const site = PLACES.site;
  let names;
  let origins;
  let browsers;
  let tunnel;
  let launch;
  let mailbox;
  let token;
  // What the line said as it installed the site, and the backup's key it showed once.
  let installed;
  let backupKey;
  // The first Admin, once they have chosen a password and a second factor.
  let admin;
  // The second server, the backup's destination and the restore's (ADR 0099), { address, remote,
  // ready }, and the snapshot of the backup taken to it, of the site's files at `backedUp`.
  let second;
  let snapshot;
  let backedUp;
  // The public key the line checks the images' signatures against, where another key than the core's
  // maintainers' signs them.
  const publicKey = process.env.KONZILO_SIGNING_PUBLIC_KEY ? readFileSync(process.env.KONZILO_SIGNING_PUBLIC_KEY, 'utf8') : undefined;
  const timer = timerOf({ file: 'site', run });
  const setup = (step, work) => timer.time('setup', step, work);
  const cleanup = (step, work) => timer.time('cleanup', step, work);

  // The addresses of the site's hosts, from the zone's own servers, each lookup that fails or is slow
  // told in the log and the run's record; and an answer of `name` at `path`, over HTTPS with its
  // certificate checked against the CA's roots.
  const lookups = lookupsOf({ file: 'site', zoneName: () => lab.names.zone, note: (mark, line) => {
    run?.mark(mark);
    say(line);
  } });
  const ask = asking(TRUSTED, { find: lookups.find });
  const api = (method, path, body) => forgejoApi(ask, { name: names.git, token }, method, path, body);
  // The source file of the post titled `title`, { path, text, address }, or null.
  const savedPost = async (title) => {
    for (const { path } of await api('GET', `/repos/${SITE}/source/contents/articles?ref=main`)) {
      const text = Buffer.from((await api('GET', `/repos/${SITE}/source/contents/${path}?ref=main`)).content, 'base64').toString();
      if (text.includes(`title: ${title}`) || text.includes(`title: "${title}"`)) return { path, text, address: `/${/^slug: "?([^"\n]+)"?$/m.exec(text)[1]}/` };
    }
    return null;
  };
  // The people of each of the site's teams, by their logins.
  const teamMembers = async () => {
    const members = {};
    for (const team of (await api('GET', `/orgs/${SITE}/teams`)).filter(({ name }) => ['admins', 'editors', 'reviewers'].includes(name))) {
      members[team.name] = (await api('GET', `/teams/${team.id}/members`)).map(({ login }) => login);
    }
    return members;
  };
  // The record of the last build, as the builder keeps it.
  const published = async () => JSON.parse(await compose(live, site, 'exec -T builder cat /control/published.json', { quiet: true }));
  // Each build of the site's, by the build log, the first of all first.
  const buildsLogged = async () => (await compose(live, site, 'exec -T builder cat /control/build-log.jsonl', { quiet: true })).trim().split('\n').map((line) => JSON.parse(line));
  const landed = async (page, to) => {
    try {
      await page.waitForURL(to, { timeout: 60_000 });
    } catch {
      assert.fail(`at ${page.url()} rather than ${to}: ${(await page.locator('body').innerText()).slice(0, 1500)}`);
    }
  };
  // The core's images that run on `server`, each { Service, Image }.
  const running = async (server = live) => JSON.parse(`[${(await compose(server, site, 'ps --all --format json', { quiet: true })).trim().split('\n').join(',')}]`).filter(({ Image }) => /\/konzilo-[a-z]+:/.test(Image));
  // Waits for a certificate for each of the site's names, which comes by itself a moment after a
  // start that has none.
  const certificates = async (where = '') => {
    for (const name of Object.values(names)) await until(`a certificate for ${name}${where}`, async () => (await ask({ name, path: name === names.git ? '/api/healthz' : '/' })).status > 0, 600_000, 5000);
  };
  // The first Admin signs in to the editor in Chromium, with the password and the second factor they
  // chose.
  const adminSignsIn = async () => {
    const session = await openEditor('chromium', { origin: origins }, { start: `${origins.site}/admin`, launch });
    try {
      await signIn(session, { origin: origins }, admin);
      await session.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
    } finally {
      await session.browser.close();
    }
  };

  // The line's answers, as flags: no repository; the site's names, the staging CA and its roots,
  // the stand-in SMTP server, the first Admin, and the backup to the second server by SFTP, with
  // the test's own key for it and the second server's host key, and no level, which gives the
  // smallest; and the server's settings beside them, the test's own Compose file, the test's
  // release address, the private host a data source may reach, and the update timer off, since the
  // test updates the site itself, at its own moments (server/timer.test.js has the timer).
  const answers = () => [
    '--public-host', names.site,
    '--admin-host', names.admin,
    '--certificate-email', `${lab.label}@${lab.names.zone}`,
    '--certificate-ca', CA,
    ...(ROOTS.length > 0 ? ['--certificate-roots', `${PLACES.test}/certificate-roots.pem`] : []),
    '--smtp', 'stand-in-mail:1025',
    '--smtp-protocol', 'smtp',
    '--mail-from', `konzilo@${names.site}`,
    '--first-admin-username', ADMIN.login,
    '--first-admin-name', ADMIN.name,
    '--first-admin-email', ADMIN.email,
    '--backup', `sftp:site-backup@${second.address}:/srv/backups/${SITE}`,
    '--backup-ssh-key', `${PLACES.test}/backup-ssh-key`,
    '--backup-known-hosts', `${PLACES.test}/backup-known-hosts`,
    '--setting', `COMPOSE_FILE=${PLACES.shared}/server-test.yaml`,
    '--setting', `KONZILO_RELEASE_ADDRESS=${address.address}`,
    '--setting', `KONZILO_SOURCE_PRIVATE_HOSTS=${PRIVATE_HOST}`,
    '--setting', 'KONZILO_AUTO_UPDATE=off',
  ];
  // The test's own Compose file, a server's own, which server.env names: the stand-in SMTP server,
  // the local mailbox's image, which keeps each mail and shows them on its page on the server's
  // loopback alone, in the site's project, where Forgejo reaches it. It stands too for an interface
  // on the server's own network, at a private address, which a data source reaches by the name the
  // settings name, through the data sources' proxy.
  const ownCompose = ['services:', ...standInMail({ page: '127.0.0.1:8025:8025' }), '    networks:', '      default: {}', '      sources-way-out:', `        aliases: [${PRIVATE_HOST}]`, ''].join('\n');
  // Puts what the line's flags name on `server`, and opens the way to the registry, the release
  // address and the site repository here, by the addresses they have here.
  const ready = async (server) => {
    await server.run(`mkdir -p -m 0700 ${PLACES.test} && mkdir -p -m 0755 ${PLACES.shared}`, { quiet: true });
    await server.write(`${PLACES.shared}/server-test.yaml`, ownCompose);
    if (ROOTS.length > 0) await server.write(`${PLACES.test}/certificate-roots.pem`, TRUSTED.join('\n'));
    await server.write(`${PLACES.test}/backup-ssh-key`, readFileSync(join(keys, 'backup'), 'utf8'), '0600');
    await server.write(`${PLACES.test}/backup-known-hosts`, `${second.address} ${second.hostKey}\n`);
    return server.reverse({ [releases.port]: releases.port, [address.port]: address.port, ...(repository ? { [repository.port]: repository.port } : {}) });
  };

  // Each certificate a web server obtained, from its server's journal, by the server: the first's,
  // and the second's after the restore.
  const counts = [['', () => remote], ['-b', () => (second?.ready ? second.remote : null)]].map(([which, on]) => {
    const server = () => `${lab.label}${which}`;
    return { server, on, count: certificateCount({ file: 'site', server, read: () => on().run(certificateJournal(SITE), { quiet: true }), note: (mark) => run?.mark(mark) }) };
  });
  // Whatever happened, the server and its names go, by their IDs.
  const removeAll = removedOnce(async () => {
    tunnel?.close();
    tunnelBack?.close();
    second?.tunnelBack?.close();
    try {
      await making?.remove();
    } finally {
      repository?.remove();
      await address?.close();
      releases?.remove();
    }
    rmSync(keys, { recursive: true, force: true });
  }, { first: () => Promise.all(counts.map(({ count }) => count.look())) });

  before(async () => {
    lab = labFrom(process.env, 'site');
    run?.mark({ mark: 'lab', file: 'site', label: lab.label });
    say(`the log is ${log}; making ${lab.label} below ${lab.names.zone}, ${lab.servers.where}, with ${PRODUCTION ? 'Let\'s Encrypt\'s production' : 'Let\'s Encrypt\'s staging'} CA`);
    making = makings(lab, { log: say });
    // The releases first, which take this machine some minutes and the lab nothing: this one, and
    // the stand-ins after it as far as the focus reaches; the invocation's, made once for all
    // its files, or, for this file run by itself, its own. The release address lists this one alone
    // until a stage publishes the next.
    const versions = wantedReleases({ focus, versions: VERSIONS, file: 'site' });
    releases = process.env.KONZILO_SERVER_RELEASES
      ? handedReleases(process.env.KONZILO_SERVER_RELEASES, { wanted: versions, input: inputOf(core), publicKey: process.env.KONZILO_SIGNING_PUBLIC_KEY || join(core, 'compose/image-signing-key.pub') })
      : await setup('images', () => makeReleases({ core, name: `konzilo-server-test-${lab.label}`, versions, say }));
    address = await releaseAddress({ folder: releases.releases, published: [`v${THIS}`] });
    // The site repository, whose files the site takes once it is named, made for the newer major,
    // with the built-in templates written out as its own, where the focus reaches it.
    if (!outside(focus, 'site', 'rollback')) repository = await siteRepository({ core, name: SITE, version: NEXT });
    const zone = `${lab.label}.${lab.names.zone}`;
    names = siteNames(zone);
    origins = { site: `https://${names.site}`, admin: `https://${names.admin}`, git: `https://${names.git}`, preview: `https://${names.preview}` };

    // A key for each server, since Hetzner takes a public key once in a project, and the backup's
    // own, which the second server's SFTP account lets in.
    for (const name of ['key', 'key-b', 'backup']) execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', `${lab.label}-${name}`, '-f', join(keys, name)]);
    // IPv4 alone, which the site's names lead to by A records, sparing the lab's addresses.
    const [server, made] = await setup('servers', () => Promise.all([
      making.server(lab.label, readFileSync(join(keys, 'key.pub'), 'utf8').trim(), { ipv6: false }),
      making.server(`${lab.label}-b`, readFileSync(join(keys, 'key-b.pub'), 'utf8').trim(), { ipv6: false }),
    ]));
    await setup('names', () => making.point(Object.values(names), server.ipv4));
    remote = remoteServer({ address: server.ipv4, key: join(keys, 'key'), knownHosts: join(keys, 'known_hosts'), log });
    live = remote;
    second = { address: made.ipv4, remote: remoteServer({ address: made.ipv4, key: join(keys, 'key-b'), knownHosts: join(keys, 'known_hosts'), log }), ready: false };
    await setup('servers', () => Promise.all([remote.reachable(), second.remote.reachable()]));
    // The backup's destination on the second server: an account of SFTP's that lets the backup's
    // key in, not `backup`, which Ubuntu has already, as a system account no one signs in as.
    await second.remote.run([
      'id site-backup >/dev/null 2>&1 || useradd --create-home --shell /bin/sh site-backup',
      'mkdir -p /home/site-backup/.ssh /srv/backups',
      `printf '%s\\n' '${readFileSync(join(keys, 'backup.pub'), 'utf8').trim()}' > /home/site-backup/.ssh/authorized_keys`,
      'chown -R site-backup:site-backup /home/site-backup/.ssh /srv/backups',
      'chmod 700 /home/site-backup/.ssh && chmod 600 /home/site-backup/.ssh/authorized_keys',
    ].join('\n'));
    second.hostKey = (await second.remote.run('cat /etc/ssh/ssh_host_ed25519_key.pub', { quiet: true })).trim().split(' ').slice(0, 2).join(' ');

    tunnelBack = await ready(remote);
    say('waiting for the zone\'s servers to answer with the names');
    await setup('names', () => making.served());
    say(`installing the site, on the built-in templates of ${THIS}, by the line`);
    installed = await setup('install', () => install(remote, core, answers(), { publicKey }));
    assert.equal(installed.status, 0, installed.said);
    backupKey = /shown this once:\n\n {2}(\S+)\n/.exec(installed.said)?.[1];
    say('starting the browsers');
    await setup('browsers', async () => {
      browsers = await serverBrowsers(remote, core, ROOTS);
      const ports = { browsers: await freePort(), mail: await freePort() };
      tunnel = await remote.tunnel({ [ports.browsers]: 3000, [ports.mail]: 8025 });
      launch = browsers.connect(ports.browsers);
      mailbox = `http://127.0.0.1:${ports.mail}`;
    });
    token = (await compose(remote, site, 'run --rm --no-deps --entrypoint cat code /state/instance-token', { quiet: true })).trim();
    say('waiting for the certificates');
    await setup('certificates', () => certificates());
  }, { timeout: 3_600_000 });

  after(async () => {
    try {
      await cleanup('logs', async () => {
        if (remote) await compose(remote, site, 'logs --no-color', { quiet: true }).then((said) => appendFileSync(log, `\n# Compose's logs\n${said}`), () => {});
        if (second?.ready) await compose(second.remote, site, 'logs --no-color', { quiet: true }).then((said) => appendFileSync(log, `\n# Compose's logs on the second server\n${said}`), () => {});
      });
      await cleanup('certificates counted', async () => {
        for (const { server, on, count } of counts) {
          if (!on()) continue;
          await count.look();
          say(`certificates on ${server()}: ${certificatesLine(count.found())}`);
        }
      });
    } finally {
      const failed = await cleanup('removal', () => removeAll()).then(() => null, (error) => error);
      // Nothing of the run is left where the lab keeps servers and names: a server or key of one of
      // the run's names, its own and its second server's, that is left all the same goes by that
      // name.
      let left = [];
      if (lab) {
        for (const name of [lab.label, `${lab.label}-b`]) await lab.servers.remove({ name });
        left = await leftOf(lab);
      }
      for (const line of [...summaryOf(timer.marks), lookupsLine(lookups.marks)].filter(Boolean)) say(line);
      if (failed) throw failed;
      assert.deepEqual(left, [], 'nothing of the run left in the lab');
      say('removed the server and its names');
    }
  }, { timeout: 600_000 });

  // The images the Compose file of `version`'s release names, by their digests, as made.
  const imagesOf = (version) => Object.values(releases.made[version].images).map(({ reference }) => reference).sort();
  // What the site's folder is at on `server`, the repository it follows, none where it is '', and
  // the release Konzilo's command runs there for it.
  const headOn = async (server = live) => (await server.run(`git -c safe.directory=${site} -C ${site} rev-parse HEAD`, { quiet: true })).trim();
  const followed = async () => (await live.run(`git -c safe.directory=${site} -C ${site} remote -v`, { quiet: true })).trim();
  const inUse = async () => {
    const { status, said } = await asOwner(live, 'konzilo --version');
    assert.equal(status, 0, said);
    return said.trim().split('\n').at(-1);
  };
  // The site's files, byte for byte: the SHA-256 of each file in its folder but Git's own, its
  // server.env among them, by its path.
  const filesOf = async () => live.run(`cd ${site} && find . -path ./.git -prune -o -type f -print0 | sort -z | xargs -0 sha256sum`, { quiet: true });
  // The core's image each service of the site runs, service by service.
  const imagesByService = async () => (await running()).map(({ Service, Image }) => `${Service} ${Image}`).sort();
  // `konzilo update` with `options`, run as the account that owns the site: { status, said, lines,
  // at(pattern) }, `at` the line a pattern first matches, or -1.
  const update = async (options = '') => {
    const { status, said } = await asOwner(live, `konzilo update${options ? ` ${options}` : ''}`);
    const lines = said.split('\n');
    return { status, said, lines, at: (pattern) => lines.findIndex((line) => pattern.test(line)) };
  };
  const dots = (text) => text.replaceAll('.', '\\.');
  // The post at `path` saved with `text`, a new one where the source has none, and its deletion.
  const contents = `/repos/${SITE}/source/contents`;
  const shaOf = async (path) => (await api('GET', `${contents}/${path}?ref=main`).catch(() => null))?.sha;
  const savePost = async (path, text, message) => {
    const sha = await shaOf(path);
    return api('POST', contents, { branch: 'main', message, files: [{ operation: sha ? 'update' : 'create', path, ...(sha ? { sha } : {}), content: Buffer.from(text).toString('base64') }] });
  };
  const deletePost = async (path, message) => api('POST', contents, { branch: 'main', message, files: [{ operation: 'delete', path, sha: await shaOf(path) }] });
  // A copy of the post published in Chromium, titled `title`, at an address of its own: { path, slug, text }.
  const copyOf = async (title) => {
    const { text } = await savedPost('Published in chromium');
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    return { path: `articles/${createHash('sha256').update(title).digest('hex').slice(0, 12)}.md`, slug, text: text.replace(/^title: .*$/m, `title: ${title}`).replace(/^slug: .*$/m, `slug: ${slug}`) };
  };
  // The last build's record once it has read `head()`, the source as it stands now.
  const builtNow = async () => {
    const { commit } = await api('GET', `/repos/${SITE}/source/branches/main`);
    return until(`a build of ${commit.id.slice(0, 8)}`, async () => {
      const record = await published();
      return record.source === commit.id && record;
    }, 600_000, 3000);
  };
  // Whether an update holds what people save, as the web server tells the editor.
  const isHeld = async () => {
    const answer = await ask({ name: names.admin, path: '/_konzilo/updating' });
    return answer.status === 200 && JSON.parse(answer.body).updating === true;
  };
  // What a visitor's browser sends of a consent while the saves are held: its status.
  const consentSent = async () => (await ask({ name: names.site, path: '/_konzilo/consent', method: 'POST', headers: { 'content-type': 'application/json', origin: origins.site, 'sec-fetch-site': 'same-origin' }, body: '{}' })).status;

  test('runs the core\'s containers from the candidate\'s images, by their digests, on the built-in templates, with none of Konzilo in the site\'s folder and no checkout of the core on the server', at('the images by digest'), async () => {
    const took = await reached(remote, THIS);
    run?.mark({ mark: 'reached', file: 'site', ...took });
    released = took.images;
    assert.deepEqual(released, imagesOf(THIS));
    const core = await running();
    assert.ok(core.length >= 8, core.map(({ Service, Image }) => `${Service} ${Image}`).join('\n'));
    for (const { Service, Image } of core) assert.ok(released.includes(Image), `${Service} runs ${Image}`);
    // A checkout holds the core's images' Dockerfiles and new-site, which no release carries, but
    // for the images' own layers, where Docker keeps them, and the package the `konzilo` command
    // runs from, which holds new-site among its commands.
    assert.equal((await remote.run('find / -xdev \\( -path /var/lib/docker -o -path /var/lib/containerd -o -name node_modules \\) -prune -o \\( -name new-site -o -path \'*/compose/web/Dockerfile\' \\) -print -quit', { quiet: true })).trim(), '', 'no checkout of the core');
    // The site's folder, made by `konzilo new-site`, holds its own files alone, which name the
    // candidate's major, and Konzilo's command runs the candidate for it.
    const files = (await remote.run(`ls -A ${site}`, { quiet: true })).trim().split('\n');
    for (const none of ['vendor', 'compose.yaml', 'node_modules', 'astro.config.mjs', 'site-description.json']) assert.ok(!files.includes(none), `${none} in ${files.join(' ')}`);
    assert.equal(JSON.parse(await remote.run(`cat ${site}/package.json`, { quiet: true })).engines.konzilo, MAJOR);
    assert.equal(await inUse(), THIS);
  });

  test('prepares the server as the line says: Docker at its pinned version, held there, with user namespaces, unattended security updates, and the account that owns the site', at('the server prepared'), async () => {
    const [engine, composer] = (await remote.run('docker version --format \'{{.Server.Version}}\'; docker compose version --short', { quiet: true })).trim().split('\n');
    assert.deepEqual([engine, composer], [version('DOCKER'), version('DOCKER_COMPOSE')]);
    assert.match(await remote.run('docker info --format \'{{json .SecurityOptions}}\'', { quiet: true }), /name=userns/);
    assert.deepEqual((await remote.run('apt-mark showhold', { quiet: true })).trim().split('\n').sort(), ['containerd.io', 'docker-ce', 'docker-ce-cli', 'docker-compose-plugin']);
    // A container's user 1000 is none of the server's: user namespaces shift it far above them.
    const editors = (await compose(remote, site, 'ps -q editors', { quiet: true })).trim();
    const uid = Number((await remote.run(`ps -o uid= -p "$(docker inspect -f '{{.State.Pid}}' ${editors})"`, { quiet: true })).trim());
    assert.ok(uid >= 100_000, `editors runs as the server's user ${uid}`);
    assert.match(await remote.run('apt-config dump APT::Periodic::Unattended-Upgrade', { quiet: true }), /"1";/);
    assert.equal((await remote.run('systemctl is-enabled apt-daily-upgrade.timer unattended-upgrades.service', { quiet: true })).trim(), 'enabled\nenabled');
    // The site's folder the account's, server.env readable by it alone, and the secrets by it and
    // the containers' user alone.
    assert.equal((await remote.run(`stat -c '%U %a' ${site} ${site}/server.env; stat -c '%u %G %a' ${PLACES.secrets}`, { quiet: true })).trim(), `konzilo 755\nkonzilo 600\n${uid} konzilo 750`);
    // A name in Git for the commits the account makes in the site's folder, and server.env naming
    // none of the release's Compose files, which Konzilo's command names, but the server's own.
    assert.equal((await asOwner(remote, 'git config user.name')).said.trim(), 'konzilo');
    assert.deepEqual((await remote.run(`grep '^COMPOSE_FILE=' ${site}/server.env`, { quiet: true })).trim(), `COMPOSE_FILE=${PLACES.shared}/server-test.yaml`);
    // The backup at the smallest level, where no flag named one; the key shown once.
    assert.match(await remote.run(`cat ${site}/server.env`, { quiet: true }), /^KONZILO_BACKUP_1_LEVEL=basic$/m);
    assert.ok(backupKey, installed.said);
    assert.equal((await remote.run(`cat ${PLACES.secrets}/backup-key`, { quiet: true })).trim(), backupKey);
    assert.match(installed.said, /Keep it apart from this server/);
    // Which records to set, and where the first Admin's mail went.
    for (const name of Object.values(names)) assert.match(installed.said, new RegExp(`^ {2}${name.replaceAll('.', '\\.')}\\. +A +${remote.address.replaceAll('.', '\\.')}$`, 'm'));
  });

  // Whether this machine reaches `port` on the server, by TCP, within five seconds.
  const reaches = (port) => new Promise((resolve) => {
    const socket = connect({ host: remote.address, port, timeout: 5000 });
    const done = (reached) => {
      socket.destroy();
      resolve(reached);
    };
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });

  test('lets in SSH, 80 and 443 alone, to the server itself and to every port a container publishes', at('the firewall'), async () => {
    // A port a container publishes on every address, beside the site's, and one the server itself
    // listens on, each answering on the server.
    await remote.run([
      `docker run -d --rm --name konzilo-test-published -p 8080:8025 axllent/mailpit:${version('MAILPIT')}@sha256:${version('MAILPIT_DIGEST')} >/dev/null`,
      '(setsid python3 -m http.server 8081 --bind 0.0.0.0 --directory /tmp </dev/null >/dev/null 2>&1 &)',
    ].join('\n'), { quiet: true });
    try {
      await until('both ports answering on the server', async () => (await remote.run('for port in 8080 8081; do curl -s -o /dev/null -w "%{http_code} " "http://127.0.0.1:$port/" || true; done', { quiet: true })).trim() === '200 200', 60_000);
      assert.deepEqual({ 22: await reaches(22), 80: await reaches(80), 443: await reaches(443), 8080: await reaches(8080), 8081: await reaches(8081) }, { 22: true, 80: true, 443: true, 8080: false, 8081: false });
    } finally {
      await remote.run('docker rm -f konzilo-test-published >/dev/null 2>&1; pkill -f "^python3 -m http.server 8081" || true', { quiet: true });
    }
  });

  test('changes nothing at a second run of the line with the same answers', at('the line run again'), async () => {
    // What the line makes, its files and their owners, the firewall's rules, Docker's own process,
    // and each container, by its ID and when it started.
    const state = () => remote.run([
      `md5sum /etc/docker/daemon.json /etc/apt/sources.list.d/docker.list /etc/apt/apt.conf.d/20auto-upgrades /usr/local/sbin/konzilo-firewall /etc/systemd/system/konzilo-firewall.service /usr/local/bin/konzilo /etc/konzilo/image-signing-key.pub ${site}/server.env ${PLACES.secrets}/*`,
      'find /usr/local/lib/konzilo -type f -exec md5sum {} + | sort',
      `find ${PLACES.store}/sites -type f -exec md5sum {} + | sort`,
      `stat -c '%n %u %g %a' /srv/konzilo ${site} ${site}/server.env ${PLACES.secrets} ${PLACES.secrets}/*`,
      'iptables -S; ip6tables -S',
      'apt-mark showhold; pidof dockerd',
      `git -c safe.directory=${site} -C ${site} rev-parse HEAD`,
      'docker inspect -f \'{{.Name}} {{.Id}} {{.State.StartedAt}}\' $(docker ps -aq) | sort',
    ].join('\n'), { quiet: true });
    const before = await state();
    const again = await install(remote, core, answers(), { publicKey });
    assert.equal(again.status, 0, again.said);
    assert.match(again.said, /konzilo-install: this server was prepared already, and nothing changed/);
    assert.doesNotMatch(again.said, /shown this once/, 'the backup\'s key shown once alone');
    assert.equal(await state(), before);
  });

  test('answers every host over HTTPS, with a certificate that verifies against the CA\'s root, for its name', at('every host over HTTPS'), async () => {
    for (const [host, name] of Object.entries(names)) {
      const answer = await ask({ name, path: host === 'git' ? '/api/healthz' : '/' });
      assert.ok(answer.status < 500, `${name}: ${answer.status}`);
      assert.ok(answer.certificate.subjectaltname.split(', ').includes(`DNS:${name}`), `${name}: ${answer.certificate.subjectaltname}`);
      if (!PRODUCTION) {
        let top = answer.certificate;
        while (top.issuerCertificate && top.issuerCertificate !== top) top = top.issuerCertificate;
        assert.match(top.subject.CN, /^\(STAGING\) /, `${name} is under ${top.subject.CN}`);
      }
    }
  });

  test('leads www to the public host with a permanent redirect, and HTTP to HTTPS', at('the redirects'), async () => {
    const www = await ask({ name: names.www, path: '/a/b/?c=d' });
    assert.equal(www.status, 301);
    assert.equal(www.headers.location, `${origins.site}/a/b/?c=d`);
    const plain = await ask({ name: names.site, path: '/a/', secure: false });
    assert.ok([301, 308].includes(plain.status), String(plain.status));
    assert.equal(plain.headers.location, `${origins.site}/a/`);
  });

  test('refuses a foreign host with 421 and nothing in it, on both its ports', at('a foreign host refused'), async () => {
    const overHttps = await ask({ name: names.site, host: 'elsewhere.example.org' });
    assert.deepEqual([overHttps.status, overHttps.body], [421, '']);
    const overHttp = await ask({ name: names.site, host: 'elsewhere.example.org', secure: false });
    assert.deepEqual([overHttp.status, overHttp.body], [421, '']);
    await refused(ask({ name: names.site, servername: 'elsewhere.example.org', host: 'elsewhere.example.org' }), 'and no certificate for a name that is none of the site\'s');
  });

  test('leads the public site\'s admin path to the admin host\'s https:// origin', at('the admin path'), async () => {
    const led = await ask({ name: names.site, path: '/admin' });
    assert.equal(led.status, 302);
    assert.equal(led.headers.location, `${origins.admin}/`);
  });

  test('makes no person but the first Admin, and no demo content', at('no other person and no demo content'), async () => {
    const teams = await api('GET', `/orgs/${SITE}/teams`);
    const members = {};
    for (const team of teams.filter(({ name }) => ['admins', 'editors', 'reviewers'].includes(name))) {
      members[team.name] = (await api('GET', `/teams/${team.id}/members`)).map(({ login }) => login);
    }
    assert.deepEqual(members, { admins: [ADMIN.login], editors: [], reviewers: [] });
    const files = (await api('GET', `/repos/${SITE}/source/contents/?ref=main`)).map(({ name }) => name);
    assert.deepEqual(files.filter((one) => one !== 'migrations.json'), ['.gitattributes']);
  });

  test('mails the first Admin the link, by which they choose a password, set up a second factor and sign in to the editor', at('the first Admin'), async () => {
    const [mail] = await until('the first Admin\'s mail', async () => {
      const found = (await mailsTo(mailbox, ADMIN.email)).filter(({ text }) => text.includes('/user/recover_account?code='));
      return found.length > 0 && found;
    });
    const link = new URL(/https:\S+\/user\/recover_account\?code=\S+/.exec(mail.text)?.[0]);
    assert.equal(link.origin, origins.git);
    assert.match(await compose(remote, site, 'logs --no-log-prefix accounts', { quiet: true }), new RegExp(`the first Admin, ${ADMIN.login}, is added, and Forgejo mailed the link to choose a password to ${ADMIN.email.replace('.', '\\.')}`));

    const them = await openEditor('chromium', { origin: origins }, { start: link.href, launch });
    try {
      await them.page.locator('#password').fill(PASSWORD);
      await them.page.locator('#password').press('Enter');
      await landed(them.page, `${origins.admin}/`);
      const signInButton = them.page.getByRole('button', { name: /Forgejo/ });
      await signInButton.waitFor({ timeout: 60_000 });
      await them.page.waitForTimeout(1000);
      const [enrolling] = await Promise.all([them.context.waitForEvent('page'), signInButton.click()]);
      them.watch(enrolling, { closing: true });
      await landed(enrolling, `${origins.git}/user/settings/security`);
      await enrolling.goto(`${origins.git}/user/settings/security/two_factor/enroll`);
      const key = /Or enter the secret: ([A-Z2-7]+)/.exec(await enrolling.content())?.[1];
      assert.ok(key, 'Forgejo shows the key to enrol with');
      const code = totp(key);
      usedCode(ADMIN.login, code);
      await enrolling.locator('input[name=passcode]').fill(code);
      await enrolling.locator('input[name=passcode]').press('Enter');
      await landed(enrolling, `${origins.git}/user/settings/security`);
      const goOn = enrolling.getByRole('link', { name: GO_ON });
      await goOn.waitFor({ timeout: 30_000 });
      await Promise.all([enrolling.waitForEvent('close', { timeout: 120_000 }), goOn.click()]);
      await them.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
      admin = { login: ADMIN.login, password: PASSWORD, code: () => totp(key) };

      // Forgejo's cookies in the browser, each sent over HTTPS alone, its session's by a name a
      // browser takes from its own host alone (ADR 0004).
      const cookies = await them.context.cookies(origins.git);
      const session = cookies.find(({ name }) => name === '__Host-forgejo_session');
      assert.ok(session, cookies.map(({ name }) => name).join(', '));
      for (const cookie of cookies) assert.equal(cookie.secure, true, cookie.name);
      assert.equal(session.path, '/');
      assert.deepEqual([them.seen.outside, them.seen.refused], [[], []]);
    } finally {
      await them.browser.close();
    }
  });

  test('gives Forgejo\'s remember cookie a `__Host-` name, sent over HTTPS alone', at('the remember cookie'), async () => {
    const page = await ask({ name: names.git, path: '/user/login' });
    const remember = (page.headers['set-cookie'] ?? []).find((cookie) => cookie.startsWith('__Host-forgejo_remember='));
    assert.ok(remember, (page.headers['set-cookie'] ?? []).join('\n'));
    assert.match(remember, /;\s*Secure/i);
    assert.match(remember, /;\s*Path=\/(;|$)/i);
  });

  // What a jail against guessing passwords reads (compose/README.md): Forgejo's line of each sign-in
  // that failed, in the system's journal, with the address it came from, as the web server tells it.
  test('names the address a sign-in failed from in Forgejo\'s log in the system\'s journal, which a jail reads', at('a failed sign-in in the journal'), async () => {
    const from = (await remote.run('printf %s "${SSH_CLIENT%% *}"', { quiet: true })).trim();
    const answer = await ask({ name: names.git, path: '/user/login', method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `user_name=${ADMIN.login}&password=not-the-password` });
    assert.ok(answer.status < 500, String(answer.status));
    const line = `Failed authentication attempt for ${ADMIN.login} from ${from}`;
    await until('the failed sign-in in the journal', async () => (await remote.run(`journalctl --no-pager -o cat CONTAINER_NAME=${SITE}-forgejo-1 --since -10min`, { quiet: true })).includes(line), 60_000);
  });

  test('adds nobody at a second start of the whole project, which finds an Admin', at('the second start'), async () => {
    // Every service of the site's stops, and the project starts again; the stand-in SMTP server,
    // which keeps its mail in memory, goes on.
    const services = (await compose(remote, site, 'ps --services', { quiet: true })).trim().split('\n').filter((service) => service !== 'stand-in-mail');
    await compose(remote, site, `stop ${services.join(' ')}`);
    await start(remote, site);
    await until('the accounts\' word at its start', async () => (await compose(remote, site, 'logs --no-log-prefix accounts', { quiet: true })).includes(`the site has an Admin, ${ADMIN.login}, so the first Admin is not added again`), 60_000);
    const links = (await mailsTo(mailbox, ADMIN.email)).filter(({ text }) => text.includes('/user/recover_account?code='));
    assert.equal(links.length, 1, 'one link to choose a password, and no second');
  });

  // Firefox's and WebKit's are the live run's, on the budgets' site (server/lib/live-part.js).
  test('signs in, saves and publishes in Chromium', at('the post published in chromium'), async () => {
    assert.ok(admin, 'the first Admin has signed in');
    const session = await openEditor('chromium', { origin: origins }, { start: `${origins.site}/admin`, launch });
    try {
      await signIn(session, { origin: origins }, admin);
      const { page } = session;
      await page.getByText('Articles').first().waitFor({ timeout: 60_000 });
      const title = 'Published in chromium';
      await openNew(page, 'articles');
      await page.getByRole('textbox', { name: 'Working name', exact: true }).fill(title);
      await page.getByRole('textbox', { name: 'Main headline', exact: true }).fill(title);
      await page.locator('section.field[data-key-path="group-status.status"], section.field [data-key-path="group-status.status"]').getByRole('radio', { name: 'Published', exact: true }).click();
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await page.getByText('Entry saved.').first().waitFor({ timeout: 60_000 });
      // Saved as the Admin, and live on the public site within minutes.
      const saved = await until('the saved post', () => savedPost(title), 60_000);
      const [commit] = await api('GET', `/repos/${SITE}/source/commits?sha=main&path=${encodeURIComponent(saved.path)}&limit=1`);
      assert.equal(commit.author?.login ?? commit.commit.author.name, ADMIN.login);
      const { address } = saved;
      const shown = await until(`${address} on the public site`, async () => {
        const answer = await ask({ name: names.site, path: address });
        return answer.status === 200 && answer.body.includes(title) && answer;
      }, 300_000, 3000);
      assert.ok(shown);
      assert.deepEqual([session.seen.outside, session.seen.refused], [[], []], 'nothing asked outside the site, and no policy broken');
    } finally {
      await session.browser.close();
    }
  });

  // The builder fetches an image's original from Git LFS where Forgejo's answer leads, its public
  // name, which within the server is the web server's, with the CA's certificate, checked against
  // its roots (ADR 0005).
  test('publishes an image uploaded in the editor, whose original the build fetches from Git LFS at Forgejo\'s public name', at('the image published'), async () => {
    assert.ok(admin, 'the first Admin has signed in');
    const session = await openEditor('chromium', { origin: origins }, { launch });
    try {
      await signIn(session, { origin: origins }, admin);
      const { page } = session;
      await page.getByText('Articles').first().waitFor({ timeout: 60_000 });
      await page.goto(`${origins.admin}/#/collections/articles`);
      await page.getByText('Published in chromium').first().click();
      const editor = page.locator('.konzilo-body-visual .ProseMirror');
      await editor.waitFor({ timeout: 30_000 });
      await editor.locator('> p').last().click();
      await page.keyboard.type('/image', { delay: 30 });
      await page.locator('.milkdown-slash-menu li.hover', { hasText: 'Image' }).waitFor();
      await page.keyboard.press('Enter');
      const chooser = page.getByRole('dialog', { name: 'Choose an image' });
      await chooser.waitFor();
      await chooser.getByRole('button', { name: 'Upload a new image' }).click();
      const bytes = await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#2a6f4e' } }).png().toBuffer();
      await chooser.locator('input[type=file]').setInputFiles({ name: 'On the server.png', mimeType: 'image/png', buffer: bytes });
      await chooser.getByRole('textbox', { name: 'Alt text' }).fill('Uploaded on the server');
      await chooser.getByRole('textbox', { name: 'Caption' }).fill('Its caption on the server');
      await chooser.getByRole('button', { name: 'Upload and use' }).click();
      await chooser.waitFor({ state: 'detached', timeout: 60_000 });
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await page.getByText('Entry saved.').first().waitFor({ timeout: 60_000 });
      const shown = await until('the image on the public site', async () => {
        const answer = await ask({ name: names.site, path: (await savedPost('Published in chromium')).address });
        return answer.status === 200 && answer.body.includes('Its caption on the server') && answer.body;
      }, 300_000, 3000);
      const [, address] = /<img[^>]*src="(\/[^"]+)"[^>]*alt="Uploaded on the server"|<img[^>]*alt="Uploaded on the server"[^>]*src="(\/[^"]+)"/.exec(shown).filter(Boolean);
      const served = await ask({ name: names.site, path: address });
      assert.equal(served.status, 200, address);
      assert.match(served.headers['content-type'], /^image\//);
    } finally {
      await session.browser.close();
    }
  });

  test('loads the tag manager on the public site once it is launched, and not before', at('the tag manager'), async () => {
    const built = async (commit) => until(`a build of ${commit}`, async () => {
      const record = await published();
      return record.source === commit && record;
    }, 300_000, 3000);
    const saved = await api('POST', `/repos/${SITE}/source/contents/settings.json`, { branch: 'main', message: 'Choose a tag manager', content: Buffer.from(`${JSON.stringify({ tagManager: TAG_MANAGER }, null, 2)}\n`).toString('base64') });
    const before = await built(saved.commit.sha);
    assert.equal(before.outcome, 'live', JSON.stringify(before));
    // The release's page script holds what it loads: the container's address, where it loads one.
    const loads = async () => {
      const page = (await ask({ name: names.site })).body;
      const scripts = [...page.matchAll(/<script[^>]*\ssrc="(\/[^"]+)"/g)].map(([, path]) => path);
      assert.ok(scripts.length > 0, 'the page has its script');
      const held = await Promise.all(scripts.map(async (path) => (await ask({ name: names.site, path })).body));
      return held.some((text) => text.includes(`container_${TAG_MANAGER.container}.js`));
    };
    assert.equal(await loads(), false, 'no tag manager before the launch');

    await remote.run(`cd ${site} && echo KONZILO_LAUNCHED=1 >> server.env`, { quiet: true });
    await start(remote, site);
    const launched = await until('a build after the launch', async () => {
      const record = await published();
      return record.at > before.at && record;
    }, 300_000, 3000);
    assert.equal(launched.outcome, 'live', JSON.stringify(launched));
    await until('the launched release, which loads the tag manager', loads, 60_000);
  });

  // An update within the major (ADR 0013): the release address lists the patch after this
  // release, and `konzilo update`, run on the server by the account that owns the site, which
  // follows no repository, takes it, its files as they are: it checks the new images' signatures,
  // takes a backup to the site's destination, pulls, starts the patch and waits until each host
  // answers, and only then records it as the release in use.
  test('updates the site within its major to the newest release of it, its files as they are, after a backup, keeping its content, its people and their second factors', at('the update within the major'), async () => {
    assert.ok(admin, 'the first Admin has signed in');
    // A post the site's builds refuse already, for want of a headline, which the patch refuses alike.
    const alike = await copyOf('Refused already');
    await savePost(alike.path, alike.text.replace(/^headline: .*\n/m, ''), 'A post with no headline');
    const { posts } = await builtNow();
    assert.ok(posts[alike.path]?.refusals?.length > 0, JSON.stringify(posts));
    const kept = { post: await savedPost('Published in chromium'), members: await teamMembers() };
    const from = await headOn();
    const files = await filesOf();
    address.publish(`v${PATCH}`);
    const { length: builds } = await buildsLogged();
    say(`updating the site from ${THIS} to ${PATCH}`);
    const { status, said, at } = await update();
    assert.equal(status, 0, said);
    assert.ok(at(new RegExp(`^konzilo: checking the signatures of the \\d+ images of Konzilo ${dots(PATCH)}, the newest release of ${dots(MAJOR)}, which the site's files at ${from.slice(0, 8)} name$`)) >= 0, said);
    // Tried beside the live site, with the backup to the site's destination taken meanwhile, since the
    // patch moves no data, and both before anything of the live site is touched.
    const tried = `Konzilo ${dots(PATCH)}, at ${from.slice(0, 8)}`;
    const order = [/^konzilo: pulling /, new RegExp(`^konzilo: trying ${tried}, beside the live site`), /^konzilo: taking a backup$/, /^konzilo: took the snapshot [0-9a-f]{8} of backup destination 1$/, new RegExp(`^konzilo: ${tried}, passed its trial: `), new RegExp(`^konzilo: starting ${tried}, `)].map(at);
    assert.ok(order.every((line, place) => line >= 0 && (place === 0 || line > order[place - 1])), `${order.join(', ')} in\n${said}`);
    assert.doesNotMatch(said, /what people save waits/, 'and no save is held');
    say(noteUpdate(run, { file: 'site', version: PATCH, content: 'the posts of the install alone', said }));
    assert.ok(at(new RegExp(`^konzilo: updated the site from Konzilo ${dots(THIS)}, at ${from.slice(0, 8)}, to Konzilo ${dots(PATCH)}, at ${from.slice(0, 8)}$`)) >= 0, said);
    // The patch's images run, the files as they were, and the patch is the release in use.
    const got = await reached(remote, PATCH);
    run?.mark({ mark: 'reached', file: 'site', ...got });
    released = got.images;
    assert.deepEqual(released, imagesOf(PATCH));
    for (const { Service, Image } of await running()) assert.ok(released.includes(Image), `${Service} runs ${Image}`);
    assert.equal(await headOn(), from);
    assert.equal(await filesOf(), files, 'the site\'s files byte for byte as they were');
    assert.equal(await inUse(), PATCH);
    assert.ok(at(/^updated$/) >= 0, 'said on its standard output');
    // The first build refuses the post alike. What became of the trial's pages is a test of its own.
    [patchBuild] = await until('the patch\'s first build in the build log', async () => {
      const since = (await buildsLogged()).slice(builds);
      return since.length > 0 && since;
    }, 30_000, 1000);
    assert.deepEqual([...new Set(patchBuild.failures.map(({ file }) => file))], [alike.path], JSON.stringify(patchBuild));
    assert.equal((await live.run(`docker volume ls --quiet --filter name=${SITE}_trial; docker ps --all --quiet --filter label=com.docker.compose.service=trial`, { quiet: true })).trim(), '', 'nothing of the trial is left');
    await deletePost(alike.path, 'The post with no headline goes');
    // The content and the people as they were, and the first Admin signs in with the same second
    // factor.
    assert.deepEqual({ post: await savedPost('Published in chromium'), members: await teamMembers() }, kept);
    await until(`${kept.post.address} on the public site`, async () => (await ask({ name: names.site, path: kept.post.address })).status === 200, 300_000, 3000);
    await adminSignsIn();
  });

  test('takes the trial\'s pages over in the first build of the version it updated to, which runs Astro for none', at('the pages of the trial'), () => {
    assert.equal(patchBuild.trial, 'taken', JSON.stringify(patchBuild));
  });

  test('changes nothing where nothing newer of its major is out, saying the site is up to date', at('nothing newer to update to'), async () => {
    const from = await headOn();
    const { status, said, at } = await update();
    assert.equal(status, 0, said);
    assert.ok(at(new RegExp(`^konzilo: the site is up to date, at ${from.slice(0, 8)}, with Konzilo ${dots(PATCH)}, the newest release of ${dots(MAJOR)}$`)) >= 0, said);
    assert.ok(at(/^up to date$/) >= 0, 'said on its standard output');
    assert.equal(at(/^konzilo: taking a backup$/), -1, said);
    assert.equal(at(/^konzilo: trying /), -1, said);
  });

  // A repository named later whose developer's files take a newer major (ADR 0011, ADR 0013): the
  // site repository's files, made for the newer major, name it, and the release address lists of
  // it only its patch, whose images differ from the one in use's by their digests, and whose
  // `editors` moves the service's data forward, as a new release's step would, and stops, as a
  // release with a fault would (server/lib/release.js). The update takes the newest release of the
  // major the files name, and, since it does not come up, brings the previous commit, the folder's
  // repository, none, and the previous release back together, its images service by service, and
  // the backup it took, since the data had moved.
  test('takes the newer major a repository named later names, and where its version does not come up, brings the files, the folder\'s repository and the release before back together, its images service by service, and takes the backup in again, since that version had moved the service\'s data forward', at('the rollback'), async () => {
    const from = await headOn();
    const images = await imagesByService();
    const after = imagesOf(AFTER).map((reference) => reference.replace(/^.*@/, ''));
    assert.ok(after.every((digest) => !released.some((reference) => reference.endsWith(`@${digest}`))), 'the version after has images of its own');
    address.publish(`v${AFTER}`);
    // What a trial that failed leaves: the site as it was, its containers, their images, the release,
    // the files and the repository they follow, none, with the last build's record.
    const standing = async () => ({ containers: (await compose(live, site, 'ps --quiet', { quiet: true })).trim().split('\n').sort(), images: await imagesByService(), release: await inUse(), files: await filesOf(), head: await headOn(), followed: await followed(), source: (await published()).source });
    const failsItsTrial = async (why) => {
      await builtNow();
      const before = await standing();
      const { status, said } = await update(`--repository ${repository.address}`);
      assert.equal(status, 5, said);
      const tried = `Konzilo ${dots(AFTER)}, at ${repository.head().slice(0, 8)}`;
      assert.match(said, new RegExp(`konzilo: ${tried}, failed its trial beside the live site, which is as it was, Konzilo ${dots(PATCH)} at ${from.slice(0, 8)}: .*${why}`));
      assert.deepEqual(await standing(), before);
    };
    say('naming the site repository, whose design does not build');
    repository.commit('Break the layout', (work) => appendFileSync(join(work, 'src/layouts/Site.astro'), '\n{nothingOfThisName.at(0)}\n'));
    await failsItsTrial('nothingOfThisName is not defined');
    repository.revert();
    say('and one whose release refuses a post the site shows');
    const refusedThen = await copyOf(REFUSED);
    await savePost(refusedThen.path, refusedThen.text, 'A post the release after refuses');
    assert.equal((await builtNow()).posts[refusedThen.path]?.state, 'live');
    await failsItsTrial(`${dots(refusedThen.path)}, which the live site shows, is refused: `);
    await deletePost(refusedThen.path, 'The post goes');
    await builtNow();

    const to = repository.head();
    say(`naming the site repository, whose files name ${NEXT_MAJOR}, of which only a version that does not come up is out`);
    const updating = update(`--repository ${repository.address}`);
    // Its trial finds that it moves the service's data, so the saves are held: one made then, which
    // the server answers that it took, is there afterwards, though the backup is taken in again.
    await Promise.race([until('hold of the saves', isHeld, 900_000, 500), updating.then(({ said }) => assert.fail(`the update ended with no save held:\n${said}`))]);
    const heldPost = await copyOf('Saved while the data moves');
    const saving = savePost(heldPost.path, heldPost.text, 'A save made while the saves are held').then(() => true, () => false);
    assert.equal(await consentSent(), 503, 'and nothing a visitor sends is taken');
    const { status, said, at } = await updating;
    assert.equal(status, 3, said);
    const took = await saving;
    say(`the save made while the saves were held was ${took ? 'taken' : 'refused in its form'}`);
    if (took) assert.ok(await shaOf(heldPost.path), 'a save that was taken is there');
    assert.equal(await isHeld(), false);
    const tried = `Konzilo ${dots(AFTER)}, at ${to.slice(0, 8)}`;
    assert.ok(at(new RegExp(`^konzilo: fetched the site's files, at ${to.slice(0, 8)}, from ${dots(repository.address)}$`)) >= 0, said);
    assert.ok(at(new RegExp(`^konzilo: checking the signatures of the \\d+ images of Konzilo ${dots(AFTER)}, the newest release of ${dots(NEXT_MAJOR)}, which the site's files at ${to.slice(0, 8)} name$`)) >= 0, said);
    assert.match(said, new RegExp(`konzilo: ${tried}, did not come up: editors stopped with status 1: a version that moved the service's data forward, and does not start`));
    assert.match(said, new RegExp(`konzilo: taking the backup in again, the snapshot [0-9a-f]{8} of backup destination 1, since the service's data had moved forward, which Konzilo ${dots(PATCH)} cannot read`));
    assert.match(said, new RegExp(`konzilo: ${tried}, did not come up: .*\\. Konzilo ${dots(PATCH)}, at ${from.slice(0, 8)}, runs again, with the site as the backup taken before the update held it`));
    assert.doesNotMatch(said, /from now on/, 'the repository named is not the folder\'s');
    // The previous commit and release run again, the folder following no repository, each service
    // on the image it ran before, with the service's data as the backup held it.
    assert.equal(await headOn(), from);
    assert.equal(await followed(), '', 'the folder follows no repository, as before the update');
    assert.equal(await inUse(), PATCH);
    assert.deepEqual(await imagesByService(), images);
    const versions = JSON.parse((await compose(live, site, 'run --rm --no-deps -T backup node /konzilo/bin/konzilo-data-versions.js', { quiet: true })).trim().split('\n').at(-1));
    assert.ok(versions.service < 999, JSON.stringify(versions));
    // The backup taken in again took Caddy's data with the rest, so the certificates come again.
    await certificates(' after the backup taken in again');
    const { address: post } = await savedPost('Published in chromium');
    await until(`${post} on the public site`, async () => (await ask({ name: names.site, path: post })).status === 200, 300_000, 3000);
    await adminSignsIn();
    // The release is withdrawn.
    address.withdraw(`v${AFTER}`);
  });

  // The backup (ADR 0099): to a destination on a second server, by SFTP, with the backup's own SSH
  // key and the second server's host key alone; a post that names a person in the snapshot.
  const PASSAGE = 'Ebba Svensson, 070-123 45 67';
  const built = async (commit) => until(`a build of ${commit}`, async () => {
    const record = await published();
    return record.source === commit && record;
  }, 300_000, 3000);
  // Changes the source file of the post `title` by `change`, as the instance's account, and gives
  // the commit.
  const changePost = async (title, change, message) => {
    const { path } = await savedPost(title);
    const { sha, content } = await api('GET', `/repos/${SITE}/source/contents/${path}?ref=main`);
    const text = change(Buffer.from(content, 'base64').toString());
    return (await api('POST', `/repos/${SITE}/source/contents`, { branch: 'main', message, files: [{ operation: 'update', path, sha, content: Buffer.from(text).toString('base64') }] })).commit.sha;
  };
  const service = async (method, path, body) => {
    const answer = await ask({ name: names.admin, path, method, headers: { authorization: `token ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: answer.status, body: answer.body ? JSON.parse(answer.body) : null };
  };

  test('backs the site up by SFTP to a destination on a second server', at('the backup'), async () => {
    assert.ok(admin, 'the first Admin has signed in');
    await built(await changePost('Published in chromium', (text) => `${text.trimEnd()}\n\nAsk ${PASSAGE} about it.\n`, 'Name the contact'));
    say('backing up');
    backedUp = await headOn();
    const state = JSON.parse((await compose(remote, site, 'exec -T backup node /konzilo/bin/konzilo-backup.js now', { quiet: true })).trim().split('\n').at(-1));
    const [destination] = state.destinations;
    assert.equal(destination.failing, null, JSON.stringify(destination));
    snapshot = destination.last.snapshot;
    assert.match(snapshot, /^[0-9a-f]{64}$/);
  });

  test('restores onto the second server by the line with no repository, which takes the site\'s names, and its files from the backup, at the newest release of the major they name, making again a purge made after the backup, and the first Admin signs in there with the same second factor', at('the restore'), async () => {
    assert.ok(snapshot, 'a backup was taken');
    // After the backup: the passage taken out of the post by hand, and purged from every revision.
    await built(await changePost('Published in chromium', (text) => text.replace(`Ask ${PASSAGE} about it.`, 'Ask the office about it.'), 'Leave the contact out'));
    const asked = await service('POST', '/_konzilo/purge', { passage: PASSAGE, course: 'anyway' });
    assert.equal(asked.status, 202, JSON.stringify(asked.body));
    const purge = await until('the purge', async () => {
      const { body } = await service('GET', '/_konzilo/purge');
      return ['done', 'failed'].includes(body?.purge?.state) && body.purge;
    }, 900_000, 5000);
    assert.equal(purge.state, 'done', JSON.stringify(purge));
    await until('the purge noted at the destination', async () => (await compose(remote, site, 'exec -T backup ls /purges-made', { quiet: true })).trim() === '', 300_000, 5000);

    // The first server stops, and the site's names lead to the second.
    say('restoring onto the second server');
    await compose(remote, site, 'down');
    await making.repoint(Object.values(names), second.address);
    // The second server, prepared by the line with the same answers and the backup's key, which it
    // was shown, and no repository, as the site was installed, which brings the site back from the
    // newest backup before its first start: the line makes the site's folder for the newest
    // release, of the newer major, which is out now, and the restore hands itself to the patch, the
    // newest of the major the backup's files name, which takes them in place of the folder's.
    address.publish(`v${NEXT}`);
    second.tunnelBack = await ready(second.remote);
    await second.remote.write(`${PLACES.test}/backup-key`, `${backupKey}\n`, '0600');
    await making.served();
    second.ready = true;
    const restored = await install(second.remote, core, [...answers(), '--backup-key', `${PLACES.test}/backup-key`, '--restore'], { publicKey });
    assert.equal(restored.status, 0, restored.said);
    assert.match(restored.said, new RegExp(`konzilo-install: the site runs Konzilo ${dots(NEXT)}\n`), 'the folder made for the newest release');
    assert.match(restored.said, new RegExp(`konzilo: taking the site's files from the backup, at ${backedUp.slice(0, 8)}, in place of this folder's, which follows no repository\n`));
    assert.match(restored.said, new RegExp(`konzilo: the backup's site files name ${dots(MAJOR)}, another major than that of Konzilo ${dots(NEXT)}: Konzilo ${dots(PATCH)} takes the restore from here\n`));
    assert.match(restored.said, new RegExp(`konzilo: restored the site ${SITE} from the snapshot ${snapshot.slice(0, 8)} of destination 1, taken `));
    assert.match(restored.said, /konzilo: made again the purge of a passage, asked for by /);
    assert.doesNotMatch(restored.said, new RegExp(PASSAGE), 'the passage is never said');
    assert.doesNotMatch(restored.said, /shown this once/, 'a key given is not shown');
    await certificates(' on the second server');

    // The site runs there as it ran on the first: its files, following no repository, and the
    // patch, the release in use, its images by their digests.
    live = second.remote;
    assert.equal(await headOn(), backedUp);
    assert.equal(await followed(), '');
    assert.equal(await inUse(), PATCH);
    const got = await reached(live, PATCH);
    run?.mark({ mark: 'reached', file: 'site', ...got });
    released = got.images;
    assert.deepEqual(released, imagesOf(PATCH));
    for (const { Service, Image } of await running()) assert.ok(released.includes(Image), `${Service} runs ${Image}`);

    // Nothing of the passage in either repository's history, nor on the site.
    const search = (searched) => [
      'set -e',
      'cd /tmp',
      'H="Authorization: Basic $(printf \'konzilo:%s\' "$(cat /secret/token)" | base64 -w0)"',
      `git -c http.extraHeader="$H" clone --quiet --mirror http://forgejo:3000/${SITE}/${searched}.git r`,
      'cd r',
      `for commit in $(git rev-list --all); do git grep -i -l -F -e '${PASSAGE}' "$commit" -- || [ $? -eq 1 ]; done`,
      `git log --all --format=%B | grep -i -c -F -e '${PASSAGE}' || [ $? -eq 1 ]`,
    ].join('\n');
    for (const searched of ['source', 'content']) {
      const found = await second.remote.run(`cd ${site} && ${COMPOSE} run --rm --no-deps -T --entrypoint sh purge -s`, { input: search(searched), quiet: true });
      assert.equal(found.trim().split('\n').at(-1), '0', `${searched}: ${found}`);
      assert.equal(found.trim().split('\n').length, 1, `${searched}: ${found}`);
    }
    const { address: post } = await savedPost('Published in chromium');
    const page = await until('the post on the restored site', async () => {
      const answer = await ask({ name: names.site, path: post });
      return answer.status === 200 && answer;
    }, 300_000, 5000);
    assert.doesNotMatch(page.body, /Ebba Svensson/);

    // The first Admin signs in on the second server with the password and the second factor they
    // chose on the first, the browsers reaching it by the site's names.
    await until('the names leading to the second server where the browsers are', async () => (await remote.run(`getent ahostsv4 ${names.admin} | head -1`, { quiet: true })).startsWith(second.address), 300_000, 5000);
    const session = await openEditor('chromium', { origin: origins }, { start: `${origins.site}/admin`, launch });
    try {
      await signIn(session, { origin: origins }, admin);
      await session.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
    } finally {
      await session.browser.close();
    }
  });

  // Another account than the one that owns the site (ADR 0013), while a newer release than the one
  // the site runs is out: the launcher refuses it each command that changes the site before it takes
  // any release, and the command it gives, typed as it stands, lists the backups as that account
  // does. root lists them itself, out of the store of the account that owns the site, and runs each
  // command that does not change the site by the release the site runs, an export of its own among
  // them, which nobody else reads; one that may neither read that nor use Docker is told so.
  test('refuses root each command that changes the site, writing nothing in its home, and runs it the others by the release the site runs', at('another account'), async () => {
    const as = async (command, account = 'root') => {
      const said = await live.run(`set +e; cd ${site}; ${account === 'root' ? '' : `sudo -u ${account} -H `}${command} 2>&1; echo "status=$?"`);
      return { status: Number(/status=(\d+)\n?$/.exec(said)[1]), said: said.replace(/status=\d+\n?$/, '') };
    };
    // What the store holds, each file with its size and when it was written, and what root's home does.
    const stored = async () => live.run(`find ${PLACES.store} -type f -printf '%p %s %T@\\n' | sort | sha256sum`, { quiet: true });
    const inRootsHome = async () => live.run('find /root/.local /root/.config -path "*konzilo*" 2>/dev/null || true', { quiet: true });
    // The snapshots listed in what a command said, whatever the signatures' check says beside them.
    const listed = (said) => said.split('\n').filter((line) => /^[0-9a-f]{8} {2}/.test(line));
    const list = 'konzilo restore --list';
    // The commit the site is at, its files beside it, which eject would write its templates among, and
    // the release it runs.
    const changed = async () => live.run(`sudo -u konzilo git -C ${site} status --porcelain`, { quiet: true });
    const runs = [await headOn(), await changed(), await inUse()];
    const ofRoot = () => live.run(`find ${site} -user root | sort`, { quiet: true });
    const wasRoots = await ofRoot();
    const store = await stored();
    for (const command of ['konzilo start', 'konzilo update', 'konzilo import --replace site.konzilo', 'konzilo restore --replace', 'konzilo eject']) {
      const { status, said } = await as(command);
      assert.equal(status, 1, said);
      assert.equal(said, `konzilo: ${command.split(' ').slice(0, 2).join(' ')} runs as the account that owns the site's folder, konzilo, so nothing is changed: run it so:\n  sudo -u konzilo -i sh -c 'cd ${site} && ${command}'\n`);
    }
    const { status, said } = await as(list);
    assert.equal(status, 0, said);
    assert.ok(listed(said).some((line) => line.startsWith(snapshot.slice(0, 8))), said);
    // The release the site runs, and no newer one, and its Compose files. Held to what the owner was
    // told before the store was looked at, since the owner's own command writes there that it runs.
    assert.deepEqual(await as('konzilo --version'), { status: 0, said: `${runs[2]}\n` });
    const services = await as('konzilo compose ps --services');
    assert.equal(services.status, 0, services.said);
    assert.ok(services.said.split('\n').includes('forgejo'), services.said);
    // Of a repository another account owns, which Git refuses by itself.
    const made = await as('konzilo export --whole --unlocked /root/of-root.konzilo');
    assert.equal(made.status, 0, made.said);
    assert.equal((await live.run('stat -c "%U %a" /root/of-root.konzilo; rm /root/of-root.konzilo', { quiet: true })).trim(), 'root 600');
    assert.equal(await ofRoot(), wasRoots, 'nothing of root\'s in the site\'s folder');
    assert.equal(await inRootsHome(), '');
    const unread = await as('konzilo compose ps', 'site-backup');
    assert.equal(unread.status, 1, unread.said);
    assert.match(unread.said, /^konzilo: konzilo compose cannot run as this account: \S+ cannot be (read|run), permission denied\. Nothing is changed\. Run it as the account that owns the site's folder, konzilo:\n {2}sudo -u konzilo -i sh -c 'cd \S+ && konzilo compose ps'\n/);
    const other = await as(list, 'site-backup');
    assert.equal(other.status, 1, other.said);
    assert.match(other.said, /^konzilo: konzilo restore --list cannot list the site's backups as this account: \S+ cannot be (read|run), permission denied\. Nothing is changed\. Run it as the account that owns the site's folder, konzilo:\n/);
    // Neither wrote in the owner's store, which the owner's own commands do.
    assert.equal(await stored(), store);
    // The command each is given, as it stands, by root, who may use sudo.
    assert.deepEqual(listed(await live.run(other.said.split('\n')[1], { quiet: true })), listed(said));
    assert.deepEqual([await headOn(), await changed(), await inUse()], runs);
  });

  // A newer major (ADR 0011, ADR 0013), on the second server, which the restore brought the site
  // to: it waits for the site's files to name it. The site, the server's own on the built-in
  // templates, has no developer to name it, so its owner takes it by --major, which names it in the
  // site's package.json, in a commit of its own; and once it runs, --major with the older one is
  // refused.
  test('says a newer major is out and waits, takes it by the owner\'s --major, naming it in the site\'s files, and refuses the older major after it', at('the newer major'), async () => {
    const from = await headOn();
    const waits = await update();
    assert.equal(waits.status, 0, waits.said);
    assert.ok(waits.at(new RegExp(`^konzilo: Konzilo ${dots(NEXT)}, of a newer major, ${dots(NEXT_MAJOR)}, is out: the site's files name ${dots(MAJOR)}, so it waits; take it, with its built-in templates, by: konzilo update --major ${dots(NEXT_MAJOR)}$`)) >= 0, waits.said);
    assert.ok(waits.at(/^konzilo: the site is up to date, /) >= 0, waits.said);
    assert.equal(await inUse(), PATCH);

    say(`updating the site to ${NEXT} by --major ${NEXT_MAJOR}`);
    const moving = update(`--major ${NEXT_MAJOR}`);
    const unless = (what) => moving.then(({ said }) => assert.fail(`the update ended with no ${what}:\n${said}`));
    // A save made while the trial builds goes on being published, by the version in use where its
    // build is done before the switch; and one made once the site's data moves waits, and goes
    // through after it.
    await Promise.race([until('trial build', async () => (await live.run('docker ps --quiet --filter label=com.docker.compose.service=trial --filter volume=/live/work', { quiet: true })).trim(), 900_000, 500), unless('trial build')]);
    const during = await copyOf('Saved while the trial builds');
    await savePost(during.path, during.text, 'A save made while the trial builds');
    await Promise.race([until('hold of the saves', isHeld, 900_000, 500), unless('save held')]);
    const early = (await ask({ name: names.site, path: `/${during.slug}/` })).status === 200;
    say(`the save made while the trial built was ${early ? 'public before the switch' : 'not built yet at the switch'}`);
    const waiting = await copyOf('Saved while the data moves');
    const asked = Date.now();
    const saving = savePost(waiting.path, waiting.text, 'A save made while the saves are held').then(() => (Date.now() - asked) / 1000, (error) => error);
    assert.equal(await consentSent(), 503, 'and nothing a visitor sends is taken');
    const taken = await moving;
    assert.equal(taken.status, 0, taken.said);
    say(noteUpdate(run, { file: 'site', version: NEXT, content: 'the posts of the install alone', said: taken.said }));
    assert.ok(taken.at(/^konzilo: the new version moves the service's data forward, so what people save waits until the update is done$/) >= 0, taken.said);
    assert.equal(await isHeld(), false);
    const waited = await saving;
    say(`the save made while the saves were held ${typeof waited === 'number' ? `went through after ${waited.toFixed(0)} s` : `was refused in its form, ${waited.message.split('\n')[0]}, and is made again`}`);
    if (typeof waited !== 'number') await savePost(waiting.path, waiting.text, 'The save made again');
    for (const { slug } of [during, waiting]) await until(`/${slug}/ on the public site`, async () => (await ask({ name: names.site, path: `/${slug}/` })).status === 200, 300_000, 3000);
    const to = await headOn();
    assert.notEqual(to, from);
    assert.ok(taken.at(new RegExp(`^konzilo: checking the signatures of the \\d+ images of Konzilo ${dots(NEXT)}, the newest release of ${dots(NEXT_MAJOR)}, which the site takes by --major ${dots(NEXT_MAJOR)}$`)) >= 0, taken.said);
    assert.ok(taken.at(new RegExp(`^konzilo: the site's package\\.json names ${dots(NEXT_MAJOR)} in a commit of its own, ${to.slice(0, 8)}$`)) >= 0, taken.said);
    assert.ok(taken.at(new RegExp(`^konzilo: updated the site from Konzilo ${dots(PATCH)}, at ${from.slice(0, 8)}, to Konzilo ${dots(NEXT)}, at ${to.slice(0, 8)}$`)) >= 0, taken.said);
    assert.equal(JSON.parse(await live.run(`cat ${site}/package.json`, { quiet: true })).engines.konzilo, NEXT_MAJOR);
    const logged = async (format, commit) => (await live.run(`git -c safe.directory=${site} -C ${site} log -1 --format='${format}' ${commit}`, { quiet: true })).trim();
    assert.equal(await logged('%an %cI', to), `konzilo update ${await logged('%cI', from)}`, 'by Konzilo\'s own name, of the moment of the commit it stands on, so that it is the same made again');
    const got = await reached(live, NEXT);
    run?.mark({ mark: 'reached', file: 'site', ...got });
    released = got.images;
    assert.deepEqual(released, imagesOf(NEXT));
    for (const { Service, Image } of await running()) assert.ok(released.includes(Image), `${Service} runs ${Image}`);
    assert.equal(await inUse(), NEXT);

    const older = await update(`--major ${MAJOR}`);
    assert.equal(older.status, 1, older.said);
    assert.ok(older.at(new RegExp(`^konzilo: ${dots(MAJOR)} is older than ${dots(NEXT_MAJOR)}, the major of Konzilo ${dots(NEXT)}, which the site runs: a server never goes back to an older release, so nothing is updated, and the site runs as it was$`)) >= 0, older.said);
    assert.equal(await headOn(), to);
    assert.equal(await inUse(), NEXT);
    await adminSignsIn();
  });

  // A repository named later (ADR 0013): the site's files come from the site repository from then
  // on, whatever history the folder held, the server's own commits among it, at the release its
  // files name; the programs that read the site's files start again. A commit of it that names an
  // older major is refused, and the site runs as it was.
  test('takes the site\'s files from a repository named later, whatever history the folder held, and refuses a commit of it that names an older major', at('the repository named later'), async () => {
    const from = await headOn();
    const builder = (await compose(live, site, 'ps -q builder', { quiet: true })).trim();
    say('naming the site repository');
    const named = await update(`--repository ${repository.address}`);
    assert.equal(named.status, 0, named.said);
    const to = repository.head();
    assert.ok(named.at(new RegExp(`^konzilo: fetched the site's files, at ${to.slice(0, 8)}, from ${dots(repository.address)}$`)) >= 0, named.said);
    assert.ok(named.at(new RegExp(`^konzilo: the site's files come from ${dots(repository.address)} from now on$`)) >= 0, named.said);
    assert.ok(named.at(new RegExp(`^konzilo: updated the site from Konzilo ${dots(NEXT)}, at ${from.slice(0, 8)}, to Konzilo ${dots(NEXT)}, at ${to.slice(0, 8)}$`)) >= 0, named.said);
    assert.equal(await headOn(), to);
    assert.equal((await live.run(`git -c safe.directory=${site} -C ${site} remote get-url origin`, { quiet: true })).trim(), repository.address);
    const files = (await live.run(`ls -A ${site}`, { quiet: true })).trim().split('\n');
    for (const own of ['astro.config.mjs', 'site-description.json', 'src']) assert.ok(files.includes(own), `${own} in ${files.join(' ')}`);
    assert.notEqual((await compose(live, site, 'ps -q builder', { quiet: true })).trim(), builder, 'the builder starts again on the site\'s new files');
    assert.equal(await inUse(), NEXT);
    for (const { Service, Image } of await running()) assert.ok(released.includes(Image), `${Service} runs ${Image}`);

    const back = repository.nameMajor(MAJOR);
    const refused = await update();
    assert.equal(refused.status, 1, refused.said);
    assert.ok(refused.at(new RegExp(`^konzilo: the site's files at ${back.slice(0, 8)} name ${dots(MAJOR)}, older than ${dots(NEXT_MAJOR)}, the major of Konzilo ${dots(NEXT)}, which the site runs: a server never goes back to an older release, so nothing is updated, and the site runs as it was$`)) >= 0, refused.said);
    assert.equal(await headOn(), to);
    assert.equal(await inUse(), NEXT);
    // The site's developer takes the commit back out of the site repository.
    repository.revert();
    const { address: post } = await savedPost('Published in chromium');
    await until(`${post} on the public site`, async () => (await ask({ name: names.site, path: post })).status === 200, 300_000, 3000);
  });

  // A site's data sources on a server (ADR 0087): their network's one way out is the data sources'
  // proxy, which lets public addresses through alone, by whatever means a module reaches out, but a
  // private host the settings name, and a source reads none of the server's secrets. A source
  // declared in the site's folder, which `sources` prepares the site's code for through the proxy,
  // tries the cloud's metadata address, a private one every provider has, the stand-in SMTP
  // server's page by the private host the settings name, and the site's own public host over HTTP,
  // a public one.
  test('holds a data source to public addresses, by fetch and by node:http, but a private host the settings name, and to its own settings', { ...at('the data source'), timeout: 1_800_000 }, async () => {
    const metadata = 'http://169.254.169.254/';
    const named = `http://${PRIVATE_HOST}:8025/`;
    const probe = sourceProbe({
      fetched: { metadata, named },
      asked: { metadata, named, public: `http://${names.site}/sources/` },
      straight: `http://${names.site}/sources/`,
      readable: { serverEnv: '/site/server.env', secrets: `${PLACES.secrets}/instance-password` },
      listed: { runSecrets: '/run/secrets' },
    });
    const description = JSON.parse(await live.run(`cat ${site}/site-description.json`, { quiet: true }));
    description.sources = { probe: { label: 'Probe', module: 'sources/probe.js', types: ['report'], every: 1440, staleAfter: 1440, settings: { apiKey: { label: 'API key', secret: true } } } };
    // A folder the containers' user reads, as a clone of the site repository makes one.
    await live.run(`mkdir -p -m 0755 ${site}/sources`, { quiet: true });
    await live.write(`${site}/sources/probe.js`, probe);
    await live.write(`${site}/site-description.json`, `${JSON.stringify(description, null, 2)}\n`);
    say('waiting for sources to prepare the site\'s code through its proxy');
    await until('the site\'s code prepared for the source', async () => /sources runs probe/.test(await compose(live, site, 'logs --no-log-prefix sources', { quiet: true })), 900_000, 5000);
    // The service runs it once at its first minute, and the folder the two share holds one run at a
    // time, so a run of the test's own is handed in after that.
    await until('the service\'s own run of the source', async () => Number(await compose(live, site, shellWords(serviceRuns), { quiet: true })) > 0, 300_000, 5000);
    const result = JSON.parse(await compose(live, site, shellWords(handIn({ name: 'probe', settings: { apiKey: 'probe-key' } })), { quiet: true }));
    const { state } = result.answer ?? assert.fail(JSON.stringify(result));
    assert.equal(state.fetched.metadata.refused, '169.254.169.254 leads to a private network, which a data source does not reach unless a setting names the host');
    assert.equal(state.asked.metadata.status, 502, JSON.stringify(state.asked.metadata));
    assert.equal(state.asked.metadata.proxyStatus, 'konzilo-sources-proxy; error=destination_ip_prohibited');
    // The private host the settings name is reached, by either.
    assert.equal(state.fetched.named.status, 200, JSON.stringify(state.fetched.named));
    assert.equal(state.asked.named.status, 200, JSON.stringify(state.asked.named));
    // The public host's web server answers HTTP by leading to HTTPS.
    assert.ok([301, 308].includes(state.asked.public.status), JSON.stringify(state.asked.public));
    assert.equal(state.asked.public.location, `${origins.site}/sources/`);
    assert.ok(state.straight.refused, `no way out but the proxy: ${JSON.stringify(state.straight)}`);
    assert.match(await compose(live, site, 'logs --no-log-prefix sources-proxy', { quiet: true }), /refused 169\.254\.169\.254, which leads to a private network/);

    assert.deepEqual(state.settings, { apiKey: 'probe-key' });
    assert.deepEqual(state.environment, ['HTTPS_PROXY', 'HTTP_PROXY', 'KONZILO_SOURCE_RUN', 'NODE_USE_ENV_PROXY', 'PATH', 'http_proxy', 'https_proxy']);
    assert.deepEqual([state.readable.serverEnv, state.readable.secrets], ['EACCES', 'ENOENT'], 'server.env readable by its owner alone, and the secrets out of reach');
    assert.ok(state.listed.runSecrets === 'ENOENT' || state.listed.runSecrets.length === 0, JSON.stringify(state.listed.runSecrets));
    // Every file the container's user may read, but the processes' and devices' own and the
    // dependencies' folders, holds neither the instance's password nor its token.
    const swept = await live.run(`cd ${site} && set +e; cat ${PLACES.secrets}/instance-password - | ${COMPOSE} exec -T sources grep -rlsF --exclude-dir=proc --exclude-dir=sys --exclude-dir=dev --exclude-dir=node_modules --exclude-dir=.git -f - /; echo "status=$?"`, { input: `${token}\n`, quiet: true });
    assert.match(swept, /status=[12]\n?$/, swept);
    assert.equal(swept.replace(/status=\d\n?$/, '').trim(), '', 'no file a source reads holds a secret of the server\'s');
  });

});
