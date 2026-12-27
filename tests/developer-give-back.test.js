// What a site's own script did in the copy of the site's code, given back to the site's folder (ADR
// 0011), as if the script had run there: what it wrote, changed or removed, each file whole, and
// nothing that a person has changed there since, nor anything on the strength of a copy that another
// command has had its hands in.

import assert from 'node:assert/strict';
import { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { sumOf } from '../src/developer/demo-laid.js';
import { asideOf, partOf } from '../src/developer/follow.js';
import { clearParts, entriesOf, giveBack, standingOf } from '../src/developer/give-back.js';
import { saidInTheWay } from '../src/developer/in-the-way.js';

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
// What giveBack() gives where there is nothing to say.
const NOTHING = { given: [], left: [], kept: [], links: [], failed: [], fictions: [], twins: [], stands: [], names: [] };
const back = (more = {}) => giveBack({ copy, site, before, stood, laid: ['src'], id: ID, ...more });

// A site's folder, and the copy made of it, which holds the built-in templates besides, as the script
// finds them.
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-give-back-${process.pid}-`)));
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
  before = entriesOf(copy);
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

// The copy of a site with no content of its own holds the demo content. A tool that writes every file
// anew, as a formatter does, touches each, and what tells whose a post is then is what it holds.
test('gives none of the demo content back where a script wrote it anew as it was and took some of it away, but content put in its place', async () => {
  const demo = new Map();
  for (const path of ['content/posts/a.md', 'content/posts/b.md', 'content/posts/c.md']) {
    rmSync(join(site, path), { force: true });
    write(copy, path, `demo ${path}\n`);
    demo.set(path, sumOf(join(copy, path)));
  }
  stood = standingOf(site);
  before = entriesOf(copy);
  const anew = (path, text) => {
    rmSync(join(copy, path));
    write(copy, path, text);
  };
  rmSync(join(copy, 'content/posts/c.md'));
  for (const path of ['content/posts/a.md', 'content/posts/b.md']) anew(path, read(copy, path));
  assert.deepEqual(await back({ demo }), NOTHING);
  assert.deepEqual(files(site), ['notes.txt', 'package.json']);
  // One that holds what it did is the demo's still, so that it cannot be told whose the other is.
  anew('content/posts/a.md', 'the site\'s own\n');
  assert.deepEqual(await back({ demo }), { ...NOTHING, fictions: ['content/posts/a.md'] });
  anew('content/posts/b.md', 'the site\'s own too\n');
  assert.deepEqual(await back({ demo }), { ...NOTHING, given: ['content/posts/a.md', 'content/posts/b.md'] });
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

// The site's own file is all there is of what the link took the place of.
test('leaves what a script put a link in the place of, and names the link, which it does not give', async () => {
  const posts = files(site);
  mkdirSync(join(copy, 'kept'));
  renameSync(join(copy, 'content/posts/a.md'), join(copy, 'kept/a.md'));
  symlinkSync('../../kept/a.md', join(copy, 'content/posts/a.md'));
  rmSync(join(copy, 'content/posts/b.md'));
  symlinkSync('a.md', join(copy, 'content/posts/b.md'));
  symlinkSync('notes.txt', join(copy, 'latest.txt'));
  const { given, left, links, failed } = await back();
  assert.deepEqual({ given, left, links, failed }, { given: ['kept/a.md'], left: [], links: ['content/posts/a.md', 'content/posts/b.md', 'latest.txt'], failed: [] });
  assert.deepEqual(files(site), [...posts, 'kept/a.md'].sort());
  assert.equal(read(site, 'content/posts/b.md'), 'second\n');
});

test('leaves every file of a folder that a script moved, and put a link to in its place', async () => {
  const posts = files(site);
  renameSync(join(copy, 'content/posts'), join(copy, 'content/2026'));
  write(copy, 'content/2026/a.md', 'changed\n');
  symlinkSync('2026', join(copy, 'content/posts'));
  const { given, left, links } = await back();
  assert.deepEqual({ given, left, links }, { given: ['content/2026/a.md', 'content/2026/b.md'], left: [], links: ['content/posts'] });
  assert.deepEqual(files(site), ['content/2026/a.md', 'content/2026/b.md', ...posts].sort());
});

test('says nothing of a link of the site\'s own, and names it where the script removed it or wrote a file there', async () => {
  for (const folder of [site, copy]) for (const name of ['one', 'two', 'three']) symlinkSync('notes.txt', join(folder, name));
  stood = standingOf(site);
  before = entriesOf(copy);
  assert.deepEqual(await back(), NOTHING);
  rmSync(join(copy, 'one'));
  rmSync(join(copy, 'two'));
  write(copy, 'two', 'a file\n');
  assert.deepEqual(await back(), { ...NOTHING, links: ['one', 'two'] });
  assert.ok(lstatSync(join(site, 'two')).isSymbolicLink());
});

// No right to list it, and none to reach what is in it.
test('leaves the files of a folder that cannot be read, and names the folder', { skip: process.getuid() === 0 && 'root reads every folder' }, async () => {
  const posts = files(site);
  for (const mode of [0o300, 0o000]) {
    chmodSync(join(copy, 'content/posts'), mode);
    try {
      const { given, left, links, failed } = await back();
      assert.deepEqual({ given, left, links }, { given: [], left: [], links: [] });
      assert.deepEqual(failed.map(({ path }) => path), ['content/posts']);
      assert.match(failed[0].why, /the folder cannot be read/);
    } finally {
      chmodSync(join(copy, 'content/posts'), 0o755);
    }
    assert.deepEqual(files(site), posts);
  }
});

test('names what a script removed too, where another worked in the copy and none makes it now', async () => {
  rmSync(join(copy, 'notes.txt'));
  assert.deepEqual(await back({ sole: () => false }), { ...NOTHING, left: ['notes.txt'] });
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
  assert.deepEqual(await back(), NOTHING);
  assert.equal(read(site, 'content/posts/a.md'), 'the save after it\n');
});

test('removes no file a person moved away and back, whose copy is gone', async () => {
  renameSync(join(site, 'notes.txt'), join(site, 'aside.txt'));
  rmSync(join(copy, 'notes.txt'));
  await new Promise((go) => setTimeout(go, 20));
  renameSync(join(site, 'aside.txt'), join(site, 'notes.txt'));
  assert.deepEqual(await back(), { ...NOTHING, left: ['notes.txt'] });
  assert.equal(read(site, 'notes.txt'), 'kept\n');
});

// `konzilo dev` brings the other text to the copy, and the person's own a look later. The file moved back
// has its size and its time of writing as before.
test('overwrites no file a person put another in the place of for a while', async () => {
  renameSync(join(site, 'content/posts/a.md'), join(site, 'aside.md'));
  write(copy, 'content/posts/a.md', 'a trial\n');
  await new Promise((go) => setTimeout(go, 20));
  renameSync(join(site, 'aside.md'), join(site, 'content/posts/a.md'));
  assert.deepEqual(await back(), { ...NOTHING, left: ['content/posts/a.md'] });
  assert.equal(read(site, 'content/posts/a.md'), 'first\n');
});

// A Mac's file system, as most are set up, takes the two names of each pair for one, and Linux's for two.
test('gives a file the new name a script gave it, by its case alone or in another spelling of the same', async () => {
  const pairs = [['a.md', 'A.md'], ['stra\u00dfe.md', 'strasse.md'], ['gro\u00df.md', 'GROSS.md'], ['\ufb01n.md', 'fin.md'], ['caf\u00e9.md', 'cafe\u0301.md']];
  for (const folder of [site, copy]) for (const [old] of pairs) write(folder, `names/${old}`, `${old}\n`);
  stood = standingOf(site);
  before = entriesOf(copy);
  for (const [old, now] of pairs) renameSync(join(copy, 'names', old), join(copy, 'names', now));
  const { left, failed } = await back();
  assert.deepEqual({ left, failed }, { left: [], failed: [] });
  assert.deepEqual(files(join(site, 'names')), pairs.map(([, now]) => now).sort());
  for (const [old, now] of pairs) assert.equal(read(site, `names/${now}`), `${old}\n`, now);
});

// Such as Report.txt and report.txt on a Mac, whose file system cannot hold both for a test to give back:
// here the one folder has two names, so that a file in it has them too. The two are written side by
// side, every other time where the file system gives no file a second name.
test('of two new files whose names the site\'s folder takes for one, gives back one and names the other, each time', async () => {
  for (let time = 0; time < 40; time += 1) {
    const [one, two] = [`one-${time}`, `two-${time}`];
    mkdirSync(join(site, one));
    symlinkSync(one, join(site, two));
    stood = standingOf(site);
    before = entriesOf(copy);
    for (let n = 0; n < 5; n += 1) write(copy, `more-${time}/${n}.txt`, 'x');
    write(copy, `${one}/report.txt`, 'of the one\n');
    write(copy, `${two}/report.txt`, 'of the other\n');
    const { given, twins, ...rest } = await back(time % 2 === 0 ? {} : { linkFile: async () => { throw Object.assign(new Error('no links here'), { code: 'ENOTSUP' }); } });
    const [there] = given.filter((path) => path.endsWith('report.txt'));
    const other = there === `${one}/report.txt` ? `${two}/report.txt` : `${one}/report.txt`;
    assert.equal(given.length, 6, given.join());
    assert.deepEqual(twins, [{ path: other, as: there }]);
    assert.deepEqual({ given: [], twins: [], ...rest }, NOTHING);
    assert.equal(read(site, there), read(copy, there));
  }
});

test('takes away no file that a script gave such a name, where the new one cannot be written', { skip: process.getuid() === 0 && 'root writes anywhere' }, async (t) => {
  if (!existsSync(join(site, 'NOTES.TXT'))) return t.skip('the two names are two files here');
  renameSync(join(copy, 'content/posts/a.md'), join(copy, 'content/posts/A.md'));
  chmodSync(join(site, 'content/posts'), 0o555);
  try {
    const { given, failed } = await back();
    assert.deepEqual({ given, failed: failed.map(({ path }) => path) }, { given: [], failed: ['content/posts/A.md'] });
  } finally {
    chmodSync(join(site, 'content/posts'), 0o755);
  }
  // A person who saved it meanwhile has it as it is, by its name.
  write(site, 'content/posts/a.md', 'by the person\n');
  assert.deepEqual(await back(), { ...NOTHING, left: ['content/posts/A.md'] });
  assert.equal(read(site, 'content/posts/a.md'), 'by the person\n');
});

// An editor saves by a rename of its own, which may come in the very instant before the file is moved
// aside.
test('puts back what a person saved right before a file is moved aside to be given another name', async (t) => {
  if (!existsSync(join(site, 'NOTES.TXT'))) return t.skip('the two names are two files here');
  renameSync(join(copy, 'content/posts/a.md'), join(copy, 'content/posts/A.md'));
  const movesAside = async (from, to) => {
    write(site, 'content/posts/saved', 'by the person\n');
    renameSync(join(site, 'content/posts/saved'), from);
    renameSync(from, to);
  };
  assert.deepEqual(await back({ moveAside: movesAside }), { ...NOTHING, left: ['content/posts/A.md'] });
  assert.equal(read(site, 'content/posts/a.md'), 'by the person\n');
  assert.deepEqual(files(site).filter((path) => path.startsWith('content/')), ['content/posts/a.md', 'content/posts/b.md']);
});

// Renaming a folder there would take a person's own files in it along.
test('says that a folder keeps its name where a script gave it another that the site\'s folder takes for the same', async () => {
  renameSync(join(copy, 'content/posts'), join(copy, 'content/Posts'));
  const { names, ...rest } = await back();
  const isOne = existsSync(join(site, 'CONTENT'));
  assert.deepEqual({ names, ...rest }, { ...NOTHING, given: ['content/Posts/a.md', 'content/Posts/b.md', ...(isOne ? [] : ['content/posts/a.md', 'content/posts/b.md'])], names: isOne ? [{ path: 'content/Posts', is: 'content/posts' }] : [] });
  assert.deepEqual(files(site).filter((path) => path.startsWith('content/')), isOne ? ['content/posts/a.md', 'content/posts/b.md'] : ['content/Posts/a.md', 'content/Posts/b.md']);
});

// Neither takes the other's place by itself, so that what is there stays whole.
test('leaves a folder that a script made a file of, and a file it made a folder of, and names what stands there', async () => {
  const mine = files(site);
  rmSync(join(copy, 'content/posts'), { recursive: true });
  write(copy, 'content/posts', 'a file now\n');
  rmSync(join(copy, 'notes.txt'));
  write(copy, 'notes.txt/one.md', 'one\n');
  write(copy, 'notes.txt/more/two.md', 'two\n');
  write(copy, 'new.md', 'new\n');
  assert.deepEqual(await back(), { ...NOTHING, given: ['new.md'], stands: [{ path: 'content/posts', is: 'folder' }, { path: 'notes.txt', is: 'file' }] });
  assert.deepEqual(files(site), [...mine, 'new.md'].sort());
  rmSync(join(copy, 'notes.txt'), { recursive: true });
  mkdirSync(join(copy, 'notes.txt'));
  rmSync(join(copy, 'content/posts'));
  assert.deepEqual((await back()).stands, [{ path: 'notes.txt', is: 'file' }], 'a folder with nothing in it too');
});

test('leaves a file a person makes in the very moment a new one of the script\'s is moved there', async () => {
  write(copy, 'made.txt', 'by the script\n');
  const linkFile = async (from, to) => {
    writeFileSync(to, 'by the person\n');
    linkSync(from, to);
  };
  assert.deepEqual(await back({ linkFile }), { ...NOTHING, left: ['made.txt'] });
  assert.equal(read(site, 'made.txt'), 'by the person\n');
  assert.deepEqual(files(site).filter((path) => path.includes('.part')), []);
});

// As a script does that copies Report.txt to report.txt.
test('names a new file whose name the site\'s folder takes for that of one it has, whatever it holds', async () => {
  for (const text of ['kept\n', 'another\n']) {
    symlinkSync('.', join(site, `same-${text.length}`));
    write(copy, `same-${text.length}/notes.txt`, text);
    assert.deepEqual(await back(), { ...NOTHING, twins: [{ path: `same-${text.length}/notes.txt`, as: 'notes.txt' }] });
    assert.equal(read(site, 'notes.txt'), 'kept\n');
    rmSync(join(copy, `same-${text.length}`), { recursive: true });
  }
});

test('says what stood in the way of what a script made, and what to do', () => {
  const said = saidInTheWay('sort', {
    twins: [{ path: 'report.txt', as: 'Report.txt' }],
    stands: [{ path: 'content/posts', is: 'folder' }, { path: 'notes', is: 'file' }, { path: 'old', is: 'folder' }],
    names: [{ path: 'images', is: 'Images' }],
  });
  assert.equal(said.length, 4);
  assert.match(said[0], /^left these folders .* remove the folder yourself, and run sort again: content\/posts, old$/);
  assert.match(said[1], /^left these files .* remove the file yourself, and run sort again: notes$/);
  assert.match(said[2], /^did not give back these new files, .*: report\.txt \(taken for Report\.txt\)$/);
  assert.match(said[3], /keep the names they had, .* rename them there yourself: Images \(sort named it images\)$/);
  assert.deepEqual(saidInTheWay('sort', NOTHING), []);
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

// A file is moved aside for an instant while another spelling of its name is given to it.
test('puts back a file that a run killed in that instant had moved aside, and nothing where its place is taken', () => {
  const mine = files(site);
  renameSync(join(site, 'notes.txt'), join(site, asideOf(ID, 4, 'notes.txt')));
  write(site, `content/posts/${asideOf(ID, 5, 'a.md')}`, 'as it was before\n');
  assert.equal(standingOf(site).size, mine.length - 1, 'neither is taken for the site\'s own meanwhile');
  clearParts(site, [ID]);
  assert.deepEqual(files(site), mine);
  assert.equal(read(site, 'notes.txt'), 'kept\n');
  assert.equal(read(site, 'content/posts/a.md'), 'first\n');
});

test('clears those away past a folder that cannot be read', { skip: process.getuid() === 0 && 'root reads every folder' }, () => {
  mkdirSync(join(site, 'closed'));
  write(site, `posts/${partOf(ID, 1)}`, 'half');
  chmodSync(join(site, 'closed'), 0o000);
  try {
    clearParts(site, [ID]);
  } finally {
    chmodSync(join(site, 'closed'), 0o755);
  }
  assert.deepEqual(files(site).filter((path) => path.endsWith('.part')), []);
});
