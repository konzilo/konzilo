import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, beforeEach, describe, test } from 'node:test';

import { KEY_ON_ITS_WAY, settleKey, UNFINISHED } from '../src/forgejo-secrets/key.js';
import { PUBLIC_KEY, sealed, sealedValues } from '../src/forgejo-secrets/sealed.js';

const KEY_MODULE = new URL('../src/forgejo-secrets/key.js', import.meta.url).href;
// As Forgejo 17's own setup leaves its settings, where nothing gives it a key.
const settings = (key) => `APP_NAME = Forgejo: Beyond coding. We forge.\nRUN_MODE = prod\n\n[server]\nROOT_URL = http://localhost:4403/\n; In rootless gitea container only internal ssh server is supported\n\n[security]\nINSTALL_LOCK = true\nSECRET_KEY = ${key}\nREVERSE_PROXY_LIMIT = 1\nINTERNAL_TOKEN = eyJhbGciOi.JIUzI1NiIs\n\n[oauth2]\nJWT_SECRET = ULMCxWeGdAE62ICRHhfeRuk4bmg1rp\n`;
const bound = (id) => Buffer.concat([Buffer.from('secret:'), Buffer.from([0, 0, 0, 0, 0, 0, 0, id])]);
const secondFactor = (id, words, key = PUBLIC_KEY) => sealed(Buffer.from(words), { key, context: 'totp', bound: bound(id) });

describe('the key Forgejo seals what it holds by', () => {
  let root;
  let folder;
  let conf;
  let said;
  before(() => { root = mkdtempSync(join(tmpdir(), `konzilo-forgejo-key-${process.pid}-`)); });
  after(() => rmSync(root, { recursive: true, force: true }));

  const database = () => join(folder, 'data/gitea.db');
  // Forgejo's data of a site whose people, each by their name, have a second factor sealed by `key`, or
  // by the public one where Forgejo's settings hold none, its database's journal kept as `journal`.
  const site = ({ key = '', people = { anna: PUBLIC_KEY, erik: PUBLIC_KEY }, journal = 'WAL' } = {}) => {
    folder = mkdtempSync(join(root, 'site-'));
    conf = join(folder, 'custom/conf');
    for (const one of ['data', 'custom/conf']) mkdirSync(join(folder, one), { recursive: true });
    writeFileSync(join(conf, 'app.ini'), settings(key), { mode: 0o600 });
    const made = new DatabaseSync(database());
    made.exec(`PRAGMA journal_mode = ${journal}; CREATE TABLE user (id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE two_factor (id INTEGER PRIMARY KEY, uid INTEGER, secret BLOB); CREATE TABLE forgejo_migration (id TEXT PRIMARY KEY NOT NULL, created_unix INTEGER)`);
    made.exec("INSERT INTO forgejo_migration VALUES ('v14a_migrate_task_secrets', 1)");
    for (const [at, [name, by]] of Object.entries(people).entries()) {
      made.prepare('INSERT INTO user VALUES (?, ?)').run(at + 1, name);
      made.prepare('INSERT INTO two_factor VALUES (?, ?, ?)').run(at + 1, at + 1, secondFactor(at + 1, `the key of ${name}`, by));
    }
    made.close();
  };
  beforeEach(() => { said = []; });
  const settle = () => settleKey({ folder, log: (line) => said.push(line), patience: 200 });

  const read = (ask) => {
    const opened = new DatabaseSync(database(), { readOnly: true });
    try {
      return ask(opened);
    } finally {
      opened.close();
    }
  };
  const keyNow = () => /^SECRET_KEY = (.*)$/m.exec(readFileSync(join(conf, 'app.ini'), 'utf8'))[1];
  const opensBy = (key) => read((opened) => sealedValues(opened).map((one) => one.open(key)?.toString('utf8') ?? null));
  const migrations = () => read((opened) => opened.prepare('SELECT id FROM forgejo_migration').all().map(({ id }) => id));
  const PEOPLE = ['the key of anna', 'the key of erik'];
  // That the site has a key of its own, which alone opens what Forgejo holds, and nothing is left of
  // the change.
  const settledWith = (words = PEOPLE) => {
    const key = keyNow();
    assert.match(key, /^[0-9a-f]{64}$/);
    assert.deepEqual(opensBy(key), words);
    assert.ok(opensBy(PUBLIC_KEY).every((one) => one === null));
    assert.equal(readFileSync(join(conf, 'app.ini'), 'utf8'), settings(key), 'no other setting is changed');
    assert.equal(statSync(join(conf, 'app.ini')).mode & 0o777, 0o600);
    assert.deepEqual(readdirSync(conf), ['app.ini']);
    assert.deepEqual(migrations(), ['v14a_migrate_task_secrets']);
    return key;
  };

  test('is made the site\'s own where it had none, and all that was sealed by the public one is sealed by it', async () => {
    site();
    const before = read((opened) => opened.prepare('SELECT secret FROM two_factor').all().map(({ secret }) => Buffer.from(secret)));
    await settle();
    settledWith();
    assert.equal(said.length, 1);
    assert.match(said[0], /key of this site's own/);
    // Nor is it left where a copy of the file would hold it.
    for (const file of readdirSync(join(folder, 'data'))) for (const one of before) assert.equal(readFileSync(join(folder, 'data', file)).includes(one), false, file);
  });

  // The files Forgejo's database is in, its own and any beside it, as a copy of them has them.
  const files = () => readdirSync(join(folder, 'data')).map((file) => readFileSync(join(folder, 'data', file)));
  // Whether 32 bytes in a row of `value` are in any of them: a long value is spread over several pages.
  const isLeft = (value) => files().some((bytes) => {
    for (let at = 0; at + 32 <= value.length; at += 32) if (bytes.includes(value.subarray(at, at + 32))) return true;
    return false;
  });
  // Has the site's database hold what one in use does: beside people's second factors, tasks whose JSON
  // is of every length, the longest over several pages; and, in pages and parts of pages no row is in,
  // what rows that were taken away or written anew held. Gives each value the public key opens, as it
  // stands in the file: { held, gone }.
  const used = () => {
    const by = (name, id, plain, context) => sealed(Buffer.from(plain), { key: PUBLIC_KEY, context, bound: Buffer.concat([Buffer.from(`${name}:`), Buffer.from([0, 0, 0, 0, 0, 0, 0, id])]) });
    const opened = new DatabaseSync(database());
    opened.exec(`PRAGMA secure_delete = OFF; CREATE TABLE task (id INTEGER PRIMARY KEY, payload_content TEXT); CREATE TABLE filler (id INTEGER PRIMARY KEY, words TEXT)`);
    const held = opened.prepare('SELECT secret FROM two_factor').all().map(({ secret }) => Buffer.from(secret));
    const gone = [];
    opened.exec('BEGIN');
    for (let id = 10; id < 60; id += 1) {
      const token = by('payload_content:auth_token_encrypted', id, 'x'.repeat((id * 37) % 600 + (id % 10 === 0 ? 9000 : 0)), 'migrate_repo_task').toString('base64').replace(/=+$/, '');
      opened.prepare('INSERT INTO task VALUES (?, ?)').run(id, JSON.stringify({ repo_name: 'r'.repeat(id), auth_token_encrypted: token }));
      const factor = by('secret', id, `an earlier key of ${id}`.repeat(id % 7 + 1), 'totp');
      opened.prepare('INSERT INTO two_factor VALUES (?, 1, ?)').run(id, factor);
      opened.prepare('INSERT INTO filler VALUES (?, ?)').run(id, 'words '.repeat(id * 20));
      (id % 3 === 0 ? gone : held).push(Buffer.from(token));
      gone.push(factor);
    }
    opened.exec("COMMIT; DELETE FROM task WHERE id % 3 = 0; DELETE FROM two_factor WHERE id >= 10 AND id % 2 = 0; UPDATE two_factor SET secret = '' WHERE id >= 10; DELETE FROM filler WHERE id % 4 = 0");
    opened.close();
    return { held, gone };
  };

  for (const journal of ['WAL', 'DELETE']) {
    test(`leaves nothing the public one opens in the database's file or beside it, whatever rows held it before, with its journal as ${journal}`, async () => {
      site({ journal });
      const { held, gone } = used();
      assert.equal(held.filter(isLeft).length, held.length, 'each value held is found there before');
      assert.ok(gone.filter(isLeft).length > 20, 'and so is what is held no longer');
      const words = opensBy(PUBLIC_KEY);
      await settle();
      assert.deepEqual([held.filter(isLeft).length, gone.filter(isLeft).length], [0, 0], 'none is found there after');
      settledWith(words);
      const [{ journal_mode: kept }] = read((opened) => opened.prepare('PRAGMA journal_mode').all());
      assert.equal(kept, journal.toLowerCase());
      assert.deepEqual(read((opened) => opened.prepare('PRAGMA integrity_check').all().map((one) => one.integrity_check)), ['ok']);
      assert.equal(read((opened) => opened.prepare('SELECT COUNT(*) AS count FROM filler').get().count), 38, 'every other row is there');
    });

    // The last it does is to say so, with the database still open.
    test(`nor where it is killed as it ends, with its journal as ${journal}`, () => {
      site({ journal });
      const { held, gone } = used();
      const run = spawnSync(process.execPath, ['--input-type=module', '-e', `import { settleKey } from ${JSON.stringify(KEY_MODULE)}; await settleKey({ folder: ${JSON.stringify(folder)}, log: () => process.kill(process.pid, 'SIGKILL') });`], { encoding: 'utf8' });
      assert.equal(run.signal, 'SIGKILL', run.stderr);
      assert.deepEqual([held.filter(isLeft).length, gone.filter(isLeft).length], [0, 0]);
    });
  }

  test('leaves nothing the public one opens there either where the site has a key of its own', async () => {
    site({ key: 'a'.repeat(64) });
    const { held, gone } = used();
    await settle();
    assert.deepEqual([held.filter(isLeft).length, gone.filter(isLeft).length], [0, 0]);
  });

  // The database written anew takes as much room again for a while. The limit on a file's size stands in
  // for a full disk.
  test('stays none where there is no room to write the database anew, and the site starts as it was', async () => {
    site();
    used();
    const words = opensBy(PUBLIC_KEY);
    const run = spawnSync('sh', ['-c', 'ulimit -f 64 && exec "$0" --input-type=module -e "$1"', process.execPath, `import { settleKey } from ${JSON.stringify(KEY_MODULE)}; await settleKey({ folder: ${JSON.stringify(folder)}, log: (line) => console.log(line) });`], { encoding: 'utf8', env: { ...process.env, SQLITE_TMPDIR: join(folder, 'data') } });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /^Forgejo could not be given a key of its own: .+\. Nothing is changed, and the site starts as it was\./);
    assert.equal(keyNow(), '');
    assert.deepEqual(readdirSync(conf), ['app.ini']);
    assert.deepEqual(opensBy(PUBLIC_KEY), words);
    assert.deepEqual(migrations(), ['v14a_migrate_task_secrets']);
    await settle();
    settledWith(words);
  });

  test('is another on each site, and stays as it is from then on', async () => {
    site();
    await settle();
    const first = settledWith();
    said = [];
    await settle();
    assert.equal(settledWith(), first);
    assert.deepEqual(said, []);
    site();
    await settle();
    assert.notEqual(settledWith(), first);
  });

  const second = (id) => read((opened) => Buffer.from(opened.prepare('SELECT secret FROM two_factor WHERE id = ?').get(id).secret));

  // What opens by no key is lost to Forgejo already, and keeps nobody else's under the public one.
  test('is made the site\'s own where one thing sealed opens by no key, which is left as it was, and the site is told whose it is', async () => {
    site({ people: { anna: PUBLIC_KEY, erik: 'the key of another site', konzilo: 'the key of another site' } });
    const before = [second(2), second(3)];
    await settle();
    assert.deepEqual([second(2), second(3)], before);
    settledWith(['the key of anna', null, null]);
    assert.equal(said.length, 3);
    assert.match(said[0], /key of this site's own/);
    assert.match(said[1], /^The second factor of erik .+ konzilo first-password erik\.$/);
    // No person signs in as it, and the command gives it no password.
    assert.match(said[2], /^The second factor of konzilo /);
    assert.doesNotMatch(said[2], /first-password/);
    // It is said at each start until erik has a new one, which takes the row away first.
    const [, ofErik] = said;
    said = [];
    await settle();
    assert.deepEqual(said, [ofErik]);
    said = [];
    const opened = new DatabaseSync(database());
    opened.prepare('DELETE FROM two_factor WHERE id = 2').run();
    opened.close();
    await settle();
    assert.deepEqual(said, []);
  });

  // As where Forgejo's settings have lost the key they had.
  test('stays none where nothing sealed opens by the public one, and the site is told so', async () => {
    site({ people: { anna: 'the key of another site', erik: 'the key of another site' } });
    const as = () => [readFileSync(join(conf, 'app.ini'), 'utf8'), read((opened) => opened.prepare('SELECT * FROM two_factor').all())];
    const before = as();
    await settle();
    assert.deepEqual(as(), before);
    assert.deepEqual(readdirSync(conf), ['app.ini']);
    assert.deepEqual(migrations(), ['v14a_migrate_task_secrets']);
    assert.equal(said.length, 1);
    assert.match(said[0], /^Nothing that Forgejo keeps locked opens with the key it has/);
    assert.match(said[0], /Nothing is changed, and the site starts as it was\./);
  });

  test('is made the site\'s own where the settings hold it empty in quotes, or hold the public one', async () => {
    for (const none of ['""', "''", '``', `\`${PUBLIC_KEY}\``]) {
      site();
      writeFileSync(join(conf, 'app.ini'), settings(none));
      await settle();
      settledWith();
    }
  });

  test('stays as it is where the settings hold it in quotes', async () => {
    site({ people: { anna: 'a # key', erik: 'a # key' } });
    for (const own of ['"a # key"', '`a # key`']) {
      writeFileSync(join(conf, 'app.ini'), settings(own));
      await settle();
      assert.equal(keyNow(), own);
      assert.deepEqual(opensBy('a # key'), PEOPLE);
      assert.deepEqual(said, []);
    }
  });

  test('is written where Forgejo reads it in settings with two such sections', async () => {
    for (const twice of [
      (line) => `[security]\n${line}[server]\nA = 1\n[security]\nINSTALL_LOCK = true\n`,
      (line) => `[security]\nINSTALL_LOCK = true\n[server]\nA = 1\n[security]\n${line}`,
      (line) => `[security]\nSECRET_KEY = \n[server]\nA = 1\n[security]\n${line}`,
    ]) {
      site();
      writeFileSync(join(conf, 'app.ini'), twice('SECRET_KEY = \n'));
      await settle();
      const [key] = /[0-9a-f]{64}/.exec(readFileSync(join(conf, 'app.ini'), 'utf8'));
      assert.equal(readFileSync(join(conf, 'app.ini'), 'utf8'), twice(`SECRET_KEY = ${key}\n`));
      assert.deepEqual(opensBy(key), PEOPLE);
    }
  });

  // The settings are made whole, with the key, before the database is changed.
  test('stays none where the settings cannot be given it, and the site starts as it was', async () => {
    const cases = [
      () => writeFileSync(join(conf, 'app.ini'), '[server]\nA = `a value that never ends\n'),
      // A folder in the way stands in for whatever keeps a file from being written there.
      () => mkdirSync(join(conf, 'app.ini.new')),
    ];
    for (const spoil of cases) {
      site();
      spoil();
      const before = readFileSync(join(conf, 'app.ini'), 'utf8');
      await settle();
      assert.equal(readFileSync(join(conf, 'app.ini'), 'utf8'), before);
      assert.deepEqual(opensBy(PUBLIC_KEY), PEOPLE);
      assert.deepEqual(migrations(), ['v14a_migrate_task_secrets']);
      assert.equal(existsSync(join(conf, KEY_ON_ITS_WAY)), false);
      assert.match(said.join('\n'), /^Forgejo could not be given a key of its own: .+ Nothing is changed, and the site starts as it was\./);
      said = [];
    }
  });

  test('keeps no site from starting where its database cannot be looked in, and says so', async () => {
    site();
    writeFileSync(database(), 'no database');
    await settle();
    assert.equal(readFileSync(database(), 'utf8'), 'no database');
    assert.deepEqual(readdirSync(conf), ['app.ini']);
    assert.match(said.join('\n'), /^Forgejo could not be given a key of its own: .+ Nothing is changed, and the site starts as it was\./);
  });

  test('says that nothing is lost where a change begun cannot be ended, and ends it at the next start', async () => {
    site({ people: { anna: 'the new key', erik: 'the new key' } });
    const opened = new DatabaseSync(database());
    opened.prepare('INSERT INTO forgejo_migration VALUES (?, 1)').run(UNFINISHED);
    opened.close();
    writeFileSync(join(conf, KEY_ON_ITS_WAY), 'the new key\n');
    const inTheWay = join(conf, 'app.ini.new');
    mkdirSync(inTheWay);
    await assert.rejects(settle(), /Nothing is lost\. .+ start the site again, which goes on from there/);
    rmSync(inTheWay, { recursive: true });
    await settle();
    assert.equal(keyNow(), 'the new key');
    assert.deepEqual(opensBy('the new key'), PEOPLE);
    assert.deepEqual(migrations(), ['v14a_migrate_task_secrets']);
    assert.deepEqual(readdirSync(conf), ['app.ini']);
  });

  test('takes in what the public one still opens, where the site has a key of its own', async () => {
    site({ key: 'a'.repeat(64), people: { anna: 'a'.repeat(64), erik: PUBLIC_KEY } });
    await settle();
    assert.equal(settledWith(), 'a'.repeat(64));
  });

  test('waits for the next start where Forgejo runs on the data', async () => {
    site();
    const forgejo = spawn(process.execPath, ['-e', `const { DatabaseSync } = require('node:sqlite'); const one = new DatabaseSync(${JSON.stringify(database())}); one.prepare('SELECT COUNT(*) FROM user').get(); console.log('up'); setInterval(() => {}, 1000);`], { stdio: ['ignore', 'pipe', 'inherit'] });
    try {
      await once(forgejo.stdout, 'data');
      await settle();
      assert.equal(keyNow(), '');
      assert.deepEqual(opensBy(PUBLIC_KEY), PEOPLE);
      assert.deepEqual(readdirSync(conf), ['app.ini']);
      assert.match(said.join('\n'), /first start after the site has been stopped/);
    } finally {
      forgejo.kill();
      await once(forgejo, 'exit');
    }
    await settle();
    settledWith();
  });

  test('is left alone where there is no database yet, and where the settings name a file it is in', async () => {
    site();
    rmSync(database());
    await settle();
    assert.equal(keyNow(), '');
    site();
    const own = settings('').replace('SECRET_KEY = ', 'SECRET_KEY_URI = file:/etc/forgejo/key');
    writeFileSync(join(conf, 'app.ini'), own);
    await settle();
    assert.equal(readFileSync(join(conf, 'app.ini'), 'utf8'), own);
    assert.deepEqual(opensBy(PUBLIC_KEY), PEOPLE);
  });

  test('is written where the settings have no line for it, or no such section', async () => {
    for (const without of [(text) => text.replace('SECRET_KEY = \n', ''), () => 'RUN_MODE = prod\n']) {
      site();
      writeFileSync(join(conf, 'app.ini'), without(settings('')));
      await settle();
      assert.deepEqual(opensBy(keyNow()), PEOPLE);
      assert.match(readFileSync(join(conf, 'app.ini'), 'utf8'), /\[security\]\nSECRET_KEY = [0-9a-f]{64}\n/);
    }
  });

  // Killed as a machine that loses its power stops a program, once at each point it says it is at.
  for (const journal of ['WAL', 'DELETE']) test(`holds through a stop at any point: what it locks is never without a key that opens it, and the next start goes on, with its journal as ${journal}`, async () => {
    const killedAt = (point) => spawnSync(process.execPath, ['--input-type=module', '-e', `import { settleKey } from ${JSON.stringify(KEY_MODULE)}; let at = 0; await settleKey({ folder: ${JSON.stringify(folder)}, at: () => { at += 1; if (at === ${point}) process.kill(process.pid, 'SIGKILL'); } });`], { encoding: 'utf8' });
    const seen = new Set();
    let point = 1;
    for (; ; point += 1) {
      site({ journal });
      const locked = read((opened) => opened.prepare('SELECT secret FROM two_factor').all().map(({ secret }) => Buffer.from(secret)));
      const run = killedAt(point);
      if (run.signal !== 'SIGKILL') {
        assert.equal(run.status, 0, run.stderr);
        break;
      }
      const [key, unfinished, waiting] = [keyNow(), migrations().includes(UNFINISHED), existsSync(join(conf, KEY_ON_ITS_WAY))];
      const opensAll = (one) => opensBy(one).every((words) => words !== null);
      seen.add(`${key === '' ? 'no key' : 'a key'}, ${unfinished ? 'unfinished' : 'whole'}`);
      // Any Forgejo that starts either opens everything, or refuses a database with a step it does not know.
      assert.ok(opensAll(key || PUBLIC_KEY) || unfinished, `stopped at ${point}`);
      if (unfinished) assert.ok(waiting, `stopped at ${point}`);
      if (!unfinished && key !== '') assert.equal(locked.filter(isLeft).length, 0, `stopped at ${point}`);
      if (unfinished && key === '') {
        const next = readFileSync(join(conf, KEY_ON_ITS_WAY), 'utf8').trim();
        assert.ok(opensAll(next), `stopped at ${point}`);
        // The settings are written, and only have to take the others' place, which needs no room.
        assert.equal(readFileSync(join(conf, 'app.ini.new'), 'utf8'), settings(next), `stopped at ${point}`);
      }
      await settle();
      settledWith();
      assert.equal(locked.filter(isLeft).length, 0, `stopped at ${point}, and gone on with`);
    }
    assert.ok(point > 5, `stopped at ${point - 1} points`);
    assert.deepEqual([...seen].sort(), ['a key, unfinished', 'a key, whole', 'no key, unfinished', 'no key, whole']);
  });

  test('stays none where the disk takes no more, and the site starts as it was', async () => {
    site();
    // The database can hold not one row more, as on a full disk.
    const full = new DatabaseSync(database());
    full.exec(`CREATE TRIGGER full BEFORE INSERT ON forgejo_migration BEGIN SELECT RAISE(FAIL, 'database or disk is full'); END`);
    full.close();
    await settle();
    assert.equal(keyNow(), '');
    assert.deepEqual(opensBy(PUBLIC_KEY), PEOPLE);
    assert.match(said.join(), /database or disk is full. Nothing is changed/);
    // A disk that failed as the transaction ended may hold it all the same, sealed by this key.
    const key = readFileSync(join(conf, KEY_ON_ITS_WAY), 'utf8').trim();
    const mended = new DatabaseSync(database());
    mended.exec('DROP TRIGGER full');
    mended.close();
    await settle();
    assert.equal(settledWith(), key);
  });

  test('is not started over where it was stopped half-way and the key on its way is gone', async () => {
    site();
    const opened = new DatabaseSync(database());
    opened.prepare('INSERT INTO forgejo_migration VALUES (?, 1)').run(UNFINISHED);
    opened.close();
    await assert.rejects(settle(), /backup/);
    assert.equal(keyNow(), '');
  });
});
