// What the document library asks of the service (ADR 0063), with what Sveltia signed in with: each
// entry's title, its file's size and the published and scheduled posts that name it, as the service
// reads them from the source (src/service/documents.js); and what the editor makes of that: what the
// list says of an entry beside its title, and the refusal of a deletion while a post names one.

import { DOCUMENT_LIBRARY_FOLDER } from '../../format/documents.js';
import { languageTag, say } from '../interface-language.js';
import { askSignedIn, fetching } from '../service.js';
import { sizeWords } from './upload.js';

export const DOCUMENTS = '/_konzilo/documents';

// `list()`, each entry as the service gives it, { id, title, size, names }, which throws where
// nobody is signed in or the service answers otherwise.
export function documentsFrom({ credential, ask = fetching() }) {
  return {
    async list() {
      const answer = await askSignedIn(DOCUMENTS, {}, { credential, ask });
      if (answer === null) throw new Error('nobody is signed in');
      if (!answer.ok) throw new Error(`the service answered ${answer.status}`);
      const { documents } = await answer.json();
      if (!Array.isArray(documents)) throw new Error('the service gave no list');
      return documents;
    },
  };
}

const listed = (words) => new Intl.ListFormat(languageTag(), { type: 'conjunction' }).format(words);

// A post as a sentence names it: its title, and that it is scheduled where it is.
const postWords = ({ title, status }) => say(status === 'scheduled' ? 'document.postScheduled' : 'document.postPublished', { title });

// What the list says of an entry beside its title: its file's size, where it is known, and the
// published and scheduled posts that name it, or that none does.
export function aboutWords({ size, names }) {
  const named = names.length === 0 ? say('document.namedByNone') : say('document.namedBy', { posts: listed(names.map(postWords)) });
  return size === null ? named : `${sizeWords(size, languageTag())} · ${named}`;
}

// The marks of the list, by form, `document-library/<ID>`, as the patched list reads them.
export const aboutMarks = (documents) => Object.fromEntries(documents.map((one) => [`${DOCUMENT_LIBRARY_FOLDER}/${one.id}`, aboutWords(one)]));

// Why the entries of `forms`, `document-library/<ID>` each, may not be deleted, in the editor's
// words, or null: a published or scheduled post names one of them. A draft does not stop it.
export function deletionRefusal(documents, forms) {
  const ids = new Set(forms.filter((form) => form.startsWith(`${DOCUMENT_LIBRARY_FOLDER}/`)).map((form) => form.slice(DOCUMENT_LIBRARY_FOLDER.length + 1)));
  const named = documents.filter((one) => ids.has(one.id) && one.names.length > 0);
  if (named.length === 0) return null;
  return named.map(({ title, names }) => say('document.deleteRefused', { title, posts: listed(names.map(postWords)) })).join(' ');
}
