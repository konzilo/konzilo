// Forgejo's data in an archive (ADR 0006), from a copy of its volume as a paused Forgejo left it to
// the parts an archive holds, and from those parts back to a volume: the database written whole by
// `VACUUM INTO`, with what its log held; each repository as a bundle with every ref, made bare
// again at the path the database names, its default branch its HEAD, and an empty one made empty;
// every LFS object by its ID; the avatars; and, in a whole archive alone, Forgejo's keys, which an
// import hands Forgejo's own setup. No hook comes from the archive.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { pbkdf2Sync } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, test } from 'node:test';

import { forgejoKeys, forgejoParts, forgejoVolume } from '../src/archive/forgejo-data.js';
import { settleKey, UNFINISHED } from '../src/forgejo-secrets/key.js';
import { PUBLIC_KEY, sealed, sealedValues } from '../src/forgejo-secrets/sealed.js';

const folder = mkdtempSync(join(tmpdir(), `konzilo-archive-forgejo-${process.pid}-`));
after(() => rmSync(folder, { recursive: true, force: true }));

const OID = '7d0137c8abdaea3af4d60c7cdbc42a79dbbca58c058ede7abba2f096abbc0364';
const APP_INI = `APP_NAME = Forgejo
WORK_PATH = /var/lib/gitea

[server]
ROOT_URL = http://localhost:3003/
LFS_JWT_SECRET = lfs-jwt-secret-value

[database]
PATH = /var/lib/gitea/data/gitea.db

[security]
INSTALL_LOCK = true
SECRET_KEY = 
INTERNAL_TOKEN = internal-token-value

[mailer]
PASSWD = smtp-password-in-the-settings

[oauth2]
JWT_SECRET = oauth-jwt-secret-value
`;

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'A', GIT_AUTHOR_EMAIL: 'a@example.com', GIT_COMMITTER_NAME: 'A', GIT_COMMITTER_EMAIL: 'a@example.com' } }).trim();
const refsOf = (repository) => git(repository, 'for-each-ref', '--format=%(refname) %(objectname)');

const raw = join(folder, 'raw');
let refs;

before(() => {
  // A paused Forgejo's volume: its database in WAL mode with a row only its log holds.
  mkdirSync(join(raw, 'data/avatars/tmp'), { recursive: true });
  const database = new DatabaseSync(join(raw, 'data/gitea.db'));
  database.exec('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;');
  database.exec('CREATE TABLE repository (id INTEGER PRIMARY KEY, owner_name TEXT, lower_name TEXT, name TEXT, default_branch TEXT)');
  database.exec("INSERT INTO repository (owner_name, lower_name, name, default_branch) VALUES ('Acme', 'source', 'source', 'main'), ('Acme', 'content', 'content', 'main')");
  database.exec("CREATE TABLE user (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO user (name) VALUES ('anna')");
  // Copied as a crash leaves it: the log not yet moved into the database.
  for (const name of ['gitea.db', 'gitea.db-wal', 'gitea.db-shm']) writeFileSync(join(folder, name), readFileSync(join(raw, 'data', name)));
  database.close();
  for (const name of ['gitea.db', 'gitea.db-wal', 'gitea.db-shm']) writeFileSync(join(raw, 'data', name), readFileSync(join(folder, name)));

  const work = join(folder, 'work');
  mkdirSync(work);
  git(work, 'init', '-q', '-b', 'main');
  writeFileSync(join(work, 'post.md'), '# A post\n');
  git(work, 'add', '.');
  git(work, 'commit', '-q', '-m', 'A post');
  git(work, 'branch', 'konzilo-purges');
  git(work, 'tag', 'v1');
  const source = join(raw, 'git/repositories/acme/source.git');
  mkdirSync(source, { recursive: true });
  git(source, 'init', '-q', '--bare', '-b', 'main');
  git(work, 'push', '-q', source, 'refs/*:refs/*');
  mkdirSync(join(source, 'hooks'), { recursive: true });
  writeFileSync(join(source, 'hooks/pre-receive'), '#!/bin/sh\necho planted\n');
  refs = refsOf(source);
  const content = join(raw, 'git/repositories/acme/content.git');
  mkdirSync(content, { recursive: true });
  git(content, 'init', '-q', '--bare', '-b', 'main');

  mkdirSync(join(raw, 'git/lfs', OID.slice(0, 2), OID.slice(2, 4)), { recursive: true });
  writeFileSync(join(raw, 'git/lfs', OID.slice(0, 2), OID.slice(2, 4), OID.slice(4)), 'the original image');
  mkdirSync(join(raw, 'git/lfs/tmp'), { recursive: true });
  writeFileSync(join(raw, 'git/lfs/tmp/upload-half-done'), 'half');
  writeFileSync(join(raw, 'data/avatars/5d92b7b20588d9d3b73cd43a50d6eb33'), 'PNG');
  writeFileSync(join(raw, 'data/avatars/tmp/half'), 'half');
  mkdirSync(join(raw, 'custom/conf'), { recursive: true });
  writeFileSync(join(raw, 'custom/conf/app.ini'), APP_INI);
  mkdirSync(join(raw, 'jwt'));
  writeFileSync(join(raw, 'jwt/private.pem'), '-----BEGIN PRIVATE KEY-----\n');
  mkdirSync(join(raw, 'home/hooks'), { recursive: true });
  writeFileSync(join(raw, 'home/hooks/pre-receive'), '#!/bin/sh\n');
});

test('takes Forgejo\'s parts from a copy of its volume, and makes a volume of them again', async () => {
  const into = join(folder, 'parts');
  const paths = await forgejoParts(raw, into, { keys: true });
  assert.deepEqual([...paths].sort(), [
    'forgejo/avatars/5d92b7b20588d9d3b73cd43a50d6eb33',
    'forgejo/forgejo.db',
    'forgejo/keys/app.ini',
    'forgejo/keys/jwt/private.pem',
    `forgejo/lfs/${OID}`,
    'forgejo/repositories/acme/source.bundle',
  ]);
  for (const path of paths) assert.ok(existsSync(join(into, path)), path);

  const written = new DatabaseSync(join(into, 'forgejo/forgejo.db'), { readOnly: true });
  assert.deepEqual(written.prepare('SELECT name FROM user').all().map(({ name }) => name), ['anna'], 'the row the log held');
  assert.equal(written.prepare('PRAGMA journal_mode').get().journal_mode, 'delete', 'one file, with no log beside it');
  written.close();
  assert.equal(readFileSync(join(into, 'forgejo/keys/app.ini'), 'utf8'), [
    '[security]', 'SECRET_KEY = ', 'INTERNAL_TOKEN = internal-token-value', '',
    '[oauth2]', 'JWT_SECRET = oauth-jwt-secret-value', '',
    '[server]', 'LFS_JWT_SECRET = lfs-jwt-secret-value', '',
  ].join('\n'), 'the keys alone, and no other setting');

  const volume = join(folder, 'volume');
  await forgejoVolume(into, volume);
  assert.deepEqual(readdirSync(join(volume, 'data')).sort(), ['avatars', 'gitea.db']);
  const source = join(volume, 'git/repositories/acme/source.git');
  assert.equal(refsOf(source), refs, 'every ref, the purges\' record and the tag among them');
  assert.equal(git(source, 'symbolic-ref', 'HEAD'), 'refs/heads/main');
  assert.equal(git(source, 'rev-parse', '--is-bare-repository'), 'true');
  assert.equal(existsSync(join(source, 'hooks')), false, 'no hook from the archive');
  const content = join(volume, 'git/repositories/acme/content.git');
  assert.equal(git(content, 'rev-parse', '--is-bare-repository'), 'true', 'the empty repository, made empty');
  assert.equal(refsOf(content), '');
  assert.equal(readFileSync(join(volume, 'git/lfs', OID.slice(0, 2), OID.slice(2, 4), OID.slice(4)), 'utf8'), 'the original image');
  assert.equal(readFileSync(join(volume, 'data/avatars/5d92b7b20588d9d3b73cd43a50d6eb33'), 'utf8'), 'PNG');
  assert.equal(readFileSync(join(volume, 'jwt/private.pem'), 'utf8'), '-----BEGIN PRIVATE KEY-----\n');
  const keys = join(volume, '.konzilo-import/keys');
  assert.deepEqual(Object.fromEntries(readdirSync(keys).map((name) => [name, readFileSync(join(keys, name), 'utf8')])), {
    security__SECRET_KEY: '',
    security__INTERNAL_TOKEN: 'internal-token-value',
    oauth2__JWT_SECRET: 'oauth-jwt-secret-value',
    server__LFS_JWT_SECRET: 'lfs-jwt-secret-value',
  });
  assert.equal(existsSync(join(volume, 'home')), false);
  assert.equal(existsSync(join(volume, 'custom')), false, 'Forgejo\'s own setup writes its settings');
});

test('takes no key where the archive keeps none', async () => {
  const into = join(folder, 'keyless');
  const paths = await forgejoParts(raw, into, { keys: false });
  assert.ok(!paths.some((path) => path.startsWith('forgejo/keys/')));
  const volume = join(folder, 'keyless-volume');
  await forgejoVolume(into, volume);
  assert.equal(existsSync(join(volume, 'jwt')), false);
  assert.equal(existsSync(join(volume, '.konzilo-import')), false);
});

describe('of a site whose key is being changed', () => {
  const PEOPLE = ['the key of anna', 'the key of erik'];
  const bound = (id) => Buffer.concat([Buffer.from('secret:'), Buffer.from([0, 0, 0, 0, 0, 0, 0, id])]);
  // Forgejo's volume at `volume`, of a site made before it had a key of its own, whose people have a
  // second factor each.
  const older = (volume) => {
    for (const one of ['data', 'custom/conf']) mkdirSync(join(volume, one), { recursive: true });
    writeFileSync(join(volume, 'custom/conf/app.ini'), APP_INI, { mode: 0o600 });
    const database = new DatabaseSync(join(volume, 'data/gitea.db'));
    database.exec('PRAGMA journal_mode = WAL; CREATE TABLE user (id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE two_factor (id INTEGER PRIMARY KEY, uid INTEGER, secret BLOB); CREATE TABLE forgejo_migration (id TEXT PRIMARY KEY NOT NULL, created_unix INTEGER); CREATE TABLE repository (id INTEGER PRIMARY KEY, owner_name TEXT, lower_name TEXT, name TEXT, default_branch TEXT)');
    for (const [at, words] of PEOPLE.entries()) {
      database.prepare('INSERT INTO user VALUES (?, ?)').run(at + 1, words.split(' ').at(-1));
      database.prepare('INSERT INTO two_factor VALUES (?, ?, ?)').run(at + 1, at + 1, sealed(Buffer.from(words), { key: PUBLIC_KEY, context: 'totp', bound: bound(at + 1) }));
    }
    database.close();
  };
  const stoppedAt = (volume, point) => spawnSync(process.execPath, ['--input-type=module', '-e', `import { settleKey } from ${JSON.stringify(new URL('../src/forgejo-secrets/key.js', import.meta.url).href)}; let at = 0; await settleKey({ folder: ${JSON.stringify(volume)}, at: () => { at += 1; if (at === ${point}) process.kill(process.pid, 'SIGKILL'); } });`], { encoding: 'utf8' });
  const asked = (file, ask) => {
    const database = new DatabaseSync(file, { readOnly: true });
    try {
      return ask(database);
    } finally {
      database.close();
    }
  };
  const marks = (file) => asked(file, (database) => database.prepare("SELECT COUNT(*) AS count FROM forgejo_migration WHERE id LIKE 'konzilo%'").get().count);
  const opensBy = (file, key) => asked(file, (database) => sealedValues(database).map((one) => one.open(key)?.toString('utf8') ?? null));

  test('goes in whole wherever the change was stopped, and is a site with a key of its own once brought back', async () => {
    const seen = new Set();
    let point = 1;
    for (; ; point += 1) {
      const volume = join(folder, `changing-${point}`);
      older(volume);
      const run = stoppedAt(volume, point);
      if (run.signal !== 'SIGKILL') {
        assert.equal(run.status, 0, run.stderr);
        break;
      }
      seen.add(marks(join(volume, 'data/gitea.db')));
      const into = join(folder, `changing-${point}-parts`);
      await forgejoParts(volume, into, { keys: true });
      assert.equal(marks(join(into, 'forgejo/forgejo.db')), 0, `stopped at ${point}`);
      const back = join(folder, `changing-${point}-back`);
      await forgejoVolume(into, back);
      // As Forgejo's own setup takes the keys, before the first start.
      const key = readFileSync(join(back, '.konzilo-import/keys/security__SECRET_KEY'), 'utf8');
      mkdirSync(join(back, 'custom/conf'), { recursive: true });
      writeFileSync(join(back, 'custom/conf/app.ini'), APP_INI.replace('SECRET_KEY = ', `SECRET_KEY = ${key}`), { mode: 0o600 });
      await settleKey({ folder: back });
      const [, own] = /^SECRET_KEY = ([0-9a-f]{64})$/m.exec(readFileSync(join(back, 'custom/conf/app.ini'), 'utf8'));
      assert.deepEqual(opensBy(join(back, 'data/gitea.db'), own), PEOPLE, `stopped at ${point}`);
      assert.deepEqual(opensBy(join(back, 'data/gitea.db'), PUBLIC_KEY), [null, null], `stopped at ${point}`);
      // One that holds no key, as a scrubbed one does, starts too.
      const keyless = join(folder, `changing-${point}-keyless`);
      await forgejoParts(volume, keyless, { keys: false });
      assert.equal(marks(join(keyless, 'forgejo/forgejo.db')), 0, `stopped at ${point}`);
    }
    assert.ok(point > 5, `stopped at ${point - 1} points`);
    assert.deepEqual([...seen].sort(), [0, 1]);
  });

  test('is refused where the key is gone, since nobody could sign in to it', async () => {
    const volume = join(folder, 'keyless-half');
    older(volume);
    const database = new DatabaseSync(join(volume, 'data/gitea.db'));
    database.prepare('INSERT INTO forgejo_migration VALUES (?, 1)').run(UNFINISHED);
    database.close();
    await assert.rejects(forgejoParts(volume, join(folder, 'keyless-half-parts'), { keys: true }), { name: 'Refusal', message: /latest backup/ });
  });
});

test('carries a key that Forgejo reads in quotes as Forgejo reads it', async () => {
  const volume = join(folder, 'quoted');
  mkdirSync(join(volume, 'custom/conf'), { recursive: true });
  for (const [written, key] of [['""', ''], ["'a key'", 'a key'], ['`a # key`', 'a # key']]) {
    writeFileSync(join(volume, 'custom/conf/app.ini'), APP_INI.replace('SECRET_KEY = ', `SECRET_KEY = ${written}`));
    const into = join(folder, `quoted-parts-${key.length}`);
    mkdirSync(join(into, 'forgejo'), { recursive: true });
    await forgejoKeys(volume, into);
    writeFileSync(join(into, 'forgejo/forgejo.db'), readFileSync(join(folder, 'parts/forgejo/forgejo.db')));
    const back = join(folder, `quoted-back-${key.length}`);
    await forgejoVolume(into, back);
    assert.equal(readFileSync(join(back, '.konzilo-import/keys/security__SECRET_KEY'), 'utf8'), key);
  }
});

test('gives the site\'s organisation the importing folder\'s name, where the site was renamed on the move', async () => {
  const into = join(folder, 'renamed');
  await forgejoParts(raw, into, { keys: false });
  const database = new DatabaseSync(join(into, 'forgejo/forgejo.db'));
  database.exec("DROP TABLE user; CREATE TABLE user (id INTEGER PRIMARY KEY, name TEXT, lower_name TEXT, type INTEGER); INSERT INTO user (name, lower_name, type) VALUES ('Acme', 'acme', 1), ('anna', 'anna', 0)");
  database.close();

  const volume = join(folder, 'renamed-volume');
  await forgejoVolume(into, volume, { site: { from: 'acme', to: 'harbour' } });
  const source = join(volume, 'git/repositories/harbour/source.git');
  assert.equal(refsOf(source), refs, 'the repositories under the new name');
  assert.equal(existsSync(join(volume, 'git/repositories/acme')), false);
  const written = new DatabaseSync(join(volume, 'data/gitea.db'), { readOnly: true });
  assert.deepEqual(written.prepare('SELECT name, lower_name, type FROM user ORDER BY id').all().map((row) => ({ ...row })), [{ name: 'harbour', lower_name: 'harbour', type: 1 }, { name: 'anna', lower_name: 'anna', type: 0 }]);
  assert.deepEqual(written.prepare('SELECT DISTINCT owner_name FROM repository').all().map(({ owner_name: owner }) => owner), ['harbour']);
  written.close();

  await assert.rejects(forgejoVolume(into, join(folder, 'taken-volume'), { site: { from: 'acme', to: 'anna' } }), { name: 'Refusal', message: /an account named anna already/ });
  const same = join(folder, 'same-volume');
  await forgejoVolume(into, same, { site: { from: 'acme', to: 'acme' } });
  assert.equal(refsOf(join(same, 'git/repositories/acme/source.git')), refs, 'a site of the same name, as it was');
});

test('gives the instance\'s account this machine\'s password, and leaves everybody else theirs', async () => {
  const into = join(folder, 'accounts');
  await forgejoParts(raw, into, { keys: false });
  const archived = new DatabaseSync(join(into, 'forgejo/forgejo.db'));
  archived.exec("DROP TABLE user; CREATE TABLE user (id INTEGER PRIMARY KEY, name TEXT, lower_name TEXT, type INTEGER, passwd TEXT, passwd_hash_algo TEXT, salt TEXT, must_change_password INTEGER); INSERT INTO user (name, lower_name, type, passwd, passwd_hash_algo, salt, must_change_password) VALUES ('konzilo', 'konzilo', 0, 'theirs', 'pbkdf2$320000$50', '00', 0), ('anna', 'anna', 0, 'as it was', 'pbkdf2$320000$50', '01', 0)");
  archived.close();
  const volume = join(folder, 'accounts-volume');
  await forgejoVolume(into, volume, { instancePassword: 'this machine\'s own' });
  const database = new DatabaseSync(join(volume, 'data/gitea.db'), { readOnly: true });
  const [konzilo, anna] = database.prepare('SELECT passwd, salt FROM user ORDER BY id').all();
  database.close();
  assert.equal(konzilo.passwd, pbkdf2Sync('this machine\'s own', Buffer.from(konzilo.salt, 'hex'), 320_000, 50, 'sha256').toString('hex'));
  assert.deepEqual({ ...anna }, { passwd: 'as it was', salt: '01' });
  assert.equal(existsSync(join(volume, '.konzilo-import')), false, 'the password is in no file');
});
