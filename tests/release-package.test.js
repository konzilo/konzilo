// A release's package under its name and under its former one, as the launcher takes it
// (src/launcher/release-package.js, ADR 0011): by its own name where the release has it, else by the
// former; into one place in the release store, which an earlier launcher's path leads to as well; and
// found in a store an earlier launcher filled. And its files lie in the store where the guide says
// (compose/README.md), since a site's own scripts read them there.

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { listedReleases, releasesIn } from '../src/launcher/address.js';
import { FORMER, PACKAGE } from '../src/launcher/release-package.js';
import { commandOf, fetchRelease } from '../src/launcher/store.js';
import { makeRelease, releaseAddress, signingKey } from './lib/launcher-releases.js';

const VERSION = '0.45.0';
// A release as an address lists it, with a file of each of `names`, each beside its signature's bundle.
const listed = (...names) => [{ tag_name: `v${VERSION}`, assets: names.flatMap((name) => [name, `${name}.sigstore.json`]).map((name) => ({ name, browser_download_url: `https://example.org/${name}` })) }];
const COMPOSE = `konzilo-compose-${VERSION}.tgz`;
const takenOf = (list) => releasesIn(list).map(({ files }) => Object.keys(files).filter((name) => !name.endsWith('.json')));

describe('the package the launcher takes of a release', () => {
  test('is the one of the package\'s name where the release has it, and else the one of its former name', () => {
    assert.deepEqual(takenOf(listed('konzilo-core-0.45.0.tgz', 'kntnt-konzilo-0.45.0.tgz', COMPOSE)), [['konzilo-core-0.45.0.tgz', COMPOSE]]);
    assert.deepEqual(takenOf(listed('konzilo-core-0.45.0.tgz', COMPOSE)), [['konzilo-core-0.45.0.tgz', COMPOSE]]);
    assert.deepEqual(takenOf(listed('kntnt-konzilo-0.45.0.tgz', COMPOSE)), [['kntnt-konzilo-0.45.0.tgz', COMPOSE]]);
  });

  test('is none where the release has neither, signed', () => {
    const [release] = listed('konzilo-core-0.45.0.tgz', COMPOSE);
    assert.deepEqual(releasesIn([{ ...release, assets: release.assets.filter(({ name }) => name !== 'konzilo-core-0.45.0.tgz.sigstore.json') }]), []);
    assert.deepEqual(releasesIn(listed(COMPOSE)), []);
  });
});

describe('a release in the store', () => {
  let folder;
  let key;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-release-package-${process.pid}-`));
    key = signingKey();
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  // The store named `name` with the release that attaches `packages`, `as` the files it is fetched by.
  const taken = async (name, packages, as = (release) => release) => {
    const releases = join(folder, `${name}-out`);
    makeRelease({ folder: releases, version: VERSION, key, packages });
    const address = await releaseAddress({ folder: releases, published: [`v${VERSION}`] });
    try {
      const store = join(folder, name);
      const { releases: [release] } = await listedReleases({ address: address.address });
      await fetchRelease({ store, release: as(release, address), key: key.publicKey });
      return { store, modules: join(store, 'releases', VERSION, 'cli/node_modules') };
    } finally {
      await address.close();
    }
  };
  const nameAt = (path) => JSON.parse(readFileSync(join(path, 'package.json'), 'utf8')).name;

  for (const [what, name] of [['its name', PACKAGE], ['its former name', FORMER]]) {
    test(`taken by ${what}, has its command at the path of its name, to which the path of the former leads too`, async () => {
      const { store, modules } = await taken(`by-${name.slice(1).replace('/', '-')}`, [name]);
      assert.equal(commandOf(store, VERSION), join(modules, '@konzilo/core/bin/konzilo.js'));
      assert.equal(nameAt(join(modules, '@konzilo/core')), name);
      assert.equal(realpathSync(join(modules, '@kntnt/konzilo')), realpathSync(join(modules, '@konzilo/core')));
    });
  }

  test('has its files where the guide says a site\'s own script finds them', async () => {
    const { store } = await taken('by-the-guide', [PACKAGE, FORMER]);
    const [, part] = readFileSync(new URL('../compose/README.md', import.meta.url), 'utf8').split("### Where a release's files lie\n");
    const paths = [...part.split('\n### ')[0].matchAll(/^\| (`.*?`) \|/gm)].flatMap(([, cell]) => [...cell.matchAll(/`([^`]+)`/g)].map(([, path]) => path.replaceAll('X.Y.Z', VERSION)));
    assert.equal(paths.length, 5);
    for (const path of paths) assert.ok(existsSync(join(store, path.startsWith('releases/') ? path : `releases/${VERSION}/${path}`)), path);
    assert.equal(nameAt(join(store, 'releases', VERSION, 'cli/node_modules/@konzilo/core')), PACKAGE);
  });

  test('that an earlier launcher took, which knows the former path alone, has its command found there', async () => {
    const { store, modules } = await taken('earlier', [FORMER]);
    unlinkSync(join(modules, '@kntnt/konzilo'));
    renameSync(join(modules, '@konzilo/core'), join(modules, '@kntnt/konzilo'));
    assert.equal(commandOf(store, VERSION), join(modules, '@kntnt/konzilo/bin/konzilo.js'));
  });

  test('is refused where the package\'s own manifest has the other name than its file', async () => {
    const twinAsIt = (release) => ({ ...release, files: Object.fromEntries(Object.entries(release.files).map(([name, url]) => [name.replace('konzilo-core', 'kntnt-konzilo'), url])) });
    await assert.rejects(taken('mixed', [PACKAGE], twinAsIt), /kntnt-konzilo-0\.45\.0\.tgz, though signed, is not the package of @kntnt\/konzilo 0\.45\.0/);
  });
});
