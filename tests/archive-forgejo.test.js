// Forgejo's data in an archive (ADR 0006), from a copy of its volume as a paused Forgejo left it to
// the parts an archive holds, and from those parts back to a volume: the database written whole by
// `VACUUM INTO`, with what its log held; each repository as a bundle with every ref, made bare
// again at the path the database names, its default branch its HEAD, and an empty one made empty;
// every LFS object by its ID; the avatars; and, in a whole archive alone, Forgejo's keys, which an
// import hands Forgejo's own setup. No hook comes from the archive.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { pbkdf2Sync } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';

import { forgejoParts, forgejoVolume } from '../src/archive/forgejo-data.js';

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
