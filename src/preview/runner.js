// The live preview's runs of the intake (ADR 0032): the source repository as it stands, and every
// draft someone is looking at over its saved version, as the site stands at a moment of its
// timeline, now or a later moment at which something goes out, each written into the preview's
// own content folder when its dev server is to show it. One run at a time, since a run reads what
// the last one at its moment left.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, relative } from 'node:path';

import { pageLanguage } from '../astro/languages.js';
import { insertAddress, momentKey, NOW } from '../cms/preview/paths.js';
import { formulasIn } from '../format/body.js';
import { DOCUMENT } from '../format/documents.js';
import { POST } from '../format/field-kinds.js';
import { NOT_FOUND_FILE, NOT_FOUND_FOLDER } from '../format/not-found.js';
import { DRAFT, PUBLISHED, SCHEDULED } from '../format/post-status.js';
import { keyOf } from '../format/redirects.js';
import { keyOfPath, POST_IDS_FILE } from '../format/write.js';
import { componentChecksOf } from '../intake/component-checks.js';
import { walk, writeContent } from '../intake/content-folder.js';
import { namedDocumentOriginals } from '../intake/document-originals.js';
import { imagesFrom, namedOriginals } from '../intake/images.js';
import { intake } from '../intake/index.js';
import { idsNamed } from '../intake/post-names.js';
import { reader } from '../intake/reader.js';
import { readSiteDescription, SITE_DESCRIPTION_FILE, siteDescription } from '../site-description.js';
import { draftBodyLine, draftFile, pathProblem, unsavedImage } from './draft.js';
import { drawnAround } from './refused-draft.js';

// How long a draft nobody has touched stays on the preview.
const KEPT = 15 * 60 * 1000;
// How old a checkout may be when a draft names what it does not hold: no age at all. An upload to
// a library is committed before the draft that names it is sent, so the source as it is asked now
// has it, while a checkout brought up to date a moment ago may be of the source before that commit.
const JUST_UPLOADED = 0;
const NAMED_IMAGE = /\/media\/([^\s)"'>?#\\]+)/g;
// How many masters are made at once: a few, as the machine has room for, so that the first run of
// a site with many images is a matter of seconds, while their originals, up to 30 MB each, stay
// few in memory.
const MASTERS_AT_ONCE = Math.min(4, availableParallelism());

// The site's reader's tree of a body of the draft at `path`, which reads a `$` as its type's
// bodies do, as the body check reads it.
function treeFor(site, path) {
  const type = Object.values(site.types).find(({ collection }) => collection === path.split('/')[0]);
  const math = formulasIn(type?.elements);
  return (body) => reader.tree(body, { math });
}

// The IDs a draft at `path` names, `fields` its form's values, its body among them: each document
// its fields of kind `document` name, each post its fields of the type `post` choose, and whatever
// a link in its body leads to by ID, as post-names.js reads them.
function draftNames(site, path, fields) {
  const type = Object.values(site.types).find(({ collection }) => collection === path.split('/')[0]);
  const documentFields = (type?.fields ?? []).filter(({ kind }) => kind === DOCUMENT || kind === POST).map(({ name }) => name);
  return idsNamed(fields, typeof fields.body === 'string' ? fields.body : '', documentFields);
}

// A function that reads what `read()` gives once, at its first call.
const once = (read) => {
  let kept = null;
  return () => (kept ??= { value: read() }).value;
};

// The ID a source file holds, by its name.
const idOfPath = (path) => path.split('/').at(-1).replace(/\.[^.]*$/, '');

// A post that waits for a moment: its own, or its publishing set's, which holds it back till then
// (ADR 0084).
const WAITS = new Set(['waiting', 'held-back']);

// A refusal as the pane and a page of the gate's show it: by its field or its block, with its
// name and values, which they show in the interface language, with the texts it carries where a
// site's check of a component gave it by name, which they show it by with nothing else of the
// site's (refusals.js), and with what the body check gave
// of it (format/body.js): the setting it is about and what would put it right. A draft's, whose
// body begins on the line `first` of its file, says where too, counted in the body as the form
// holds it: the line it is about, and where its setting is written.
const shownRefusal = ({ field = null, block, line, attribute, written, acts, name, values, texts, reason }, first = null) => {
  const inBody = (given) => given - first + 1;
  return {
    field,
    ...(block ? { block } : {}),
    ...(first !== null && block && line !== undefined ? { line: inBody(line) } : {}),
    ...(attribute ? { attribute } : {}),
    ...(first !== null && written ? { written: { ...written, line: inBody(written.line) } } : {}),
    ...(acts ? { acts } : {}),
    ...(name ? { name, values } : {}),
    ...(texts ? { texts } : {}),
    reason,
  };
};

// A post's status as a page of the preview shows it, at whichever moment: a draft's, and else
// `scheduled` while its moment has not come now, `at`, whatever it says, or while it waits for
// triggers nothing known tells the moment of, and else `published`, where it is on its way to the
// public site by its own.
const statusOf = (status, at, untimed = false) => (status === DRAFT ? DRAFT : at || untimed ? SCHEDULED : PUBLISHED);

// The address the post with the ledger entry `held` has in the preview: its own, or, for a post
// of a type without an address, `addressless`, that has a file, the preview's own page of it
// (INSERT_PATH).
const previewAddress = (held, addressless) => held?.address ?? (addressless && held?.path ? insertAddress(held.path) : null);

// Whether the source file at `path` is a post of a type without an address, by its collection,
// the path's first folder: the toolbar and the pane both ask it.
const addresslessFile = (site, path) => Object.values(site.types).some((type) => type.collection === path.split('/')[0] && type.address === null);

// Each page in the preview by its address, as a run at a moment left them: a post's, { kind:
// 'post', file, title, status, at, refusals }, with `heldBy` where its publishing set holds it back
// (ADR 0084), and a term's, { kind: 'term', file, title, refusals }. A refused post is at the address its kept page has and at the one it would have,
// and a post shown there comes first. `notFound`: the post each 404 page is built from, by its
// content file. `waiting`: what each post waits for now, by its source file: { at, assumed,
// untimed }, `assumed` where its moment takes what the timeline knows nothing of as on time, and
// `untimed` where nothing known tells when it goes out (ADR 0076).
function pagesOf(result, waiting, site) {
  const pages = new Map();
  const notFound = new Map();
  const refusals = Object.groupBy(result.refusals.filter(({ file }) => file !== undefined), ({ file }) => file);
  for (const { file, title, address } of result.termPages) pages.set(keyOf(address), { kind: 'term', file, title, refusals: [] });
  const posts = [...result.posts].sort((a, b) => Number(a.state !== 'refused') - Number(b.state !== 'refused'));
  for (const post of posts) {
    const { file, title, state, address, wanted } = post;
    const waits = waiting.get(file) ?? {};
    const status = statusOf(post.status, waits.at ?? null, waits.untimed);
    const about = { kind: 'post', file, title, status, at: status === SCHEDULED ? waits.at ?? null : null, ...(status === SCHEDULED && waits.assumed ? { assumed: true } : {}), refusals: state === 'refused' ? (refusals[file] ?? []).map((one) => shownRefusal(one)) : [], ...(post.heldBy ? { heldBy: post.heldBy } : {}) };
    const inserted = addresslessFile(site, file) ? [previewAddress(result.ledger.posts[keyOfPath(file)], true)] : [];
    for (const at of state === 'refused' ? [address, wanted, ...inserted] : state === 'live' ? [address, ...inserted] : []) if (at) pages.set(keyOf(at), about);
    if (post.notFound) notFound.set(post.notFound, about);
  }
  return { pages, notFound };
}


// What a run writes, as one value: two runs that would write the same give the same.
const versionOf = (result) => {
  const hash = createHash('sha256');
  for (const { path, contents, hash: given } of result.files) {
    if (path === POST_IDS_FILE) continue;
    // A document's contents are read only to be written; its hash says them.
    hash.update(`${path}\n`).update(typeof contents === 'function' ? given : contents).update('\n');
  }
  hash.update(result.keep.join('\n'));
  return hash.digest('hex').slice(0, 16);
};

// The keys a path asked for may be known by: its own, and, for a list's later page,
// `<address>page/<n>/`, its post's or its term's. None for a path no page can be at.
const pageKeys = (path) => {
  let pathname;
  try {
    pathname = new URL(path, 'http://preview').pathname;
  } catch {
    return [];
  }
  const later = /^(.*\/)page\/\d+\/?$/.exec(pathname);
  return [keyOf(pathname), ...(later ? [keyOf(later[1])] : [])];
};

const decoded = (name) => {
  try {
    return decodeURI(name);
  } catch {
    return name;
  }
};

// Why a draft cannot be looked at on a site, `site` as siteDescription() gives it, or null: it
// asks only where the draft's file lies and what it is given, so a description read without the
// components it takes answers it too.
export function draftProblem(site, { path, fields, images: given = [] } = {}) {
  const about = pathProblem(path, site);
  if (about) return about;
  if (fields === null || typeof fields !== 'object' || Array.isArray(fields)) return 'a draft needs its fields';
  if (!Array.isArray(given)) return 'a draft\'s images are a list';
  return given.map(unsavedImage).find(({ reason }) => reason)?.reason ?? null;
}

// `site`: the site description. `source`: where the source files come from, as source.js
// gives it. `content`: the preview's content folder. `adminHost` and `publicHosts`: as the intake
// takes them.
// `components`: the site's check of what its components hold, as intake/component-checks.js
// gives it, or null. `warn`: where a run that broke is told of.
//
// A moment is null for now, or a later moment on the timeline, as the intake writes one.
export function previewRunner({ site: described, source, content, adminHost = null, publicHosts = [], now = () => new Date(), images: imagesOf = imagesFrom, components = null, warn = console.error }) {
  const site = siteDescription(described);
  const drafts = new Map();
  // How many times the drafts have changed, and what was last read, so that a run with nothing
  // new to read reads nothing.
  let changes = 0;
  let input = null;
  // Each moment's last run, by its key: what it was made from, the intake's result, its pages,
  // its version and the ledger its next run goes on from.
  const runs = new Map();
  // What the content folder holds: a moment's key and version, or null.
  let held = null;
  let images = { key: null, of: () => null };
  // Every image the content folder has held since the preview began.
  const shownImages = new Set();
  let queue = Promise.resolve();

  const imagesFor = async (originals, head) => {
    const key = `${head}\n${originals.map(({ path, unsaved: is }) => `${is ? '+' : ''}${path}`).sort().join('\n')}`;
    if (images.key === key) return images.of;
    const media = join(content, 'media');
    const masters = new Map(walk(media).map((path) => [relative(media, path), () => readFileSync(path)]));
    images = { key, of: await imagesOf(originals, masters, { atOnce: MASTERS_AT_ONCE }) };
    return images.of;
  };

  // The IDs a draft has named that nothing saved had, each of which had the source asked again at
  // once, as an entry of the document library just uploaded may be, and the head they were asked
  // at: once each while the head stays, so that a mistyped ID, or a deleted post's, costs no ask at
  // every keystroke. A refresh that brings commits forgets them all, and an ID that is found is
  // forgotten, so that an upload whose commit came after the ask, or an entry deleted later, is
  // asked for again once.
  let askedFor = { head: null, ids: new Set() };

  // Whether a draft names an original that has not reached this checkout, or, for the first time
  // at this head, an ID that nothing saved, `saved()`, nor any draft has.
  const namesWhatIsNotHere = (saved) => {
    if (askedFor.head !== source.head()) askedFor = { head: source.head(), ids: new Set() };
    const here = new Set([...source.originals(), ...[...drafts.values()].flatMap(({ images: own }) => own)].map(({ path }) => path));
    const image = [...drafts.values()].some(({ written }) => [...written.matchAll(NAMED_IMAGE)].some(([, name]) => !here.has(`media/${decoded(name)}`)));
    const named = new Set([...drafts.values()].flatMap(({ named: ids }) => ids));
    if (named.size === 0 || [...named].every((id) => askedFor.ids.has(id))) return image;
    const ids = new Set([...saved().map(({ path }) => idOfPath(path)), ...[...drafts.keys()].map(idOfPath)]);
    for (const id of askedFor.ids) if (ids.has(id)) askedFor.ids.delete(id);
    const unknown = [...named].filter((id) => !ids.has(id) && !askedFor.ids.has(id));
    for (const id of unknown) askedFor.ids.add(id);
    return image || unknown.length > 0;
  };

  // What a document's original is, by its path in the checkout, as source-checkout.js gives
  // it, with the objects of those at `paths` fetched: none where the source gives no documents.
  const documentsFor = async (paths) => (source.documents ? source.documents(paths) : () => null);

  // What is saved, and the drafts still kept, read once for each new commit or draft changed.
  // `asRead`: with what is saved as it was just read, for a draft looked at again in the same turn
  // with blocks of its body stood in for.
  const gather = async ({ asRead = false } = {}) => {
    if (!asRead) await source.refresh();
    let saved = once(() => source.files());
    if (!asRead && namesWhatIsNotHere(saved)) {
      await source.refresh({ within: JUST_UPLOADED });
      saved = once(() => source.files());
    }
    const moment = now();
    for (const [path, { touched }] of drafts) {
      if (moment - touched <= KEPT) continue;
      drafts.delete(path);
      changes += 1;
    }
    const from = `${source.head()}\n${changes}`;
    if (from === input?.from) return;
    const inDrafts = new Map([...drafts].map(([path, { contents }]) => [path, contents]));
    const files = [...saved().filter(({ path }) => !inDrafts.has(path)), ...[...inDrafts].map(([path, contents]) => ({ path, contents }))];
    // What a draft names is what its form holds, whatever of its body is stood in for, so that
    // an image or a document named in a block stood in for is at hand all the same.
    const naming = [...saved().filter(({ path }) => !inDrafts.has(path)), ...[...drafts].map(([path, { written }]) => ({ path, contents: written }))];
    const unsaved = [...drafts.values()].flatMap(({ images: own }) => own.map((image) => ({ ...image, unsaved: true })));
    const named = new Set(unsaved.map(({ path }) => path));
    const originals = [...source.originals().filter(({ path }) => !named.has(path)), ...unsaved];
    input = { from, files, drafts: [...drafts.keys()], images: await imagesFor(namedOriginals(originals, naming), source.head()), documents: await documentsFor(namedDocumentOriginals(naming)) };
  };

  // The ledger a moment's run goes on from: its own last one, else now's, else the one the
  // content folder holds from before.
  const ledgerFor = (key) => {
    const last = runs.get(key) ?? runs.get(NOW);
    if (last) return last.result.ledger;
    const file = join(content, POST_IDS_FILE);
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  };

  // What each post waits for now, by its source file: its moment, and whether that is assumed, or
  // that nothing known tells it.
  const waitingNow = () => new Map((runs.get(NOW)?.result.posts ?? [])
    .filter(({ state, at, untimed }) => (WAITS.has(state) && at) || untimed)
    .map(({ file, at, assumed = false, untimed = false }) => [file, { at, assumed, untimed }]));

  // The run at `moment`, made again where what is read has changed since, or, now's, where a
  // moment it waited for has come.
  const runAt = (moment) => {
    const key = momentKey(moment);
    const last = runs.get(key);
    const clock = moment === null ? now() : new Date(moment);
    if (last?.from === input.from && !(moment === null && last.result.next && new Date(last.result.next) <= clock)) return last;
    const given = { files: input.files, site, now: clock, ledger: ledgerFor(key), images: input.images, documents: input.documents, adminHost, publicHosts, components, assume: now() };
    // Every saved post, as it stands at this moment. Should its check break on one, the preview
    // goes on as it was before it showed them, with the drafts someone looks at alone.
    let result;
    try {
      result = intake({ ...given, preview: input.files.map(({ path }) => path) });
    } catch (error) {
      warn(`The preview could not show every saved post, and shows those published and the drafts being edited: ${error.message}`);
      result = intake({ ...given, preview: input.drafts });
    }
    const made = { from: input.from, result, version: versionOf(result) };
    runs.set(key, made);
    if (moment === null) {
      // Only the moments on the timeline are kept.
      const later = new Set(timelineOf(result).map(({ at }) => at));
      for (const one of runs.keys()) if (one !== NOW && !later.has(one)) runs.delete(one);
    }
    return made;
  };

  const pagesAt = (key) => {
    const made = runs.get(key);
    if (!made) return null;
    made.pages ??= pagesOf(made.result, waitingNow(), site);
    return made.pages;
  };

  const prepared = async (moment) => {
    if (input === null) await gather();
    runAt(null);
    return moment === null ? runs.get(NOW) : runAt(moment);
  };

  const inTurn = (work) => {
    const turn = queue.then(work);
    queue = turn.catch(() => {});
    return turn;
  };

  // The later moments at which something goes out, from now's run, each with what goes out then:
  // the posts, and the rows of each dataset, where any do.
  function timelineOf(result) {
    const waiting = result.posts.filter(({ state, at }) => WAITS.has(state) && at);
    const rows = (result.datasets ?? []).flatMap(({ name, label, waiting: moments }) => moments.map(({ at, rows: count }) => ({ at, name, label, rows: count })));
    const moments = [...new Set([...waiting.map(({ at }) => at), ...rows.map(({ at }) => at)])].sort();
    return moments.map((at) => {
      const datasets = rows.filter((one) => one.at === at).map(({ name, label, rows: count }) => ({ name, label, rows: count }));
      return { at, posts: waiting.filter((post) => post.at === at).map(({ title, file, assumed }) => ({ title, file, ...(assumed ? { assumed: true } : {}) })), ...(datasets.length > 0 ? { datasets } : {}) };
    });
  }

  return {
    // Why this draft cannot be looked at, or null.
    problem: (draft) => draftProblem(site, draft),

    // Brings in what is saved, at most as often as the source asks, and makes now's run again
    // where it has changed. A run with no new commit and no draft changed reads nothing.
    refresh: () => inTurn(async () => {
      await gather();
      runAt(null);
    }),

    // The timeline: now, { at: null, posts: [] }, then each later moment at which something
    // goes out, { at, posts, datasets }, each post that goes out then by its title and its source
    // file, and `assumed` where it goes out then only if what the timeline knows nothing of happens
    // on time; and, where rows go out then, each dataset by its name and label with how many rows
    // of it go out, `datasets`, left out where none do.
    timeline: () => [{ at: null, posts: [] }, ...(runs.has(NOW) ? timelineOf(runs.get(NOW).result) : [])],

    // The posts that wait for triggers nothing known tells the moment of, which are not on the
    // timeline: each by its title and its source file, with its triggers in their rows, each ticked
    // where it has happened (ADR 0076).
    waiting: () => (runs.get(NOW)?.result.posts ?? []).filter(({ untimed }) => untimed).map(({ title, file, triggers }) => ({ title, file, triggers })),

    // The moment on the timeline that a moment asked for stands at: the last at or before it, now
    // for one passed, or for anything that is not a moment.
    moment(asked) {
      const time = typeof asked === 'string' ? Date.parse(asked) : Number.NaN;
      if (Number.isNaN(time) || time <= now().getTime() || !runs.has(NOW)) return null;
      let chosen = null;
      for (const { at } of timelineOf(runs.get(NOW).result)) if (Date.parse(at) <= time) chosen = at;
      return chosen;
    },

    // The run at `moment` brought up to what is read, without writing it, and its version: what
    // the content folder holds while it shows that moment.
    prepare: (moment) => inTurn(async () => (await prepared(moment)).version),

    // The last version made at `moment`, or null.
    version: (moment) => runs.get(momentKey(moment))?.version ?? null,

    // Whether the content folder holds the last version made at `moment`.
    shows: (moment) => held !== null && held.key === momentKey(moment) && held.version === runs.get(held.key)?.version,

    // The content folder made to show `moment`, from what was last read: { changed }, whether
    // any file a page is built from was written or removed. Every image the folder has held
    // stays as long as the preview runs, whatever moment it shows and whatever names it now: a
    // page that a browser still holds may ask for it, and the dev server, which takes a while
    // to read a change, may still be drawing a page from an entry as it was, which an image gone
    // from under it breaks with an error its overlay shows over the page.
    show: (moment) => inTurn(async () => {
      const key = momentKey(moment);
      const { result, version } = await prepared(moment);
      if (held?.version === version) {
        held = { key, version };
        return { changed: false };
      }
      for (const { path } of result.files) if (path.startsWith('media/')) shownImages.add(path);
      const { written, removed } = writeContent(content, site, { ...result, keep: [...new Set([...result.keep, ...shownImages])] });
      held = { key, version };
      return { changed: [...written, ...removed].some((path) => path !== POST_IDS_FILE) };
    }),

    // What the page at `path` in the preview is built from at `moment`, as its last run left
    // it, a list's later pages too: a post, { kind: 'post', file, title, status, at, refusals },
    // its status `published`, `draft` or `scheduled` while its moment `at` has not come now, and
    // each reason it cannot be published, as take() gives them, with `marked`, as take() gives
    // it, where the post's page is of a draft drawn with blocks of its body stood in for, the
    // last good page of a draft that can no longer be drawn so among them; a term, { kind:
    // 'term', file, title, refusals }; or null, for a page built from many posts or from
    // settings, or none.
    at: (path, moment = null) => {
      const pages = pagesAt(momentKey(moment))?.pages;
      const about = pages ? pageKeys(path).map((key) => pages.get(key)).find(Boolean) ?? null : null;
      const marked = about?.kind === 'post' ? drafts.get(about.file)?.marked ?? [] : [];
      return marked.length > 0 ? { ...about, marked } : about;
    },

    // What the 404 page at `path` is built from at `moment`, a page that nothing else answers: the
    // post an Admin chose for it, in the language whose prefix `path` is below, the main
    // language's below none, as at() gives a post, or null where none serves.
    notFoundAt(path, moment = null) {
      const notFound = pagesAt(momentKey(moment))?.notFound;
      if (!notFound) return null;
      const language = pageLanguage(path, site.languages);
      return notFound.get(language === null || language.main ? NOT_FOUND_FILE : `${NOT_FOUND_FOLDER}/${language.tag}.md`) ?? null;
    },

    // The page of the saved post whose source file is `file`, as what is saved was last read, in
    // the main language's file where the post is not written in the language of `file`: { address,
    // moment, title, refusals }, as take() gives them, `address` the one its page would have where
    // the site cannot publish it, or null where it has none; or null where nothing saved is there.
    postPage: (file) => inTurn(async () => {
      const now = await prepared(null);
      const main = site.languages.find((language) => language.main) ?? site.languages[0];
      const parts = file.split('/');
      const inMain = site.languages.length > 1 && parts.length === 3 ? `${parts[0]}/${main.tag}/${parts[2]}` : file;
      const own = [file, inMain].map((one) => now.result.posts.find((post) => post.file === one)).find(Boolean);
      if (!own) return null;
      const moment = WAITS.has(own.state) && own.at ? own.at : null;
      const { result } = moment === null ? now : runAt(moment);
      const at = result.posts.find((post) => post.file === own.file) ?? own;
      const refusals = at.state === 'refused' ? result.refusals.filter((one) => one.file === own.file).map((one) => shownRefusal(one)) : [];
      const address = previewAddress(result.ledger.posts[keyOfPath(own.file)], addresslessFile(site, own.file)) ?? at.wanted ?? null;
      return { address, moment, title: at.title, refusals };
    }),

    // Takes one draft, and gives what its pane shows: { address, refusals, moment, marked }, its
    // page's address, the preview's own page of it for a post of a type without an address, or
    // null while it has none, and each reason it cannot be published, by its field
    // or its block, with its name and values, which the pane shows in the interface language, and
    // with what the body check gave of it (shownRefusal()), at
    // `moment`, the one it goes out at, or null, now, where it is out already or has none.
    //
    // A draft whose every refusal stands on a block of its body is drawn all the same
    // (refused-draft.js): its page is of its body with each block the page marks stood in for, as
    // it last went through while the form has been open, or as a stand-in, and `marked` names
    // each such block, { path, count, before }, by its path as a refusal names it, with how many
    // of the refusals it holds and whether it is drawn as it last looked. `marked` is left out
    // where no block is marked: a draft the site takes, and one that cannot be drawn so, whose
    // last good page stays, and where that page marks blocks, as one drawn with blocks stood in
    // for does, `onPage` names them, as `marked` would. `opened`: that the draft is the first of a form just opened, which
    // has seen no block of it drawn.
    take({ path, fields, images: given = [], opened = false }) {
      return inTurn(async () => {
        const body = typeof fields.body === 'string' ? fields.body : '';
        const first = draftBodyLine(fields);
        const kept = { written: draftFile(fields), images: given.map(unsavedImage), named: draftNames(site, path, fields), touched: now() };
        // What the preview remembers of the body's blocks while the form has been open
        // (refused-draft.js), and the blocks its page marks, which stand for as long as that page
        // does.
        const earlier = drafts.get(path);
        let remembered = opened === true ? null : earlier?.remembered ?? null;
        const onPage = earlier?.marked ?? [];
        // The site's answer to the draft with `shown` for its body.
        let read = false;
        const answered = async (shown) => {
          drafts.set(path, { ...kept, contents: shown === body ? kept.written : draftFile({ ...fields, body: shown }), remembered, marked: onPage });
          changes += 1;
          await gather({ asRead: read });
          read = true;
          const own = runAt(null).result.posts.find(({ file }) => file === path);
          const moment = WAITS.has(own?.state) && own.at ? own.at : null;
          const { result } = moment === null ? runs.get(NOW) : runAt(moment);
          const refusals = result.refusals.filter(({ file }) => file === path).map((one) => shownRefusal(one, first));
          return { address: previewAddress(result.ledger.posts[keyOfPath(path)], addresslessFile(site, path)), refusals, moment };
        };
        const asWritten = await answered(body);
        // The site's answer to the body last asked about, and whether that was the draft's own, as
        // the draft is to stand where it is not drawn.
        let around = asWritten;
        let standsAsWritten = true;
        // Should drawing it break, the draft stands as written, as one that cannot be drawn does,
        // or is drawn as written where the site takes it, and what is remembered of its blocks
        // stays as it was.
        const taken = asWritten.refusals.length === 0;
        const stoodIn = await drawnAround({
          body,
          refusals: asWritten.refusals,
          remembered,
          tree: treeFor(site, path),
          check: async (shown) => {
            standsAsWritten = false;
            around = await answered(shown);
            return around.refusals;
          },
        }).catch((error) => {
          warn(taken
            ? `The preview could not remember how the blocks of a draft look: ${error.message}`
            : `The preview could not draw a refused draft with its blocks marked, and shows its last good page: ${error.message}`);
          return { body: taken ? body : null, marked: [], refusals: asWritten.refusals, remembered };
        });
        ({ remembered } = stoodIn);
        // Not drawn so: the draft stands as written, refused, and its last good page stays, with
        // the marks it has.
        if (stoodIn.body === null) {
          const refused = standsAsWritten ? asWritten : await answered(body);
          drafts.get(path).remembered = remembered;
          return { ...refused, refusals: stoodIn.refusals, ...(onPage.length > 0 ? { onPage } : {}) };
        }
        Object.assign(drafts.get(path), { remembered, marked: stoodIn.marked });
        return { ...around, refusals: stoodIn.refusals, ...(stoodIn.marked.length > 0 ? { marked: stoodIn.marked } : {}) };
      });
    },
  };
}

// The preview's first run over the site, as it stands now, made as its service starts and before
// anyone looks, so that the first form opened waits for the dev server's start alone (ADR 0032):
// the source fetched, the originals' masters made, the intake run and the content folder written,
// as runner.show() does them. A draft or a page asked for meanwhile waits for it in turn, rather
// than making it again. How long it took is told by `told`; a run that breaks is told by `warn`,
// and the next one shown, as the dev server's start asks for, makes it again. Never rejects.
export async function firstRun(runner, { told = console.log, warn = console.error, clock = () => performance.now() } = {}) {
  const began = clock();
  try {
    await runner.show(null);
  } catch (error) {
    warn(`The preview could not make its first run over the site, and makes it when someone looks: ${error.message}`);
    return;
  }
  told(`The preview made its first run over the site in ${((clock() - began) / 1000).toFixed(1)} s.`);
}

// The runs of a preview whose gate stands before the site's code is prepared, as the preview's
// container does (bin/konzilo-preview.js). `described`: the site description as read at once, in
// the site's folder, without the components it takes, which that folder need not have installed
// (site-description.js, readSiteDescriptionWithoutTakenComponents()). `prepared`: settles once the
// site's code is in `folder`, with its packages installed, from where its description is read
// again, with the components it takes, and the check of what they hold, as the builder reads them,
// and the runs begin. The rest as previewRunner() takes it. Until then a draft's problem is
// answered by `described`, take(), refresh() and postPage() wait, and at() and notFoundAt() know no
// page.
// `ready` gives the runs, or why there are none.
export function runnerOncePrepared({ described, prepared, folder, ...options }) {
  let runner = null;
  const ready = prepared.then(async () => {
    const site = readSiteDescription(join(folder, SITE_DESCRIPTION_FILE));
    runner = previewRunner({ ...options, site, components: await componentChecksOf(site, folder) });
    return runner;
  });
  return {
    ready,
    problem: (draft) => draftProblem(described, draft),
    take: async (draft) => (await ready).take(draft),
    refresh: async () => (await ready).refresh(),
    prepare: async (moment) => (await ready).prepare(moment),
    show: async (moment) => (await ready).show(moment),
    timeline: () => (runner === null ? [{ at: null, posts: [] }] : runner.timeline()),
    waiting: () => (runner === null ? [] : runner.waiting()),
    moment: (asked) => (runner === null ? null : runner.moment(asked)),
    version: (moment) => (runner === null ? null : runner.version(moment)),
    shows: (moment) => (runner === null ? false : runner.shows(moment)),
    at: (path, moment) => (runner === null ? null : runner.at(path, moment)),
    notFoundAt: (path, moment) => (runner === null ? null : runner.notFoundAt(path, moment)),
    postPage: async (file) => (await ready).postPage(file),
  };
}
