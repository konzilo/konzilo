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

  // What listedAgain() waited, in ms, and said, where the address answers `answer(tries, now)`.
  const waits = async (answer) => {
    let clock = Date.parse('2026-01-02T03:00:00.000Z');
    let tries = 0;
    const waited = [];
    const said = [];
    const listed = await listedAgain({
      address: 'http://address/releases',
      fetch: async () => answer(tries += 1, clock),
      say: (line) => said.push(line),
      now: () => clock,
      wait: async (ms) => {
        waited.push(ms);
        clock += ms;
      },
    }).catch((error) => error);
    return { listed, waited, said, tries };
  };

  test('are left alone as long as the address asks, where its limit is reached, and then asked for again', async () => {
    const { listed, waited, said } = await waits((tries, now) => (tries === 1
      ? new Response('no', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(now / 1000 + 1500) } })
      : new Response(listing)));
    assert.deepEqual(listed, []);
    assert.equal(waited.length, 1);
    assert.ok(waited[0] >= 1_500_000 && waited[0] < 1_520_000, `waited ${waited[0] / 1000} s`);
    assert.match(said[0], /asking again in 25 min, as it asks/);
  });

  test('are given up at once where the address asks to be left alone for longer than its limit counts', async () => {
    const { listed, waited } = await waits(() => new Response('no', { status: 429, headers: { 'retry-after': '86400' } }));
    assert.match(listed.message, /it answered 429.*asks to be left alone until/s);
    assert.deepEqual(waited, []);
  });

  test('are asked for again where nothing answers or the address breaks, and are a fault at once where it says there is nothing', async () => {
    const lost = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
    const broken = await waits((tries) => {
      if (tries === 1) throw lost;
      return tries === 2 ? new Response('no', { status: 502 }) : new Response(listing);
    });
    assert.deepEqual([broken.listed, broken.waited.length], [[], 2]);
    for (const answer of [() => new Response('no', { status: 404 }), () => new Response('<html>')]) {
      const { listed, tries } = await waits(answer);
      assert.ok(listed instanceof Error);
      assert.equal(tries, 1, listed.message);
      assert.doesNotMatch(listed.message, /no fault of this checkout/);
    }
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
    folder = mkdtempSync(join(tmpdir(), `konzilo-raise-before-${process.pid}-`));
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
    for (const name of [`konzilo-core-${VERSION}.tgz`, `konzilo-compose-${VERSION}.tgz`, 'konzilo-install.sh']) for (const file of [name, `${name}.sigstore.json`]) assert.ok(existsSync(join(listed, `v${VERSION}`, file)), file);
    const taken = unpackRelease({ version: VERSION, listed, into: join(folder, 'taken'), key: key.publicKey });
    assert.deepEqual([taken.version, taken.name], [VERSION, '@konzilo/core']);
    assert.equal(readFileSync(join(taken.line, 'compose/konzilo-install.sh'), 'utf8'), '#!/bin/bash\n');
    assert.ok(existsSync(join(taken.core, 'versions.env')));
    assert.equal(JSON.parse(readFileSync(join(taken.package, 'package.json'), 'utf8')).version, VERSION);
    assert.equal(taken.timer, false, 'its line sets up no update timer');
  });

  test('is taken by its package\'s former name where it has that alone, which its sites import', async () => {
    const out = join(folder, 'former');
    const at = makeRelease({ folder: out, version: VERSION, key, packages: ['@kntnt/konzilo'] });
    writeFileSync(join(at, 'konzilo-install.sh'), '#!/bin/bash\n');
    key.sign(join(at, 'konzilo-install.sh'));
    const taken = unpackRelease({ version: VERSION, listed: out, into: join(out, 'taken'), key: key.publicKey });
    assert.equal(taken.name, '@kntnt/konzilo');
    assert.equal(JSON.parse(readFileSync(join(taken.package, 'package.json'), 'utf8')).name, taken.name);
  });

  test('has an update timer where its own line sets one up', async () => {
    const out = join(folder, 'timed');
    const at = makeRelease({ folder: out, version: VERSION, key });
    writeFileSync(join(at, 'konzilo-install.sh'), '#!/bin/bash\nwrite_file "$UNITS/konzilo-auto-update.timer" 0644 root:root\n');
    key.sign(join(at, 'konzilo-install.sh'));
    assert.equal(unpackRelease({ version: VERSION, listed: out, into: join(out, 'taken'), key: key.publicKey }).timer, true);
  });

  test('is a fault at once where it lacks a file', async () => {
    const [release] = await listedAgain({ address: address.address, say: assert.fail });
    const files = { ...release.files, [`konzilo-compose-${VERSION}.tgz`]: `${address.address.replace('/releases', '')}/download/v${VERSION}/gone.tgz` };
    await assert.rejects(takeRelease({ release: { ...release, files }, listed: join(folder, 'lacks'), say: assert.fail }), /it answered 404/);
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
  const core = mkdtempSync(join(tmpdir(), `konzilo-raise-images-${process.pid}-`));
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
