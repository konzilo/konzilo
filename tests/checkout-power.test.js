// The checkouts Konzilo keeps from one start of a program to the next, the builder's and the live
// preview's of the source and the builder's of the content repository, where the server loses its power: a
// file the disk had not all of is empty since. Git is told to have the disk keep what it writes, and a
// checkout that it cannot read all the same is made anew by itself, from Forgejo (ADR 0027), but never
// where Forgejo does not answer, or where something else is wrong. That a program was killed is
// checkout-killed.test.js's.

import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { contentRepository, sourceRepository } from '../src/build/repositories.js';
import { gitSource } from '../src/preview/source.js';
import { gitWithLfs } from './lib/git-lfs.js';
import { gitAt, pushedSource } from './lib/pushed-source.js';

const PATH = process.env.PATH;
const WAS = { GIT_TRACE2_EVENT: process.env.GIT_TRACE2_EVENT, GIT_TRACE2_CONFIG_PARAMS: process.env.GIT_TRACE2_CONFIG_PARAMS };
let folder;
let count = 0;
const access = () => ({ user: 'builder', token: 'a-token', home: join(folder, 'home') });

before(() => {
  folder = mkdtempSync(join(tmpdir(), `konzilo-power-${process.pid}-`));
  gitWithLfs({ bin: join(folder, 'bin'), objects: join(folder, 'objects') });
  mkdirSync(access().home);
  process.env.PATH = `${join(folder, 'bin')}:${PATH}`;
});
after(() => {
  process.env.PATH = PATH;
  rmSync(folder, { recursive: true, force: true });
});

const filesIn = (at) => readdirSync(at, { withFileTypes: true, recursive: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
// What is empty in the checkout `at`: of Git's own files, the ones chosen by their paths there and by
// whether they were written since the save before.
const EMPTIED = {
  'the objects of the last save': (path, isNew) => isNew && /^objects\/[0-9a-f]{2}\//.test(path),
  'the branch': (path) => /^refs\//.test(path),
  'the index': (path) => /(?:^|\/)index$/.test(path),
  HEAD: (path) => /(?:^|\/)HEAD$/.test(path),
  'the settings': (path) => /(?:^|\/)config$/.test(path),
  'the packed objects': (path) => /^objects\/pack\//.test(path),
  'all that was written of the last save': (path, isNew) => isNew,
  'every file': () => true,
};
function cutPower(at, chosen, since) {
  const git = join(at, '.git');
  const cut = filesIn(git).filter((file) => chosen(relative(git, file), statSync(file).mtimeMs >= since));
  for (const file of cut) {
    chmodSync(file, 0o644);
    truncateSync(file, 0);
  }
  return cut.length;
}
// The files of a working tree, Git's own left out, by their paths.
const treeOf = (at) => Object.fromEntries(readdirSync(at, { recursive: true }).filter((path) => !path.startsWith('.git') && statSync(join(at, path)).isFile()).map((path) => [path, readFileSync(join(at, path), 'utf8')]));

const newSource = (kind) => {
  const at = join(folder, `source-${(count += 1)}`);
  const save = pushedSource(`${at}.git`);
  const said = [];
  const program = () => (kind === 'builder'
    ? sourceRepository({ remote: `file://${at}.git`, folder: at, access: access() })
    : gitSource({ remote: `file://${at}.git`, ...access(), folder: at, now: () => (count += 60_000), warn: (words) => said.push(words) }));
  return { at, save, program, said };
};
const FIRST = [['settings.json', '{}\n'], ['articles/a.md', 'One.\n'], ['articles/gone.md', 'Gone later.\n']];
const SECOND = [['articles/a.md', 'Two.\n'], ['articles/gone.md', null]];

for (const kind of ['builder', 'preview']) {
  test(`the ${kind}'s next start writes every file of the source anew that the power cut left empty`, async () => {
    const { at, save, program } = newSource(kind);
    save(FIRST);
    await program().refresh();
    for (const path of ['settings.json', 'articles/a.md']) truncateSync(join(at, path), 0);
    await program().refresh();
    assert.deepEqual(treeOf(at), Object.fromEntries(FIRST));
  });

  describe(`the ${kind}'s checkout of the source`, () => {
    for (const [what, chosen] of Object.entries(EMPTIED)) {
      test(`is as it was saved, and takes in the next save, where the power cut left ${what} empty`, async () => {
        const { at, save, program, said } = newSource(kind);
        save(FIRST);
        await program().refresh();
        gitAt(at, ['gc', '--quiet']);
        const since = Date.now();
        await new Promise((go) => setTimeout(go, 20));
        save(SECOND);
        await program().refresh();
        assert.ok(cutPower(at, chosen, since) > 0);
        const next = program();
        await next.refresh();
        assert.deepEqual(treeOf(at), { 'settings.json': '{}\n', 'articles/a.md': 'Two.\n' });
        save([['articles/a.md', 'Three.\n']]);
        await next.refresh();
        assert.deepEqual(treeOf(at), { 'settings.json': '{}\n', 'articles/a.md': 'Three.\n' });
        assert.deepEqual(said, []);
      });
    }

    test('is left as it is where Forgejo does not answer, and is made anew once it does', async () => {
      const { at, save, program, said } = newSource(kind);
      save(FIRST);
      const one = program();
      await one.refresh();
      const read = treeOf(at);
      cutPower(at, EMPTIED.HEAD, 0);
      renameSync(`${at}.git`, `${at}.away`);
      if (kind === 'builder') await assert.rejects(one.refresh());
      else {
        await one.refresh();
        assert.equal(said.length, 1);
      }
      assert.deepEqual(treeOf(at), read);
      renameSync(`${at}.away`, `${at}.git`);
      await one.refresh();
      assert.equal(gitAt(at, ['rev-parse', 'HEAD']), gitAt(`${at}.git`, ['rev-parse', 'main']));
    });

    test('is not made anew where something else than Git\'s own files is wrong', async () => {
      const { at, save, program } = newSource(kind);
      save(FIRST);
      const one = program();
      await one.refresh();
      writeFileSync(join(at, '.git/kept'), '');
      gitAt(`${at}.git`, ['update-ref', '-d', 'refs/heads/main']);
      await one.refresh().catch(() => {});
      assert.ok(existsSync(join(at, '.git/kept')));
    });
  });
}

test('the preview shows nothing, rather than a site with nothing in it, where its checkout could not be made anew', async () => {
  const { at, save, program } = newSource('preview');
  save(FIRST);
  const one = program();
  await one.refresh();
  cutPower(at, EMPTIED.HEAD, 0);
  // Forgejo answers, and cannot hand out what the save holds.
  const objects = join(`${at}.git`, 'objects');
  const tree = gitAt(`${at}.git`, ['rev-parse', 'main^{tree}']);
  const held = join(objects, tree.slice(0, 2), tree.slice(2));
  const bytes = readFileSync(held);
  rmSync(held, { force: true });
  await assert.rejects(one.refresh());
  assert.equal(one.head(), null);
  writeFileSync(held, bytes);
  await one.refresh();
  assert.equal(treeOf(at)['articles/a.md'], 'One.\n');
});

describe('the builder\'s checkout of the content repository', () => {
  const newContent = async () => {
    const at = join(folder, `content-${(count += 1)}`);
    mkdirSync(`${at}.git`);
    gitAt(`${at}.git`, ['init', '--quiet', '--bare', '--initial-branch=main']);
    const program = () => contentRepository({ remote: `file://${at}.git`, folder: at, access: access() });
    // A build's part in it, whose intake writes `text`, by a program that may have built before.
    const built = async (content, text) => {
      await content.prepare();
      mkdirSync(join(at, 'articles'), { recursive: true });
      writeFileSync(join(at, 'articles/a.md'), text);
      await content.commit('Publish');
      await content.push();
    };
    const published = () => ({ post: gitAt(`${at}.git`, ['show', 'main:articles/a.md']), kept: gitAt(`${at}.git`, ['show', 'main:articles/b.md']), saves: gitAt(`${at}.git`, ['rev-list', '--count', 'main']) });
    const first = program();
    await first.prepare();
    mkdirSync(join(at, 'articles'));
    writeFileSync(join(at, 'articles/b.md'), 'Stays.\n');
    await built(first, 'One.\n');
    return { at, program, built, published };
  };

  for (const [what, chosen] of Object.entries(EMPTIED)) {
    test(`goes on from what Forgejo has, where the power cut left ${what} empty`, async () => {
      const { at, program, built, published } = await newContent();
      gitAt(at, ['gc', '--quiet']);
      const since = Date.now();
      await new Promise((go) => setTimeout(go, 20));
      await built(program(), 'Two.\n');
      assert.ok(cutPower(at, chosen, since) > 0);
      // What the intake of a site writes is all there is, so that a checkout made anew has the rest again.
      const next = program();
      await built(next, 'Three.\n');
      assert.deepEqual(published(), { post: 'Three.', kept: 'Stays.', saves: '3' });
      await built(next, 'Four.\n');
      assert.deepEqual(published(), { post: 'Four.', kept: 'Stays.', saves: '4' });
    });
  }

  // Git has the disk keep its own files, and not what an intake wrote in the folder.
  for (const [what, cut] of Object.entries({
    'a published file': { 'articles/b.md': '' },
    'a published document, which Git LFS holds': { 'documents/price.pdf': '' },
    'a file an intake wrote and no build had published yet': { 'articles/b.md': '', 'documents/new.pdf': '' },
  })) {
    test(`publishes no file that the power cut left empty: ${what}`, async () => {
      const { at, program, built } = await newContent();
      const content = program();
      await content.prepare();
      for (const kind of ['documents', 'media']) mkdirSync(join(at, kind));
      writeFileSync(join(at, 'documents/price.pdf'), 'Prices.\n');
      await built(content, 'Two.\n');
      for (const [path, text] of Object.entries(cut)) writeFileSync(join(at, path), text);
      await built(program(), 'Three.\n');
      const names = gitAt(`${at}.git`, ['ls-tree', '-r', '--name-only', 'main']).split('\n').filter((name) => !name.startsWith('.'));
      assert.deepEqual(names, ['articles/a.md', 'articles/b.md', 'documents/price.pdf']);
      assert.equal(gitAt(`${at}.git`, ['show', 'main:articles/b.md']), 'Stays.');
      assert.equal(readFileSync(join(at, 'documents/price.pdf'), 'utf8'), 'Prices.\n');
    });
  }

  test('is left as it is where Forgejo does not answer', async () => {
    const { at, program, built } = await newContent();
    cutPower(at, EMPTIED['the index'], 0);
    renameSync(`${at}.git`, `${at}.away`);
    writeFileSync(join(at, '.git/kept'), '');
    await assert.rejects(built(program(), 'Two.\n'));
    assert.ok(existsSync(join(at, '.git/kept')));
  });
});

test('Git has the disk keep what it writes, in every command run there', async () => {
  const told = join(folder, 'told');
  writeFileSync(join(access().home, '.gitconfig'), `[trace2]\n\teventTarget = ${told}\n\tconfigParams = core.fsync,core.fsyncMethod\n`);
  Object.assign(process.env, { GIT_TRACE2_EVENT: told, GIT_TRACE2_CONFIG_PARAMS: 'core.fsync,core.fsyncMethod' });
  try {
    const { save, program } = newSource('builder');
    // Kept apart from what the save itself runs.
    save(FIRST);
    writeFileSync(told, '');
    await program().refresh();
    const events = readFileSync(told, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    // The repository itself is another's, on this computer: what serves it a fetch writes nothing. Nor does
    // `git lfs`, which only starts Git LFS, and is told its settings in newer versions of Git alone.
    const commands = events.filter(({ event, argv }) => event === 'start' && argv[1] !== 'lfs' && !/upload-pack|pack-objects/.test(argv.join(' ')));
    assert.ok(commands.length > 10);
    for (const { sid, argv } of commands) {
      const settings = Object.fromEntries(events.filter((one) => one.event === 'def_param' && one.sid === sid).map(({ param, value }) => [param, value]));
      assert.deepEqual(settings, { 'core.fsync': 'all', 'core.fsyncmethod': 'fsync' }, argv.join(' '));
    }
  } finally {
    rmSync(join(access().home, '.gitconfig'));
    for (const [name, value] of Object.entries(WAS)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
