// What the service for editors keeps of each data source (ADR 0044, ADR 0079), in the service's data
// and never in Git: when it last ran, last succeeded and last changed anything, its last failure by
// kind, the state its last successful run returned, the settings an Admin gave it, the run held
// back for an Admin's confirmation, whether an Admin turned it off, and each post it wrote, by its
// own key for it, with its title. The one place
// that keeps them: the duty that runs the sources writes here, and the *Sources* and *Publishing*
// pages read from here.

// The kinds of failure a source's run is recorded with, beside each post or row the last build
// refused as the source wrote it, which the build's record says (refusedOf()): `timeout`, past the
// time a run may take; `threw`, with the module's message; `invalid`, naming what in its answer is
// of no shape the core takes; `too-large`, its answer or its state over its limit; and `not-saved`,
// where what it gave could not be written to the source repository. This module imports nothing,
// so that the editor's code in the browser reads it as the service does.
export const SOURCE_FAILURES = Object.freeze({ TIMEOUT: 'timeout', THREW: 'threw', INVALID: 'invalid', TOO_LARGE: 'too-large', NOT_SAVED: 'not-saved' });

// Each source by its name: when it last ran, last succeeded and last wrote a change, each a moment
// as text; its last failure, { at, kind, message, reasons }, `message` a thrown run's and `reasons`
// an invalid or too large answer's, as checkAnswer() of format/sources.js names them; the state its
// last success returned, as JSON; its settings, by name, as JSON; the run held back, as JSON; and
// whether an Admin turned it off. And each post a source wrote, by its key for it: its source file,
// its version, its slug, its title, which a run held back names it by, and the documents it
// attached, as JSON.
export const SOURCES_STEP = `CREATE TABLE source (
     name TEXT PRIMARY KEY,
     run_at TEXT,
     success_at TEXT,
     change_at TEXT,
     failure TEXT,
     state TEXT,
     settings TEXT NOT NULL DEFAULT '{}',
     held TEXT,
     off INTEGER NOT NULL DEFAULT 0
   ) STRICT;
   CREATE TABLE source_item (
     source TEXT NOT NULL,
     item TEXT NOT NULL,
     path TEXT NOT NULL,
     version TEXT NOT NULL,
     slug TEXT NOT NULL,
     title TEXT NOT NULL DEFAULT '',
     documents TEXT NOT NULL DEFAULT '[]',
     PRIMARY KEY (source, item)
   ) STRICT;`;

const parsed = (text, otherwise) => (text === null || text === undefined ? otherwise : JSON.parse(text));

// A source's record, as of() and all() give it, before anything is kept of it.
const blank = (name) => ({ name, runAt: null, successAt: null, changeAt: null, failure: null, state: null, settings: {}, held: null, off: false });

// `store`: the service's data, as store.js opens it. Gives:
//
// - `of(name)`: the source's record, { name, runAt, successAt, changeAt, failure, state, settings,
//   held, off }, as kept, else blank: each moment null, `failure` { at, kind, message, reasons } or
//   null, `state` the last success's, null before one, `settings` by name, `held` the run held back,
//   { at, answer, posts: { count, total, titles }, datasets: [ { name, label, count, total } ] },
//   `answer` the run's checked answer and `titles` those of the posts it withdraws, or null, and
//   `off` whether an Admin turned it off.
// - `all()`: every source a record is kept of, by name.
// - `items(name)`: the posts the source wrote, a Map by its key for each, { path, version, slug,
//   title, documents }, `documents` each { field, name, entry, original, slug }: the field and the name the
//   source gave the file by, its entry of the document library and its original, as paths in the
//   source, and the entry's slug.
// - `failed(name, { at, failure })`: a run that failed, at `at`, a Date, which changes nothing else:
//   the last success's state stays, and so does a run held back.
// - `hold(name, { at, held })`: a run held back for an Admin's confirmation, in place of any held
//   before, its state not kept.
// - `succeeded(name, { at, state, changed, items, gone, ran })`: a run written, or one that changed
//   nothing: its `state` kept, `changed` where it wrote a commit, `items` the posts it put, each as
//   items() gives it with its `item`, and `gone` the keys of those it withdrew; the run held back
//   ends. `ran`, a Date, where the run was made at another moment than it was written, as a held
//   run an Admin confirms later: its success is of then, its change of `at`.
// - `setSettings(name, settings)`: an Admin's settings for the source, by name.
// - `setOff(name, off)`: whether an Admin turned the source off, which the duty runs not at all.
// - `posts()`: the source file of each post a source wrote, each { source, path }.
export function sourceRecords(store) {
  const one = store.prepare('SELECT name, run_at, success_at, change_at, failure, state, settings, held, off FROM source WHERE name = ?');
  const every = store.prepare('SELECT name, run_at, success_at, change_at, failure, state, settings, held, off FROM source ORDER BY name');
  const made = store.prepare('INSERT OR IGNORE INTO source (name) VALUES (?)');
  const fail = store.prepare('UPDATE source SET run_at = ?, failure = ? WHERE name = ?');
  const keepHeld = store.prepare('UPDATE source SET run_at = ?, held = ? WHERE name = ?');
  const succeed = store.prepare("UPDATE source SET run_at = MAX(COALESCE(run_at, ''), ?), success_at = ?, change_at = CASE WHEN ? THEN ? ELSE change_at END, state = ?, held = NULL WHERE name = ?");
  const keepSettings = store.prepare('UPDATE source SET settings = ? WHERE name = ?');
  const keepOff = store.prepare('UPDATE source SET off = ? WHERE name = ?');
  const itemsOf = store.prepare('SELECT item, path, version, slug, title, documents FROM source_item WHERE source = ? ORDER BY item');
  const keepItem = store.prepare(`INSERT INTO source_item (source, item, path, version, slug, title, documents) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (source, item) DO UPDATE SET path = excluded.path, version = excluded.version, slug = excluded.slug, title = excluded.title, documents = excluded.documents`);
  const forgetItem = store.prepare('DELETE FROM source_item WHERE source = ? AND item = ?');
  const allPosts = store.prepare('SELECT source, path FROM source_item ORDER BY path');

  const recordOf = (row) => ({
    name: row.name,
    runAt: row.run_at,
    successAt: row.success_at,
    changeAt: row.change_at,
    failure: parsed(row.failure, null),
    state: parsed(row.state, null),
    settings: parsed(row.settings, {}),
    held: parsed(row.held, null),
    off: row.off === 1,
  });
  const moment = (date) => date.toISOString();

  return {
    of: (name) => {
      const row = one.get(name);
      return row ? recordOf(row) : blank(name);
    },
    all: () => every.all().map(recordOf),
    items: (name) => new Map(itemsOf.all(name).map(({ item, documents, ...held }) => [item, { ...held, documents: JSON.parse(documents) }])),
    failed(name, { at, failure }) {
      store.inOne(() => {
        made.run(name);
        fail.run(moment(at), JSON.stringify({ at: moment(at), message: null, reasons: null, ...failure }), name);
      });
    },
    hold(name, { at, held }) {
      store.inOne(() => {
        made.run(name);
        keepHeld.run(moment(at), JSON.stringify({ at: moment(at), ...held }), name);
      });
    },
    succeeded(name, { at, state, changed, items = [], gone = [], ran = at }) {
      store.inOne(() => {
        made.run(name);
        for (const { item, path, version, slug, title = '', documents = [] } of items) keepItem.run(name, item, path, version, slug, title, JSON.stringify(documents));
        for (const item of gone) forgetItem.run(name, item);
        succeed.run(moment(ran), moment(ran), changed ? 1 : 0, moment(at), JSON.stringify(state ?? null), name);
      });
    },
    setSettings(name, settings) {
      store.inOne(() => {
        made.run(name);
        keepSettings.run(JSON.stringify(settings), name);
      });
    },
    setOff(name, off) {
      store.inOne(() => {
        made.run(name);
        keepOff.run(off ? 1 : 0, name);
      });
    },
    posts: () => allPosts.all(),
  };
}

// Whether a source fails: its last failure is later than its last success, or it has failed and
// never succeeded. `record` as sourceRecords().of() gives it.
export const failing = (record) => record.failure !== null && (record.successAt === null || record.failure.at > record.successAt);

// Whether a source is stale at `now`, a Date: it has had no success within the minutes `staleAfter`
// of its declaration says, since its last success, or since `since`, a Date, where it has never had
// one, such as when the service started.
export function stale(record, { staleAfter }, now, since = now) {
  const from = record.successAt === null ? since.getTime() : new Date(record.successAt).getTime();
  return now.getTime() - from > staleAfter * 60_000;
}

// The refusals of what a source wrote that are no failure of the source's: a change someone else
// made, which the build holds to the source's account (source-accounts.js).
const HELD_TO_THE_SOURCE = new Set(['refusal.source-post', 'refusal.source-post-gone', 'refusal.source-dataset']);

// What the last build refused of what each source wrote, as the source wrote it: by the source's
// name, { posts, datasets }, `posts` each { path, title }, of the posts the build held to the source,
// and `datasets` each { name, label }, of the datasets the source writes. `record`: the last build's,
// as record.js reads it, or null. `site`: the site description in use, as checked.
export function refusedOf({ record, site }) {
  const refused = new Map();
  const of = (name) => {
    if (!refused.has(name)) refused.set(name, { posts: [], datasets: [] });
    return refused.get(name);
  };
  const ownRefusal = (refusals) => (refusals ?? []).length > 0 && !(refusals ?? []).some(({ name }) => HELD_TO_THE_SOURCE.has(name));
  for (const [path, post] of Object.entries(record?.posts ?? {})) {
    if (post?.state !== 'refused' || typeof post.source !== 'string' || !Object.hasOwn(site.sources, post.source) || !ownRefusal(post.refusals)) continue;
    of(post.source).posts.push({ path, title: post.title ?? path });
  }
  const byDataset = new Map();
  for (const refusal of record?.refusals ?? []) {
    const name = refusal.dataset?.name;
    if (typeof name !== 'string' || !Object.hasOwn(site.datasets, name) || site.datasets[name].source === null) continue;
    byDataset.set(name, [...(byDataset.get(name) ?? []), refusal]);
  }
  for (const [name, refusals] of byDataset) {
    if (!ownRefusal(refusals)) continue;
    of(site.datasets[name].source).datasets.push({ name, label: site.datasets[name].label });
  }
  return refused;
}
