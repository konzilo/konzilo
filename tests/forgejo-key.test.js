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
  // by the public one where Forgejo's settings hold none.
  const site = ({ key = '', people = { anna: PUBLIC_KEY, erik: PUBLIC_KEY } } = {}) => {
    folder = mkdtempSync(join(root, 'site-'));
    conf = join(folder, 'custom/conf');
    for (const one of ['data', 'custom/conf']) mkdirSync(join(folder, one), { recursive: true });
    writeFileSync(join(conf, 'app.ini'), settings(key), { mode: 0o600 });
    const made = new DatabaseSync(database());
    made.exec('PRAGMA journal_mode = WAL; CREATE TABLE user (id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE two_factor (id INTEGER PRIMARY KEY, uid INTEGER, secret BLOB); CREATE TABLE forgejo_migration (id TEXT PRIMARY KEY NOT NULL, created_unix INTEGER)');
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
    assert.deepEqual(new Set(opensBy(PUBLIC_KEY)), new Set([null]));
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

  test('stays none where one thing sealed does not open by the public one, and the site is told so', async () => {
    site({ people: { anna: PUBLIC_KEY, erik: 'the key of another site' } });
    const as = () => [readFileSync(join(conf, 'app.ini'), 'utf8'), read((opened) => opened.prepare('SELECT * FROM two_factor').all())];
    const before = as();
    await settle();
    assert.deepEqual(as(), before);
    assert.deepEqual(readdirSync(conf), ['app.ini']);
    assert.deepEqual(migrations(), ['v14a_migrate_task_secrets']);
    assert.equal(said.length, 1);
    assert.match(said[0], /^The second factor of erik does not open with the key Forgejo has/);
    assert.match(said[0], /Nothing is changed, and the site starts as it was\./);
    assert.match(said[0], /konzilo first-password erik/);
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
  test('holds through a stop at any point: what it locks is never without a key that opens it, and the next start goes on', async () => {
    const killedAt = (point) => spawnSync(process.execPath, ['--input-type=module', '-e', `import { settleKey } from ${JSON.stringify(KEY_MODULE)}; let at = 0; await settleKey({ folder: ${JSON.stringify(folder)}, at: () => { at += 1; if (at === ${point}) process.kill(process.pid, 'SIGKILL'); } });`], { encoding: 'utf8' });
    const seen = new Set();
    let point = 1;
    for (; ; point += 1) {
      site();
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
      if (unfinished && key === '') assert.ok(opensAll(readFileSync(join(conf, KEY_ON_ITS_WAY), 'utf8').trim()), `stopped at ${point}`);
      await settle();
      settledWith();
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
