// A site on a server of its own, as far as this machine can show it (ADR 0002): a site repository as
// new-site makes it, with a `server.env` beside its `.env` that names the core's server overlay and
// names under `.localhost`, for which the web server takes certificates from its own CA, there
// being no public CA for them. A server whose settings are refused does not start, and says why; one
// whose settings are in order answers each host over HTTPS by its name, leads `www` to the public
// host for good, refuses a foreign name on both its ports, gives Forgejo's cookies `__Host-` names,
// makes no person and no demo content, mails its first Admin the link to choose a password once,
// and at a second start adds nobody; and `konzilo first-password`, run in the site's folder as it
// is, gives a person a first password there. The web server's ports, which a server publishes at
// 80 and 443, are published here on free ports of the loopback, and a stand-in SMTP server, the
// local mailbox's image, takes Forgejo's mail, by a file of this test's own beside the overlay. The
// server's secrets lie outside the site's folder, which holds no `local-secrets/` of its own. The
// server test proves the rest on a server, with a public CA's certificates and three browsers.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { mailsTo } from './lib/mailbox.js';
import { ask as askAt, standInMail } from './lib/own-server.js';
import { freePort, makeSite } from './lib/site.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const wait = (ms) => new Promise((go) => setTimeout(go, ms));

// An answer of the web server at `port` on the loopback for `name`, as own-server.js asks.
const ask = (options) => askAt({ address: '127.0.0.1', ...options });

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
    COMPOSE_FILE: `${join(core, 'compose/compose.yaml')}:${join(core, 'compose/server.yaml')}:own-server.yaml`,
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
    // The server's own secrets, outside the site's folder, which then holds none.
    secrets = join(site.directory, '..', 'server-secrets');
    renameSync(join(site.directory, 'local-secrets'), secrets);
    ports = { http: await freePort(), https: await freePort(), mail: await freePort() };
    // The ports a server publishes on every address, here on free ones of the loopback, and the
    // stand-in SMTP server, which keeps each mail and shows them on its page.
    writeFileSync(join(site.directory, 'own-server.yaml'), [
      'services:',
      '  web:',
      '    ports: !override',
      `      - "127.0.0.1:${ports.http}:80"`,
      `      - "127.0.0.1:${ports.https}:443"`,
      ...standInMail({ page: `127.0.0.1:${ports.mail}:8025` }),
      '',
    ].join('\n'));
    // Read after `.env`, as a server's environment has Compose read it; the shell's own would go before.
    site.env.COMPOSE_ENV_FILES = '.env,server.env';
    delete site.env.KONZILO_PORT_MAIL;
  });

  after(() => site?.remove());

  // Each refusal alone stops the start: the five a server's settings are refused for, and the
  // server's secrets, or the file of Forgejo's SMTP password, within the site's folder.
  test('does not start with any one setting refused, and says which', () => {
    const within = join(site.directory, 'kept-secrets');
    cpSync(secrets, within, { recursive: true });
    writeFileSync(join(site.directory, 'smtp-password'), 'a password\n');
    try {
      const refusals = [
        ['KONZILO_FORGEJO_MAIL', { KONZILO_FORGEJO_MAIL: 'false' }],
        // With the names that lead to it as they would be, else they would be refused too.
        ['KONZILO_PUBLIC_HOST', { KONZILO_PUBLIC_HOST: `https://${names.site}`, KONZILO_REDIRECT_HOSTS: names.www }],
        ['KONZILO_ADMIN_HOST', { KONZILO_ADMIN_HOST: names.site }],
        ['KONZILO_CERTIFICATE_CA', { KONZILO_CERTIFICATE_CA: 'http://acme.example.org/directory' }],
        ['KONZILO_LAUNCHED', { KONZILO_LAUNCHED: '1' }],
        ['KONZILO_SECRETS', { KONZILO_SECRETS: within }],
        ['KONZILO_FORGEJO_SMTP_PASSWORD_FILE', { KONZILO_FORGEJO_SMTP_PASSWORD_FILE: join(site.directory, 'smtp-password') }],
      ];
      for (const [at, [setting, changed]] of refusals.entries()) {
        settings(changed);
        assert.throws(() => site.up(...(at === 0 ? ['--build'] : [])), /settings/, setting);
        const said = site.compose('logs', '--no-log-prefix', 'settings');
        assert.deepEqual(said.split('\n').filter((line) => /^KONZILO_[A-Z_]+: /.test(line)).map((line) => line.split(':')[0]), [setting], said);
        // Compose makes every container before it starts the first, and starts none of the site's.
        const states = site.compose('ps', '--all', '--format', '{{.Service}} {{.State}}').trim().split('\n').map((line) => line.split(' '));
        assert.deepEqual(states.filter(([service, state]) => !['settings', 'stand-in-mail'].includes(service) && state !== 'created'), [], `nothing of the site started, with ${setting} refused`);
        assert.deepEqual(states.find(([service]) => service === 'settings'), ['settings', 'exited'], setting);
      }
    } finally {
      rmSync(within, { recursive: true, force: true });
      rmSync(join(site.directory, 'smtp-password'), { force: true });
    }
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

  test('adds nobody at a second start of the whole project, which finds an Admin, and mails nothing more', async () => {
    // Every service of the site's stops, and the project starts again; the stand-in SMTP server,
    // which keeps its mail in memory, goes on.
    site.compose('stop', ...site.compose('ps', '--services').trim().split('\n').filter((service) => service !== 'stand-in-mail'));
    site.up();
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

  // As whoever runs the server runs it, in the site's folder, with nothing in the shell's
  // environment of Compose's files: it reads `server.env` after `.env`, as the server's own
  // `docker compose` is told to, and needs no `local-secrets/` in the site's folder.
  test('gives a person a first password by `konzilo first-password`, run in the site\'s folder as it is', async () => {
    const environment = { ...site.env };
    delete environment.COMPOSE_ENV_FILES;
    delete environment.COMPOSE_FILE;
    const given = spawnSync(process.execPath, [join(core, 'bin/konzilo.js'), 'first-password', admin.login], { cwd: site.directory, env: environment, encoding: 'utf8' });
    assert.equal(given.status, 0, given.stderr);
    const password = given.stdout.trim();
    assert.match(password, /^[A-Za-z0-9_-]{24}$/);
    // Forgejo takes it at the sign-in, and has the person choose their own before anything else.
    const signedIn = await ask({
      port: ports.https,
      name: names.git,
      path: '/user/login',
      ca,
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: `https://${names.git}`, 'sec-fetch-site': 'same-origin' },
      body: new URLSearchParams({ user_name: admin.login, password }).toString(),
    });
    assert.equal(signedIn.status, 303, signedIn.body.slice(0, 300));
    assert.notEqual(signedIn.headers.location, '/user/login');
  });
});
