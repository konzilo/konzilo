// What `konzilo export` and `konzilo import` are asked, and what they see of a site's Compose
// project: an archive of the site only with its kind and its lock named, the release alone with
// neither; the project's volumes, images, Forgejo's version and hosts as Compose resolves them; and
// an import refused, before it changes anything, for the release alone, another site, told by a
// folder without the archive's commit, and a whole archive of a local copy on a host that is not
// one.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { exportRequest as exportRequestOf, firstPasswordRequest, importRequest, lockFor, lockWarning, unlockFor, usageOf, UsageError } from '../src/archive/command.js';
import { composeEnvironment, projectOf } from '../src/archive/compose-project.js';
import { targetOf } from '../src/archive/export.js';
import { refusalOf } from '../src/archive/import.js';
import { instructionOf } from '../src/archive/instruction.js';
import { makeKeyPair } from '../src/archive/lock.js';
import { askPassphrase } from '../src/archive/passphrase.js';
import { LOCAL_NAMES } from '../src/local-names.js';

const KEY = 'age1qyqszqgpqyqszqgpqyqszqgpqyqszqgpqyqszqgpqyqszqgpqyqs3290gq';
// The folders these tests name, as if they were there.
const FOLDERS = new Set(['backups/', 'here/']);
const exportRequest = (args) => exportRequestOf(args, { isFolder: (path) => FOLDERS.has(path) });

test('an archive of the site names its kind and its lock, and the release alone neither', () => {
  assert.deepEqual(exportRequest(['--whole', '--unlocked']), { holds: ['site', 'release'], kind: 'whole', visitorsLeftOnServer: false, lock: { by: 'none' }, file: undefined });
  assert.deepEqual(exportRequest(['--whole', '--unlocked', '--site-only', 'backups/']), { holds: ['site'], kind: 'whole', visitorsLeftOnServer: false, lock: { by: 'none' }, file: 'backups/' });
  assert.deepEqual(exportRequest(['--whole', '--recipient', KEY]), { holds: ['site', 'release'], kind: 'whole', visitorsLeftOnServer: false, lock: { by: 'key', recipients: [KEY], files: [] }, file: undefined });
  assert.deepEqual(exportRequest(['--whole', `--recipient=${KEY}`, '--recipients-file', 'backups.txt']), { holds: ['site', 'release'], kind: 'whole', visitorsLeftOnServer: false, lock: { by: 'key', recipients: [KEY], files: ['backups.txt'] }, file: undefined });
  assert.deepEqual(exportRequest(['--whole', '--passphrase', 'here/']), { holds: ['site', 'release'], kind: 'whole', visitorsLeftOnServer: false, lock: { by: 'passphrase' }, file: 'here/' });
  assert.deepEqual(exportRequest(['--release-only', 'pages.konzilo']), { holds: ['release'], kind: 'release', lock: null, file: 'pages.konzilo' });
  assert.throws(() => exportRequest(['--unlocked']), (error) => error instanceof UsageError && /--whole/.test(error.message));
  assert.throws(() => exportRequest(['--release-only', '--unlocked']), { name: 'UsageError', message: 'the release alone holds only what visitors see. It is never locked. Leave out --unlocked' });
  assert.throws(() => exportRequest(['--release-only', '--recipient', KEY]), /It is never locked\. Leave out --recipient$/);
  assert.throws(() => exportRequest(['--release-only', '--site-only']), /not both/);
  assert.throws(() => exportRequest(['--whole', '--unlocked', '--encrypt']), { name: 'UsageError', message: "unknown option '--encrypt'" });
  assert.throws(() => exportRequest(['--whole', '--unlocked', 'a.konzilo', 'b.konzilo']), /export takes one file or folder, and was given 2: a\.konzilo, b\.konzilo$/);
  assert.deepEqual(importRequest(['acme.konzilo']), { file: 'acme.konzilo', replace: false, identities: [] });
  assert.deepEqual(importRequest(['--replace', '--identity', 'key.txt', 'acme.konzilo.age']), { file: 'acme.konzilo.age', replace: true, identities: ['key.txt'] });
  assert.throws(() => importRequest([]), /archive's file/);
  assert.throws(() => importRequest(['--identity']), /--identity takes the file/);
});

test('writes an archive only to a file named as an archive is, or into a folder that is there, and never takes a passphrase for a file', () => {
  assert.equal(exportRequest(['--whole', '--unlocked', 'acme.konzilo']).file, 'acme.konzilo');
  assert.equal(exportRequest(['--whole', '--recipient', KEY, 'acme.konzilo']).file, 'acme.konzilo');
  assert.equal(exportRequest(['--whole', '--recipient', KEY, 'acme.konzilo.age']).file, 'acme.konzilo.age');
  assert.equal(exportRequest(['--release-only', 'here/']).file, 'here/');
  assert.throws(() => exportRequest(['--whole', '--passphrase', 'hunter2']), (error) => error instanceof UsageError && /a passphrase is typed when konzilo asks for it, and never given on the command line/.test(error.message) && !error.message.includes('hunter2'));
  assert.throws(() => exportRequest(['--whole', '--unlocked', 'acme.tar']), (error) => error instanceof UsageError && /acme\.tar is neither a file ending in \.konzilo nor a folder that is there$/.test(error.message));
  assert.throws(() => exportRequest(['--whole', '--unlocked', 'acme.konzilo.age']), /neither a file ending in \.konzilo nor/);
  assert.throws(() => exportRequest(['--whole', '--recipient', KEY, 'nowhere/']), /nowhere\/ is neither a file ending in \.konzilo or \.konzilo\.age nor a folder that is there/);
  assert.throws(() => exportRequest(['--release-only', 'pages.age']), /neither a file ending in \.konzilo nor/);
});

test('gives a locked archive .age after its name, a name given too, and writes over nothing', async () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-archive-target-${process.pid}-`));
  try {
    const made = new Date('2026-12-08T09:38:05Z');
    assert.equal(await targetOf(join(folder, 'acme.konzilo'), 'acme', made, true), join(folder, 'acme.konzilo.age'));
    assert.equal(await targetOf(join(folder, 'acme.konzilo.age'), 'acme', made, true), join(folder, 'acme.konzilo.age'));
    assert.equal(await targetOf(join(folder, 'acme.konzilo'), 'acme', made, false), join(folder, 'acme.konzilo'));
    assert.equal(await targetOf(folder, 'acme', made, true), join(folder, 'acme-20261208T093805Z.konzilo.age'));
    writeFileSync(join(folder, 'acme.konzilo.age'), '');
    await assert.rejects(targetOf(join(folder, 'acme.konzilo'), 'acme', made, true), /acme\.konzilo\.age exists already, and an export never writes over a file$/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('takes what follows -- as no option', () => {
  assert.equal(exportRequest(['--whole', '--unlocked', '--', '--odd.konzilo']).file, '--odd.konzilo');
  assert.deepEqual(importRequest(['--', '--odd.konzilo']), { file: '--odd.konzilo', replace: false, identities: [] });
  assert.deepEqual(firstPasswordRequest(['--', 'anna']), { name: 'anna' });
});

test('a scrubbed archive is asked for as a whole one is, with its lock, and never beside it', () => {
  assert.deepEqual(exportRequest(['--scrubbed', '--unlocked']), { holds: ['site', 'release'], kind: 'scrubbed', visitorsLeftOnServer: false, lock: { by: 'none' }, file: undefined });
  assert.deepEqual(exportRequest(['--scrubbed', '--recipient', KEY, '--site-only']), { holds: ['site'], kind: 'scrubbed', visitorsLeftOnServer: false, lock: { by: 'key', recipients: [KEY], files: [] }, file: undefined });
  assert.deepEqual(exportRequest(['--scrubbed', '--passphrase']), { holds: ['site', 'release'], kind: 'scrubbed', visitorsLeftOnServer: false, lock: { by: 'passphrase' }, file: undefined });
  assert.throws(() => exportRequest(['--scrubbed']), /--recipient <public key>.*--passphrase.*--unlocked/s);
  assert.throws(() => exportRequest(['--whole', '--scrubbed', '--unlocked']), (error) => error instanceof UsageError && /--whole or --scrubbed, not both/.test(error.message));
  assert.throws(() => exportRequest(['--unlocked']), /--whole, which keeps every secret, or --scrubbed, which keeps none/);
  assert.throws(() => exportRequest(['--release-only', '--scrubbed']), { name: 'UsageError', message: 'the release alone holds only what visitors see. It is neither whole nor scrubbed. Leave out --scrubbed' });
});

test('leaves visitors\' data on the server by a choice of its own, never by default, and only where the site is held', () => {
  assert.deepEqual(exportRequest(['--whole', '--unlocked', '--no-visitor-data']), { holds: ['site', 'release'], kind: 'whole', visitorsLeftOnServer: true, lock: { by: 'none' }, file: undefined });
  assert.deepEqual(exportRequest(['--scrubbed', '--recipient', KEY, '--site-only', '--no-visitor-data']), { holds: ['site'], kind: 'scrubbed', visitorsLeftOnServer: true, lock: { by: 'key', recipients: [KEY], files: [] }, file: undefined });
  assert.equal(exportRequest(['--scrubbed', '--unlocked']).visitorsLeftOnServer, false);
  assert.throws(() => exportRequest(['--release-only', '--no-visitor-data']), { name: 'UsageError', message: 'the release alone holds only what visitors see. It holds no visitors\' data. Leave out --no-visitor-data' });
  assert.throws(() => exportRequest(['--release-only', '--whole', '--passphrase', '--no-visitor-data']), { name: 'UsageError', message: 'the release alone holds only what visitors see. It is neither whole nor scrubbed. It is never locked. It holds no visitors\' data. Leave out --whole, --passphrase and --no-visitor-data' });
  assert.match(usageOf('export'), /^ {11}--no-visitor-data {10}leaves visitors' data, each form's submissions and the consent$/m, 'a row of its own in the option column');
});

test('gives one person a first password, by their name alone', () => {
  assert.deepEqual(firstPasswordRequest(['anna']), { name: 'anna' });
  assert.throws(() => firstPasswordRequest([]), (error) => error instanceof UsageError && /the name of the person/.test(error.message));
  assert.throws(() => firstPasswordRequest(['anna', 'ebba']), /one person at a time/);
  assert.throws(() => firstPasswordRequest(['--password', 'x', 'anna']), /unknown option '--password'/);
  assert.throws(() => firstPasswordRequest(['not a name']), /no account's name/);
});

test('refuses an archive of the site with no lock chosen, or two, naming the three', () => {
  for (const args of [['--whole'], ['--whole', '--site-only', 'backups/']]) {
    assert.throws(() => exportRequest(args), (error) => error instanceof UsageError && /--recipient <public key>.*--passphrase.*--unlocked/s.test(error.message));
  }
  assert.throws(() => exportRequest(['--whole', '--passphrase', '--unlocked']), /one lock/);
  assert.throws(() => exportRequest(['--whole', '--recipient', KEY, '--passphrase']), /one lock/);
  assert.throws(() => exportRequest(['--whole', '--recipient']), /--recipient takes a public key/);
  assert.throws(() => exportRequest(['--whole', '--recipient', 'AGE-SECRET-KEY-1QQQ']), /secret key/);
  assert.throws(() => exportRequest(['--whole', '--recipient', 'not-a-key']), /no public key that age reads/);
});

test('takes no passphrase on the command line', () => {
  for (const args of [['--whole', '--passphrase=harbour lantern'], ['--whole', '--passphrase=']]) {
    assert.throws(() => exportRequest(args), (error) => error instanceof UsageError && /never given on the command line/.test(error.message) && !error.message.includes('harbour'));
  }
  for (const args of [['--passphrase=harbour', 'acme.konzilo.age'], ['--passphrase', 'acme.konzilo.age']]) {
    assert.throws(() => importRequest(args), (error) => error instanceof UsageError && /^import asks for the passphrase itself/.test(error.message) && /never given on the command line/.test(error.message) && !error.message.includes('harbour'));
  }
});

test('warns of what a passphrase opens, and of what lies open in an unlocked archive of each kind, as a command line warns', () => {
  assert.equal(lockWarning({ lock: { by: 'passphrase' }, kind: 'whole' }), 'warning: whoever has the passphrase can open this archive and read every login and key of the site in it: the accounts\' password hashes, their second factors\' keys, Forgejo\'s keys and the instance\'s token. Give the passphrase only to whoever is to open the archive, and never send it with the file');
  assert.match(lockWarning({ lock: { by: 'passphrase' }, kind: 'scrubbed' }), /^warning: whoever has the passphrase can open this archive and read the personal data in it/);
  assert.equal(lockWarning({ lock: { by: 'none' }, kind: 'whole' }), 'warning: this archive is not locked, so whoever has the file can read every login and key of the site in it: the accounts\' password hashes, their second factors\' keys, Forgejo\'s keys and the instance\'s token. Keep the file as safe as a password, or lock it with --recipient or --passphrase');
  assert.equal(lockWarning({ lock: { by: 'none' }, kind: 'scrubbed' }), 'warning: this archive is not locked, so whoever has the file can read the personal data in it: visitors\' data, each form\'s submissions and the consent records, and the names and e-mail addresses of the site\'s people. Keep the file as safe as personal data, or lock it with --recipient or --passphrase');
  assert.equal(lockWarning({ lock: { by: 'key', recipients: [KEY], files: [] }, kind: 'whole' }), null);
  assert.equal(lockWarning({ holds: ['release'], kind: 'release', lock: null }), null, 'the release alone');
});

test('warns of no visitors\' data where the export left it on the server', () => {
  assert.equal(lockWarning({ lock: { by: 'none' }, kind: 'scrubbed', visitorsLeftOnServer: true }), 'warning: this archive is not locked, so whoever has the file can read the personal data in it: the names and e-mail addresses of the site\'s people. Keep the file as safe as personal data, or lock it with --recipient or --passphrase');
  assert.match(lockWarning({ lock: { by: 'passphrase' }, kind: 'scrubbed', visitorsLeftOnServer: true }), /read the personal data in it: the names and e-mail addresses of the site's people\. Give/);
  assert.equal(lockWarning({ lock: { by: 'none' }, kind: 'whole', visitorsLeftOnServer: true }), lockWarning({ lock: { by: 'none' }, kind: 'whole' }));
});

// `konzilo` itself, run in `cwd` with `args`: { status, stdout, stderr }.
const konzilo = (args, cwd = process.cwd()) => spawnSync(process.execPath, [fileURLToPath(new URL('../bin/konzilo.js', import.meta.url)), ...args], { cwd, encoding: 'utf8' });

test('prints its usage for -h or --help, anywhere, the command\'s own after one, and exits 0', () => {
  for (const args of [['--help'], ['-h'], ['--whole', '-h']]) {
    const run = konzilo(args);
    assert.equal(run.status, 0, args.join(' '));
    assert.equal(run.stderr, '');
    assert.match(run.stdout, /^Usage, in a site's folder:\n {2}konzilo export --whole\|--scrubbed <lock>.*\n {2}konzilo import .*\n {2}konzilo first-password <name>/s);
  }
  for (const args of [['export', '--help'], ['export', '--whole', '--unlocked', '-h'], ['export', '--nonsense', '--help']]) {
    const run = konzilo(args);
    assert.equal(run.status, 0, args.join(' '));
    assert.match(run.stdout, /konzilo export --release-only/);
    assert.doesNotMatch(run.stdout, /konzilo import/, 'export\'s own');
  }
  const password = konzilo(['first-password', '--help']);
  assert.equal(password.status, 0);
  assert.match(password.stdout, /konzilo first-password <name>/);
  assert.doesNotMatch(password.stdout, /konzilo export/);
  const run = konzilo(['import', '-h']);
  assert.equal(run.status, 0);
  assert.match(run.stdout, /konzilo import \[--replace\]/);
  assert.doesNotMatch(run.stdout, /konzilo export/);
});

test('names a command or an option it does not know, with a hint, and exits 2, as it does bare', () => {
  const bare = konzilo([]);
  assert.equal(bare.status, 2);
  assert.equal(bare.stdout, '');
  assert.match(bare.stderr, /^Usage, in a site's folder:/);
  for (const [args, said, help] of [
    [['foo'], "konzilo: unknown command 'foo'", 'konzilo --help'],
    [['--x'], "konzilo: unknown option '--x'", 'konzilo --help'],
    [['export', '--whole', '--unlocked', '--x'], "konzilo: unknown option '--x'", 'konzilo export --help'],
    [['import', '--x', 'acme.konzilo'], "konzilo: unknown option '--x'", 'konzilo import --help'],
    [['import'], "konzilo: import takes the archive's file", 'konzilo import --help'],
    [['first-password'], 'konzilo: first-password takes the name of the person, their account in Forgejo', 'konzilo first-password --help'],
    [['export', '--whole', '--unlocked', '--', '-h'], 'konzilo: -h is neither a file ending in .konzilo nor a folder that is there', 'konzilo export --help'],
  ]) {
    const run = konzilo(args);
    assert.equal(run.status, 2, args.join(' '));
    assert.equal(run.stdout, '');
    assert.equal(run.stderr, `${said}\nTry '${help}' for more information.\n`);
  }
});

test('prints the core\'s version for --version, and exits 0', () => {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  for (const args of [['--version'], ['export', '--version']]) {
    const run = konzilo(args);
    assert.equal(run.status, 0, args.join(' '));
    assert.equal(run.stderr, '');
    assert.equal(run.stdout, `${version}\n`);
  }
});

test('says each refusal of a request as GNU says a diagnostic: lowercase after its name, with no full stop at the end', () => {
  for (const args of [
    ['--unlocked'], ['--whole'], ['--whole', '--scrubbed', '--unlocked'], ['--whole', '--passphrase', '--unlocked'], ['--release-only', '--site-only'],
    ['--release-only', '--unlocked'], ['--whole', '--recipient'], ['--whole', '--recipient', 'not-a-key'], ['--whole', '--passphrase=x'],
  ]) {
    assert.throws(() => exportRequest(args), (error) => error instanceof UsageError && /^[a-z-]/.test(error.message) && !error.message.endsWith('.'), args.join(' '));
  }
  for (const args of [[], ['a', 'b'], ['--identity']]) assert.throws(() => importRequest(args), (error) => /^[a-z-]/.test(error.message) && !error.message.endsWith('.'), args.join(' '));
  for (const args of [['anna', 'ebba'], ['not a name']]) assert.throws(() => firstPasswordRequest(args), (error) => /^[a-z"]/.test(error.message) && !error.message.endsWith('.'), args.join(' '));
});

test('refuses in plain words, with no stack, outside a site\'s folder', () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-archive-nowhere-${process.pid}-`));
  try {
    const run = konzilo(['export', '--release-only'], folder);
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /^konzilo: \S+ holds no site: run konzilo export in a site's folder, which holds its package\.json and \.env$/m);
    assert.doesNotMatch(run.stderr, /\.\n$/, 'no full stop at the end');
    assert.doesNotMatch(run.stderr, /^\s+at /m, 'no stack');
    assert.doesNotMatch(run.stderr, /konzilo: konzilo/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

const CONFIG = {
  name: 'acme-copy',
  services: {
    seed: { environment: { KONZILO_SITE: 'acme' } },
    forgejo: { image: 'data.forgejo.org/forgejo/forgejo:17.0.2-rootless@sha256:39362ab93a94c0c9b8b330d2a877ddbb3f02fa8c0cba1b8d686d437b39f36a04' },
    builder: {
      image: 'konzilo-builder:acme',
      environment: {
        KONZILO_SITE_ORIGIN: 'http://localhost:20011',
        KONZILO_ADMIN_ORIGIN: 'http://localhost:20012',
        KONZILO_FORGEJO_ORIGIN: 'http://localhost:20013',
        KONZILO_PREVIEW_ORIGIN: 'http://localhost:20014',
      },
    },
  },
  volumes: { 'forgejo-data': { name: 'acme-copy_forgejo-data' }, state: { name: 'acme-copy_state' } },
  secrets: { 'instance-password': { name: 'acme-copy_instance-password', file: '/sites/acme/local-secrets/instance-password' } },
};

test('reads the project as Compose resolves it, under a project name of its own', () => {
  assert.deepEqual(projectOf(CONFIG), {
    name: 'acme-copy',
    site: 'acme',
    volumes: { 'forgejo-data': 'acme-copy_forgejo-data', state: 'acme-copy_state' },
    images: { core: 'konzilo-builder:acme', forgejo: CONFIG.services.forgejo.image },
    builder: { limit: null, memory: null },
    builds: false,
    forgejo: '17.0.2',
    hosts: ['localhost'],
    local: true,
    instancePassword: '/sites/acme/local-secrets/instance-password',
  });
  const server = structuredClone(CONFIG);
  for (const [name, host] of [['KONZILO_SITE_ORIGIN', 'acme.example'], ['KONZILO_ADMIN_ORIGIN', 'admin.acme.example'], ['KONZILO_FORGEJO_ORIGIN', 'git.acme.example'], ['KONZILO_PREVIEW_ORIGIN', 'preview.acme.example']]) server.services.builder.environment[name] = `https://${host}`;
  assert.deepEqual(projectOf(server).hosts, ['acme.example', 'admin.acme.example', 'git.acme.example', 'preview.acme.example']);
  assert.equal(projectOf(server).local, false);
  // A checkout's Compose file builds the core's image, and a release's names it.
  assert.equal(projectOf({ ...CONFIG, services: { ...CONFIG.services, seed: { ...CONFIG.services.seed, build: { context: '/checkout' } } } }).builds, true);
  // What a site's own Compose file gives its builder, which an update's trial gets too.
  const given = { ...CONFIG.services.builder, mem_limit: '6442450944', environment: { ...CONFIG.services.builder.environment, KONZILO_COMMAND_TIME_LIMIT: '20m' } };
  assert.deepEqual(projectOf({ ...CONFIG, services: { ...CONFIG.services, builder: given } }).builder, { limit: '20m', memory: '6442450944' });
  assert.throws(() => projectOf({ name: 'x', services: {} }), { name: 'ProjectRefusal', message: /not a Konzilo site/ });
});

// Every Compose command of the site runs with the release's Compose file, the site's folder and its
// settings (src/site-compose.js); on a server, the site's folder holds a `server.env` beside its
// `.env`, which Compose reads after it, with the release's server overlay, so that each command
// runs the project as the server's own does, and a folder without one is a local copy's, here one of
// a person whose files the image's own user reads (tests/person-up.test.js has the others).
test('runs Compose with the release\'s file and the site\'s settings, a server\'s after the site\'s .env, and the release\'s pins last', () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-compose-environment-${process.pid}-`));
  try {
    const shell = { PATH: '/usr/bin', HOME: '/home/site', KONZILO_CORE: '/release/core' };
    const named = (files) => ({ ...shell, KONZILO_SITE_DIR: folder, COMPOSE_FILE: `/release/core/compose/compose.yaml${files.includes('server.env') ? ':/release/core/compose/server.yaml' : ''}`, COMPOSE_ENV_FILES: `${files},/release/core/versions.env` });
    writeFileSync(join(folder, '.env'), 'KONZILO_SITE=acme\n');
    assert.deepEqual(composeEnvironment(folder, shell, { person: { platform: 'darwin', uid: 501, gid: 20 } }), named('.env'), 'a local copy\'s');
    writeFileSync(join(folder, 'server.env'), 'KONZILO_PUBLIC_HOST=acme.example\n');
    assert.deepEqual(composeEnvironment(folder, shell), named('.env,server.env'));
    assert.deepEqual(composeEnvironment(folder, { ...shell, COMPOSE_ENV_FILES: '.env,other.env' }), { ...named('.env,other.env'), COMPOSE_FILE: '/release/core/compose/compose.yaml:/release/core/compose/server.yaml' }, 'the files the environment names, on a server');
    rmSync(join(folder, '.env'));
    assert.deepEqual(composeEnvironment(folder, shell), named('server.env'));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

const manifest = (more = {}) => ({ format: 1, kind: 'whole', holds: ['site', 'release'], visitorsLeftOnServer: false, site: 'acme', made: '2026-12-08T09:38:05Z', core: '0.32.0', forgejo: '17.0.2', hosts: ['localhost'], parts: [], ...more });
const local = projectOf(CONFIG);
const server = { ...local, hosts: ['acme.example'], local: false };

test('refuses, before anything changes, what an import cannot take', () => {
  assert.equal(refusalOf(manifest(), local, { bundled: true }), null);
  assert.match(refusalOf(manifest({ kind: 'release', holds: ['release'] }), local, { bundled: false }), /release in use alone.* cannot be imported/);
  assert.equal(refusalOf(manifest({ site: 'harbour' }), local, { bundled: true }), null, 'a site renamed on the move, told by its commit');
  assert.match(refusalOf(manifest(), local, { bundled: false }), /lacks the commit/);
  assert.match(refusalOf(manifest({ site: 'other' }), local, { bundled: false }), /lacks the commit/, 'another site, whatever its name');
  assert.equal(refusalOf(manifest(), server, { bundled: false, changed: ['.env', 'package.json'] }), 'this folder\'s site repository is not the one the archive was made of. The archive\'s files would take the place of this folder\'s, which konzilo new-site made, but these have been changed by hand since: .env, package.json. Nothing is changed. Set those changes aside by git stash, which git stash pop brings back, and run it again');
  assert.match(refusalOf(manifest(), server, { bundled: true }), /whole archive is of a local copy.* Export the local copy scrubbed/);
  assert.equal(refusalOf(manifest({ hosts: [] }), server, { bundled: true }), null, 'an archive that names no host is no local copy\'s');
  assert.equal(refusalOf(manifest({ hosts: ['acme.example'] }), server, { bundled: true }), null, 'a live site\'s whole archive');
  assert.equal(refusalOf(manifest({ hosts: ['acme.example'] }), local, { bundled: true }), null, 'a live site brought to a local copy');
  assert.equal(refusalOf(manifest({ kind: 'scrubbed' }), server, { bundled: true }), null, 'a local copy scrubbed, on a server');
});

test('the instruction says what each part is, how to run and check the site, and what it leaves out', () => {
  const text = instructionOf(manifest());
  for (const said of ['site.bundle', 'forgejo/forgejo.db', 'forgejo/lfs/<ID>', 'forgejo/keys/', 'state/', 'service/service.sqlite', 'release/', 'mkdir acme-archive && tar -x -f acme.konzilo -C acme-archive', 'git clone acme-archive/site.bundle acme', '`konzilo import <this archive>`', '`konzilo up`', 'Konzilo 0.32.0', 'of the major 0.32', 'engines.konzilo', 'sign in', 'Send a form', 'static web host', 'a form says that it was not sent', 'What it leaves out', 'https://registry.npmjs.org/', 'belongs to whoever runs this machine', 'age --decrypt --identity', '--identity <file>', 'type the passphrase when it asks', '`sha256sum <part>` on Linux, or `shasum -a 256 <part>` on macOS', '- `forgejo/avatars/` and `forgejo/repo-avatars/`: ']) {
    assert.ok(text.includes(said), said);
  }
  assert.doesNotMatch(text, /^tar -x -f \S+$/m, 'unpacked into a folder of its own');
  assert.doesNotMatch(text, /git clone --branch|KONZILO_CORE=|npm install|npx konzilo/, 'no checkout of the core, and nothing of it installed in the site');
  const alone = instructionOf(manifest({ kind: 'release', holds: ['release'] }));
  assert.match(alone, /cannot be imported/);
  assert.ok(!alone.includes('site.bundle'));
  assert.ok(alone.includes('release/pages/'));
});

test('the instruction of a scrubbed archive says how people get in, and what an Admin enters again', () => {
  const text = instructionOf(manifest({ kind: 'scrubbed' }));
  for (const said of ['holds no password', '`konzilo first-password <name>`', 'choose their own password', 'sets up a second factor', 'a link', 'local copy', 'local-secrets/account-password', '`konzilo code <name>`', '*Mail*', '*Sources*']) {
    assert.ok(text.includes(said), said);
  }
  assert.doesNotMatch(text, /npx konzilo|docker compose /, 'a site\'s folder holds neither Konzilo\'s package nor a Compose file of its own');
  assert.ok(text.includes(`On a local copy, at ${LOCAL_NAMES}, `), 'the local names, as the core knows them');
  assert.ok(!text.includes('forgejo/keys/'), 'no keys');
  for (const one of [text, instructionOf(manifest()), instructionOf(manifest({ kind: 'release', holds: ['release'] }))]) {
    const prose = one.replace(/```[^]*?```/g, '').replace(/`[^`]*`/g, '').replace(/\[[^\]]*\]\([^)]*\)/g, '').replace(/<https?:\/\/[^>]*>/g, '');
    assert.doesNotMatch(prose, /https?:\/\//, 'every address in prose a Markdown link');
  }
  assert.ok(text.includes('[age](https://age-encryption.org/)'));
  assert.ok(!instructionOf(manifest()).includes('first-password'), 'a whole archive\'s people sign in as before');
});

test('the instruction of an archive that left visitors\' data on the server says so, and that changes go back to live as code', () => {
  for (const kind of ['whole', 'scrubbed']) {
    const text = instructionOf(manifest({ kind, visitorsLeftOnServer: true }));
    for (const said of ['Visitors\' data, each form\'s submissions and the consent records: the export left it on the server', '*Submissions*', '*Consent records*', 'as code, through the site repository, never as an archive']) assert.ok(text.includes(said), `${kind}: ${said}`);
  }
  assert.ok(!instructionOf(manifest()).includes('on the server'), 'an archive that holds them says nothing of it');
});

test('the instruction says what the service\'s data holds, true of each kind of archive, with visitors\' data or without', () => {
  const service = (more) => instructionOf(manifest(more)).split('\n').find((line) => line.startsWith('- `service/service.sqlite`: '));
  const kept = ['each form\'s recipients and retention', 'the consent revisions', 'the days\' counts of records not stored', 'the incoming feeds', 'who pushed each save', 'the policy\'s counts'];
  for (const kind of ['whole', 'scrubbed']) {
    for (const visitorsLeftOnServer of [false, true]) {
      const said = service({ kind, visitorsLeftOnServer });
      const of = `${kind}${visitorsLeftOnServer ? ', visitors\' data left on the server' : ''}`;
      for (const one of kept) assert.ok(said.includes(one), `${of}: ${one}`);
      assert.equal(said.includes('each form\'s submissions'), !visitorsLeftOnServer, `${of}: the submissions`);
      assert.equal(said.includes('the consent records'), !visitorsLeftOnServer, `${of}: the consent records`);
      assert.equal(said.includes('Visitors\' data is not in it: the export left it on the server.'), visitorsLeftOnServer, of);
      assert.equal(said.includes('the share links'), kind === 'whole', `${of}: the share links, which a scrub empties`);
      assert.equal(said.includes('the mail server\'s password among them'), kind === 'whole', `${of}: the mail password`);
      assert.equal(said.includes('the data sources\' settings that are not secret'), kind === 'scrubbed', `${of}: the data sources' secret settings`);
    }
  }
});

test('a new site keeps an archive written in its folder out of its repository', () => {
  const ignored = readFileSync(new URL('../site-template/files/gitignore', import.meta.url), 'utf8').split('\n');
  assert.ok(ignored.includes('*.konzilo'));
  assert.ok(ignored.includes('*.konzilo.age'));
});

// A server's settings name its hosts, its mail server and its first Admin, and are kept beside the
// site repository's `.env` on the server alone (ADR 0002).
test('a new site keeps a server\'s settings file out of its repository', () => {
  const ignored = readFileSync(new URL('../site-template/files/gitignore', import.meta.url), 'utf8').split('\n');
  assert.ok(ignored.includes('/server.env'));
});

// A terminal as askPassphrase() reads one, whose person types each of `lines` once asked, a line
// given as a list of chunks arriving one after another.
function terminal(lines) {
  const input = new PassThrough();
  const output = new PassThrough();
  const modes = [];
  input.setRawMode = (raw) => modes.push(raw);
  let said = '';
  output.on('data', (chunk) => {
    said += chunk;
    if (said.endsWith(': ')) for (const chunk of [lines.shift()].flat()) input.write(chunk);
  });
  return { input, output, modes, said: () => said, closed: false, close() { this.closed = true; } };
}

test('asks for a passphrase at the terminal, unseen, twice where it locks, and refuses two that differ or none', async () => {
  let typed = terminal(['harbour lanterx\u007fn\r', 'harbour lantern\r']);
  assert.equal(await askPassphrase({ confirm: true, terminal: typed }), 'harbour lantern');
  assert.match(typed.said(), /^Passphrase to lock the archive by: \nThe same passphrase again: \n$/, 'nothing typed is shown');
  assert.deepEqual(typed.modes, [true, false, true, false], 'raw, so that no key is echoed, and back');
  assert.ok(typed.closed);
  typed = terminal(['harbour\r']);
  assert.equal(await askPassphrase({ terminal: typed }), 'harbour', 'asked once where it opens');
  await assert.rejects(askPassphrase({ confirm: true, terminal: terminal(['harbour\r', 'harbor\r']) }), { name: 'PassphraseRefusal', message: /differ/ });
  await assert.rejects(askPassphrase({ confirm: true, terminal: terminal(['\r']) }), /empty passphrase locks nothing/);
  await assert.rejects(askPassphrase({ terminal: terminal(['harb\u0003']) }), (error) => error.interrupted === true);
  await assert.rejects(askPassphrase({ none: 'No terminal here.', terminal: null }), /No terminal here/);
});

test('leaves out every key that sends an escape sequence, an arrow key\'s or a function key\'s, even split between reads', async () => {
  assert.equal(await askPassphrase({ terminal: terminal(['harbour\u001b[D \u001b[1;5Clantern\u001bOB\u001b[15~\r']) }), 'harbour lantern');
  assert.equal(await askPassphrase({ terminal: terminal([['harbour\u001b', '[', 'A lan', 'tern\u001bO', 'P\r']]) }), 'harbour lantern');
});

test('reads a character typed in more than one byte whole, even split between reads', async () => {
  const typed = Buffer.from('hamnens lykta åäö\r');
  const at = typed.indexOf(0xc3) + 1;
  assert.equal(await askPassphrase({ terminal: terminal([[typed.subarray(0, at), typed.subarray(at)]]) }), 'hamnens lykta åäö');
});

test('reads the lock an export asks for, and what opens an archive at an import', async () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-archive-command-${process.pid}-`));
  try {
    const keys = await makeKeyPair();
    const asked = [];
    const ask = async (question) => {
      asked.push(question);
      return 'harbour lantern';
    };
    writeFileSync(join(folder, 'backups.txt'), `# the backups\n${keys.publicKey}\n`);
    assert.deepEqual(await lockFor({ by: 'key', recipients: [KEY], files: [join(folder, 'backups.txt')] }, { ask }), { recipients: [KEY, keys.publicKey] });
    assert.equal(await lockFor({ by: 'none' }, { ask }), null);
    assert.deepEqual(await lockFor({ by: 'passphrase' }, { ask }), { passphrase: 'harbour lantern' });
    assert.equal(asked[0].confirm, true, 'asked twice');
    await assert.rejects(lockFor({ by: 'key', recipients: [], files: [join(folder, 'missing.txt')] }), /missing\.txt cannot be read: there is no such file/);

    const plain = join(folder, 'plain.konzilo');
    writeFileSync(plain, 'konzilo-archive.json');
    assert.equal(await unlockFor(plain, [], { ask }), undefined);
    const byKey = join(folder, 'key.konzilo.age');
    writeFileSync(byKey, `age-encryption.org/v1\n-> X25519 abc\ndef\n--- ghi\n`);
    writeFileSync(join(folder, 'key.txt'), `# public key: ${keys.publicKey}\n${keys.secretKey}\n`);
    assert.deepEqual(await unlockFor(byKey, [join(folder, 'key.txt')], { ask }), { identities: [keys.secretKey] });
    await assert.rejects(unlockFor(byKey, [], { ask }), { code: 'locked', message: /--identity/ });
    const byPassphrase = join(folder, 'passphrase.konzilo.age');
    writeFileSync(byPassphrase, `age-encryption.org/v1\n-> scrypt abc 18\ndef\n--- ghi\n`);
    assert.deepEqual(await unlockFor(byPassphrase, [], { ask }), { passphrase: 'harbour lantern' });
    assert.notEqual(asked.at(-1).confirm, true, 'asked once');
    await assert.rejects(unlockFor(join(folder, 'missing.konzilo'), [], { ask }), /cannot be read: there is no such file/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('hides what is typed before it asks, so that a passphrase typed or pasted at once is never shown', async () => {
  const typed = terminal(['harbour lantern\r', 'harbour lantern\r']);
  const write = typed.output.write.bind(typed.output);
  const hidden = [];
  typed.output.write = (text) => {
    if (text.endsWith(': ')) hidden.push(typed.modes.at(-1) ?? false);
    return write(text);
  };
  assert.equal(await askPassphrase({ confirm: true, terminal: typed }), 'harbour lantern');
  assert.deepEqual(hidden, [true, true]);
});

// `script`, which gives a command a terminal of its own, where this machine has it.
const script = spawnSync('sh', ['-c', 'command -v script'], { encoding: 'utf8' }).status === 0;

test('reads the passphrase from the terminal itself, with its input piped elsewhere', { skip: !script && 'script is not installed' }, async () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-archive-terminal-${process.pid}-`));
  const asker = join(folder, 'ask.mjs');
  writeFileSync(asker, `import { askPassphrase } from ${JSON.stringify(new URL('../src/archive/passphrase.js', import.meta.url).href)};
process.stdout.write('[' + await askPassphrase({ confirm: true, none: 'none' }) + ']');
`);
  const run = `node ${asker} < /dev/null`;
  // `script` reads a pipe, which `cat` hands it, and not the socket Node's own pipe is on macOS.
  const command = process.platform === 'darwin' ? `cat | script -q /dev/null sh -c '${run}'` : `cat | script -q -e -c '${run}' /dev/null`;
  const said = await new Promise((resolve, reject) => {
    const child = spawn('sh', ['-c', command], { stdio: ['pipe', 'pipe', 'pipe'] });
    let text = '';
    let asked = 0;
    child.stdout.on('data', (chunk) => {
      text += chunk;
      const now = text.split(': ').length - 1;
      if (now > asked) {
        asked = now;
        child.stdin.write('harbour lantern\r');
        if (asked === 2) child.stdin.end();
      }
    });
    child.on('error', reject);
    child.on('close', () => resolve(text));
  }).finally(() => rmSync(folder, { recursive: true, force: true }));
  assert.match(said, /\[harbour lantern\]/);
  assert.doesNotMatch(said.replace('[harbour lantern]', ''), /harbour/, 'nothing typed is shown');
});
