// What the service reads of the source repository as its branch stands, for the list of titles
// (titles.js) and the document library (documents.js), so that a post saved a moment ago counts:
// the branch's latest commit is asked for each time, and where it has moved the tree is read again,
// and only the files whose version is new. What each file says is kept in memory alone, by its
// version, which never changes under it.

import { branchHead, filesAt } from '../forgejo.js';
import { comingFolder } from '../format/coming-version.js';
import { DOCUMENT_LIBRARY_FOLDER, DOCUMENTS_FOLDER } from '../format/documents.js';
import { DRAFT, POST_STATUSES } from '../format/post-status.js';

// The branch the editor saves to.
const BRANCH = 'main';
// Forgejo gives this many files' contents in one answer at most.
const BLOBS_AT_ONCE = 30;

// A title, a text, of digits alone a number to YAML and still the title; or null.
export const textOf = (value) => (typeof value === 'number' ? String(value) : typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

// What a post's frontmatter says of it to every list: { title, status }, `title` null where it
// gives none, and `status` a draft's where it gives none the site knows.
export const postHead = (fields) => ({ title: textOf(fields.title), status: POST_STATUSES.includes(fields.status) ? fields.status : DRAFT });

// Where a source file stands in `site` (as checked): { post: { id, type, language } }, { version: {
// id, type, language } } for a coming version of a post of the type, in the folder beside the type's
// collection (ADR 0098), { term: { id, taxonomy, language } }, { entry: id } for an entry of the
// document library, or { original: true } for a document's original; `language` its tag on a site
// in several, else null; or null for any other file, its name's leading dot among them. The
// document library has no folder per language.
export function placesIn(site) {
  const several = site.languages.length > 1;
  const tags = site.languages.map(({ tag }) => tag);
  const folders = new Map([
    ...Object.entries(site.types ?? {}).map(([name, type]) => [type.collection, { type: name, extension: '.md' }]),
    ...Object.entries(site.types ?? {}).map(([name, type]) => [comingFolder(type.collection), { type: name, coming: true, extension: '.md' }]),
    ...Object.entries(site.taxonomies ?? {}).map(([name, taxonomy]) => [taxonomy.collection, { taxonomy: name, extension: '.json' }]),
  ]);
  const idOf = (name, extension) => (!name.startsWith('.') && name.endsWith(extension) && name.length > extension.length ? name.slice(0, -extension.length) : null);
  return (path) => {
    const parts = path.split('/');
    const last = parts.at(-1);
    if (parts.length === 2 && parts[0] === DOCUMENT_LIBRARY_FOLDER) {
      const id = idOf(last, '.json');
      return id === null ? null : { entry: id };
    }
    if (parts.length === 2 && parts[0] === DOCUMENTS_FOLDER) return last.startsWith('.') ? null : { original: true };
    const folder = folders.get(parts[0]);
    if (!folder || parts.length !== (several ? 3 : 2) || (several && !tags.includes(parts[1]))) return null;
    const id = idOf(last, folder.extension);
    if (id === null) return null;
    const language = several ? parts[1] : null;
    if (folder.coming) return { version: { id, type: folder.type, language } };
    return folder.type ? { post: { id, type: folder.type, language } } : { term: { id, taxonomy: folder.taxonomy, language } };
  };
}

// `ask(path)`: Forgejo's answer for the source repository, by a credential that reads it, which
// throws where Forgejo answers otherwise. Gives `read({ placed, said, keyOf })`, the files of the
// branch's latest commit that `placed(path)` places, each { path, version, place, said }, in the
// tree's order, one read at a time: `said(bytes, file)` what a file says, asked once for each
// `keyOf(file)`, its version by default, with whatever else changes what it says; `bytes` null
// where Forgejo left the file out of its answer, whose `said` is then asked again the next time.
export function sourceFiles(ask) {
  let known = new Map();
  let standing = { head: null, files: [] };
  let reading = Promise.resolve();

  return ({ placed, said, keyOf = ({ version }) => version }) => {
    reading = reading.catch(() => {}).then(async () => {
      const head = await branchHead(ask, BRANCH);
      if (head === null) throw new Error('Forgejo named no latest commit of the source');
      const files = head === standing.head ? standing.files : await filesAt(ask, head);
      const wanted = files.map((file) => ({ ...file, place: placed(file.path) })).filter(({ place }) => place !== null).map((file) => ({ ...file, key: keyOf(file) }));
      const next = new Map(wanted.filter(({ key }) => known.has(key)).map(({ key }) => [key, known.get(key)]));
      const unknown = [...new Map(wanted.filter(({ key }) => !next.has(key)).map((file) => [file.key, file])).values()];
      const missing = new Map();
      for (let at = 0; at < unknown.length; at += BLOBS_AT_ONCE) {
        const some = unknown.slice(at, at + BLOBS_AT_ONCE);
        const blobs = await (await ask(`/git/blobs?shas=${[...new Set(some.map(({ version }) => version))].join(',')}`)).json();
        const contents = new Map((Array.isArray(blobs) ? blobs : []).filter(Boolean).map(({ sha, content }) => [sha, Buffer.from(content ?? '', 'base64')]));
        for (const file of some) {
          const { key, ...given } = file;
          const bytes = contents.get(file.version) ?? null;
          if (bytes === null) missing.set(key, said(null, given));
          else next.set(key, said(bytes, given));
        }
      }
      known = next;
      standing = { head, files };
      return wanted.map(({ key, ...file }) => ({ ...file, said: next.get(key) ?? missing.get(key) }));
    });
    return reading;
  };
}
