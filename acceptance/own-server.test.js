// A site on a server of its own, as far as this machine can show it (ADR 0002): a site repository as
// new-site makes it, with a `server.env` beside its `.env` that names the core's server overlay and
// names under `.localhost`, for which the web server takes certificates from its own CA, there
// being no public CA for them. A server whose settings are refused does not start, and says why; one
// whose settings are in order answers each host over HTTPS by its name, leads `www` to the public
// host for good, refuses a foreign name on both its ports, gives Forgejo's cookies `__Host-` names,
// makes no person and no demo content, and mails its first Admin the link to choose a password,
// once. The web server's ports, which a server publishes at 80 and 443, are published here on free
// ports of the loopback, and a stand-in SMTP server, the local mailbox's image, takes Forgejo's
// mail, by a file of this test's own beside the overlay. The server test proves the rest on a
// server, with a public CA's certificates and three browsers.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { mailsTo } from './lib/mailbox.js';
import { makeSite } from './lib/site.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const version = (key) => execFileSync('sh', [join(core, 'scripts/versions'), key], { encoding: 'utf8' }).trim();
const wait = (ms) => new Promise((go) => setTimeout(go, ms));

const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
  probe.on('error', reject);
});

// An answer of the web server at `port` on the loopback for `name`, over HTTPS with the certificate
// checked against `ca` and `servername` alone, or over HTTP: { status, headers, body }.
const ask = ({ port, name, path = '/', ca, servername = name, secure = true, method = 'GET', headers = {}, body }) => new Promise((resolve, reject) => {
  const options = { host: '127.0.0.1', port, path, method, headers: { host: name, ...headers }, ...(secure ? { ca, servername } : {}) };
  const asked = (secure ? httpsRequest : httpRequest)(options, (answer) => {
    const chunks = [];
    answer.on('data', (chunk) => chunks.push(chunk));
    answer.on('end', () => resolve({ status: answer.statusCode, headers: answer.headers, body: Buffer.concat(chunks).toString('utf8') }));
  });
  asked.on('error', reject);
  asked.end(body);
});

describe('a site on a server of its own, on this machine', () => {
  const name = `accept-server-${process.pid}`;
  const names = { site: `${name}.localhost`, www: `www.${name}.localhost`, admin: `cms.${name}.localhost`, git: `git.cms.${name}.localhost`, preview: `preview.cms.${name}.localhost` };
  const admin = { login: 'adam', name: 'Adam Admin', email: 'adam@example.org' };
  let site;
  let ports;
  let ca;
  let token;
  // The server's own secrets, outside the site repository.
  let secrets;

  // The settings of `server.env`, those given in `changed` beside the rest.
  const settings = (changed = {}) => writeFileSync(join(site.directory, 'server.env'), `${Object.entries({
    COMPOSE_FILE: `compose.yaml:${join(core, 'compose/server.yaml')}:own-server.yaml`,
    COMPOSE_PROFILES: '',
    KONZILO_PORT_MAIL: '',
    KONZILO_SECRETS: secrets,
    KONZILO_PUBLIC_HOST: names.site,
    KONZILO_ADMIN_HOST: names.admin,
    KONZILO_CERTIFICATE_EMAIL: 'web@example.org',
    KONZILO_FORGEJO_MAIL: 'true',
    KONZILO_FORGEJO_MAIL_PROTOCOL: 'smtp',
    KONZILO_FORGEJO_MAIL_FROM: 'konzilo@example.org',
    KONZILO_FORGEJO_SMTP_ADDR: 'stand-in-mail',
    KONZILO_FORGEJO_SMTP_PORT: '1025',
    KONZILO_FIRST_ADMIN_USERNAME: admin.login,
    KONZILO_FIRST_ADMIN_NAME: admin.name,
    KONZILO_FIRST_ADMIN_EMAIL: admin.email,
    ...changed,
  }).map(([setting, value]) => `${setting}=${value}`).join('\n')}\n`);
  const api = async (path) => {
    const answer = await ask({ port: ports.https, name: names.git, path: `/api/v1${path}`, ca, headers: { authorization: `token ${token}` } });
    assert.equal(answer.status, 200, `${path}: ${answer.body}`);
    return JSON.parse(answer.body);
  };
  const mails = () => mailsTo(`http://127.0.0.1:${ports.mail}`, admin.email);

  before(async () => {
    site = await makeSite({ name });
    secrets = join(site.directory, '..', 'server-secrets');
    cpSync(join(site.directory, 'local-secrets'), secrets, { recursive: true });
    ports = { http: await freePort(), https: await freePort(), mail: await freePort() };
    // The ports a server publishes on every address, here on free ones of the loopback, and the
    // stand-in SMTP server, which keeps each mail and shows them on its page.
    writeFileSync(join(site.directory, 'own-server.yaml'), [
      'services:',
      '  web:',
      '    ports: !override',
      `      - "127.0.0.1:${ports.http}:80"`,
      `      - "127.0.0.1:${ports.https}:443"`,
      '  stand-in-mail:',
      `    image: axllent/mailpit:${version('MAILPIT')}@sha256:${version('MAILPIT_DIGEST')}`,
      '    read_only: true',
      '    cap_drop: [ALL]',
      '    tmpfs: ["/tmp"]',
      '    user: "1000:1000"',
      '    environment:',
      '      MP_DISABLE_VERSION_CHECK: "true"',
      '    ports:',
      `      - "127.0.0.1:${ports.mail}:8025"`,
      '',
    ].join('\n'));
    // Read after `.env`, as a server's environment has Compose read it; the shell's own would go before.
    site.env.COMPOSE_ENV_FILES = '.env,server.env';
    delete site.env.KONZILO_PORT_MAIL;
  });

  after(() => site?.remove());

  test('does not start with a setting refused, and says which', () => {
    settings({ KONZILO_FORGEJO_MAIL: 'false', KONZILO_ADMIN_HOST: names.site });
    assert.throws(() => site.up('--build'), /settings/);
    const said = site.compose('logs', '--no-log-prefix', 'settings');
    assert.match(said, /^KONZILO_ADMIN_HOST: /m);
    assert.match(said, /^KONZILO_FORGEJO_MAIL: /m);
    // Compose makes every container before it starts the first, and starts none of the site's.
    const states = site.compose('ps', '--all', '--format', '{{.Service}} {{.State}}').trim().split('\n').map((line) => line.split(' '));
    assert.deepEqual(states.filter(([service, state]) => !['settings', 'stand-in-mail'].includes(service) && state !== 'created'), [], 'nothing of the site started');
    assert.deepEqual(states.find(([service]) => service === 'settings'), ['settings', 'exited']);
  });

  test('starts with its settings in order, and answers each host over HTTPS by its name', async () => {
    settings();
    site.up('--build');
    ca = site.compose('exec', '-T', 'web', 'cat', '/data/caddy/pki/authorities/local/root.crt');
    token = site.state('instance-token');
    for (const host of ['site', 'admin', 'git', 'preview']) {
      const path = host === 'git' ? '/api/healthz' : '/';
      const answer = await ask({ port: ports.https, name: names[host], path, ca });
      assert.ok(answer.status < 400 || host === 'preview', `${host}: ${answer.status}`);
    }
    // A certificate for one name is refused for another.
    await assert.rejects(ask({ port: ports.https, name: names.admin, servername: 'elsewhere.example', ca }));
  });

  test('leads www to the public host for good, and HTTP to HTTPS', async () => {
    const www = await ask({ port: ports.https, name: names.www, path: '/a/b/?c=d', ca });
    assert.equal(www.status, 301);
    assert.equal(www.headers.location, `https://${names.site}/a/b/?c=d`);
    const plain = await ask({ port: ports.http, name: names.site, path: '/a/', secure: false });
    assert.ok([301, 308].includes(plain.status), String(plain.status));
    assert.equal(plain.headers.location, `https://${names.site}/a/`);
  });

  test('refuses a foreign name on both its ports, with nothing in it', async () => {
    const overHttps = await ask({ port: ports.https, name: 'elsewhere.example', servername: names.site, ca });
    assert.deepEqual([overHttps.status, overHttps.body], [421, '']);
    const overHttp = await ask({ port: ports.http, name: 'elsewhere.example', secure: false });
    assert.deepEqual([overHttp.status, overHttp.body], [421, '']);
    // And over HTTPS a name with no certificate gets none.
    await assert.rejects(ask({ port: ports.https, name: 'elsewhere.example', ca }));
  });

  test('leads the public site\'s admin path to the admin host\'s https:// origin', async () => {
    const led = await ask({ port: ports.https, name: names.site, path: '/admin', ca });
    assert.equal(led.status, 302);
    assert.equal(led.headers.location, `https://${names.admin}/`);
  });

  test('gives Forgejo\'s session and remember cookies `__Host-` names, and every cookie Secure', async () => {
    // The sign-in page, and the first factor of the instance's account, after which Forgejo keeps a
    // session until the second.
    const page = await ask({ port: ports.https, name: names.git, path: '/user/login', ca });
    const password = readFileSync(join(secrets, 'instance-password'), 'utf8').trim();
    const signedIn = await ask({
      port: ports.https,
      name: names.git,
      path: '/user/login',
      ca,
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: `https://${names.git}`, 'sec-fetch-site': 'same-origin' },
      body: new URLSearchParams({ user_name: 'konzilo', password }).toString(),
    });
    assert.equal(signedIn.status, 303, signedIn.body.slice(0, 300));
    assert.equal(signedIn.headers.location, '/user/two_factor');
    const cookies = [...(page.headers['set-cookie'] ?? []), ...(signedIn.headers['set-cookie'] ?? [])];
    assert.ok(cookies.some((cookie) => cookie.startsWith('__Host-forgejo_remember=')), cookies.join('\n'));
    assert.ok(cookies.some((cookie) => cookie.startsWith('__Host-forgejo_session=')), cookies.join('\n'));
    for (const cookie of cookies) {
      assert.match(cookie, /;\s*Secure/i, cookie);
      if (cookie.startsWith('__Host-')) {
        assert.match(cookie, /;\s*Path=\/(;|$)/i, cookie);
        assert.doesNotMatch(cookie, /;\s*Domain=/i, cookie);
      }
    }
  });

  test('makes no person but the first Admin, and no demo content', async () => {
    const teams = await api(`/orgs/${name}/teams`);
    const members = {};
    for (const team of teams.filter(({ name: one }) => ['admins', 'editors', 'reviewers'].includes(one))) {
      members[team.name] = (await api(`/teams/${team.id}/members`)).map(({ login }) => login);
    }
    assert.deepEqual(members, { admins: [admin.login], editors: [], reviewers: [] });
    const files = (await api(`/repos/${name}/source/contents/?ref=main`)).map(({ name: one }) => one);
    assert.deepEqual(files.filter((one) => one !== 'migrations.json'), ['.gitattributes']);
    const commits = await api(`/repos/${name}/source/commits?sha=main&limit=5`);
    assert.deepEqual(commits.map(({ commit }) => commit.message.trim()), ['Start the site']);
  });

  test('mails the first Admin the link to choose a password, and says so in its log', async () => {
    let mailed = [];
    for (let tries = 0; tries < 30 && mailed.length === 0; tries += 1) {
      mailed = await mails();
      if (mailed.length === 0) await wait(2000);
    }
    assert.equal(mailed.length, 1);
    assert.match(mailed[0].text, new RegExp(`https://${names.git.replaceAll('.', '\\.')}/user/recover_account\\?code=`));
    const said = site.compose('logs', '--no-log-prefix', 'accounts');
    assert.match(said, new RegExp(`the first Admin, ${admin.login}, is added, and Forgejo mailed the link to choose a password to ${admin.email.replace('.', '\\.')}`));
    assert.match(said, new RegExp(`konzilo first-password ${admin.login}`));
  });

  test('adds nobody at a start that finds an Admin, and mails nothing more', async () => {
    site.compose('restart', 'accounts');
    let said = '';
    for (let tries = 0; tries < 30 && !/so the first Admin is not added again/.test(said); tries += 1) {
      await wait(1000);
      said = site.compose('logs', '--no-log-prefix', 'accounts');
    }
    assert.match(said, new RegExp(`the site has an Admin, ${admin.login}, so the first Admin is not added again`));
    await wait(3000);
    assert.equal((await mails()).length, 1);
  });

  test('hands the builder the launch, which it hands each build', () => {
    assert.equal(site.compose('exec', '-T', 'builder', 'printenv', 'KONZILO_LAUNCHED').trim(), '');
    assert.equal(site.compose('exec', '-T', 'builder', 'printenv', 'KONZILO_ORIGIN').trim(), `https://${names.site}`);
  });
});
