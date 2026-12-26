// The budgets of a site on a server of its own (ADR 0005): a site installed by the line that
// installs a site, compose/konzilo-install.sh, with no repository, on the built-in templates, from
// a release of this checkout the test makes, as server/site.test.js installs one, on a throwaway
// server of the one type the budgets were set on, compose/budgets.json says which, with fresh
// names in a test zone; its source given the demo content, as a local copy's seed gives it, and,
// where KONZILO_TEST_ARTICLES says so, as at a release, 1,000 articles of the test's own beside
// it, each with a photograph of its own made by code (server/lib/content.js). It measures four
// budgets, each against its limit for that content, and fails on each that is broken, naming the
// budget, the measure and the limit (scripts/budgets.js):
//
//   the start              from every container of the site stopped, Docker started again and the
//                          server's page cache dropped, as after the server restarts, until `docker
//                          compose up --wait` has every one up and the public host's start page
//                          answers, on the server; the median of three
//   the idle memory        what the site's containers hold together a minute after the last start,
//                          with nothing asked of them, as `docker stats` says it, the median of three
//   the save to the        from a save of an article, a commit by Forgejo's API, as the editor
//   public page            saves, until its public page shows it, here; the median of three
//   the first byte of a    the time to the first byte of the article's page over a new HTTPS
//   page                   connection, on the server, once the idle memory is measured and the
//                          live preview has made its first run over the site since the last start,
//                          with nothing else asked of it; the median of 21
//
// and reports each beside its limit. Last, it updates the site to the newer major after the candidate
// by `konzilo update --major`, whose trial builds all of that content beside the live site, and which
// holds what people save while it moves the site's data (ADR 0013), a post saved while the trial builds,
// as on a site people work on, so that the new version makes its first build anew within that hold; and
// it records how long each step took, that hold among them, and the most disk and memory the trial
// did, which no budget holds (server/lib/update-steps.js), and looks in the server's journal for the
// containers that send an archive, which are to have no log (ADR 0099). Around each sample of each measure, outside its time, it reads
// what each container's cgroup says of it, the processor it took, in how many periods its ceiling
// held it back and for how long, its memory peak and any memory killed, and the server's swap
// (server/lib/readings.js), into the run's record, so that a ceiling can be judged by how much it
// held a container back, which a measure's time does not say. A sample of the save taken while this
// machine failed to look a host up, or was slow to, says so too (server/lib/lookups.js), since it
// is then not the site's time alone. The type is never another: where no location has room for it, the test waits
// and asks again, half an hour at most, and then fails (server/lib/lab.js); and where
// KONZILO_TEST_SERVERS names another adapter than the one that makes it, or none, it measures
// nothing and says why, so that the server test passes with any adapter (ADR 0003).
//
// Then it runs the live run on the same site: the acceptance suite's live part, over HTTPS, with
// the demo content alone, which it first takes the site back to (server/lib/live-part.js,
// ADR 0014). It is here since this is the site with the demo content, and since a server of its
// own would take five certificates more. After it, where the certificates are the production CA's,
// it asks the browsers installed on this Mac the same way in, whose answers it says and which turn
// nothing red (server/lib/installed-browsers.js). It removes the server and its names whatever
// happened.
//
// Before the update, while the site runs the candidate, it takes the site off the server for the exit
// test, exported scrubbed by its owner's own command, which costs no server and no certificate more;
// the import on this machine comes once the server is gone (server/lib/leaving.js,
// server/exit.test.js).
//
//   npm run server                                  with server/site.test.js, the demo content
//   KONZILO_TEST_ARTICLES=1000 npm run server       at a release (docs/agents/release.md)
//   npm run server -- --focus budgets               its measures alone, a focused check, which
//                                                   certifies no release
//   npm run server -- --focus live                  the live run alone, on a server of any type
//   npm run server -- --focus exit                  the exit test alone, on a server of any type
//
// with the environment server/site.test.js says, KONZILO_TEST_CA=production among it at a release.
// It writes the content on this machine while its server is made, named and reached, and installs
// the site once both are done, and times each step of its setup and cleanup into the run's record,
// those that ran beside each other said so (server/lib/record.js).

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { standInMail } from '../acceptance/lib/own-server.js';
import { freePort } from '../acceptance/lib/taken-port.js';
import { fetchBy } from '../raise/lib/fetch-by.js';
import { brokenBudget, budgetReport, readBudgets, serverBudgets } from '../scripts/budgets.js';
import { givenRun } from '../scripts/gate-report.js';
import { runFolder } from '../scripts/run-folders.js';
import { majorOf } from '../src/launcher/pick.js';
import { releaseAddress } from '../tests/lib/launcher-releases.js';
import { serverBrowsers } from './lib/browsers.js';
import { handedReleases, inputOf, THIS, VERSIONS } from './lib/candidate.js';
import { siteNames } from './lib/certificates.js';
import { budgetContent } from './lib/content.js';
import { archiveFolder } from './lib/exit-run.js';
import { askInstalled, installedLine, unaskedWhy } from './lib/installed-browsers.js';
import { labFrom, leftOf, made as makings } from './lib/lab.js';
import { leave } from './lib/leaving.js';
import { cameThrough, copyFor, leftOutLine, markThrowaway, outsideLines, PARTS, runPart } from './lib/live-part.js';
import { heldBy, lookupsLine, lookupsOf } from './lib/lookups.js';
import { asOwner, compose, COMPOSE, install, PLACES, reached, upload } from './lib/prepare.js';
import { changeOf, heldBack, READ, readingsOf } from './lib/readings.js';
import { certificateCount, certificateJournal, certificatesLine, summaryOf, timerOf } from './lib/record.js';
import { makeReleases } from './lib/release.js';
import { remoteServer } from './lib/remote.js';
import { asking, certificateAuthority, forgejoApi, removedOnce, together, until, wait } from './lib/run.js';
import { focusFrom, outside, wantedReleases } from './lib/scenarios.js';
import { buildOf, pushContent, sendContent } from './lib/source.js';
import { noteUpdate, trialCopied, updateSteps, watchTrial } from './lib/update-steps.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

const focus = focusFrom(process.env);
// The budgets of the content measured, and the server type they were set on. The live run and the
// exit test by themselves measure none of them, so their site has the demo content alone, on a server
// of whichever type the lab gives.
const wanted = serverBudgets(readBudgets(), { ...process.env, ...(outside(focus, 'budgets', 'measures') ? { KONZILO_TEST_ARTICLES: '' } : {}) });
const unmeasured = outside(focus, 'budgets', 'measures') || wanted.unmeasured || false;
const TYPE = unmeasured ? null : wanted.type;

const { production: PRODUCTION, directory: CA, roots: ROOTS, trusted: TRUSTED } = certificateAuthority(core, process.env);
// What curl on the server checks a certificate against: the CA's roots alone, the staging roots the
// run gives or Let's Encrypt's two from Ubuntu's store, whichever CA the run takes. curl given no file
// loads the system's whole store at each new connection, which the first byte would carry and no
// visitor's browser pays.
const CURL_ROOTS = `--cacert ${PLACES.test}/certificate-roots.pem`;
const PRODUCTION_ROOTS = ['/etc/ssl/certs/ISRG_Root_X1.pem', '/etc/ssl/certs/ISRG_Root_X2.pem'];

// The run's record, where the invocation gives one (scripts/server.js).
const run = givenRun();
const SITE = 'site';
const STAND_IN = 'stand-in-mail';
// How long the second backup of an update is to take at the most, in seconds, with 1,000 articles
// more: it is told beside what it took, and turns nothing red, as one run on one server is too few
// to hold it by (ADR 0013).
const SECOND_BACKUP = 30;
const ADMIN = { login: 'adam', name: 'Adam Admin', email: 'adam@example.org' };
// The public key the line checks the images' signatures against, where another key than the core's
// maintainers' signs them, as server/site.test.js has it.
const PUBLIC_KEY = process.env.KONZILO_SIGNING_PUBLIC_KEY ? readFileSync(process.env.KONZILO_SIGNING_PUBLIC_KEY, 'utf8') : undefined;

describe(`the budgets of a site on a server of its own, with ${wanted.content}`, { skip: outside(focus, 'budgets') }, () => {
  // The run's own folder here: the server's key, and the content pushed to it.
  const work = runFolder('budgets-test');
  const log = process.env.KONZILO_TEST_LOG || join(tmpdir(), `konzilo-budgets-test-${process.pid}.log`);
  const say = (line) => {
    appendFileSync(log, `\n# ${new Date().toISOString()} ${line}\n`);
    console.log(`budgets: ${line}`);
  };
  let lab;
  let making;
  let remote;
  let server;
  let releases;
  let address;
  let tunnelBack;
  let names;
  let token;
  // The content's articles, each { path, title, address }, and the one the saves change.
  let articles;
  let saved;
  const site = PLACES.site;
  const measured = {};
  const timer = timerOf({ file: 'budgets', run });
  const setup = (step, work) => timer.time('setup', step, work);
  const cleanup = (step, work) => timer.time('cleanup', step, work);
  // What each container's cgroup and the server say now, outside any measure's time.
  const reading = async () => readingsOf(await remote.run(READ(SITE), { quiet: true }));
  // The sample `sample` of the measure `measure`, `value`, with what each container took of it from
  // the reading `before` to one now, and the marks of the name lookups that failed or were slow
  // while it was taken, `lookedUp`: into the run's record and the log, and a line of it said.
  const sampled = async (measure, sample, value, before, lookedUp = []) => {
    const change = changeOf(before, await reading());
    const held = heldBy(lookedUp);
    run?.mark({ mark: 'sample', measure, sample, value, change, ...held.mark });
    appendFileSync(log, `\n# what the containers took of ${measure} ${sample}: ${JSON.stringify(change)}\n`);
    say(`${measure} ${sample}: ${heldBack(change)}${held.said}`);
  };
  // The measure `measure` taken, `value`, from `samples` samples of the `wanted` it takes.
  const taken = (measure, value, samples, wantedSamples) => run?.mark({ mark: 'measure', measure, value, samples, wanted: wantedSamples, limit: wanted.limits[measure] ?? null });

  // The addresses of the site's hosts, as server/site.test.js finds them, and how it asks a host.
  const lookups = lookupsOf({ file: 'budgets', zoneName: () => lab.names.zone, note: (mark, line) => {
    run?.mark(mark);
    say(line);
  } });
  const ask = asking(TRUSTED, { find: lookups.find });
  const api = (method, path, body) => forgejoApi(ask, { name: names.git, token }, method, path, body);
  // The command that asks the public host for `path` on the server itself, as curl on its loopback,
  // over a new HTTPS connection, and writes `format`, curl's --write-out.
  const curl = (path, format) => `curl -s -o /dev/null --compressed ${CURL_ROOTS} --resolve ${names.site}:443:127.0.0.1 -w '${format}' https://${names.site}${path}`;
  // What curl wrote, asking for `path` on the server once for each of `times`, a line each.
  const onServer = (path, format, times = 1) => remote.run(`for n in $(seq ${times}); do ${curl(path, `${format}\\n`)}; done`, { quiet: true });
  // Whether the live preview has made its first run over the site since its container last started,
  // as it says in its log (firstRun() in src/preview/runner.js).
  const previewRan = async () => Number((await remote.run([
    `cd ${site}`,
    `preview=$(${COMPOSE} ps -q preview)`,
    'docker logs --since "$(docker inspect --format \'{{.State.StartedAt}}\' "$preview")" "$preview" 2>&1 | grep -c "The preview made its first run over the site" || true',
  ].join('\n'), { quiet: true })).trim()) > 0;
  // Each certificate the web server obtained, from the server's journal, which holds none of them any
  // more after an update with its trial and 1,000 articles: so it is read as they are obtained, and
  // at the end.
  const certificates = certificateCount({ file: 'budgets', server: () => lab.label, read: () => remote.run(certificateJournal(SITE), { quiet: true }), note: (mark) => run?.mark(mark) });
  // The memory each of the site's containers holds, as `docker stats` says it, in MiB, but the test's
  // own stand-in SMTP server's: { total, each }.
  const memory = async () => {
    const said = await remote.run(`docker stats --no-stream --format '{{.Name}}\\t{{.MemUsage}}' $(docker ps -q --filter label=com.docker.compose.project=${SITE})`, { quiet: true });
    const UNITS = { B: 1 / 1024 ** 2, KiB: 1 / 1024, kB: 1000 / 1024 ** 2, MiB: 1, MB: 1e6 / 1024 ** 2, GiB: 1024, GB: 1e9 / 1024 ** 2 };
    const each = Object.fromEntries(said.trim().split('\n').filter((line) => !line.startsWith(`${SITE}-${STAND_IN}-`)).map((line) => {
      const [name, usage] = line.split('\t');
      const [, value, unit] = /^([\d.]+)\s*([A-Za-z]+)/.exec(usage) ?? assert.fail(`docker stats said ${line}`);
      return [name, Number(value) * (UNITS[unit] ?? assert.fail(`docker stats said ${line}`))];
    }));
    return { total: Object.values(each).reduce((sum, value) => sum + value, 0), each };
  };
  const holds = (key) => {
    const broken = brokenBudget(key, measured[key], wanted.limits);
    assert.ok(broken === null, broken);
  };

  // The live run's: the process of its part under way, or of the installed browsers after it, and the tunnel to the browsers and the
  // mailbox.
  let part;
  let tunnel;

  const removeAll = removedOnce(async () => {
    part?.kill();
    tunnel?.close();
    tunnelBack?.close();
    try {
      await making?.remove();
    } finally {
      await address?.close();
      releases?.remove();
    }
    rmSync(work, { recursive: true, force: true });
  }, { first: () => certificates.look() });

  before(async () => {
    lab = labFrom(process.env, 'budgets');
    run?.mark({ mark: 'lab', file: 'budgets', label: lab.label });
    say(`the log is ${log}; making ${lab.label} below ${lab.names.zone}, ${TYPE ? `${TYPE} alone` : lab.servers.where}, with ${PRODUCTION ? 'Let\'s Encrypt\'s production' : 'Let\'s Encrypt\'s staging'} CA, and ${wanted.content}`);
    making = makings(lab, { log: say });
    // The candidate, which the line installs the site from: the invocation's, made once for all
    // its files, or, for this file run by itself, its own.
    const versions = wantedReleases({ focus, versions: VERSIONS, file: 'budgets' });
    releases = process.env.KONZILO_SERVER_RELEASES
      ? handedReleases(process.env.KONZILO_SERVER_RELEASES, { wanted: versions, input: inputOf(core), publicKey: process.env.KONZILO_SIGNING_PUBLIC_KEY || join(core, 'compose/image-signing-key.pub') })
      : await setup('images', () => makeReleases({ core, name: `konzilo-server-test-${lab.label}`, versions, say }));
    address = await releaseAddress({ folder: releases.releases, published: [`v${THIS}`] });
    const zone = `${lab.label}.${lab.names.zone}`;
    names = siteNames(zone);
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', `${lab.label}-key`, '-f', join(work, 'key')]);
    mkdirSync(join(work, 'content'));

    // The content written here while the server is made, named and reached, and the install once
    // both are done, each step timed as it runs. The content is the built-in templates' demo
    // content and site description, which the candidate carries as this checkout holds them.
    say(`writing ${wanted.content} as source files, beside the server's making`);
    [{ articles }] = await together(() => setup('content', () => budgetContent({ site: join(core, 'site-template/files'), articles: wanted.articles, into: join(work, 'content') })), async () => {
      server = await setup('server', () => making.server(lab.label, readFileSync(join(work, 'key.pub'), 'utf8').trim(), { ipv6: false, type: TYPE }));
      if (TYPE) assert.equal(server.type, TYPE);
      await setup('names', () => making.point(Object.values(names), server.ipv4));
      remote = remoteServer({ address: server.ipv4, key: join(work, 'key'), knownHosts: join(work, 'known_hosts'), log });
      await setup('server', () => remote.reachable());
      await markThrowaway(remote, { name: SITE, names });
      await remote.run(`mkdir -p -m 0700 ${PLACES.test} && mkdir -p -m 0755 ${PLACES.shared}`, { quiet: true });
      // The stand-in SMTP server, the server's own Compose file, which server.env names.
      await remote.write(`${PLACES.shared}/server-test.yaml`, ['services:', ...standInMail({ page: '127.0.0.1:8025:8025' }), ''].join('\n'));
      if (ROOTS.length > 0) await remote.write(`${PLACES.test}/certificate-roots.pem`, TRUSTED.join('\n'));
      else await remote.run(`cat ${PRODUCTION_ROOTS.join(' ')} > ${PLACES.test}/certificate-roots.pem`, { quiet: true });
      tunnelBack = await remote.reverse({ [releases.port]: releases.port, [address.port]: address.port });
      say('waiting for the zone\'s servers to answer with the names');
      await setup('names', () => making.served());
    });
    [saved] = articles;
    say(`installing the site, on the built-in templates of ${THIS}, by the line`);
    const installed = await setup('install', () => install(remote, core, [
      '--public-host', names.site,
      '--admin-host', names.admin,
      '--certificate-email', `${lab.label}@${lab.names.zone}`,
      '--certificate-ca', CA,
      ...(ROOTS.length > 0 ? ['--certificate-roots', `${PLACES.test}/certificate-roots.pem`] : []),
      '--smtp', `${STAND_IN}:1025`,
      '--smtp-protocol', 'smtp',
      '--mail-from', `konzilo@${names.site}`,
      '--first-admin-username', ADMIN.login,
      '--first-admin-name', ADMIN.name,
      '--first-admin-email', ADMIN.email,
      '--backup', 'none',
      '--setting', `COMPOSE_FILE=${PLACES.shared}/server-test.yaml`,
      '--setting', `KONZILO_RELEASE_ADDRESS=${address.address}`,
      // Nothing but the site itself runs beside a measure.
      '--setting', 'KONZILO_AUTO_UPDATE=off',
    ], { publicKey: PUBLIC_KEY }));
    assert.equal(installed.status, 0, installed.said);
    run?.mark({ mark: 'reached', file: 'budgets', ...(await reached(remote, THIS)) });
    token = (await compose(remote, site, 'run --rm --no-deps --entrypoint cat code /state/instance-token', { quiet: true })).trim();
    say('waiting for the certificates');
    await setup('certificates', async () => {
      for (const name of Object.values(names)) await until(`a certificate for ${name}`, async () => (await ask({ name, path: name === names.git ? '/api/healthz' : '/' })).status > 0, 600_000, 5000);
      await certificates.look();
    });

    say(`pushing ${wanted.content}, ${articles.length.toLocaleString('en-GB')} articles in all`);
    await setup('upload', () => sendContent(remote, join(work, 'content')));
    const first = await reading();
    const pushed = Date.now();
    const commit = await setup('push', () => pushContent(remote, SITE));
    say(`waiting for the first build of ${commit.slice(0, 8)}`);
    await setup('first build', () => buildOf(remote, commit, { within: 10_800_000 }));
    await sampled('the first build', 1, (Date.now() - pushed) / 1000, first);
    say(`the first build with ${wanted.content} was public ${((Date.now() - pushed) / 60_000).toFixed(1)} min after the push`);
    // What a release holds on the disk, in megabytes of a million bytes, which ADR 0005 records
    // beside the budgets.
    const release = await compose(remote, site, 'exec -T builder sh -c \'du -sk "$(ls -d /public/releases/*/ | sort | tail -1)"\'', { quiet: true }).then((said) => `${Math.round(Number(said.trim().split(/\s/)[0]) * 1024 / 1e6).toLocaleString('en-GB')} MB`, (error) => `what du could not say: ${error.message.split('\n')[0]}`);
    say(`its release holds ${release} on the disk`);
    await until(`${saved.address} on the public site`, async () => (await ask({ name: names.site, path: saved.address })).status === 200, 300_000, 3000);
  }, { timeout: 14_400_000 });

  after(async () => {
    try {
      for (const line of unmeasured ? [] : budgetReport(measured, wanted.limits)) say(`${line}${server ? `, with ${wanted.content}, on ${server.type} at ${server.location}` : ''}`);
      if (remote) {
        await cleanup('logs', () => compose(remote, site, 'logs --no-color', { quiet: true }).then((said) => appendFileSync(log, `\n# Compose's logs\n${said}`), () => {}));
        await cleanup('certificates counted', async () => {
          await certificates.look();
          say(`certificates: ${certificatesLine(certificates.found())}`);
        });
      }
    } finally {
      const failed = await cleanup('removal', () => removeAll()).then(() => null, (error) => error);
      // A server of the run's name that is left all the same goes by that name.
      const left = lab ? await lab.servers.remove({ name: lab.label }).then(() => leftOf(lab)) : [];
      for (const line of [...summaryOf(timer.marks), lookupsLine(lookups.marks)].filter(Boolean)) say(line);
      if (failed) throw failed;
      assert.deepEqual(left, [], 'nothing of the run left in the lab');
      say('removed the server and its names');
    }
  }, { timeout: 600_000 });

  // The article the saves change, with the line `marker` more: what saves it, by `message`, once it is
  // called.
  const adding = async (marker, message) => {
    const { sha, content } = await api('GET', `/repos/${SITE}/source/contents/${saved.path}?ref=main`);
    const text = `${Buffer.from(content, 'base64').toString('utf8').trimEnd()}\n\n${marker}\n`;
    return () => api('POST', `/repos/${SITE}/source/contents`, { branch: 'main', message, files: [{ operation: 'update', path: saved.path, sha, content: Buffer.from(text).toString('base64') }] });
  };

  test('holds the save to the public page to its budget', { skip: unmeasured }, async () => {
    const times = [];
    for (let n = 1; n <= 3; n += 1) {
      const marker = `Saved by the measure ${n} of ${lab.label}.`;
      const save = await adding(marker, `Save ${n} of the budgets' measure`);
      const before = await reading();
      const lookedUpBefore = lookups.marks.length;
      const begun = performance.now();
      const { commit } = await save();
      await until(`save ${n} on the public site`, async () => (await ask({ name: names.site, path: saved.address })).body.includes(marker), 900_000, 500);
      times.push((performance.now() - begun) / 1000);
      say(`save ${n} was on the public page after ${times.at(-1).toFixed(1)} s`);
      await sampled('the save to the public page', n, times.at(-1), before, lookups.marks.slice(lookedUpBefore));
      // Its build recorded, before the next save.
      await buildOf(remote, commit.sha);
    }
    measured.saveToPublicPageSeconds = median(times);
    taken('saveToPublicPageSeconds', measured.saveToPublicPageSeconds, times.length, 3);
    holds('saveToPublicPageSeconds');
  }, { timeout: 3_600_000 });

  // Each start from a server as after it restarts: the site's containers stopped, then Docker and
  // containerd, the page cache dropped, so that every image and volume is read from the disk again,
  // and Docker started; the clock runs from Docker answering. The test's stand-in SMTP server starts
  // first, outside the clock, since it is none of the site's.
  test('holds the start to its budget', { skip: unmeasured }, async () => {
    const times = [];
    for (let n = 1; n <= 3; n += 1) {
      // Read before the containers stop; each starts in a new cgroup, read once the site is up,
      // before anything stops it, as what its start took from nothing.
      const before = await reading();
      const milliseconds = await remote.run([
        `cd ${site}`,
        `${COMPOSE} stop`,
        'systemctl stop docker.socket docker.service containerd.service',
        'sync',
        'echo 3 > /proc/sys/vm/drop_caches',
        'systemctl start docker.service',
        'until docker info >/dev/null 2>&1; do sleep 0.2; done',
        `${COMPOSE} up --detach --no-deps ${STAND_IN} >/dev/null 2>&1`,
        'begun=$(date +%s%N)',
        `${COMPOSE} up --wait --wait-timeout 1200 >/dev/null`,
        `until [ "$(${curl('/', '%{http_code}')})" = 200 ]; do sleep 0.2; done`,
        'echo $(( ($(date +%s%N) - begun) / 1000000 ))',
      ].join('\n'));
      times.push(Number(milliseconds.trim().split('\n').at(-1)) / 1000);
      say(`start ${n}: the site was up in ${times.at(-1).toFixed(1)} s`);
      await sampled('the start', n, times.at(-1), before);
    }
    measured.startSeconds = median(times);
    taken('startSeconds', measured.startSeconds, times.length, 3);
    holds('startSeconds');
  }, { timeout: 3_600_000 });

  test('holds the idle memory to its budget', { skip: unmeasured }, async () => {
    const before = await reading();
    await wait(60_000);
    const samples = [];
    for (let n = 0; n < 3; n += 1) {
      if (n > 0) await wait(10_000);
      samples.push(await memory());
    }
    const middle = samples.find(({ total }) => total === median(samples.map((one) => one.total)));
    say(`the idle memory: ${Object.entries(middle.each).sort(([, a], [, b]) => b - a).map(([name, mib]) => `${name} ${mib.toFixed(0)} MiB`).join(', ')}`);
    measured.idleMemoryMebibytes = middle.total;
    await sampled('the idle memory', 1, middle.total, before);
    taken('idleMemoryMebibytes', measured.idleMemoryMebibytes, samples.length, 3);
    holds('idleMemoryMebibytes');
  }, { timeout: 600_000 });

  // Last of the measures, once the site is at rest: left alone a while, so that no work a save left behind moves it,
  // and the live preview done with its first run over the site, which it begins anew at each start
  // and which makes a master of every photograph, for minutes with 1,000 articles, on every
  // processor the server has free. What a page takes while that run goes on is asked too, and said
  // beside the measure, which has the budget.
  test('holds the first byte of a page to its budget', { skip: unmeasured }, async () => {
    const asked = async () => (await onServer(saved.address, '%{http_code} %{time_starttransfer}', 21)).trim().split('\n').map((line) => {
      const [status, seconds] = line.split(' ');
      assert.equal(status, '200', line);
      return Number(seconds) * 1000;
    });
    const listed = (times) => times.map((ms) => ms.toFixed(1)).join(', ');
    if (!await previewRan()) {
      const busy = await asked();
      // Said of the run only where it still went on once the last was answered.
      if (!await previewRan()) say(`the first byte of ${saved.address} while the preview makes its first run: ${median(busy).toFixed(1)} ms, which no budget holds: ${listed(busy)} ms`);
    }
    const begun = performance.now();
    await until('first run of the preview over the site', previewRan, 1_800_000, 5000);
    say(`the preview had made its first run over the site after ${((performance.now() - begun) / 1000).toFixed(0)} s more`);
    // What its end leaves behind, such as the content folder it writes, is let settle.
    await wait(30_000);
    const before = await reading();
    const times = await asked();
    say(`the first byte of ${saved.address} on the server: ${listed(times)} ms`);
    measured.firstByteMilliseconds = median(times);
    await sampled('the first byte', 1, measured.firstByteMilliseconds, before);
    taken('firstByteMilliseconds', measured.firstByteMilliseconds, times.length, 21);
    holds('firstByteMilliseconds');
  }, { timeout: 2_400_000 });

  // The exit test's first half (server/lib/leaving.js), once the site is measured and while it runs
  // the candidate, which imports the archive.
  test('gives whoever leaves the whole site, scrubbed, by its owner\'s own command', { skip: outside(focus, 'budgets', 'exit') }, () => timer.time('export', 'for leaving', () => leave({
    site: { origin: Object.fromEntries(['site', 'admin', 'git'].map((host) => [host, `https://${names[host]}`])), get: fetchBy(ask), repository: `${SITE}/source` },
    remote,
    credential: `token ${token}`,
    person: ADMIN.login,
    version: THIS,
    into: archiveFolder(releases),
    say,
  })), { timeout: 2_400_000 });

  // The site is saved on once the trial has copied it, so that the first build after the switch is of
  // more than the trial's, and makes the whole site, as it does wherever people work while it is
  // updated; one that takes the trial's pages over is server/site.test.js's.
  test('updates the site, after a trial build of all its content beside it, and records the time of each step', { skip: unmeasured }, async () => {
    const { major } = VERSIONS;
    address.publish(`v${major}`);
    say(`updating the site from ${THIS} to ${major}`);
    const done = `${PLACES.test}/updated`;
    const watching = remote.run(watchTrial({ project: SITE, until: done }), { quiet: true });
    const marker = `Saved while the trial of ${major} was built for ${lab.label}.`;
    const save = await adding(marker, 'A save made while the trial builds');
    const shown = async () => (await ask({ name: names.site, path: saved.address })).body.includes(marker);
    const updating = asOwner(remote, `konzilo update --major ${majorOf(major)}`).finally(() => remote.run(`touch ${done}`, { quiet: true }));
    await Promise.race([
      until('trial\'s copy of the site', async () => (await remote.run(trialCopied({ project: SITE }), { quiet: true })).trim(), 900_000, 500),
      updating.then((ended) => assert.fail(`the update ended with no trial build:\n${ended.said}`)),
    ]);
    await save();
    say('a post is saved while the trial builds');
    const { status, said } = await updating;
    const most = JSON.parse((await watching).trim().split('\n').at(-1));
    assert.equal(status, 0, said);
    assert.match(said, /passed its trial/);
    assert.match(said, /what people save waits until the update is done/);
    say(noteUpdate(run, { file: 'budgets', version: major, content: `${wanted.content}, and a post saved while the trial was built`, said, most }));
    say(`the second backup, for which people's saves wait, took ${updateSteps(said)['second backup']} s, of the ${SECOND_BACKUP} s it is to stay within`);
    // Of the site's containers the server's journal holds what each said, but of none that sent an
    // archive, the update's two and the export's above, whose every secret it would hold (ADR 0099).
    const logged = (await remote.run('journalctl --no-pager --field CONTAINER_NAME', { quiet: true })).trim().split('\n');
    assert.ok(logged.includes(`${SITE}-web-1`), logged.join(', '));
    assert.deepEqual(logged.filter((name) => /-(?:collect|backup)-run-/.test(name)), []);
    await until('save made while the trial built on the public site', shown, 300_000, 3000);
  }, { timeout: 7_200_000 });

  // The live run (server/lib/live-part.js), after the measures, which are of a site nobody asks.
  describe('the acceptance suite against the site, over HTTPS', { skip: outside(focus, 'budgets', 'live') }, () => {
    const copy = join(work, 'live-copy.json');
    const parts = [];

    before(async () => {
      if (wanted.articles > 0) {
        say('taking the site back to the demo content, which the suite\'s tests are of');
        await setup('the demo content alone', async () => {
          mkdirSync(join(work, 'demo'));
          await budgetContent({ site: join(core, 'site-template/files'), articles: 0, into: join(work, 'demo') });
          await sendContent(remote, join(work, 'demo'));
          await buildOf(remote, await pushContent(remote, SITE, { alone: true }), { within: 3_600_000, removes: true });
        });
      }
      // The site mails nobody until an Admin says how on the *Mail* page (ADR 0045): here to the
      // stand-in, whose page is the mailbox the copy names.
      const mail = { adapter: 'smtp', smtp: { host: STAND_IN, port: 1025, security: 'none', username: '', password: '', sender: `konzilo@${names.site}` }, forms: {} };
      const set = await ask({ name: names.admin, path: '/_konzilo/mail', method: 'PUT', headers: { authorization: `token ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(mail) });
      assert.equal(set.status, 200, set.body);
      say('starting the browsers');
      await setup('browsers', async () => {
        await serverBrowsers(remote, core, ROOTS);
        const ports = { browsers: await freePort(), mail: await freePort() };
        tunnel = await remote.tunnel({ [ports.browsers]: 3000, [ports.mail]: 8025 });
        writeFileSync(copy, JSON.stringify(copyFor({ name: SITE, names, address: server.ipv4, asOperator: remote.asOperator, ports, roots: ROOTS })), { mode: 0o600 });
      });
    }, { timeout: 4_800_000 });

    for (const one of PARTS) {
      test(`passes ${one.name}`, async () => {
        const begun = performance.now();
        const came = await timer.time('live', one.name, () => runPart(one, {
          core,
          copy,
          work,
          say: (chunk) => {
            appendFileSync(log, chunk);
            process.stdout.write(chunk);
          },
          started: (child) => { part = child; },
        }));
        const seconds = (performance.now() - begun) / 1000;
        const result = { file: one.file, seconds, within: one.within, ...came };
        parts.push({ name: one.name, ...result });
        run?.mark({ mark: 'live', part: one.name, ...result });
        say(`${one.name}: ${came.passed} passed, ${came.failed.length} failed, ${came.skipped.length} left out and ${came.unchosen.length} of its file's not chosen, in ${seconds.toFixed(0)} s of the ${one.within} its budget gives it`);
        assert.deepEqual(came.failed, [], `${one.name}, whose tests' own words stand above and in ${log}`);
        assert.ok(seconds <= one.within, `${one.name} took ${seconds.toFixed(0)} s, over its budget of ${one.within} (server/lib/live-part.js)`);
      });
    }

    test('ran every part, and says what no part proves', () => {
      say(`the live run took ${parts.reduce((sum, { seconds }) => sum + seconds, 0).toFixed(0)} s: ${parts.map(({ name, seconds, within }) => `${name} ${seconds.toFixed(0)} of ${within}`).join(', ')}`);
      for (const line of [leftOutLine(parts), ...outsideLines(parts)]) say(line);
      assert.equal(cameThrough(parts), true, 'every part ran, and passed within its time budget');
    });

    // What they came to stands beside what the run certifies (scripts/server.js).
    test('asks the installed browsers, whose answers turn nothing red', async () => {
      const unasked = unaskedWhy({ roots: ROOTS, passed: cameThrough(parts) === true });
      const result = unasked ? { asked: [], unasked } : await askInstalled({
        core,
        copy,
        say: (chunk) => {
          appendFileSync(log, chunk);
          process.stdout.write(chunk);
        },
        started: (child) => { part = child; },
      });
      run?.mark({ mark: 'installed', ...result });
      say(installedLine(result));
    });
  });
});
