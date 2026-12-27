// What the container of a person's own copies for the local copy's services (ADR 0011): the site's
// folder as it now is, a file changed, new or gone since the last start among them, and the local
// passwords, for the containers' group to read and no one else.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, chownSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { copyPasswords, copySite } from '../src/developer/person-copy.js';
import { stateOf } from '../src/developer/site-standing.js';

describe('the copy of a person\'s own', () => {
  let root;
  let site;
  let to;
  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-person-copy-${process.pid}-`)));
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
    for (const path of ['node_modules/one/index.js', 'src/node_modules/one/index.js', 'dist/index.html', '.astro/types.d.ts', '.env', 'server.env', 'local-secrets/account-password']) write(path, 'x');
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

  // As files unpacked from a package, which all have one moment, or put back with `cp -p`.
  test('takes a file changed with the size and the moment it had', () => {
    const moment = new Date('2020-01-01T00:00:00Z');
    for (const [name, text] of [['kept.js', 'kept'], ['swapped.js', 'one']]) {
      write(name, text);
      utimesSync(join(site, name), moment, moment);
    }
    copySite({ from: site, to });
    const kept = statSync(join(to, 'kept.js')).ino;
    write('swapped.js', 'two');
    utimesSync(join(site, 'swapped.js'), moment, moment);
    copySite({ from: site, to });
    assert.equal(readFileSync(join(to, 'swapped.js'), 'utf8'), 'two');
    copySite({ from: site, to });
    assert.equal(statSync(join(to, 'kept.js')).ino, kept, 'one that has not changed is left');
  });

  // The person's own fault to mend, a file that is not theirs to read, and Docker's, a volume that
  // takes no more, are told apart, each with what to do.
  const root0 = process.getuid() === 0 && 'root reads and writes every file';
  const CLOSED = 'it belongs to another account, or its mode keeps you out (EACCES). Make it yours to read, and run konzilo up, or konzilo export, again';
  test('says which of the site\'s files it cannot read, whose it is, and what to do', { skip: root0 }, () => {
    write('src/private.js', 'x', 0o000);
    assert.throws(() => copySite({ from: site, to }), { message: `the site's src/private.js cannot be read: ${CLOSED}` });
    chmodSync(join(site, 'src/private.js'), 0o600);
    chmodSync(join(site, 'src'), 0o000);
    assert.throws(() => copySite({ from: site, to }), { message: `the site's src cannot be read: ${CLOSED}` });
    chmodSync(join(site, 'src'), 0o700);
    chmodSync(site, 0o000);
    assert.throws(() => copySite({ from: site, to }), { message: `the site's folder cannot be read: ${CLOSED}` });
    chmodSync(site, 0o700);
  });

  test('blames the copy, and not the site\'s file or password, where the volume takes none', { skip: root0 }, () => {
    write('readable.js', 'x');
    const given = join(root, 'given');
    mkdirSync(given);
    writeFileSync(join(given, 'account-password'), 'one');
    chmodSync(to, 0o500);
    try {
      assert.throws(() => copySite({ from: site, to }), { message: 'the site\'s readable.js cannot be copied for the services: EACCES' });
      assert.throws(() => copyPasswords({ given, folder: join(root, 'none'), to }), { message: 'the password file account-password cannot be copied for the services: EACCES' });
      chmodSync(join(given, 'account-password'), 0o000);
      assert.throws(() => copyPasswords({ given, folder: join(root, 'none'), to }), { message: `the password file account-password cannot be read: ${CLOSED}` });
    } finally {
      chmodSync(to, 0o700);
    }
  });

  // Linux takes any bytes as a name, and Node gives one that is no UTF-8 changed, by which the file is
  // not found. macOS takes no such name.
  test('names a file whose name is not in UTF-8, rather than leave it out', { skip: process.platform !== 'linux' && 'this system takes no such name' }, () => {
    write('public/ok.jpg', 'x');
    writeFileSync(Buffer.concat([Buffer.from(join(site, 'public/bl')), Buffer.from([0xe5]), Buffer.from('.jpg')]), 'x');
    assert.throws(() => copySite({ from: site, to }), { message: 'the site\'s public/bl\uFFFD.jpg has a name that is not in UTF-8, so the services cannot be given it. Give it another name, and run konzilo up, or konzilo export, again' });
  });

  // `konzilo export` in one terminal while `konzilo up` copies in another.
  test('leaves what another copy at work is writing, and takes away what one that was stopped left, once that is old', () => {
    write('one.js', 'one');
    const passwords = join(root, 'passwords');
    const given = join(root, 'given');
    for (const folder of [passwords, given]) mkdirSync(folder);
    const beside = '.konzilo-0123456789ab';
    for (const folder of [to, passwords]) writeFileSync(join(folder, beside), 'half');
    const there = () => [to, passwords].map((folder) => existsSync(join(folder, beside)));
    const copy = (now) => {
      copySite({ from: site, to, now });
      copyPasswords({ given, folder: join(root, 'none'), to: passwords, now });
    };
    copy();
    assert.deepEqual(there(), [true, true]);
    copy(() => Date.now() + 60 * 60 * 1000);
    assert.deepEqual(there(), [false, false]);
  });

  test('ends with the whole site where two copy at once, neither failing the other', async () => {
    for (let at = 0; at < 300; at += 1) write(`src/${at % 20}/${at}.js`, `file ${at}`);
    const program = `import { copySite } from ${JSON.stringify(new URL('../src/developer/person-copy.js', import.meta.url).href)};
      copySite(${JSON.stringify({ from: site, to })});`;
    for (let turn = 0; turn < 5; turn += 1) {
      const done = await Promise.all([0, 1, 2].map(() => new Promise((resolve) => {
        const child = spawn(process.execPath, ['--input-type=module', '--eval', program], { stdio: ['ignore', 'ignore', 'pipe'] });
        let said = '';
        child.stderr.on('data', (chunk) => { said += chunk; });
        child.on('close', (status) => resolve({ status, said }));
      })));
      assert.deepEqual(done, [0, 1, 2].map(() => ({ status: 0, said: '' })));
      assert.equal(Object.keys(held()).length, 1 + 20 + 300);
      assert.equal(readFileSync(join(to, 'src/7/27.js'), 'utf8'), 'file 27');
      rmSync(join(to, 'src'), { recursive: true });
    }
  });

  // What says how the site's files stand, by which Compose makes the services anew, and what the
  // copy takes are one question, answered by one function.
  test('takes a change wherever the site\'s state says another word, and none where it says the same', () => {
    write('plain.js', 'one');
    write('run.sh', 'x');
    write('page.js', 'x');
    symlinkSync('plain.js', join(site, 'link'));
    const moment = new Date('2020-01-01T00:00:00Z');
    utimesSync(join(site, 'plain.js'), moment, moment);
    const stands = () => Object.fromEntries(Object.entries(held()).map(([path, mode]) => [path, mode.startsWith('->') || mode === '770' ? mode : `${mode} ${readFileSync(join(to, path), 'utf8')}`]));
    const changes = {
      'a file with the size and the moment it had': () => {
        write('plain.js', 'two');
        utimesSync(join(site, 'plain.js'), moment, moment);
      },
      'a link led elsewhere': () => {
        rmSync(join(site, 'link'));
        symlinkSync('page.js', join(site, 'link'));
      },
      'a file made executable': () => chmodSync(join(site, 'run.sh'), 0o700),
      'a new folder with nothing in it': () => mkdirSync(join(site, 'empty')),
      'a file gone': () => rmSync(join(site, 'page.js')),
    };
    copySite({ from: site, to });
    for (const [what, change] of Object.entries(changes)) {
      const [state, copy] = [stateOf(site), stands()];
      assert.equal(stateOf(site), state, what);
      copySite({ from: site, to });
      assert.deepEqual(stands(), copy);
      change();
      assert.notEqual(stateOf(site), state, what);
      copySite({ from: site, to });
      assert.notDeepEqual(stands(), copy, what);
    }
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
