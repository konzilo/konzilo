// What Forgejo seals in its database by the key of its settings, `SECRET_KEY` in `app.ini`, found,
// opened and sealed anew without Forgejo, so that a site's key can be changed while Forgejo is down
// (key.js): people's second factors above all, since whoever has the key and a copy of the database
// makes their codes, and whoever has lost the key has none that Forgejo takes.
//
// Forgejo derives a key for each of its contexts from the one of its settings by HKDF with SHA-256,
// and seals by XChaCha20-Poly1305, 24 bytes of nonce first, bound to the column and the row's ID, and,
// in JSON, to the field (its modules/keying). The password of an LDAP source alone it seals by
// AES-256-CFB, by the key's SHA-256, bound to nothing (its modules/secret). Node has no XChaCha20, only
// the ChaCha20 it is made of, so its subkey is made here, as draft-irtf-cfrg-xchacha defines it.

import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';

import { isCoreAccount } from '../people.js';

// The key Forgejo falls back on where its settings give none, which its source holds for anyone to read.
export const PUBLIC_KEY = '!#@FDEWREWR&*(';

// The major of Forgejo whose source SEALED was read in.
export const READ_AT = 17;

const NONCE = 24;
const TAG = 16;

// HChaCha20: the subkey of `key` for the first 16 bytes of an XChaCha20 nonce. OpenSSL gives ChaCha20's
// block with the state it began from added, so its first and last rows are had by taking that away.
function subkeyOf(key, nonce) {
  const start = nonce.subarray(0, 16);
  const block = createCipheriv('chacha20', key, start).update(Buffer.alloc(64));
  const constants = Buffer.from('expand 32-byte k');
  const subkey = Buffer.alloc(32);
  for (let at = 0; at < 16; at += 4) {
    subkey.writeUInt32LE((block.readUInt32LE(at) - constants.readUInt32LE(at)) >>> 0, at);
    subkey.writeUInt32LE((block.readUInt32LE(48 + at) - start.readUInt32LE(at)) >>> 0, 16 + at);
  }
  return subkey;
}

const cipherOf = (make, { key, context }, nonce) => make(
  'chacha20-poly1305',
  subkeyOf(Buffer.from(hkdfSync('sha256', key, '', context, 32)), nonce),
  Buffer.concat([Buffer.alloc(4), nonce.subarray(16)]),
  { authTagLength: TAG },
);

// Seals the bytes `plain` as Forgejo does, by the key `key` of its settings, for the context `context`,
// bound to the bytes `bound`.
export function sealed(plain, { key, context, bound }) {
  const nonce = randomBytes(NONCE);
  const cipher = cipherOf(createCipheriv, { key, context }, nonce).setAAD(bound, { plaintextLength: plain.length });
  return Buffer.concat([nonce, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
}

// What `held` was sealed from, or null where that key, context and binding do not open it.
export function opened(held, { key, context, bound }) {
  if (held.length < NONCE + TAG) return null;
  const text = held.subarray(NONCE, -TAG);
  const cipher = cipherOf(createDecipheriv, { key, context }, held.subarray(0, NONCE)).setAAD(bound, { plaintextLength: text.length }).setAuthTag(held.subarray(-TAG));
  try {
    return Buffer.concat([cipher.update(text), cipher.final()]);
  } catch {
    return null;
  }
}

const aesKey = (key) => createHash('sha256').update(key).digest();
const sealedByAes = (plain, key) => {
  const start = randomBytes(16);
  return Buffer.concat([start, createCipheriv('aes-256-cfb', aesKey(key), start).update(plain.toString('base64'))]);
};
// A wrong key is told by what it opens being no base64, which is all Forgejo has to tell it by too.
const openedByAes = (held, key) => {
  if (held.length < 16) return null;
  const text = createDecipheriv('aes-256-cfb', aesKey(key), held.subarray(0, 16)).update(held.subarray(16)).toString('latin1');
  const plain = Buffer.from(text, 'base64');
  return plain.toString('base64') === text ? plain : null;
};

const byId = (name, id) => {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64BE(BigInt.asUintN(64, BigInt(id)));
  return Buffer.concat([Buffer.from(`${name}:`), bytes]);
};

// Every place Forgejo seals something in: the table and the column, the context, the name it is bound
// by, and what a person calls the row `id`, `who` the name of the account it is of. A column whose text
// is JSON has `fields`, each sealed for itself and written as text.
const SEALED = [
  { table: 'two_factor', column: 'secret', context: 'totp', bound: 'secret', account: 'uid', what: ({ id, who }) => `the second factor ${who === null ? id : `of ${who}`}`, mend: ({ who }) => who && !isCoreAccount(who) && `To have ${who} set up a new second factor, run konzilo first-password ${who}.` },
  { table: 'webhook', column: 'header_authorization_encrypted', context: 'webhook', bound: 'header_authorization_encrypted', what: ({ id }) => `the authorization of webhook ${id}` },
  { table: 'push_mirror', column: 'private_key', context: 'pushmirror', bound: 'private_key', what: ({ id }) => `the key of push mirror ${id}` },
  { table: 'mirror', column: 'encrypted_remote_address', context: 'pullmirror', bound: 'remote_address_auth', what: ({ id }) => `the address of mirror ${id}` },
  { table: 'secret', column: 'data', context: 'action_secret', bound: 'data', what: ({ id }) => `the secret ${id} of Forgejo's actions` },
  { table: 'task', column: 'payload_content', context: 'migrate_repo_task', fields: ['clone_addr_encrypted', 'auth_password_encrypted', 'auth_token_encrypted'], written: 'base64', what: ({ id }) => `what brings a repository in by task ${id}` },
  { table: 'login_source', column: 'cfg', aes: true, fields: ['BindPasswordEncrypt'], written: 'hex', what: ({ id }) => `the password of sign-in source ${id}` },
];

const textOf = (value) => (typeof value === 'string' ? value : value === null ? '' : Buffer.from(value).toString('utf8'));
const jsonOf = (text) => {
  try {
    return JSON.parse(text) ?? {};
  } catch {
    return {};
  }
};
// Go writes a task's base64 without the padding.
const asWritten = (bytes, encoding) => bytes.toString(encoding).replace(/=+$/, '');

// Each value sealed in Forgejo's database `database`, an open one: `what` a person calls it, `mend`, what
// they do where it opens by no key, or null, `open(key)`, the bytes it was sealed from, or null where
// `key` does not open it, and `put(plain, key)`, which seals `plain` by `key` in its place. An empty one
// holds nothing, and is not given.
export function sealedValues(database) {
  const tables = new Set(database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(({ name }) => name));
  const values = [];
  for (const { table, column, context, bound, account = null, aes = false, fields = null, written = null, what, mend = () => null } of SEALED) {
    if (!tables.has(table)) continue;
    const who = account === null ? 'NULL' : `(SELECT name FROM user WHERE user.id = ${table}.${account})`;
    const read = database.prepare(`SELECT ${column} AS value FROM ${table} WHERE id = ?`);
    const write = database.prepare(`UPDATE ${table} SET ${column} = ? WHERE id = ?`);
    for (const { id, who: name, value } of database.prepare(`SELECT id, ${who} AS who, ${column} AS value FROM ${table} ORDER BY id`).all()) {
      const add = (held, by, put) => values.push({
        what: what({ id, who: name }),
        mend: mend({ who: name }) || null,
        open: (key) => (aes ? openedByAes(held, key) : opened(held, { key, context, bound: by })),
        put: (plain, key) => put(aes ? sealedByAes(plain, key) : sealed(plain, { key, context, bound: by })),
      });
      if (fields === null) {
        if (value?.length > 0) add(Buffer.from(value), byId(bound, id), (bytes) => write.run(bytes, id));
        continue;
      }
      for (const field of fields) {
        const held = jsonOf(textOf(value))[field];
        if (typeof held !== 'string' || held === '') continue;
        // In the text as it stands, so that nothing beside it is written otherwise than Forgejo wrote it.
        add(Buffer.from(held, written), byId(`${column}:${field}`, id), (bytes) => {
          const now = read.get(id).value;
          const after = textOf(now).replace(held, () => asWritten(bytes, written));
          if (after === textOf(now)) throw new Error(`${what({ id, who: name })} is not written as it reads`);
          write.run(typeof now === 'string' ? after : Buffer.from(after), id);
        });
      }
    }
  }
  return values;
}
