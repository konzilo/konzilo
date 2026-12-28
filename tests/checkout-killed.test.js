// The checkouts Konzilo keeps from one start of a program to the next, the builder's of the source, the
// live preview's, and the builder's of the content repository, where the program is killed at any moment,
// as by a restart of the server, a disk that is full or a memory that ran out: the next program brings
// each up to date by itself (ADR 0027). A program is killed here as each Git command it runs ends, with
// every lock left that Git takes: it makes one beside the file it is to write, by that file's name with
// `.lock`, and refuses what needs the file for as long as it lies there. Git LFS, which need not be on
// this computer, is stood in for (lib/git-lfs.js); it takes no lock of its own.

import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { promisify } from 'node:util';

import { contentRepository, sourceRepository } from '../src/build/repositories.js';
import { checkoutGit } from '../src/checkout-git.js';
import { gitSource } from '../src/preview/source.js';
import { gitWithLfs } from './lib/git-lfs.js';
import { gitAt, pushedSource } from './lib/pushed-source.js';

const PATH = process.env.PATH;
const run = promisify(execFile);
const LOCK = /(?:\.lock|^packed-refs\.new)$/;
// Of files Git has only while it works, or once it has tidied up, in a checkout that is kept.
const MOMENTARY = ['packed-refs.lock', 'packed-refs.new', 'shallow.lock', 'gc.pid.lock', 'config.lock', 'HEAD.lock', 'index.lock', 'konzilo-index.lock', 'refs/heads/main.lock', 'objects/maintenance.lock', 'objects/info/commit-graph.lock', 'objects/pack/multi-pack-index.lock'];

let folder;
let count = 0;
const access = () => ({ user: 'builder', token: 'a-token', home: join(folder, 'home') });

// The files Git keeps of the checkout `at`, by their paths there, but for what it and Git LFS store by
// their hashes, which are written beside and renamed, with no lock.
function filesOf(at) {
  const git = join(at, '.git');
  const below = (path) => readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    const one = join(path, entry.name);
    if (entry.isDirectory()) return /^(?:lfs$|objects\/[0-9a-f]{2}$)/.test(relative(git, one)) ? [] : below(one);
    return [relative(git, one)];
  });
  return existsSync(git) ? below(git) : [];
}
const locksIn = (at) => filesOf(at).filter((path) => LOCK.test(path));
function leaveLocks(at) {
  const git = join(at, '.git');
  if (!existsSync(git)) return;
  for (const path of [...filesOf(at).map((file) => `${file}.lock`), ...MOMENTARY]) if (existsSync(dirname(join(git, path)))) writeFileSync(join(git, path), '');
}

before(() => {
  folder = mkdtempSync(join(tmpdir(), `konzilo-checkout-killed-${process.pid}-`));
  gitWithLfs({ bin: join(folder, 'lfs'), objects: join(folder, 'objects') });
  mkdirSync(access().home);
  // A Git that dies as the command whose number `die-at` holds ends, all it was asked done, and those
  // after it before they begin.
  const git = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  const bin = join(folder, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'git'), `#!/bin/sh
[ -f '${folder}/die-at' ] || exec ${git} "$@"
read -r left < '${folder}/die-at'
[ "$left" -gt 0 ] || kill -9 $$
echo $((left - 1)) > '${folder}/die-at'
[ "$left" -gt 1 ] && exec ${git} "$@"
${git} "$@"
kill -9 $$
`);
  chmodSync(join(bin, 'git'), 0o755);
  process.env.PATH = `${bin}:${join(folder, 'lfs')}:${PATH}`;
});
after(() => {
  process.env.PATH = PATH;
  rmSync(folder, { recursive: true, force: true });
});

// Runs `program(command)` until its Git command number `at` has ended, where the program is killed,
// and leaves in `checkout` each lock Git may have held; `command` runs a program for it, and never
// answers once it is killed. Gives whether it came so far.
async function killedAt(at, checkout, program) {
  writeFileSync(join(folder, 'die-at'), `${at}\n`);
  try {
    const died = Promise.withResolvers();
    const command = (...asked) => run(...asked).catch((error) => {
      if (error.signal !== 'SIGKILL') throw error;
      died.resolve();
      return new Promise(() => {});
    });
    await Promise.race([program(command), died.promise]).catch(() => {});
    if (readFileSync(join(folder, 'die-at'), 'utf8').trim() !== '0') return false;
  } finally {
    rmSync(join(folder, 'die-at'), { force: true });
  }
  leaveLocks(checkout);
  return true;
}

// Kills `program(checkout, command)` as each of its Git commands ends, each time over what `state` holds
// of a checkout, or over none, made ready by `ready(checkout)`, and then does `then(checkout, at)`. At
// least `least` times.
async function killedAtEach({ state = null, ready = () => {}, program, then, least }) {
  let at = 1;
  for (; ; at += 1) {
    const checkout = join(folder, `checkout-${(count += 1)}`);
    if (state !== null) cpSync(state, checkout, { recursive: true, verbatimSymlinks: true });
    ready(checkout);
    if (!await killedAt(at, checkout, (command) => program(checkout, command))) break;
    await then(checkout, at);
    rmSync(checkout, { recursive: true, force: true });
  }
  assert.ok(at > least, `${at - 1} commands`);
}

const SOURCE = {
  builder: ({ remote, checkout, command }) => sourceRepository({ remote, folder: checkout, access: access(), command }),
  // A preview that has a checkout goes on with what it has where it cannot be brought up to date.
  preview: ({ remote, checkout, command }) => gitSource({ remote, ...access(), folder: checkout, command, warn: (said) => assert.fail(said) }),
};

for (const [kind, sourceOf] of Object.entries(SOURCE)) {
  describe(`the source's checkout, where the ${kind} is killed at any of its Git commands`, () => {
    const saved = (repository, text) => pushedSource(repository)([['settings.json', '{}\n'], ['articles/aaaaaaaaaaaa.md', text]]);
    const textIn = (checkout) => readFileSync(join(checkout, 'articles/aaaaaaaaaaaa.md'), 'utf8');

    // What the next program does.
    const goesOn = (repository, text) => async (checkout, at) => {
      const source = sourceOf({ remote: `file://${repository}`, checkout });
      await assert.doesNotReject(async () => source.refresh(), `killed at command ${at}`);
      assert.equal(textIn(checkout), text, `killed at command ${at}`);
      assert.deepEqual(locksIn(checkout), [], `killed at command ${at}`);
      assert.equal(gitAt(checkout, ['rev-parse', 'HEAD']), gitAt(repository, ['rev-parse', 'main']));
    };

    test('is brought up to date by the next, where it was being made', async () => {
      const repository = join(folder, `${kind}-new.git`);
      saved(repository, 'One.\n');
      await killedAtEach({ program: (checkout, command) => sourceOf({ remote: `file://${repository}`, checkout, command }).refresh(), then: goesOn(repository, 'One.\n'), least: 12 });
    });

    test('is brought up to date by the next, where it was taking in a save', async () => {
      const repository = join(folder, `${kind}-kept.git`);
      saved(repository, 'One.\n');
      const state = join(folder, `${kind}-kept`);
      await sourceOf({ remote: `file://${repository}`, checkout: state }).refresh();
      gitAt(state, ['gc', '--quiet']);
      saved(repository, 'Two.\n');
      await killedAtEach({ state, program: (checkout, command) => sourceOf({ remote: `file://${repository}`, checkout, command }).refresh(), then: goesOn(repository, 'Two.\n'), least: 9 });
    });
  });
}

describe('the content repository\'s checkout, where the builder is killed at any of its Git commands', () => {
  const contentOf = ({ remote, checkout, command }) => contentRepository({ remote, folder: checkout, access: access(), command });
  // A build's part in it, whose intake writes `text`, and then what Forgejo has: its history, and the post.
  const built = async (content, text) => {
    await content.prepare();
    mkdirSync(join(content.folder, 'articles'), { recursive: true });
    writeFileSync(join(content.folder, 'articles/a-post.md'), text);
    await content.commit('Publish');
    await content.push();
  };
  const held = (repository) => ({ post: gitAt(repository, ['show', 'main:articles/a-post.md']), roots: gitAt(repository, ['rev-list', '--max-parents=0', 'main']) });
  const newRepository = (name) => {
    const repository = join(folder, name);
    mkdirSync(repository);
    gitAt(repository, ['init', '--quiet', '--bare', '--initial-branch=main']);
    return repository;
  };

  // Each killed one has a repository of its own, since it may have pushed.
  const killedBuilds = async ({ repository, state, least }) => {
    const { roots } = held(repository);
    const own = (checkout) => `${checkout}.git`;
    await killedAtEach({
      state,
      least,
      ready(checkout) {
        cpSync(repository, own(checkout), { recursive: true });
        if (state !== null) gitAt(checkout, ['remote', 'set-url', 'origin', `file://${own(checkout)}`]);
      },
      program: (checkout, command) => built(contentOf({ remote: `file://${own(checkout)}`, checkout, command }), 'Two.\n'),
      async then(checkout, at) {
        await assert.doesNotReject(() => built(contentOf({ remote: `file://${own(checkout)}`, checkout }), 'Three.\n'), `killed at command ${at}`);
        assert.deepEqual(held(own(checkout)), { post: 'Three.', roots }, `killed at command ${at}`);
        assert.deepEqual(locksIn(checkout), [], `killed at command ${at}`);
      },
    });
  };

  test('goes on from what Forgejo has at the next build, where it was being made', async () => {
    const repository = newRepository('content-new.git');
    await built(contentOf({ remote: `file://${repository}`, checkout: join(folder, 'content-first') }), 'One.\n');
    await killedBuilds({ repository, state: null, least: 11 });
  });

  test('goes on from what Forgejo has at the next build, where it was publishing', async () => {
    const repository = newRepository('content-kept.git');
    const state = join(folder, 'content-kept');
    await built(contentOf({ remote: `file://${repository}`, checkout: state }), 'One.\n');
    gitAt(state, ['gc', '--quiet']);
    await killedBuilds({ repository, state, least: 6 });
  });

  // The intake keeps each master as it makes it, so that a first build of many images is not begun again
  // from nothing (ADR 0022).
  test('keeps what an intake stopped before the first commit had made, whether Forgejo has a history or none', async () => {
    const repository = newRepository('content-stopped.git');
    for (const text of ['One.\n', 'Two.\n']) {
      const checkout = join(folder, `content-stopped-${text.length}-${(count += 1)}`);
      const remote = `file://${repository}`;
      const master = join(checkout, 'media/photo-1200x800-0123456789ab.webp');
      await contentOf({ remote, checkout }).prepare();
      gitAt(checkout, ['update-ref', '-d', 'HEAD']);
      mkdirSync(dirname(master), { recursive: true });
      writeFileSync(master, 'a master');
      await built(contentOf({ remote, checkout }), text);
      assert.equal(readFileSync(master, 'utf8'), 'a master');
      assert.equal(gitAt(repository, ['rev-list', '--count', 'main']), text === 'One.\n' ? '1' : '2');
    }
  });

  test('is put back as its last commit left it, where Git alone was killed and the builder goes on', async () => {
    const repository = newRepository('content-undone.git');
    const checkout = join(folder, 'content-undone');
    const content = contentOf({ remote: `file://${repository}`, checkout });
    await built(content, 'One.\n');
    writeFileSync(join(checkout, 'articles/a-post.md'), 'In part');
    leaveLocks(checkout);
    await content.undo();
    assert.equal(readFileSync(join(checkout, 'articles/a-post.md'), 'utf8'), 'One.\n');
    assert.deepEqual(locksIn(checkout), []);
  });
});

test('Git leaves nothing running behind a command, which could hold a lock as the next takes them away', async () => {
  const checkout = join(folder, 'in-the-foreground');
  mkdirSync(checkout);
  const git = checkoutGit({ remote: 'file:///nowhere', folder: checkout, access: access() });
  await git('init', '--quiet');
  for (const name of ['gc.autoDetach', 'maintenance.autoDetach']) assert.equal((await git('config', '--get', '--type=bool', name)).trim(), 'false', name);
});
