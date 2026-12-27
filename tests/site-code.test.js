// A program's copy of a site's code (ADR 0031, ADR 0032, ADR 0011): a site with no templates of
// its own is copied with Konzilo's built-in templates in place, from the release in use, and one
// with templates of its own as its folder holds them, so that a site and its twin whose built-in
// templates were written out are built from the same files. A site that lists the core or Astro is
// refused before anything is copied. A stand-in for npm on the PATH stands in for the install.

import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { ejectTemplates, templateFiles } from '../src/built-in-templates.js';
import { prepareSiteCode } from '../src/site-code.js';

const filesIn = (folder) => readdirSync(folder, { recursive: true }).filter((path) => !path.startsWith('node_modules') && !path.startsWith('home') && statSync(join(folder, path)).isFile()).sort();
const tree = (folder) => filesIn(folder).map((file) => [file, readFileSync(join(folder, file), 'utf8')]);

describe('a program\'s copy of a site\'s code', () => {
  let root;
  let bin;
  let path;

  before(() => {
    root = mkdtempSync(join(tmpdir(), `konzilo-site-code-${process.pid}-`));
    bin = join(root, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'npm'), '#!/bin/sh\nif [ -f "$(dirname "$0")/fail" ]; then echo "npm error the registry cannot be reached" >&2; exit 1; fi\nmkdir -p node_modules\n');
    chmodSync(join(bin, 'npm'), 0o755);
    path = process.env.PATH;
    process.env.PATH = `${bin}:${path}`;
  });

  after(() => {
    process.env.PATH = path;
    rmSync(root, { recursive: true, force: true });
  });

  // A site's folder as `konzilo new-site` makes it, under `name`.
  const site = (name) => {
    const folder = join(root, name);
    mkdirSync(folder);
    writeFileSync(join(folder, 'package.json'), '{\n  "name": "lantern",\n  "private": true,\n  "engines": { "konzilo": "0.42" }\n}\n');
    writeFileSync(join(folder, '.env'), 'KONZILO_SITE=lantern\n');
    return folder;
  };

  test('lays the built-in templates into the copy of a site with none of its own, and nothing over its own files', async () => {
    const folder = site('built-in');
    const work = join(root, 'work-built-in');
    await prepareSiteCode(work, folder);
    assert.deepEqual(filesIn(join(work, 'site')), [...templateFiles(), 'package.json'].sort());
    assert.equal(readFileSync(join(work, 'site/package.json'), 'utf8'), readFileSync(join(folder, 'package.json'), 'utf8'));
    assert.equal(existsSync(join(folder, 'src')), false, 'the site\'s own folder is left as it is');
  });

  // A developer's copy (bin/konzilo-develop.js) runs Astro on the site's own content, as the
  // programs never do, since theirs reaches them as source.
  test('copies the site\'s content and demo content only where asked', async () => {
    const folder = site('with-content');
    for (const path of ['content/posts/a.md', 'demo-content/posts/b.md']) {
      mkdirSync(join(folder, path, '..'), { recursive: true });
      writeFileSync(join(folder, path), 'a post\n');
    }
    await prepareSiteCode(join(root, 'work-programs'), folder);
    assert.ok(!filesIn(join(root, 'work-programs/site')).some((path) => path.includes('content/')));
    await prepareSiteCode(join(root, 'work-developer'), folder, { content: true });
    assert.deepEqual(filesIn(join(root, 'work-developer/site')).filter((path) => path.includes('content/')), ['content/posts/a.md', 'demo-content/posts/b.md']);
  });

  // Every program builds a site from such a copy and the content repository, which eject leaves
  // as it is: the same files before and after, so that every post, one saved in the editor among
  // them, builds alike once the built-in templates are written out.
  test('copies the same files for a site and its twin whose built-in templates were written out', async () => {
    const running = site('running');
    const ejected = site('ejected');
    ejectTemplates(ejected);
    await prepareSiteCode(join(root, 'work-running'), running);
    await prepareSiteCode(join(root, 'work-ejected'), ejected);
    assert.deepEqual(tree(join(root, 'work-ejected/site')), tree(join(root, 'work-running/site')));
  });

  test('takes a site\'s own templates as its folder holds them, a change to a component among them', async () => {
    const own = site('own');
    ejectTemplates(own);
    writeFileSync(join(own, 'src/components/Cards.astro'), '<p>Cards of the site\'s own</p>\n');
    const work = join(root, 'work-own');
    await prepareSiteCode(work, own);
    assert.equal(readFileSync(join(work, 'site/src/components/Cards.astro'), 'utf8'), '<p>Cards of the site\'s own</p>\n');
  });

  test('leaves no page of an earlier copy\'s templates in a copy of the built-in ones', async () => {
    const folder = site('switched');
    const work = join(root, 'work-switched');
    ejectTemplates(folder);
    writeFileSync(join(folder, 'src/pages/prices.astro'), '<p>Prices</p>\n');
    await prepareSiteCode(work, folder);
    assert.ok(existsSync(join(work, 'site/src/pages/prices.astro')));
    for (const entry of ['astro.config.mjs', 'site-description.json', 'src']) rmSync(join(folder, entry), { recursive: true });
    await prepareSiteCode(work, folder);
    assert.equal(existsSync(join(work, 'site/src/pages/prices.astro')), false);
    assert.deepEqual(filesIn(join(work, 'site')), [...templateFiles(), 'package.json'].sort());
  });

  // Astro's dev server starts again for its configuration written anew, though it says the same, and
  // answers nobody meanwhile, so that another command that makes the same copy ready leaves it be.
  for (const [whose, eject] of [['the built-in templates', () => {}], ['templates of the site\'s own', ejectTemplates]]) {
    test(`leaves each file of ${whose} that is as it was as it stands, and brings what has changed`, async () => {
      const name = `again-${eject.name || 'built-in'}`;
      const folder = site(name);
      eject(folder);
      mkdirSync(join(folder, 'scripts'));
      writeFileSync(join(folder, 'scripts/quote " * [a].mjs'), 'export default 1;\n');
      writeFileSync(join(folder, 'scripts/changed.mjs'), 'export default 1;\n');
      writeFileSync(join(folder, 'scripts/run.sh'), 'exit 0\n');
      const work = join(root, `work-${name}`);
      await prepareSiteCode(work, folder, { content: true });
      const stands = () => new Map(filesIn(join(work, 'site')).map((path) => {
        const { ino, mtimeMs, ctimeMs } = statSync(join(work, 'site', path));
        return [path, `${ino}:${mtimeMs}:${ctimeMs}`];
      }));
      const before = stands();
      writeFileSync(join(folder, 'scripts/changed.mjs'), 'export default 2;\n');
      chmodSync(join(folder, 'scripts/run.sh'), 0o755);
      // As a script of the site's may leave the copy.
      writeFileSync(join(work, 'site/src/layouts/Site.astro'), 'changed\n');
      await prepareSiteCode(work, folder, { content: true });
      const after = stands();
      assert.deepEqual([...after.keys()], [...before.keys()]);
      assert.deepEqual([...after].filter(([path, stood]) => stood !== before.get(path)).map(([path]) => path), ['scripts/changed.mjs', 'scripts/run.sh', 'src/layouts/Site.astro']);
      assert.equal(readFileSync(join(work, 'site/scripts/changed.mjs'), 'utf8'), 'export default 2;\n');
      assert.notEqual(statSync(join(work, 'site/scripts/run.sh')).mode & 0o100, 0);
      assert.notEqual(readFileSync(join(work, 'site/src/layouts/Site.astro'), 'utf8'), 'changed\n');
    });
  }

  // The builder, the live preview and the data sources each have such a copy at every start, and
  // `konzilo dev` one with the site's content. A page left there would be built, and be public.
  for (const [who, options] of [['the builder, the live preview and the data sources', {}], ['konzilo dev', { content: true }]]) {
    test(`leaves in the copy of ${who} nothing the site's folder no longer holds`, async () => {
      const name = options.content ? 'developer' : 'programs';
      const own = site(`gone-${name}`);
      ejectTemplates(own);
      const taken = ['src/pages/prices.astro', 'src/layouts/Prices.astro', 'public/price-list.pdf', 'sources/prices.js'];
      for (const path of taken) {
        mkdirSync(join(own, path, '..'), { recursive: true });
        writeFileSync(join(own, path), '<p>Prices</p>\n');
      }
      const work = join(root, `work-gone-${name}`);
      await prepareSiteCode(work, own, options);
      for (const path of taken) assert.ok(existsSync(join(work, 'site', path)), path);
      mkdirSync(join(work, 'site/content/posts'), { recursive: true });
      writeFileSync(join(work, 'site/content/posts/a.md'), 'a post\n');
      for (const path of taken) rmSync(join(own, path));
      await prepareSiteCode(work, own, options);
      for (const path of taken) assert.equal(existsSync(join(work, 'site', path)), false, path);
      assert.deepEqual(filesIn(join(work, 'site')).filter((path) => !path.startsWith('content/')), [...templateFiles(), 'package.json'].sort());
      assert.equal(existsSync(join(work, 'site/content/posts/a.md')), !options.content, 'the content a program is given stays, and that of the site\'s own folder is as the folder has it');
    });
  }

  // A copy an earlier release made says nothing of what an install made in it (prepare-site.sh), so
  // it is installed once more, and goes on as it was where that fails, which the log then tells.
  test('lays the built-in templates into a copy an earlier release made, also where its new install fails, and says so', async (t) => {
    const folder = site('older');
    const work = join(root, 'work-older');
    await prepareSiteCode(work, folder);
    rmSync(join(work, 'site/node_modules/.konzilo-made-by-install'));
    writeFileSync(join(work, 'site/src/pages/of-an-earlier-release.astro'), '<p>Gone</p>\n');
    const said = t.mock.method(console, 'error', () => {});
    const whole = [...templateFiles(), 'package.json'].sort();
    writeFileSync(join(bin, 'fail'), '');
    try {
      await prepareSiteCode(work, folder);
    } finally {
      rmSync(join(bin, 'fail'));
    }
    assert.deepEqual(filesIn(join(work, 'site')), whole);
    assert.match(said.mock.calls.map(({ arguments: [line] }) => line).join('\n'), /the registry cannot be reached[^]*could not be installed anew/);
    said.mock.resetCalls();
    await prepareSiteCode(work, folder);
    assert.deepEqual(filesIn(join(work, 'site')), whole);
    assert.equal(said.mock.callCount(), 0);
  });

  test('refuses a site that lists the core or Astro, naming the line, and copies nothing', async () => {
    const folder = site('listed');
    writeFileSync(join(folder, 'package.json'), '{\n  "name": "lantern",\n  "dependencies": {\n    "@konzilo/core": "file:vendor/konzilo-core-1.0.0.tgz"\n  }\n}\n');
    const work = join(root, 'work-listed');
    await assert.rejects(prepareSiteCode(work, folder), { message: 'package.json:4: "@konzilo/core" comes from Konzilo\'s images, as "astro" does, never from a site\'s own packages: remove "@konzilo/core": "file:vendor/konzilo-core-1.0.0.tgz" from "dependencies"' });
    assert.equal(existsSync(join(work, 'site')), false);
  });
});
