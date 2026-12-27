// Gives Forgejo's administrator, the instance's account, the password this machine keeps for it, in
// Forgejo's database, with Forgejo down (ADR 0005). Forgejo's own commands take a password as an
// argument alone, which every list of processes shows for as long as the command runs. So the command
// that makes the account has Forgejo make up a password, which nobody is told and the account is to
// change (compose/forgejo/init.sh), and this machine's takes its place here, before Forgejo starts; an
// import does the same with the account an archive holds (src/archive/forgejo-data.js).
//
// The row says by what its password is kept, so that a Forgejo that keeps new ones otherwise reads it
// all the same.

import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { INSTANCE_ACCOUNT } from '../forgejo.js';
import { FORGEJO_DATABASE } from '../update/data-versions.js';

// How Forgejo 17 keeps a password where its settings name no other way: PBKDF2 with SHA-256, by so many
// rounds, to so many bytes.
const [ROUNDS, BYTES] = [320_000, 50];
const KEPT_BY = `pbkdf2$${ROUNDS}$${BYTES}`;

// The password `password` with the salt `salt`, in hexadecimal digits, as Forgejo keeps it.
export const hashed = (password, salt) => pbkdf2Sync(password, Buffer.from(salt, 'hex'), ROUNDS, BYTES, 'sha256').toString('hex');

// Gives the instance's account in Forgejo's database `database`, an open one, the password `password`,
// which it is not asked to change.
export function giveInstancePassword(database, password) {
  const salt = randomBytes(16).toString('hex');
  database.prepare('UPDATE user SET passwd = ?, passwd_hash_algo = ?, salt = ?, must_change_password = 0 WHERE lower_name = ?').run(hashed(password, salt), KEPT_BY, salt, INSTANCE_ACCOUNT);
}

// Gives the instance's account of Forgejo, whose data folder is `folder`, the password `read()` gives,
// where Forgejo has just made the account. Throws, with what to do, where there is none to give.
export function settleInstancePassword({ folder, read }) {
  const file = join(folder, FORGEJO_DATABASE);
  if (!existsSync(file)) return;
  const database = new DatabaseSync(file);
  try {
    database.exec('PRAGMA busy_timeout = 5000');
    if (!database.prepare('SELECT must_change_password AS must FROM user WHERE lower_name = ?').get(INSTANCE_ACCOUNT)?.must) return;
    const password = read();
    if (!password) throw new Error('The file instance-password, which holds the password of Forgejo\'s administrator, is empty or cannot be read. It is in the folder KONZILO_SECRETS names, or, where that names none, in the site\'s local-secrets/. Write a password in it, and start the site again.');
    giveInstancePassword(database, password);
  } finally {
    database.close();
  }
}
