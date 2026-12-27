// A release's package under its name and under its former one, as the launcher takes it
// (src/launcher/release-package.js, ADR 0011): by its own name where the release has it, else by the
// former; into one place in the release store, which an earlier launcher's path leads to as well; and
// found in a store an earlier launcher filled. And its files lie in the store where the guide says
// (compose/README.md), since a site's own scripts read them there.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { listedReleases, releasesIn } from '../src/launcher/address.js';
import { launch } from '../src/launcher/main.js';
import { FORMER, PACKAGE } from '../src/launcher/release-package.js';
import { commandOf, fetchRelease } from '../src/launcher/store.js';
import { makeRelease, releaseAddress, signingKey, silentAddress } from './lib/launcher-releases.js';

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

  describe('that an earlier launcher took, which knows the former path alone,', () => {
    const earlier = async (name) => {
      const { store, modules } = await taken(name, [FORMER]);
      unlinkSync(join(modules, '@kntnt/konzilo'));
      renameSync(join(modules, '@konzilo/core'), join(modules, '@kntnt/konzilo'));
      rmSync(join(modules, '@konzilo'), { recursive: true });
      return { store, modules };
    };
    // As a site's own script finds the package, by the guide.
    const found = (modules) => createRequire(join(modules, '@konzilo/core/package.json')).resolve('@konzilo/core/package.json');
    const COMMAND = fileURLToPath(new URL('../bin/konzilo.js', import.meta.url));

    test('has its command found there', async () => {
      const { store, modules } = await earlier('earlier');
      assert.equal(commandOf(store, VERSION), join(modules, '@kntnt/konzilo/bin/konzilo.js'));
      assert.throws(() => found(modules), { code: 'MODULE_NOT_FOUND' });
    });

    test('is found by its own name once this launcher has run, whichever release it runs', async () => {
      const { store, modules } = await earlier('launched');
      const keyFile = join(folder, 'key.pub');
      writeFileSync(keyFile, key.publicKey);
      const env = { PATH: process.env.PATH, KONZILO_STORE: store, KONZILO_RELEASE_ADDRESS: await silentAddress(), KONZILO_SIGNING_PUBLIC_KEY: keyFile };
      for (let time = 0; time < 2; time += 1) {
        const { command } = await launch({ args: ['--version'], cwd: folder, env, say: () => {} });
        assert.equal(realpathSync(command), realpathSync(join(modules, '@kntnt/konzilo/bin/konzilo.js')));
        assert.equal(found(modules), realpathSync(join(modules, '@kntnt/konzilo/package.json')));
      }
    });

    // The launcher is renewed by a person alone, and the releases it takes go on coming.
    test('is found by its own name once its own command has run, though the launcher is not renewed', async () => {
      const { store, modules } = await earlier('ran');
      const version = execFileSync(process.execPath, [COMMAND, '--version'], { cwd: folder, env: { ...process.env, KONZILO_STORE: store, KONZILO_RELEASE: VERSION }, encoding: 'utf8' });
      assert.match(version, /^\d+\.\d+\.\d+/);
      assert.equal(found(modules), realpathSync(join(modules, '@kntnt/konzilo/package.json')));
    });

    test('has its command run all the same where the store takes no file', { skip: process.getuid() === 0 && 'root writes everywhere' }, async () => {
      const { store, modules } = await earlier('closed');
      chmodSync(modules, 0o555);
      try {
        const env = { ...process.env, KONZILO_STORE: store, KONZILO_RELEASE: VERSION };
        assert.match(execFileSync(process.execPath, [COMMAND, '--version'], { cwd: folder, env, encoding: 'utf8' }), /^\d+\.\d+\.\d+/);
        assert.ok(!existsSync(join(modules, '@konzilo')));
      } finally {
        chmodSync(modules, 0o755);
      }
    });
  });

  test('is refused where the package\'s own manifest has the other name than its file', async () => {
    const twinAsIt = (release) => ({ ...release, files: Object.fromEntries(Object.entries(release.files).map(([name, url]) => [name.replace('konzilo-core', 'kntnt-konzilo'), url])) });
    await assert.rejects(taken('mixed', [PACKAGE], twinAsIt), /kntnt-konzilo-0\.45\.0\.tgz, though signed, is not the package of @kntnt\/konzilo 0\.45\.0/);
  });
});
