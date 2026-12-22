// What the container of a person's own copies for the local copy's services (ADR 0011): the site's
// folder as it now is, a file changed, new or gone since the last start among them, and the local
// passwords, for the containers' group to read and no one else.

import assert from 'node:assert/strict';
import { chmodSync, chownSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { copyPasswords, copySite } from '../src/developer/person-copy.js';

describe('the copy of a person\'s own', () => {
  let root;
  let site;
  let to;
  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-person-copy-')));
    site = join(root, 'site');
    to = join(root, 'to');
    for (const folder of [site, to]) mkdirSync(folder);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const write = (path, text, mode = 0o600) => {
    mkdirSync(join(site, path, '..'), { recursive: true, mode: 0o700 });
    writeFileSync(join(site, path), text);
    chmodSync(join(site, path), mode);
  };
  // Every file, folder and link below `folder`, by its path, with its mode.
  const held = (folder = to) => {
    const found = {};
    const walk = (at) => {
      for (const name of readdirSync(at).sort()) {
        const path = join(at, name);
        const stat = lstatSync(path);
        found[relative(folder, path)] = stat.isSymbolicLink() ? `-> ${readlinkSync(path)}` : (stat.mode & 0o777).toString(8);
        if (stat.isDirectory()) walk(path);
      }
    };
    walk(folder);
    return found;
  };

  test('holds the site\'s files, its history too, for the containers\' group to read and no one else', () => {
    write('package.json', '{}');
    write('src/pages/index.astro', 'a page');
    write('scripts/check.sh', '#!/bin/sh\n', 0o700);
    write('.git/HEAD', 'ref: refs/heads/main\n');
    symlinkSync('src/pages', join(site, 'pages'));
    copySite({ from: site, to });
    assert.deepEqual(held(), {
      '.git': '770', '.git/HEAD': '640', 'package.json': '640', pages: '-> src/pages', scripts: '770', 'scripts/check.sh': '750', src: '770', 'src/pages': '770', 'src/pages/index.astro': '640',
    });
    assert.equal(readFileSync(join(to, 'src/pages/index.astro'), 'utf8'), 'a page');
  });

  // Linux gives a file made by a copy the group of the one it copies, whatever folder it is in.
  const other = process.getuid() === 0 ? 1000 : process.getgroups().find((gid) => gid !== process.getgid());
  test('gives all it holds the group of the folder it is in, the containers\', and not the person\'s', { skip: other === undefined && 'whoever runs this is in one group alone' }, () => {
    const passwords = join(root, 'passwords');
    mkdirSync(passwords);
    for (const folder of [to, passwords]) {
      chownSync(folder, -1, other);
      chmodSync(folder, 0o2770);
    }
    write('src/page.astro', 'a page');
    symlinkSync('src', join(site, 'link'));
    const given = join(root, 'given');
    mkdirSync(given);
    writeFileSync(join(given, 'account-password'), 'one', { mode: 0o600 });
    copySite({ from: site, to });
    copyPasswords({ given, folder: join(root, 'none'), to: passwords });
    const groups = [...['src', 'src/page.astro', 'link'].map((path) => join(to, path)), ...['account-password', 'forgejo-smtp-password'].map((name) => join(passwords, name))].map((path) => lstatSync(path).gid);
    assert.deepEqual(groups, groups.map(() => other));
  });

  test('leaves out what no service reads, the settings and the passwords among it', () => {
    write('package.json', '{}');
    for (const path of ['node_modules/one/index.js', 'dist/index.html', '.astro/types.d.ts', '.env', 'server.env', 'local-secrets/account-password']) write(path, 'x');
    write('src/dist/kept.js', 'the site\'s own');
    copySite({ from: site, to });
    assert.deepEqual(Object.keys(held()), ['package.json', 'src', 'src/dist', 'src/dist/kept.js']);
  });

  test('takes at the next start a file changed, new, gone, made executable or made something else', () => {
    write('changed.js', 'first');
    write('gone.js', 'x');
    write('gone/deeper/file.js', 'x');
    write('run.sh', 'x');
    write('folder/file.js', 'x');
    write('file', 'x');
    symlinkSync('changed.js', join(site, 'link'));
    copySite({ from: site, to });
    write('changed.js', 'other');
    utimesSync(join(site, 'changed.js'), new Date(), new Date(Date.now() + 5000));
    write('new/one.js', 'new');
    for (const path of ['gone.js', 'gone', 'folder', 'file', 'link']) rmSync(join(site, path), { recursive: true });
    chmodSync(join(site, 'run.sh'), 0o700);
    write('folder', 'now a file');
    write('file/now.js', 'now in a folder');
    symlinkSync('run.sh', join(site, 'link'));
    copySite({ from: site, to });
    assert.deepEqual(held(), { 'changed.js': '640', file: '770', 'file/now.js': '640', folder: '640', link: '-> run.sh', new: '770', 'new/one.js': '640', 'run.sh': '750' });
    assert.equal(readFileSync(join(to, 'changed.js'), 'utf8'), 'other');
    assert.equal(readFileSync(join(to, 'folder'), 'utf8'), 'now a file');
  });

  // A service that runs meets each file whole, the one before or the one after, and none that has
  // not changed is written again.
  test('puts a changed file in place whole, and leaves one that has not changed', () => {
    write('one.js', 'one');
    write('two.js', 'two');
    copySite({ from: site, to });
    const inodes = () => ['one.js', 'two.js'].map((name) => statSync(join(to, name)).ino);
    const before = inodes();
    write('two.js', 'more');
    copySite({ from: site, to });
    const after = inodes();
    assert.equal(after[0], before[0], 'left');
    assert.notEqual(after[1], before[1], 'another file in its place');
  });

  test('says which of the site\'s files it cannot read', { skip: process.getuid() === 0 && 'root reads every file' }, () => {
    write('src/private.js', 'x', 0o000);
    assert.throws(() => copySite({ from: site, to }), { message: 'the site\'s src/private.js cannot be read: EACCES' });
  });

  test('holds each password the services are given, and each person\'s of their own beside them, and no other file', () => {
    const given = join(root, 'given');
    const folder = join(root, 'local-secrets');
    for (const at of [given, folder]) mkdirSync(at);
    for (const [at, name, text] of [[given, 'instance-password', 'one'], [given, 'account-password', 'two'], [folder, 'instance-password', 'one'], [folder, 'account-password-ebba', 'three'], [folder, 'backup-key', 'no service\'s']]) {
      writeFileSync(join(at, name), text, { mode: 0o600 });
    }
    copyPasswords({ given, folder, to });
    // Forgejo's own secret, which Compose mounts there, on a file of its name.
    assert.deepEqual(held(), { 'account-password': '640', 'account-password-ebba': '640', 'forgejo-smtp-password': '640', 'instance-password': '640' });
    assert.equal(readFileSync(join(to, 'account-password-ebba'), 'utf8'), 'three');
    assert.equal(readFileSync(join(to, 'forgejo-smtp-password'), 'utf8'), '');
    writeFileSync(join(given, 'account-password'), 'new');
    rmSync(join(folder, 'account-password-ebba'));
    copyPasswords({ given, folder, to });
    assert.equal(readFileSync(join(to, 'account-password'), 'utf8'), 'new');
    assert.equal(existsSync(join(to, 'account-password-ebba')), false, 'taken away');
  });
});
