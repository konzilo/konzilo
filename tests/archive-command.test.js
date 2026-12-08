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

import { exportRequest, firstPasswordRequest, importRequest, lockFor, lockWarning, unlockFor, usageOf, UsageError } from '../src/archive/command.js';
import { projectOf } from '../src/archive/compose-project.js';
import { refusalOf } from '../src/archive/import.js';
import { instructionOf } from '../src/archive/instruction.js';
import { makeKeyPair } from '../src/archive/lock.js';
import { askPassphrase } from '../src/archive/passphrase.js';

const KEY = 'age1qyqszqgpqyqszqgpqyqszqgpqyqszqgpqyqszqgpqyqszqgpqyqs3290gq';

test('an archive of the site names its kind and its lock, and the release alone neither', () => {
  assert.deepEqual(exportRequest(['--whole', '--unlocked']), { holds: ['site', 'release'], kind: 'whole', visitorsLeftOnServer: false, lock: { by: 'none' }, file: undefined });
  assert.deepEqual(exportRequest(['--whole', '--unlocked', '--site-only', 'backups/']), { holds: ['site'], kind: 'whole', visitorsLeftOnServer: false, lock: { by: 'none' }, file: 'backups/' });
  assert.deepEqual(exportRequest(['--whole', '--recipient', KEY]), { holds: ['site', 'release'], kind: 'whole', visitorsLeftOnServer: false, lock: { by: 'key', recipients: [KEY], files: [] }, file: undefined });
  assert.deepEqual(exportRequest(['--whole', `--recipient=${KEY}`, '--recipients-file', 'backups.txt']), { holds: ['site', 'release'], kind: 'whole', visitorsLeftOnServer: false, lock: { by: 'key', recipients: [KEY], files: ['backups.txt'] }, file: undefined });
  assert.deepEqual(exportRequest(['--whole', '--passphrase', 'here/']), { holds: ['site', 'release'], kind: 'whole', visitorsLeftOnServer: false, lock: { by: 'passphrase' }, file: 'here/' });
  assert.deepEqual(exportRequest(['--release-only', 'pages.konzilo']), { holds: ['release'], kind: 'release', lock: null, file: 'pages.konzilo' });
  assert.throws(() => exportRequest(['--unlocked']), (error) => error instanceof UsageError && /--whole/.test(error.message));
  assert.throws(() => exportRequest(['--release-only', '--unlocked']), /neither whole nor locked/);
  assert.throws(() => exportRequest(['--release-only', '--recipient', KEY]), /neither whole nor locked/);
  assert.throws(() => exportRequest(['--release-only', '--site-only']), /not both/);
  assert.throws(() => exportRequest(['--whole', '--unlocked', '--encrypt']), { name: 'UsageError', message: "unknown option '--encrypt'" });
  assert.throws(() => exportRequest(['--whole', '--unlocked', 'a.konzilo', 'b.konzilo']), /export takes one file or folder, and was given 2: a\.konzilo, b\.konzilo/);
  assert.deepEqual(importRequest(['acme.konzilo']), { file: 'acme.konzilo', replace: false, identities: [] });
  assert.deepEqual(importRequest(['--replace', '--identity', 'key.txt', 'acme.konzilo.age']), { file: 'acme.konzilo.age', replace: true, identities: ['key.txt'] });
  assert.throws(() => importRequest([]), /archive's file/);
  assert.throws(() => importRequest(['--identity']), /--identity takes the file/);
});

test('a scrubbed archive is asked for as a whole one is, with its lock, and never beside it', () => {
  assert.deepEqual(exportRequest(['--scrubbed', '--unlocked']), { holds: ['site', 'release'], kind: 'scrubbed', visitorsLeftOnServer: false, lock: { by: 'none' }, file: undefined });
  assert.deepEqual(exportRequest(['--scrubbed', '--recipient', KEY, '--site-only']), { holds: ['site'], kind: 'scrubbed', visitorsLeftOnServer: false, lock: { by: 'key', recipients: [KEY], files: [] }, file: undefined });
  assert.deepEqual(exportRequest(['--scrubbed', '--passphrase']), { holds: ['site', 'release'], kind: 'scrubbed', visitorsLeftOnServer: false, lock: { by: 'passphrase' }, file: undefined });
  assert.throws(() => exportRequest(['--scrubbed']), /--recipient <public key>.*--passphrase.*--unlocked/s);
  assert.throws(() => exportRequest(['--whole', '--scrubbed', '--unlocked']), (error) => error instanceof UsageError && /--whole or --scrubbed, not both/.test(error.message));
  assert.throws(() => exportRequest(['--unlocked']), /--whole, which keeps every secret, or --scrubbed, which keeps none/);
  assert.throws(() => exportRequest(['--release-only', '--scrubbed']), /neither whole nor locked/);
});

test('leaves visitors\' submissions and consent records on the server by a choice of its own, never by default, and only where the site is held', () => {
  assert.deepEqual(exportRequest(['--whole', '--unlocked', '--no-visitor-data']), { holds: ['site', 'release'], kind: 'whole', visitorsLeftOnServer: true, lock: { by: 'none' }, file: undefined });
  assert.deepEqual(exportRequest(['--scrubbed', '--recipient', KEY, '--site-only', '--no-visitor-data']), { holds: ['site'], kind: 'scrubbed', visitorsLeftOnServer: true, lock: { by: 'key', recipients: [KEY], files: [] }, file: undefined });
  assert.equal(exportRequest(['--scrubbed', '--unlocked']).visitorsLeftOnServer, false);
  assert.throws(() => exportRequest(['--release-only', '--no-visitor-data']), (error) => error instanceof UsageError && /The release alone holds only what visitors see.*leave out --no-visitor-data/.test(error.message));
  assert.match(usageOf('export'), /--no-visitor-data/);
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
  assert.throws(() => importRequest(['--passphrase=harbour', 'acme.konzilo.age']), (error) => /never given on the command line/.test(error.message) && !error.message.includes('harbour'));
  assert.throws(() => importRequest(['--passphrase', 'acme.konzilo.age']), /asks for the passphrase itself/);
});

test('warns of what a passphrase opens, and of what lies open in an unlocked archive of each kind, as a command line warns', () => {
  assert.equal(lockWarning({ by: 'passphrase' }, 'whole'), 'warning: whoever has the passphrase can open this archive and read every login and key of the site in it: the accounts\' password hashes, their second factors\' keys, Forgejo\'s keys and the instance\'s token. Give the passphrase only to whoever is to open the archive, and never send it with the file.');
  assert.match(lockWarning({ by: 'passphrase' }, 'scrubbed'), /^warning: whoever has the passphrase can open this archive and read the personal data in it/);
  assert.equal(lockWarning({ by: 'none' }, 'whole'), 'warning: this archive is not locked, so whoever has the file can read every login and key of the site in it: the accounts\' password hashes, their second factors\' keys, Forgejo\'s keys and the instance\'s token. Keep the file as safe as a password, or lock it with --recipient or --passphrase.');
  assert.equal(lockWarning({ by: 'none' }, 'scrubbed'), 'warning: this archive is not locked, so whoever has the file can read the personal data in it: visitors\' submissions and consent records, and the names and e-mail addresses of the site\'s people. Keep the file as safe as personal data, or lock it with --recipient or --passphrase.');
  assert.equal(lockWarning({ by: 'key', recipients: [KEY], files: [] }, 'whole'), null);
});

test('warns of no visitors\' data where the export left it on the server', () => {
  assert.equal(lockWarning({ by: 'none' }, 'scrubbed', { visitorsLeftOnServer: true }), 'warning: this archive is not locked, so whoever has the file can read the personal data in it: the names and e-mail addresses of the site\'s people. Keep the file as safe as personal data, or lock it with --recipient or --passphrase.');
  assert.match(lockWarning({ by: 'passphrase' }, 'scrubbed', { visitorsLeftOnServer: true }), /read the personal data in it: the names and e-mail addresses of the site's people\. Give/);
  assert.equal(lockWarning({ by: 'none' }, 'whole', { visitorsLeftOnServer: true }), lockWarning({ by: 'none' }, 'whole'));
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
  for (const [args, said] of [
    [['foo'], "konzilo: unknown command 'foo'"],
    [['--x'], "konzilo: unknown option '--x'"],
    [['export', '--whole', '--unlocked', '--x'], "konzilo: unknown option '--x'"],
    [['import', '--x', 'acme.konzilo'], "konzilo: unknown option '--x'"],
    [['import'], "konzilo: import takes the archive's file."],
  ]) {
    const run = konzilo(args);
    assert.equal(run.status, 2, args.join(' '));
    assert.equal(run.stdout, '');
    assert.equal(run.stderr, `${said}\nTry 'konzilo --help' for more information.\n`);
  }
});

test('refuses in plain words, with no stack, outside a site\'s folder', () => {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-archive-nowhere-'));
  try {
    const run = konzilo(['export', '--release-only'], folder);
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /^konzilo: (?:This folder's Compose project cannot be read|Docker is not installed here)/);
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
    forgejo: '17.0.2',
    hosts: ['localhost'],
    local: true,
    instancePassword: '/sites/acme/local-secrets/instance-password',
  });
  const server = structuredClone(CONFIG);
  for (const [name, host] of [['KONZILO_SITE_ORIGIN', 'acme.example'], ['KONZILO_ADMIN_ORIGIN', 'admin.acme.example'], ['KONZILO_FORGEJO_ORIGIN', 'git.acme.example'], ['KONZILO_PREVIEW_ORIGIN', 'preview.acme.example']]) server.services.builder.environment[name] = `https://${host}`;
  assert.deepEqual(projectOf(server).hosts, ['acme.example', 'admin.acme.example', 'git.acme.example', 'preview.acme.example']);
  assert.equal(projectOf(server).local, false);
  assert.throws(() => projectOf({ name: 'x', services: {} }), { name: 'ProjectRefusal', message: /not a Konzilo site/ });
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
  assert.match(refusalOf(manifest(), server, { bundled: true }), /whole archive is of a local copy.* Export the local copy scrubbed/);
  assert.equal(refusalOf(manifest({ hosts: [] }), server, { bundled: true }), null, 'an archive that names no host is no local copy\'s');
  assert.equal(refusalOf(manifest({ hosts: ['acme.example'] }), server, { bundled: true }), null, 'a live site\'s whole archive');
  assert.equal(refusalOf(manifest({ hosts: ['acme.example'] }), local, { bundled: true }), null, 'a live site brought to a local copy');
  assert.equal(refusalOf(manifest({ kind: 'scrubbed' }), server, { bundled: true }), null, 'a local copy scrubbed, on a server');
});

test('the instruction says what each part is, how to run and check the site, and what it leaves out', () => {
  const text = instructionOf(manifest());
  for (const said of ['site.bundle', 'forgejo/forgejo.db', 'forgejo/lfs/<ID>', 'forgejo/keys/', 'state/', 'service/service.sqlite', 'release/', 'git clone site.bundle acme', 'git clone --branch v0.32.0 https://github.com/konzilo/konzilo.git', 'npx konzilo import', 'docker compose up --wait', 'sign in', 'Send a form', 'static web host', 'a form says that it was not sent', 'What it leaves out', 'https://registry.npmjs.org/', 'belongs to whoever runs this machine', 'age --decrypt --identity', '--identity <file>', 'type the passphrase when it asks', '`sha256sum <part>` on Linux, or `shasum -a 256 <part>` on macOS', '- `forgejo/avatars/` and `forgejo/repo-avatars/`: ']) {
    assert.ok(text.includes(said), said);
  }
  const alone = instructionOf(manifest({ kind: 'release', holds: ['release'] }));
  assert.match(alone, /cannot be imported/);
  assert.ok(!alone.includes('site.bundle'));
  assert.ok(alone.includes('release/pages/'));
});

test('the instruction of a scrubbed archive says how people get in, and what an Admin enters again', () => {
  const text = instructionOf(manifest({ kind: 'scrubbed' }));
  for (const said of ['holds no password', 'npx konzilo first-password <name>', 'choose their own password', 'sets up a second factor', 'a link', 'local copy', 'local-secrets/account-password', 'docker compose run --rm code <name>', '*Mail*', '*Sources*']) {
    assert.ok(text.includes(said), said);
  }
  assert.ok(!text.includes('forgejo/keys/'), 'no keys');
  assert.ok(!instructionOf(manifest()).includes('first-password'), 'a whole archive\'s people sign in as before');
});

test('the instruction of an archive that left visitors\' data on the server says so, and that changes go back to live as code', () => {
  for (const kind of ['whole', 'scrubbed']) {
    const text = instructionOf(manifest({ kind, visitorsLeftOnServer: true }));
    for (const said of ['left visitors\' submissions and consent records on the server', '*Submissions*', '*Consent records*', 'as code, through the site repository, never as an archive']) assert.ok(text.includes(said), `${kind}: ${said}`);
    assert.ok(!/`service\/service\.sqlite`: [^\n]*the forms' submissions/.test(text), `${kind}: the service's data without the submissions`);
  }
  assert.ok(!instructionOf(manifest()).includes('on the server'), 'an archive that holds them says nothing of it');
});

test('a new site keeps an archive written in its folder out of its repository', () => {
  const ignored = readFileSync(new URL('../site-template/files/.gitignore', import.meta.url), 'utf8').split('\n');
  assert.ok(ignored.includes('*.konzilo'));
  assert.ok(ignored.includes('*.konzilo.age'));
});

// A terminal as askPassphrase() reads one, whose person types each of `lines` once asked.
function terminal(lines) {
  const input = new PassThrough();
  const output = new PassThrough();
  const modes = [];
  input.setRawMode = (raw) => modes.push(raw);
  let said = '';
  output.on('data', (chunk) => {
    said += chunk;
    if (said.endsWith(': ')) input.write(lines.shift());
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

test('reads the lock an export asks for, and what opens an archive at an import', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-archive-command-'));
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

// `script`, which gives a command a terminal of its own, where this machine has it.
const script = spawnSync('sh', ['-c', 'command -v script'], { encoding: 'utf8' }).status === 0;

test('reads the passphrase from the terminal itself, with its input piped elsewhere', { skip: !script && 'script is not installed' }, async () => {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-archive-terminal-'));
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
