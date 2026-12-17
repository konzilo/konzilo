// A core release's signatures as a machine checks them before it takes the release
// (src/core-signatures.js): each core image's index and each platform's image signed by the key,
// and each platform's list of contents attested by it, the index read from the registry signed
// out and held to its digest; and each of the release's files by the bundle of its signature beside
// it. A stand-in registry answers here, and a stand-in Docker says what cosign would; cosign itself
// checks real signatures in acceptance/release-files.test.js and the server test.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { after, before, describe, test } from 'node:test';

import { cosignImage, pinsFrom, verifyFiles, verifyImages } from '../src/core-signatures.js';

const COSIGN = cosignImage({ COSIGN: '3.1.6', COSIGN_DIGEST: 'c'.repeat(64) });
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const AMD64 = `sha256:${'1'.repeat(64)}`;
const ARM64 = `sha256:${'2'.repeat(64)}`;
const indexOf = (manifests) => Buffer.from(JSON.stringify({
  schemaVersion: 2,
  mediaType: 'application/vnd.oci.image.index.v1+json',
  manifests: manifests.map(([digest, architecture]) => ({ mediaType: 'application/vnd.oci.image.manifest.v1+json', digest, size: 1000, platform: { os: 'linux', architecture } })),
}, null, 3));

// What cosign's verify-attestation prints for each list it verified: an envelope a line, its
// statement's subject the platform's image.
const attested = (...digests) => digests.map((digest) => JSON.stringify({
  payloadType: 'application/vnd.in-toto+json',
  payload: Buffer.from(JSON.stringify({ _type: 'https://in-toto.io/Statement/v0.1', predicateType: 'https://spdx.dev/Document', subject: [{ name: 'x', digest: { sha256: digest.slice('sha256:'.length) } }], predicate: { spdxVersion: 'SPDX-2.3', packages: [] } })).toString('base64'),
  signatures: [{ sig: 'MEUC' }],
})).join('\n');

// A Docker that records what it is asked, and answers verify-attestation with `lists`.
const dockerOf = (lists) => {
  const asked = [];
  const docker = async (args) => {
    asked.push(args);
    return args.includes('verify-attestation') ? lists : '';
  };
  return { asked, docker };
};

test('reads the pins scripts/versions prints, and names the cosign they pin by its digest', () => {
  assert.deepEqual(pinsFrom('NODE_RELEASE=26.15.0\nCOSIGN=3.1.6\n\n'), { NODE_RELEASE: '26.15.0', COSIGN: '3.1.6' });
  assert.equal(COSIGN, `ghcr.io/sigstore/cosign/cosign:v3.1.6@sha256:${'c'.repeat(64)}`);
  assert.throws(() => cosignImage({ COSIGN: '3.1.6' }), /COSIGN_DIGEST/);
});

describe('the core images', () => {
  let server;
  let registry;
  // The registry's answers, by path; `token`, where set, the one a request must bear.
  let answers;
  let token;

  before(async () => {
    server = createServer((request, response) => {
      const url = new URL(request.url, 'http://registry');
      if (url.pathname === '/token') {
        response.setHeader('content-type', 'application/json');
        return response.end(JSON.stringify({ token: request.headers.authorization ? 'signed-in' : `anonymous:${url.searchParams.get('scope')}` }));
      }
      if (token && request.headers.authorization !== `Bearer ${token}`) {
        response.statusCode = 401;
        response.setHeader('www-authenticate', `Bearer realm="http://${request.headers.host}/token",service="registry",scope="repository:konzilo/konzilo-web:pull"`);
        return response.end();
      }
      const body = answers[url.pathname];
      if (!body) {
        response.statusCode = 404;
        return response.end();
      }
      response.setHeader('content-type', 'application/vnd.oci.image.index.v1+json');
      return response.end(body);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    registry = `127.0.0.1:${server.address().port}/konzilo`;
  });

  after(() => server.close());

  // An image whose index holds `manifests`, served under its digest: its reference by tag and digest.
  const served = (manifests, { digest } = {}) => {
    const bytes = indexOf(manifests);
    const named = `sha256:${digest ?? sha256(bytes)}`;
    answers = { [`/v2/konzilo/konzilo-web/manifests/${named}`]: bytes };
    return `${registry}/konzilo-web:1.2.3@${named}`;
  };

  test('checks the signatures of the index and each platform\'s image, and each platform\'s list of contents, by the pinned cosign and the key', async () => {
    token = undefined;
    const reference = served([[AMD64, 'amd64'], [ARM64, 'arm64'], [`sha256:${'3'.repeat(64)}`, 'unknown']]);
    const { asked, docker } = dockerOf(attested(AMD64, ARM64));
    await verifyImages({ references: [reference], key: '/srv/keys/cosign.pub', cosign: COSIGN, network: 'host', docker });
    assert.equal(asked.length, 2);
    const [signatures, lists] = asked;
    const run = ['run', '--rm', '--network', 'host', '--userns', 'host', '--volume', '/srv/keys/cosign.pub:/cosign.pub:ro', COSIGN];
    assert.deepEqual(signatures, [...run, 'verify', '--key', '/cosign.pub', '--insecure-ignore-tlog=true', '--output', 'text', '--allow-http-registry', reference, `${registry}/konzilo-web@${AMD64}`, `${registry}/konzilo-web@${ARM64}`]);
    assert.deepEqual(lists, [...run, 'verify-attestation', '--key', '/cosign.pub', '--insecure-ignore-tlog=true', '--type', 'spdxjson', '--allow-http-registry', `${registry}/konzilo-web@${AMD64}`, `${registry}/konzilo-web@${ARM64}`]);
  });

  test('refuses an image whose platform has no list of its contents attested by the key', async () => {
    token = undefined;
    const reference = served([[AMD64, 'amd64'], [ARM64, 'arm64']]);
    await assert.rejects(verifyImages({ references: [reference], key: '/k.pub', cosign: COSIGN, docker: dockerOf(attested(AMD64)).docker }), new RegExp(`konzilo-web:1\\.2\\.3@sha256:[0-9a-f]{64}, linux/arm64: no list of its contents attested by the key`));
  });

  test('refuses an image built for one platform alone', async () => {
    token = undefined;
    const reference = served([[AMD64, 'amd64']]);
    await assert.rejects(verifyImages({ references: [reference], key: '/k.pub', cosign: COSIGN, docker: dockerOf(attested(AMD64)).docker }), /holds no image for linux\/arm64/);
  });

  // The platforms are read from the registry, which could answer with another index than the one
  // the reference names: its bytes are held to the digest.
  test('refuses an index whose bytes are not those of its digest', async () => {
    token = undefined;
    const reference = served([[AMD64, 'amd64'], [ARM64, 'arm64']], { digest: 'f'.repeat(64) });
    await assert.rejects(verifyImages({ references: [reference], key: '/k.pub', cosign: COSIGN, docker: dockerOf(attested(AMD64, ARM64)).docker }), /gave an index whose digest is not the one named/);
  });

  // GitHub's registry, as most, answers a request with no token with where to get one, which it
  // gives to anyone for a public image.
  test('reads the index signed out, by a token the registry gives anyone', async () => {
    const reference = served([[AMD64, 'amd64'], [ARM64, 'arm64']]);
    token = 'anonymous:repository:konzilo/konzilo-web:pull';
    await verifyImages({ references: [reference], key: '/k.pub', cosign: COSIGN, docker: dockerOf(attested(AMD64, ARM64)).docker });
  });

  test('refuses an image whose signature cosign does not verify, naming what failed', async () => {
    token = undefined;
    const reference = served([[AMD64, 'amd64'], [ARM64, 'arm64']]);
    const docker = async (args) => {
      if (args.includes('verify')) throw new Error('cosign, checking the signatures of 1 image: exit status 1');
      return attested(AMD64, ARM64);
    };
    await assert.rejects(verifyImages({ references: [reference], key: '/k.pub', cosign: COSIGN, docker }), /cosign, checking the signatures of 1 image: exit status 1/);
  });
});

describe('the release\'s files', () => {
  test('checks each file against the bundle of its signature beside it, by the pinned cosign with no network', async () => {
    const { asked, docker } = dockerOf('');
    await verifyFiles({ files: ['/sites/vendor/kntnt-konzilo-1.2.3.tgz', '/sites/vendor/konzilo-compose-1.2.3.tgz'], key: '/core/compose/image-signing-key.pub', cosign: COSIGN, docker });
    assert.deepEqual(asked, ['kntnt-konzilo-1.2.3.tgz', 'konzilo-compose-1.2.3.tgz'].map((file) => [
      'run', '--rm', '--network', 'none',
      '--volume', '/core/compose/image-signing-key.pub:/cosign.pub:ro',
      '--volume', `/sites/vendor/${file}:/check/${file}:ro`,
      '--volume', `/sites/vendor/${file}.sigstore.json:/check/${file}.sigstore.json:ro`,
      COSIGN, 'verify-blob', '--key', '/cosign.pub', '--insecure-ignore-tlog=true', '--bundle', `/check/${file}.sigstore.json`, `/check/${file}`,
    ]));
  });

  test('refuses a file whose signature cosign does not verify, naming the file', async () => {
    const docker = async () => {
      throw new Error('exit status 1');
    };
    await assert.rejects(verifyFiles({ files: ['/sites/vendor/konzilo-compose-1.2.3.tgz'], key: '/k.pub', cosign: COSIGN, docker }), /konzilo-compose-1\.2\.3\.tgz is not signed by the key \/k\.pub: exit status 1/);
  });
});
