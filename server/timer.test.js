// The update timer on a server of its own (ADR 0013), as the line sets it up: the site installed by
// the line with no repository, on the built-in templates, from a stand-in of this checkout, 1.0.0,
// since below it no minor waits for the night; then, by the timer's own ticks and with nobody at the
// server, a patch set out for within a tick, the site's files byte for byte as they were, while the
// minor beside it waits for the window; what stands in the way of the minor, a file of the site's changed by hand,
// met again at the next try and told of once; the minor taken once that is put right, and the images
// of the release no longer needed gone; a patch that refuses a post the site shows, so that it fails
// its trial, not taken and not tried again, with why; a newer major never taken; each told to the
// Admins by mail through the stand-in SMTP server, once; and the modes `tell`, which takes nothing,
// and `off`, which asks nothing, set by `konzilo auto-update` or by hand in server.env, and left as
// they are by the line run again. A test that stands on one that failed is skipped (server/lib/standing.js).
//
//   npm run server -- --focus timer             this file alone, the one way it is run, since it
//                                               waits for the timer, about five minutes a tick; a
//                                               release runs it so too (docs/agents/release.md)
//
// with the environment server/site.test.js says, and always the staging CA. It removes the server and
// its names whatever happened.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test as nodeTest } from 'node:test';
import { fileURLToPath } from 'node:url';

import { mailsTo } from '../acceptance/lib/mailbox.js';
import { standInMail } from '../acceptance/lib/own-server.js';
import { freePort } from '../acceptance/lib/site.js';
import { givenRun } from '../scripts/gate-report.js';
import { runFolder } from '../scripts/run-folders.js';
import { releaseAddress } from '../tests/lib/launcher-releases.js';
import { handedReleases, inputOf, VERSIONS } from './lib/candidate.js';
import { siteNames } from './lib/certificates.js';
import { REFUSED } from './lib/changed-core.js';
import { budgetContent } from './lib/content.js';
import { labFrom, leftOf, made as makings } from './lib/lab.js';
import { lookupsLine, lookupsOf } from './lib/lookups.js';
import { asOwner, compose, install, PLACES, reached } from './lib/prepare.js';
import { certificateCount, certificateJournal, certificatesLine, summaryOf, timerOf } from './lib/record.js';
import { makeReleases } from './lib/release.js';
import { remoteServer } from './lib/remote.js';
import { asking, certificateAuthority, removedOnce, until, wait } from './lib/run.js';
import { buildOf, pushContent, sendContent } from './lib/source.js';
import { focusFrom, outside, TIMER_TESTS, TIMER_VERSIONS, wantedReleases } from './lib/scenarios.js';
import { standing } from './lib/standing.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const { directory: CA, roots: ROOTS, trusted: TRUSTED } = certificateAuthority(core, process.env);
const focus = focusFrom(process.env);
const run = givenRun();
const test = standing(nodeTest, TIMER_TESTS);

const { this: FIRST, patch: PATCH, minor: MINOR, worse: WORSE } = TIMER_VERSIONS;
// Releases the timer tells of and never takes, listed with files nothing fetches.
const [NEXT_MINOR, MAJOR] = ['1.2.0', '2.0.0'];
const SITE = 'site';
const ADMIN = { login: 'adam', name: 'Adam Admin', email: 'adam@example.org' };
const UNITS = { timer: 'konzilo-auto-update.timer', service: 'konzilo-auto-update' };
const MINUTE = 60_000;
// The longest between two ticks, with what a tick itself takes; and from the timer's start to its
// first, since the server's own second is counted from the next whole five minutes.
const TICK = 6 * MINUTE;
const FIRST_TICK = TICK + 5 * MINUTE;
// The longest an update by the timer may take from its release's publishing: a tick, and the update.
const UPDATE = 40 * MINUTE;
const site = PLACES.site;

describe('the update timer on a server of its own', { skip: outside(focus, 'timer') }, () => {
  const work = runFolder('timer-test');
  const log = process.env.KONZILO_TEST_LOG || join(tmpdir(), `konzilo-timer-test-${process.pid}.log`);
  const say = (line) => {
    appendFileSync(log, `\n# ${new Date().toISOString()} ${line}\n`);
    console.log(`timer: ${line}`);
  };
  let lab;
  let making;
  let remote;
  let releases;
  let address;
  let tunnelBack;
  let tunnel;
  let names;
  let mailbox;
  let answers;
  // The post the release that fails its trial refuses, { path, title, address }.
  let refused;
  const publicKey = process.env.KONZILO_SIGNING_PUBLIC_KEY ? readFileSync(process.env.KONZILO_SIGNING_PUBLIC_KEY, 'utf8') : undefined;
  const timer = timerOf({ file: 'timer', run });
  const setup = (step, does) => timer.time('setup', step, does);
  const cleanup = (step, does) => timer.time('cleanup', step, does);
  const lookups = lookupsOf({ file: 'timer', zoneName: () => lab.names.zone, note: (mark, line) => {
    run?.mark(mark);
    say(line);
  } });
  const ask = asking(TRUSTED, { find: lookups.find });

  const quiet = async (script) => (await remote.run(script, { quiet: true })).trim();
  const inUse = async () => {
    const { status, said } = await asOwner(remote, 'konzilo --version');
    assert.equal(status, 0, said);
    return said.trim().split('\n').at(-1);
  };
  // The site's files, byte for byte, but its server.env, whose window the test sets, and the commit.
  const filesOf = async () => `${await quiet(`git -c safe.directory=${site} -C ${site} rev-parse HEAD`)}\n${await quiet(`cd ${site} && find . -path ./.git -prune -o -type f ! -name server.env -print0 | sort -z | xargs -0 sha256sum`)}`;
  const enabled = () => quiet(`systemctl is-enabled ${UNITS.timer} || true`);
  const journal = () => quiet(`journalctl --no-pager -o cat -u ${UNITS.service}`);
  // The mails the Admins got from the timer, but Forgejo's own, by their subjects. A mail's lines
  // end with CRLF.
  const told = async () => (await mailsTo(mailbox, ADMIN.email)).filter(({ subject }) => /Konzilo \d/.test(subject)).map((mail) => ({ ...mail, text: mail.text.replaceAll('\r\n', '\n') }));
  const countOf = async (words) => (await told()).filter(({ subject }) => subject.includes(words)).length;
  // How often the timer has set out to take `version`, by its journal.
  const triedOf = async (version) => (await journal()).split('\n').filter((line) => line.includes(`Konzilo ${version} is out: updating the site`)).length;
  const mailOf = (words, within) => until(`a mail to the Admins whose subject has ${words}`, async () => (await told()).find(({ subject }) => subject.includes(words)), within, 5000);
  // Writes `value` as the setting `name` by hand in server.env, as whoever runs the server may.
  const setByHand = async (name, value) => {
    const { status, said } = await asOwner(remote, `sed -i '/^${name}=/d' server.env && echo '${name}=${value}' >> server.env`);
    assert.equal(status, 0, said);
  };
  // A window of `hours` in the server's time that begins `from` hours from the hour it is.
  const windowFrom = async (from, hours) => {
    const hour = Number(await quiet('date +%-H'));
    const at = (more) => `${String((hour + more + 24) % 24).padStart(2, '0')}:00`;
    return `${at(from)}-${at(from + hours)}`;
  };
  // Waits until the timer has run `ticks` times more.
  const ticks = async (many) => {
    for (let left = many; left > 0; left -= 1) {
      const last = await quiet(`systemctl show -p InactiveEnterTimestampMonotonic --value ${UNITS.service}`);
      await until('the timer\'s next tick', async () => (await quiet(`systemctl show -p InactiveEnterTimestampMonotonic --value ${UNITS.service}`)) !== last, FIRST_TICK, 5000);
    }
  };
  // The images that Docker holds on the server, by their digests, those with no tag among them.
  const imagesHeld = async () => new Set((await quiet('docker image ls --all --digests --format \'{{.Digest}}\'')).split('\n'));
  const digestsOf = (version) => Object.values(releases.made[version].images).map(({ reference }) => reference.replace(/^.*@/, ''));
  // Waits until no image of `version`'s alone is held, which goes once the timer has sent its mail,
  // and sees that each of the release in use and of the one before it is.
  const letsGoOf = async (version) => {
    const stay = [...digestsOf(PATCH), ...digestsOf(MINOR)];
    const own = digestsOf(version).filter((digest) => !stay.includes(digest));
    assert.ok(own.length > 0, `${version} has images of its own`);
    let held;
    await until(`the images of ${version} gone`, async () => {
      held = await imagesHeld();
      return own.every((digest) => !held.has(digest));
    }, 2 * TICK, 5000);
    assert.deepEqual(stay.filter((digest) => !held.has(digest)), [], `each image of ${PATCH} and ${MINOR} stays`);
  };
  // Lists `version` at the release address, with files that hold nothing.
  const listed = (version) => {
    const at = join(releases.releases, `v${version}`);
    mkdirSync(at, { recursive: true });
    for (const name of [`kntnt-konzilo-${version}.tgz`, `konzilo-compose-${version}.tgz`]) for (const suffix of ['', '.sigstore.json']) writeFileSync(join(at, `${name}${suffix}`), '');
    address.publish(`v${version}`);
  };

  // Each certificate the web server obtained, from the server's journal.
  const certificates = certificateCount({ file: 'timer', server: () => lab.label, read: () => remote.run(certificateJournal(SITE), { quiet: true }), note: (mark) => run?.mark(mark) });
  const removeAll = removedOnce(async () => {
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
    lab = labFrom(process.env, 'timer');
    run?.mark({ mark: 'lab', file: 'timer', label: lab.label });
    say(`the log is ${log}; making ${lab.label} below ${lab.names.zone}, ${lab.servers.where}, with Let's Encrypt's staging CA`);
    making = makings(lab, { log: say });
    const versions = wantedReleases({ focus, versions: VERSIONS, file: 'timer' });
    releases = process.env.KONZILO_SERVER_RELEASES
      ? handedReleases(process.env.KONZILO_SERVER_RELEASES, { wanted: versions, input: inputOf(core), publicKey: process.env.KONZILO_SIGNING_PUBLIC_KEY || join(core, 'compose/image-signing-key.pub') })
      : await setup('images', () => makeReleases({ core, name: `konzilo-server-test-${lab.label}`, versions, say }));
    address = await releaseAddress({ folder: releases.releases, published: [`v${FIRST}`] });
    names = siteNames(`${lab.label}.${lab.names.zone}`);
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', `${lab.label}-key`, '-f', join(work, 'key')]);
    const server = await setup('server', () => making.server(lab.label, readFileSync(join(work, 'key.pub'), 'utf8').trim(), { ipv6: false }));
    await setup('names', () => making.point(Object.values(names), server.ipv4));
    remote = remoteServer({ address: server.ipv4, key: join(work, 'key'), knownHosts: join(work, 'known_hosts'), log });
    await setup('server', () => remote.reachable());
    await remote.run(`mkdir -p -m 0700 ${PLACES.test} && mkdir -p -m 0755 ${PLACES.shared}`, { quiet: true });
    await remote.write(`${PLACES.shared}/server-test.yaml`, ['services:', ...standInMail({ page: '127.0.0.1:8025:8025' }), ''].join('\n'));
    if (ROOTS.length > 0) await remote.write(`${PLACES.test}/certificate-roots.pem`, TRUSTED.join('\n'));
    // A password with no username, which signs nobody in, so that the timer's mails take it from the
    // file the line keeps it in, with the rights it has there, though the stand-in asks for none.
    await remote.write(`${PLACES.test}/smtp-password`, 'a-password-of-the-test\n', '0600');
    tunnelBack = await remote.reverse({ [releases.port]: releases.port, [address.port]: address.port });
    await setup('names', () => making.served());
    answers = [
      '--public-host', names.site,
      '--admin-host', names.admin,
      '--certificate-email', `${lab.label}@${lab.names.zone}`,
      '--certificate-ca', CA,
      ...(ROOTS.length > 0 ? ['--certificate-roots', `${PLACES.test}/certificate-roots.pem`] : []),
      '--smtp', 'stand-in-mail:1025',
      '--smtp-protocol', 'smtp',
      '--smtp-password-file', `${PLACES.test}/smtp-password`,
      '--mail-from', `konzilo@${names.site}`,
      '--first-admin-username', ADMIN.login,
      '--first-admin-name', ADMIN.name,
      '--first-admin-email', ADMIN.email,
      '--backup', 'none',
      '--setting', `COMPOSE_FILE=${PLACES.shared}/server-test.yaml`,
      '--setting', `KONZILO_RELEASE_ADDRESS=${address.address}`,
    ];
    say(`installing the site, on the built-in templates of ${FIRST}, by the line`);
    const installed = await setup('install', () => install(remote, core, answers, { publicKey }));
    assert.equal(installed.status, 0, installed.said);
    assert.match(installed.said, /The server installs new versions of Konzilo by itself, and tells the Admins by mail/);
    run?.mark({ mark: 'reached', file: 'timer', ...(await reached(remote, FIRST)) });
    const port = await freePort();
    tunnel = await remote.tunnel({ [port]: 8025 });
    mailbox = `http://127.0.0.1:${port}`;
    await setup('certificates', async () => {
      for (const name of Object.values(names)) await until(`a certificate for ${name}`, async () => (await ask({ name, path: name === names.git ? '/api/healthz' : '/' })).status > 0, 600_000, 5000);
    });

    say('pushing the demo content, with a post more, which a release after this one refuses');
    await setup('content', async () => {
      const content = join(work, 'content');
      mkdirSync(content);
      const { articles: [like] } = await budgetContent({ site: join(core, 'site-template/files'), articles: 0, into: content });
      const slug = 'refused-by-the-release-after';
      refused = { path: like.path.replace(/[^/]+$/, `${createHash('sha256').update(slug).digest('hex').slice(0, 12)}.md`), title: REFUSED, address: like.address.replace(/[^/]+(\/?)$/, `${slug}$1`) };
      const text = readFileSync(join(content, like.path), 'utf8').replace(/^title: .*$/m, () => `title: ${JSON.stringify(REFUSED)}`).replace(/^slug: .*$/m, `slug: ${slug}`);
      writeFileSync(join(content, refused.path), text);
      await sendContent(remote, content);
      const record = await buildOf(remote, await pushContent(remote, SITE));
      assert.equal(record.posts[refused.path]?.state, 'live', JSON.stringify(record.posts[refused.path]));
    });
    await until(`${refused.address} on the public site`, async () => (await ask({ name: names.site, path: refused.address })).status === 200, 300_000, 3000);
  }, { timeout: 5_400_000 });

  after(async () => {
    try {
      if (remote) {
        await cleanup('logs', async () => {
          appendFileSync(log, `\n# the timer's journal\n${await journal().catch((error) => error.message)}\n`);
          await compose(remote, site, 'logs --no-color', { quiet: true }).then((said) => appendFileSync(log, `\n# Compose's logs\n${said}`), () => {});
        });
        await cleanup('certificates counted', async () => {
          await certificates.look();
          say(`certificates: ${certificatesLine(certificates.found())}`);
        });
      }
    } finally {
      const failed = await cleanup('removal', () => removeAll()).then(() => null, (error) => error);
      const left = lab ? await lab.servers.remove({ name: lab.label }).then(() => leftOf(lab)) : [];
      for (const line of [...summaryOf(timer.marks), lookupsLine(lookups.marks)].filter(Boolean)) say(line);
      if (failed) throw failed;
      assert.deepEqual(left, [], 'nothing of the run left in the lab');
      say('removed the server and its names');
    }
  }, { timeout: 600_000 });

  test('is set up by the line, in the mode take, and asks the release address for its list alone, with nothing to say in the journal where nothing is out', { key: 'the timer set up' }, async () => {
    assert.equal(await enabled(), 'enabled');
    const { status, said } = await asOwner(remote, 'konzilo auto-update');
    assert.equal(status, 0, said);
    assert.equal(said.trim().split('\n').at(-1), 'take');
    assert.doesNotMatch(said, /install line/, 'what the line set up is as the release wants it');
    const asked = address.asked.length;
    await ticks(2);
    const since = address.asked.slice(asked);
    assert.ok(since.length >= 2 && since.every((path) => /^\/releases(\?|$)/.test(path)), since.join('\n'));
    assert.equal(await journal(), '', 'a tick with nothing to do is not in the journal');
  });

  test('takes a patch at once and tells the Admins, the site\'s files byte for byte as they were, while the minor beside it waits for the window', { key: 'a patch at once' }, async () => {
    await setByHand('KONZILO_AUTO_UPDATE_WINDOW', await windowFrom(8, 2));
    const files = await filesOf();
    for (const version of [PATCH, MINOR]) address.publish(`v${version}`);
    say(`published ${PATCH} and ${MINOR}, outside the window`);
    await until(`the timer setting out for ${PATCH}`, async () => (await triedOf(PATCH)) === 1, TICK, 5000);
    await until(`${PATCH} in use`, async () => (await inUse()) === PATCH, UPDATE, 10_000);
    // Sent at the tick after the update, by the release then in use, which so leaves the minor alone.
    const { text } = await mailOf(`Konzilo ${PATCH}`, 2 * TICK);
    assert.match(text, new RegExp(`from Konzilo ${FIRST.replaceAll('.', '\\.')} to Konzilo ${PATCH.replaceAll('.', '\\.')}`));
    assert.equal(await inUse(), PATCH, 'the minor waits for the window');
    assert.equal(await filesOf(), files, 'the site\'s files byte for byte as they were');
    assert.equal((await ask({ name: names.site, path: refused.address })).status, 200);
    // The program that sent the mail reads the SMTP password's file before it sends, and fails
    // where it cannot, so this mail shows that it could, though the stand-in asks for no password.
    assert.equal(await quiet(`sed -n 's/^KONZILO_FORGEJO_SMTP_PASSWORD_FILE=//p' ${site}/server.env`), `${PLACES.secrets}/forgejo-smtp-password`);
    assert.equal(await quiet(`stat -c %a ${PLACES.secrets}/forgejo-smtp-password`), '640');
    run?.mark({ mark: 'reached', file: 'timer', ...(await reached(remote, PATCH)) });
  });

  test('tells the Admins once of what only a person can put right, though it meets it again at its next try, and changes nothing', { key: 'a refusal told once' }, async () => {
    const changed = await asOwner(remote, 'printf \'\\n\' >> package.json');
    assert.equal(changed.status, 0, changed.said);
    await setByHand('KONZILO_AUTO_UPDATE_WINDOW', await windowFrom(-1, 12));
    say(`opened the window for ${MINOR}, with a file of the site's changed by hand`);
    const { text } = await mailOf(`Konzilo ${MINOR}`, 2 * TICK);
    assert.match(text, /changed them by hand/);
    assert.match(text, /\n\nFor whoever runs the server:\n\n[^]*package\.json/);
    // Tried again, five minutes later and then ever more seldom, and said each time in the journal.
    await until('a second try', async () => (await triedOf(MINOR)) >= 2, 4 * TICK, 5000);
    await ticks(1);
    assert.ok((await journal()).split('\n').filter((line) => line.includes('has changes Git tracks')).length >= 2, 'each try says why in the journal');
    assert.equal(await countOf(`Konzilo ${MINOR}`), 1);
    assert.equal(await inUse(), PATCH);
  });

  test('takes the minor once nothing stands in its way, the window open', { key: 'a minor in the window' }, async () => {
    const back = await asOwner(remote, 'git checkout -- package.json');
    assert.equal(back.status, 0, back.said);
    await setByHand('KONZILO_AUTO_UPDATE_WINDOW', await windowFrom(-1, 12));
    await until(`${MINOR} in use`, async () => (await inUse()) === MINOR, UPDATE, 10_000);
    await mailOf(`now runs Konzilo ${MINOR}`, 2 * TICK);
    run?.mark({ mark: 'reached', file: 'timer', ...(await reached(remote, MINOR)) });
  });

  test('lets go of the images of the release before the one before, and of no other', { key: 'the images before it' }, () => letsGoOf(FIRST));

  test('does not take a patch that fails its trial, says why to the Admins, and does not try it again, the site as it was', { key: 'a failed trial' }, async () => {
    address.publish(`v${WORSE}`);
    say(`published ${WORSE}, which refuses a post the site shows`);
    const { subject, text } = await mailOf(`Konzilo ${WORSE}`, UPDATE);
    assert.match(subject, /was not installed$/);
    assert.ok(text.includes(REFUSED), text);
    assert.equal(await inUse(), MINOR);
    assert.equal((await ask({ name: names.site, path: refused.address })).status, 200);
    await ticks(3);
    assert.equal(await triedOf(WORSE), 1, 'tried once');
    assert.equal(await countOf(`Konzilo ${WORSE}`), 1, 'told once');
  });

  test('lets go of the images of the patch that failed its trial', { key: 'the images of what failed' }, () => letsGoOf(WORSE));

  test('never takes a newer major, and tells the Admins of it once', { key: 'a newer major' }, async () => {
    listed(MAJOR);
    const { text } = await mailOf('Konzilo 2', 2 * TICK);
    assert.ok(text.includes('konzilo update --major 2'), text);
    await ticks(2);
    assert.equal(await countOf('Konzilo 2'), 1);
    assert.equal(await inUse(), MINOR);
  });

  test('takes nothing in the mode tell, and tells the Admins once of a release that waits', { key: 'the mode tell' }, async () => {
    const { status, said } = await asOwner(remote, 'konzilo auto-update tell');
    assert.equal(status, 0, said);
    listed(NEXT_MINOR);
    await mailOf(`Konzilo ${NEXT_MINOR}`, 2 * TICK);
    await ticks(2);
    assert.equal(await countOf(`Konzilo ${NEXT_MINOR}`), 1);
    assert.equal(await inUse(), MINOR);
  });

  test('runs nothing and asks nothing in the mode off, which the line run again leaves, and runs again once take is written by hand', { key: 'the mode off' }, async () => {
    const { status, said } = await asOwner(remote, 'konzilo auto-update off');
    assert.equal(status, 0, said);
    assert.equal(await enabled(), 'disabled');
    const asked = address.asked.length;
    await wait(TICK);
    assert.equal(address.asked.length, asked, 'nothing asks the release address');
    const again = await install(remote, core, answers, { publicKey });
    assert.equal(again.status, 0, again.said);
    assert.equal(await enabled(), 'disabled', 'the line run again leaves the mode');
    address.withdraw(`v${NEXT_MINOR}`);
    await setByHand('KONZILO_AUTO_UPDATE', 'take');
    await until('the timer enabled', async () => (await enabled()) === 'enabled', MINUTE, 2000);
  });
});
