// The server test's candidate (server/lib/candidate.js, server/lib/release.js): the releases one
// invocation makes once, on this machine, and hands to both its files, each of which refuses what
// was made of other files, for another version, signed by another key, for other platforms, not by
// digest, or not scanned where it must be; and the candidate's package, kept as `npm pack` made it.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { handedReleases, handOver, inputOf, refusalsOf, unlikeMade, versionsAfter } from '../server/lib/candidate.js';
import { BROKEN_EDITORS, breakEditors, pack, rewriteCompose } from '../server/lib/release.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const work = mkdtempSync(join(tmpdir(), `konzilo-candidate-test-${process.pid}-`));
after(() => rmSync(work, { recursive: true, force: true }));

const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.org', ...args], { cwd, encoding: 'utf8' });

// A checkout of its own, committed: its folder.
const checkout = (name) => {
  const folder = join(work, name);
  mkdirSync(folder);
  writeFileSync(join(folder, 'package.json'), `${JSON.stringify({ name: '@konzilo/core', version: '0.42.0', files: ['index.js'] }, null, 2)}\n`);
  writeFileSync(join(folder, 'index.js'), 'export default 1;\n');
  git(folder, 'init', '--quiet');
  git(folder, 'add', '.');
  git(folder, 'commit', '--quiet', '-m', 'First');
  return folder;
};

describe('the releases after the candidate', () => {
  test('are its patch, the next major\'s first and that one\'s patch, each a plain version, so that a server takes it as a release', () => {
    assert.deepEqual(versionsAfter('0.42.0'), { this: '0.42.0', patch: '0.42.1', major: '0.43.0', after: '0.43.1' }, 'below 1.0.0 the minor is the major');
    assert.deepEqual(versionsAfter('0.41.7'), { this: '0.41.7', patch: '0.41.8', major: '0.42.0', after: '0.42.1' });
    assert.deepEqual(versionsAfter('1.4.2'), { this: '1.4.2', patch: '1.4.3', major: '2.0.0', after: '2.0.1' });
    assert.deepEqual(versionsAfter('2.0.0-rc.1'), { this: '2.0.0-rc.1', patch: '2.0.1', major: '3.0.0', after: '3.0.1' });
  });
});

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
    assert.match(standIn, /konzilo-core-0\.42\.0-rc\.1\.tgz$/);
    assert.match(execFileSync('tar', ['-x', '-z', '-O', '-f', standIn, 'package/package.json'], { encoding: 'utf8' }), /"version": "0\.42\.0-rc\.1"/);
  });
});

describe('the Compose files of the release after', () => {
  test('have editors move the service\'s data forward and stop, never restarted, and change nothing else', () => {
    const text = readFileSync(join(core, 'compose/compose.yaml'), 'utf8');
    const broken = breakEditors(text);
    const editors = (yaml) => yaml.slice(yaml.indexOf('\n  editors:\n'), yaml.indexOf('\n  visitors:\n'));
    assert.match(editors(broken), /restart: "no"/);
    assert.ok(editors(broken).includes(`command: ["node", "-e", ${JSON.stringify(BROKEN_EDITORS)}]`), editors(broken));
    assert.match(BROKEN_EDITORS, /PRAGMA user_version = 999/);
    assert.equal(broken.replace(editors(broken), ''), text.replace(editors(text), ''), 'every other service as it was');
    assert.throws(() => breakEditors('services:\n  web: {}\n'), /no editors/);
  });

  test('are written into the release\'s Compose asset before it is signed, every other file as it was, in its order', () => {
    const folder = join(work, 'asset');
    mkdirSync(join(folder, 'compose'), { recursive: true });
    writeFileSync(join(folder, 'versions.env'), 'NODE_RELEASE=1\n');
    copyFileSync(join(core, 'compose/compose.yaml'), join(folder, 'compose/compose.yaml'));
    writeFileSync(join(folder, 'compose/server.yaml'), 'services: {}\n');
    const asset = join(work, 'konzilo-compose-0.43.1.tgz');
    execFileSync('tar', ['-c', '-z', '-f', asset, '-C', folder, 'versions.env', 'compose/compose.yaml', 'compose/server.yaml']);
    rewriteCompose(asset, breakEditors);
    assert.deepEqual(execFileSync('tar', ['-t', '-z', '-f', asset], { encoding: 'utf8' }).trim().split('\n'), ['versions.env', 'compose/compose.yaml', 'compose/server.yaml']);
    const out = join(work, 'asset-out');
    mkdirSync(out);
    execFileSync('tar', ['-x', '-z', '-f', asset, '-C', out]);
    assert.equal(readFileSync(join(out, 'compose/compose.yaml'), 'utf8'), breakEditors(readFileSync(join(core, 'compose/compose.yaml'), 'utf8')));
    assert.equal(readFileSync(join(out, 'versions.env'), 'utf8'), 'NODE_RELEASE=1\n');
    // With files of its own beside them.
    rewriteCompose(asset, (text) => text, [{ path: 'changed/src/one.js', body: 'one' }]);
    assert.deepEqual(execFileSync('tar', ['-t', '-z', '-f', asset], { encoding: 'utf8' }).trim().split('\n'), ['versions.env', 'compose/compose.yaml', 'compose/server.yaml', 'changed/src/one.js']);
    assert.equal(execFileSync('tar', ['-x', '-z', '-O', '-f', asset, 'changed/src/one.js'], { encoding: 'utf8' }), 'one');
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
      '0.42.0': { tag: 'v0.42.0', role: 'candidate', scanned: true, images: { 'konzilo-web': image('b') }, package: { file: 'p', sha256: 'f'.repeat(64) } },
      '0.42.1': { tag: 'v0.42.1', role: 'patch', scanned: false, images: { 'konzilo-web': image('a') }, package: { file: 'p', sha256: 'e'.repeat(64), twin: 'c'.repeat(64) } },
    },
  };
  const wanted = [{ version: '0.42.0', role: 'candidate', scan: true }, { version: '0.42.1', role: 'patch', scan: false }];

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
    assert.deepEqual(refusalsOf(manifest, { wanted: [...wanted, { version: '0.43.1', role: 'after', scan: false }], input, publicKey: key }), ['no release 0.43.1 was made']);
    assert.deepEqual(refusalsOf(manifest, { wanted: [{ version: '0.42.0', role: 'major', scan: false }], input, publicKey: key }), ['0.42.0 was made as the candidate, not as the newer major']);
    const unscanned = structuredClone(manifest);
    unscanned.made['0.42.0'].scanned = false;
    assert.deepEqual(refusalsOf(unscanned, { wanted, input, publicKey: key }), ['0.42.0 was not scanned']);
  });

  test('are refused where an image is not named by its digest or lacks a platform', () => {
    const manifest = JSON.parse(readFileSync(handOver(releases, { folder: work, input }), 'utf8'));
    manifest.made['0.42.0'].images['konzilo-web'].reference = '127.0.0.1:5000/konzilo/konzilo-web:0.42.0';
    delete manifest.made['0.42.1'].images['konzilo-web'].platforms['linux/arm64'];
    assert.deepEqual(refusalsOf(manifest, { wanted, input, publicKey: key }), [
      '0.42.0: konzilo-web is not named by its digest',
      '0.42.1: konzilo-web is for linux/amd64, not linux/amd64 and linux/arm64',
    ]);
  });

  test('says where what reached a file\'s server is not what was made, by the package\'s SHA-256, or its twin\'s, and the images\' digests', () => {
    const manifest = JSON.parse(readFileSync(handOver(releases, { folder: work, input }), 'utf8'));
    const candidate = { file: 'budgets', version: '0.42.0', package: 'f'.repeat(64), images: [image('b').reference] };
    assert.deepEqual(unlikeMade(manifest, [candidate, { ...candidate, file: 'site' }]), []);
    // A launcher that knows the package's former name alone takes its twin.
    assert.deepEqual(unlikeMade(manifest, [{ file: 'raise', version: '0.42.1', package: 'c'.repeat(64), images: [image('a').reference] }]), []);
    assert.deepEqual(unlikeMade(manifest, [{ ...candidate, package: '0'.repeat(64) }, { ...candidate, file: 'site', images: [image('a').reference] }, { ...candidate, version: '0.43.0' }]), [
      'budgets: the package of 0.42.0 is not the one made',
      'site: the images of 0.42.0 are not those made',
      'budgets: 0.43.0 was not made',
    ]);
  });
});
