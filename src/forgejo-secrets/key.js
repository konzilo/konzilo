// Gives a site's Forgejo a key of its own, by which it seals what it holds, people's second factors
// among it (sealed.js), where its settings hold none, and seals all of it anew by that key, as Forgejo
// is down, before it starts (ADR 0007). A new site has its key before its database is made
// (compose/forgejo/init.sh); what comes here is a site made before sites had one, a backup or an
// archive of such a site, and what an earlier key's database holds beside a later key's settings.
//
// The key is in Forgejo's settings and what it seals in Forgejo's database, two files, which no one
// write changes together. So the key is first put beside the settings, in KEY_ON_ITS_WAY; then, in one
// transaction, all is sealed by it and UNFINISHED is written among the names of the steps Forgejo's
// database has taken, over one of which it does not know any Forgejo refuses to start; then the key is
// put in the settings; then UNFINISHED is taken away; and last KEY_ON_ITS_WAY. Stopped at any point,
// the next start goes on from there, and until it has, a Forgejo of whichever release that is started
// without it opens all it holds or does not start at all, rather than turn everybody away. Where
// anything does not open by the key Forgejo has, nothing is changed.
//
// SQLite leaves what a row held in the file when the row goes or is written anew, in pages and parts of
// pages nothing is in, and a copy of the file carries that too: an earlier second factor of somebody's,
// say, which the public key opens. So before anything is sealed anew the database is written anew, by
// `VACUUM`, with what its rows hold and nothing else; and what is then sealed anew is written over
// (`secure_delete`), and the journal emptied. First, so that a stop in it leaves the site as it was, and
// the next start does it again; and a database there is no room to write anew is left as it was, whole.

import { randomBytes } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { settingsOf } from '../archive/forgejo-data.js';
import { FORGEJO_DATABASE } from '../update/data-versions.js';
import { PUBLIC_KEY, sealedValues } from './sealed.js';

const SETTINGS = 'custom/conf/app.ini';

// The file beside Forgejo's settings that holds the key until the change to it is done, by which the
// first step of a start (compose/forgejo/init.sh) knows that it is not.
export const KEY_ON_ITS_WAY = 'konzilo-key-on-its-way';

// What stands among the names of Forgejo's own steps, `forgejo_migration`, while its settings may not
// hold the key its database is sealed by.
export const UNFINISHED = 'konzilo_key-on-its-way';

const wait = (ms) => new Promise((go) => setTimeout(go, ms));
const synced = (path) => {
  const opened = openSync(path, 'r');
  try {
    fsyncSync(opened);
  } finally {
    closeSync(opened);
  }
};

// Writes `text` at `path` whole or not at all, for its owner alone, through any loss of power.
function put(path, text) {
  const beside = `${path}.new`;
  rmSync(beside, { force: true });
  writeFileSync(beside, text, { mode: 0o600 });
  synced(beside);
  renameSync(beside, path);
  synced(dirname(path));
}

const readKey = (text) => settingsOf(text)['security\0SECRET_KEY'] ?? '';

// Forgejo's settings `text` with the key `key`, and nothing else changed.
function withKey(text, key) {
  const line = `SECRET_KEY = ${key}`;
  const lines = text.split('\n');
  const section = lines.findIndex((one) => /^\s*\[security\]\s*$/.test(one));
  if (section === -1) {
    lines.splice(lines.at(-1) === '' ? -1 : lines.length, 0, ...(text.trim() === '' ? [] : ['']), '[security]', line);
  } else {
    const next = lines.findIndex((one, at) => at > section && /^\s*\[/.test(one));
    const at = lines.findIndex((one, index) => index > section && (next === -1 || index < next) && /^\s*SECRET_KEY\s*=/.test(one));
    lines.splice(at === -1 ? section + 1 : at, at === -1 ? 0 : 1, line);
  }
  const written = lines.join('\n');
  if (readKey(written) !== key) throw new Error('Forgejo\'s settings cannot be given a key: they are not written as Forgejo writes them');
  return written;
}

const isUnfinished = (database) => database.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'forgejo_migration'").get() !== undefined
  && database.prepare('SELECT 1 FROM forgejo_migration WHERE id = ?').get(UNFINISHED) !== undefined;

// Forgejo's database `file`, open to nothing else until it is closed, or null where something has it
// open for `patience` ms, as a Forgejo that runs does for as long as it runs.
async function alone(file, patience) {
  for (const last = Date.now() + patience; ; await wait(100)) {
    const database = new DatabaseSync(file);
    try {
      // Each write is on the disk before the next step, and what it takes the place of is gone from there,
      // from the journal too, once it is made.
      database.exec('PRAGMA locking_mode = EXCLUSIVE; PRAGMA synchronous = FULL; PRAGMA secure_delete = ON; PRAGMA journal_size_limit = 0; BEGIN EXCLUSIVE; COMMIT');
      return database;
    } catch (error) {
      database.close();
      if ((error.errcode & 0xff) !== SQLITE_BUSY) throw error;
      if (Date.now() >= last) return null;
    }
  }
}
const SQLITE_BUSY = 5;

// What of `database` is to be sealed by a key of the site's own: { toSeal, shut }, each value with what
// it was sealed from, and the first that the public key does not open, or null. `held`: the key of
// Forgejo's settings, or '' where they have none, and nothing can be sealed by another than the public.
function look(database, held) {
  const values = sealedValues(database).filter((one) => held === '' || one.open(held) === null).map((one) => ({ one, plain: one.open(PUBLIC_KEY) }));
  return { toSeal: values.filter(({ plain }) => plain !== null), shut: values.find(({ plain }) => plain === null)?.one ?? null };
}

const sentence = (text) => `${text[0].toUpperCase()}${text.slice(1)}`;
const UNCHANGED = 'Nothing is changed, and the site starts as it was. It is tried again at each start.';

// Sees to it that Forgejo, whose data folder is `folder`, seals what it holds by a key of the site's
// own, and that nothing it holds opens by the public one: goes on with a change that was stopped, makes
// one where none has been made, and changes nothing where all is as it should be, as it is at each
// start but a site's first on this release. `log(line)` says what was done, or why nothing was. Throws
// where a change was begun that cannot be ended, and Forgejo must not start. `patience`: for how many ms
// it waits for whoever else has the database open; `at()`: called at each point where a stop leaves
// something else on the disk, for the tests.
export async function settleKey({ folder, log = () => {}, patience = 10_000, at = () => {} }) {
  const file = join(folder, FORGEJO_DATABASE);
  const settings = join(folder, SETTINGS);
  const waiting = join(dirname(settings), KEY_ON_ITS_WAY);
  if (!existsSync(file) || !existsSync(settings)) return;
  const text = readFileSync(settings, 'utf8');
  if (settingsOf(text)['security\0SECRET_KEY_URI']) return;
  const held = readKey(text);
  const begun = existsSync(waiting) ? readFileSync(waiting, 'utf8').trim() : '';
  const refused = ({ shut }) => held === '' && shut !== null;
  const refuse = ({ shut }) => {
    rmSync(waiting, { force: true });
    log(`${sentence(shut.what)} does not open with the key Forgejo has, so Forgejo cannot be given a key of its own. ${UNCHANGED}${shut.mend ? ` ${shut.mend}` : ''}`);
  };

  if (begun === '') {
    const database = new DatabaseSync(file, { readOnly: true });
    try {
      database.exec('PRAGMA busy_timeout = 5000');
      if (!isUnfinished(database)) {
        const found = look(database, held);
        if (refused(found)) return refuse(found);
        if (held !== '' && found.toSeal.length === 0) return;
      }
    } finally {
      database.close();
    }
  }

  const database = await alone(file, patience);
  if (database === null) return log('Forgejo runs on this site\'s data, so it cannot be given a key of its own now. Nothing is changed. It is given one at the first start after the site has been stopped.');
  try {
    if (isUnfinished(database)) {
      if (begun === '') throw new Error(`Forgejo's data was being given a key of its own when that was stopped, and the key, custom/conf/${KEY_ON_ITS_WAY} in Forgejo's volume, is gone. Restore the site's latest backup.`);
    } else {
      const found = look(database, held);
      if (refused(found)) return refuse(found);
      try {
        if (held === '' || found.toSeal.length > 0) {
          database.exec('VACUUM');
          at();
        }
        if (held === '' && begun === '') {
          put(waiting, `${randomBytes(32).toString('hex')}\n`);
          at();
        }
        const key = held || readFileSync(waiting, 'utf8').trim();
        database.exec('BEGIN EXCLUSIVE');
        for (const { one, plain } of found.toSeal) {
          one.put(plain, key);
          at();
        }
        if (held === '') database.prepare('INSERT INTO forgejo_migration (id, created_unix) VALUES (?, ?)').run(UNFINISHED, Math.floor(Date.now() / 1000));
        at();
        database.exec('COMMIT');
      } catch (error) {
        if (database.isTransaction) database.exec('ROLLBACK');
        return log(`Forgejo could not be given a key of its own: ${error.message}. ${UNCHANGED}`);
      }
      at();
    }
    // From here on there is only forward: what Forgejo holds opens by the key alone.
    const key = isUnfinished(database) ? readFileSync(waiting, 'utf8').trim() : held;
    if (held !== key) {
      put(settings, withKey(text, key));
      at();
    }
    database.prepare('DELETE FROM forgejo_migration WHERE id = ?').run(UNFINISHED);
    // All of it from the log, where Forgejo keeps one, into the database's own file, and the log emptied.
    database.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    at();
    rmSync(waiting, { force: true });
    synced(dirname(waiting));
    log('Forgejo locks people\'s second factors, and whatever else it keeps locked, with a key of this site\'s own from now on. Everybody signs in as before.');
  } finally {
    database.close();
  }
}
