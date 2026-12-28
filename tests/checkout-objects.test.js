// What Git LFS holds of the source, in the checkout the builder and the live preview make: each object that
// Forgejo has and a file names is there, whatever another file says of it and however its pointer is
// written, and one that nobody can fetch leaves its own file alone without it (ADR 0027). Forgejo is stood
// in for, its LFS objects a folder's, and so is Git LFS (lib/git-lfs.js), which goes by the pointers it
// reads itself: `version`, `oid` and `size` in that order and nothing more, each object asked for once.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';

import { sourceRepository } from '../src/build/repositories.js';
import { objectIn } from '../src/format/lfs.js';
import { savedFile } from '../src/intake/content-folder.js';
import { gitSource } from '../src/preview/source.js';
import { gitWithLfs, pointerOf } from './lib/git-lfs.js';
import { pushedSource } from './lib/pushed-source.js';

const PATH = process.env.PATH;
const ACCESS = { user: 'builder', token: 'a-token' };
const DOCUMENT = 'documents/annual-0123456789.pdf';

let folder;
let server;
let keep;
let refuse;
let count = 0;

before(async () => {
  folder = mkdtempSync(join(tmpdir(), `konzilo-objects-${process.pid}-`));
  const objects = join(folder, 'objects');
  keep = gitWithLfs({ bin: join(folder, 'bin'), objects });
  process.env.PATH = `${join(folder, 'bin')}:${PATH}`;
  const isThere = ({ oid }) => existsSync(objectIn(objects, oid));
  // Forgejo's answer of an object: how it is fetched, or why nobody can, by its status.
  const about = ({ oid, size }) => {
    if (!isThere({ oid })) return { oid, size, error: { code: 404, message: 'Object does not exist' } };
    if (readFileSync(objectIn(objects, oid)).length !== size) return { oid, size, error: { code: 422, message: 'Object is of another size' } };
    return { oid, size, actions: { download: { href: 'http://elsewhere.invalid/' } } };
  };
  server = createServer(async (request, response) => {
    const pieces = [];
    for await (const piece of request) pieces.push(piece);
    const [, oid] = /\/info\/lfs\/objects\/([0-9a-f]{64})$/.exec(request.url) ?? [];
    if (request.headers.authorization !== `Basic ${Buffer.from('builder:a-token').toString('base64')}`) return response.writeHead(401).end();
    if (oid === undefined) return response.end(JSON.stringify({ objects: JSON.parse(Buffer.concat(pieces)).objects.map(about) }));
    const status = refuse(oid);
    if (status !== null) return response.writeHead(status).end();
    return isThere({ oid }) ? response.end(readFileSync(objectIn(objects, oid))) : response.writeHead(404).end();
  });
  await new Promise((listening) => server.listen(0, '127.0.0.1', listening));
});
beforeEach(() => {
  refuse = () => null;
});
after(() => {
  process.env.PATH = PATH;
  server?.close();
  rmSync(folder, { recursive: true, force: true });
});

const newSource = () => {
  const at = join(folder, `source-${(count += 1)}`);
  const bare = join(at, 'forgejo.git');
  const remote = `http://127.0.0.1:${server.address().port}/a-site/source-${count}.git`;
  const access = { ...ACCESS, home: join(at, 'home') };
  const checkout = join(at, 'source');
  const save = pushedSource(bare);
  mkdirSync(access.home);
  writeFileSync(join(access.home, '.gitconfig'), `[url "file://${bare}"]\n\tinsteadOf = ${remote}\n`);
  return {
    checkout,
    save,
    builder: () => sourceRepository({ remote, folder: checkout, access }),
    preview: () => gitSource({ remote, ...access, folder: checkout, warn: (said) => assert.fail(said) }),
    // What is read of the file at `path`, through its pointer.
    read: (path) => readFileSync(savedFile(checkout, path), 'utf8'),
    held: (bytes) => objectIn(join(checkout, '.git/lfs/objects'), createHash('sha256').update(bytes).digest('hex')),
  };
};
const HONEST = ['settings.json', '{}\n'];

// Pointers as somebody may write them by hand, that Git LFS reads as none.
const ODD = {
  'its size before its hash': (pointer) => pointer.replace(/(oid .*\n)(size .*\n)/, '$2$1'),
  'words after it': (pointer) => `${pointer}and more\n`,
  'a line of its own in it': (pointer) => pointer.replace('oid', 'note x\noid'),
  'another version named': (pointer) => pointer.replace('git-lfs.github.com/spec/v1', 'git-lfs.example/spec/v9'),
};
for (const [how, written] of Object.entries(ODD)) {
  test(`a pointer with ${how} has what it names, and stops nothing`, async () => {
    const source = newSource();
    source.save([HONEST, ['media/a.webp', written(keep(`odd: ${how}`))], ['media/good.webp', keep('a good picture')]]);
    await source.builder().refresh();
    assert.deepEqual([source.read('media/a.webp'), source.read('media/good.webp')], [`odd: ${how}`, 'a good picture']);
    // Nor beside one that Git LFS fails for.
    source.save([['media/b.webp', written(keep(`odd again: ${how}`))], ['media/lost.webp', pointerOf('an object nobody has')]]);
    await source.builder().refresh();
    assert.deepEqual([source.read('media/b.webp'), source.read('media/lost.webp')], [`odd again: ${how}`, pointerOf('an object nobody has')]);
    await source.preview().refresh();
  });
}

for (const [where, path] of [['before', 'media/a.webp'], ['after', 'media/z.webp']]) {
  test(`a false size does not keep an object from a file with the true one, ${where} it by name`, async () => {
    const source = newSource();
    const picture = `a picture, its false size ${where}`;
    source.save([HONEST, ['media/good, or best.webp', keep(picture)], [path, keep(picture).replace(/size \d+/, 'size 7')], ['media/false.webp', keep('another picture').replace(/size \d+/, 'size 7')]]);
    await source.builder().refresh();
    assert.equal(source.read('media/good, or best.webp'), picture);
    assert.match(source.read('media/false.webp'), /^version /);
  });
}

describe('an object Forgejo has, and does not hand out', () => {
  // One that Git LFS leaves, so that it is asked for by itself.
  const odd = (bytes) => ODD['words after it'](keep(bytes));

  test('stops the build where Forgejo fails, which the next brings right', async () => {
    const source = newSource();
    source.save([HONEST, ['media/a.webp', odd('kept from us')]]);
    refuse = () => 502;
    await assert.rejects(source.builder().refresh(), /Forgejo answered 502/);
    refuse = () => null;
    await source.builder().refresh();
    assert.equal(source.read('media/a.webp'), 'kept from us');
  });

  test('stops nothing where Forgejo says that nobody has it after all, or what comes is not what its hash says', async () => {
    const source = newSource();
    source.save([HONEST, ['media/a.webp', odd('gone since')]]);
    refuse = () => 404;
    await source.builder().refresh();
    assert.match(source.read('media/a.webp'), /^version /);

    refuse = () => null;
    source.save([['media/a.webp', odd('whole once')]]);
    writeFileSync(objectIn(join(folder, 'objects'), createHash('sha256').update('whole once').digest('hex')), 'worn since');
    await source.builder().refresh();
    assert.match(source.read('media/a.webp'), /^version /);
  });
});

test('an object the disk had not all of as the server lost its power is fetched again, an image\'s and a document\'s', async () => {
  const source = newSource();
  const library = ['document-library/dddddddddddd.json', `{ "file": "/${DOCUMENT}" }\n`];
  source.save([HONEST, ['media/photo.webp', keep('a photo')], [DOCUMENT, keep('%PDF-1.7 a document\n')], library, ['articles/aaaaaaaaaaaa.md', 'With dddddddddddd.\n']]);
  for (const kind of ['builder', 'preview']) {
    const taken = async () => {
      const one = source[kind]();
      await one.refresh();
      if (kind === 'preview') await one.documents([DOCUMENT]);
    };
    await taken();
    if (!existsSync(source.held('%PDF-1.7 a document\n'))) await source.preview().documents([DOCUMENT]);
    for (const bytes of ['a photo', '%PDF-1.7 a document\n']) truncateSync(source.held(bytes), 0);
    await taken();
    assert.equal(readFileSync(source.held('a photo'), 'utf8'), 'a photo', kind);
    if (kind === 'preview') assert.equal(readFileSync(source.held('%PDF-1.7 a document\n'), 'utf8'), '%PDF-1.7 a document\n', kind);
  }
});
