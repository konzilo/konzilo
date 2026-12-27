// A core release's file checked as the launcher checks it before it reads it
// (src/launcher/signatures.js): against the bundle of its signature beside it, `<file>.sigstore.json`,
// as cosign's sign-blob writes it with the core's maintainers' key and no transparency log, and the
// public key, by Node's own crypto. The fixture is a file cosign signed with a throwaway key, whose
// private half went once it had, and cosign's verify-blob passed it.

import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { checkFile, SignatureRefusal } from '../src/launcher/signatures.js';
import { signingKey } from './lib/launcher-releases.js';

const FIXTURE = fileURLToPath(new URL('fixtures/cosign-bundle/', import.meta.url));
const KEY = readFileSync(join(FIXTURE, 'cosign.pub'), 'utf8');
const CORE_KEY = readFileSync(fileURLToPath(new URL('../compose/image-signing-key.pub', import.meta.url)), 'utf8');

let folder;
before(() => {
  folder = mkdtempSync(join(tmpdir(), `konzilo-launcher-signatures-${process.pid}-`));
});
after(() => rmSync(folder, { recursive: true, force: true }));

// A copy of the fixture in a folder of the test's own, its file and its bundle as `change` leaves them.
const copied = (name, change = {}) => {
  const file = join(folder, name);
  writeFileSync(file, change.file ?? readFileSync(join(FIXTURE, 'signed.txt')));
  if (change.bundle !== null) writeFileSync(`${file}.sigstore.json`, change.bundle ?? readFileSync(join(FIXTURE, 'signed.txt.sigstore.json')));
  return file;
};
const bundleOf = () => JSON.parse(readFileSync(join(FIXTURE, 'signed.txt.sigstore.json'), 'utf8'));

test('takes a file whose bundle cosign wrote with the key', () => {
  assert.doesNotThrow(() => checkFile({ file: copied('signed.txt'), key: KEY }));
});

test('refuses a file changed by one byte, naming it and its bundle', () => {
  const bytes = readFileSync(join(FIXTURE, 'signed.txt'));
  bytes[0] ^= 1;
  const file = copied('changed.txt', { file: bytes });
  assert.throws(() => checkFile({ file, key: KEY }), (error) => error instanceof SignatureRefusal && /changed\.txt does not match the bundle of its signature, changed\.txt\.sigstore\.json/.test(error.message));
});

test('refuses a file signed by another key than the one it is checked against', () => {
  assert.throws(() => checkFile({ file: copied('other-key.txt'), key: CORE_KEY }), (error) => error instanceof SignatureRefusal && /other-key\.txt is not signed by the key/.test(error.message));
});

test('refuses a file with no bundle beside it', () => {
  assert.throws(() => checkFile({ file: copied('unsigned.txt', { bundle: null }), key: KEY }), (error) => error instanceof SignatureRefusal && /unsigned\.txt has no bundle of its signature beside it, unsigned\.txt\.sigstore\.json/.test(error.message));
});

test('refuses a bundle of another kind than a key\'s signature of the file\'s SHA-256', () => {
  const kinds = {
    'not JSON': 'MEUC',
    'another media type': { ...bundleOf(), mediaType: 'application/vnd.dev.sigstore.bundle.v0.1+json' },
    'an envelope in place of a signature': { mediaType: bundleOf().mediaType, verificationMaterial: bundleOf().verificationMaterial, dsseEnvelope: { payload: 'e30=', payloadType: 'application/vnd.in-toto+json', signatures: [{ sig: bundleOf().messageSignature.signature }] } },
    'another digest': { ...bundleOf(), messageSignature: { ...bundleOf().messageSignature, messageDigest: { algorithm: 'SHA2_512', digest: bundleOf().messageSignature.messageDigest.digest } } },
    'a digest of another file': { ...bundleOf(), messageSignature: { ...bundleOf().messageSignature, messageDigest: { algorithm: 'SHA2_256', digest: Buffer.alloc(32).toString('base64') } } },
  };
  for (const [kind, bundle] of Object.entries(kinds)) {
    const file = copied(`${kind.replaceAll(' ', '-')}.txt`, { bundle: typeof bundle === 'string' ? bundle : JSON.stringify(bundle) });
    assert.throws(() => checkFile({ file, key: KEY }), SignatureRefusal, kind);
  }
});

test('takes a bundle the tests\' own key writes in cosign\'s form, as the launcher\'s tests sign their releases', () => {
  const key = signingKey();
  const file = join(folder, 'made.txt');
  writeFileSync(file, 'made by a test\n');
  key.sign(file);
  assert.doesNotThrow(() => checkFile({ file, key: key.publicKey }));
  copyFileSync(join(FIXTURE, 'signed.txt.sigstore.json'), `${file}.sigstore.json`);
  assert.throws(() => checkFile({ file, key: key.publicKey }), SignatureRefusal);
});
