// What a site's own script did in the copy of the site's code, given back to the site's folder (ADR
// 0011), as if the script had run there: what it wrote, changed or removed, each file whole, and
// nothing that a person has changed there since, nor anything on the strength of a copy that another
// command has had its hands in.

import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { filesOf, partOf } from '../src/developer/follow.js';
import { clearParts, giveBack, standingOf } from '../src/developer/give-back.js';

const ID = '0123456789ab';
let root;
let site;
let copy;
let before;
let stood;

const write = (folder, path, text) => {
  mkdirSync(dirname(join(folder, path)), { recursive: true });
  writeFileSync(join(folder, path), text);
};
const read = (folder, path) => (existsSync(join(folder, path)) ? readFileSync(join(folder, path), 'utf8') : null);
const files = (folder) => readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1)).sort();
const back = (more = {}) => giveBack({ copy, site, before, stood, laid: ['src'], id: ID, ...more });

// A site's folder, and the copy made of it, which holds the built-in templates besides, as the script
// finds them.
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-give-back-')));
  site = join(root, 'site');
  copy = join(root, 'copy');
  stood = null;
  for (const folder of [site, copy]) {
    write(folder, 'content/posts/a.md', 'first\n');
    write(folder, 'content/posts/b.md', 'second\n');
    write(folder, 'notes.txt', 'kept\n');
    write(folder, 'package.json', '{}\n');
  }
  write(copy, 'src/pages/index.astro', 'built-in\n');
  stood = standingOf(site);
  before = filesOf(copy);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test('gives back what a script wrote, changed or removed in the copy, and nothing it did not touch', async () => {
  write(copy, 'generated/list.json', '[]\n');
  write(copy, 'content/posts/a.md', 'rewritten\n');
  rmSync(join(copy, 'notes.txt'));
  write(copy, 'node_modules/.cache/x', 'cache\n');
  write(copy, 'src/pages/index.astro', 'changed by the run\n');
  const { given, left, failed } = await back();
  assert.deepEqual({ given: given.sort(), left, failed }, { given: ['content/posts/a.md', 'generated/list.json', 'notes.txt'], left: [], failed: [] });
  assert.deepEqual(files(site), ['content/posts/a.md', 'content/posts/b.md', 'generated/list.json', 'package.json'], 'the built-in templates laid in stay the copy\'s');
  assert.equal(read(site, 'generated/list.json'), '[]\n');
  assert.equal(read(site, 'content/posts/a.md'), 'rewritten\n');
});

// As where the command that made the copy again emptied it, or is laying the files in once more: before
// the listing, or as it is done.
test('removes and overwrites nothing where another command has made the copy, before it is listed or as it is', async () => {
  const mine = files(site);
  for (const answers of [[false, false], [true, false]]) {
    rmSync(copy, { recursive: true });
    write(copy, 'content/posts/a.md', 'fir');
    write(copy, 'report.txt', 'new\n');
    rmSync(join(site, 'report.txt'), { force: true });
    const asked = [...answers];
    const { given, left } = await back({ sole: () => asked.shift(), still: false });
    assert.deepEqual({ given, left }, { given: ['report.txt'], left: ['content/posts/a.md'] });
    assert.deepEqual(files(site), [...mine, 'report.txt'].sort());
    assert.equal(read(site, 'content/posts/a.md'), 'first\n');
  }
});

// As where a file is moved away and back, which `konzilo dev` takes out of the copy and puts there again.
test('removes no file the copy has again by then', async () => {
  rmSync(join(copy, 'notes.txt'));
  let asked = 0;
  const { given, left } = await back({ sole: () => {
    asked += 1;
    if (asked === 2) write(copy, 'notes.txt', 'kept\n');
    return true;
  } });
  assert.deepEqual({ given, left }, { given: [], left: [] });
  assert.equal(read(site, 'notes.txt'), 'kept\n');
});

test('names what a script removed too, where another worked in the copy and none makes it now', async () => {
  rmSync(join(copy, 'notes.txt'));
  assert.deepEqual(await back({ sole: () => false }), { given: [], left: ['notes.txt'], failed: [] });
  assert.equal(read(site, 'notes.txt'), 'kept\n');
});

test('leaves a file a person has changed, made or removed since, and says nothing of one that holds the same', async () => {
  write(copy, 'content/posts/a.md', 'by the script\n');
  write(site, 'content/posts/a.md', 'by the person\n');
  write(copy, 'content/posts/b.md', 'by the script\n');
  rmSync(join(site, 'content/posts/b.md'));
  write(copy, 'made.txt', 'by the script\n');
  write(site, 'made.txt', 'by the person\n');
  write(copy, 'notes.txt', 'the same\n');
  write(site, 'notes.txt', 'the same\n');
  const { given, left } = await back();
  assert.deepEqual({ given, left: left.sort() }, { given: [], left: ['content/posts/a.md', 'content/posts/b.md', 'made.txt'] });
  assert.equal(read(site, 'content/posts/a.md'), 'by the person\n');
  assert.equal(read(site, 'content/posts/b.md'), null);
  assert.equal(read(site, 'made.txt'), 'by the person\n');
});

// `konzilo dev` takes a file out of the copy that it does not find in the site's folder, and puts it back
// a moment later.
test('says nothing of a save that konzilo dev has not yet brought to the copy, and leaves it', async () => {
  write(copy, 'content/posts/a.md', 'a save\n');
  write(site, 'content/posts/a.md', 'the save after it\n');
  setTimeout(() => write(copy, 'content/posts/a.md', 'the save after it\n'), 300);
  assert.deepEqual(await back(), { given: [], left: [], failed: [] });
  assert.equal(read(site, 'content/posts/a.md'), 'the save after it\n');
});

test('removes no file a person moved away and back, whose copy is gone', async () => {
  renameSync(join(site, 'notes.txt'), join(site, 'aside.txt'));
  rmSync(join(copy, 'notes.txt'));
  await new Promise((go) => setTimeout(go, 20));
  renameSync(join(site, 'aside.txt'), join(site, 'notes.txt'));
  assert.deepEqual(await back(), { given: [], left: ['notes.txt'], failed: [] });
  assert.equal(read(site, 'notes.txt'), 'kept\n');
});

// A Mac's file system, as most are set up, takes the two names for one, and Linux's for two.
test('gives a file the new name a script gave it, by its case alone too', async () => {
  renameSync(join(copy, 'content/posts/a.md'), join(copy, 'content/posts/A.md'));
  const { left, failed } = await back();
  assert.deepEqual({ left, failed }, { left: [], failed: [] });
  assert.deepEqual(files(site), ['content/posts/A.md', 'content/posts/b.md', 'notes.txt', 'package.json']);
  assert.equal(read(site, 'content/posts/A.md'), 'first\n');
});

test('names a file it cannot write, gives back the rest, and leaves no part of any', async (t) => {
  if (process.getuid() === 0) return t.skip('root writes anywhere');
  write(copy, 'content/posts/a.md', 'rewritten\n');
  write(copy, 'generated/list.json', '[]\n');
  chmodSync(join(site, 'content/posts'), 0o555);
  try {
    const { given, left, failed } = await back();
    assert.deepEqual({ given, left, failed: failed.map(({ path }) => path) }, { given: ['generated/list.json'], left: [], failed: ['content/posts/a.md'] });
    assert.match(failed[0].why, /EACCES/);
  } finally {
    chmodSync(join(site, 'content/posts'), 0o755);
  }
  assert.equal(read(site, 'content/posts/a.md'), 'first\n');
  assert.deepEqual(files(site).filter((path) => path.includes('.part')), []);
});

// Whoever reads the site's folder meanwhile, such as an editor or `konzilo dev`, finds each file as it was
// or as it is, never cut.
test('puts a file in its place whole, never in part', async () => {
  const long = 'x'.repeat(64 << 20);
  write(copy, 'content/posts/a.md', long);
  const sizes = new Set();
  let done = false;
  const looks = (async () => {
    while (!done) {
      sizes.add(statSync(join(site, 'content/posts/a.md')).size);
      await new Promise((go) => setImmediate(go));
    }
  })();
  await back();
  done = true;
  await looks;
  sizes.add(statSync(join(site, 'content/posts/a.md')).size);
  assert.deepEqual([...sizes], ['first\n'.length, long.length]);
});

test('clears away the parts that a run killed as it gave back has left, and nothing else', () => {
  const mine = files(site);
  write(site, `content/posts/${partOf(ID, 12)}`, 'half');
  write(site, `content/posts/${partOf('ba9876543210', 3)}`, 'half');
  clearParts(site, [ID]);
  assert.deepEqual(files(site), [...mine, `content/posts/${partOf('ba9876543210', 3)}`].sort(), 'another run\'s stay, which may be writing them');
});
