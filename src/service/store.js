// The service's data (ADR 0044): one SQLite database in a volume of the site's own, which the
// archive, backups and restores carry. It holds the service's key, made once, from which its
// timing tokens and its digests of clients are derived; each form's submissions (ADR 0045), with
// how each one's mail stands; what an Admin keeps of each form, its recipients and its retention;
// the service's settings, such as the mail adapter an Admin chooses (ADR 0003), none of which is in
// Git; the consent records, with what each consent revision showed (ADR 0049), and the counts of
// what the site's policy blocked (ADR 0051), which consent-records.js and violations.js keep
// through `prepare`, `inOne`, `forgot` and `snapshotOf`; the incoming feeds an Admin adds, with
// what is known of each one's items (ADR 0079); who pushed each save of the source repository
// (ADR 0074), which pushes.js keeps the same way; the share links, each with its secret's
// SHA-256 and never the secret (ADR 0032), which shares.js keeps; the digest of each suggested
// privacy text as an Admin last copied it in each language (ADR 0052), which privacy-texts.js
// keeps; and each data source's runs, state, settings and posts (ADR 0079), which
// source-records.js keeps. Nothing in it holds a visitor's address, browser or referrer, and
// nothing it forgets stays in it: a submission, a record, a count or a link forgotten is
// overwritten where it stood, and the log of writes emptied.
//
// Each change to what it holds is one step in STEPS, taken once, in order, and counted in the
// database's own `user_version`, so that a later duty adds a step of its own, such as a column of
// the form's, and a database made before it is brought up to it at the next start. A suite builds
// such a database from the steps before its own. A release that opens a database a later one has
// taken further leaves the count as it is, so that no step is taken twice, and so that an update
// that is undone sees that the data has moved (src/update/choice.js).

import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

import { CONSENT_RECORDS_STEP } from './consent-records.js';
import { PRIVACY_COPIES_BY_LANGUAGE_STEP, PRIVACY_COPIES_STEP } from './privacy-texts.js';
import { PUSHES_STEP } from './pushes.js';
import { PERSONAL_SHARES_STEP, SHARES_STEP, VERSION_SHARES_STEP } from './shares.js';
import { SOURCES_STEP } from './source-records.js';

// The file in the service's data folder.
export const STORE_FILE = 'service.sqlite';

export const STEPS = [
  `CREATE TABLE secret (name TEXT PRIMARY KEY, value BLOB NOT NULL) STRICT;
   CREATE TABLE submission (
     id INTEGER PRIMARY KEY,
     form TEXT NOT NULL,
     sent_at TEXT NOT NULL,
     language TEXT NOT NULL,
     spam TEXT,
     fields TEXT NOT NULL
   ) STRICT;
   CREATE INDEX submission_by_form ON submission (form, sent_at);`,
  // Mail (ADR 0045): how each submission's mail stands, `pending` until the duty takes it, then
  // `sent`, `off`, `unaddressed` or `failed`, and none for spam and for what was kept before mail;
  // each form's recipients; and the service's settings, by name, each as JSON.
  `ALTER TABLE submission ADD COLUMN mail TEXT;
   ALTER TABLE submission ADD COLUMN mail_tries INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE submission ADD COLUMN mail_at TEXT;
   CREATE INDEX submission_mail_due ON submission (mail_at) WHERE mail = 'pending';
   CREATE TABLE form (name TEXT PRIMARY KEY, recipients TEXT NOT NULL DEFAULT '[]') STRICT;
   CREATE TABLE setting (name TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;`,
  // Retention (ADR 0045): the days each form's submissions are kept, where an Admin has set them,
  // beside its recipients.
  'ALTER TABLE form ADD COLUMN retention INTEGER;',
  // The consent records (ADR 0049), with each revision's words, and the days' counts of those not
  // stored (consent-records.js).
  CONSENT_RECORDS_STEP,
  // The policy's violations (ADR 0051): how often each page, directive and what was blocked was
  // reported, and when last, the one entry for the rest past the first 1,000 with all three empty
  // (violations.js).
  `CREATE TABLE violation (
     page TEXT NOT NULL,
     directive TEXT NOT NULL,
     blocked TEXT NOT NULL,
     count INTEGER NOT NULL,
     last_seen TEXT NOT NULL,
     PRIMARY KEY (page, directive, blocked)
   ) STRICT;
   CREATE INDEX violation_by_last_seen ON violation (last_seen);`,
  // Incoming feeds (ADR 0079): each feed an Admin adds, the type its items become, the language
  // of its posts on a site in several, how many minutes apart it is read, when it was last read,
  // whether its first read has been taken, and its last failure; and each item it has given, by
  // its ID in the feed, with when it was first read, the moment of its post, whether it is `held`,
  // given at the feed's first read and so no post, `live` or `withdrawn`, and its post's source
  // file, version and slug.
  `CREATE TABLE feed (
     id INTEGER PRIMARY KEY,
     address TEXT NOT NULL,
     type TEXT NOT NULL,
     language TEXT,
     every INTEGER NOT NULL,
     added_at TEXT NOT NULL,
     read_at TEXT,
     first_read INTEGER NOT NULL DEFAULT 0,
     failure TEXT
   ) STRICT;
   CREATE TABLE feed_item (
     feed INTEGER NOT NULL,
     item TEXT NOT NULL,
     seen TEXT NOT NULL,
     moment TEXT NOT NULL,
     state TEXT NOT NULL,
     path TEXT,
     version TEXT,
     slug TEXT,
     PRIMARY KEY (feed, item)
   ) STRICT;`,
  // Who pushed each save of the source repository, and how far the feed has been learnt
  // (ADR 0074, pushes.js).
  PUSHES_STEP,
  // Share links (ADR 0032): each link, by its ID, with the SHA-256 of its secret and never the
  // secret, and when it ends (shares.js).
  SHARES_STEP,
  // The digest of each privacy text as an Admin last copied it (ADR 0052, privacy-texts.js).
  PRIVACY_COPIES_STEP,
  // Personal share links (ADR 0032): each one's address, the one-time codes asked for, and when
  // each browser opened it (shares.js).
  PERSONAL_SHARES_STEP,
  // Each privacy text's copy kept by the language it was copied in (ADR 0052, privacy-texts.js).
  PRIVACY_COPIES_BY_LANGUAGE_STEP,
  // The data sources (ADR 0079): what is kept of each, its runs, its state, its settings, a run
  // held back, and the posts it wrote (source-records.js).
  SOURCES_STEP,
  // Share links of coming versions (ADR 0098): the post a link's coming version named (shares.js).
  VERSION_SHARES_STEP,
];

// The store in `file`, made where there is none, and brought up to the last step. Two programs may
// hold it open at once, the service's two roles, each waiting a moment for the other's write.
//
// Gives { key, keep(submission), submissions(form), snapshot(form), counts(), mailDue(now),
// mailDone(id, outcome), mailLater(id, at), mailSoon(now), formSettings(), setFormSettings(form,
// settings), formsHeld(), expire(form, moments), everything(), chosen(ids), erase(ids), settle(),
// setting(name), setSetting(name, value), prepare(sql), inOne(work), forgot(count), snapshotOf(sql,
// values), feeds(), addFeed(feed), changeFeed(id, change), removeFeed(id), feedItems(id),
// feedBegun(id, read), feedLeft(id), feedRead(id, read), feedPosts(), close() }:
// `key`, 32 bytes, the same from the first opening on; `keep` takes { form, sentAt, language,
// spam, fields }, `sentAt` a Date, `spam` null or why it was held as spam, and `fields` each
// { name, label, value }, and gives its number, its mail pending unless it is spam;
// `submissions` gives a form's, newest first, each as kept with its `id` and `sentAt` in
// ISO 8601, UTC, spam among them unless `spam` is false, from after the submission numbered
// `before` where it is given, and at most `limit`; `counts` gives how many each form holds that
// are not spam, by the form's name, of each form that holds one; and `snapshot` gives a form's as
// `submissions` does with `spam` false, from the data as it stood when they were first read,
// whatever is kept meanwhile: { each(), close() }, `each()` them one at a time as they are read,
// the same each time it is called, for what reads them twice and writes them out as it reads
// them, such as a file's columns and then its rows, and `close()` once they are read. It reads on
// a connection of its own, so that anything else asked of the store meanwhile is answered as the
// data stands.
//
// `mailDue` gives the submissions whose mail is pending and due by `now`, a Date, the oldest due
// first, each as `submissions` gives it with `tries`, how often its mail has failed; `mailDone`
// says how its mail ended, and `mailLater` that it failed and is due again at `at`; `mailSoon`
// makes every pending one due at `now`. `formSettings` gives what an Admin keeps of each form that
// has any, { recipients, retention }, by the form's name, `retention` in days or null for none
// set, and `setFormSettings` keeps a form's. `setting` gives a setting by its name, as it was kept,
// or null, and `setSetting` keeps one, or forgets it for null.
//
// `feeds` gives the incoming feeds, in the order added, each { id, address, type, language, every,
// addedAt, readAt, firstRead, failure }, `failure` { at, kind, status } or null; `addFeed` keeps a
// new one, { address, type, language, every, at }, and gives its number; `changeFeed` keeps what an
// Admin changes of one, { type, language, every }; `removeFeed` forgets it and its items;
// `feedItems` gives what is known of a feed's items, a Map by the item's ID, each { seen, moment,
// state, path, version, slug }; `feedBegun` keeps that a read of a feed has begun, { at, failure },
// `failure` what it is should the program end before the read does, which `feeds` gives of no read
// under way here; `feedLeft` takes that back, for a read that is to be as if it had never begun;
// `feedRead` keeps a read of a feed, { at, failure, items }, its first read taken where it succeeded,
// and `items` each item's as `feedItems` gives it, with its `item`, kept anew; and `feedPosts` gives the source file of each post made from a feed's item
// that is published, `live`, each { feed, path }.
//
// `formsHeld` gives the name of each form that holds a submission, spam among them; `expire`
// forgets a form's submissions sent before `before`, and its spam sent before `spamBefore`, both
// Dates, and gives how many. `everything` gives every submission, one at a time, newest first, as
// `submissions` does with spam among them; `chosen` gives those numbered `ids`, newest first; and
// `erase` forgets them, and gives how many. What `expire` and `erase` forget is overwritten where
// it stood, and the log of writes emptied, unless a reading in progress holds that back: `settle`
// tries it again.
//
// A kind whose storage is a module of its own, such as the consent records (consent-records.js)
// and the policy's violations (violations.js), asks the store's connection itself: `prepare` gives
// a statement on it; `inOne` does `work()` in one transaction, which waits for the other role's
// write, and gives what `work` gives; `forgot` says that a statement forgot `count` rows, which
// are then gone as `expire`'s are, and gives `count`; and `snapshotOf` gives the rows a query, `sql`
// with its `values`, reads from the data as it stood when they were first read, as `snapshot`
// gives a form's submissions: { each(), close() }, `each()` the rows one at a time.
export function openStore(file) {
  const database = new DatabaseSync(file);
  database.exec('PRAGMA busy_timeout = 5000');
  database.exec('PRAGMA journal_mode = WAL');
  // What is forgotten is overwritten where it stood, rather than left in a page's free space.
  database.exec('PRAGMA secure_delete = ON');
  database.exec('BEGIN IMMEDIATE');
  try {
    const done = database.prepare('PRAGMA user_version').get().user_version;
    for (const [at, step] of STEPS.entries()) if (at >= done) database.exec(step);
    database.exec(`PRAGMA user_version = ${Math.max(done, STEPS.length)}`);
    database.prepare("INSERT OR IGNORE INTO secret (name, value) VALUES ('key', ?)").run(randomBytes(32));
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    database.close();
    throw error;
  }
  const key = Buffer.from(database.prepare("SELECT value FROM secret WHERE name = 'key'").get().value);

  const insert = database.prepare('INSERT INTO submission (form, sent_at, language, spam, fields, mail, mail_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const BY_FORM = `SELECT id, form, sent_at, language, spam, fields FROM submission
    WHERE form = :form AND (:spam OR spam IS NULL)
      AND (:before IS NULL OR (sent_at, id) < (SELECT sent_at, id FROM submission WHERE id = :before))
    ORDER BY sent_at DESC, id DESC LIMIT :limit`;
  const byForm = database.prepare(BY_FORM);
  const counted = database.prepare('SELECT form, COUNT(*) AS count FROM submission WHERE spam IS NULL GROUP BY form ORDER BY form');
  const due = database.prepare(`SELECT id, form, sent_at, language, spam, fields, mail_tries FROM submission
    WHERE mail = 'pending' AND mail_at <= ? ORDER BY mail_at, id LIMIT ?`);
  const done = database.prepare("UPDATE submission SET mail = ? WHERE id = ? AND mail = 'pending'");
  const again = database.prepare("UPDATE submission SET mail_tries = mail_tries + 1, mail_at = ? WHERE id = ? AND mail = 'pending'");
  const soon = database.prepare("UPDATE submission SET mail_at = ? WHERE mail = 'pending' AND mail_at > ?");
  const formsKept = database.prepare('SELECT name, recipients, retention FROM form ORDER BY name');
  const keepForm = database.prepare(`INSERT INTO form (name, recipients, retention) VALUES (?, ?, ?)
    ON CONFLICT (name) DO UPDATE SET recipients = excluded.recipients, retention = excluded.retention`);
  const formsHeld = database.prepare('SELECT DISTINCT form FROM submission ORDER BY form');
  const expireSent = database.prepare('DELETE FROM submission WHERE form = ? AND sent_at < ?');
  const expireSpam = database.prepare('DELETE FROM submission WHERE form = ? AND sent_at < ? AND spam IS NOT NULL');
  const everything = database.prepare('SELECT id, form, sent_at, language, spam, fields FROM submission ORDER BY sent_at DESC, id DESC');
  // A list of numbers as JSON, which one statement takes however many there are.
  const byIds = database.prepare(`SELECT id, form, sent_at, language, spam, fields FROM submission
    WHERE id IN (SELECT value FROM json_each(?)) ORDER BY sent_at DESC, id DESC`);
  const eraseIds = database.prepare('DELETE FROM submission WHERE id IN (SELECT value FROM json_each(?))');
  const settingOf = database.prepare('SELECT value FROM setting WHERE name = ?');
  const keepSetting = database.prepare('INSERT INTO setting (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value');
  const forgetSetting = database.prepare('DELETE FROM setting WHERE name = ?');
  const feedsKept = database.prepare('SELECT id, address, type, language, every, added_at, read_at, first_read, failure FROM feed ORDER BY id');
  const keepFeed = database.prepare('INSERT INTO feed (address, type, language, every, added_at) VALUES (?, ?, ?, ?, ?)');
  const changedFeed = database.prepare('UPDATE feed SET type = ?, language = ?, every = ? WHERE id = ?');
  const forgetFeed = database.prepare('DELETE FROM feed WHERE id = ?');
  const forgetItems = database.prepare('DELETE FROM feed_item WHERE feed = ?');
  const itemsOf = database.prepare('SELECT item, seen, moment, state, path, version, slug FROM feed_item WHERE feed = ? ORDER BY item');
  const keepItem = database.prepare(`INSERT INTO feed_item (feed, item, seen, moment, state, path, version, slug) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (feed, item) DO UPDATE SET seen = excluded.seen, moment = excluded.moment, state = excluded.state, path = excluded.path, version = excluded.version, slug = excluded.slug`);
  const readFeed = database.prepare('UPDATE feed SET read_at = ?, failure = ?, first_read = first_read OR ? WHERE id = ?');
  const noteRead = database.prepare('UPDATE feed SET read_at = ?, failure = ? WHERE id = ?');
  // What was kept of each feed's last read before the one that is under way here, by the feed's number.
  const underWay = new Map();
  const livePosts = database.prepare("SELECT feed, path FROM feed_item WHERE state = 'live' AND path IS NOT NULL AND feed IN (SELECT id FROM feed) ORDER BY path");

  // Whether something forgotten may still stand in the log of writes, until a checkpoint has
  // written the log into the database and emptied it. A checkpoint waits for no one: one that a
  // reading in progress holds back, such as a file being downloaded, is tried again later.
  let unsettled = false;
  const settle = () => {
    if (!unsettled) return;
    database.exec('PRAGMA busy_timeout = 0');
    try {
      if (Number(database.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get().busy) === 0) unsettled = false;
    } finally {
      database.exec('PRAGMA busy_timeout = 5000');
    }
  };
  const forgot = (count) => {
    if (count > 0) {
      unsettled = true;
      settle();
    }
    return count;
  };

  // A read transaction on a connection of its own holds the data as it stood at its first read until
  // it ends, so that anything else asked of the store meanwhile is answered as the data stands.
  const snapshotOf = (sql, values) => {
    const reading = new DatabaseSync(file, { readOnly: true });
    let open = true;
    try {
      reading.exec('PRAGMA busy_timeout = 5000');
      reading.exec('BEGIN');
    } catch (error) {
      reading.close();
      throw error;
    }
    return {
      * each() {
        yield* reading.prepare(sql).iterate(values);
      },
      close() {
        if (!open) return;
        open = false;
        try {
          reading.exec('ROLLBACK');
        } finally {
          reading.close();
        }
      },
    };
  };

  // One transaction of `work()`, which waits for the other role's write.
  const inOne = (work) => {
    database.exec('BEGIN IMMEDIATE');
    try {
      const done = work();
      database.exec('COMMIT');
      return done;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  };

  const submissionOf = (row) => ({
    id: Number(row.id),
    form: row.form,
    sentAt: row.sent_at,
    language: row.language,
    spam: row.spam,
    fields: JSON.parse(row.fields),
  });

  return {
    key,
    keep({ form, sentAt, language, spam = null, fields }) {
      const at = sentAt.toISOString();
      return Number(insert.run(form, at, language, spam, JSON.stringify(fields), spam === null ? 'pending' : null, spam === null ? at : null).lastInsertRowid);
    },
    submissions(form, { spam = true, before = null, limit = null } = {}) {
      return byForm.all({ form, spam: spam ? 1 : 0, before, limit: limit ?? -1 }).map(submissionOf);
    },
    snapshot(form) {
      const reading = snapshotOf(BY_FORM, { form, spam: 0, before: null, limit: -1 });
      return {
        * each() {
          for (const row of reading.each()) yield submissionOf(row);
        },
        close: reading.close,
      };
    },
    counts() {
      return Object.fromEntries(counted.all().map(({ form, count }) => [form, Number(count)]));
    },
    mailDue(now, limit = 50) {
      return due.all(now.toISOString(), limit).map((row) => ({ ...submissionOf(row), tries: Number(row.mail_tries) }));
    },
    mailDone(id, outcome) {
      done.run(outcome, id);
    },
    mailLater(id, at) {
      again.run(at.toISOString(), id);
    },
    mailSoon(now) {
      soon.run(now.toISOString(), now.toISOString());
    },
    formSettings() {
      return Object.fromEntries(formsKept.all().map(({ name, recipients, retention }) => [name, { recipients: JSON.parse(recipients), retention: retention === null ? null : Number(retention) }]));
    },
    setFormSettings(form, { recipients, retention = null }) {
      keepForm.run(form, JSON.stringify(recipients), retention);
    },
    formsHeld() {
      return formsHeld.all().map(({ form }) => form);
    },
    expire(form, { before, spamBefore }) {
      return forgot(Number(expireSent.run(form, before.toISOString()).changes) + Number(expireSpam.run(form, spamBefore.toISOString()).changes));
    },
    settle,
    * everything() {
      for (const row of everything.iterate()) yield submissionOf(row);
    },
    chosen(ids) {
      return byIds.all(JSON.stringify(ids)).map(submissionOf);
    },
    erase(ids) {
      return forgot(Number(eraseIds.run(JSON.stringify(ids)).changes));
    },
    setting(name) {
      const row = settingOf.get(name);
      return row ? JSON.parse(row.value) : null;
    },
    setSetting(name, value) {
      if (value === null) forgetSetting.run(name);
      else keepSetting.run(name, JSON.stringify(value));
    },
    prepare: (sql) => database.prepare(sql),
    inOne,
    forgot,
    snapshotOf,
    feeds() {
      return feedsKept.all().map((row) => ({
        id: Number(row.id),
        address: row.address,
        type: row.type,
        language: row.language,
        every: Number(row.every),
        addedAt: row.added_at,
        firstRead: Number(row.first_read) === 1,
        ...(underWay.get(Number(row.id)) ?? { readAt: row.read_at, failure: row.failure === null ? null : JSON.parse(row.failure) }),
      }));
    },
    addFeed({ address, type, language = null, every, at }) {
      return Number(keepFeed.run(address, type, language, every, at.toISOString()).lastInsertRowid);
    },
    changeFeed(id, { type, language = null, every }) {
      changedFeed.run(type, language, every, id);
    },
    removeFeed(id) {
      inOne(() => {
        forgetItems.run(id);
        forgetFeed.run(id);
      });
      underWay.delete(id);
    },
    feedItems(id) {
      return new Map(itemsOf.all(id).map(({ item, ...held }) => [item, held]));
    },
    feedBegun(id, { at, failure }) {
      const before = this.feeds().find((one) => one.id === id);
      if (!before) return;
      underWay.set(id, { readAt: before.readAt, failure: before.failure });
      noteRead.run(at.toISOString(), JSON.stringify(failure), id);
    },
    feedLeft(id) {
      const before = underWay.get(id);
      if (!before) return;
      noteRead.run(before.readAt, before.failure === null ? null : JSON.stringify(before.failure), id);
      underWay.delete(id);
    },
    feedRead(id, { at, failure = null, items = [] }) {
      inOne(() => {
        for (const { item, seen, moment, state, path = null, version = null, slug = null } of items) keepItem.run(id, item, seen, moment, state, path, version, slug);
        readFeed.run(at.toISOString(), failure === null ? null : JSON.stringify(failure), failure === null ? 1 : 0, id);
      });
      underWay.delete(id);
    },
    feedPosts() {
      return livePosts.all().map(({ feed, path }) => ({ feed: Number(feed), path }));
    },
    close() {
      database.close();
    },
  };
}
