// The overlay of a local copy for a person of another user ID than the containers' user's, or whose
// Docker runs rootless, `compose/person.yaml` (ADR 0011): one container of the person's own copies
// the site's folder and the local passwords into two volumes, and every service that reads either
// takes it from there, with no right it lacked. Read as written, and as Compose itself resolves it,
// where it is here: the gate's Linux part runs in a container that has none. The acceptance suite's
// developer-commands.test.js runs it.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

import { siteCompose, siteComposeEnvironment } from '../src/site-compose.js';

const core = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');
const read = (path) => readFileSync(join(core, path), 'utf8');
const OVERRIDE = { tag: '!override', collection: 'seq', resolve: (seq) => seq };
const servicesOf = (path) => parse(read(path), { merge: true, customTags: [OVERRIDE] }).services;
const base = servicesOf('compose/compose.yaml');
const overlay = servicesOf('compose/person.yaml');

// The services that mount the site's folder to read it, and the passwords of a local copy, which
// are in the site's folder too.
const readsSite = Object.entries(base).filter(([, { volumes = [] }]) => volumes.includes('${KONZILO_SITE_DIR:-.}:/site:ro')).map(([name]) => name);
const PASSWORDS = ['instance-password', 'account-password'];
const givenPassword = Object.entries(base).filter(([, { secrets = [] }]) => secrets.some((name) => PASSWORDS.includes(name))).map(([name]) => name);

// Every service `name` waits for, however far, in the two files together.
const waitsFor = (name, seen = new Set()) => {
  for (const one of [...Object.keys(base[name]?.depends_on ?? {}), ...Object.keys(overlay[name]?.depends_on ?? {})]) {
    if (seen.has(one)) continue;
    seen.add(one);
    waitsFor(one, seen);
  }
  return seen;
};
const mountsAt = (name, target) => (overlay[name]?.volumes ?? []).filter((volume) => volume.target === target);

test('gives every service that reads the site\'s folder the copy in its place, read-only, once it is made', () => {
  assert.deepEqual([...readsSite].sort(), ['backup', 'builder', 'collect', 'editors', 'preview', 'seed', 'sources', 'trial', 'visitors']);
  for (const name of readsSite) {
    assert.deepEqual(mountsAt(name, '/site').map(({ type, source, read_only: readOnly }) => ({ type, source, readOnly })), [{ type: 'volume', source: 'person-site', readOnly: true }], name);
    // An export's collection runs by itself, once Konzilo's command has brought the copy up to now, and
    // an update's trial on a server alone.
    if (!['collect', 'trial'].includes(name)) assert.ok(waitsFor(name).has('person'), `${name} waits for the copy`);
  }
  assert.equal(overlay.develop, undefined, 'a developer\'s own command runs as the person');
});

test('gives the services a password is given the copied ones, and leaves them every other secret as it is', () => {
  assert.deepEqual([...givenPassword].sort(), ['forgejo-init', 'seed']);
  for (const name of givenPassword) {
    assert.deepEqual(mountsAt(name, '/run/secrets').map(({ source, read_only: readOnly }) => ({ source, readOnly })), [{ source: 'person-secrets', readOnly: true }], name);
    assert.deepEqual(overlay[name].secrets, base[name].secrets.filter((secret) => !PASSWORDS.includes(secret)), name);
    assert.ok(waitsFor(name).has('person'), name);
  }
  for (const [name, { volumes = [] }] of Object.entries(overlay)) {
    if (name !== 'person' && !givenPassword.includes(name)) assert.equal(volumes.some(({ source }) => source === 'person-secrets'), false, `${name} gets no password`);
  }
});

// Compose makes a container anew where its configuration has changed, so that what has changed of
// the site reaches a service that read it as it started.
// And `person` itself, which may still run from a start that was stopped, copying the site as it was.
test('makes every service that runs on and reads the site anew at a start where the site has changed, and the person\'s container', () => {
  const runsOn = readsSite.filter((name) => name !== 'seed' && !(base[name].profiles ?? []).includes('tools'));
  assert.deepEqual([...runsOn].sort(), ['backup', 'builder', 'editors', 'preview', 'sources', 'visitors']);
  for (const [name, service] of Object.entries(overlay)) assert.deepEqual(service.labels, [...runsOn, 'person'].includes(name) ? { 'konzilo.site-state': '${KONZILO_SITE_STATE:-}' } : undefined, name);
});

test('gives no service a right it lacked, and the person\'s container none but to read its files and write the two volumes', () => {
  const { person, ...others } = overlay;
  for (const [name, service] of Object.entries(others)) {
    assert.deepEqual(Object.keys(service).filter((key) => !['depends_on', 'labels', 'secrets', 'volumes'].includes(key)), [], name);
  }
  assert.equal(person.user, '${KONZILO_PERSON_USER:-}');
  // The containers' group, whose the copy is, as the volumes' folders are (compose/builder/Dockerfile).
  assert.deepEqual(person.group_add, ['1000']);
  assert.deepEqual(person.cap_drop, ['ALL']);
  assert.deepEqual(person.security_opt, ['no-new-privileges:true']);
  assert.equal(person.read_only, true);
  assert.equal(person.network_mode, 'none');
  assert.equal(person.restart, 'no');
  assert.equal(person.profiles, undefined, 'started with the copy');
  for (const key of ['cap_add', 'privileged', 'environment', 'ports', 'devices', 'pid', 'userns_mode']) assert.equal(person[key], undefined, key);
  assert.ok(person.mem_limit && Number.isInteger(person.pids_limit) && Number.isInteger(person.cpu_shares));
  assert.deepEqual(person.volumes.filter((volume) => volume.read_only !== true).map(({ type, source }) => ({ type, source })), [{ type: 'volume', source: 'person-site' }, { type: 'volume', source: 'person-secrets' }]);
  assert.match(read('compose/builder/Dockerfile'), /install -d -o 1000 -g 1000 -m 2770 \/person\/site \/person\/secrets\n/);
});

const compose = spawnSync('docker', ['compose', 'version'], { encoding: 'utf8' }).status === 0;
test('leaves the site\'s folder and its passwords to the person\'s container alone, as Compose resolves it, whatever secrets the site\'s own files give the seed', { skip: !compose && 'Docker\'s Compose is not here' }, () => {
  const site = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-person-overlay-${process.pid}-`)));
  try {
    mkdirSync(join(site, 'local-secrets'));
    writeFileSync(join(site, '.env'), 'KONZILO_SITE=lantern\nKONZILO_PORT_SITE=20101\nKONZILO_PORT_ADMIN=20102\nKONZILO_PORT_GIT=20103\nKONZILO_PORT_PREVIEW=20104\nKONZILO_PORT_MAIL=20105\nKONZILO_ACCOUNT=anna\n');
    writeFileSync(join(site, 'compose.override.yaml'), 'services:\n  seed:\n    secrets: [account-password-ebba]\nsecrets:\n  account-password-ebba:\n    file: ./local-secrets/account-password-ebba\n');
    const env = { ...process.env, KONZILO_CORE: core };
    for (const name of Object.keys(env)) if (/^COMPOSE_|^KONZILO_/.test(name) && name !== 'KONZILO_CORE') delete env[name];
    const done = spawnSync('docker', siteCompose(site, ['--profile', '*', 'config', '--format', 'json']), { cwd: site, env: siteComposeEnvironment({ site, env, user: { uid: 1001, gid: 1500 } }), encoding: 'utf8' });
    assert.equal(done.status, 0, done.stderr);
    const { services, secrets, volumes } = JSON.parse(done.stdout);
    const inSite = (path) => path === site || path?.startsWith(`${site}/`);
    const mounting = Object.entries(services).filter(([, service]) => [...(service.volumes ?? []).map(({ source }) => source), ...(service.secrets ?? []).map(({ source }) => secrets[source].file)].some(inSite)).map(([name]) => name);
    assert.deepEqual(mounting.sort(), ['develop', 'person']);
    assert.equal(services.person.user, '1001:1500');
    assert.deepEqual(services.seed.secrets ?? [], []);
    assert.deepEqual(services['forgejo-init'].secrets.map(({ source }) => source), ['forgejo-smtp-password']);
    assert.ok(volumes['person-site'] && volumes['person-secrets'], 'which konzilo down --volumes takes');
    assert.equal(secrets['instance-password'].file, join(site, 'local-secrets/instance-password'), 'where an import reads it');
  } finally {
    rmSync(site, { recursive: true, force: true });
  }
});
