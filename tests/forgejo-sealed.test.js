import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, test } from 'node:test';

import { opened, PUBLIC_KEY, READ_AT, sealed, sealedValues } from '../src/forgejo-secrets/sealed.js';

// What Forgejo 17.0.5's own code, its modules/keying and modules/secret, seals by the key it has where
// its settings give none, each as the table and the row it is made for: the plaintext, and what is held.
const HELD = [
  ['two_factor', 1, 'what totp holds', '3NAnIksDrRXEIDegxLsXeeyMJP1gOKhBuCc6Iy8s0qySBC5/MdKYYI5Uc5IulP+MpPFwF6guPg=='],
  ['webhook', 2, 'what webhook holds', 'WqzUjHbrLWMcbquh3d0utj+bWy930UCtDuARp/b83++26gKi3FSvWp3EHsfyXxXw1HrkSnp8MhGAOw=='],
  ['push_mirror', 3, 'what pushmirror holds', 'SrQPWEXvJXYdQzlo8Vgr1QdlP4d4WGTyz+lTIqjK3fiGPGPljLcWzwJLvD5AUjdJ3tGuV0MxjVZj24qyog=='],
  ['mirror', 4, 'what pullmirror holds', 'fgBA2JqhHYTPpULQg83mzAWJGCTzMSUKRrogL9jK75eDiUrMQj0IBSvdfN13HO/RX9Q+bXELTgYZjhaL8w=='],
  ['secret', 5, 'what action_secret holds', 'BClp3Uqn8XmPrHXtYwFqqJLZWOmGi8oSZVs/dhYgidv6/aMjRHBnsJesSm2Db8XlvAzqmmxLpn847/TURzeRiA=='],
];
const TASKS = [
  ['clone_addr_encrypted', 6, 'what clone_addr_encrypted holds', '2FjzXw+XAhpAVbyzzmwWHurMvfNVeFI5iD1mCvayBZk6loIs3QqnLVqBV27Wd+mzoXxqaxpbrm+bV1cuvE7pbatdrqhPU3M='],
  ['auth_password_encrypted', 7, 'what auth_password_encrypted holds', 'F1b5KsV85F28qiM0tbvW3ZXhrfgRvvhnUQSomsSQmH3hocsw2d7Xkyq0bw7PopFpKh32AgEyA3pW2kyhyS2cD7lckHje2f8VqE4='],
  ['auth_token_encrypted', 8, 'what auth_token_encrypted holds', 'JSUR0UUhjrXBmhpWufuQb19yOm5EgxFur7FcCej4DE9EfOGaGVjxLy7EeWgvrv3B/L7Sk7DxyadW/uZy3neBYfpZmpcT9Zc='],
];
const LDAP = '5c55f30231d5db1d0a55dfa5df69e8b888561c61c4919771a19fa8746fdddffe315a39b7';
const COLUMNS = { two_factor: 'secret', webhook: 'header_authorization_encrypted', push_mirror: 'private_key', mirror: 'encrypted_remote_address', secret: 'data' };

// The places of Forgejo's database that hold something sealed, filled with the above.
function filled() {
  const database = new DatabaseSync(':memory:');
  database.exec(`
    CREATE TABLE user (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE two_factor (id INTEGER PRIMARY KEY, uid INTEGER, secret BLOB);
    CREATE TABLE webhook (id INTEGER PRIMARY KEY, header_authorization_encrypted BLOB);
    CREATE TABLE push_mirror (id INTEGER PRIMARY KEY, private_key BLOB);
    CREATE TABLE mirror (id INTEGER PRIMARY KEY, encrypted_remote_address BLOB);
    CREATE TABLE secret (id INTEGER PRIMARY KEY, data BLOB);
    CREATE TABLE task (id INTEGER PRIMARY KEY, payload_content TEXT);
    CREATE TABLE login_source (id INTEGER PRIMARY KEY, cfg TEXT);
    INSERT INTO user VALUES (7, 'anna');
  `);
  for (const [table, id, , text] of HELD) database.prepare(`INSERT INTO ${table} (id, ${COLUMNS[table]}) VALUES (?, ?)`).run(id, Buffer.from(text, 'base64'));
  database.exec('UPDATE two_factor SET uid = 7');
  for (const [field, id, , text] of TASKS) database.prepare('INSERT INTO task VALUES (?, ?)').run(id, JSON.stringify({ repo_name: 'a & b', [field]: text.replace(/=+$/, '') }));
  database.prepare('INSERT INTO login_source VALUES (9, ?)').run(JSON.stringify({ Host: 'ldap.example.org', BindPasswordEncrypt: LDAP }));
  return database;
}
const PLAIN = [...HELD, ...TASKS].map(([, , plain]) => plain).concat('what ldap holds').sort();
const readBy = (database, key) => sealedValues(database).map((one) => one.open(key)?.toString('utf8') ?? null).sort();

describe('what Forgejo seals by its key', () => {
  // The value modules/keying/keying_test.go keeps as one its later versions have to open.
  test('opens what Forgejo keeps to prove that it opens it, and nothing where the key, the context or the row is another', () => {
    const known = Buffer.from('LABcdFTke+FAESOAUkaQvdFO/tLFdugvXHqUYQaESy9eCedUsorjpe1N350NN+AU7gv6xyK3DHuugD+wjnVcNvt+9hA', 'base64');
    const key = Buffer.from([0, 1, 2, 3, 4, 5, 6, 7]);
    const bound = Buffer.from([5, 6]);
    assert.equal(opened(known, { key, context: 'TESTING PURPOSES', bound }).toString('utf8'), 'Forgejo is run by [Redacted]');
    assert.equal(opened(known, { key: Buffer.from([2, 1, 2, 3, 4, 5, 6, 7]), context: 'TESTING PURPOSES', bound }), null);
    assert.equal(opened(known, { key, context: 'TESTING', bound }), null);
    assert.equal(opened(known, { key, context: 'TESTING PURPOSES', bound: Buffer.from([5]) }), null);
    assert.equal(opened(known.subarray(0, 24), { key, context: 'TESTING PURPOSES', bound }), null);
  });

  test('seals what it opens again, each time by a nonce of its own', () => {
    const one = { key: 'a key', context: 'totp', bound: Buffer.from('secret:1') };
    const [first, second] = [sealed(Buffer.from('words'), one), sealed(Buffer.from('words'), one)];
    assert.notDeepEqual(first, second);
    for (const held of [first, second]) assert.equal(opened(held, one).toString('utf8'), 'words');
  });

  test('finds and opens each place Forgejo seals something in, as Forgejo sealed it', () => {
    assert.deepEqual(readBy(filled(), PUBLIC_KEY), PLAIN);
    assert.deepEqual(new Set(readBy(filled(), 'another key')), new Set([null]));
  });

  test('takes what holds nothing for nothing: no row, an empty column, and no field', () => {
    const database = filled();
    for (const [table, column] of Object.entries(COLUMNS)) database.exec(`UPDATE ${table} SET ${column} = ''`);
    database.exec("UPDATE webhook SET header_authorization_encrypted = NULL; UPDATE task SET payload_content = '{}'; UPDATE login_source SET cfg = '{\"BindPasswordEncrypt\":\"\"}'; INSERT INTO task VALUES (20, ''), (21, NULL), (22, 'no JSON')");
    assert.deepEqual(sealedValues(database), []);
    assert.deepEqual(sealedValues(new DatabaseSync(':memory:')), [], 'nor a table that is not there');
  });

  test('seals each anew in its place, so that the new key alone opens it, and changes nothing beside it', () => {
    const database = filled();
    for (const one of sealedValues(database)) one.put(one.open(PUBLIC_KEY), 'a key of its own');
    assert.deepEqual(readBy(database, 'a key of its own'), PLAIN);
    assert.deepEqual(new Set(readBy(database, PUBLIC_KEY)), new Set([null]));
    assert.equal(JSON.parse(database.prepare('SELECT payload_content AS text FROM task WHERE id = 6').get().text).repo_name, 'a & b');
    assert.equal(JSON.parse(database.prepare('SELECT cfg AS text FROM login_source').get().text).Host, 'ldap.example.org');
  });

  test('names each as a person knows it', () => {
    assert.deepEqual(sealedValues(filled()).slice(0, 2).map(({ what }) => what), ['the second factor of anna', 'the authorization of webhook 2']);
  });

  // The places were read in the source of the release versions.env pins: modules/keying/keying.go names
  // each context, and `git grep -n 'keying\.\|EncryptSecret'` each use.
  test('was read in the source of the major of Forgejo that runs', () => {
    const [, major] = /^FORGEJO=(\d+)\./m.exec(readFileSync(new URL('../versions.env', import.meta.url), 'utf8'));
    assert.equal(READ_AT, Number(major), 'read modules/keying and every use of setting.SecretKey in the new major, mend src/forgejo-secrets/sealed.js where one is new, and then its READ_AT');
  });
});
