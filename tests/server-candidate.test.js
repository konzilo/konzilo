// The server test's candidate (server/lib/candidate.js, server/lib/release.js): the releases one
// invocation makes once, on this machine, and hands to both its files, each of which refuses what
// was made of other files, for another version, signed by another key, for other platforms, not by
// digest, or not scanned where it must be; and the candidate's package, kept as `npm pack` made it.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

import { handedReleases, handOver, inputOf, refusalsOf, unlikeMade } from '../server/lib/candidate.js';
import { pack } from '../server/lib/release.js';

const work = mkdtempSync(join(tmpdir(), 'konzilo-candidate-test-'));
after(() => rmSync(work, { recursive: true, force: true }));

const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.org', ...args], { cwd, encoding: 'utf8' });

// A checkout of its own, committed: its folder.
const checkout = (name) => {
  const folder = join(work, name);
  mkdirSync(folder);
  writeFileSync(join(folder, 'package.json'), `${JSON.stringify({ name: '@kntnt/konzilo', version: '0.42.0', files: ['index.js'] }, null, 2)}\n`);
  writeFileSync(join(folder, 'index.js'), 'export default 1;\n');
  git(folder, 'init', '--quiet');
  git(folder, 'add', '.');
  git(folder, 'commit', '--quiet', '-m', 'First');
  return folder;
};

describe('the input a release is made of', () => {
  test('is the commit and whatever the tree holds beside it, so that a file changed between the making and the use is seen', () => {
    const folder = checkout('input');
    const first = inputOf(folder);
    assert.equal(first.clean, true);
    assert.match(first.commit, /^[0-9a-f]{40}$/);
    assert.deepEqual(inputOf(folder), first, 'the same files, the same input');
    writeFileSync(join(folder, 'index.js'), 'export default 2;\n');
    const changed = inputOf(folder);
    assert.equal(changed.clean, false);
    assert.notEqual(changed.digest, first.digest);
    writeFileSync(join(folder, 'index.js'), 'export default 1;\n');
    writeFileSync(join(folder, 'new.js'), 'new\n');
    const added = inputOf(folder);
    assert.equal(added.clean, false);
    assert.notEqual(added.digest, first.digest);
    writeFileSync(join(folder, 'new.js'), 'newer\n');
    assert.notEqual(inputOf(folder).digest, added.digest, 'a file no commit holds, by what it holds');
  });
});

describe('the package of a release', () => {
  test('keeps for this checkout\'s own version the bytes `npm pack` made, and writes a stand-in\'s version into its own', () => {
    const folder = checkout('pack');
    const packed = join(work, 'packed');
    mkdirSync(packed);
    execFileSync('npm', ['pack', '--pack-destination', packed], { cwd: folder, stdio: 'ignore' });
    const [made] = readdirSync(packed);
    const own = join(work, 'own');
    const stand = join(work, 'stand-in');
    mkdirSync(own);
    mkdirSync(stand);
    assert.equal(sha256(pack(folder, '0.42.0', own)), sha256(join(packed, made)));
    const standIn = pack(folder, '0.42.0-rc.1', stand);
    assert.match(standIn, /kntnt-konzilo-0\.42\.0-rc\.1\.tgz$/);
    assert.match(execFileSync('tar', ['-x', '-z', '-O', '-f', standIn, 'package/package.json'], { encoding: 'utf8' }), /"version": "0\.42\.0-rc\.1"/);
  });
});

describe('the releases one invocation hands its files', () => {
  const key = join(work, 'cosign.pub');
  writeFileSync(key, 'a public key\n');
  const image = (digest) => ({ reference: `127.0.0.1:5000/konzilo/konzilo-web:0.42.0@sha256:${digest.repeat(64)}`, platforms: { 'linux/amd64': `sha256:${'1'.repeat(64)}`, 'linux/arm64': `sha256:${'2'.repeat(64)}` } });
  const input = { commit: 'c'.repeat(40), clean: true, digest: 'd'.repeat(64) };
  const releases = {
    port: 5000,
    registry: '127.0.0.1:5000/konzilo',
    releases: join(work, 'releases'),
    publicKey: key,
    made: {
      '0.42.0-rc.1': { tag: 'v0.42.0-rc.1', role: 'before', scanned: false, images: { 'konzilo-web': image('a') }, package: { file: 'p', sha256: 'e'.repeat(64) } },
      '0.42.0': { tag: 'v0.42.0', role: 'candidate', scanned: true, images: { 'konzilo-web': image('b') }, package: { file: 'p', sha256: 'f'.repeat(64) } },
    },
  };
  const wanted = [{ version: '0.42.0-rc.1', role: 'before', scan: false }, { version: '0.42.0', role: 'candidate', scan: true }];

  test('are written once and read back as they were made, with nothing for a file to remove', () => {
    const file = handOver(releases, { folder: work, input });
    const handed = handedReleases(file, { wanted, input, publicKey: key });
    assert.deepEqual({ ...handed, remove: undefined }, { ...releases, input, handed: true, remove: undefined });
    assert.equal(handed.remove(), undefined, 'the invocation removes them once both files are done');
  });

  test('are refused where made of other files, signed by another key, or without a version a file needs as it needs it', () => {
    const manifest = JSON.parse(readFileSync(handOver(releases, { folder: work, input }), 'utf8'));
    assert.deepEqual(refusalsOf(manifest, { wanted, input, publicKey: key }), []);
    assert.deepEqual(refusalsOf(manifest, { wanted, input: { ...input, digest: '0'.repeat(64) }, publicKey: key }), ['they were made of other files than this checkout now holds']);
    const other = join(work, 'other.pub');
    writeFileSync(other, 'another key\n');
    assert.deepEqual(refusalsOf(manifest, { wanted, input, publicKey: other }), ['they are signed by another key than the one checked against']);
    assert.deepEqual(refusalsOf(manifest, { wanted: [...wanted, { version: '0.42.1-rc.1', role: 'after', scan: false }], input, publicKey: key }), ['no release 0.42.1-rc.1 was made']);
    assert.deepEqual(refusalsOf(manifest, { wanted: [{ version: '0.42.0', role: 'before', scan: false }], input, publicKey: key }), ['0.42.0 was made as the candidate, not as the release before']);
    const unscanned = structuredClone(manifest);
    unscanned.made['0.42.0'].scanned = false;
    assert.deepEqual(refusalsOf(unscanned, { wanted, input, publicKey: key }), ['0.42.0 was not scanned']);
  });

  test('are refused where an image is not named by its digest or lacks a platform', () => {
    const manifest = JSON.parse(readFileSync(handOver(releases, { folder: work, input }), 'utf8'));
    manifest.made['0.42.0'].images['konzilo-web'].reference = '127.0.0.1:5000/konzilo/konzilo-web:0.42.0';
    delete manifest.made['0.42.0-rc.1'].images['konzilo-web'].platforms['linux/arm64'];
    assert.deepEqual(refusalsOf(manifest, { wanted, input, publicKey: key }), [
      '0.42.0-rc.1: konzilo-web is for linux/amd64, not linux/amd64 and linux/arm64',
      '0.42.0: konzilo-web is not named by its digest',
    ]);
  });

  test('says where what reached a file\'s site repository is not what was made, by the package\'s SHA-256 and the images\' digests', () => {
    const manifest = JSON.parse(readFileSync(handOver(releases, { folder: work, input }), 'utf8'));
    const candidate = { file: 'budgets', version: '0.42.0', package: 'f'.repeat(64), images: [image('b').reference] };
    assert.deepEqual(unlikeMade(manifest, [candidate, { ...candidate, file: 'site' }]), []);
    assert.deepEqual(unlikeMade(manifest, [{ ...candidate, package: '0'.repeat(64) }, { ...candidate, file: 'site', images: [image('a').reference] }, { ...candidate, version: '0.43.0' }]), [
      'budgets: the package of 0.42.0 is not the one made',
      'site: the images of 0.42.0 are not those made',
      'budgets: 0.43.0 was not made',
    ]);
  });
});
