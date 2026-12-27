// What a server lets go of its core images (ADR 0013): those of the releases its sites neither run
// nor would be brought back to, by the names of them that the releases' own Compose files have,
// and nothing else that Docker holds.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { dockerOf } from '../src/archive/compose-project.js';
import { holdRelease, recordFailed, recordUse, storedReleases } from '../src/launcher/store.js';
import { removeOldImages } from '../src/update/old-images.js';

const digest = (one) => `sha256:${one.repeat(64)}`;
const image = (name, one) => `registry.example/konzilo/konzilo-${name}@${digest(one)}`;

// A store with the releases `releases`, each { web, builder }, the digit its image's digest is made
// of, in a site's folder that ran each of `ran` in turn; and Docker with `held`, whose removal of an
// image in `used` it refuses, as it does one a container uses.
function given(t, { releases, ran = [], held, used = [] }) {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-old-images-${process.pid}-`));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const store = join(folder, 'store');
  const site = join(folder, 'site');
  mkdirSync(site);
  const put = (version, { web, builder }) => {
    const compose = join(store, 'releases', version, 'core', 'compose');
    mkdirSync(compose, { recursive: true });
    writeFileSync(join(store, 'releases', version, 'ready'), `${version}\n`);
    writeFileSync(join(compose, 'compose.yaml'), `services:\n  web:\n    image: registry.example/konzilo/konzilo-web:${version}@${digest(web)}\n  builder:\n    image: registry.example/konzilo/konzilo-builder:${version}@${digest(builder)}\n  forgejo:\n    image: data.example/forgejo:17.0.2@${digest('f')}\n`);
    writeFileSync(join(compose, 'server.yaml'), 'services: {}\n');
  };
  for (const [version, made] of Object.entries(releases)) put(version, made);
  for (const version of ran) recordUse(store, site, version);
  const images = new Set(held);
  const said = [];
  const docker = {
    images: () => [...images],
    removeImage(reference) {
      if (used.includes(reference)) throw new Error(`docker image rm failed (1): Error response from daemon: conflict: unable to delete ${reference} (must be forced) - container 5f2 is using it`);
      images.delete(reference);
    },
  };
  return { store, site, put, images, used, docker, said, tidy: () => removeOldImages({ store, docker, log: (line) => said.push(line) }) };
}

const THREE = { '1.0.0': { web: '1', builder: '2' }, '1.0.1': { web: '3', builder: '4' }, '1.0.2': { web: '5', builder: '6' } };
const FOREIGN = [`data.example/forgejo@${digest('f')}`, `registry.example/konzilo/konzilo-website@${digest('9')}`, `other/konzilo-web@${digest('1')}`];

test('removes the images of a release a site neither runs nor ran before it, and leaves every other image', (t) => {
  const { images, said, tidy } = given(t, { releases: THREE, ran: ['1.0.0', '1.0.1', '1.0.2'], held: [image('web', '1'), image('builder', '2'), image('web', '3'), image('builder', '4'), image('web', '5'), image('builder', '6'), ...FOREIGN] });
  tidy();
  assert.deepEqual([...images], [image('web', '3'), image('builder', '4'), image('web', '5'), image('builder', '6'), ...FOREIGN]);
  assert.deepEqual(said, ['removed 2 images of Konzilo\'s that no release in use here needs any more']);
  tidy();
  assert.equal(said.length, 1, 'says nothing where it removes nothing');
});

test('removes the images of the releases that a server ran before it began to, whose files are gone', (t) => {
  const { images, tidy } = given(t, { releases: { '1.0.1': THREE['1.0.1'], '1.0.2': THREE['1.0.2'] }, ran: ['1.0.1', '1.0.2'], held: [image('web', '8'), image('builder', '9'), image('web', '3'), image('builder', '4'), image('web', '5'), image('builder', '6'), ...FOREIGN] });
  tidy();
  assert.deepEqual([...images], [image('web', '3'), image('builder', '4'), image('web', '5'), image('builder', '6'), ...FOREIGN]);
});

// The line's own run of the command, before there is a site, is recorded as one outside a site's folder.
test('removes the images of the release last run outside a site\'s folder, which need none, and keeps its files', (t) => {
  const { store, images, tidy } = given(t, { releases: THREE, ran: ['1.0.0', '1.0.1', '1.0.2'], held: [image('web', '1'), image('builder', '2'), image('web', '3'), image('web', '5')] });
  recordUse(store, null, '1.0.0');
  tidy();
  assert.deepEqual([...images], [image('web', '3'), image('web', '5')]);
  assert.ok(storedReleases(store).includes('1.0.0'));
});

test('removes those of a release that failed, and keeps an image a release that stays shares with it', (t) => {
  const { store, site, images, tidy } = given(t, { releases: { ...THREE, '1.0.3': { web: '7', builder: '6' } }, ran: ['1.0.1', '1.0.2'], held: [image('web', '3'), image('builder', '4'), image('web', '5'), image('builder', '6'), image('web', '7')] });
  // As the update that has just tried it leaves it: held by its own process.
  holdRelease(store, '1.0.3');
  recordFailed(store, site, '1.0.3', { by: 'trial' });
  tidy();
  assert.deepEqual([...images], [image('web', '3'), image('builder', '4'), image('web', '5'), image('builder', '6')]);
});

test('keeps those of a release an unfinished update took, which it is finished or brought back by', (t) => {
  const { store, images, tidy } = given(t, { releases: THREE, ran: ['1.0.0', '1.0.1'], held: [image('web', '1'), image('web', '3'), image('web', '5')] });
  writeFileSync(join(store, '..', 'update-unfinished'), JSON.stringify({ version: '1.0.2' }));
  tidy();
  assert.equal(images.size, 3);
});

test('fails nothing where Docker refuses an image a container uses, and tries it again later, though the release\'s files are gone', (t) => {
  const one = given(t, { releases: THREE, ran: ['1.0.0', '1.0.1', '1.0.2'], held: [image('web', '1'), image('builder', '2')], used: [image('web', '1')] });
  one.tidy();
  assert.deepEqual([...one.images], [image('web', '1')]);
  assert.match(one.said.join('\n'), /could not be removed, so it takes up room until a later update: .*container 5f2 is using it/);
  rmSync(join(one.store, 'releases', '1.0.0'), { recursive: true });
  one.used.length = 0;
  one.tidy();
  assert.equal(one.images.size, 0);
});

test('fails nothing where Docker or the store cannot be read', (t) => {
  const { store, said } = given(t, { releases: THREE, ran: ['1.0.0', '1.0.1', '1.0.2'], held: [] });
  assert.doesNotThrow(() => removeOldImages({ store, docker: { images() { throw new Error('docker image ls failed (1): no daemon'); } }, log: (line) => said.push(line) }));
  assert.match(said.at(-1), /no daemon/);
});

test('removes on a server, whose Docker lists what it pulled by digests alone only among all its images, also what the updates before this one left', (t) => {
  // Two releases in the store, and the images of one more, whose files went before any image did.
  const { store, site } = given(t, { releases: { '1.0.1': THREE['1.0.1'], '1.0.2': THREE['1.0.2'] }, ran: ['1.0.1', '1.0.2'], held: [] });
  const bin = join(store, '..', 'bin');
  mkdirSync(bin);
  // Docker 29 where it keeps its images by overlay2, which a server's user namespaces bring: an image
  // pulled as <name>:<tag>@<digest> has no tag, and is left out of the list as one of no use. The first
  // of all is the layer of a build, which has neither a name nor a digest.
  const [untagged, tagged] = [[image('web', '1'), image('builder', '2'), image('web', '3'), image('builder', '4'), image('web', '5'), image('builder', '6'), ...FOREIGN], [`data.example/tool@${digest('e')}`]];
  const lines = (list) => list.map((one) => `'${one}'`).join(' ');
  writeFileSync(join(bin, 'docker'), `#!/bin/sh
echo "$*" >>'${join(bin, 'calls')}'
case "$1 $2 $3" in
'image ls --all') printf '%s\\n' '<none>@<none>' ${lines([...untagged, ...tagged])} ;;
'image ls '*) printf '%s\\n' ${lines(tagged)} ;;
esac
`, { mode: 0o755 });
  const said = [];
  removeOldImages({ store, docker: dockerOf({ folder: site, env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } }), log: (line) => said.push(line) });
  assert.deepEqual(readFileSync(join(bin, 'calls'), 'utf8').split('\n').filter((line) => line.startsWith('image rm')), [`image rm ${image('web', '1')}`, `image rm ${image('builder', '2')}`]);
  assert.deepEqual(said, ['removed 2 images of Konzilo\'s that no release in use here needs any more']);
});
