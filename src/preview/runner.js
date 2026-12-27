// The live preview's runs of the intake (ADR 0032): the source repository as it stands, and every
// draft someone is looking at over its saved version, as the site stands at a moment of its
// timeline, now or a later moment at which something goes out, each written into the preview's
// own content folder when its dev server is to show it. One run at a time, since a run reads what
// the last one at its moment left.
//
// A post is shown as the coming version that went out last by the moment shown (ADR 0098), and one
// source file may be asked for as its post beside the moment, `coming`: a coming version's, a
// draft's too, which is then its post, or a post's own, which no coming version then replaces.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { pageLanguage } from '../astro/languages.js';
import { insertAddress, momentKey, NOW, sceneKey, shownWith } from '../cms/preview/paths.js';
import { formulasIn } from '../format/body.js';
import { comingOrder, isComingFolder, postFileOf } from '../format/coming-version.js';
import { DOCUMENT } from '../format/documents.js';
import { POST } from '../format/field-kinds.js';
import { NOT_FOUND_FILE, NOT_FOUND_FOLDER } from '../format/not-found.js';
import { DRAFT, PUBLISHED, SCHEDULED } from '../format/post-status.js';
import { keyOf } from '../format/redirects.js';
import { keyOfPath, POST_IDS_FILE } from '../format/write.js';
import { componentChecksOf } from '../intake/component-checks.js';
import { keepMaster, sweepUnfinished, walk, writeContent } from '../intake/content-folder.js';
import { namedDocumentOriginals } from '../intake/document-originals.js';
import { heavyOriginals } from '../intake/heavy-originals.js';
import { imagesFrom, mastersAtOnce, namedOriginals } from '../intake/images.js';
import { intake } from '../intake/index.js';
import { brokenSaid } from '../intake/run.js';
import { idsNamed } from '../intake/post-names.js';
import { reader } from '../intake/reader.js';
import { readSiteDescription, SITE_DESCRIPTION_FILE, siteDescription } from '../site-description.js';
import { draftBodyLine, draftFile, pathProblem, typeOfFile, unsavedImage } from './draft.js';
import { drawnAround } from './refused-draft.js';

// How long a draft nobody has touched stays on the preview.
const KEPT = 15 * 60 * 1000;
// How old a checkout may be when a draft names what it does not hold: no age at all. An upload to
// a library is committed before the draft that names it is sent, so the source as it is asked now
// has it, while a checkout brought up to date a moment ago may be of the source before that commit.
const JUST_UPLOADED = 0;
const NAMED_IMAGE = /\/media\/([^\s)"'>?#\\]+)/g;
// How many masters are made at once: one for each processor the container has, as many as its
// memory holds beside the preview itself, so that the first run of a site with many images is a
// matter of seconds, and sooner on a larger server (ADR 0005).
const MASTERS_AT_ONCE = mastersAtOnce();
// How many runs with a source file asked for as its post are kept, the latest used: a few, since
// each is of one form's pane or one page chosen in a tab, and a run let go is made again.
const ASKED_KEPT = 6;
// How many addresses, each with a moment, given to panes are remembered, the latest given: far more
// than the forms open at once, since a pane is given its own again at each change in its form, and
// one forgotten is shown as its address has it.
const PANES_KEPT = 1000;
// How much is held of the unsaved images that last good pages show and their forms have no more, in
// bytes: as much as one draft may bring (the gate's MOST_BYTES), so that the page of the form
// changed last always has its own.
const LAST_IMAGES = 64 * 1024 * 1024;

// The site's reader's tree of a body of the draft at `path`, which reads a `$` as its type's
// bodies do, as the body check reads it.
function treeFor(site, path) {
  const type = typeOfFile(site, path);
  const math = formulasIn(type?.elements);
  return (body) => reader.tree(body, { math });
}

// The IDs a draft at `path` names, `fields` its form's values, its body among them: each document
// its fields of kind `document` name, each post its fields of the type `post` choose, and whatever
// a link in its body leads to by ID, as post-names.js reads them.
function draftNames(site, path, fields) {
  const type = typeOfFile(site, path);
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
// The moment a post or a coming version waits for, as the intake reports it, or null.
const waitedFor = (report) => (report && WAITS.has(report.state) && report.at ? report.at : null);

// Whether what the intake reports is a coming version's file, and the source file of the post it
// names, or null where it names none (ADR 0098).
const isVersion = (report) => report.versionOf !== undefined;
const postFileFor = (version) => (version.versionOf === null ? null : postFileOf(version.file, version.versionOf));
// Where a coming version stands among its post's (comingOrder()), by its status as a page shows it.
const inOrder = comingOrder(({ status, at, file }) => ({ key: file, draft: status === DRAFT, at }));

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

// The address the post whose source file is `file` has in a run, as previewAddress() gives it, or
// null for no post.
const addressIn = (result, site, file) => (file === null ? null : previewAddress(result.ledger.posts[keyOfPath(file)], addresslessFile(site, file)));

// Each page in the preview by its address, as a run at a moment left them: a post's, { kind:
// 'post', file, title, status, at, refusals }, with `heldBy` where its publishing set holds it back
// (ADR 0084), and a term's, { kind: 'term', file, title, refusals }. A refused post is at the address its kept page has and at the one it would have,
// and a post shown there comes first. `notFound`: the post each 404 page is built from, by its
// content file. `waiting`: what each post waits for now, by its source file: { at, assumed,
// untimed }, `assumed` where its moment takes what the timeline knows nothing of as on time, and
// `untimed` where nothing known tells when it goes out (ADR 0076).
//
// A post that has coming versions has them too, `coming`, as `versions` holds them by the post's
// source file, each { file, title, status, at, shown }, `shown` where the page is drawn from it in
// this run: the one its post is written from, or the one asked for, `asked`, that the site refuses,
// whose refusals are then the page's (ADR 0098).
function pagesOf(result, { waiting, versions }, site, asked) {
  const pages = new Map();
  const notFound = new Map();
  const refusals = Object.groupBy(result.refusals.filter(({ file }) => file !== undefined), ({ file }) => file);
  for (const { file, title, address } of result.termPages) pages.set(keyOf(address), { kind: 'term', file, title, refusals: [] });
  const drawnFrom = new Map(result.posts.filter((one) => isVersion(one) && (one.state === 'live' || (one.state === 'refused' && one.file === asked))).map((one) => [postFileFor(one), one]));
  const posts = result.posts.filter((one) => !isVersion(one)).sort((a, b) => Number(a.state !== 'refused') - Number(b.state !== 'refused'));
  for (const post of posts) {
    const { file, title, state, address, wanted } = post;
    const waits = waiting.get(file) ?? {};
    const status = statusOf(post.status, waits.at ?? null, waits.untimed);
    const from = drawnFrom.get(file) ?? null;
    const listed = (versions.get(file) ?? []).map((one) => ({ ...one, shown: one.file === from?.file }));
    const refused = from?.state === 'refused' ? from.file : state === 'refused' ? file : null;
    const about = { kind: 'post', file, title, status, at: status === SCHEDULED ? waits.at ?? null : null, ...(status === SCHEDULED && waits.assumed ? { assumed: true } : {}), refusals: refused === null ? [] : (refusals[refused] ?? []).map((one) => shownRefusal(one)), ...(post.heldBy ? { heldBy: post.heldBy } : {}), ...(listed.length > 0 ? { coming: listed } : {}) };
    const inserted = addresslessFile(site, file) ? [previewAddress(result.ledger.posts[keyOfPath(file)], true)] : [];
    for (const at of state === 'refused' ? [address, wanted, ...inserted] : state === 'live' ? [address, ...inserted] : []) if (at) pages.set(keyOf(at), about);
    if (post.notFound) notFound.set(post.notFound, about);
  }
  return { pages, notFound };
}


// What the content folder holds of the site once a run is written, each file by its path: the hash of
// each the run writes, and of each it keeps though it writes none of it, such as a refused post's,
// the one the run before it, `before`, left there, or null where that is not known.
const leavesOf = (result, before) => {
  // A document's contents are read only to be written; its hash says them.
  const hashOf = ({ contents, hash }) => (typeof contents === 'function' ? hash : createHash('sha256').update(contents).digest('hex'));
  const leaves = new Map(result.files.filter(({ path }) => path !== POST_IDS_FILE).map((file) => [file.path, hashOf(file)]));
  for (const path of result.keep) if (!leaves.has(path)) leaves.set(path, before?.leaves.get(path) ?? null);
  return leaves;
};

// The same as one value: two runs that leave the same files there give the same, whichever of them
// they write and which they keep, so that a refused draft whose last good page stays gives the one
// the page was drawn from.
const versionOf = (leaves) => createHash('sha256').update(JSON.stringify([...leaves].sort(([a], [b]) => (a < b ? -1 : 1)))).digest('hex').slice(0, 16);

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
// asks only where the draft's file lies and what it is given.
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
// gives it, or null. `heavy`: the file that keeps which originals took too much to make a master of
// (intake/heavy-originals.js), if any. `warn`: where a run that broke is told of.
//
// A moment is null for now, or a later moment on the timeline, as the intake writes one. `coming`
// is the source file asked for as its post beside it, or null, and `staying` that of the refused
// draft whose last good page stays there, or null: a run of its own, which that draft's pane alone
// is shown (pane()), while a tab, the timeline and every other pane read the drafts as they are.
export function previewRunner({ site: described, source, content, adminHost = null, publicHosts = [], now = () => new Date(), images: imagesOf = imagesFrom, heavy = null, components = null, warn = console.error }) {
  const site = siteDescription(described);
  const drafts = new Map();
  // How many times the drafts have changed, and what was last read, so that a run with nothing
  // new to read reads nothing.
  let changes = 0;
  let input = null;
  // Each moment's last run, by its key, that of each moment with a file asked for, and that of each
  // draft whose last good page stays: what it was made from, the intake's result, its pages, its
  // version and the ledger its next run goes on from.
  const runs = new Map();
  // What the content folder holds: a run's key and version, or null.
  let held = null;
  let images = { key: null, of: () => null };
  // Whether what an earlier program had begun to write as it was killed is gone from the folder.
  let swept = false;
  // The post each pane's page is of, { address, file }, its address as pageKeys() knows it and its
  // source file, by that address and the moment it was given with, since two posts out at different
  // moments may have one address: the post whose own draft was last answered with both, but for one
  // that comes to a page another form has (hasAnother()). A page whose address names its file,
  // `named`, as a coming version's does, needs none of this. The latest used last.
  const inPanes = new Map();
  const paneKey = (address, moment) => `${momentKey(moment)} ${address}`;
  const givenToPane = (file, address, moment, named) => {
    for (const [key, one] of inPanes) if (one.file === file && one.address !== address) inPanes.delete(key);
    if (address === null || named) return;
    inPanes.delete(paneKey(address, moment));
    inPanes.set(paneKey(address, moment), { address, file });
    if (inPanes.size > PANES_KEPT) inPanes.delete(inPanes.keys().next().value);
  };
  // Whether another form has its page at an address and a moment: another post, whose draft is still
  // kept, was last answered with them.
  const hasAnother = (file, address, moment) => {
    const key = paneKey(address, moment);
    const other = inPanes.get(key)?.file ?? file;
    return other !== file && drafts.has(other) && [...inPanes].findLast(([, one]) => one.file === other)[0] === key;
  };
  // Every image the content folder has held since the preview began.
  const shownImages = new Set();
  let queue = Promise.resolve();

  const imagesFor = async (originals, head) => {
    const key = `${head}\n${originals.map(({ path, unsaved: is }) => `${is ? '+' : ''}${path}`).sort().join('\n')}`;
    if (images.key === key) return images.of;
    if (!swept) sweepUnfinished(content);
    swept = true;
    const media = join(content, 'media');
    const masters = new Map(walk(media).map((path) => [relative(media, path), () => readFileSync(path)]));
    // Each master is kept as it is made, so that a preview stopped before its first run is over
    // makes only the rest at its next start.
    images = { key, of: await imagesOf(originals, masters, { atOnce: MASTERS_AT_ONCE, made: (master) => keepMaster(content, master), heavy: heavy === null ? null : heavyOriginals(heavy) }) };
    return images.of;
  };

  // The site's design as the source holds it at `head`, checked, as designIn() of intake/design.js
  // gives it, read once for each commit, since no draft changes it: null where it holds none.
  let design = { head: null, of: null };
  const designFor = async (head) => {
    if (design.head !== head) design = { head, of: await source.design?.() ?? null };
    return design.of;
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

  // The unsaved images the drafts' last good pages show and their forms have no more, those of the
  // form changed last first, as far as LAST_IMAGES goes: the rest are let go, and a page that shows
  // one of them stays no longer. One the form still has is held once, as the draft brought it, since
  // an unsaved image's name is its own and no other's.
  const lastImages = () => {
    let room = LAST_IMAGES;
    const held = [];
    for (const { images: own, lastGood } of [...drafts.values()].filter((draft) => draft.lastGood).sort((a, b) => b.touched - a.touched)) {
      const brought = new Map(own.map((image) => [image.path, image]));
      lastGood.images = lastGood.images.map((image) => brought.get(image.path) ?? image).filter((image) => {
        if (brought.has(image.path)) return true;
        room -= image.contents.length;
        if (room >= 0) held.push(image);
        return room >= 0;
      });
    }
    return held;
  };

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
    // A coming version's draft stands over its file as that was saved when the draft was first
    // read here. Once the file is saved anew, as by the version's going out, which makes it its
    // post and no thing of its own (ADR 0098), or removed, the form it came from is older than the
    // latest save, which it cannot be saved over (ADR 0073), and the draft goes, so that the
    // preview shows what was saved. A draft taken anew stands over the file as it is then.
    const moved = input === null || !input.from.startsWith(`${source.head()}\n`);
    if (moved || [...drafts].some(([path, { base }]) => base === undefined && isComingFolder(path.split('/')[0]))) {
      const files = new Map(saved().map(({ path, contents }) => [path, contents]));
      for (const [path, draft] of drafts) {
        if (!isComingFolder(path.split('/')[0])) continue;
        const standing = files.get(path) ?? null;
        if (draft.base === undefined) draft.base = standing;
        else if (draft.base !== standing) {
          drafts.delete(path);
          changes += 1;
        }
      }
    }
    const from = `${source.head()}\n${changes}`;
    if (from === input?.from) return;
    const inDrafts = new Map([...drafts].map(([path, { contents }]) => [path, contents]));
    const files = [...saved().filter(({ path }) => !inDrafts.has(path)), ...[...inDrafts].map(([path, contents]) => ({ path, contents }))];
    // What a draft names is what its form holds, whatever of its body is stood in for, so that
    // an image or a document named in a block stood in for is at hand all the same, and what it held
    // when it last had a good page, which may stay.
    const naming = [...saved().filter(({ path }) => !inDrafts.has(path)), ...[...drafts].flatMap(([path, { written, lastGood }]) => [written, ...(lastGood ? [lastGood.contents] : [])].map((contents) => ({ path, contents })))];
    const unsaved = [...[...drafts.values()].flatMap(({ images: own }) => own), ...lastImages()].map((image) => ({ ...image, unsaved: true }));
    const named = new Set(unsaved.map(({ path }) => path));
    const originals = [...source.originals().filter(({ path }) => !named.has(path)), ...unsaved];
    input = { from, files, drafts: [...drafts.keys()], images: await imagesFor(namedOriginals(originals, naming), source.head()), documents: await documentsFor(namedDocumentOriginals(naming)), design: await designFor(source.head()) };
  };

  // The run a run goes on from: its own last one, else that with the same file asked for, else its
  // moment's, else now's; and its ledger, or, for the first, the one the content folder holds from
  // before.
  const runBefore = (key, moment, coming) => runs.get(key) ?? runs.get(sceneKey(moment, coming)) ?? runs.get(sceneKey(moment)) ?? runs.get(NOW);
  const ledgerFrom = (before) => {
    if (before) return before.result.ledger;
    const file = join(content, POST_IDS_FILE);
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  };

  // The ledger of a later moment's run without what it remembers of each draft whose last good page
  // stays, but for the draft at `staying`: the post is out at that moment no more, and its page is
  // shown in a run of its own (runAt()), so that it is there as it is now, and holds no address.
  const withoutStaying = (ledger, staying) => {
    const left = [...drafts].filter(([path, { stays }]) => stays && path !== staying).map(([path]) => keyOfPath(path));
    if (ledger === null || left.length === 0) return ledger;
    const now = runs.get(NOW)?.result.ledger.posts ?? {};
    const posts = { ...ledger.posts };
    for (const key of left) {
      delete posts[key];
      if (now[key] !== undefined) posts[key] = now[key];
    }
    return { ...ledger, posts };
  };

  // What each post waits for now, by its source file: its moment, and whether that is assumed, or
  // that nothing known tells it.
  const waitingNow = () => new Map((runs.get(NOW)?.result.posts ?? [])
    .filter(({ state, at, untimed }) => (WAITS.has(state) && at) || untimed)
    .map(({ file, at, assumed = false, untimed = false }) => [file, { at, assumed, untimed }]));

  // Each post's coming versions now, by the post's source file, in their order: { file, title,
  // status, at }, the title the version's own, the status as a page shows a post's, and the moment
  // one waits for, with `assumed` and `untimed` as a post has them, and `heldBy` where its
  // publishing set holds it back (ADR 0084). One that has gone out now is its post, and no coming
  // version of it any more.
  const comingNow = () => {
    const waiting = waitingNow();
    const byPost = new Map();
    for (const version of (runs.get(NOW)?.result.posts ?? []).filter((one) => isVersion(one) && !one.wentOut)) {
      const post = postFileFor(version);
      if (post === null) continue;
      const waits = waiting.get(version.file) ?? {};
      const status = statusOf(version.status, waits.at ?? null, waits.untimed);
      byPost.set(post, [...(byPost.get(post) ?? []), { file: version.file, title: version.title, status, at: status === SCHEDULED ? waits.at ?? null : null, ...(status === SCHEDULED && waits.assumed ? { assumed: true } : {}), ...(status === SCHEDULED && waits.untimed ? { untimed: true } : {}), ...(version.heldBy ? { heldBy: version.heldBy } : {}) }]);
    }
    for (const listed of byPost.values()) listed.sort(inOrder);
    return byPost;
  };

  // Each file a run keeps though it writes none of it, such as a refused post's, { path, contents },
  // as the run before it, `before`, had it, since the folder lets go of it once it has shown
  // another moment. An image stays there as it is (show()).
  const keptIn = (result, before) => {
    if (!before || result.keep.length === 0) return [];
    const written = new Set(result.files.map(({ path }) => path));
    const keep = new Set(result.keep.filter((path) => !written.has(path) && !path.startsWith('media/')));
    return [...new Map([...before.kept, ...before.result.files].filter(({ path }) => keep.has(path)).map((file) => [file.path, file])).values()];
  };

  // The key of the run in which the last good page of the draft at `path` stays (take()), or null
  // where none does.
  const stayingKey = (path) => {
    const { stays = false, lastGood = null } = drafts.get(path) ?? {};
    return stays ? sceneKey(lastGood.moment, lastGood.coming, path) : null;
  };

  // A file whose reading broke is told of once for each fault, whatever number of runs find it.
  const toldOf = new Set();
  const tellOf = (broken) => {
    const said = brokenSaid(broken);
    if (toldOf.has(said)) return;
    toldOf.add(said);
    warn(`The preview: ${said}`);
  };

  // The run at `moment`, with `coming` asked for as its post, and with what the draft at `staying`
  // held at its last good page in the draft's place, made again where what is read has changed
  // since, or, now's, where a moment it waited for has come.
  const runAt = (moment, coming = null, staying = null) => {
    const key = sceneKey(moment, coming, staying);
    const last = runs.get(key);
    const clock = moment === null ? now() : new Date(moment);
    const { from } = input;
    if (last?.from === from && !(moment === null && last.result.next && new Date(last.result.next) <= clock)) {
      if (coming !== null) {
        runs.delete(key);
        runs.set(key, last);
      }
      return last;
    }
    const lastGood = drafts.get(staying)?.lastGood ?? null;
    const files = lastGood === null ? input.files : input.files.map((file) => (file.path === staying ? { path: staying, contents: lastGood.contents } : file));
    const before = runBefore(key, moment, coming);
    const given = { files, site, now: clock, ledger: moment === null ? ledgerFrom(before) : withoutStaying(ledgerFrom(before), staying), images: input.images, documents: input.documents, design: input.design, adminHost, publicHosts, components, assume: now(), coming };
    // Every saved post, as it stands at this moment. Should its check break on one, the preview
    // goes on as it was before it showed them, with the drafts someone looks at alone.
    let result;
    try {
      result = intake({ ...given, preview: input.files.map(({ path }) => path) });
    } catch (error) {
      warn(`The preview could not show every saved post, and shows those published and the drafts being edited: ${error.message}`);
      result = intake({ ...given, preview: input.drafts });
    }
    for (const broken of result.broken) tellOf(broken);
    const leaves = leavesOf(result, before);
    const made = { from, moment, coming, staying, result, version: versionOf(leaves), leaves, kept: keptIn(result, before) };
    runs.delete(key);
    runs.set(key, made);
    if (key === NOW) {
      // Only the moments on the timeline are kept, of the runs with a file asked for, those whose
      // file is still there, and each in which a draft's last good page stays.
      const later = new Set(timelineOf(result).map(({ at }) => at));
      const there = new Set(result.posts.map(({ file }) => file));
      for (const [one, { moment: at, coming: file, staying: draft }] of runs) if (draft !== null ? one !== stayingKey(draft) : (at !== null && !later.has(at)) || (file !== null && !there.has(file))) runs.delete(one);
    }
    if (coming !== null) {
      // The latest used alone, but for the one the content folder holds.
      const asked = [...runs].filter(([one, { coming: file, staying: draft }]) => file !== null && draft === null && one !== held?.key).map(([one]) => one);
      for (const one of asked.slice(0, Math.max(0, asked.length - ASKED_KEPT))) runs.delete(one);
    }
    return made;
  };

  const pagesAt = (key) => {
    const made = runs.get(key);
    if (!made) return null;
    made.pages ??= pagesOf(made.result, { waiting: waitingNow(), versions: comingNow() }, site, made.coming);
    return made.pages;
  };

  const prepared = async (moment, coming = null, staying = null) => {
    if (input === null) await gather();
    runAt(null);
    return runAt(moment, coming, staying);
  };

  // What the page of the source file at `path` is shown as, by now's run `now`: { moment, coming,
  // post }, the moment it goes out, null for now, the file asked for as its post there, and its
  // post's source file. A post's own: at its moment, with nothing asked for but where a coming
  // version would be the post then, and its own file is asked for. A coming version's: asked for,
  // at its moment, or its post's where that is later, now for a draft. Null for a file now's run
  // does not hold.
  const sceneOf = (path, now) => {
    const own = now.posts.find(({ file }) => file === path);
    if (!own) return null;
    if (isVersion(own)) {
      const post = postFileFor(own);
      const moments = [waitedFor(own), waitedFor(now.posts.find(({ file }) => file === post))].filter(Boolean).sort();
      return { moment: moments.at(-1) ?? null, coming: path, post };
    }
    const moment = waitedFor(own);
    const replaced = (moment === null ? now : runAt(moment).result).posts.some((one) => isVersion(one) && one.state === 'live' && postFileFor(one) === path);
    return { moment, coming: replaced ? path : null, post: path };
  };

  const inTurn = (work) => {
    const turn = queue.then(work);
    queue = turn.catch(() => {});
    return turn;
  };

  // A post or a coming version as the timeline names it: by its title and its source file, a
  // coming version by its post's title, with `versionOf`, the post's ID.
  const namedIn = (result) => {
    const titles = new Map(result.posts.filter((one) => !isVersion(one)).map(({ file, title }) => [file, title]));
    return ({ title, file, versionOf }) => (versionOf === undefined ? { title, file } : { title: titles.get(postFileFor({ file, versionOf })) ?? title, file, versionOf });
  };

  // The later moments at which something goes out, from now's run, each with what goes out then:
  // the posts and the coming versions, and the rows of each dataset, where any do.
  function timelineOf(result) {
    const named = namedIn(result);
    const waiting = result.posts.filter(({ state, at }) => WAITS.has(state) && at);
    const rows = (result.datasets ?? []).flatMap(({ name, label, waiting: moments }) => moments.map(({ at, rows: count }) => ({ at, name, label, rows: count })));
    const moments = [...new Set([...waiting.map(({ at }) => at), ...rows.map(({ at }) => at)])].sort();
    return moments.map((at) => {
      const datasets = rows.filter((one) => one.at === at).map(({ name, label, rows: count }) => ({ name, label, rows: count }));
      return { at, posts: waiting.filter((post) => post.at === at).map((post) => ({ ...named(post), ...(post.assumed ? { assumed: true } : {}) })), ...(datasets.length > 0 ? { datasets } : {}) };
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
    // of it go out, `datasets`, left out where none do. A scheduled coming version is among the
    // posts of its moment, by its post's title and its own source file, with `versionOf`, its
    // post's ID (ADR 0098).
    timeline: () => [{ at: null, posts: [] }, ...(runs.has(NOW) ? timelineOf(runs.get(NOW).result) : [])],

    // The posts that wait for triggers nothing known tells the moment of, which are not on the
    // timeline: each by its title and its source file, with its triggers in their rows, each ticked
    // where it has happened (ADR 0076). A coming version that waits so stands among them, by its
    // post's title, with `versionOf`.
    waiting() {
      const result = runs.get(NOW)?.result;
      if (!result) return [];
      const named = namedIn(result);
      return result.posts.filter(({ untimed }) => untimed).map((post) => ({ ...named(post), triggers: post.triggers }));
    },

    // The moment on the timeline that a moment asked for stands at: the last at or before it, now
    // for one passed, or for anything that is not a moment.
    moment(asked) {
      const time = typeof asked === 'string' ? Date.parse(asked) : Number.NaN;
      if (Number.isNaN(time) || time <= now().getTime() || !runs.has(NOW)) return null;
      let chosen = null;
      for (const { at } of timelineOf(runs.get(NOW).result)) if (Date.parse(at) <= time) chosen = at;
      return chosen;
    },

    // The source file asked for as its post, by its path without `.md`, as an address names it
    // (VERSION_PARAMETER): the file, where it is a post's or a coming version's that now's run
    // holds, and null for anything else.
    coming(asked) {
      if (typeof asked !== 'string' || !runs.has(NOW)) return null;
      const file = `${asked}.md`;
      return runs.get(NOW).result.posts.some((post) => post.file === file) ? file : null;
    },

    // The run at `moment`, with `coming` asked for as its post and the last good page of `staying`,
    // brought up to what is read, without writing it, and its version: what the content folder
    // holds while it shows that.
    prepare: (moment, coming = null, staying = null) => inTurn(async () => (await prepared(moment, coming, staying)).version),

    // The last version made of the same, or null.
    version: (moment, coming = null, staying = null) => runs.get(sceneKey(moment, coming, staying))?.version ?? null,

    // Whether the content folder holds the last version made of the same.
    shows: (moment, coming = null, staying = null) => held !== null && held.key === sceneKey(moment, coming, staying) && held.version === runs.get(held.key)?.version,

    // The content folder made to show the same, from what was last read: { changed }, whether any
    // file a page is built from was written or removed. Every image the folder has held
    // stays as long as the preview runs, whatever moment it shows and whatever names it now: a
    // page that a browser still holds may ask for it, and the dev server, which takes a while
    // to read a change, may still be drawing a page from an entry as it was, which an image gone
    // from under it breaks with an error its overlay shows over the page.
    show: (moment, coming = null, staying = null) => inTurn(async () => {
      const key = sceneKey(moment, coming, staying);
      const { result, version, kept } = await prepared(moment, coming, staying);
      if (held?.version === version) {
        held = { key, version };
        return { changed: false };
      }
      for (const { path } of result.files) if (path.startsWith('media/')) shownImages.add(path);
      const { written, removed } = writeContent(content, site, { ...result, files: [...result.files, ...kept], keep: [...new Set([...result.keep, ...shownImages])] }, { mastersOnDisk: true });
      held = { key, version };
      return { changed: [...written, ...removed].some((path) => path !== POST_IDS_FILE) };
    }),

    // What the page at `path` in the preview is built from at `moment`, with `coming` asked for and
    // the last good page of `staying`, as its last run left it, a list's later pages too: a post,
    // { kind: 'post', file, title, status, at, refusals },
    // its status `published`, `draft` or `scheduled` while its moment `at` has not come now, and
    // each reason it cannot be published, as take() gives them, with `marked`, as take() gives
    // it, where the post's page is of a draft drawn with blocks of its body stood in for, the
    // last good page of a draft that can no longer be drawn so among them; a term, { kind:
    // 'term', file, title, refusals }; or null, for a page built from many posts or from
    // settings, or none. A post that has coming versions has them too, `coming`, in their order,
    // each { file, title, status, at, shown }, the title its own, `shown` where the page is drawn
    // from it, whose draft's marks are then the page's, and whose refusals are where it is asked
    // for and the site refuses it (ADR 0098).
    at: (path, moment = null, coming = null, staying = null) => {
      const pages = pagesAt(sceneKey(moment, coming, staying))?.pages;
      const about = pages ? pageKeys(path).map((key) => pages.get(key)).find(Boolean) ?? null : null;
      const from = about?.kind === 'post' ? about.coming?.find(({ shown }) => shown)?.file ?? about.file : null;
      const marked = from === null ? [] : drafts.get(from)?.marked ?? [];
      return marked.length > 0 ? { ...about, marked } : about;
    },

    // What the page at `path` in a pane's frame is shown at, whose address names `moment`, or null
    // for now, and the file `coming`, or null: { moment, coming, staying }, the moment its post goes
    // out, as the drafts and what is saved now have it, and the file asked for as its post there,
    // or, for a refused draft whose last good page stays, that page's, with the draft's own file,
    // `staying`, null for any other; or null for a page no draft was answered with. The page may
    // still ask at a moment its post has left, since the dev server has
    // it drawn again as soon as the draft is shown, and its publishing set may have moved with
    // another member, of which its pane hears nothing.
    pane: (path, moment, coming = null) => inTurn(async () => {
      const file = coming ?? pageKeys(path).map((address) => inPanes.get(paneKey(address, moment))?.file).find(Boolean) ?? null;
      if (file === null) return null;
      const { result } = await prepared(null);
      const draft = drafts.get(file);
      const scene = draft?.stays ? draft.lastGood : sceneOf(file, result);
      return scene === null ? null : { moment: scene.moment, coming: scene.coming ?? coming, staying: draft?.stays ? file : null };
    }),

    // What the 404 page at `path` is built from at `moment`, a page that nothing else answers: the
    // post an Admin chose for it, in the language whose prefix `path` is below, the main
    // language's below none, as at() gives a post, or null where none serves.
    notFoundAt(path, moment = null, coming = null) {
      const notFound = pagesAt(sceneKey(moment, coming))?.notFound;
      if (!notFound) return null;
      const language = pageLanguage(path, site.languages);
      return notFound.get(language === null || language.main ? NOT_FOUND_FILE : `${NOT_FOUND_FOLDER}/${language.tag}.md`) ?? null;
    },

    // The page of the saved post whose source file is `file`, as what is saved was last read, in
    // the main language's file where the post is not written in the language of `file`: { address,
    // moment, title, refusals }, as take() gives them, `address` the one its page would have where
    // the site cannot publish it, or null where it has none; or null where nothing saved is there.
    // A coming version's file gives its post's page with that version, by the post's title, and
    // null for its address where it names no post that is there (ADR 0098).
    postPage: (file) => inTurn(async () => {
      const now = (await prepared(null)).result;
      const main = site.languages.find((language) => language.main) ?? site.languages[0];
      const parts = file.split('/');
      const inMain = site.languages.length > 1 && parts.length === 3 ? `${parts[0]}/${main.tag}/${parts[2]}` : file;
      const own = [file, inMain].map((one) => now.posts.find((post) => post.file === one)).find(Boolean);
      if (!own) return null;
      const scene = sceneOf(own.file, now);
      const { result } = runAt(scene.moment, scene.coming);
      const at = result.posts.find((post) => post.file === own.file) ?? own;
      const post = result.posts.find((one) => one.file === scene.post) ?? null;
      const refusals = at.state === 'refused' ? result.refusals.filter((one) => one.file === own.file).map((one) => shownRefusal(one)) : [];
      const address = addressIn(result, site, post?.file ?? null) ?? post?.wanted ?? null;
      return { address: shownWith(address, scene.coming), moment: scene.moment, title: post?.title ?? at.title, refusals };
    }),

    // Takes one draft, and gives what its pane shows: { address, refusals, moment, due, marked }, its
    // page's address, the preview's own page of it for a post of a type without an address, or
    // null while it has none, and each reason it cannot be published, by its field
    // or its block, with its name and values, which the pane shows in the interface language, and
    // with what the body check gave of it (shownRefusal()), at
    // `moment`, the one it goes out at, or null, now, where it is out already or has none. A refused
    // draft with no page there has its last good page, at the moment that has, and says the one the
    // post goes out at, `due`.
    //
    // A coming version's draft, by the version's own path, gives its post's page, drawn from the
    // draft: the address names the version as asked for (VERSION_PARAMETER), at the moment the
    // version goes out, now for a draft, and the refusals are the version's; the address is null
    // where it names no post that is there. A post's own draft names the post's own file so where
    // a coming version would be the post at its moment, so that the page is the form's (ADR 0098).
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
        // What reading it threw, where it broke (`broken` of intake()).
        let broke = null;
        const answered = async (shown) => {
          const draft = { ...kept, contents: shown === body ? kept.written : draftFile({ ...fields, body: shown }), remembered, marked: onPage, lastGood: drafts.get(path)?.lastGood ?? null, stays: drafts.get(path)?.stays ?? false };
          drafts.set(path, draft);
          changes += 1;
          await gather({ asRead: read });
          read = true;
          const scene = sceneOf(path, runAt(null).result) ?? { moment: null, coming: null, post: path };
          const { result } = runAt(scene.moment, scene.coming);
          broke = result.broken.find(({ file }) => file === path)?.error ?? null;
          const refusals = result.refusals.filter(({ file }) => file === path).map((one) => shownRefusal(one, first));
          // A coming version whose post is not there has no page, as postPage() says of a saved
          // one, whatever address the ledger remembers of a post that is gone.
          const runOf = ({ moment, coming, staying = null }) => runAt(moment, coming, staying).result;
          const postIn = (one) => runOf(one).posts.find(({ file }) => file === one.post);
          const addressAt = (one) => (one.post === path || postIn(one) ? addressIn(runOf(one), site, one.post) : null);
          let at = scene;
          if (refusals.length === 0) Object.assign(draft, { lastGood: postIn(scene)?.shown ? { ...scene, contents: draft.contents, images: draft.images } : null, stays: false });
          else {
            // Refused, and with no page at the moment it goes out, such as a scheduled post whose
            // date is cleared on the way to another: its last good page stays, at its own moment,
            // in a run of its own (runAt()), as long as that gives a page.
            const last = draft.lastGood === null || postIn(scene)?.shown ? null : { ...draft.lastGood, staying: path };
            draft.stays = last !== null && Boolean(postIn(last)?.shown);
            if (draft.stays) at = last;
          }
          const address = addressAt(at);
          const own = address === null || at.post !== path ? null : pageKeys(address)[0];
          // A page another form has already is the other form's by its address, so this one's names
          // its own file, asked for as its post there, and so does its last good page from then on.
          if (own !== null && at.coming === null && hasAnother(path, own, at.moment)) {
            at = { ...at, coming: path };
            if (draft.lastGood !== null) draft.lastGood.coming = path;
          }
          givenToPane(path, own, at.moment, at.coming !== null);
          return { address: shownWith(address, at.coming), refusals, moment: at.moment, ...(draft.stays ? { due: scene.moment } : {}) };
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
            if (broke !== null) throw broke;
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
// the site's folder. `prepared`: settles once the site's code is in `folder`, with its packages
// installed, from where its description is read again, and its check of what its components hold,
// which may import a package, as the builder reads them, and the runs begin. The rest as
// previewRunner() takes it. Until then a draft's problem is answered by `described`, take(),
// refresh() and postPage() wait, at() and notFoundAt() know no page, and coming() no file.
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
    prepare: async (moment, coming, staying) => (await ready).prepare(moment, coming, staying),
    show: async (moment, coming, staying) => (await ready).show(moment, coming, staying),
    timeline: () => (runner === null ? [{ at: null, posts: [] }] : runner.timeline()),
    waiting: () => (runner === null ? [] : runner.waiting()),
    moment: (asked) => (runner === null ? null : runner.moment(asked)),
    coming: (asked) => (runner === null ? null : runner.coming(asked)),
    version: (moment, coming, staying) => (runner === null ? null : runner.version(moment, coming, staying)),
    shows: (moment, coming, staying) => (runner === null ? false : runner.shows(moment, coming, staying)),
    at: (path, moment, coming, staying) => (runner === null ? null : runner.at(path, moment, coming, staying)),
    notFoundAt: (path, moment, coming) => (runner === null ? null : runner.notFoundAt(path, moment, coming)),
    pane: async (path, moment, coming) => (await ready).pane(path, moment, coming),
    postPage: async (file) => (await ready).postPage(file),
  };
}
