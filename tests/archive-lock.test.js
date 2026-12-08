// An archive locked to a key pair or by a passphrase (ADR 0006): the `age` format, an X25519
// recipient or its scrypt passphrase, written and read back whole; refused, before anything is
// written, without its key, with a wrong key or passphrase, and with a byte changed anywhere in
// the file; and opened by the standard `age` command, where it is installed.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { Encrypter } from 'age-encryption';

import { checkArchive, readArchive, writeArchive } from '../src/archive/index.js';
import { identitiesIn, lockOn, makeKeyPair, recipientsIn } from '../src/archive/lock.js';
import { manifest, manifestMember, member, tar } from './lib/tar.js';

const folder = mkdtempSync(join(tmpdir(), 'konzilo-archive-lock-'));
after(() => rmSync(folder, { recursive: true, force: true }));

let made = 0;
const fresh = (name) => join(folder, `${name}-${(made += 1)}`);

const READER = { core: '0.32.0', forgejo: '17.0.2' };
const PASSPHRASE = 'harbour lantern quietly 42';
const KEYS = await makeKeyPair();

// A whole archive of the site, with a part of 200 kB, so that it spans several of age's chunks.
const PARTS = () => [
  { path: 'site.bundle', bytes: Buffer.from('# v2 git bundle\n') },
  { path: 'forgejo/forgejo.db', bytes: Buffer.alloc(200_000, 3) },
  { path: 'state/instance-token', bytes: Buffer.from('the-instance-token') },
  { path: 'service/service.sqlite', bytes: Buffer.from('SQLite format 3\0') },
];

async function written(lock) {
  const file = fresh('archive');
  const manifest_ = await writeArchive(file, {
    kind: 'whole', holds: ['site'], visitorsLeftOnServer: false, site: 'acme', made: new Date('2026-12-08T09:38:05Z'),
    core: '0.32.0', forgejo: '17.0.2', hosts: ['localhost'], instruction: '# Acme\n', parts: PARTS(), lock,
  });
  return { file, manifest: manifest_ };
}

// Reads `file` with `unlock` into a folder of its own, in a parent of its own, and gives the
// refusal; the parent is left empty, or the test fails.
async function refusal(file, unlock) {
  const parent = fresh('parent');
  mkdirSync(parent);
  const caught = await readArchive(file, { into: join(parent, 'read'), ...READER, unlock }).then(() => assert.fail('it was read'), (error) => error);
  assert.deepEqual(readdirSync(parent), [], 'a refusal leaves nothing written');
  const checked = await checkArchive(file, { ...READER, unlock }).then(() => assert.fail('it was checked'), (error) => error);
  assert.equal(checked.code, caught.code, 'a check refuses as a reading does');
  assert.equal(caught.name, 'ArchiveRefusal');
  return caught;
}

const changed = (file, at) => {
  const bytes = readFileSync(file);
  const place = at < 0 ? bytes.length + at : at;
  bytes[place] ^= 0x01;
  const copy = fresh('changed');
  writeFileSync(copy, bytes);
  return copy;
};

for (const [by, lock, unlock] of [
  ['to a key pair', { recipients: [KEYS.publicKey] }, { identities: [KEYS.secretKey] }],
  ['by a passphrase', { passphrase: PASSPHRASE }, { passphrase: PASSPHRASE }],
]) {
  test(`locks an archive ${by}, and reads it back whole with its key`, async () => {
    const { file, manifest: written_ } = await written(lock);
    const bytes = readFileSync(file);
    assert.equal(bytes.subarray(0, 22).toString('latin1'), 'age-encryption.org/v1\n', 'the age format');
    assert.ok(!bytes.includes(Buffer.from('the-instance-token')), 'nothing in it readable');
    assert.ok(!bytes.includes(Buffer.from('konzilo-archive.json')), 'not even its manifest');
    const into = fresh('read');
    assert.deepEqual(await readArchive(file, { into, ...READER, unlock }), written_);
    assert.equal(readFileSync(join(into, 'state/instance-token'), 'utf8'), 'the-instance-token');
    assert.deepEqual(readFileSync(join(into, 'forgejo/forgejo.db')), Buffer.alloc(200_000, 3));
    assert.deepEqual(await checkArchive(file, { ...READER, unlock }), written_);
  });
}

test('never locks the release alone', async () => {
  const file = fresh('archive');
  await assert.rejects(writeArchive(file, {
    kind: 'release', holds: ['release'], site: 'acme', core: '0.32.0', forgejo: '17.0.2', hosts: ['localhost'], instruction: '# Acme\n',
    parts: [{ path: 'release/index.html', bytes: Buffer.from('<!doctype html>') }], lock: { recipients: [KEYS.publicKey] },
  }), /never locked/);
  assert.deepEqual(readdirSync(folder).filter((name) => name === file.split('/').at(-1)), [], 'and writes nothing');
});

test('says how a file is locked, from its header alone', async () => {
  assert.deepEqual(await lockOn((await written({ recipients: [KEYS.publicKey] })).file), { by: 'key' });
  assert.deepEqual(await lockOn((await written({ passphrase: PASSPHRASE })).file), { by: 'passphrase' });
  assert.equal(await lockOn((await written(undefined)).file), null);
});

test('the header of each is age\'s: its version, one stanza of the lock\'s kind, and its MAC', async () => {
  for (const [lock, stanza] of [[{ recipients: [KEYS.publicKey] }, /^-> X25519 [A-Za-z0-9+/]{43}$/], [{ passphrase: PASSPHRASE }, /^-> scrypt [A-Za-z0-9+/]{22} 18$/]]) {
    const { file } = await written(lock);
    const lines = readFileSync(file).subarray(0, 300).toString('latin1').split('\n');
    assert.equal(lines[0], 'age-encryption.org/v1');
    assert.match(lines[1], stanza);
    assert.match(lines[2], /^[A-Za-z0-9+/]{43}$/, 'the wrapped file key, in unpadded base64');
    assert.match(lines[3], /^--- [A-Za-z0-9+/]{43}$/, 'the header\'s MAC');
  }
});

test('refuses a locked archive without its key, naming how it is locked', async () => {
  const byKey = await written({ recipients: [KEYS.publicKey] });
  let refused = await refusal(byKey.file, undefined);
  assert.equal(refused.code, 'locked');
  assert.match(refused.message, /locked to a key pair.*--identity/);
  refused = await refusal(byKey.file, { passphrase: PASSPHRASE });
  assert.equal(refused.code, 'locked');
  const byPassphrase = await written({ passphrase: PASSPHRASE });
  refused = await refusal(byPassphrase.file, { identities: [KEYS.secretKey] });
  assert.equal(refused.code, 'locked');
  assert.match(refused.message, /locked by a passphrase/);
});

test('refuses a wrong key and a wrong passphrase', async () => {
  const other = await makeKeyPair();
  const byKey = await written({ recipients: [KEYS.publicKey] });
  let refused = await refusal(byKey.file, { identities: [other.secretKey] });
  assert.equal(refused.code, 'wrong-key');
  assert.match(refused.message, /does not open with the secret key given/);
  const byPassphrase = await written({ passphrase: PASSPHRASE });
  refused = await refusal(byPassphrase.file, { passphrase: 'harbour lantern quietly 43' });
  assert.equal(refused.code, 'wrong-passphrase');
  assert.match(refused.message, /does not open with the passphrase given/);
});

test('refuses a byte changed in the header, in the middle and at the end, and a file cut short', async () => {
  const { file } = await written({ recipients: [KEYS.publicKey] });
  const unlock = { identities: [KEYS.secretKey] };
  assert.equal((await refusal(changed(file, 40), unlock)).code, 'wrong-key', 'the wrapped key, which then opens nothing');
  for (const at of [100_000, -1]) {
    const refused = await refusal(changed(file, at), unlock);
    assert.equal(refused.code, 'damaged', `a byte at ${at}`);
    assert.match(refused.message, /damaged/);
  }
  const short = fresh('short');
  writeFileSync(short, readFileSync(file).subarray(0, -70_000));
  assert.equal((await refusal(short, unlock)).code, 'damaged');
});

test('reads a locked file to its end, so that a change past the tar\'s last block is found', async () => {
  const files = { 'README.md': '# Acme\n', 'site.bundle': 'bundle' };
  // A tar a reader has done with long before the file ends.
  const plain = Buffer.concat([tar([manifestMember(manifest(files)), ...Object.entries(files).map(([name, body]) => member({ name, body }))]), Buffer.alloc(150_000)]);
  const encrypter = new Encrypter();
  encrypter.addRecipient(KEYS.publicKey);
  const file = fresh('padded');
  writeFileSync(file, await encrypter.encrypt(plain));
  const unlock = { identities: [KEYS.secretKey] };
  await readArchive(file, { into: fresh('read'), ...READER, unlock });
  assert.equal((await refusal(changed(file, -1), unlock)).code, 'damaged');
});

test('reads the keys from age\'s files, comments and blank lines left out, and refuses a file without one', () => {
  assert.deepEqual(identitiesIn(`# created: 2026-12-08\n# public key: ${KEYS.publicKey}\n${KEYS.secretKey}\n\n`, 'key.txt'), [KEYS.secretKey]);
  assert.throws(() => identitiesIn('# nothing\n', 'key.txt'), { code: 'identity', message: /key\.txt holds no secret key/ });
  assert.throws(() => identitiesIn(`${KEYS.publicKey}\n`, 'key.txt'), { code: 'identity', message: /public key/ });
  assert.deepEqual(recipientsIn(`# the backups\n${KEYS.publicKey}\n`, 'backups.txt'), [KEYS.publicKey]);
  assert.throws(() => recipientsIn('# nothing\n', 'backups.txt'), /backups\.txt holds no public key/);
  assert.throws(() => recipientsIn(`${KEYS.secretKey}\n`, 'backups.txt'), /secret key/);
});

// The standard `age` command, where this machine has it.
const age = spawnSync('age', ['--version'], { encoding: 'utf8' }).status === 0;

// `age` with a terminal of its own, which `script` gives it, typing `typed` once it asks. `script`
// reads a pipe, which `cat` hands it, and not the socket Node's own pipe is on macOS.
function ageInATerminal(args, typed) {
  const script = process.platform === 'darwin' ? 'cat | script -q /dev/null "$@"' : 'cat | script -q -e -c "$*" /dev/null';
  return new Promise((resolve, reject) => {
    const child = spawn('sh', ['-c', script, 'sh', 'age', ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
    let said = '';
    child.stdout.on('data', (chunk) => {
      said += chunk;
      if (/passphrase/i.test(said) && typed !== null) {
        child.stdin.end(`${typed}\n`);
        typed = null;
      }
    });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, said }));
  });
}

test('the standard age command opens an archive locked either way', { skip: !age && 'age is not installed' }, async () => {
  const byKey = await written({ recipients: [KEYS.publicKey] });
  const key = fresh('key');
  writeFileSync(key, `${KEYS.secretKey}\n`);
  const opened = fresh('opened');
  const run = spawnSync('age', ['--decrypt', '--identity', key, '--output', opened, byKey.file], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(await readArchive(opened, { into: fresh('read'), ...READER }), byKey.manifest);

  const byPassphrase = await written({ passphrase: PASSPHRASE });
  const openedToo = fresh('opened');
  const typed = await ageInATerminal(['--decrypt', '--output', openedToo, byPassphrase.file], PASSPHRASE);
  assert.equal(typed.status, 0, typed.said);
  assert.deepEqual(await readArchive(openedToo, { into: fresh('read'), ...READER }), byPassphrase.manifest);
});
