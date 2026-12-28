// The checkout of the source repository that the builder keeps from one version of Konzilo to the next,
// and the live preview's: an update that is undone leaves the earlier version one this version has made,
// and an update leaves this version one the earlier has. Each reads what is saved, no less and no more,
// its images, its documents and its texts, with nobody doing anything, wherever the other was stopped
// (ADR 0013, ADR 0027). The earlier version is the last release's own code, of this repository's history;
// Git LFS, which need not be on this computer, is stood in for (lib/git-lfs.js).

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { gitWithLfs } from './lib/git-lfs.js';
import { gitAt, pushedSource } from './lib/pushed-source.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ACCESS = { user: 'builder', token: 'a-token' };
const DOCUMENT = 'documents/annual-0123456789.pdf';
const LIBRARY = 'document-library/dddddddddddd.json';
const PATH = process.env.PATH;

describe('a checkout one version of Konzilo leaves another', () => {
  let folder;
  let server;
  let keep;
  let versions;
  let count = 0;

  // What of a version's code makes a checkout and reads it.
  const codeAt = async (root) => {
    const from = (path) => import(pathToFileURL(join(root, 'src', path)).href);
    return { ...await from('build/repositories.js'), ...await from('preview/source.js'), ...await from('source-checkout.js'), ...await from('refusals.js') };
  };

  before(async () => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-earlier-${process.pid}-`));
    keep = gitWithLfs({ bin: join(folder, 'bin'), objects: join(folder, 'objects') });
    const release = execFileSync('git', ['describe', '--tags', '--abbrev=0', '--match', 'v*'], { cwd: ROOT, encoding: 'utf8' }).trim();
    const earlier = join(folder, 'earlier');
    mkdirSync(earlier);
    execFileSync('tar', ['-x', '-C', earlier], { input: execFileSync('git', ['archive', release, 'src', 'package.json'], { cwd: ROOT, maxBuffer: 1 << 28 }) });
    symlinkSync(join(ROOT, 'node_modules'), join(earlier, 'node_modules'));
    versions = { earlier: await codeAt(earlier), now: await codeAt(ROOT) };
    process.env.PATH = `${join(folder, 'bin')}:${PATH}`;
    // Forgejo, as it says of each LFS object that it has it. Git itself reads the repository's folder.
    server = createServer(async (request, response) => {
      const pieces = [];
      for await (const piece of request) pieces.push(piece);
      response.setHeader('content-type', 'application/vnd.git-lfs+json');
      response.end(JSON.stringify({ objects: JSON.parse(Buffer.concat(pieces)).objects.map((object) => ({ ...object, actions: { download: {} } })) }));
    });
    await new Promise((listening) => server.listen(0, '127.0.0.1', listening));
  });
  after(() => {
    process.env.PATH = PATH;
    server?.close();
    rmSync(folder, { recursive: true, force: true });
  });

  // A source, saved to by `save(files)`, a file as in Git LFS where it is { lfs: bytes }, which gives what
  // is then saved, as `held(version)` reads the checkout; `back(saved)` takes the repository back to it,
  // as an undone update may; and `refresh(version)` brings the checkout up to date.
  const newSource = (kind) => {
    const at = join(folder, `${kind}-${(count += 1)}`);
    const bare = join(at, 'forgejo.git');
    const remote = `http://127.0.0.1:${server.address().port}/a-site/source-${count}.git`;
    const home = join(at, 'home');
    const checkout = join(at, 'source');
    const push = pushedSource(bare);
    mkdirSync(home);
    writeFileSync(join(home, '.gitconfig'), `[url "file://${bare}"]\n\tinsteadOf = ${remote}\n`);
    const files = {};
    const bytesOf = (given) => given.lfs ?? given;
    return {
      checkout,
      save(changed) {
        const commit = push(changed.map(([path, given]) => [path, given?.lfs === undefined ? given : keep(given.lfs)]));
        for (const [path, given] of changed) {
          if (given === null) delete files[path];
          else files[path] = bytesOf(given);
        }
        return { commit, files: { ...files } };
      },
      back: ({ commit }) => gitAt(bare, ['update-ref', 'refs/heads/main', commit]),
      // A program that has just started, as each is that takes a checkout over.
      async refresh(name) {
        if (kind === 'builder') return versions[name].sourceRepository({ remote, folder: checkout, access: { ...ACCESS, home } }).refresh();
        const source = versions[name].gitSource({ remote, ...ACCESS, folder: checkout, home, warn: (said) => assert.fail(said) });
        await source.refresh();
        return source.documents([DOCUMENT]);
      },
      held(name) {
        const read = versions[name].gitSource({ remote, ...ACCESS, folder: checkout, home });
        const document = versions[name].documentsIn(checkout)(DOCUMENT);
        return Object.fromEntries([
          ...read.files().map(({ path, contents }) => [path, contents]),
          ...read.originals().map(({ path, contents }) => [path, contents().toString()]),
          ...(document ? [[DOCUMENT, document.contents()?.toString() ?? 'not held']] : []),
        ]);
      },
    };
  };
  const saved = ({ files }) => Object.fromEntries(Object.entries(files).filter(([path]) => path !== '.gitattributes'));

  const FIRST = [
    ['.gitattributes', 'media/** filter=lfs diff=lfs merge=lfs -text\ndocuments/** filter=lfs diff=lfs merge=lfs -text\n'],
    ['settings.json', '{ "title": "Hamnkontoret" }\n'],
    ['articles/aaaaaaaaaaaa.md', 'A post, with dddddddddddd.\n'],
    ['articles/bbbbbbbbbbbb.md', 'Taken away later.\n'],
    [LIBRARY, `{ "file": "/${DOCUMENT}" }\n`],
    [DOCUMENT, { lfs: '%PDF-1.7 the first\n' }],
    ['media/photo.webp', { lfs: 'the first photo' }],
    ['media/kept.webp', { lfs: 'a photo that stays' }],
    ['media/plain.svg', '<svg/>'],
  ];
  const SECOND = [
    ['articles/bbbbbbbbbbbb.md', null],
    ['articles/cccccccccccc.md', 'New.\n'],
    [DOCUMENT, { lfs: '%PDF-1.7 the second\n' }],
    ['media/photo.webp', { lfs: 'the second photo' }],
    ['media/2026/new.webp', { lfs: 'a new photo' }],
    ['media/plain.svg', null],
  ];

  test('is told of in the last build\'s record by words the earlier version shows as this one does', async () => {
    const source = newSource('builder');
    source.save([...FIRST, ['.lfsconfig', ''], [`articles/${'n'.repeat(300)}.md`, ''], [`${'n/'.repeat(600)}one.md`, ''], ['articles/GIT~1/one.md', '']]);
    await source.refresh('now');
    const { refusals, warnings } = versions.now.pushedAmiss(source.checkout);
    assert.equal(refusals.length, 3);
    assert.equal(warnings.length, 1);
    for (const { path, reason } of [...refusals, ...warnings]) {
      const told = JSON.parse(JSON.stringify({ file: path, ...reason }));
      for (const language of ['en', 'sv']) {
        assert.ok(versions.now.reasonIn(language, told).length > 40);
        assert.equal(versions.earlier.messageIn(language, told), versions.now.messageIn(language, told));
      }
    }
  });

  for (const kind of ['builder', 'preview']) {
    test(`is read by the earlier version, taken over from this one, as it is saved: the ${kind}'s`, async () => {
      const source = newSource(kind);
      const first = source.save(FIRST);
      await source.refresh('now');
      assert.deepEqual(source.held('now'), saved(first));
      await source.refresh('earlier');
      assert.deepEqual(source.held('earlier'), saved(first), 'where nothing is saved meanwhile');
      await source.refresh('now');
      const second = source.save(SECOND);
      await source.refresh('earlier');
      assert.deepEqual(source.held('earlier'), saved(second), 'where something is');
      await source.refresh('now');
      source.back(first);
      await source.refresh('earlier');
      assert.deepEqual(source.held('earlier'), saved(first), 'where the repository is brought back, and nothing saved since is there');
    });

    test(`is read by this version, taken over from the earlier one, as it is saved, before it is brought up to date too: the ${kind}'s`, async () => {
      const source = newSource(kind);
      const first = source.save(FIRST);
      await source.refresh('earlier');
      assert.deepEqual(source.held('now'), saved(first), 'as the trial of an update reads its copy');
      await source.refresh('now');
      assert.deepEqual(source.held('now'), saved(first));
      await source.refresh('earlier');
      const second = source.save(SECOND);
      await source.refresh('now');
      assert.deepEqual(source.held('now'), saved(second));
      await source.refresh('earlier');
      source.back(first);
      await source.refresh('now');
      assert.deepEqual(source.held('now'), saved(first));
    });

    for (const stop of ['before', 'after']) {
      test(`is read as it is saved where this version was stopped ${stop} it wrote the files: the ${kind}'s`, async () => {
        const source = newSource(kind);
        const first = source.save(FIRST);
        await source.refresh('earlier');
        const second = source.save(SECOND);
        process.env.KONZILO_STOP_GIT = stop;
        try {
          await assert.rejects(source.refresh('now'), /read-tree/);
        } finally {
          delete process.env.KONZILO_STOP_GIT;
        }
        source.back(first);
        await source.refresh('earlier');
        assert.deepEqual(source.held('earlier'), saved(first));
        assert.notDeepEqual(saved(first), saved(second));
      });
    }
  }
});
