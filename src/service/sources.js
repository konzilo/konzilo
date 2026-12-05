// The data sources' duty (ADR 0044, ADR 0079): a timed duty of the service in its role for editors
// that runs each data source the site description declares at its interval, one after another, one
// run of a source at a time, by handing it to the container `sources` with the state its last
// successful run returned, its settings and the moment, and writes what its answer changes in one
// commit to the source repository under the source's own machine account, `source-<name>`: its
// posts, each a source file of its type marked as the source's, its datasets' rows, and the files
// it attaches, as documents. A site that declares no source runs nothing and reaches nothing.
//
// A run that fails, or whose answer the core's check refuses, changes nothing the source wrote, and
// the next run is handed the state of the last success. A run that would withdraw most of the
// source's posts, or remove most of a dataset's rows, as the build's deletion guard counts most
// (ADR 0028), is held back, nothing of it written and its state not kept, until an Admin confirms
// it, which writes it and is the build guard's yes for exactly what it removes; a later run that
// would not is written as usual and ends the hold, and one that still would takes its place.
// Nothing is run while an Admin's purge waits or runs, as a save would start it again (ADR 0078).
// A source an Admin turned off is not run at all, and what it wrote stays as it is; one turned on
// an Admin may also run at once, outside its interval, so that a key just set is tried.

import { randomUUID } from 'node:crypto';

import { slugFrom } from '../format/article-parts.js';
import { datasetFile } from '../format/datasets.js';
import { DOCUMENT_LIBRARY_FOLDER, DOCUMENTS_FOLDER, documentOriginalName, entrySlug } from '../format/documents.js';
import { stemOf } from '../format/masters.js';
import { checkAnswer } from '../format/sources.js';
import { freeSlug } from '../feeds/post.js';
import { forgejoWriter } from './forgejo-writer.js';
import { SOURCE_FAILURES, sourceRecords } from './source-records.js';
import { documentEntryText, mostOf, postKey, postVersion, sourcePostFile, withRows } from './source-writes.js';

const folderOf = (path) => path.slice(0, path.lastIndexOf('/'));
const documentKey = (field, name) => JSON.stringify([field, name]);

// A slug of `made` that none of `taken` is, with `-2`, `-3` and on after it while that is taken.
function free(made, taken) {
  if (!taken.has(made)) return made;
  for (let count = 2; ; count += 1) if (!taken.has(`${made}-${count}`)) return `${made}-${count}`;
}

// `store`: the service's data, as store.js opens it. `site()`: the site description in use, as
// checked. `forgejo`, `repository`: where the source repository is. `tokenOf(name)`: the credential
// of a source's machine account, as the seed made it, or null where it made none. `control`: the
// hand-in to `sources`, as sourcesControl() of sources/control.js gives it. `build`: the builds'
// shared folder, as buildControl() of build/record.js gives it, where an Admin's yes to a held run
// is left for the build. `get`: what reaches Forgejo. `newId()`: a new source file's ID, as the
// editor makes one. `pause`, `paused`: as forgejoWriter() takes them.
//
// Gives { run(), runNow(name), confirm(name, by) }: `run` runs each source whose interval has
// passed and that is not turned off; `runNow` runs the source at once, whatever its interval, and
// gives { ran }, { off } for one turned off, { paused } while an Admin's purge waits or runs, or
// { none } for a name the site does not declare, the run's outcome kept as any run's; `confirm`
// writes the source's held run, as `by`, the Admin's login, confirmed it, and gives { written },
// { none } where no run is held, or { failure } where it could not be written. What is asked of
// the sources waits for what was asked before, so that no two runs or writes go at once.
export function sourceDuty({ store, site, forgejo, repository, tokenOf, control, build, get = fetch, now = () => new Date(), warn = console.error, newId = () => randomUUID().replace(/-/g, '').slice(-12), pause = (ms) => new Promise((go) => setTimeout(go, ms)), paused = () => false }) {
  const records = sourceRecords(store);
  const writers = new Map();
  const writerOf = (name) => {
    const token = tokenOf(name);
    const held = writers.get(name);
    if (held?.token === token) return held.writer;
    const writer = forgejoWriter({ forgejo, repository, token, who: `the data source ${name}`, get, pause, paused });
    writers.set(name, { token, writer });
    return writer;
  };

  // What `answer`, checked, writes for the source `name`, against what the source repository holds
  // now and the posts the source wrote before: { changes, items, gone, posts, datasets, granted },
  // `changes` as forgejoWriter() commits them, `items` the posts it puts and `gone` the keys of those
  // it withdraws, as the records keep them, `posts` how many of the source's posts it withdraws of
  // how many, with the titles of those it withdraws, `datasets` how many rows of each dataset it removes of how many, and `granted` what it
  // removes, as the build's deletion guard is told it. Throws where the source repository cannot be
  // read, or holds a dataset's file that cannot be read.
  const planOf = async (name, answer, described) => {
    const writer = writerOf(name);
    const known = records.items(name);
    const tag = described.languages.length > 1 ? described.languages[0].tag : null;
    const changes = [];
    const items = [];
    const gone = [];
    const granted = { posts: [], rows: {} };
    const slugs = new Map();
    const slugsIn = async (folder) => {
      if (!slugs.has(folder)) slugs.set(folder, await writer.slugsIn(folder));
      return slugs.get(folder);
    };
    let entrySlugs = null;
    const entrySlugsTaken = async () => {
      if (entrySlugs === null) {
        entrySlugs = new Set();
        for (const entry of await writer.listed(DOCUMENT_LIBRARY_FOLDER)) {
          if (entry.type !== 'file' || !entry.path.endsWith('.json')) continue;
          try {
            const slug = entrySlug(JSON.parse(await writer.textOf(entry)));
            if (slug) entrySlugs.add(slug);
          } catch {
            // An entry that is no JSON holds no slug.
          }
        }
      }
      return entrySlugs;
    };
    // The originals the source's documents name, those dropped this run among them, by how many.
    const originalsLeft = new Map();
    const naming = (original, by) => originalsLeft.set(original, (originalsLeft.get(original) ?? 0) + by);
    for (const item of known.values()) for (const { original } of item.documents) naming(original, 1);
    const dropped = [];
    const drop = (document) => {
      changes.push({ path: document.entry, gone: true });
      naming(document.original, -1);
      dropped.push(document.original);
    };

    const titles = [];
    for (const post of answer.posts) {
      const held = known.get(post.key) ?? null;
      if (post.withdrawn) {
        if (held === null) continue;
        changes.push({ path: held.path, gone: true });
        for (const document of held.documents) drop(document);
        gone.push(post.key);
        granted.posts.push(postKey(held.path));
        titles.push(held.title);
        continue;
      }
      const version = postVersion(post);
      if (held?.version === version) continue;
      const type = described.types[post.type];
      const path = held?.path ?? `${type.collection}/${tag ? `${tag}/` : ''}${newId()}.md`;
      let slug = held?.slug;
      if (!slug) {
        const taken = await slugsIn(folderOf(path));
        slug = freeSlug({ title: post.title }, taken);
        taken.add(slug);
      }
      const documents = [];
      const ids = {};
      for (const field of type.fields.filter((one) => one.kind === 'document')) {
        ids[field.name] = [];
        for (const { name: fileName, title, bytes } of post.fields?.[field.name] ?? []) {
          const content = Buffer.from(bytes, 'base64');
          const original = `${DOCUMENTS_FOLDER}/${await documentOriginalName(fileName, content)}`;
          const before = held?.documents.find((one) => documentKey(one.field, one.name) === documentKey(field.name, fileName)) ?? null;
          let entry = before?.entry;
          let entrySlugGiven = before?.slug;
          if (!before) {
            const taken = await entrySlugsTaken();
            entrySlugGiven = free(slugFrom(stemOf(fileName)) || slugFrom(title) || 'document', taken);
            taken.add(entrySlugGiven);
            entry = `${DOCUMENT_LIBRARY_FOLDER}/${newId()}.json`;
          } else if (before.original !== original) {
            naming(before.original, -1);
            dropped.push(before.original);
          }
          if (before?.original !== original) {
            changes.push({ path: original, bytes: content });
            naming(original, 1);
          }
          changes.push({ path: entry, text: documentEntryText({ title, slug: entrySlugGiven, original }) });
          documents.push({ field: field.name, name: fileName, entry, original, slug: entrySlugGiven });
          ids[field.name].push(entry.slice(DOCUMENT_LIBRARY_FOLDER.length + 1, -'.json'.length));
        }
      }
      for (const document of held?.documents ?? []) {
        if (!documents.some((one) => documentKey(one.field, one.name) === documentKey(document.field, document.name))) drop(document);
      }
      changes.push({ path, text: sourcePostFile(post, { source: name, type, slug, version, documents: ids }) });
      items.push({ item: post.key, path, version, slug, title: post.title, documents });
    }
    // An original no document of the source names any longer goes with the last entry that named it.
    for (const original of new Set(dropped)) if ((originalsLeft.get(original) ?? 0) <= 0) changes.push({ path: original, gone: true });

    const datasets = [];
    for (const [dataset, change] of Object.entries(answer.rows)) {
      const declared = described.datasets[dataset];
      const path = datasetFile(dataset);
      const file = await writer.fileOf(path);
      const written = withRows(file?.text ?? null, declared, described.languages, change);
      if (written.problems) throw new Error(`the source file of the dataset ${dataset} cannot be read: ${written.problems.map(({ reason }) => reason.name).join(', ')}`);
      changes.push({ path, text: written.text });
      datasets.push({ name: dataset, label: declared.label, count: written.count, total: written.total });
      if (written.keys.length > 0) granted.rows[dataset] = written.keys;
    }
    return { changes, items, gone, posts: { count: titles.length, total: known.size, titles }, datasets, granted };
  };

  // Writes `plan` for the source `name` in one commit, where it changes anything, and keeps the run
  // as a success, its success at `ran`; gives { written }, or { failure } where it could not be.
  const write = async (name, plan, { at, ran, state, message, granted = false }) => {
    let changed;
    try {
      changed = await writerOf(name).commit(plan.changes, message);
    } catch (error) {
      warn(`The data source ${name} could not save what it gave: ${error.message}`);
      return { failure: { kind: SOURCE_FAILURES.NOT_SAVED } };
    }
    if (granted && changed) build.grant(name, plan.granted);
    records.succeeded(name, { at, ran, state, changed, items: plan.items, gone: plan.gone });
    leaveSuccesses();
    return { written: true };
  };

  const moment = (date) => date.toISOString().replace(/\.\d{3}Z$/, 'Z');

  // When each source last succeeded, left for the build, which tells the site's build, so that a
  // template can say how new a source's data is.
  const leaveSuccesses = () => build.writeSuccesses(Object.fromEntries(records.all().filter(({ successAt }) => successAt !== null).map(({ name, successAt }) => [name, successAt])));

  // One run of the source `name`, as `described` declares it.
  const runOne = async (name, described) => {
    const source = described.sources[name];
    const at = now();
    const record = records.of(name);
    const failed = (failure) => records.failed(name, { at, failure });
    const result = await control.run({ name, state: record.state, settings: record.settings, now: moment(at) });
    if (result.failure) return failed({ kind: result.failure, ...(result.message === undefined ? {} : { message: result.message }), ...(result.reasons === undefined ? {} : { reasons: result.reasons }) });
    const checked = checkAnswer(source, described, result.answer);
    if (checked.failure) return failed({ kind: checked.failure, reasons: checked.reasons });
    let plan;
    try {
      plan = await planOf(name, checked.answer, described);
    } catch (error) {
      warn(`The data source ${name} could not tell what its run changes: ${error.message}`);
      return failed({ kind: SOURCE_FAILURES.NOT_SAVED });
    }
    if (mostOf(plan.posts.count, plan.posts.total) || plan.datasets.some(({ count, total }) => mostOf(count, total))) {
      return records.hold(name, { at, held: { answer: checked.answer, posts: plan.posts, datasets: plan.datasets.filter(({ count }) => count > 0) } });
    }
    const written = await write(name, plan, { at, ran: at, state: checked.answer.state, message: `Run the data source ${name}` });
    return written.failure ? failed(written.failure) : undefined;
  };

  // What is asked of the sources goes one at a time, in the order asked.
  let queue = Promise.resolve();
  const inTurn = (work) => {
    const turn = queue.then(work);
    queue = turn.catch(() => {});
    return turn;
  };
  const due = (name, every, at) => {
    const { runAt } = records.of(name);
    return runAt === null || at - new Date(runAt).getTime() >= every * 60_000 - 5000;
  };

  // Left at the start too, as the service's data may have come back from an archive without it.
  try {
    leaveSuccesses();
  } catch (error) {
    warn(`When each data source last succeeded could not be left for the build: ${error.message}`);
  }

  // A run asked for while one is running is the one running.
  let running = null;
  return {
    run: () => (running ??= inTurn(async () => {
      const described = site();
      for (const name of Object.keys(described?.sources ?? {})) {
        if (paused()) return;
        if (records.of(name).off || !due(name, described.sources[name].every, now().getTime())) continue;
        try {
          await runOne(name, described);
        } catch (error) {
          warn(`The run of the data source ${name} broke: ${error.stack ?? error.message}`);
        }
      }
    }).finally(() => {
      running = null;
    })),

    runNow: (name) => inTurn(async () => {
      const described = site();
      if (!described || !Object.hasOwn(described.sources, name)) return { none: true };
      if (records.of(name).off) return { off: true };
      if (paused()) return { paused: true };
      try {
        await runOne(name, described);
      } catch (error) {
        warn(`The run of the data source ${name} broke: ${error.stack ?? error.message}`);
      }
      return { ran: true };
    }),

    confirm: (name, by) => inTurn(async () => {
      const described = site();
      const { held } = records.of(name);
      if (!described || !Object.hasOwn(described.sources, name) || held === null) return { none: true };
      let plan;
      try {
        plan = await planOf(name, held.answer, described);
      } catch (error) {
        warn(`The data source ${name} could not tell what its held run changes: ${error.message}`);
        return { failure: { kind: SOURCE_FAILURES.NOT_SAVED } };
      }
      const at = now();
      const written = await write(name, plan, { at, ran: new Date(held.at), state: held.answer.state, message: `Run the data source ${name}, held back until ${by} confirmed it`, granted: true });
      if (written.failure) records.failed(name, { at, failure: written.failure });
      return written;
    }),
  };
}
