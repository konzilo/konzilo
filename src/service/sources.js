// The data sources' duty (ADR 0044, ADR 0079): a timed duty of the service in its role for editors
// that runs each data source the site description declares at its interval, one after another, one
// run of a source at a time, by handing it to the container `sources` with the state its last
// successful run returned, its settings and the moment, and writes what its answer changes in one
// commit to the source repository under the source's own machine account, `source-<name>`: its
// posts, each a source file of its type marked as the source's, its datasets' rows, and the files
// it attaches, as documents. A site that declares no source runs nothing and reaches nothing.
//
// A run that fails, whose answer the core's check refuses, or that would make a dataset larger than
// the build takes, changes nothing the source wrote, and the next run is handed the state of the last
// success. A run that would take most of the source's posts off the site, by withdrawing them or by
// dating them ahead, or remove most of a dataset's rows, as the site shows them or as a build not
// over yet, or one that failed, brings them, with what earlier runs removed that it still shows, and
// as the build's deletion guard counts most (ADR 0028), is held back, nothing of it written and its
// state not kept, until an Admin confirms it, which writes it and is the build guard's yes for
// exactly what it removes; a later run that would not is written as usual and ends the hold, and one
// that still would takes its place. Nothing is run while an Admin's purge waits or runs, as a save
// would start it again (ADR 0078), and a run a purge comes in the middle of is no failure: it is run
// again as soon as the purge is over. A source an Admin turned off is not run at all, and what it
// wrote stays as it is: a run it is turned off in the middle of is kept as no run at all, nothing of
// it written, and one being written just then is written and kept before the Admin is told the source
// is off. One turned on an Admin may also run at once, outside its interval, so that a key just set
// is tried.

import { randomUUID } from 'node:crypto';

import { slugFrom } from '../format/article-parts.js';
import { slugWithin } from '../format/slug.js';
import { datasetFile, rowKeysIn } from '../format/datasets.js';
import { DOCUMENT_LIBRARY_FOLDER, DOCUMENTS_FOLDER, documentEntryFiles, documentOriginalName, entrySlug } from '../format/documents.js';
import { stemOf } from '../format/masters.js';
import { momentOf } from '../format/moment.js';
import { checkAnswer } from '../format/sources.js';
import { freeOf, freeSlug } from '../feeds/post.js';
import { grantsAny, mergedGranted, NOTHING_GRANTED } from '../granted.js';
import { stillGranted } from '../still-granted.js';
import { forgejoWriter, SavesPaused } from './forgejo-writer.js';
import { chosenIn } from '../intake/settings.js';
import { SOURCE_FAILURES } from '../sources/failures.js';
import { postsDated } from './source-dates.js';
import { goneOf } from './source-gone.js';
import { sourceRecords } from './source-records.js';
import { postsAt, rowsAt } from './source-then.js';
import { documentEntryText, folderOf, mostOf, postKey, postVersion, sourcePostFile, withRows } from './source-writes.js';

const documentKey = (field, name) => JSON.stringify([field, name]);
// The most seconds a run waits for the build under way, most often over within a minute or two.
const BUILD_WAIT = 180;
// How many of what a run counts as gone, `gone`, went before it, where any did.
const earlierOf = (gone) => (gone.length > 0 ? { earlier: gone.length } : {});
// Why a run may not be written that would take the dataset `dataset` past a limit, `past` as
// pastLimit() gives it, as a failure's reason.
const pastReason = ({ limit, size, most }, dataset) => ({
  name: limit === 'rows' ? 'sourceAnswer.datasetRows' : 'sourceAnswer.datasetBytes',
  values: { dataset: { field: dataset.label }, [limit]: { number: size }, most: { number: most } },
});
// The IDs of the site's legal pages, as the site settings choose them; none where the settings are no
// JSON, which the build refuses.
const legalPages = async (writer) => {
  const file = await writer.fileOf('settings.json');
  try {
    return chosenIn(file === null ? null : JSON.parse(file.text)).legalPages;
  } catch {
    return [];
  }
};
const inLibrary = (path) => path.startsWith(`${DOCUMENT_LIBRARY_FOLDER}/`);

// What stands in a failure for the value of a secret setting.
const HIDDEN = '…';

// `failure` with each value of the secret settings `declared` names, as `settings` holds them,
// replaced wherever it stands in a text of its message or its reasons, the longest first, since the
// *Sources* page and the *Publishing* page show a failure to people who may not see a secret.
function withoutSecrets(failure, declared, settings) {
  const secrets = declared.settings.filter(({ secret }) => secret).map(({ name }) => settings[name]).filter((value) => typeof value === 'string' && value !== '').sort((one, other) => other.length - one.length);
  if (secrets.length === 0) return failure;
  const hidden = (value) => {
    if (typeof value === 'string') return secrets.reduce((text, secret) => text.split(secret).join(HIDDEN), value);
    if (Array.isArray(value)) return value.map(hidden);
    if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, hidden(one)]));
    return value;
  };
  return { ...failure, ...(failure.message === undefined ? {} : { message: hidden(failure.message) }), ...(failure.reasons === undefined ? {} : { reasons: hidden(failure.reasons) }) };
}

// `store`: the service's data, as store.js opens it. `site()`: the site description in use, as
// checked. `forgejo`, `repository`: where the source repository is. `tokenOf(name)`: the credential
// of a source's machine account, as the seed made it, or null where it made none. `control`: the
// hand-in to `sources`, as sourcesControl() of sources/control.js gives it. `build`: the builds'
// shared folder, as buildControl() of build/record.js gives it, whose record says what the last
// build published, and where an Admin's yes to a held run is left for the build. `get`: what
// reaches Forgejo. `newId()`: a new source file's ID, as the editor makes one. `pause`, `paused`:
// as forgejoWriter() takes them.
//
// Gives { run(), runNow(name), confirm(name, by, at), settled(name) }: `run` runs each source whose
// interval has passed and that is not turned off; `runNow` runs the source at once, whatever its
// interval, its outcome kept as any run's, and gives how it went, { ran }, `succeeded`, `held` or
// `failed`, with the `failure` kept where it failed; { broke } where the run broke off without an
// outcome, which the service's log says why; { off } for one turned off, before the run or in the
// middle of it; { paused } while an Admin's purge waits or runs or came in the middle of the run;
// or { none } for a name the site does not declare; `confirm` writes the source's held run, as
// `by`, the Admin's login, confirmed the run held at `at`, as the held run's record gives it, and
// gives { written }; { none } where no run is held; { held }, the moment of the run held, where it
// is another; { paused } while an Admin's purge waits or runs; or { failure } where it could not be
// written, `invalid` where the held answer no longer fits the site description; `settled` is over
// once no run of the source is being written, at once where none is, so that an Admin who turns a
// source off is told so only when nothing more of it is written or kept. What is asked of the
// sources goes one at a time, each source's run a turn of its own: a run at once or a confirmation
// waits for the run of one source at most, never for a whole round of them.
export function sourceDuty({ store, site, forgejo, repository, tokenOf, control, build, get = fetch, now = () => new Date(), warn = console.error, newId = () => randomUUID().replace(/-/g, '').slice(-12), pause = (ms) => new Promise((go) => setTimeout(go, ms)), paused = () => false }) {
  const records = sourceRecords(store);
  // The date read from each version of a post's file, by the source's name, as its last run that
  // read any left them (source-dates.js), so that a run held at every interval reads none again.
  const datesRead = new Map();
  const writers = new Map();
  const writerOf = (name) => {
    const token = tokenOf(name);
    const held = writers.get(name);
    if (held?.token === token) return held.writer;
    const writer = forgejoWriter({ forgejo, repository, token, who: `the data source ${name}`, get, pause, paused });
    writers.set(name, { token, writer });
    return writer;
  };

  // A yes whose commit was never known, as the service stopped between writing it and its commit,
  // is taken back: nothing is under way as the service starts, and a yes taken back makes the build
  // stop on its code rather than let anything through.
  for (const { name, id, commit } of build.grants()) if (commit === null) build.ungrant(name, id);

  // What `answer`, checked, writes for the source `name`, against what the source repository holds
  // now and the posts the source wrote before: { changes, items, gone, posts, datasets, granted,
  // unshown }, `changes` as forgejoWriter() commits them, `items` the posts it puts and `gone` the
  // keys of those it withdraws, as the records keep them, `posts` how many of the source's posts the
  // site shows would be gone of how many, with the `titles` of those withdrawn and, where there are
  // any, the `legalTitles` of those withdrawn that are legal pages, which `titles` leaves out, and
  // those `dated` ahead, each { title, date, legal }, gone until then (source-dates.js), `legal`
  // where it is a legal page, which stays until an Admin chooses another, `datasets` how many of the
  // rows of each dataset the site shows would be gone of how many, both with `earlier`, where any
  // were, how many of those gone were removed before this run, and `granted` those gone, as the
  // build's deletion guard is told them: each counted once, whichever run removed it, and none an
  // Admin has said yes to already, neither among those gone nor among how many, so that what reaches
  // one build is held once. What the site shows is what the last release published, and what it keeps
  // though the source no longer says it, as while a removal waits for Forgejo to name its push or is
  // refused (build/kept.js); that is counted only where this run takes a post off, or changes the
  // dataset, itself, and so is what the content repository holds, by which the guard counts, where a
  // build that failed or that the guard stopped left it other than the last record says, and what
  // each build not over yet brings, `coming`, as coming() of build/record.js gives it. Where most
  // goes by one of those, the count is by that one (source-gone.js). `coming` is asked for before the
  // record is read here, so that a build that ends in between is counted by the one or the other.
  // `unshown` says that the run removes something an earlier one added that the site does not show
  // yet, and which a build under way may be bringing to it. Or { failure }, `dataset-too-large`,
  // where the run would make a dataset larger than the build takes, so that nothing of it is to be
  // written. Throws where the source repository cannot be read, or holds a dataset's file that cannot
  // be read.
  const planOf = async (name, answer, described, coming) => {
    const writer = writerOf(name);
    writer.forget();
    const known = records.items(name);
    const tag = described.languages.length > 1 ? described.languages[0].tag : null;
    const changes = [];
    const items = [];
    const gone = [];
    // The date the run gives each post it writes that the source wrote before, by its path.
    const given = new Map();
    const slugs = new Map();
    const slugsIn = async (folder) => {
      if (!slugs.has(folder)) slugs.set(folder, await writer.slugsIn(folder));
      return slugs.get(folder);
    };
    const paths = new Map();
    const pathsIn = async (folder) => {
      if (!paths.has(folder)) paths.set(folder, new Map((await writer.listed(folder)).filter(({ type }) => type === 'file').map(({ path, sha }) => [path, sha])));
      return paths.get(folder);
    };
    // Each entry of the document library, by its path, as JSON, null for one that is no JSON.
    let library = null;
    const libraryEntries = async () => {
      if (library === null) {
        library = new Map();
        for (const entry of await writer.listed(DOCUMENT_LIBRARY_FOLDER)) {
          if (entry.type !== 'file' || !entry.path.endsWith('.json')) continue;
          try {
            library.set(entry.path, JSON.parse(await writer.textOf(entry)));
          } catch {
            library.set(entry.path, null);
          }
        }
      }
      return library;
    };
    let entrySlugs = null;
    const entrySlugsTaken = async () => {
      if (entrySlugs === null) entrySlugs = new Set([...(await libraryEntries()).values()].map(entrySlug).filter((slug) => slug !== null));
      return entrySlugs;
    };
    // The originals a document of the source names no longer, which go where no entry names them.
    const dropped = [];
    const drop = (document) => {
      changes.push({ path: document.entry, gone: true });
      dropped.push(document.original);
    };

    for (const post of answer.posts) {
      const held = known.get(post.key) ?? null;
      if (post.withdrawn) {
        if (held === null) continue;
        changes.push({ path: held.path, gone: true });
        for (const document of held.documents) drop(document);
        gone.push(post.key);
        continue;
      }
      const version = postVersion(post);
      // A post deleted from the source repository by another hand is written again, whatever its
      // version, as the source still gives it.
      const missing = held !== null && !(await pathsIn(folderOf(held.path))).has(held.path);
      if (held?.version === version && !missing) continue;
      const type = described.types[post.type];
      const path = held?.path ?? `${type.collection}/${tag ? `${tag}/` : ''}${newId()}.md`;
      let slug = slugWithin(held?.slug ?? '');
      if (missing && (await slugsIn(folderOf(path))).has(slug)) slug = null;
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
          let entrySlugGiven = slugWithin(before?.slug ?? '');
          if (!before) {
            const taken = await entrySlugsTaken();
            entrySlugGiven = freeOf(slugFrom(stemOf(fileName)) || slugFrom(title) || 'document', taken);
            taken.add(entrySlugGiven);
            entry = `${DOCUMENT_LIBRARY_FOLDER}/${newId()}.json`;
          } else if (before.original !== original) {
            dropped.push(before.original);
          }
          // Made where the source repository holds no such original, deleted by another hand too.
          changes.push({ path: original, bytes: content });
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
      if (held !== null) given.set(path, momentOf(post.date));
    }
    // An original no entry of the document library names once this run is written goes: none an
    // editor's entry or another source's names, of the same name and bytes.
    if (dropped.length > 0) {
      const written = new Map(changes.filter(({ path }) => inLibrary(path)).map((change) => [change.path, change.gone ? null : JSON.parse(change.text)]));
      const named = new Set();
      for (const [path, value] of await libraryEntries()) if (!written.has(path)) for (const file of documentEntryFiles(value)) named.add(file);
      for (const value of written.values()) for (const file of documentEntryFiles(value)) named.add(file);
      for (const original of new Set(dropped)) if (!named.has(original)) changes.push({ path: original, gone: true });
    }

    // What the last build published, what of it the source no longer says, and what an Admin has said
    // yes to removing already. The guard counts by the content repository, so the commit that is made
    // from is counted by too, where it is not both the release's and the last build's: a build that
    // failed may have left there what the site does not show, and the record of one the guard stopped
    // names none of the posts withdrawn before it, which are there still. The run is
    // counted by each commit once, in the order they come.
    const last = build.record();
    const release = last?.release ?? null;
    const contentCommit = build.contentSource() ?? release?.source ?? null;
    const recorded = release?.source === contentCommit && last?.source === contentCommit;
    const alsoBy = [...new Set([...(contentCommit === null || recorded ? [] : [contentCommit]), ...coming])];
    const kept = { posts: {}, datasets: {}, ...release?.keptOfSources };
    const yeses = build.grants().filter((one) => one.name === name);
    const yes = mergedGranted(yeses);
    // Of the rows and of the posts dated ahead, what the source has put back since is not said yes to
    // any more (still-granted.js), which is looked for only where the count goes by it. A post
    // withdrawn, the source never gives again: what brings that one back is another's save, and a
    // run of the source's does not take it.
    let asked = null;
    const stillStanding = () => (asked ??= Promise.all(yeses.map(async ({ commit, ...one }) => {
      const since = commit === null ? [] : await writer.since(commit);
      return since === null ? NOTHING_GRANTED : stillGranted({ ...one, posts: [] }, { since, textAt: async (path, at) => (await writer.fileOf(path, at))?.text ?? null, site: described, now: now() });
    })).then(mergedGranted));

    const wrote = new Set([...known.values()].map((item) => item.path));
    const after = new Set(wrote);
    for (const key of gone) after.delete(known.get(key).path);
    for (const { path } of items) after.add(path);
    const posted = last?.posts ?? {};
    const withdrawn = new Set(gone.map((key) => known.get(key).path));
    const { taken, dated, read, look, passedOver } = await postsDated({ given, withdrawn, now: now(), posted, writer, pathsIn, read: datesRead.get(name) });
    const keptPosts = taken.size > 0 ? Object.keys(kept.posts).filter((path) => kept.posts[path].source === name || wrote.has(path)) : [];
    const published = release?.held ? [...Object.keys(release.held).filter((path) => posted[path]?.source === name || wrote.has(path)), ...keptPosts] : [...wrote];
    // The source's posts by each of those, counted twice: first with only those the site shows or the
    // last build published among the posts that stay, since a new one may be refused, or wait for its
    // moment or for its push to be named, which only the build that reads it tells, and a run counted
    // by more than the site then shows would ask no one; and then with every one but those the last
    // build read and did not publish, so that the Admin is told of as many as there may be where most
    // goes by that too.
    const onSite = new Set(release?.held ? published : []);
    // What an earlier run dated ahead and the site still shows counts as what one withdrew does.
    if (taken.size > 0) await look([...onSite].filter((path) => wrote.has(path)));
    const stays = (path) => after.has(path) && !(taken.size > 0 && dated.has(path));
    const isPublished = (path) => onSite.has(path) || posted[path]?.state === 'live';
    const mayBePublished = (path) => isPublished(path) || !Object.hasOwn(posted, path);
    const folders = new Set([...described.sources[name].types.map((type) => `${described.types[type].collection}${tag ? `/${tag}` : ''}`), ...[...wrote].map(folderOf)]);
    const titlesThen = new Map();
    const brought = [];
    for (const commit of taken.size > 0 ? alsoBy : []) {
      const then = await postsAt(commit, { name, writer, folders, wrote, pathsIn, passedOver: async (path, ...at) => !onSite.has(path) && passedOver(path, ...at) });
      for (const [path, title] of then) if (title !== null) titlesThen.set(path, title);
      for (const counts of [isPublished, mayBePublished]) brought.push([...then.keys()].filter((path) => !stays(path) || counts(path)));
    }
    if (taken.size > 0) datesRead.set(name, read);
    const [yesPosts, yesDated] = [new Set(yes.posts), new Set(taken.size > 0 && yes.dated.length > 0 ? (await stillStanding()).dated : yes.dated)];
    // What is gone counts against what is left once what an Admin has said yes to is gone: else a
    // run could take that away, few as it is against all the site still shows, with no one asked.
    // A yes to dating a post ahead is none to withdrawing it, nor to dating it ahead anew once the
    // source has put its date right, as this run does where it takes the post off itself.
    const saidYes = (path) => yesPosts.has(postKey(path)) || (yesDated.has(postKey(path)) && dated.has(path) && !taken.has(path));
    const { gone: pathsGone, total: postsTotal } = goneOf([published, ...brought], { stays, granted: saidYes });
    const [pathsWithdrawn, pathsDated] = [pathsGone.filter((path) => !after.has(path)), pathsGone.filter((path) => after.has(path))];
    // The title of each post gone, as the source last wrote it, or as the site shows it, in the
    // order of the titles, since the posts gone may be of more than one run; those withdrawn apart
    // from those dated ahead, each of which goes until its date. A legal page is told apart: one
    // withdrawn goes by an Admin's yes, and one dated ahead stays until an Admin chooses another,
    // since no source may change one (ADR 0008).
    const titleOf = new Map([...known.values()].map((item) => [item.path, item.title]));
    const shownAs = (path) => titleOf.get(path) ?? kept.posts[path]?.title ?? posted[path]?.title ?? titlesThen.get(path) ?? path;
    const chosen = pathsGone.length > 0 ? await legalPages(writer) : [];
    const isLegal = (path) => chosen.includes(postKey(path).split('/').at(-1));
    const titlesOf = (paths) => paths.map(shownAs).sort((one, other) => one.localeCompare(other));
    const [titles, legalTitles] = [titlesOf(pathsWithdrawn.filter((path) => !isLegal(path))), titlesOf(pathsWithdrawn.filter(isLegal))];
    const datedAhead = pathsDated.map((path) => ({ title: shownAs(path), date: dated.get(path), ...(isLegal(path) ? { legal: true } : {}) })).sort((one, other) => one.title.localeCompare(other.title));
    const granted = { posts: pathsWithdrawn.map(postKey), dated: pathsDated.map(postKey), rows: {} };

    let unshown = release?.held ? [...taken].some((path) => !published.includes(path)) : false;
    const datasets = [];
    const past = [];
    for (const [dataset, change] of Object.entries(answer.rows)) {
      const declared = described.datasets[dataset];
      const path = datasetFile(dataset);
      const file = await writer.fileOf(path);
      const written = withRows(file?.text ?? null, declared, described.languages, change);
      if (written.problems) throw new Error(`the source file of the dataset ${dataset} cannot be read: ${written.problems.map(({ reason }) => reason.name).join(', ')}`);
      if (written.past) {
        past.push({ at: `rows[${JSON.stringify(dataset)}]`, reason: pastReason(written.past, declared) });
        continue;
      }
      changes.push({ path, text: written.text });
      const stays = Object.hasOwn(kept.datasets, dataset);
      if (stays && written.text === file?.text) continue;
      // The commit the site's rows are of, null for the source as it stands where the site has no
      // release, and whether the site shows none of the dataset's.
      const shownAt = (stays ? kept.datasets[dataset] : release?.source) ?? null;
      const none = stays && shownAt === null;
      const rowsOf = (commit) => rowsAt(commit, { writer, path, file, keysOf: (text) => rowKeysIn(text, declared, described.languages) });
      const rowsThen = none ? [] : await rowsOf(shownAt);
      const rowsBrought = [];
      for (const commit of written.text === file?.text ? [] : alsoBy) rowsBrought.push(commit === shownAt && !none ? rowsThen : await rowsOf(commit));
      const yesRows = new Set(yes.rows[dataset]?.length > 0 ? (await stillStanding()).rows[dataset] : []);
      const { gone: rowsGone, total: rowsTotal } = goneOf([rowsThen, ...rowsBrought], { stays: (key) => written.after.has(key), granted: (key) => yesRows.has(key) });
      const removed = new Set(written.keys);
      const shown = new Set(rowsThen);
      unshown ||= written.keys.some((key) => !shown.has(key));
      datasets.push({ name: dataset, label: declared.label, count: rowsGone.length, total: rowsTotal, ...earlierOf(rowsGone.filter((key) => !removed.has(key))) });
      if (rowsGone.length > 0) granted.rows[dataset] = rowsGone;
    }
    if (past.length > 0) return { failure: { kind: SOURCE_FAILURES.DATASET_TOO_LARGE, reasons: past } };
    return { changes, items, gone, posts: { count: pathsGone.length, total: postsTotal, titles, ...(legalTitles.length > 0 ? { legalTitles } : {}), ...(datedAhead.length > 0 ? { dated: datedAhead } : {}), ...earlierOf(pathsGone.filter((path) => !taken.has(path))) }, datasets, granted, unshown };
  };

  // What planOf() gives, asked again once the build under way, or the one asked for, is over, where
  // the run removes what that build may bring to the site: counted by the record before it alone, the
  // run would look small, and the guard would stop the build after it with no Admin asked (ADR 0028).
  // A build that takes too long is waited for no more, and is counted by what it brings, as it is for
  // a run that waits for none. Gives { paused } where a purge or a backup came first, which ends the
  // wait at once: the run is then made again once that is over, so that no Admin is asked on a count
  // by a build whose end was not waited for.
  const planned = async (name, answer, described) => {
    const plan = await planOf(name, answer, described, build.coming());
    if (!plan.unshown) return plan;
    let waited = 0;
    for (; waited < BUILD_WAIT && build.coming().length > 0 && !paused(); waited += 1) await pause(1000);
    if (paused()) return { paused: true };
    return waited === 0 ? plan : planOf(name, answer, described, build.coming());
  };

  // Writes `plan` for the source `name` in one commit, where it changes anything, and keeps the run
  // as a success, its success at `ran`; gives { written }, { paused } where a purge came first, or
  // { failure } where it could not be. A yes for what the plan removes, where `granted`, is left for
  // the build before the commit, so that no build reads the commit without it, and taken back where
  // the commit fails or changes nothing.
  const write = async (name, plan, { at, ran, state, message, granted = false }) => {
    const yes = granted && grantsAny(plan.granted) ? build.grant(name, plan.granted) : null;
    let made;
    try {
      made = await writerOf(name).commit(plan.changes, message);
    } catch (error) {
      if (yes !== null) build.ungrant(name, yes);
      if (error instanceof SavesPaused) return { paused: true };
      warn(`The data source ${name} could not save what it gave: ${error.message}`);
      return { failure: { kind: SOURCE_FAILURES.NOT_SAVED } };
    }
    if (yes !== null && made === null) build.ungrant(name, yes);
    else if (yes !== null && made.sha !== null) build.grantCommitted(name, yes, made.sha);
    records.succeeded(name, { at, ran, state, changed: made !== null, items: plan.items, gone: plan.gone });
    leaveSuccesses();
    return { written: true };
  };

  const moment = (date) => date.toISOString().replace(/\.\d{3}Z$/, 'Z');

  // When each source last succeeded, left for the build, which tells the site's build, so that a
  // template can say how new a source's data is.
  const leaveSuccesses = () => build.writeSuccesses(Object.fromEntries(records.all().filter(({ successAt }) => successAt !== null).map(({ name, successAt }) => [name, successAt])));

  // The run being written, { name, done }, from before its commit is asked for until it is kept,
  // or null: an Admin who turns its source off meanwhile is answered once it is over (settled()).
  let writing = null;
  const writingOf = async (name, write) => {
    const done = write();
    writing = { name, done };
    try {
      return await done;
    } finally {
      writing = null;
    }
  };

  // One run of the source `name`, as `described` declares it, which gives how it went: { ran },
  // `succeeded`, `held` or `failed`, with the `failure` kept where it failed. A run a purge came
  // first to is kept as nothing, neither a failure nor a success, so that the source runs again
  // once it is over, and gives { paused }. So is a run an Admin turned the source off in the middle
  // of, which gives { off }: the source is looked at as the run answers, and again as its write
  // begins, and nothing of the run is written or kept where it is off.
  const runOne = async (name, described) => {
    const source = described.sources[name];
    const at = now();
    const record = records.of(name);
    const failed = (given) => {
      const failure = withoutSecrets(given, source, record.settings);
      records.failed(name, { at, failure });
      return { ran: 'failed', failure };
    };
    const result = await control.run({ name, state: record.state, settings: record.settings, now: moment(at) });
    if (records.of(name).off) return { off: true };
    if (result.failure) return failed({ kind: result.failure, ...(result.message === undefined ? {} : { message: result.message }), ...(result.reasons === undefined ? {} : { reasons: result.reasons }) });
    const checked = checkAnswer(source, described, result.answer);
    if (checked.failure) return failed({ kind: checked.failure, reasons: checked.reasons });
    if (paused()) return { paused: true };
    let plan = null;
    try {
      plan = await planned(name, checked.answer, described);
    } catch (error) {
      warn(`The data source ${name} could not tell what its run changes: ${error.message}`);
    }
    if (records.of(name).off) return { off: true };
    if (plan === null) return failed({ kind: SOURCE_FAILURES.NOT_SAVED });
    if (plan.paused) return plan;
    if (plan.failure) return failed(plan.failure);
    if (mostOf(plan.posts.count, plan.posts.total) || plan.datasets.some(({ count, total }) => mostOf(count, total))) {
      records.hold(name, { at, held: { answer: checked.answer, posts: plan.posts, datasets: plan.datasets.filter(({ count }) => count > 0) } });
      return { ran: 'held' };
    }
    return writingOf(name, async () => {
      const written = await write(name, plan, { at, ran: at, state: checked.answer.state, message: `Run the data source ${name}` });
      if (written.paused) return written;
      return written.failure ? failed(written.failure) : { ran: 'succeeded' };
    });
  };

  // What is asked of the sources goes one at a time, in the order asked: a run of one source, at its
  // interval or at once, or a confirmation.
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

  // A run asked for while one is running is the one running. Each source takes a turn of its own,
  // so that a run at once or a confirmation asked for meanwhile goes next.
  let running = null;
  return {
    run: () => (running ??= (async () => {
      for (const name of Object.keys(site()?.sources ?? {})) {
        if (paused()) return;
        await inTurn(async () => {
          const described = site();
          if (paused() || !Object.hasOwn(described?.sources ?? {}, name) || records.of(name).off || !due(name, described.sources[name].every, now().getTime())) return;
          try {
            await runOne(name, described);
          } catch (error) {
            warn(`The run of the data source ${name} broke: ${error.stack ?? error.message}`);
          }
        });
      }
    })().finally(() => {
      running = null;
    })),

    runNow: (name) => inTurn(async () => {
      const described = site();
      if (!described || !Object.hasOwn(described.sources, name)) return { none: true };
      if (records.of(name).off) return { off: true };
      if (paused()) return { paused: true };
      try {
        return await runOne(name, described);
      } catch (error) {
        warn(`The run of the data source ${name} broke: ${error.stack ?? error.message}`);
        return { broke: true };
      }
    }),

    confirm: (name, by, at) => inTurn(async () => {
      const described = site();
      const { held } = records.of(name);
      if (!described || !Object.hasOwn(described.sources, name) || held === null) return { none: true };
      if (held.at !== at) return { held: held.at };
      if (paused()) return { paused: true };
      const { off } = records.of(name);
      const when = now();
      // The held answer, checked again against the site description as it stands now.
      const checked = checkAnswer(described.sources[name], described, held.answer);
      if (checked.failure) {
        const failure = withoutSecrets({ kind: checked.failure, reasons: checked.reasons }, described.sources[name], records.of(name).settings);
        records.failed(name, { at: when, failure });
        return { failure };
      }
      let plan;
      try {
        plan = await planned(name, checked.answer, described);
      } catch (error) {
        warn(`The data source ${name} could not tell what its held run changes: ${error.message}`);
        plan = { failure: { kind: SOURCE_FAILURES.NOT_SAVED } };
      }
      // Turned off meanwhile, as while a build is waited for: the run stays held, and nothing is written.
      if (!off && records.of(name).off) return { off: true };
      if (plan.paused) return plan;
      if (plan.failure) {
        records.failed(name, { at: when, failure: plan.failure });
        return { failure: plan.failure };
      }
      return writingOf(name, async () => {
        const written = await write(name, plan, { at: when, ran: new Date(held.at), state: checked.answer.state, message: `Run the data source ${name}, held back until ${by} confirmed it`, granted: true });
        if (written.failure) records.failed(name, { at: when, failure: written.failure });
        return written;
      });
    }),

    settled: (name) => (writing?.name === name ? writing.done.then(() => {}, () => {}) : Promise.resolve()),
  };
}
