// What a site locks and hands over of its own secrets (ADR 0005, ADR 0007), against a real Compose
// project. A new site's Forgejo has a key of the site's own from before its first account, and neither
// that start nor an import has a password, a token or a key of the site's among the arguments of any
// process, in a container or on this machine, as every list of processes would show it. A site as one
// was made before, whose Forgejo locked people's second factors with the key its own source holds for
// anyone to read, takes a key of its own at its next start: each person signs in with the authenticator
// they had, there, after a restart, and once an archive made before is brought back, and the public key
// opens nothing any longer. One whose second factor Forgejo could not open itself is named as the site
// starts, and has another by the command it names. Everything locked here the real Forgejo locks, and opens again.

import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { lockedIn } from '../raise/lib/locked.js';
import { signIn } from '../raise/lib/person.js';
import { enrolSecondFactor } from '../src/forgejo.js';
import { machineNeeded } from './lib/live-copy.js';
import { buildImages, makeSite } from './lib/site.js';

const core = fileURLToPath(new URL('../', import.meta.url));

// A site as the releases before made one, all but Forgejo's key as it is now: its first step leaves
// Forgejo with none, and nothing gives it one. Its Forgejo is defined otherwise, as an older release's
// is, so that the start of this one makes it anew.
const AS_BEFORE = `services:
  forgejo-init:
    command: ["sh", "-c", "sh /konzilo/init.sh && sed -i 's/^SECRET_KEY *=.*/SECRET_KEY = /' \\"$$GITEA_APP_INI\\""]
  forgejo-secrets:
    command:
      - node
      - --input-type=module
      - --eval
      - |
        import { readFileSync } from 'node:fs';
        import { settleInstancePassword } from '/konzilo/src/forgejo-secrets/instance-password.js';
        settleInstancePassword({ folder: '/forgejo-data', read: () => readFileSync('/run/secrets/instance-password', 'utf8').trim() });
  forgejo:
    labels: { konzilo.test: as-before }
`;

// Says each command line it has not said before, a JSON array a line, of every process there is, over
// and over: in a container that sees each process of Docker's machine, or, given a process, on this
// machine, of those that come of it alone. In Docker's, a look comes round within a millisecond on a
// machine at rest, since it leaves out the kernel's own threads, which have no command line and are
// most of what there is.
const IN_DOCKER = `
const { readdirSync, readFileSync } = require('node:fs');
const lineOf = (one) => {
  try { return readFileSync('/proc/' + one + '/cmdline', 'utf8'); } catch { return ''; }
};
const all = () => readdirSync('/proc').filter((one) => /^[0-9]+$/.test(one));
const kernel = new Set(all().filter((one) => lineOf(one) === ''));
const said = new Set();
const look = () => {
  for (const one of all()) {
    if (kernel.has(one)) continue;
    const line = lineOf(one);
    if (line === '' || said.has(line)) continue;
    said.add(line);
    process.stdout.write(JSON.stringify(line.split('\\0')) + '\\n');
  }
  setImmediate(look);
};
look();
`;
const HERE = `
const { spawnSync } = require('node:child_process');
const said = new Set();
const look = () => {
  const all = spawnSync('ps', ['-axww', '-o', 'pid=,ppid=,args='], { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout.split('\\n').map((line) => /^ *([0-9]+) +([0-9]+) (.*)$/.exec(line)).filter(Boolean);
  const ours = new Set([process.argv[1]]);
  for (let more = true; more;) {
    more = false;
    for (const [, pid, parent] of all) if (ours.has(parent) && !ours.has(pid)) more = Boolean(ours.add(pid));
  }
  for (const [, pid, , line] of all) {
    if (!ours.has(pid) || said.has(line)) continue;
    said.add(line);
    process.stdout.write(JSON.stringify([line]) + '\\n');
  }
  setTimeout(look, 10);
};
look();
`;

describe('a site\'s own secrets', { skip: machineNeeded('it reads the processes of the site\'s machine and what its Forgejo keeps') }, () => {
  const name = `accept-secrets-${process.pid}`;
  const watcher = `${name}-watcher`;
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-secrets-')));
  const instancePassword = randomBytes(24).toString('base64url');
  let site;
  let people;
  let archive;

  const konzilo = (...args) => spawnSync(process.execPath, [join(core, 'bin/konzilo.js'), ...args], { cwd: site.directory, env: site.env, encoding: 'utf8', maxBuffer: 1 << 26 });
  const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });

  // Every command line there was while `run()` ran, each as its arguments.
  async function commandLinesDuring(run) {
    docker('run', '--detach', '--name', watcher, '--pid', 'host', '--network', 'none', `konzilo-backup:${site.name}`, 'node', '--eval', IN_DOCKER);
    const file = join(work, `lines-${Date.now()}`);
    const here = spawn('sh', ['-c', 'exec "$0" --eval "$1" "$2" >"$3"', process.execPath, HERE, String(process.pid), file], { stdio: 'ignore' });
    try {
      await run();
      return `${docker('logs', watcher)}${readFileSync(file, 'utf8')}`.split('\n').filter((line) => line.endsWith(']')).map((line) => JSON.parse(line));
    } finally {
      here.kill();
      spawnSync('docker', ['rm', '--force', watcher], { stdio: 'ignore' });
    }
  }

  // Each file of the volume `volume` of the site's, by its path, its text trimmed.
  function volumeFiles(volume) {
    const listed = docker('run', '--rm', '--network', 'none', '--volume', `${volume}:/v:ro`, `konzilo-builder:${site.name}`, 'sh', '-c', 'cd /v && find . -type f | while read -r f; do printf "%s\\0" "$f"; cat "$f"; printf "\\0"; done').split('\0');
    return Object.fromEntries(Array.from({ length: Math.floor(listed.length / 2) }, (_, at) => [listed[2 * at].replace(/^\.\//, ''), listed[2 * at + 1].trim()]));
  }

  // Every secret the site holds, by what it is: those of its folder, those the seed made, and the keys
  // of Forgejo's settings.
  function secretsOf() {
    const secrets = {};
    const folder = join(site.directory, 'local-secrets');
    for (const file of readdirSync(folder)) secrets[`local-secrets/${file}`] = readFileSync(join(folder, file), 'utf8').trim();
    const volumes = docker('volume', 'ls', '--quiet', '--filter', `label=com.docker.compose.project=${site.project}`).split('\n').filter((volume) => /_(?:state|.*-secret)$/.test(volume));
    for (const volume of volumes) {
      for (const [file, value] of Object.entries(volumeFiles(volume))) {
        // What a program goes by, and no secret: a client's ID, an account's name, a mark, a list.
        if (!/oauth-client$|account-name$|seeded$|\.json$/.test(file)) secrets[`${volume.slice(site.project.length + 1)}/${file}`] = value;
      }
    }
    for (const [, key, value] of settings().matchAll(/^((?:\w*_)?(?:SECRET|SECRET_KEY|TOKEN)) *= *(.+)$/gm)) secrets[`Forgejo's ${key}`] = value.trim();
    return Object.fromEntries(Object.entries(secrets).filter(([, value]) => value.length >= 12));
  }

  // Which of the site's secrets any of `lines` holds, as it is, as an address writes it or as a sign-in
  // over HTTP does, each with the program that had it.
  function shownIn(lines, secrets) {
    const found = new Set();
    for (const [what, value] of Object.entries(secrets)) {
      const forms = [value, encodeURIComponent(value), Buffer.from(`konzilo:${value}`).toString('base64')];
      for (const line of lines) if (line.some((argument) => forms.some((form) => argument.includes(form)))) found.add(`${what}, given to ${line.join(' ').slice(0, 60)}`);
    }
    return [...found];
  }

  // Forgejo's settings, as they are now.
  const settings = () => docker('run', '--rm', '--network', 'none', '--volume', `${site.project}_forgejo-data:/v:ro`, `konzilo-builder:${site.name}`, 'cat', '/v/custom/conf/app.ini');
  const keyNow = () => /^SECRET_KEY *= *(.*)$/m.exec(settings())[1].trim();
  // By which key it keeps people's second factors locked (raise/lib/locked.js).
  const locked = () => lockedIn(site.project, (script) => execFileSync('sh', ['-c', script], { encoding: 'utf8' }));
  // Every second factor's secret as the database has it now, locked, in hexadecimal digits; and how many
  // of `secrets` are anywhere in the database's file, or in one beside it, in a row or not.
  const inVolume = (program, ...args) => JSON.parse(docker('run', '--rm', '--network', 'none', '--user', '1000:1000', '--volume', `${site.project}_forgejo-data:/v`, `konzilo-backup:${site.name}`, 'node', '--eval', program, ...args));
  const lockedNow = () => inVolume("console.log(JSON.stringify(new (require('node:sqlite').DatabaseSync)('/v/data/gitea.db').prepare('SELECT hex(secret) AS secret FROM two_factor').all().map((row) => row.secret)))");
  const leftOf = (secrets) => inVolume("const { readdirSync, readFileSync } = require('node:fs'); const files = readdirSync('/v/data').filter((name) => name.startsWith('gitea.db')).map((name) => readFileSync('/v/data/' + name)); console.log(process.argv.slice(1).filter((secret) => files.some((bytes) => bytes.includes(Buffer.from(secret, 'hex')))).length)", ...secrets);
  const holds = (logins, wanted) => assert.deepEqual(wanted.filter((login) => !logins.includes(login)), [], `among ${logins.join(', ')}`);

  async function hasItsOwnKey(when) {
    const { people: held, ...how } = await locked();
    holds(held, ['anna', 'ebba', 'erik', 'konzilo']);
    assert.deepEqual(how, { hasOwnKey: true, openToAll: [], shut: [] }, when);
    for (const person of people) await assert.doesNotReject(signIn({ origin: site.origin, get: fetch }, person), `${when}: ${person.login} signs in with the authenticator they had`);
  }

  before(async () => {
    site = await makeSite({ name, people: 'anna:admin,ebba:editor', templates: 'built-in' });
    writeFileSync(join(site.directory, 'local-secrets/instance-password'), `${instancePassword}\n`);
    // An export asks that the site's folder has no change no commit holds.
    execFileSync('git', ['-c', 'user.name=Konzilo acceptance', '-c', 'user.email=acceptance@konzilo.invalid', 'commit', '--quiet', '--all', '--message', 'Give the site its people and a password of its own'], { cwd: site.directory, stdio: 'pipe' });
    buildImages(site);
  }, { timeout: 900_000 });

  after(() => {
    spawnSync('docker', ['rm', '--force', watcher], { stdio: 'ignore' });
    site?.remove();
    rmSync(work, { recursive: true, force: true });
  });

  test('a new site starts with a key of its own, and hands none of its secrets to a process in an argument', async () => {
    const lines = await commandLinesDuring(() => site.up());
    // Forgejo's own process, which hashes a password, and not the script of its image that turns into it
    // within a few milliseconds.
    assert.ok(lines.some((line) => /forgejo .*admin user create/.test(line.join(' '))), `Forgejo's command that makes the account was seen, among\n${lines.map((line) => line.join(' ').slice(0, 100)).filter((line) => /forgejo/.test(line)).join('\n')}`);
    assert.ok(lines.some((line) => /git-remote-http/.test(line.join(' '))), 'the seed\'s Git was seen');
    const secrets = secretsOf();
    for (const what of ['local-secrets/instance-password', 'state/instance-token', 'Forgejo\'s INTERNAL_TOKEN']) assert.ok(Object.hasOwn(secrets, what), `${what}, among ${Object.keys(secrets).join(', ')}`);
    assert.deepEqual(shownIn(lines, secrets), []);
    const { people: held, ...how } = await locked();
    holds(held, ['anna', 'ebba', 'konzilo']);
    assert.deepEqual(how, { hasOwnKey: true, openToAll: [], shut: [] });
    assert.ok(Object.hasOwn(secrets, 'Forgejo\'s SECRET_KEY'), 'its key among what was looked for');
  }, { timeout: 900_000 });

  test('a site whose Forgejo had the public key takes one of its own at its next start, and each person signs in with the authenticator they had', async () => {
    site.compose('down', '--volumes');
    const before = join(work, 'as-before.yaml');
    writeFileSync(before, AS_BEFORE);
    site.env.COMPOSE_FILE = `${join(core, 'compose/compose.yaml')}:${before}`;
    site.up();
    // Three more, who set their second factor up by Forgejo's own page, one of whom is gone again.
    const asked = (path, method, body) => fetch(`${site.origin.git}/api/v1/admin/users${path}`, { method, headers: { authorization: `token ${site.state('instance-token')}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const password = randomBytes(18).toString('base64url');
    const keys = {};
    for (const login of ['greta', 'erik', 'olof']) {
      const made = await asked('', 'POST', { username: login, email: `${login}@example.org`, password, must_change_password: false });
      assert.equal(made.status, 201);
      ({ key: keys[login] } = await enrolSecondFactor({ forgejo: site.origin.git }, login, password));
    }
    const secrets = lockedNow();
    assert.equal((await asked('/greta', 'DELETE')).status, 204);
    assert.ok(leftOf(secrets) >= secrets.length - 1, 'each second factor there is stands in the database\'s file as it is locked');
    const seeded = readFileSync(join(site.directory, 'local-secrets/account-password'), 'utf8').trim();
    people = [
      { login: 'anna', password: seeded, key: site.state('account-totp') },
      { login: 'ebba', password: seeded, key: site.state('people/ebba-totp') },
      { login: 'erik', password, key: keys.erik },
    ];
    const { hasOwnKey, people: held, openToAll } = await locked();
    assert.equal(hasOwnKey, false);
    assert.deepEqual(openToAll, held, 'the public key opens each');
    holds(held, ['anna', 'ebba', 'erik', 'konzilo']);
    const exported = konzilo('export', '--whole', '--unlocked', join(work, 'before.konzilo'));
    assert.equal(exported.status, 0, exported.stderr);
    archive = join(work, 'before.konzilo');

    // What Forgejo cannot open itself, olof's, keeps nobody else's under the public key; whoever starts
    // the site is told, and one command mends it.
    site.compose('stop');
    inVolume("const database = new (require('node:sqlite').DatabaseSync)('/v/data/gitea.db'); const { id, secret } = database.prepare(\"SELECT two_factor.id, secret FROM two_factor JOIN user ON user.id = uid WHERE lower_name = 'olof'\").get(); secret[secret.length - 1] ^= 1; database.prepare('UPDATE two_factor SET secret = ? WHERE id = ?').run(secret, id); console.log(true)");
    site.env.COMPOSE_FILE = '';
    const up = konzilo('up', '--wait-timeout', '600');
    assert.equal(up.status, 0, up.stderr);
    assert.match(up.stderr, /with a key of this site's own from now on\. Everybody signs in as before\./);
    assert.match(up.stderr, /^konzilo: The second factor of olof opens with no key .+ run konzilo first-password olof\.$/m);
    assert.deepEqual((await locked()).shut, ['olof']);
    const mended = konzilo('first-password', 'olof');
    assert.equal(mended.status, 0, mended.stderr);
    await hasItsOwnKey('after the start');
    assert.equal(leftOf(secrets), 0, 'nothing the public key opens is in the database\'s file, that of the account that is gone among it');
  }, { timeout: 900_000 });

  test('it keeps that key through a restart', async () => {
    const key = keyNow();
    site.compose('stop');
    site.up();
    assert.equal(keyNow(), key);
    await hasItsOwnKey('after the restart');
  }, { timeout: 600_000 });

  test('an archive made before brings the same people back, under a key of the site\'s own, and hands no secret to a process in an argument', async () => {
    let imported;
    const lines = await commandLinesDuring(() => {
      imported = konzilo('import', '--replace', archive);
      if (imported.status === 0) site.up();
    });
    assert.equal(imported.status, 0, imported.stderr);
    assert.ok(lines.some((line) => /forgejo.*migrate/.test(line.join(' '))), 'the import\'s own Forgejo was seen');
    assert.deepEqual(shownIn(lines, secretsOf()), []);
    await hasItsOwnKey('after the import');
  }, { timeout: 900_000 });
});
