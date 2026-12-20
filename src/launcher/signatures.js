// A core release's file checked before anything of it is read (ADR 0011): against the bundle of its
// signature beside it, `<file>.sigstore.json`, as cosign's sign-blob writes it with the core's
// maintainers' key and no transparency log (docs/agents/release.md), and the public key, by Node's
// own crypto, so that the launcher needs neither cosign nor Docker to check what it takes, and no
// pin of either. Such a bundle signs the file itself: its SHA-256, which it names, and an ECDSA
// signature of the file by the key.

import { createHash, createPublicKey, verify } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';

// The two ways the Sigstore bundle's specification writes its version 0.3, the one cosign writes.
const BUNDLE_TYPES = new Set(['application/vnd.dev.sigstore.bundle.v0.3+json', 'application/vnd.dev.sigstore.bundle+json;version=0.3']);

// A file that does not check: its message names the file and why.
export class SignatureRefusal extends Error {}

// Checks the file `file` against the bundle beside it and the public key `key`, in PEM, and throws a
// SignatureRefusal naming the file where it does not check.
export function checkFile({ file, key }) {
  const name = basename(file);
  const bundleFile = `${file}.sigstore.json`;
  if (!existsSync(bundleFile)) throw new SignatureRefusal(`${name} has no bundle of its signature beside it, ${name}.sigstore.json`);
  let bundle;
  try {
    bundle = JSON.parse(readFileSync(bundleFile, 'utf8'));
  } catch {
    throw new SignatureRefusal(`${name}.sigstore.json, the bundle of ${name}'s signature, is not JSON`);
  }
  const signed = bundle?.messageSignature;
  if (!BUNDLE_TYPES.has(bundle?.mediaType) || signed?.messageDigest?.algorithm !== 'SHA2_256' || typeof signed.messageDigest.digest !== 'string' || typeof signed.signature !== 'string') {
    throw new SignatureRefusal(`${name}.sigstore.json is no bundle of a signature of ${name}'s SHA-256 by a key, as cosign's sign-blob writes one`);
  }
  const bytes = readFileSync(file);
  if (createHash('sha256').update(bytes).digest('base64') !== signed.messageDigest.digest) {
    throw new SignatureRefusal(`${name} does not match the bundle of its signature, ${name}.sigstore.json: it is not the file that was signed`);
  }
  const publicKey = createPublicKey(key);
  if (publicKey.asymmetricKeyType !== 'ec' || !verify('sha256', bytes, publicKey, Buffer.from(signed.signature, 'base64'))) {
    throw new SignatureRefusal(`${name} is not signed by the key it is checked against: its bundle, ${name}.sigstore.json, holds another key's signature`);
  }
}
