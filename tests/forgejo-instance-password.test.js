import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, test } from 'node:test';

import { giveInstancePassword, hashed, settleInstancePassword } from '../src/forgejo-secrets/instance-password.js';

// What Forgejo 17.0.5's own command, `forgejo admin user create`, made of a password.
const MADE = {
  password: '80BDJY0aQJfH',
  salt: 'c4486b8eaebc245895f57ce44c6f3755',
  passwd: 'be37d15a18a2e4d8d89b60c0af6f94e3f7e69adec333e79b462fee8a1527548f0b436344fab24a3dc1c6856604bc74e7e3e6',
};

describe('the password of the instance\'s account', () => {
  let root;
  let folder;
  let file;
  before(() => { root = mkdtempSync(join(tmpdir(), `konzilo-instance-password-${process.pid}-`)); });
  after(() => rmSync(root, { recursive: true, force: true }));

  // Forgejo's accounts, the instance's made with a password it is to change, or not.
  const accounts = ({ toChange }) => {
    folder = mkdtempSync(join(root, 'site-'));
    mkdirSync(join(folder, 'data'));
    file = join(folder, 'data/gitea.db');
    const database = new DatabaseSync(file);
    database.exec('CREATE TABLE user (id INTEGER PRIMARY KEY, name TEXT, lower_name TEXT, passwd TEXT, passwd_hash_algo TEXT, salt TEXT, must_change_password INTEGER)');
    for (const [id, name, must] of [[1, 'konzilo', toChange ? 1 : 0], [2, 'anna', 1]]) database.prepare("INSERT INTO user VALUES (?, ?, ?, 'as made', 'pbkdf2$320000$50', '00', ?)").run(id, name, name, must);
    database.close();
  };
  const account = (name) => {
    const database = new DatabaseSync(file, { readOnly: true });
    try {
      return { ...database.prepare('SELECT passwd, passwd_hash_algo AS algo, salt, must_change_password AS must FROM user WHERE name = ?').get(name) };
    } finally {
      database.close();
    }
  };
  const ANNA = { passwd: 'as made', algo: 'pbkdf2$320000$50', salt: '00', must: 1 };
  const takes = (one, password) => one.passwd === hashed(password, one.salt);

  test('is kept as Forgejo keeps one', () => {
    assert.equal(hashed(MADE.password, MADE.salt), MADE.passwd);
  });

  test('is given the account Forgejo made with one nobody knows, which is not asked to change it, and no other account', () => {
    accounts({ toChange: true });
    settleInstancePassword({ folder, read: () => 'a password of its own' });
    const konzilo = account('konzilo');
    assert.ok(takes(konzilo, 'a password of its own'));
    assert.match(konzilo.salt, /^[0-9a-f]{32}$/);
    assert.deepEqual([konzilo.algo, konzilo.must], ['pbkdf2$320000$50', 0]);
    assert.deepEqual(account('anna'), ANNA);
  });

  test('is not read, nor given, once the account has it, nor where there is no database', () => {
    accounts({ toChange: false });
    const before = account('konzilo');
    const read = () => assert.fail('it was read');
    settleInstancePassword({ folder, read });
    assert.deepEqual(account('konzilo'), before);
    settleInstancePassword({ folder: join(folder, 'nothing-here'), read });
  });

  test('stops the start, names the file and says what to do, where the file holds none, and is given at the next', () => {
    accounts({ toChange: true });
    for (const none of ['', null]) assert.throws(() => settleInstancePassword({ folder, read: () => none }), /^Error: The file instance-password, which holds the password of Forgejo's administrator, is empty or cannot be read\. It is in .*local-secrets\/\. Write a password in it, and start the site again\.$/);
    assert.equal(account('konzilo').must, 1);
    settleInstancePassword({ folder, read: () => 'a password' });
    assert.ok(takes(account('konzilo'), 'a password'));
  });

  test('takes the place of the one an archive\'s account had', () => {
    accounts({ toChange: false });
    const database = new DatabaseSync(file);
    giveInstancePassword(database, 'this machine\'s own');
    database.close();
    assert.ok(takes(account('konzilo'), 'this machine\'s own'));
    assert.deepEqual(account('anna'), ANNA);
  });
});
