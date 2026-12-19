// A release's files, its package and its Compose files, signed by cosign with a key the test makes,
// as a release signs them (scripts/images.js), and checked by cosign as `new-site --release` checks
// them before it reads them (src/core-signatures.js): a site is made from them against the key's
// public half, and refused, with nothing made, against the core's maintainers' key, which did not
// sign them, and where a file changed after it was signed. The key and the site go with the run.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { pins, signFiles, writeComposeAsset } from '../scripts/images.js';
import { takeTurn } from '../scripts/turn.js';
import { cosignImage } from '../src/core-signatures.js';

const core = fileURLToPath(new URL('../', import.meta.url));

// The machine's one turn, before anything starts, where the run has none (scripts/turn.js).
await takeTurn();

const { version } = JSON.parse(readFileSync(join(core, 'package.json'), 'utf8'));
const release = `v${version}`;
const references = Object.fromEntries(['web', 'builder', 'service', 'typesense', 'backup'].map((role, at) => [`konzilo-${role}`, `ghcr.io/konzilo/konzilo-${role}:${version}@sha256:${String(at + 1).repeat(64)}`]));

const run = (command, args, { cwd = core, env = process.env } = {}) => spawnSync(command, args, { cwd, env, encoding: 'utf8' });

describe('a release\'s files, signed and checked by cosign', () => {
  let folder;
  let releases;
  let sites;
  let env;
  const password = process.env.COSIGN_PASSWORD;

  before(() => {
    folder = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-release-files-')));
    mkdirSync(join(folder, 'keys'));
    process.env.COSIGN_PASSWORD = `test-${process.pid}`;
    const made = run('docker', ['run', '--rm', '--user', `${process.getuid()}:${process.getgid()}`, '--env', 'COSIGN_PASSWORD', '--volume', `${join(folder, 'keys')}:/keys`, '--workdir', '/keys', cosignImage(pins()), 'generate-key-pair']);
    assert.equal(made.status, 0, made.stderr);
    releases = join(folder, 'releases');
    mkdirSync(join(releases, release), { recursive: true });
    const packed = run('npm', ['pack', '--pack-destination', join(releases, release)]);
    assert.equal(packed.status, 0, packed.stderr);
    const asset = writeComposeAsset({ out: join(releases, release), version, references });
    signFiles({ files: [join(releases, release, `kntnt-konzilo-${version}.tgz`), asset], key: join(folder, 'keys', 'cosign.key') });
    sites = join(folder, 'sites');
    mkdirSync(sites);
    env = { ...process.env, KONZILO_RELEASES: pathToFileURL(releases).href };
    delete env.KONZILO_SIGNING_PUBLIC_KEY;
  }, { timeout: 600_000 });

  after(() => {
    if (password === undefined) delete process.env.COSIGN_PASSWORD;
    else process.env.COSIGN_PASSWORD = password;
    rmSync(folder, { recursive: true, force: true });
  });

  test('writes the bundle of each file\'s signature beside it', () => {
    assert.deepEqual(readdirSync(join(releases, release)).sort(), [`kntnt-konzilo-${version}.tgz`, `kntnt-konzilo-${version}.tgz.sigstore.json`, `konzilo-compose-${version}.tgz`, `konzilo-compose-${version}.tgz.sigstore.json`]);
    const bundle = JSON.parse(readFileSync(join(releases, release, `konzilo-compose-${version}.tgz.sigstore.json`), 'utf8'));
    assert.match(bundle.mediaType, /^application\/vnd\.dev\.sigstore\.bundle\.v0\.3\+json$/);
    assert.equal(bundle.messageSignature.messageDigest.algorithm, 'SHA2_256');
  });

  test('refuses the files against the core\'s maintainers\' key, which did not sign them, and makes nothing', () => {
    const made = run(join(core, 'bin/new-site'), ['--release', release, 'beacon'], { cwd: sites, env });
    assert.equal(made.status, 1, made.stderr);
    assert.match(made.stderr, new RegExp(`kntnt-konzilo-${version.replaceAll('.', '\\.')}\\.tgz is not signed by the key .*compose/image-signing-key\\.pub`));
    assert.deepEqual(readdirSync(sites), []);
  });

  test('makes a site from the files against the public half of the key that signed them', () => {
    const made = run(join(core, 'bin/new-site'), ['--release', release, 'beacon'], { cwd: sites, env: { ...env, KONZILO_SIGNING_PUBLIC_KEY: join(folder, 'keys', 'cosign.pub') } });
    assert.equal(made.status, 0, made.stderr);
    assert.ok(existsSync(join(sites, 'beacon', 'vendor', `kntnt-konzilo-${version}.tgz`)));
    assert.match(readFileSync(join(sites, 'beacon', 'vendor/konzilo/compose/compose.yaml'), 'utf8'), new RegExp(`^# The Compose file of Konzilo ${version.replaceAll('.', '\\.')}'s release`));
    rmSync(join(sites, 'beacon'), { recursive: true, force: true });
  });

  test('refuses a Compose file changed after it was signed, and makes nothing', () => {
    appendFileSync(join(releases, release, `konzilo-compose-${version}.tgz`), 'changed on its way');
    const made = run(join(core, 'bin/new-site'), ['--release', release, 'beacon'], { cwd: sites, env: { ...env, KONZILO_SIGNING_PUBLIC_KEY: join(folder, 'keys', 'cosign.pub') } });
    assert.equal(made.status, 1, made.stderr);
    assert.match(made.stderr, new RegExp(`konzilo-compose-${version.replaceAll('.', '\\.')}\\.tgz is not signed by the key .*cosign\\.pub`));
    assert.deepEqual(readdirSync(sites), []);
  });
});
