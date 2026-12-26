// Core releases as the launcher's tests make them (src/launcher/): signed by a key a test makes, in
// the form cosign's sign-blob writes, and listed by a release address a test serves on the loopback,
// in the form GitHub's list of releases answers, so that nothing reaches GitHub in a test.

import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { FORMER, packageFile, PACKAGE } from '../../src/launcher/release-package.js';
import { tar } from './tar.js';

const VERSIONS = fileURLToPath(new URL('../../scripts/versions', import.meta.url));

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

// The release `version` of a stand-in core, in `folder`/v<version>/, as a release attaches its files,
// each signed by `key`: its package, `konzilo-core-<version>.tgz`, and the twin of it under the
// package's former name, or, where `packages` names one of the two, that alone, whose command,
// bin/konzilo.js, prints what it was given as JSON, { version, args, cwd, node, pid, env }, the launcher's settings of
// it among them, and `launcherNode`, the launcher's Node where it says one, or its version alone with
// --version, then runs on until the file after `--wait`,
// or the one STAND_IN_WAITS names, is there where one is given, and exits with the number after
// `--exit` where one is given; and its Compose files,
// `konzilo-compose-<version>.tgz`, with the Node they pin, `node` (NODE_RELEASE), and a lock of no
// dependencies. `change` names a file whose bytes change after it is signed, as on its way.
export function makeRelease({ folder, version, key, node = '26.15.0', change, packages = [PACKAGE, FORMER] }) {
  const at = join(folder, `v${version}`);
  mkdirSync(at, { recursive: true });
  const command = [
    '#!/usr/bin/env node',
    `const said = { version: ${JSON.stringify(version)}, args: process.argv.slice(2), cwd: process.cwd(), node: process.execPath, pid: process.pid, env: {} };`,
    'for (const name of ["KONZILO_RELEASE", "KONZILO_CORE", "KONZILO_STORE", "KONZILO_SITE_DIR", "KONZILO_SITE", "KONZILO_RELEASE_ADDRESS"]) said.env[name] = process.env[name] ?? null;',
    'if (process.env.KONZILO_LAUNCHER_NODE) said.launcherNode = process.env.KONZILO_LAUNCHER_NODE;',
    'if (process.env.STAND_IN_READS) { said.holds = process.env.KONZILO_HOLDS_SITE; const { readFileSync } = await import("node:fs"); try { said.read = readFileSync(Number(process.env.STAND_IN_READS), "utf8"); } catch { said.read = null; } }',
    'process.stdout.write(process.argv.includes("--version") ? `${said.version}\\n` : `${JSON.stringify(said)}\\n`);',
    'const at = process.argv.indexOf("--wait");',
    'const wait = at < 0 ? process.env.STAND_IN_WAITS : process.argv[at + 1];',
    'if (wait) { const { existsSync } = await import("node:fs"); while (!existsSync(wait)) await new Promise((done) => setTimeout(done, 20)); }',
    'const exit = process.argv.indexOf("--exit");',
    'process.exitCode = exit < 0 ? 0 : Number(process.argv[exit + 1]);',
  ].join('\n');
  const manifest = { version, type: 'module', bin: { konzilo: './bin/konzilo.js' }, dependencies: {} };
  const [name] = packages;
  const lock = { name, version, lockfileVersion: 3, requires: true, packages: { '': { name, version, dependencies: {} } } };
  const files = {
    ...Object.fromEntries(packages.map((one) => [packageFile(one, version), gzipSync(tar([
      { name: 'package/package.json', body: `${JSON.stringify({ name: one, ...manifest }, null, 2)}\n` },
      { name: 'package/bin/konzilo.js', body: `${command}\n` },
    ]))])),
    [`konzilo-compose-${version}.tgz`]: gzipSync(tar([
      { name: 'versions.env', body: `NODE_RELEASE=${node}\nNODE_DIGEST=${'4'.repeat(64)}\n` },
      { name: 'scripts/versions', body: readFileSync(VERSIONS, 'utf8') },
      { name: 'package-lock.json', body: `${JSON.stringify(lock, null, 2)}\n` },
      { name: 'compose/compose.yaml', body: `# The Compose file of Konzilo ${version}'s release: a stand-in.\nname: \${KONZILO_SITE}\n` },
      { name: 'compose/server.yaml', body: `# The server overlay of Konzilo ${version}'s release: a stand-in.\n` },
    ])),
  };
  for (const [name, bytes] of Object.entries(files)) {
    writeFileSync(join(at, name), bytes);
    key.sign(join(at, name));
    if (change === name) writeFileSync(join(at, name), Buffer.concat([bytes, Buffer.from('changed')]));
  }
  return at;
}

// A release address on the loopback, listing the releases in `folder` that `published` names, by
// their tags, as GitHub's list of a repository's releases answers, newest first, `perPage` a page
// with a link to the next, and serving each release's files from `folder`. `prerelease` and `draft`
// name tags GitHub would mark so. { address, port, asked, published, publish(tag), withdraw(tag),
// close() }, `asked` the paths asked for, in order.
export async function releaseAddress({ folder, published = [], prerelease = [], draft = [], perPage = 100 }) {
  const asked = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://address');
    asked.push(`${url.pathname}${url.search}`);
    if (url.pathname === '/releases') {
      const tags = [...state.published].reverse();
      const page = Number(url.searchParams.get('page') ?? 1);
      const listed = tags.slice((page - 1) * perPage, page * perPage).map((tag) => ({
        tag_name: tag,
        name: tag,
        draft: draft.includes(tag),
        prerelease: prerelease.includes(tag),
        assets: existsSync(join(folder, tag)) ? readdirSync(join(folder, tag)).map((name) => ({ name, browser_download_url: `http://${request.headers.host}/download/${tag}/${name}` })) : [],
      }));
      if (page * perPage < tags.length) response.setHeader('link', `<http://${request.headers.host}/releases?page=${page + 1}>; rel="next", <http://${request.headers.host}/releases?page=${Math.ceil(tags.length / perPage)}>; rel="last"`);
      response.setHeader('content-type', 'application/json');
      return response.end(JSON.stringify(listed));
    }
    const [, tag, name] = /^\/download\/([^/]+)\/([^/]+)$/.exec(url.pathname) ?? [];
    if (tag && existsSync(join(folder, tag, name))) return response.end(readFileSync(join(folder, tag, name)));
    response.statusCode = 404;
    return response.end();
  });
  const state = { published: [...published] };
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return {
    address: `http://127.0.0.1:${server.address().port}/releases`,
    port: server.address().port,
    asked,
    get published() {
      return state.published;
    },
    publish: (tag) => state.published.push(tag),
    withdraw: (tag) => {
      state.published = state.published.filter((one) => one !== tag);
    },
    close: () => new Promise((done) => {
      server.closeAllConnections();
      server.close(done);
    }),
  };
}

// An address on the loopback where nothing answers: a port that was free a moment ago.
export async function silentAddress() {
  const server = createServer();
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address();
  await new Promise((done) => server.close(done));
  return `http://127.0.0.1:${port}/releases`;
}
