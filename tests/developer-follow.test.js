// A developer's copy of the site's folder in Konzilo's image (ADR 0011): `konzilo dev` runs Astro's
// dev server in a copy that follows the site's folder, so that a save there reaches the dev server,
// which reloads; and `konzilo run` and `konzilo build` give back to the site's folder what they wrote
// in the copy, so that a script of the site's own writes where the developer looks.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';

import { filesOf, followSite, writeBack } from '../src/developer/follow.js';

let root;
before(() => {
  root = mkdtempSync(join(tmpdir(), 'konzilo-follow-'));
});
after(() => rmSync(root, { recursive: true, force: true }));

const write = (folder, path, text) => {
  mkdirSync(dirname(join(folder, path)), { recursive: true });
  writeFileSync(join(folder, path), text);
};
const read = (folder, path) => readFileSync(join(folder, path), 'utf8');
const until = async (holds, what) => {
  const by = Date.now() + 5000;
  while (!holds()) {
    if (Date.now() > by) assert.fail(`not within 5 s: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

// Two folders with a file each, the copy holding what the site's folder does not, as Konzilo's
// built-in templates laid in.
function pair(name) {
  const site = join(root, name, 'site');
  const copy = join(root, name, 'copy');
  write(site, 'content/posts/a.md', 'first\n');
  write(site, 'package.json', '{}\n');
  write(copy, 'content/posts/a.md', 'first\n');
  write(copy, 'package.json', '{}\n');
  write(copy, 'src/pages/index.astro', 'built-in\n');
  return { site, copy };
}

test('lists a folder\'s files, leaving out what is never the site\'s own code or content', () => {
  const { site } = pair('lists');
  for (const path of ['node_modules/x/index.js', '.git/HEAD', 'dist/index.html', '.astro/data.json', '.env', 'server.env', 'local-secrets/account-password']) write(site, path, 'x');
  assert.deepEqual([...filesOf(site).keys()].sort(), ['content/posts/a.md', 'package.json']);
});

test('follows a save, a new file and a removal in the site\'s folder, and leaves the copy\'s own files', async () => {
  const { site, copy } = pair('follows');
  const heard = [];
  const stop = followSite({ site, copy, every: 20, changed: (paths) => heard.push(...paths) });
  try {
    write(site, 'content/posts/a.md', 'saved\n');
    write(site, 'content/posts/b.md', 'new\n');
    await until(() => existsSync(join(copy, 'content/posts/b.md')) && read(copy, 'content/posts/a.md') === 'saved\n', 'the save and the new file');
    rmSync(join(site, 'content/posts/b.md'));
    await until(() => !existsSync(join(copy, 'content/posts/b.md')), 'the removal');
    assert.equal(read(copy, 'src/pages/index.astro'), 'built-in\n', 'the copy\'s own file stays');
    assert.deepEqual([...new Set(heard)].sort(), ['content/posts/a.md', 'content/posts/b.md']);
  } finally {
    stop();
  }
});

test('gives back to the site\'s folder what a run wrote, changed or removed in the copy, and nothing it did not touch', () => {
  const { site, copy } = pair('gives-back');
  write(site, 'notes.txt', 'kept\n');
  write(copy, 'notes.txt', 'kept\n');
  const before = filesOf(copy);
  write(copy, 'generated/list.json', '[]\n');
  write(copy, 'content/posts/a.md', 'rewritten\n');
  rmSync(join(copy, 'notes.txt'));
  write(copy, 'node_modules/.cache/x', 'cache\n');
  write(copy, 'src/pages/index.astro', 'changed by the run\n');
  const given = writeBack({ copy, site, before, laid: ['src'] });
  assert.deepEqual(given.sort(), ['content/posts/a.md', 'generated/list.json', 'notes.txt']);
  assert.equal(read(site, 'generated/list.json'), '[]\n');
  assert.equal(read(site, 'content/posts/a.md'), 'rewritten\n');
  assert.ok(!existsSync(join(site, 'notes.txt')));
  assert.ok(!existsSync(join(site, 'node_modules')));
  assert.ok(!existsSync(join(site, 'src')), 'the built-in templates laid in stay the copy\'s');
});
