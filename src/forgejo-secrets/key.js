// Gives a site's Forgejo a key of its own, by which it seals what it holds, people's second factors
// among it (sealed.js), where its settings hold none, and seals all of it anew by that key, as Forgejo
// is down, before it starts (ADR 0007). A new site has its key before its database is made
// (compose/forgejo/init.sh); what comes here is a site made before sites had one, a backup or an
// archive of such a site, and what an earlier key's database holds beside a later key's settings.
//
// The key is in Forgejo's settings and what it seals in Forgejo's database, two files, which no one
// write changes together. So the key is first put beside the settings, in KEY_ON_ITS_WAY, and the new
// settings with it, whole, beside those Forgejo reads; then, in one transaction, all is sealed by it and
// UNFINISHED is written among the names of the steps Forgejo's database has taken, over one of which it
// does not know any Forgejo refuses to start; then the new settings take the others' place, for which
// the disk needs no room; then UNFINISHED is taken away; and last KEY_ON_ITS_WAY. Stopped at any point,
// the next start goes on from there, and until it has, a Forgejo of whichever release that is started
// without it opens all it holds or does not start at all, rather than turn everybody away. Whatever
// goes wrong before the transaction ends leaves the site as it was.
//
// What opens by no key is lost to Forgejo already, so it stays as it is, and whose it is is said, while
// all else is sealed by the new key. Only where nothing at all opens by the public one is nothing
// changed, since Forgejo's settings have then lost a key they had, and may be given it back.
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

import { FORGEJO_DATABASE } from '../update/data-versions.js';
import { PUBLIC_KEY, sealedValues } from './sealed.js';
import { SECRET_KEY, settingsOf, withKey } from './settings.js';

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

// The file `path` in two steps, each through any loss of power: prepared() writes `text` beside it, for
// its owner alone, unless it is there already, and placed() puts that in its place.
const besideOf = (path) => `${path}.new`;
function prepared(path, text) {
  const beside = besideOf(path);
  if (!existsSync(beside) || readFileSync(beside, 'utf8') !== text) writeFileSync(beside, text, { mode: 0o600 });
  synced(beside);
  synced(dirname(path));
}
function placed(path) {
  renameSync(besideOf(path), path);
  synced(dirname(path));
}

// Takes away what is beside Forgejo's settings and no part of them, where it can be taken away.
const takeAway = (path) => {
  try {
    rmSync(path, { force: true });
  } catch {
    // It stays, and Forgejo reads none of it.
  }
};

// Whether Forgejo's database `database` was being sealed by a new key when that was stopped.
export const isUnfinished = (database) => database.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'forgejo_migration'").get() !== undefined
  && database.prepare('SELECT 1 FROM forgejo_migration WHERE id = ?').get(UNFINISHED) !== undefined;

// Has Forgejo's database `database` say so no longer.
export const finish = (database) => database.prepare('DELETE FROM forgejo_migration WHERE id = ?').run(UNFINISHED);

// The key Forgejo's settings `text` give it, or '' where they give none, or the public one.
const ownKey = (text) => {
  const key = settingsOf(text)[SECRET_KEY] ?? '';
  return key === PUBLIC_KEY ? '' : key;
};

// The key that opens what the database in Forgejo's data folder `folder` holds, or is to: the settings'
// own, or, while they have none, the one on its way there; or ''. The latter is read first, since it
// goes once the settings have it.
export function keyOf(folder) {
  const read = (path) => {
    try {
      return readFileSync(join(folder, path), 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return '';
    }
  };
  const coming = read(join(dirname(SETTINGS), KEY_ON_ITS_WAY)).trim();
  return ownKey(read(SETTINGS)) || coming;
}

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

// Puts all of the log of `database`, where Forgejo keeps one, into the database's own file, and empties
// the log, which gives its room back.
const emptyLog = (database) => {
  try {
    database.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } catch {
    // SQLite does it as the database is closed, or is next in use.
  }
};

// What of `database` the key `held` of Forgejo's settings, '' where they have none, does not open:
// { toSeal, shut }, what the public key opens, each { one, plain }, with what it was sealed from, and
// what that does not open either.
function look(database, held) {
  const values = sealedValues(database).filter((one) => held === '' || one.open(held) === null).map((one) => ({ one, plain: one.open(PUBLIC_KEY) }));
  return { toSeal: values.filter(({ plain }) => plain !== null), shut: values.filter(({ plain }) => plain === null).map(({ one }) => one) };
}

// The same of the database `file`, which is only read, and whether the change of its key is `unfinished`.
function lookIn(file, held) {
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    database.exec('PRAGMA busy_timeout = 5000');
    return { unfinished: isUnfinished(database), ...look(database, held) };
  } finally {
    database.close();
  }
}

const sentence = (text) => `${text[0].toUpperCase()}${text.slice(1)}`;
const UNCHANGED = 'Nothing is changed, and the site starts as it was. It is tried again at each start.';
// What is done about each of `shut`, after what is said of them.
const mending = (shut) => shut.filter(({ mend }) => mend).map(({ mend }) => ` ${mend}`).join('');
const unended = (error) => new Error(`Forgejo is being given a key of its own, and the last of it cannot be done: ${error.message}. Nothing is lost. See that the disk has room, and start the site again, which goes on from there.`);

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
  const held = ownKey(text);
  const begun = existsSync(waiting) ? readFileSync(waiting, 'utf8').trim() : '';

  const unchanged = (why, then = '') => {
    for (const path of [besideOf(settings), besideOf(waiting), waiting]) takeAway(path);
    log(`${why} ${UNCHANGED}${then}`);
  };
  const whyNot = (error) => `Forgejo could not be given a key of its own: ${error.message}.`;
  // Said once of each thing as the key is changed, and at every start of what somebody can mend.
  const sayShut = (shut) => shut.forEach((one) => log(`${sentence(one.what)} opens with no key that Forgejo has or had, and is left as it is.${mending([one])}`));
  const cannot = (error) => unchanged(whyNot(error));

  let found;
  try {
    found = lookIn(file, held);
  } catch (error) {
    if (begun === '') return cannot(error);
    throw unended(error);
  }
  if (found.unfinished) {
    if (begun === '') throw new Error(`Forgejo's data was being given a key of its own when that was stopped, and the key, custom/conf/${KEY_ON_ITS_WAY} in Forgejo's volume, is gone. Restore the site's latest backup.`);
  } else if (held === '' && found.toSeal.length === 0 && found.shut.length > 0) {
    return unchanged('Nothing that Forgejo keeps locked opens with the key it has, so it is given no other.', ` If its settings, ${SETTINGS} in its volume, had a SECRET_KEY before, put that back.${mending(found.shut)}`);
  } else if (held !== '' && found.toSeal.length === 0 && begun === '') {
    return sayShut(found.shut.filter(({ mend }) => mend));
  }

  let database;
  try {
    database = await alone(file, patience);
    if (database === null && found.unfinished) throw new Error('something else has Forgejo\'s database open');
  } catch (error) {
    if (!found.unfinished) return cannot(error);
    throw unended(error);
  }
  if (database === null) return log('Forgejo runs on this site\'s data, so it cannot be given a key of its own now. Nothing is changed. It is given one at the first start after the site has been stopped.');
  try {
    const key = found.unfinished ? begun : held || begun || randomBytes(32).toString('hex');
    if (!found.unfinished) {
      let sealing = false;
      try {
        const { toSeal } = look(database, held);
        const next = held === key ? null : withKey(text, key);
        if (next !== null || toSeal.length > 0) {
          database.exec('VACUUM');
          at();
        }
        if (next !== null) {
          if (begun === '') {
            prepared(waiting, `${key}\n`);
            placed(waiting);
            at();
          }
          prepared(settings, next);
          at();
        }
        sealing = true;
        database.exec('BEGIN EXCLUSIVE');
        for (const { one, plain } of toSeal) {
          one.put(plain, key);
          at();
        }
        if (next !== null) database.prepare('INSERT INTO forgejo_migration (id, created_unix) VALUES (?, ?)').run(UNFINISHED, Math.floor(Date.now() / 1000));
        at();
        database.exec('COMMIT');
      } catch (error) {
        if (database.isTransaction) database.exec('ROLLBACK');
        // A disk that failed as the transaction ended may hold it all the same, and then what it sealed
        // opens by the key on its way alone, which therefore stays, for the next start to go on by.
        return sealing ? log(`${whyNot(error)} ${UNCHANGED}`) : cannot(error);
      }
      at();
    }
    // From here on there is only forward: what Forgejo holds opens by the key alone. The log's room is
    // given back before anything more is written.
    let shut;
    try {
      emptyLog(database);
      if (held !== key) {
        prepared(settings, withKey(text, key));
        placed(settings);
        at();
      }
      ({ shut } = look(database, key));
      finish(database);
    } catch (error) {
      throw unended(error);
    }
    emptyLog(database);
    at();
    takeAway(waiting);
    synced(dirname(waiting));
    log('Forgejo locks people\'s second factors, and whatever else it keeps locked, with a key of this site\'s own from now on. Everybody signs in as before.');
    sayShut(shut);
  } finally {
    database.close();
  }
}
