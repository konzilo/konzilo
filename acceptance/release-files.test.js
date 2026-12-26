// A release's files, its package, the package's twin and its Compose files, signed by cosign with a key the test makes,
// as a release signs them (scripts/images.js), and checked as Konzilo's command checks what it takes,
// by Node's own crypto (src/launcher/signatures.js): against the public half of the key that signed
// them each checks; against the core's maintainers' key, which did not sign them, and where a file
// changed after it was signed, Konzilo's command takes nothing of the release, which a release
// address on the loopback lists as GitHub would. The key, the release store and the address go with
// the run.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { pins, signFiles, writeComposeAsset } from '../scripts/images.js';
import { makeTwin } from '../scripts/package-twin.js';
import { takeTurn } from '../scripts/turn.js';
import { cosignImage } from '../src/core-signatures.js';
import { checkFile } from '../src/launcher/signatures.js';
import { releaseAddress } from '../tests/lib/launcher-releases.js';

const core = fileURLToPath(new URL('../', import.meta.url));

// The machine's one turn, before anything starts, where the run has none (scripts/turn.js).
await takeTurn();

const { version } = JSON.parse(readFileSync(join(core, 'package.json'), 'utf8'));
const release = `v${version}`;
// The files it takes, or an earlier command of Konzilo's does: the twin, below 1.0.0 alone.
const files = [`konzilo-compose-${version}.tgz`, `konzilo-core-${version}.tgz`, ...(version.startsWith('0.') ? [`kntnt-konzilo-${version}.tgz`] : [])];
const references = Object.fromEntries(['web', 'builder', 'service', 'typesense', 'backup'].map((role, at) => [`konzilo-${role}`, `ghcr.io/konzilo/konzilo-${role}:${version}@sha256:${String(at + 1).repeat(64)}`]));
const escaped = (text) => text.replaceAll('.', '\\.');

const run = (command, args, { cwd = core, env = process.env } = {}) => spawnSync(command, args, { cwd, env, encoding: 'utf8' });

describe('a release\'s files, signed by cosign and checked by Konzilo\'s command', () => {
  let folder;
  let releases;
  let address;
  let elsewhere;
  let store;
  const password = process.env.COSIGN_PASSWORD;

  // Konzilo's command outside a site's folder, which takes the newest release the address lists,
  // checked against `key`'s file, else the core's maintainers': { status, stderr }. It runs beside
  // the test, whose address answers it, which a run that waited for it would keep from answering.
  const launched = (key) => new Promise((done, fail) => {
    const env = { ...process.env, KONZILO_RELEASE_ADDRESS: address.address, KONZILO_STORE: store };
    for (const name of ['KONZILO_SIGNING_PUBLIC_KEY', 'KONZILO_CHECKOUT', 'KONZILO_CORE', 'KONZILO_SITE_DIR', 'KONZILO_RELEASE']) delete env[name];
    if (key) env.KONZILO_SIGNING_PUBLIC_KEY = key;
    const child = spawn(process.execPath, [join(core, 'src/launcher/main.js'), '--version'], { cwd: elsewhere, env, stdio: ['ignore', 'ignore', 'pipe'] });
    const said = [];
    child.stderr.on('data', (chunk) => said.push(chunk));
    child.on('error', fail);
    child.on('close', (status) => done({ status, stderr: Buffer.concat(said).toString('utf8') }));
  });
  const taken = () => (existsSync(join(store, 'releases')) ? readdirSync(join(store, 'releases')).filter((name) => /^\d+\.\d+\.\d+$/.test(name)) : []);

  before(async () => {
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
    const pack = join(releases, release, `konzilo-core-${version}.tgz`);
    signFiles({ files: [pack, makeTwin(pack), asset].filter(Boolean), key: join(folder, 'keys', 'cosign.key') });
    address = await releaseAddress({ folder: releases, published: [release] });
    elsewhere = join(folder, 'elsewhere');
    store = join(folder, 'store');
    mkdirSync(elsewhere);
  }, { timeout: 600_000 });

  after(async () => {
    if (password === undefined) delete process.env.COSIGN_PASSWORD;
    else process.env.COSIGN_PASSWORD = password;
    await address?.close();
    rmSync(folder, { recursive: true, force: true });
  });

  test('writes the bundle of each file\'s signature beside it', () => {
    assert.deepEqual(readdirSync(join(releases, release)).sort(), files.flatMap((name) => [name, `${name}.sigstore.json`]).sort());
    const bundle = JSON.parse(readFileSync(join(releases, release, `konzilo-compose-${version}.tgz.sigstore.json`), 'utf8'));
    assert.match(bundle.mediaType, /^application\/vnd\.dev\.sigstore\.bundle\.v0\.3\+json$/);
    assert.equal(bundle.messageSignature.messageDigest.algorithm, 'SHA2_256');
  });

  test('refuses the files against the core\'s maintainers\' key, which did not sign them, and takes nothing', async () => {
    const refused = await launched();
    assert.equal(refused.status, 1, refused.stderr);
    assert.match(refused.stderr, new RegExp(`^konzilo: konzilo-core-${escaped(version)}\\.tgz is not signed by the key it is checked against`, 'm'));
    assert.deepEqual(taken(), []);
  });

  test('checks each file against the public half of the key that signed it, as Konzilo\'s command checks what it takes', () => {
    const key = readFileSync(join(folder, 'keys', 'cosign.pub'), 'utf8');
    for (const name of files) assert.doesNotThrow(() => checkFile({ file: join(releases, release, name), key }), name);
  });

  test('refuses a Compose file changed after it was signed, and takes nothing', async () => {
    appendFileSync(join(releases, release, `konzilo-compose-${version}.tgz`), 'changed on its way');
    const refused = await launched(join(folder, 'keys', 'cosign.pub'));
    assert.equal(refused.status, 1, refused.stderr);
    assert.match(refused.stderr, new RegExp(`^konzilo: konzilo-compose-${escaped(version)}\\.tgz does not match the bundle of its signature`, 'm'));
    assert.deepEqual(taken(), []);
  });
});
