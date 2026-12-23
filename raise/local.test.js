// A site on a computer raised from the release before (ADR 0014), as its developer takes a release:
// made by that release's own `konzilo new-site`, by the command its computer's script installs, with
// the built-in templates written out as its own by `konzilo eject`; filled with posts, people with a
// second factor each, submissions and consent records; then raised to this checkout's release by the
// path the two releases allow (raise/lib/plan.js), `konzilo up`, across a major once the site's files
// name the new one in a commit of their own; and held to what a raise keeps (raise/lib/kept.js): each
// person signs in with the same second factor, every post is as it was and published, the
// submissions and the consent records are there, the site's files are as they were but those the path
// changes, each service runs the image the release names, and a save reaches the public page.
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
// filled. What it made goes with it, the images it pulled among it.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { after, before, describe, test as nodeTest } from 'node:test';
import { fileURLToPath } from 'node:url';

import { mailsTo } from '../acceptance/lib/mailbox.js';
import { freePort } from '../acceptance/lib/taken-port.js';
import { removeByName } from '../scripts/teardown.js';
import { makeReleases } from '../server/lib/release.js';
import { majorOf } from '../src/launcher/pick.js';
import { commandIn } from './lib/command.js';
import { consents, heldBy, invites, publishes, sendsForm, until } from './lib/filled.js';
import { imagesOff, lostIn } from './lib/kept.js';
import { comeIn, signIn } from './lib/person.js';
import { pathOf } from './lib/plan.js';
import { planned, releasesOf } from './lib/releases.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const within = process.env.KONZILO_RAISE_WITHIN === '1';
const PASSWORD = 'local-only-account-password';
const COLLEAGUES = [
  { login: 'erik', name: 'Erik Editor', email: 'erik@example.org', role: 'editor' },
  { login: 'rut', name: 'Rut Reviewer', email: 'rut@example.org', role: 'reviewer' },
];

describe('a site on a computer, raised from the release before', () => {
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-raise-')));
  const name = `raise-${process.pid}`;
  const folder = join(work, name);
  const store = join(work, 'store');
  const say = (line) => console.log(`raise: ${line}`);
  let raise;
  let made;
  let releases;
  let konzilo;
  let site;
  let path;
  // What the site holds before the raise, and the people and the consent IDs it is read by.
  let held;
  let images;
  const known = { people: [], consentIds: [] };
  let pulled = [];
  let standing = true;
  // A test after one that failed says nothing of its own, and is skipped.
  const test = (title, run) => nodeTest(title, async (t) => {
    if (!standing) return t.skip('it stands on one that failed');
    standing = false;
    await run(t);
    standing = true;
    return undefined;
  });

  const ran = async (args, options) => {
    const done = await konzilo(args, { cwd: folder, ...options });
    assert.equal(done.status, 0, `konzilo ${args.join(' ')}: ${done.stdout}\n${done.stderr}`);
    return done;
  };
  const commit = (message) => {
    execFileSync('git', ['add', '--all'], { cwd: folder });
    execFileSync('git', ['-c', 'user.name=Developer', '-c', 'user.email=developer@example.org', 'commit', '--quiet', '--message', message], { cwd: folder });
  };
  // The site's own files, each its SHA-256 by its path, but Git's.
  const filesOf = () => Object.fromEntries(readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((one) => one.isFile())
    .map((one) => join(one.parentPath, one.name))
    .filter((file) => !relative(folder, file).startsWith('.git/'))
    .map((file) => [relative(folder, file), createHash('sha256').update(readFileSync(file)).digest('hex')]));
  // The image each of the site's containers was made from, by its service.
  const running = () => Object.fromEntries(execFileSync('docker', ['ps', '--all', '--filter', `label=com.docker.compose.project=${name}`, '--filter', 'label=com.docker.compose.oneoff=False', '--format', '{{.Label "com.docker.compose.service"}} {{.Image}}'], { encoding: 'utf8' })
    .trim().split('\n').filter(Boolean).map((line) => line.split(' ')));
  const everything = async () => ({ ...await heldBy(site, known), files: filesOf() });
  const isHere = (image) => spawnSync('docker', ['image', 'inspect', image], { stdio: 'ignore' }).status === 0;

  before(async () => {
    raise = await planned({ within, say });
    say(`from Konzilo ${raise.from} to ${raise.to.version}`);
    const version = (one, role) => ({ version: one, role, scan: false });
    made = await makeReleases({ core, name: `konzilo-raise-${process.pid}`, versions: [...(raise.made ? [version(raise.from, raise.made)] : []), version(raise.to.version, raise.to.role)], say });
    releases = await releasesOf({ raise, made, core, work, say });
    // What the run pulls goes with it, but not what was here already.
    pulled = [...new Set([...Object.values(releases.images.before), ...Object.values(releases.images.to)])].filter((image) => !isHere(image));
    const ports = {};
    for (const host of ['SITE', 'ADMIN', 'GIT', 'PREVIEW', 'MAIL', 'DEV']) ports[`KONZILO_PORT_${host}`] = String(await freePort());
    konzilo = commandIn(releases.before.package, { ...ports, KONZILO_STORE: store, KONZILO_RELEASE_ADDRESS: releases.address.address, KONZILO_SIGNING_PUBLIC_KEY: releases.keys.before, KONZILO_VIDEO_SERVICES: 'off' });
    path = pathOf({ from: raise.from, to: raise.to.version, design: 'own', place: 'computer' });

    say(`making the site by Konzilo ${raise.from}, its templates its own, and starting it`);
    await ran(['new-site', name], { cwd: work });
    await ran(['eject']);
    commit('Write the built-in templates out as the site\'s own');
    await ran(['up', '--wait-timeout', '600']);
    const at = (host) => `http://localhost:${ports[`KONZILO_PORT_${host}`]}`;
    site = { origin: { site: at('SITE'), admin: at('ADMIN'), git: at('GIT') }, get: fetch, repository: `${name}/source` };

    say('filling it');
    const key = (await ran(['compose', 'run', '--rm', '--no-deps', '--entrypoint', 'cat', 'code', '/state/account-totp'])).stdout.trim();
    known.people.push({ login: 'anna', password: PASSWORD, key });
    const admin = await signIn(site, known.people[0]);
    for (const colleague of COLLEAGUES) {
      await invites(site, admin, colleague);
      const link = await until(`mail to ${colleague.login}`, async () => {
        const mail = (await mailsTo(at('MAIL'), colleague.email)).find(({ text }) => text.includes('/user/recover_account?code='));
        return mail && /http\S+\/user\/recover_account\?code=\S+/.exec(mail.text)[0];
      });
      known.people.push(await comeIn(site, { login: colleague.login, password: `The-password-${colleague.login}-chose-1` }, link));
    }
    await publishes(site, admin, 'Written before the raise');
    await sendsForm(site, 3);
    known.consentIds = await consents(site, 3);
    images = running();
    assert.deepEqual(imagesOff({ running: images, before: [], wanted: releases.images.before }), [], `the site runs Konzilo ${raise.from}`);
    held = await everything();
    say(`it holds ${held.people.length} people, ${held.posts.length} posts, ${held.submissions.length} submissions and ${held.consentRecords.length} consent records`);
  }, { timeout: 2_400_000 });

  after(async () => {
    if (konzilo) await konzilo(['down', '--volumes', '--timeout', '2'], { cwd: folder }).catch(() => {});
    const left = removeByName({ project: { name, directory: work, env: process.env } });
    if (pulled.length > 0) spawnSync('docker', ['image', 'rm', ...pulled.filter(isHere)], { stdio: 'ignore' });
    await releases?.address.close();
    made?.remove();
    rmSync(work, { recursive: true, force: true });
    assert.deepEqual(left, []);
  }, { timeout: 300_000 });

  test('takes the release, by the path a developer takes', async () => {
    releases.address.publish(`v${raise.to.version}`);
    // The launcher asks the address again ten minutes after it last did.
    rmSync(join(store, 'listed.json'), { force: true });
    if (path.names) {
      const file = join(folder, 'package.json');
      const manifest = JSON.parse(readFileSync(file, 'utf8'));
      writeFileSync(file, `${JSON.stringify({ ...manifest, engines: { ...manifest.engines, konzilo: path.names } }, null, 2)}\n`);
      commit(`Make the site for Konzilo ${path.names}`);
    }
    say(`${path.names ? `naming ${path.names} in the site's files, and ` : ''}raising it by konzilo up`);
    const { stderr } = await ran(['up', '--wait-timeout', '600'], { settings: { KONZILO_SIGNING_PUBLIC_KEY: releases.keys.to } });
    assert.ok(stderr.includes(`took Konzilo ${raise.to.version}, the newest release of ${majorOf(raise.to.version)}`), stderr);
  });

  test('runs the image the release names for each service', () => {
    assert.deepEqual(imagesOff({ running: running(), before: Object.keys(images), wanted: releases.images.to }), []);
  });

  test('holds what it held: each person by the same second factor, every post published as it was, the submissions, the consent records and its own files', async () => {
    let now;
    // The new release's own first build may still be under way as its hosts answer.
    await until('state with nothing lost', async () => {
      now = await everything();
      return lostIn(held, now, path).length === 0;
    }, 300_000).catch(() => {});
    assert.deepEqual(lostIn(held, now, path), []);
  });

  test('publishes a save', async () => {
    await publishes(site, await signIn(site, known.people[1]), 'Written after the raise');
  });

  test('would be told of, had it lost a consent record', async () => {
    const [id] = known.consentIds;
    await ran(['compose', 'exec', '-T', 'editors', 'node', '-e', `const { DatabaseSync } = require('node:sqlite'); new DatabaseSync('/service-data/service.sqlite').prepare('DELETE FROM consent_record WHERE consent_id = ?').run('${id}');`]);
    const [record] = held.consentRecords;
    assert.deepEqual(lostIn(held, await everything(), path), [`the consent record ${id} of ${record.chosen} is gone`]);
  });
});
