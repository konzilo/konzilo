// The ledger, `.post-ids.json` in the content repository, which only the intake writes.
// Per post, by its ID, or `<tag>/<ID>` on a site in several languages: the file it has
// now and the paths it has had; the address the current release shows it at, which stays
// while it is off the site, and those it had while live; its title as published; the
// source file's hash and the published version's; when the intake first took it and when
// its published version last changed; and what its file names, since a refused post's
// kept file holds on to them. Beside the posts: what each scheduled post was seen waiting for,
// its moment or its triggers by their hash, while it is still scheduled for it; the moment each
// post with triggers went out at, while it keeps the same triggers (ADR 0076); the old addresses of terms' pages, the
// addresses each document of the document library is and was live at, and of each of its entries the hash of its file last accepted with the source whose account changed it last, where one did (source-accounts.js), the source hash of each file of an Admin's that was accepted, what the settings last
// chose and the masters they last named, since a refused settings file's kept file holds
// on to them, the content files the site's design is, `files`, with the hash of each source file it
// was last accepted from, `hashes`, and the mark of each design taken, `taken` (design.js), the consent revision with the day it last changed, and per dataset the hashes of its
// source file last accepted and of its content file, the moment its rows last changed and the
// scheduled rows seen waiting (readDatasets() of datasets.js). A post's entry also names,
// as `released`, each automatic old address an Admin removed whose entry in the source's
// redirects.json the intake has taken, while the file lists it (ADR 0036). A post that went out
// with a publishing set names it, as `publishedWith`, { posts, at, own }: the keys of the other
// members, the set's moment, which dates it, and its own moment then, while it is the same; and
// `sets` holds the publishing sets last taken from the source, which stand while the file is
// refused (ADR 0084). `videos`, by a post's key, what its videos' services said of them for its
// source file, { source, videos }, where it has any (videos.js, ADR 0090). `versions`, by a coming
// version's file's path without its extension, what it was seen waiting for and the moment it went
// out, while its file stands (coming-versions.js, ADR 0098); a post written from a coming version
// keeps its own entry, with its own source file's hash, and one the version gave another date than
// it had names that date and the date it had before, as `versionDate`.

import { isObject } from '../checks.js';
import { documentAddress, documentOfName } from '../format/documents.js';
import { isSource, keyOf, sameRemoval } from '../format/redirects.js';
import { versionsLedger } from './coming-versions.js';
import { ownOf } from './run.js';
import { entriesLedger } from './source-accounts.js';
import { slugIn, termLedgerKey } from './terms.js';
import { videosLedger } from './videos.js';

export const emptyLedger = () => ({ posts: {}, awaited: {}, terms: {}, datasets: {}, files: {}, chosen: { legalPages: [], notFound: null, startPage: null }, settingsMedia: [], design: { files: [], hashes: {}, taken: [] }, consent: null });

// A ledger read from a file: only the shape the intake writes is believed. A file written
// by another hand is not assumed to be right, and counts for nothing.
export function normalLedger(given) {
  const empty = emptyLedger();
  if (!isObject(given) || !isObject(given.posts)) return empty;
  return {
    posts: given.posts,
    awaited: isObject(given.awaited) ? given.awaited : empty.awaited,
    ...(isObject(given.released) ? { released: given.released } : {}),
    ...(Array.isArray(given.sets) ? { sets: given.sets.filter((set) => Array.isArray(set) && set.every((id) => typeof id === 'string')) } : {}),
    ...(isObject(given.versions) ? { versions: given.versions } : {}),
    terms: isObject(given.terms) ? given.terms : empty.terms,
    ...(isObject(given.documents) ? { documents: given.documents } : {}),
    ...(isObject(given.entries) ? { entries: given.entries } : {}),
    datasets: isObject(given.datasets) ? given.datasets : empty.datasets,
    files: isObject(given.files) ? given.files : empty.files,
    chosen: isObject(given.chosen) ? { legalPages: given.chosen.legalPages ?? [], notFound: given.chosen.notFound ?? null, startPage: given.chosen.startPage ?? null } : empty.chosen,
    settingsMedia: Array.isArray(given.settingsMedia) ? given.settingsMedia : empty.settingsMedia,
    design: isObject(given.design) && Array.isArray(given.design.files) && isObject(given.design.hashes) ? { ...given.design, taken: Array.isArray(given.design.taken) ? given.design.taken : [] } : empty.design,
    consent: isObject(given.consent) ? given.consent : null,
    ...(isObject(given.videos) ? { videos: given.videos } : {}),
  };
}

// The ledger with the automatic old addresses an Admin removed taken in: `released`, the entries of
// the source's redirects.json, each { post, address, removed }, `post` a post's ID, which is every
// translation's, or its key, and `removed` the moment the Admin removed it, which an entry an
// earlier release wrote lacks. An entry is taken once: the address leaves the addresses the post
// was live at, so that no automatic rule is made of it, and the post's entry names it as
// `released`, by its address alone where it has no `removed`, else as { address, removed }.
// Should the post be live there again, the address is among those it was live at once more, and
// the entry, still taken, counts no more, so that the rule comes back when the post leaves. An
// entry for the same address with another `removed` is a removal of its own, taken in place of the
// one taken before. An entry the file no longer lists is forgotten.
export function withReleased(ledger, released) {
  const posts = { ...ledger.posts };
  const listed = new Map();
  for (const one of released) {
    const { post } = one;
    const wanted = keyOf(one.address);
    for (const [key, entry] of Object.entries(posts)) {
      if (key !== post && (post.includes('/') || key.slice(key.indexOf('/') + 1) !== post)) continue;
      if (!listed.has(key)) listed.set(key, []);
      listed.get(key).push(one);
      const taken = takenOf(entry);
      if (taken.some((record) => sameRemoval(record, one))) continue;
      const others = taken.filter((record) => keyOf(addressOf(record)) !== wanted);
      posts[key] = { ...entry, addresses: (entry.addresses ?? []).filter((address) => typeof address !== 'string' || !isSource(address) || keyOf(address) !== wanted), released: [...others, recordOf(one)].sort(byAddress) };
    }
  }
  for (const [key, entry] of Object.entries(posts)) {
    if (entry.released === undefined) continue;
    posts[key] = withTaken(entry, takenOf(entry).filter((record) => (listed.get(key) ?? []).some((one) => sameRemoval(record, one))));
  }
  return { ...ledger, posts };
}

// A taken entry as the ledger names it: its address, or { address, removed } where it has a moment.
const recordOf = ({ address, removed }) => (removed === undefined ? address : { address, removed });
const addressOf = (record) => (typeof record === 'string' ? record : record.address);
const byAddress = (a, b) => {
  const [first, second] = [a, b].map((record) => `${addressOf(record)} ${record.removed ?? ''}`);
  return first < second ? -1 : first > second ? 1 : 0;
};

// The removed old addresses a post's entry names, those the intake can read.
const takenOf = (entry) => (Array.isArray(entry?.released) ? entry.released.filter((record) => (typeof record === 'string' ? isSource(record) : isObject(record) && isSource(record.address) && typeof record.removed === 'string')) : []);

const withTaken = (entry, taken) => {
  const { released: _released, ...rest } = entry;
  return taken.length === 0 ? rest : { ...rest, released: taken };
};

// The removed old addresses that keep a post's automatic rule away, by their keys: those it has not
// been live at since they were taken.
export function releasedOf(entry) {
  const live = new Set((entry?.addresses ?? []).filter((one) => typeof one === 'string' && isSource(one)).map(keyOf));
  return new Set(takenOf(entry).map((record) => keyOf(addressOf(record))).filter((key) => !live.has(key)));
}

// The removals whose entry counts no more, since the post has been live there again, as the ledger
// names them, which the Redirects page takes out of the source's redirects.json at its next save.
export function lapsedOf(entry) {
  const counting = releasedOf(entry);
  return takenOf(entry).filter((record) => !counting.has(keyOf(addressOf(record))));
}

const sortedKeys = (object) => Object.fromEntries(Object.entries(object).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

const onePerKey = (list) => [...new Set(list)];

function namesOf(written) {
  const names = {};
  const media = [...written.masters.keys()].map((path) => path.slice('media/'.length)).sort();
  if (media.length > 0) names.media = media;
  if (written.termPaths.length > 0) names.terms = written.termPaths;
  if ((written.embeds ?? []).length > 0) names.embeds = [...written.embeds].sort();
  if ((written.documents?.size ?? 0) > 0) names.documents = [...written.documents.keys()].sort();
  return names;
}

// The ledger after this build, from the run's posts, and `datasets`, what it remembers of each
// dataset, by its name, as datasets.js gives it, and `design`, what it remembers of the site's
// design, as design.js does.
export function nextLedger(run, settings, datasets = {}, design = run.ledger.design) {
  const { ledger, source } = run;
  const posts = { ...ledger.posts };
  // A post not in source has left the site, and its entry stays, so that its addresses
  // are known if it comes back.
  for (const [key, entry] of Object.entries(posts)) {
    if (!run.posts.has(key)) posts[key] = { ...entry, path: null, names: {} };
  }
  for (const post of source.posts) {
    const previous = ledger.posts[post.key];
    if (run.refused.has(post.key)) {
      posts[post.key] = previous ?? blank(post, run);
      continue;
    }
    if (post.written) {
      const notFound = Boolean(post.written.notFound);
      const address = notFound ? previous?.address ?? null : post.place.address;
      const addresses = notFound || address === null ? previous?.addresses ?? [] : onePerKey([...(previous?.addresses ?? []), address]);
      const folder = post.tag ? `${post.tag}/` : '';
      const termPaths = post.written.terms.map((key) => run.terms.get(key)).map((term) => `${term.taxonomy.collection}/${folder}${slugIn(term, post.tag)}.json`).sort();
      posts[post.key] = {
        path: post.written.path,
        paths: onePerKey([...(previous?.paths ?? []), post.written.path]),
        address,
        addresses,
        title: post.title,
        // The post's own file's, also while the post is read from its coming version, so that who
        // changed that file last is held to what was last accepted of it.
        source: ownOf(post).hash,
        published: post.written.published,
        taken: post.written.taken,
        modified: post.written.modified,
        names: namesOf({ ...post.written, termPaths }),
        ...(previous?.released ? { released: previous.released } : {}),
        ...(post.setAt ? { publishedWith: { posts: post.publishedWith, at: post.setAt, own: post.ownAt } } : previous?.publishedWith ? { publishedWith: previous.publishedWith } : {}),
        ...versionDateOf(post, previous),
        // A post made from a feed's item, which only the feed reader changes (ADR 0079).
        ...(post.written.fromFeed ? { fromFeed: true } : {}),
        // A post made from a data source, by the source's name, which only its account changes.
        ...(post.written.fromSource ? { fromSource: post.written.fromSource } : {}),
      };
      continue;
    }
    if (previous) posts[post.key] = { ...previous, path: null, names: {} };
    // A member a publishing set holds back is remembered from the build that first took it, which
    // dates one set to published that has no date of its own.
    else if (post.heldBack) posts[post.key] = blank(post, run);
  }
  // An old address gives way: a post that goes live at it takes it, for good.
  const liveAt = new Map();
  for (const post of source.posts) if (post.written && !post.written.notFound && post.place.address) liveAt.set(keyOf(post.place.address), post.key);
  for (const [key, entry] of Object.entries(posts)) {
    const addresses = (entry.addresses ?? []).filter((address) => {
      const holder = liveAt.get(keyOf(address));
      return holder === undefined || holder === key;
    });
    posts[key] = { ...entry, addresses };
  }
  const terms = { ...ledger.terms };
  for (const { term, tag, address } of run.termPages?.values() ?? []) {
    const key = termLedgerKey(term, tag);
    const previous = terms[key];
    terms[key] = { address, addresses: onePerKey([...(previous?.addresses ?? []), address]) };
  }
  const documents = documentsLedger(run);
  const entries = entriesLedger(run);
  const files = { ...ledger.files };
  for (const [path, hash] of source.hashes) {
    const held = run.gated.has(path) || refusedFile(run, path);
    if (!held) files[path] = hash;
  }
  const videos = videosLedger(run);
  const awaited = Object.fromEntries(source.posts.filter((post) => post.awaited).map((post) => [post.key, post.awaited]));
  // A post that went out by its triggers stays out, at the moment they came to hold, for as long
  // as it keeps them, whatever becomes of what released it: one that went out before, and one
  // that goes out now.
  const released = Object.fromEntries(source.posts
    .filter((post) => post.triggers && (post.out || (post.on && !run.refused.has(post.key))))
    .map((post) => [post.key, { triggers: post.triggersKey, at: post.out ?? ownOf(post).dated }]));
  const versions = versionsLedger(run);
  return {
    posts: sortedKeys(posts),
    awaited: sortedKeys(awaited),
    ...(Object.keys(released).length > 0 ? { released: sortedKeys(released) } : {}),
    ...(run.idSets?.length > 0 ? { sets: run.idSets } : {}),
    ...(Object.keys(versions).length > 0 ? { versions } : {}),
    terms: sortedKeys(terms),
    ...(Object.keys(documents).length > 0 ? { documents: sortedKeys(documents) } : {}),
    ...(Object.keys(entries).length > 0 ? { entries: sortedKeys(entries) } : {}),
    ...(Object.keys(datasets).length > 0 ? { datasets: sortedKeys(datasets) } : {}),
    files: sortedKeys(files),
    chosen: settings.refused ? ledger.chosen : run.chosen,
    settingsMedia: settings.refused ? ledger.settingsMedia : [...settings.masters.keys()].sort(),
    ...(design.files.length > 0 || design.taken.length > 0 ? { design } : {}),
    consent: run.consentRecord ?? ledger.consent,
    ...(Object.keys(videos).length > 0 ? { videos } : {}),
  };
}

// The documents, by their entries' IDs, each with the `address` it is live at, null while nothing
// published names it, and the `addresses` it has been live at, from which its old addresses come: a
// document live at a new slug leaves its old address leading to it, and one live nowhere leaves
// every address it had answering that it is gone. A document a refused post names stays live with
// that post's kept file. An address gives way, as a post's does: the document that goes live at it
// takes it.
export function documentsLedger(run) {
  const { ledger, source } = run;
  const documents = { ...(ledger.documents ?? {}) };
  const live = new Map();
  for (const post of source.posts) {
    if (run.refused.has(post.key)) {
      const previous = ledger.posts[post.key];
      if (post.keepsNothing || post.notFound || !previous?.path) continue;
      for (const { slug, type } of (previous.names?.documents ?? []).map(documentOfName).filter(Boolean)) {
        const address = documentAddress(slug, type);
        const [id] = Object.entries(documents).find(([, entry]) => entry.address === address) ?? [];
        if (id !== undefined) live.set(id, address);
      }
      continue;
    }
    for (const document of post.written?.documents?.values() ?? []) live.set(document.id, document.address);
  }
  for (const [id, entry] of Object.entries(documents)) if (!live.has(id)) documents[id] = { address: null, addresses: entry.addresses ?? [] };
  for (const [id, address] of live) documents[id] = { address, addresses: onePerKey([...(documents[id]?.addresses ?? []), address]) };
  const liveAt = new Map([...live].map(([id, address]) => [address, id]));
  for (const [id, entry] of Object.entries(documents)) documents[id] = { ...entry, addresses: entry.addresses.filter((address) => (liveAt.get(address) ?? id) === id) };
  return documents;
}

// What a post's entry keeps of the date a coming version gave it, `versionDate`, { at, before }:
// the date the post has from the version, the version's own or the moment it went out, and the date
// the post had before, by which a trigger of another post still counts its publishing
// (triggers.js). Kept while the post's date stays the one the version gave it, as it does once the
// version's content is the post's own file's.
function versionDateOf(post, previous) {
  const { date } = post.written;
  if (date === undefined) return {};
  if (post.version) return date === post.own.published ? {} : { versionDate: { at: date, before: post.own.published } };
  const kept = previous?.versionDate;
  return kept && kept.at === date ? { versionDate: kept } : {};
}

const refusedFile = (run, path) => run.refusals.some((refusal) => refusal.file === path);

const blank = (post, run) => ({
  path: null,
  paths: [],
  address: null,
  addresses: [],
  title: post.title ?? post.id,
  source: null,
  published: null,
  taken: run.nowText,
  modified: null,
  names: {},
});

// The ledger's file. A start page is named among what the settings chose only where one is,
// so that a site that chooses none keeps the file it had.
export const ledgerFile = (ledger) => {
  const { startPage = null, ...chosen } = ledger.chosen ?? {};
  return `${JSON.stringify({ ...ledger, chosen: startPage === null ? chosen : { ...chosen, startPage } }, null, 2)}\n`;
};
