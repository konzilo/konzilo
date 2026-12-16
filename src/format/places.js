// Where a source file stands among a site's posts, coming versions, terms and documents, by its
// path alone, read alike by the service and the live preview.

import { comingFolder } from './coming-version.js';
import { DOCUMENT_LIBRARY_FOLDER, DOCUMENTS_FOLDER } from './documents.js';

// Where a source file stands in `site` (as checked): { post: { id, type, language } }, { version: {
// id, type, language } } for a coming version of a post of the type, in the folder beside the type's
// collection (ADR 0098), { term: { id, taxonomy, language } }, { entry: id } for an entry of the
// document library, or { original: true } for a document's original; `language` its tag on a site
// in several, else null; or null for any other file, its name's leading dot among them. The
// document library has no folder per language.
export function placesIn(site) {
  const languages = site.languages ?? [];
  const several = languages.length > 1;
  const tags = languages.map(({ tag }) => tag);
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
