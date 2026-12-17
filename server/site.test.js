// The server test (ADR 0002, ADR 0014): a site on a throwaway server of its own, with fresh names in
// a test zone, started by the same files as a local copy and a `server.env`, as
// compose/README.md, A site on a server of its own, says, from a release of this checkout that the
// test makes as a release is made (ADR 0005, ADR 0011): the core's images for both platforms, in a
// registry the test runs on this machine, listed, scanned and signed, and a site that
// `new-site --release` makes from the release's files, with no checkout of the core on the server,
// which checks the images' signatures against the public key before it starts them. It proves there
// what no local copy can:
// HTTPS on every host with a certificate from a public CA's ACME, checked against the CA's root and
// never ignored, Let's Encrypt's staging CA in an ordinary run and its production CA at a release;
// `www` leading to the public host for good and a foreign name refused; Forgejo's `__Host-`
// cookies; a seed with no person and no demo content; the first Admin's mail, to a stand-in SMTP
// server the test runs on the server, and their sign-in with a second factor; a second start that
// adds nobody; sign-in, save and publish in Chromium, Firefox and WebKit; the tag manager loaded
// once the site is launched, and not before; a data source held to public addresses, by fetch and
// by node:http, and to its own settings; and a backup by SFTP to a destination on a second
// throwaway server, restored onto that server, which takes the site's names, making again the purge
// of a passage made after the backup, where the first Admin signs in with the same second factor
// (ADR 0099). It removes the servers and their names whatever happened.
//
//   npm run server
//
// with, in its environment (server/lib/lab.js): KONZILO_TEST_SERVERS and its adapter's settings,
// such as HCLOUD_TOKEN; KONZILO_TEST_DNS and its adapter's, such as CLOUDNS_SUB_AUTH_USER and
// CLOUDNS_AUTH_PASSWORD, with the zone, KONZILO_TEST_ZONE; KONZILO_TEST_LABELS; and
// KONZILO_SIGNING_KEY, the key the release's images are signed by, with its password in
// COSIGN_PASSWORD, which are checked against compose/image-signing-key.pub, or the public key
// KONZILO_SIGNING_PUBLIC_KEY names where another key signs them (server/lib/release.js). With
// KONZILO_TEST_CA=production it takes Let's Encrypt's production certificates, which count against
// the zone's weekly limit, so only a release does. What it does on the server is in the log it
// names as it starts, KONZILO_TEST_LOG where that is given.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

import { mailsTo } from '../acceptance/lib/mailbox.js';
import { openEditor, openNew, signIn, usedCode } from '../acceptance/lib/editor.js';
import { totp } from '../src/totp.js';
import { serverBrowsers } from './lib/browsers.js';
import { labFrom, made as makings } from './lib/lab.js';
import { coreImagesIn, verifyCommand } from '../scripts/images.js';
import { compose, COMPOSE, installDocker, PLACES, start, uploadSite, writeSettings } from './lib/prepare.js';
import { makeRelease } from './lib/release.js';
import { remoteServer } from './lib/remote.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const version = (key) => execFileSync('sh', [join(core, 'scripts/versions'), key], { encoding: 'utf8' }).trim();
const wait = (ms) => new Promise((go) => setTimeout(go, ms));

// The CA, and the roots its certificates are checked against: the staging CA's, kept here, or, at a
// release, the production CA's, which every system trusts.
const PRODUCTION = process.env.KONZILO_TEST_CA === 'production';
const CA = PRODUCTION ? 'https://acme-v02.api.letsencrypt.org/directory' : 'https://acme-staging-v02.api.letsencrypt.org/directory';
const ROOTS = PRODUCTION ? [] : readdirSync(join(core, 'server/roots/letsencrypt-staging')).sort().map((file) => join(core, 'server/roots/letsencrypt-staging', file));
const TRUSTED = PRODUCTION ? undefined : ROOTS.map((file) => readFileSync(file, 'utf8'));

// The site repository's name, which names its Compose project and Forgejo's organisation.
const SITE = 'site';
const ADMIN = { login: 'adam', name: 'Adam Admin', email: 'adam@example.org' };
const PASSWORD = 'The-first-Admin-chose-this-1';
// The words of the link beside the recovery key, which the editor gives (ADR 0007).
const GO_ON = 'I have kept my single-use recovery key – go to the editor';
// A tag manager in the site settings, whose instance a launched release's policy names (ADR 0050).
const TAG_MANAGER = { manager: 'Matomo Tag Manager', address: 'https://matomo.example.com/', container: 'aBcD1234' };

const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
  probe.on('error', reject);
});

// An answer of `name` at `path`, over HTTPS with its certificate checked against the CA's roots,
// as `servername` names it, or over HTTP; `host`, the Host it is asked for, `name`'s own unless
// given: { status, headers, body, certificate }. A name this machine's resolver does not find for a
// moment, as it may while the run's records are new, is looked up again, three times at most.
const ask = async (request, tries = 3) => {
  try {
    return await askOnce(request);
  } catch (error) {
    if (tries <= 1 || !['ENOTFOUND', 'EAI_AGAIN'].includes(error.code)) throw error;
    await wait(5000);
    return ask(request, tries - 1);
  }
};
const askOnce = ({ name, path = '/', servername = name, host = name, secure = true, method = 'GET', headers = {}, body }) => new Promise((resolve, reject) => {
  // No agent, so that no TLS session is resumed: a resumed one shows no certificate.
  const options = { host: name, path, method, headers: { host, ...headers }, timeout: 30_000, agent: false, ...(secure ? { servername, ...(TRUSTED ? { ca: TRUSTED } : {}) } : {}) };
  const asked = (secure ? httpsRequest : httpRequest)(options, (answer) => {
    const chunks = [];
    const certificate = secure ? answer.socket.getPeerCertificate(true) : null;
    answer.on('data', (chunk) => chunks.push(chunk));
    answer.on('end', () => resolve({ status: answer.statusCode, headers: answer.headers, body: Buffer.concat(chunks).toString('utf8'), certificate }));
  });
  asked.on('timeout', () => asked.destroy(new Error(`no answer from ${name} within 30 s`)));
  asked.on('error', reject);
  asked.end(body);
});

describe('a site on a server of its own', () => {
  const keys = mkdtempSync(join(tmpdir(), 'konzilo-server-test-'));
  const log = process.env.KONZILO_TEST_LOG || join(tmpdir(), `konzilo-server-test-${process.pid}.log`);
  const say = (line) => {
    appendFileSync(log, `\n# ${new Date().toISOString()} ${line}\n`);
    console.log(`server test: ${line}`);
  };
  let lab;
  let making;
  let remote;
  let release;
  let registryTunnel;
  // The core's images the site's Compose file names, each by its digest.
  let released;
  let site;
  let names;
  let origins;
  let browsers;
  let tunnel;
  let launch;
  let mailbox;
  let token;
  // The first Admin, once they have chosen a password and a second factor.
  let admin;
  // The second server, the backup's destination and the restore's (ADR 0099), { address, remote,
  // ready }, and the snapshot of the backup taken to it.
  let second;
  let snapshot;

  const api = async (method, path, body) => {
    const answer = await ask({ name: names.git, path: `/api/v1${path}`, method, headers: { authorization: `token ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    if (answer.status >= 400) throw new Error(`${method} ${path}: ${answer.status} ${answer.body.slice(0, 300)}`);
    return answer.body ? JSON.parse(answer.body) : null;
  };
  const until = async (what, look, within = 120_000, every = 2000) => {
    const deadline = Date.now() + within;
    for (;;) {
      let found;
      try {
        found = await look();
      } catch (error) {
        if (Date.now() > deadline) throw error;
      }
      if (found) return found;
      if (Date.now() > deadline) assert.fail(`no ${what} within ${within / 1000} s`);
      await wait(every);
    }
  };
  // The source file of the post titled `title`, { path, text, address }, or null.
  const savedPost = async (title) => {
    for (const { path } of await api('GET', `/repos/${SITE}/source/contents/articles?ref=main`)) {
      const text = Buffer.from((await api('GET', `/repos/${SITE}/source/contents/${path}?ref=main`)).content, 'base64').toString();
      if (text.includes(`title: ${title}`) || text.includes(`title: "${title}"`)) return { path, text, address: `/${/^slug: "?([^"\n]+)"?$/m.exec(text)[1]}/` };
    }
    return null;
  };
  // The record of the last build, as the builder keeps it.
  const published = async () => JSON.parse(await compose(remote, site, 'exec -T builder cat /control/published.json', { quiet: true }));
  const landed = async (page, to) => {
    try {
      await page.waitForURL(to, { timeout: 60_000 });
    } catch {
      assert.fail(`at ${page.url()} rather than ${to}: ${(await page.locator('body').innerText()).slice(0, 1500)}`);
    }
  };

  // Whatever happened, the server and its names go, by their IDs.
  let removed = null;
  const removeAll = () => {
    removed ??= (async () => {
      tunnel?.close();
      registryTunnel?.close();
      try {
        await making?.remove();
      } finally {
        release?.remove();
      }
      rmSync(keys, { recursive: true, force: true });
    })();
    return removed;
  };
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => removeAll().finally(() => process.exit(1)));
  }

  before(async () => {
    lab = labFrom(process.env);
    say(`the log is ${log}; making ${lab.label} below ${lab.names.zone}, ${lab.servers.where}, with ${PRODUCTION ? 'Let\'s Encrypt\'s production' : 'Let\'s Encrypt\'s staging'} CA`);
    making = makings(lab, { log: say });
    // The release first, which takes this machine some minutes and the lab nothing.
    release = await makeRelease({ core, name: `konzilo-server-test-${lab.label}`, say });
    const zone = `${lab.label}.${lab.names.zone}`;
    names = { site: zone, www: `www.${zone}`, admin: `cms.${zone}`, git: `git.cms.${zone}`, preview: `preview.cms.${zone}` };
    origins = { site: `https://${names.site}`, admin: `https://${names.admin}`, git: `https://${names.git}`, preview: `https://${names.preview}` };

    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', lab.label, '-f', join(keys, 'key')]);
    // IPv4 alone, which the site's names lead to by A records, sparing the lab's addresses.
    const server = await making.server(lab.label, readFileSync(join(keys, 'key.pub'), 'utf8').trim(), { ipv6: false });
    await making.point(Object.values(names), server.ipv4);
    remote = remoteServer({ address: server.ipv4, key: join(keys, 'key'), knownHosts: join(keys, 'known_hosts'), log });
    await remote.reachable();
    say('preparing the server');
    await installDocker(remote);
    // The server pulls the release's images from the registry here, by the address it has here.
    registryTunnel = await remote.reverse({ [release.port]: release.port });
    let siteCompose;
    ({ site, compose: siteCompose } = await uploadSite(remote, core, SITE, release));
    released = coreImagesIn(siteCompose);
    // Each image the site runs is the release's, its signature checked on the server against the
    // public key before anything starts.
    const publicKey = process.env.KONZILO_SIGNING_PUBLIC_KEY || join(core, 'compose/image-signing-key.pub');
    await remote.write(`${PLACES.test}/image-signing-key.pub`, readFileSync(publicKey, 'utf8'));
    say('checking the signatures of the release\'s images on the server');
    const quoted = (arg) => `'${arg.replaceAll('\'', '\'\\\'\'')}'`;
    await remote.run(`docker ${verifyCommand(released, { key: `${PLACES.test}/image-signing-key.pub`, network: 'host' }).map(quoted).join(' ')}`);

    // The stand-in SMTP server, the local mailbox's image, which keeps each mail and shows them on
    // its page on the server's loopback alone, in the site's project, where Forgejo reaches it.
    await remote.write(`${site}/server-test.yaml`, [
      'services:',
      '  stand-in-mail:',
      `    image: axllent/mailpit:${version('MAILPIT')}@sha256:${version('MAILPIT_DIGEST')}`,
      '    read_only: true',
      '    cap_drop: [ALL]',
      '    tmpfs: ["/tmp"]',
      '    user: "1000:1000"',
      '    environment:',
      '      MP_DISABLE_VERSION_CHECK: "true"',
      '    ports:',
      '      - "127.0.0.1:8025:8025"',
      '',
    ].join('\n'));
    if (ROOTS.length > 0) await remote.write(`${PLACES.test}/certificate-roots.pem`, TRUSTED.join('\n'));
    await writeSettings(remote, site, {
      COMPOSE_FILE: 'compose.yaml:vendor/konzilo/compose/server.yaml:server-test.yaml',
      COMPOSE_PROFILES: '',
      KONZILO_PORT_MAIL: '',
      KONZILO_PUBLIC_HOST: names.site,
      KONZILO_ADMIN_HOST: names.admin,
      KONZILO_CERTIFICATE_EMAIL: `${lab.label}@${lab.names.zone}`,
      KONZILO_CERTIFICATE_CA: CA,
      ...(ROOTS.length > 0 ? { KONZILO_CERTIFICATE_ROOTS_FILE: `${PLACES.test}/certificate-roots.pem` } : {}),
      KONZILO_FORGEJO_MAIL: 'true',
      KONZILO_FORGEJO_MAIL_PROTOCOL: 'smtp',
      KONZILO_FORGEJO_MAIL_FROM: `konzilo@${names.site}`,
      KONZILO_FORGEJO_SMTP_ADDR: 'stand-in-mail',
      KONZILO_FORGEJO_SMTP_PORT: '1025',
      KONZILO_FIRST_ADMIN_USERNAME: ADMIN.login,
      KONZILO_FIRST_ADMIN_NAME: ADMIN.name,
      KONZILO_FIRST_ADMIN_EMAIL: ADMIN.email,
    });
    say('waiting for the zone\'s servers to answer with the names');
    await making.served();
    say('starting the site, its images pulled from the release by their digests');
    await start(remote, site);
    say('starting the browsers');
    browsers = await serverBrowsers(remote, core, ROOTS);
    const ports = { browsers: await freePort(), mail: await freePort() };
    tunnel = await remote.tunnel({ [ports.browsers]: 3000, [ports.mail]: 8025 });
    launch = browsers.connect(ports.browsers);
    mailbox = `http://127.0.0.1:${ports.mail}`;
    token = (await compose(remote, site, 'run --rm --no-deps --entrypoint cat code /state/instance-token', { quiet: true })).trim();
    // The certificates come by themselves, a moment after the start.
    say('waiting for the certificates');
    for (const name of Object.values(names)) await until(`a certificate for ${name}`, async () => (await ask({ name, path: name === names.git ? '/api/healthz' : '/' })).status > 0, 300_000, 5000);
  }, { timeout: 3_600_000 });

  after(async () => {
    try {
      if (remote) await compose(remote, site, 'logs --no-color', { quiet: true }).then((said) => appendFileSync(log, `\n# Compose's logs\n${said}`), () => {});
      if (second?.ready) await compose(second.remote, site, 'logs --no-color', { quiet: true }).then((said) => appendFileSync(log, `\n# Compose's logs on the second server\n${said}`), () => {});
    } finally {
      await removeAll();
      // Nothing of the run is left where the lab keeps servers.
      if (lab) assert.deepEqual((await lab.servers.list(lab.labels)).filter(({ name }) => name === lab.label || name.startsWith(`${lab.label}-`)), [], 'no server of the run left');
      say('removed the server and its names');
    }
  }, { timeout: 600_000 });

  test('runs the core\'s containers from the release\'s images, by their digests, with no checkout of the core on the server', async () => {
    assert.deepEqual(released, Object.values(release.images).map(({ reference }) => reference).sort());
    const running = JSON.parse(`[${(await compose(remote, site, 'ps --all --format json', { quiet: true })).trim().split('\n').join(',')}]`);
    const core = running.filter(({ Image }) => /\/konzilo-[a-z]+:/.test(Image));
    assert.ok(core.length >= 8, running.map(({ Service, Image }) => `${Service} ${Image}`).join('\n'));
    for (const { Service, Image } of core) assert.ok(released.includes(Image), `${Service} runs ${Image}`);
    // A checkout holds the core's images' Dockerfiles and new-site, which no release carries, but
    // for the images' own layers, where Docker keeps them.
    assert.equal((await remote.run('find / -xdev \\( -path /var/lib/docker -o -path /var/lib/containerd \\) -prune -o \\( -name new-site -o -path \'*/compose/web/Dockerfile\' \\) -print -quit', { quiet: true })).trim(), '', 'no checkout of the core');
    assert.match(await remote.run(`ls ${PLACES.sites}/${SITE}/vendor`, { quiet: true }), new RegExp(`^kntnt-konzilo-${release.tag.slice(1).replaceAll('.', '\\.')}\\.tgz$`, 'm'));
  });

  test('answers every host over HTTPS, with a certificate that verifies against the CA\'s root, for its name', async () => {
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

  test('leads www to the public host with a permanent redirect, and HTTP to HTTPS', async () => {
    const www = await ask({ name: names.www, path: '/a/b/?c=d' });
    assert.equal(www.status, 301);
    assert.equal(www.headers.location, `${origins.site}/a/b/?c=d`);
    const plain = await ask({ name: names.site, path: '/a/', secure: false });
    assert.ok([301, 308].includes(plain.status), String(plain.status));
    assert.equal(plain.headers.location, `${origins.site}/a/`);
  });

  test('refuses a foreign host with 421 and nothing in it, on both its ports', async () => {
    const overHttps = await ask({ name: names.site, host: 'elsewhere.example.org' });
    assert.deepEqual([overHttps.status, overHttps.body], [421, '']);
    const overHttp = await ask({ name: names.site, host: 'elsewhere.example.org', secure: false });
    assert.deepEqual([overHttp.status, overHttp.body], [421, '']);
    await assert.rejects(ask({ name: names.site, servername: 'elsewhere.example.org', host: 'elsewhere.example.org' }), 'and no certificate for a name that is none of the site\'s');
  });

  test('leads the public site\'s admin path to the admin host\'s https:// origin', async () => {
    const led = await ask({ name: names.site, path: '/admin' });
    assert.equal(led.status, 302);
    assert.equal(led.headers.location, `${origins.admin}/`);
  });

  test('makes no person but the first Admin, and no demo content', async () => {
    const teams = await api('GET', `/orgs/${SITE}/teams`);
    const members = {};
    for (const team of teams.filter(({ name }) => ['admins', 'editors', 'reviewers'].includes(name))) {
      members[team.name] = (await api('GET', `/teams/${team.id}/members`)).map(({ login }) => login);
    }
    assert.deepEqual(members, { admins: [ADMIN.login], editors: [], reviewers: [] });
    const files = (await api('GET', `/repos/${SITE}/source/contents/?ref=main`)).map(({ name }) => name);
    assert.deepEqual(files.filter((one) => one !== 'migrations.json'), ['.gitattributes']);
  });

  test('mails the first Admin the link, by which they choose a password, set up a second factor and sign in to the editor', async () => {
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

  test('gives Forgejo\'s remember cookie a `__Host-` name, sent over HTTPS alone', async () => {
    const page = await ask({ name: names.git, path: '/user/login' });
    const remember = (page.headers['set-cookie'] ?? []).find((cookie) => cookie.startsWith('__Host-forgejo_remember='));
    assert.ok(remember, (page.headers['set-cookie'] ?? []).join('\n'));
    assert.match(remember, /;\s*Secure/i);
    assert.match(remember, /;\s*Path=\/(;|$)/i);
  });

  test('adds nobody at a start that finds an Admin', async () => {
    await compose(remote, site, 'restart accounts');
    await until('the accounts\' word at its start', async () => (await compose(remote, site, 'logs --no-log-prefix accounts', { quiet: true })).includes(`the site has an Admin, ${ADMIN.login}, so the first Admin is not added again`), 60_000);
    const links = (await mailsTo(mailbox, ADMIN.email)).filter(({ text }) => text.includes('/user/recover_account?code='));
    assert.equal(links.length, 1, 'one link to choose a password, and no second');
  });

  for (const engine of ['chromium', 'firefox', 'webkit']) {
    test(`signs in, saves and publishes in ${engine}`, async () => {
      assert.ok(admin, 'the first Admin has signed in');
      const session = await openEditor(engine, { origin: origins }, { start: `${origins.site}/admin`, launch });
      try {
        await signIn(session, { origin: origins }, admin);
        const { page } = session;
        await page.getByText('Articles').first().waitFor({ timeout: 60_000 });
        const title = `Published in ${engine}`;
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
  }

  // The builder fetches an image's original from Git LFS where Forgejo's answer leads, its public
  // name, which within the server is the web server's, with the CA's certificate, checked against
  // its roots (ADR 0005).
  test('publishes an image uploaded in the editor, whose original the build fetches from Git LFS at Forgejo\'s public name', async () => {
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

  test('loads the tag manager on the public site once it is launched, and not before', async () => {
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

  // A site's data sources on a server (ADR 0087): their network's one way out is the data sources'
  // proxy, which lets public addresses through alone, by whatever means a module reaches out, and
  // a source reads none of the server's secrets. A source declared in the site's folder, which
  // `sources` prepares the site's code for through the proxy, tries the cloud's metadata address,
  // a private one every provider has, and the site's own public host over HTTP, a public one.
  test('holds a data source to public addresses, by fetch and by node:http, and to its own settings', async () => {
    const probe = `import { readFileSync, readdirSync } from 'node:fs';
import { Agent, get } from 'node:http';
const fetched = (address) => fetch(address).then((answer) => ({ status: answer.status }), (error) => ({ refused: error.message }));
const asked = (address, options = {}) => new Promise((done) => {
  const asking = get(address, options, (answer) => {
    answer.resume();
    done({ status: answer.statusCode, location: answer.headers.location ?? null, proxyStatus: answer.headers['proxy-status'] ?? null });
  });
  asking.setTimeout(5000, () => asking.destroy(Object.assign(new Error('no answer'), { code: 'timeout' })));
  asking.on('error', (error) => done({ refused: error.code ?? error.message }));
});
const readable = (path) => { try { return readFileSync(path, 'utf8').length > 0 ? 'read' : 'empty'; } catch (error) { return error.code; } };
const listed = (path) => { try { return readdirSync(path); } catch (error) { return error.code; } };
export async function read({ settings }) {
  return { state: {
    environment: Object.keys(process.env).sort(),
    settings,
    fetched: await fetched('http://169.254.169.254/'),
    asked: await asked('http://169.254.169.254/'),
    public: await asked('http://${names.site}/sources/'),
    straight: await asked('http://${names.site}/sources/', { agent: new Agent() }),
    serverEnv: readable('/site/server.env'),
    secrets: readable('${PLACES.secrets}/instance-password'),
    runSecrets: listed('/run/secrets'),
  } };
}
`;
    const description = JSON.parse(await remote.run(`cat ${site}/site-description.json`, { quiet: true }));
    description.sources = { probe: { label: 'Probe', module: 'sources/probe.js', types: ['report'], every: 1440, staleAfter: 1440, settings: { apiKey: { label: 'API key', secret: true } } } };
    // A folder the containers' user reads, as a clone of the site repository makes one.
    await remote.run(`mkdir -p -m 0755 ${site}/sources`, { quiet: true });
    await remote.write(`${site}/sources/probe.js`, probe);
    await remote.write(`${site}/site-description.json`, `${JSON.stringify(description, null, 2)}\n`);
    say('waiting for sources to prepare the site\'s code through its proxy');
    await until('the site\'s code prepared for the source', async () => /sources runs probe/.test(await compose(remote, site, 'logs --no-log-prefix sources', { quiet: true })), 900_000, 5000);
    // The service runs it once at its first minute, and the folder the two share holds one run at a
    // time, so a run of the test's own is handed in after that.
    const ran = async () => Number(await compose(remote, site, `exec -T editors node --input-type=module -e 'const { DatabaseSync } = await import("node:sqlite"); process.stdout.write(String(new DatabaseSync("/service-data/service.sqlite", { readOnly: true }).prepare("SELECT COUNT(*) AS ran FROM source WHERE run_at IS NOT NULL").get().ran));'`, { quiet: true }));
    await until('the service\'s own run of the source', async () => (await ran()) > 0, 300_000, 5000);
    const handed = JSON.stringify({ name: 'probe', state: null, settings: { apiKey: 'probe-key' }, now: new Date().toISOString() });
    const result = JSON.parse(await compose(remote, site, `exec -T editors node --input-type=module -e 'const { sourcesControl } = await import("/konzilo/src/sources/control.js"); process.stdout.write(JSON.stringify(await sourcesControl("/sources-control").run(JSON.parse(process.argv[1]))));' '${handed}'`, { quiet: true }));
    const { state } = result.answer ?? assert.fail(JSON.stringify(result));
    assert.equal(state.fetched.refused, '169.254.169.254 leads to a private network, which a data source does not reach unless a setting names the host');
    assert.equal(state.asked.status, 502, JSON.stringify(state.asked));
    assert.equal(state.asked.proxyStatus, 'konzilo-sources-proxy; error=destination_ip_prohibited');
    // The public host's web server answers HTTP by leading to HTTPS.
    assert.ok([301, 308].includes(state.public.status), JSON.stringify(state.public));
    assert.equal(state.public.location, `${origins.site}/sources/`);
    assert.ok(state.straight.refused, `no way out but the proxy: ${JSON.stringify(state.straight)}`);
    assert.match(await compose(remote, site, 'logs --no-log-prefix sources-proxy', { quiet: true }), /refused 169\.254\.169\.254, which leads to a private network/);

    assert.deepEqual(state.settings, { apiKey: 'probe-key' });
    assert.deepEqual(state.environment, ['HTTPS_PROXY', 'HTTP_PROXY', 'KONZILO_SOURCE_RUN', 'NODE_USE_ENV_PROXY', 'PATH', 'http_proxy', 'https_proxy']);
    assert.deepEqual([state.serverEnv, state.secrets], ['EACCES', 'ENOENT'], 'server.env readable by its owner alone, and the secrets out of reach');
    assert.ok(state.runSecrets === 'ENOENT' || state.runSecrets.length === 0, JSON.stringify(state.runSecrets));
    // Every file the container's user may read, but the processes' and devices' own and the
    // dependencies' folders, holds neither the instance's password nor its token.
    const swept = await remote.run(`cd ${site} && set +e; cat ${PLACES.secrets}/instance-password - | ${COMPOSE} exec -T sources grep -rlsF --exclude-dir=proc --exclude-dir=sys --exclude-dir=dev --exclude-dir=node_modules --exclude-dir=.git -f - /; echo "status=$?"`, { input: `${token}\n`, quiet: true });
    assert.match(swept, /status=[12]\n?$/, swept);
    assert.equal(swept.replace(/status=\d\n?$/, '').trim(), '', 'no file a source reads holds a secret of the server\'s');
  }, { timeout: 1_800_000 });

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

  test('backs the site up by SFTP to a destination on a second server', async () => {
    assert.ok(admin, 'the first Admin has signed in');
    // A key of its own for the second server, as Hetzner takes a public key once in a project, and
    // the backup's own, which its SFTP account lets in.
    for (const name of ['key-b', 'backup']) execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', `${lab.label}-${name}`, '-f', join(keys, name)]);
    say('making the second server, the backup\'s destination');
    // IPv4 alone, which the site's names lead to, sparing the project's addresses.
    const made = await making.server(`${lab.label}-b`, readFileSync(join(keys, 'key-b.pub'), 'utf8').trim(), { ipv6: false });
    second = { address: made.ipv4, remote: remoteServer({ address: made.ipv4, key: join(keys, 'key-b'), knownHosts: join(keys, 'known_hosts'), log }), ready: false };
    await second.remote.reachable();
    await second.remote.run([
      // Not `backup`, which Ubuntu has already, as a system account no one signs in as.
      'id site-backup >/dev/null 2>&1 || useradd --create-home --shell /bin/sh site-backup',
      'mkdir -p /home/site-backup/.ssh /srv/backups',
      `printf '%s\\n' '${readFileSync(join(keys, 'backup.pub'), 'utf8').trim()}' > /home/site-backup/.ssh/authorized_keys`,
      'chown -R site-backup:site-backup /home/site-backup/.ssh /srv/backups',
      'chmod 700 /home/site-backup/.ssh && chmod 600 /home/site-backup/.ssh/authorized_keys',
    ].join('\n'));
    const hostKey = (await second.remote.run('cat /etc/ssh/ssh_host_ed25519_key.pub', { quiet: true })).trim().split(' ').slice(0, 2).join(' ');
    await remote.write(`${PLACES.secrets}/backup-key`, `${randomBytes(24).toString('base64url')}\n`, '0600');
    await remote.write(`${PLACES.secrets}/backup-ssh-key`, readFileSync(join(keys, 'backup'), 'utf8'), '0600');
    await remote.write(`${PLACES.secrets}/backup-known-hosts`, `${made.ipv4} ${hostKey}\n`);
    await remote.run(`chown 1000:1000 ${PLACES.secrets}/backup-*`, { quiet: true });
    await remote.run(`cd ${site} && cat >> server.env`, { quiet: true, input: [
      `KONZILO_BACKUP_1=sftp:site-backup@${made.ipv4}:/srv/backups/${SITE}`,
      `KONZILO_BACKUP_KEY_FILE=${PLACES.secrets}/backup-key`,
      `KONZILO_BACKUP_SSH_KEY_FILE=${PLACES.secrets}/backup-ssh-key`,
      `KONZILO_BACKUP_KNOWN_HOSTS_FILE=${PLACES.secrets}/backup-known-hosts`,
      '',
    ].join('\n') });
    await start(remote, site);
    await built(await changePost('Published in chromium', (text) => `${text.trimEnd()}\n\nAsk ${PASSAGE} about it.\n`, 'Name the contact'));
    say('backing up');
    const state = JSON.parse((await compose(remote, site, 'exec -T backup node /konzilo/bin/konzilo-backup.js now', { quiet: true })).trim().split('\n').at(-1));
    const [destination] = state.destinations;
    assert.equal(destination.failing, null, JSON.stringify(destination));
    snapshot = destination.last.snapshot;
    assert.match(snapshot, /^[0-9a-f]{64}$/);
  });

  test('restores onto the second server, which takes the site\'s names, making again a purge made after the backup, and the first Admin signs in there with the same second factor', async () => {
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
    // The second server: Docker, the core, the site repository with its `server.env` as the first
    // holds them, the backup's key and SSH key, an instance password of its own, the CA's roots, and
    // Node from the image versions.env pins, for the `konzilo` command.
    await installDocker(second.remote);
    await uploadCore(second.remote, core);
    const folder = await remote.run(`tar -C ${PLACES.sites} -c ${SITE} | base64 -w0`, { quiet: true });
    await second.remote.run(`mkdir -p ${PLACES.sites} && base64 -d | tar -x -C ${PLACES.sites}`, { input: folder, quiet: true });
    const secrets = await remote.run(`tar -C ${PLACES.secrets} -c backup-key backup-ssh-key backup-known-hosts | base64 -w0`, { quiet: true });
    await second.remote.run(`mkdir -p ${PLACES.secrets} && base64 -d | tar -x -C ${PLACES.secrets} && head -c 24 /dev/urandom | base64 | tr -d '/+=' > ${PLACES.secrets}/instance-password && chown -R 1000:1000 ${PLACES.secrets} && chmod 0700 ${PLACES.secrets} && chmod 0600 ${PLACES.secrets}/instance-password`, { input: secrets, quiet: true });
    if (ROOTS.length > 0) await second.remote.write(`${PLACES.test}/certificate-roots.pem`, TRUSTED.join('\n'));
    const node = `node:${version('NODE_RELEASE')}-bookworm-slim@sha256:${version('NODE_DIGEST')}`;
    await second.remote.run(`docker create --name konzilo-node ${node} >/dev/null && docker cp konzilo-node:/usr/local/bin/node /usr/local/bin/node && docker rm konzilo-node >/dev/null
docker run --rm --volume ${PLACES.core}:/core --workdir /core ${node} npm ci --omit=dev --omit=peer --no-audit --no-fund --loglevel=error`);
    second.ready = true;

    const restored = await second.remote.run(`cd ${site} && COMPOSE_ENV_FILES=.env,server.env node ${PLACES.core}/bin/konzilo.js restore 2>&1`);
    assert.match(restored, new RegExp(`konzilo: restored the site ${SITE} from the snapshot ${snapshot.slice(0, 8)} of destination 1, taken `));
    assert.match(restored, /konzilo: made again the purge of a passage, asked for by /);
    assert.doesNotMatch(restored, new RegExp(PASSAGE), 'the passage is never said');
    await making.served();
    await start(second.remote, site, '--build');
    for (const name of Object.values(names)) await until(`a certificate for ${name} on the second server`, async () => (await ask({ name, path: name === names.git ? '/api/healthz' : '/' })).status > 0, 600_000, 5000);

    // Nothing of the passage in either repository's history, nor on the site.
    const search = (repository) => [
      'set -e',
      'cd /tmp',
      'H="Authorization: Basic $(printf \'konzilo:%s\' "$(cat /secret/token)" | base64 -w0)"',
      `git -c http.extraHeader="$H" clone --quiet --mirror http://forgejo:3000/${SITE}/${repository}.git r`,
      'cd r',
      `for commit in $(git rev-list --all); do git grep -i -l -F -e '${PASSAGE}' "$commit" -- || [ $? -eq 1 ]; done`,
      `git log --all --format=%B | grep -i -c -F -e '${PASSAGE}' || [ $? -eq 1 ]`,
    ].join('\n');
    for (const repository of ['source', 'content']) {
      const found = await second.remote.run(`cd ${site} && ${COMPOSE} run --rm --no-deps -T --entrypoint sh purge -s`, { input: search(repository), quiet: true });
      assert.equal(found.trim().split('\n').at(-1), '0', `${repository}: ${found}`);
      assert.equal(found.trim().split('\n').length, 1, `${repository}: ${found}`);
    }
    const { address } = await savedPost('Published in chromium');
    const page = await until('the post on the restored site', async () => {
      const answer = await ask({ name: names.site, path: address });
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
});
