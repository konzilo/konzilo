// What `konzilo export` and `konzilo import` are asked, and what they see of a site's Compose
// project: an archive of the site only with its kind and its lock named, the release alone with
// neither; the project's volumes, images, Forgejo's version and hosts as Compose resolves them; and
// an import refused, before it changes anything, for the release alone, another site, a folder
// without the archive's commit, and a whole archive of a local copy on a host that is not one.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';

import { exportRequest, firstPasswordRequest, importRequest, lockFor, lockWarning, unlockFor, UsageError } from '../src/archive/command.js';
import { projectOf } from '../src/archive/compose-project.js';
import { refusalOf } from '../src/archive/import.js';
import { instructionOf } from '../src/archive/instruction.js';
import { makeKeyPair } from '../src/archive/lock.js';
import { askPassphrase } from '../src/archive/passphrase.js';

const KEY = 'age1qyqszqgpqyqszqgpqyqszqgpqyqszqgpqyqszqgpqyqszqgpqyqs3290gq';

test('an archive of the site names its kind and its lock, and the release alone neither', () => {
  assert.deepEqual(exportRequest(['--whole', '--unlocked']), { holds: ['site', 'release'], kind: 'whole', lock: { by: 'none' }, file: undefined });
  assert.deepEqual(exportRequest(['--whole', '--unlocked', '--site-only', 'backups/']), { holds: ['site'], kind: 'whole', lock: { by: 'none' }, file: 'backups/' });
  assert.deepEqual(exportRequest(['--whole', '--recipient', KEY]), { holds: ['site', 'release'], kind: 'whole', lock: { by: 'key', recipients: [KEY], files: [] }, file: undefined });
  assert.deepEqual(exportRequest(['--whole', `--recipient=${KEY}`, '--recipients-file', 'backups.txt']), { holds: ['site', 'release'], kind: 'whole', lock: { by: 'key', recipients: [KEY], files: ['backups.txt'] }, file: undefined });
  assert.deepEqual(exportRequest(['--whole', '--passphrase', 'here/']), { holds: ['site', 'release'], kind: 'whole', lock: { by: 'passphrase' }, file: 'here/' });
  assert.deepEqual(exportRequest(['--release-only', 'pages.konzilo']), { holds: ['release'], kind: 'release', lock: null, file: 'pages.konzilo' });
  assert.throws(() => exportRequest(['--unlocked']), (error) => error instanceof UsageError && /--whole/.test(error.message));
  assert.throws(() => exportRequest(['--release-only', '--unlocked']), /neither whole nor locked/);
  assert.throws(() => exportRequest(['--release-only', '--recipient', KEY]), /neither whole nor locked/);
  assert.throws(() => exportRequest(['--release-only', '--site-only']), /not both/);
  assert.throws(() => exportRequest(['--whole', '--unlocked', '--encrypt']), /does not know --encrypt/);
  assert.deepEqual(importRequest(['acme.konzilo']), { file: 'acme.konzilo', replace: false, identities: [] });
  assert.deepEqual(importRequest(['--replace', '--identity', 'key.txt', 'acme.konzilo.age']), { file: 'acme.konzilo.age', replace: true, identities: ['key.txt'] });
  assert.throws(() => importRequest([]), /archive's file/);
  assert.throws(() => importRequest(['--identity']), /--identity takes the file/);
});

test('a scrubbed archive is asked for as a whole one is, with its lock, and never beside it', () => {
  assert.deepEqual(exportRequest(['--scrubbed', '--unlocked']), { holds: ['site', 'release'], kind: 'scrubbed', lock: { by: 'none' }, file: undefined });
  assert.deepEqual(exportRequest(['--scrubbed', '--recipient', KEY, '--site-only']), { holds: ['site'], kind: 'scrubbed', lock: { by: 'key', recipients: [KEY], files: [] }, file: undefined });
  assert.deepEqual(exportRequest(['--scrubbed', '--passphrase']), { holds: ['site', 'release'], kind: 'scrubbed', lock: { by: 'passphrase' }, file: undefined });
  assert.throws(() => exportRequest(['--scrubbed']), /--recipient <public key>.*--passphrase.*--unlocked/s);
  assert.throws(() => exportRequest(['--whole', '--scrubbed', '--unlocked']), (error) => error instanceof UsageError && /--whole or --scrubbed, not both/.test(error.message));
  assert.throws(() => exportRequest(['--unlocked']), /--whole, which keeps every secret, or --scrubbed, which keeps none/);
  assert.throws(() => exportRequest(['--release-only', '--scrubbed']), /neither whole nor locked/);
});

test('gives one person a first password, by their name alone', () => {
  assert.deepEqual(firstPasswordRequest(['anna']), { name: 'anna' });
  assert.throws(() => firstPasswordRequest([]), (error) => error instanceof UsageError && /the name of the person/.test(error.message));
  assert.throws(() => firstPasswordRequest(['anna', 'ebba']), /one person at a time/);
  assert.throws(() => firstPasswordRequest(['--password', 'x', 'anna']), /does not know --password/);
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

test('warns of what a passphrase opens, and of what lies open in an unlocked archive of each kind', () => {
  assert.match(lockWarning({ by: 'passphrase' }, 'whole'), /Whoever has the passphrase opens everything in the archive/);
  assert.match(lockWarning({ by: 'none' }, 'whole'), /not locked.*every login and key/);
  assert.match(lockWarning({ by: 'none' }, 'scrubbed'), /not locked.*holds no login or key.*visitors' submissions and consent records.*people's names and e-mail addresses/);
  assert.equal(lockWarning({ by: 'key', recipients: [KEY], files: [] }, 'whole'), null);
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
  assert.throws(() => projectOf({ name: 'x', services: {} }), /not a Konzilo site/);
});

const manifest = (more = {}) => ({ format: 1, kind: 'whole', holds: ['site', 'release'], visitorsLeftOnServer: false, site: 'acme', made: '2026-12-08T09:38:05Z', core: '0.32.0', forgejo: '17.0.2', hosts: ['localhost'], parts: [], ...more });
const local = projectOf(CONFIG);
const server = { ...local, hosts: ['acme.example'], local: false };

test('refuses, before anything changes, what an import cannot take', () => {
  assert.equal(refusalOf(manifest(), local, { bundled: true }), null);
  assert.match(refusalOf(manifest({ kind: 'release', holds: ['release'] }), local, { bundled: false }), /release in use alone.* cannot be imported/);
  assert.match(refusalOf(manifest({ site: 'other' }), local, { bundled: true }), /of the site other, and this folder is the site acme's/);
  assert.match(refusalOf(manifest(), local, { bundled: false }), /lacks the commit/);
  assert.match(refusalOf(manifest(), server, { bundled: true }), /whole archive is of a local copy.* Export the local copy scrubbed/);
  assert.equal(refusalOf(manifest({ hosts: ['acme.example'] }), server, { bundled: true }), null, 'a live site\'s whole archive');
  assert.equal(refusalOf(manifest({ hosts: ['acme.example'] }), local, { bundled: true }), null, 'a live site brought to a local copy');
  assert.equal(refusalOf(manifest({ kind: 'scrubbed' }), server, { bundled: true }), null, 'a local copy scrubbed, on a server');
});

test('the instruction says what each part is, how to run and check the site, and what it leaves out', () => {
  const text = instructionOf(manifest());
  for (const said of ['site.bundle', 'forgejo/forgejo.db', 'forgejo/lfs/<ID>', 'forgejo/keys/', 'state/', 'service/service.sqlite', 'release/', 'git clone site.bundle acme', 'git clone --branch v0.32.0 https://github.com/konzilo/konzilo.git', 'npx konzilo import', 'docker compose up --wait', 'sign in', 'Send a form', 'static web host', 'a form says that it was not sent', 'What it leaves out', 'https://registry.npmjs.org/', 'belongs to whoever runs this machine', 'age --decrypt --identity', '--identity <file>', 'type the passphrase when it asks']) {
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
