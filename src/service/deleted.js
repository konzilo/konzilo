// The deleted posts, terms and library entries (ADR 0077): each source file of one that a
// save removed, and that the source repository's history still holds. Deleting is a save like any
// other, so the history keeps all an entry held until it is purged, and nothing is stored beside
// it: what has been purged from the history is in no list.
//
// A coming version (ADR 0098) whose file the version writer removed because it went out, into its
// post's own file or before the one that did, was never deleted, and is in no list. The save's
// message says what became of each file, and is believed only of a commit Forgejo recorded the
// version writer's push of, since anyone may write its words. One an editor deleted is listed,
// and so is one the version writer removed because its post was deleted, each named by its post.
//
// The history is learned from the branch, commit by commit, with the files each changed, and kept
// in memory alone, as who pushed each commit is (revisions.js): a file absent from the branch now
// was removed by the newest commit that changed it. After the first walk only the commits after the
// last one learned are asked for; a branch whose history was written anew, as by a purge, is
// learned again from its start.

import { branchHead, commitsFrom, filesAt } from '../forgejo.js';
import { comingFolder, postFileOf, VERSION_OF } from '../format/coming-version.js';
import { DOCUMENT_LIBRARY_FOLDER, documentEntryFiles } from '../format/documents.js';
import { IMAGE_LIBRARY_FOLDER, mediaOriginal } from '../format/masters.js';
import { textOf } from '../format/post-status.js';
import { savedIn, VERSION_WRITER } from '../format/version-save.js';
import { givenId } from '../intake/chosen-posts.js';
import { postParts } from '../intake/source.js';

// The branch the editor saves to.
export const BRANCH = 'main';

// Whether a source file is a post, a coming version, a term, an image library entry or a document
// library entry of the site `site` describes: { collection, kind } where it is, `kind` one of
// `post`, `version`, `term`, `image` and `document`, else null. A post is `.md` and a term `.json`
// in its collection's folder, a coming version `.md` in the folder beside its type's, which is its
// `collection` (ADR 0098), each on a site in several languages in its language's folder below it,
// and a library entry `.json` in its library's folder, each library in one language.
export function deletableIn(site) {
  const tags = site.languages.length > 1 ? site.languages.map(({ tag }) => tag) : null;
  const folders = [
    ...Object.values(site.types ?? {}).map(({ collection }) => [collection, '.md', tags, 'post']),
    ...Object.values(site.types ?? {}).map(({ collection }) => [comingFolder(collection), '.md', tags, 'version']),
    ...Object.values(site.taxonomies ?? {}).map(({ collection }) => [collection, '.json', tags, 'term']),
    [IMAGE_LIBRARY_FOLDER, '.json', null, 'image'],
    [DOCUMENT_LIBRARY_FOLDER, '.json', null, 'document'],
  ];
  return (path) => {
    const parts = path.split('/');
    const name = parts.at(-1);
    if (name.startsWith('.')) return null;
    for (const [collection, extension, languages, kind] of folders) {
      const placed = languages === null
        ? parts.length === 2 && parts[0] === collection
        : parts.length === 3 && parts[0] === collection && languages.includes(parts[1]);
      if (placed && name.endsWith(extension) && name.length > extension.length) return { collection, kind };
    }
    return null;
  };
}

// The files a library entry names, as paths in the source: an image library entry's original, a
// document library entry's originals and its cover's.
function filesOf(collection, text) {
  try {
    const value = JSON.parse(text);
    if (collection === DOCUMENT_LIBRARY_FOLDER) return documentEntryFiles(value);
    const original = mediaOriginal(value?.src);
    return original === null ? [] : [original];
  } catch {
    return [];
  }
}

// What a post's or a coming version's file says in its frontmatter, or nothing where it cannot be
// read.
const fieldsOf = (text) => {
  if (typeof text !== 'string') return {};
  const { fields, problem } = postParts(text);
  return problem ? {} : fields ?? {};
};

// What the version writer's save `said` (as savedIn() reads its message) did with the coming
// version at `path`: `out`, it went out, into its post's file or before the one that did; `post`,
// its post was gone; or null, where the save says nothing of it.
const becameOf = (said, path) => {
  if (!said) return null;
  if (said.brought.some(({ version }) => version === path) || said.replaced.some(({ version }) => version === path)) return 'out';
  return said.gone.includes(path) ? 'post' : null;
};

// What became of a coming version that keeps it out of every list of the deleted: it went out, or
// reads as gone out while Forgejo has no record of who pushed the save that removed its file.
const HELD_BACK = new Set(['out', 'unknown']);

// `ask(path)`: Forgejo's answer for the source repository, by a credential that reads it, which
// throws where Forgejo answers otherwise. `textAt(path, commit)`: a file as a commit left it, or
// null. `saved(commits)`: the moment and account of each commit's push, { [sha]: { moment,
// account } }, as revisions.js has them.
export function deletions({ ask, textAt, saved }) {
  // Each file's newest change: { commit, parent, date, order }, `order` higher for a newer commit;
  // `saves`, what each commit whose message reads as a save of the version writer's says it did;
  // and `writers`, whether each of those was pushed by the version writer, once Forgejo's record of
  // its push is known.
  let learned = { head: null, changed: new Map(), order: 0, saves: new Map(), writers: new Map() };
  // The files on the branch at the head learned.
  let standing = { head: null, files: null };

  const walk = (head, before) => commitsFrom(ask, head, before, { files: true });

  // One look at the branch at a time, each from where the last left off.
  let learning = Promise.resolve();
  const learn = () => {
    learning = learning.catch(() => {}).then(async () => {
      const head = await branchHead(ask, BRANCH);
      if (head === null || head === learned.head) return;
      let newer = null;
      if (learned.head !== null) {
        try {
          const shown = await walk(head, learned.head);
          if (shown.some(({ parents }) => (parents ?? []).some(({ sha }) => sha === learned.head))) newer = shown;
        } catch {
          // A head the branch no longer leads to.
        }
      }
      const next = newer === null ? { head, changed: new Map(), order: 0, saves: new Map(), writers: new Map() } : { ...learned, head, changed: new Map(learned.changed), saves: new Map(learned.saves) };
      for (const { sha, commit, parents, files } of [...(newer ?? await walk(head, null))].reverse()) {
        next.order += 1;
        const date = commit?.committer?.date ?? commit?.author?.date ?? null;
        const said = savedIn(commit?.message);
        if (said.brought.length + said.replaced.length + said.gone.length > 0) next.saves.set(sha, said);
        for (const { filename } of files ?? []) next.changed.set(filename, { commit: sha, parent: parents?.[0]?.sha ?? null, date, order: next.order });
      }
      learned = next;
    });
    return learning;
  };

  // The paths of the files on the branch at `head`.
  const pathsAt = async (head) => {
    if (standing.head !== head) standing = { head, files: new Set((await filesAt(ask, head)).map(({ path }) => path)) };
    return standing.files;
  };

  // What became of each coming version among `removed`, each { path, commit, date, kind }, whose
  // file the version writer removed: a Map by path of `out` or `post`, as becameOf() says it. A
  // commit that reads as the version writer's save is asked of Forgejo's record of its push, once
  // it has one. Until then one that reads as gone out is `unknown`, and is held back from every
  // list, since Forgejo records a push a moment after it, and of some none at all: it would
  // stand meanwhile as an editor's deletion of what is the post.
  const becameOfEach = async (removed) => {
    const { saves, writers } = learned;
    const told = removed.filter(({ kind, path, commit }) => kind === 'version' && becameOf(saves.get(commit), path) !== null);
    const unknown = [...new Map(told.filter(({ commit }) => !writers.has(commit)).map(({ commit, date }) => [commit, { sha: commit, date }])).values()];
    if (unknown.length > 0) {
      for (const [commit, { account }] of Object.entries(await saved(unknown))) if (account !== null) writers.set(commit, account.login === VERSION_WRITER);
    }
    const known = told.filter(({ commit }) => writers.get(commit) === true).map(({ path, commit }) => [path, becameOf(saves.get(commit), path)]);
    const unsettled = told.filter(({ commit, path }) => !writers.has(commit) && becameOf(saves.get(commit), path) === 'out').map(({ path }) => [path, 'unknown']);
    return new Map([...known, ...unsettled]);
  };

  // The post a deleted coming version names, by its last revision `text`: { id, title, post }, `id`
  // the post's, or null where it names none, `title` the post's as the source stands, or as its
  // last revision had it where the post is deleted too, else null, and `post` whether the post's
  // file, in the coming version's language, is `there`, `deleted`, as the history still holds it,
  // or `gone`. A title is read once while the branch stands at one commit.
  const titles = new Map();
  let titlesAt = null;
  const titleAt = (path, commit) => {
    if (titlesAt !== learned.head) titles.clear();
    titlesAt = learned.head;
    const key = `${commit}:${path}`;
    if (!titles.has(key)) {
      titles.set(key, textAt(path, commit).then((text) => textOf(fieldsOf(text).title), (error) => {
        titles.delete(key);
        throw error;
      }));
    }
    return titles.get(key);
  };
  const postOf = async (path, text, { head, changed, files }) => {
    const id = givenId(fieldsOf(text)[VERSION_OF]);
    if (id === null) return { id, title: null, post: 'gone' };
    const post = postFileOf(path, id);
    if (files.has(post)) return { id, title: await titleAt(post, head), post: 'there' };
    const parent = changed.get(post)?.parent ?? null;
    return parent === null ? { id, title: null, post: 'gone' } : { id, title: await titleAt(post, parent), post: 'deleted' };
  };

  return {
    // The deleted entry at `path`, { path, collection, kind }, as list() would give it, or null.
    async find(path, { deletable }) {
      await learn();
      const { head, changed } = learned;
      const change = changed.get(path);
      const kind = deletable(path);
      if (head === null || !change || change.parent === null || kind === null || (await pathsAt(head)).has(path)) return null;
      if (HELD_BACK.has((await becameOfEach([{ path, ...change, ...kind }])).get(path))) return null;
      return { path, ...kind };
    },

    // A page of the deleted entries, newest deletion first, those of `collection` alone where it is
    // given, by `deletable(path)` as deletableIn() gives it: { deleted, more }, each { path, kind,
    // collection, commit, moment, account, last: { commit, text }, along }, `commit` the deletion's
    // and `last` the revision before it, and `along` the files that went with it and come back
    // with it: a library entry's original, and a document library entry's cover, where the deletion
    // took each too. A coming version has `versionOf`, the post it names, as postOf() gives it, and
    // `withPost`, true, where the version writer removed it since its post was deleted; one that
    // went out is left out, and so is one that reads as gone out while who pushed its removal is
    // not known.
    async list({ page = 1, perPage, collection = null, deletable }) {
      await learn();
      const { head, changed } = learned;
      const files = head === null ? new Set() : await pathsAt(head);
      const found = [];
      for (const [path, change] of changed) {
        if (files.has(path) || change.parent === null) continue;
        const kind = deletable(path);
        if (kind === null || (collection !== null && kind.collection !== collection)) continue;
        found.push({ path, ...kind, ...change });
      }
      const became = await becameOfEach(found);
      const listed = found.filter(({ path }) => !HELD_BACK.has(became.get(path)));
      listed.sort((a, b) => b.order - a.order || (a.path < b.path ? -1 : 1));
      const shown = listed.slice((page - 1) * perPage, page * perPage);
      const pushes = await saved(shown.map(({ commit, date }) => ({ sha: commit, date })));
      const deleted = await Promise.all(shown.map(async ({ path, kind, collection: of, commit, parent }) => {
        const text = await textAt(path, parent);
        const named = (of === IMAGE_LIBRARY_FOLDER || of === DOCUMENT_LIBRARY_FOLDER) && text !== null ? filesOf(of, text) : [];
        const along = named.filter((one) => !files.has(one) && changed.get(one)?.commit === commit);
        const version = kind === 'version' ? { versionOf: await postOf(path, text, { head, changed, files }), ...(became.get(path) === 'post' ? { withPost: true } : {}) } : {};
        return { path, kind, collection: of, commit, ...pushes[commit], last: { commit: parent, text }, along, ...version };
      }));
      return { deleted, more: listed.length > page * perPage };
    },
  };
}
