// What the service answers of coming versions (ADR 0098): each coming version's publish status
// under its own path, apart from the posts', which the *Publishing* page lists in a part of their
// own, and a post's coming versions, which the post's form lists. A coming version is named by its
// post's title, as the last build read it. One that has gone out is its post, and is told apart
// from them while its file still stands.
//
// Which post a coming version names, whether it dates the post and the moment its file holds are
// read from the source repository as its branch stands, so that one saved a moment ago is listed
// before a build has read it: what a file says is asked once for each version of it, and kept in
// memory alone. How it stands is the publish status of its file (build/status.js), by the last
// build's record, and who saved it last is what the source's history says of its file
// (revisions.js), asked once for each file while the branch stands at one commit. A source with no
// coming version is asked nothing. Where Forgejo cannot give a file, the coming version is told by
// what the last build read of it, and where it cannot tell who saved, with no one named: nothing it
// cannot give takes the rest of the answer with it.

import { comingVersionStatus, wentOutAs } from '../build/status.js';
import { comingFolder, comingOrder, DATE_BY_MOMENT, VERSION_MOMENT, VERSION_OF } from '../format/coming-version.js';
import { momentOf } from '../format/moment.js';
import { placesIn } from '../format/places.js';
import { DRAFT, postHead, SCHEDULED } from '../format/post-status.js';
import { givenId } from '../intake/chosen-posts.js';
import { branchHead } from '../forgejo.js';
import { postParts } from '../intake/source.js';

// The branch the editor saves to.
const BRANCH = 'main';
// Forgejo gives this many files' contents in one answer at most.
const BLOBS_AT_ONCE = 30;

// What a coming version's source file says of it: { title, status, versionOf, moment, dateByMoment },
// `versionOf` the ID of the post it names, or null, `moment` the moment it holds where it is
// scheduled, or null, and `dateByMoment` whether it dates the post by the moment it goes out; or
// { unread: true } where its file cannot be read.
function versionIn(bytes) {
  if (bytes === null) return { unread: true };
  const { fields, problem } = postParts(bytes.toString('utf8'));
  if (problem) return { unread: true };
  const head = postHead(fields);
  return { ...head, versionOf: givenId(fields[VERSION_OF]), moment: head.status === SCHEDULED ? momentOf(fields[VERSION_MOMENT]) : null, dateByMoment: fields[DATE_BY_MOMENT] === true };
}

// Where a coming version stands in the order of a post's (comingOrder()): by the earliest moment
// one of its languages goes out at, and as a draft where each of its languages is one.
const placeOf = ({ id, languages }) => ({ key: id, draft: languages.every(({ draft }) => draft), at: languages.map(({ moment }) => moment).filter(Boolean).sort()[0] ?? null });

// `ask(path)`: Forgejo's answer for the source repository, by a credential that reads it, which
// throws where Forgejo answers otherwise. `tree()`: each file in the source as it stands, with its
// version, { [path]: version }. `site()`: the site description in use, as checked. `record()`: the
// last build's record, or null while no build has finished. `lastSaves(paths)`: the latest save of
// each file, as revisions.js gives them. `warn(words)`: says what could not be read.
export function comingVersions({ ask, tree, site, record, lastSaves, warn = console.error }) {
  // What each coming version's file says, by its version, of the versions the source held last.
  let known = new Map();
  // Who saved each file last, while the branch stands at the commit `head`.
  let saves = { head: null, of: new Map() };

  // What each of `files`, { path, version }, says, a Map by version: asked of Forgejo for the
  // versions not read before, and one it left out of its answer, or could not give, asked for
  // again the next time, and told meanwhile as a file that cannot be read.
  const saidOf = async (files) => {
    const next = new Map(files.filter(({ version }) => known.has(version)).map(({ version }) => [version, known.get(version)]));
    const unknown = [...new Set(files.map(({ version }) => version).filter((version) => !next.has(version)))];
    const missing = new Map();
    for (let at = 0; at < unknown.length; at += BLOBS_AT_ONCE) {
      const some = unknown.slice(at, at + BLOBS_AT_ONCE);
      let blobs = [];
      try {
        blobs = await (await ask(`/git/blobs?shas=${some.join(',')}`)).json();
      } catch (error) {
        warn(`What the coming versions' files say could not be read, so they are told by what the last build read: ${error.message}`);
      }
      const contents = new Map((Array.isArray(blobs) ? blobs : []).filter(Boolean).map(({ sha, content }) => [sha, Buffer.from(content ?? '', 'base64')]));
      for (const version of some) (contents.has(version) ? next : missing).set(version, versionIn(contents.get(version) ?? null));
    }
    known = next;
    return new Map([...next, ...missing]);
  };

  // The latest save of each of `paths` at `head`, a Map by path of { moment, account }, a file whose
  // save could not be told left out. One made so lately that Forgejo may not have recorded its
  // account yet is asked for again the next time.
  const savedAt = async (head, paths) => {
    if (saves.head !== head) saves = { head, of: new Map() };
    const { of } = saves;
    const unknown = paths.filter((path) => !of.has(path));
    const found = new Map(paths.filter((path) => of.has(path)).map((path) => [path, of.get(path)]));
    if (unknown.length === 0) return found;
    try {
      for (const [path, { settled, ...save }] of Object.entries(await lastSaves(unknown))) {
        found.set(path, save);
        if (settled) of.set(path, save);
      }
    } catch (error) {
      warn(`Who saved the coming versions last could not be read: ${error.message}`);
    }
    return found;
  };

  // Each coming version's file of the source as `held` has it, { [path]: version }, in the order
  // of the files, with what its file says, how it stands, and who saved it last; none that has gone
  // out, which is its post.
  const read = async (held) => {
    const described = site();
    if (described === null) return [];
    const placed = placesIn(described);
    const built = record();
    const standing = Object.entries(held)
      .map(([path, version]) => ({ path, version, place: placed(path)?.version ?? null }))
      .filter(({ place }) => place !== null)
      .sort((a, b) => (a.path < b.path ? -1 : 1))
      .map((file) => ({ ...file, status: comingVersionStatus(built, file.path, file.version) }))
      .filter(({ path, status }) => status !== null && wentOutAs(built, path) === null);
    if (standing.length === 0) return [];
    const says = await saidOf(standing);
    let saved = new Map();
    try {
      saved = await savedAt(await branchHead(ask, BRANCH), standing.map(({ path }) => path));
    } catch (error) {
      warn(`Who saved the coming versions last could not be read: ${error.message}`);
    }
    return standing.map(({ path, version, place, status }) => {
      const said = says.get(version);
      const { collection } = described.types[place.type];
      const versionOf = said.unread ? status.versionOf ?? null : said.versionOf;
      // Its post's title, as the last build read the post's file in its language.
      const postFile = versionOf === null ? null : `${collection}/${place.language === null ? '' : `${place.language}/`}${versionOf}.md`;
      const title = built?.posts?.[postFile]?.title ?? said.title ?? status.title ?? place.id;
      return {
        place,
        said,
        // Its own title, as its file holds it, else as the last build read it.
        own: (said.unread ? status.title : said.title) || null,
        entry: { ...status, id: place.id, type: place.type, title, versionOf, dateByMoment: said.dateByMoment === true, saved: saved.get(path) ?? null },
      };
    });
  };

  return {
    // The publish status of each coming version's file, in the order of the files: what
    // comingVersionStatus() gives, with `id`, its own, `type`, `title`, its post's, else its own,
    // `versionOf`, the ID of the post its file names, or null, `dateByMoment`, whether it dates the
    // post by the moment it goes out, and `saved`, { moment, account }, its file's latest save,
    // `account` { login, name } or null where Forgejo has no record of it, or null where the save
    // cannot be told.
    // `held`: the source's files where they are read already, else read here.
    every: async (held) => (await read(held ?? await tree())).map(({ entry }) => entry),

    // The IDs of the posts the coming version `id` names, in each of its languages, as the source
    // stands, none where the source holds no coming version of that ID: what tells whose a coming
    // version is before any build has read it.
    async postsOf(id) {
      const described = site();
      if (described === null) return [];
      const placed = placesIn(described);
      const files = Object.entries(await tree()).filter(([path]) => placed(path)?.version?.id === id).map(([, version]) => version);
      const unread = files.filter((version) => !known.has(version));
      const blobs = unread.length === 0 ? [] : await (await ask(`/git/blobs?shas=${unread.join(',')}`)).json();
      const read = new Map((Array.isArray(blobs) ? blobs : []).filter(Boolean).map(({ sha, content }) => [sha, versionIn(Buffer.from(content ?? '', 'base64'))]));
      return [...new Set(files.map((version) => (known.get(version) ?? read.get(version))?.versionOf ?? null).filter((post) => post !== null))];
    },

    // Each coming version's file of the source as `held` has it that has gone out, in the order of
    // the files: { file, status: 'went-out', post }, `post` the source file of the post it is from
    // the build that took it out, which its form says while its file still stands.
    out(held) {
      const described = site();
      if (described === null) return [];
      const placed = placesIn(described);
      const built = record();
      return Object.keys(held)
        .filter((path) => (placed(path)?.version ?? null) !== null)
        .sort()
        .map((file) => ({ file, status: 'went-out', post: wentOutAs(built, file) }))
        .filter(({ post }) => post !== null);
    },

    // The coming versions of the post `post` of the type whose collection is `collection`, or null
    // where no type has that collection: each { id, collection, languages }, `collection` the one
    // its form is in, and `languages` its files in the order of the site's languages, each as
    // every() gives it, with `language`, its tag, null on a site in one language, and `moment`, the
    // moment it goes out as far as is known, its status's, else its file's where it is scheduled,
    // else null, `draft`, whether its file says it is a draft, as its status says where the file
    // cannot be read, and `ownTitle`, its own title, which tells it from the post's other coming
    // versions, null where it has none. They stand in the order of their moments, by the earliest of each one's
    // languages, then those that are no draft whose moment nothing tells, and drafts last, alike by
    // their IDs.
    async of({ collection, post }) {
      const described = site();
      const [type] = Object.entries(described?.types ?? {}).find(([, one]) => one.collection === collection) ?? [];
      if (type === undefined) return null;
      const tags = described.languages.map(({ tag }) => tag);
      const versions = new Map();
      for (const { place, said, own, entry } of await read(await tree())) {
        if (place.type !== type || entry.versionOf !== post) continue;
        const one = versions.get(place.id) ?? { id: place.id, collection: comingFolder(collection), languages: [] };
        one.languages.push({ ...entry, ownTitle: own, language: place.language, moment: momentOf(entry.at ?? null) ?? said.moment ?? null, draft: said.unread ? entry.status === DRAFT : said.status === DRAFT });
        versions.set(place.id, one);
      }
      const placedOf = new Map([...versions.values()].map((one) => [one.id, placeOf(one)]));
      return [...versions.values()]
        .sort(comingOrder((one) => placedOf.get(one.id)))
        .map((one) => ({ ...one, languages: one.languages.sort((a, b) => tags.indexOf(a.language) - tags.indexOf(b.language)) }));
    },
  };
}
