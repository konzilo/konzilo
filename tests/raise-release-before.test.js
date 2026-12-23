// The release before, as a raise fetches it (raise/lib/release-before.js): asked for again where the
// address does not answer, said each time; each file checked against its signature; and the images
// its Compose files give each service.

import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { listedAgain, takeRelease, unpackRelease, wantedImages } from '../raise/lib/release-before.js';
import { makeRelease, releaseAddress, signingKey } from './lib/launcher-releases.js';

const VERSION = '0.43.1';

describe('the releases that are out', () => {
  const listing = JSON.stringify([]);
  const answers = (statuses) => async () => {
    const status = statuses.shift();
    return status === 200 ? new Response(listing, { status }) : new Response('no', { status });
  };

  test('are asked for again where the address refuses one not signed in, which is said each time', async () => {
    const said = [];
    const waited = [];
    const listed = await listedAgain({ address: 'http://address/releases', fetch: answers([403, 403, 200]), say: (line) => said.push(line), wait: async (ms) => waited.push(ms) });
    assert.deepEqual(listed, []);
    assert.equal(waited.length, 2);
    assert.ok(waited[1] > waited[0], 'the longer the longer it goes on');
    assert.equal(said.length, 2);
    assert.match(said[0], /^the release address http:\/\/address\/releases did not answer: it answered 403.*asking again in \d+ s$/);
  });

  test('are given up in the end, with why', async () => {
    let waited = 0;
    await assert.rejects(listedAgain({ address: 'http://address/releases', fetch: async () => new Response('no', { status: 403 }), say: () => {}, wait: async (ms) => { waited += ms; } }), /it answered 403.*no fault of this checkout/s);
    assert.ok(waited >= 600_000, `gave up after ${waited / 1000} s`);
  });
});

describe('the release before', () => {
  let folder;
  let address;
  const key = signingKey();

  before(async () => {
    folder = mkdtempSync(join(tmpdir(), 'konzilo-raise-before-'));
    const at = makeRelease({ folder: join(folder, 'out'), version: VERSION, key });
    writeFileSync(join(at, 'konzilo-install.sh'), '#!/bin/bash\n');
    key.sign(join(at, 'konzilo-install.sh'));
    address = await releaseAddress({ folder: join(folder, 'out'), published: [`v${VERSION}`] });
  });
  after(async () => {
    await address.close();
    rmSync(folder, { recursive: true, force: true });
  });

  test('is taken with the line that installs a site, each file beside its signature, and unpacked once each checks: its launcher, its Compose files and its line', async () => {
    const [release] = await listedAgain({ address: address.address, say: assert.fail });
    const listed = join(folder, 'taken/listed');
    await takeRelease({ release, listed });
    for (const name of [`kntnt-konzilo-${VERSION}.tgz`, `konzilo-compose-${VERSION}.tgz`, 'konzilo-install.sh']) for (const file of [name, `${name}.sigstore.json`]) assert.ok(existsSync(join(listed, `v${VERSION}`, file)), file);
    const taken = unpackRelease({ version: VERSION, listed, into: join(folder, 'taken'), key: key.publicKey });
    assert.equal(taken.version, VERSION);
    assert.equal(readFileSync(join(taken.line, 'compose/konzilo-install.sh'), 'utf8'), '#!/bin/bash\n');
    assert.ok(existsSync(join(taken.core, 'versions.env')));
    assert.equal(JSON.parse(readFileSync(join(taken.package, 'package.json'), 'utf8')).version, VERSION);
  });

  test('is refused, and nothing of it unpacked, where a file is not the one that was signed, or another key signed it', async () => {
    const [release] = await listedAgain({ address: address.address, say: assert.fail });
    const listed = join(folder, 'refused/listed');
    await takeRelease({ release, listed });
    const into = join(folder, 'refused');
    assert.throws(() => unpackRelease({ version: VERSION, listed, into, key: signingKey().publicKey }), /is not signed by the key/);
    appendFileSync(join(listed, `v${VERSION}`, 'konzilo-install.sh'), 'echo changed\n');
    assert.throws(() => unpackRelease({ version: VERSION, listed, into, key: key.publicKey }), /konzilo-install\.sh does not match the bundle of its signature/);
    assert.equal(existsSync(join(into, 'package')), false);
  });
});

test('the images of a release are those its Compose files name, service by service, its pins put in', () => {
  const core = mkdtempSync(join(tmpdir(), 'konzilo-raise-images-'));
  try {
    makeCore(core);
    assert.deepEqual(wantedImages(core), { web: 'r/konzilo-web:0.44.0@sha256:11', forgejo: 'forgejo:17.0.2@sha256:22', accounts: 'r/konzilo-service:0.44.0@sha256:33' });
  } finally {
    rmSync(core, { recursive: true, force: true });
  }
});

function makeCore(core) {
  const files = {
    'versions.env': 'FORGEJO_RELEASE=17.0.2\nFORGEJO_DIGEST=22\n',
    'compose.yaml': 'services:\n  web: &web\n    image: r/konzilo-web:0.44.0@sha256:11\n  forgejo:\n    image: forgejo:${FORGEJO_RELEASE}@sha256:${FORGEJO_DIGEST}\n',
    'server.yaml': 'services:\n  web:\n    restart: always\n  accounts:\n    image: r/konzilo-service:0.44.0@sha256:33\n',
  };
  writeFileSync(join(core, 'versions.env'), files['versions.env']);
  mkdirSync(join(core, 'compose'));
  for (const name of ['compose.yaml', 'server.yaml']) writeFileSync(join(core, 'compose', name), files[name]);
}
