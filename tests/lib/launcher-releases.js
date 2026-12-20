// Core releases as the launcher's tests make them (src/launcher/): signed by a key a test makes, in
// the form cosign's sign-blob writes, and listed by a release address a test serves on the loopback,
// in the form GitHub's list of releases answers, so that nothing reaches GitHub in a test.

import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

// A key a test signs with, ECDSA on P-256 as cosign's keys are: { publicKey, sign(file) }, the public
// half in PEM, and sign() writing the bundle of `file`'s signature beside it, `<file>.sigstore.json`.
export function signingKey() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pem = publicKey.export({ type: 'spki', format: 'pem' });
  const hint = createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
  return {
    publicKey: pem,
    sign(file) {
      const bytes = readFileSync(file);
      writeFileSync(`${file}.sigstore.json`, JSON.stringify({
        mediaType: 'application/vnd.dev.sigstore.bundle.v0.3+json',
        verificationMaterial: { publicKey: { hint } },
        messageSignature: {
          messageDigest: { algorithm: 'SHA2_256', digest: createHash('sha256').update(bytes).digest('base64') },
          signature: sign('sha256', bytes, privateKey).toString('base64'),
        },
      }));
    },
  };
}
