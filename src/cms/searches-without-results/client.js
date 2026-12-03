// What the *Searches without results* page asks of the service (ADR 0053): the words visitors
// searched the site for without finding anything, as the service counts them, one entry deleted,
// and the entries as CSV. The service asks Forgejo who is asking, so each request carries what Sveltia
// signed in with, and an answer it may not have is no answer. It holds no React.

import { askSignedIn, fetching } from '../service.js';
import { downloadCsvFrom } from '../submissions/client.js';

const SEARCHES_PATH = '/_konzilo/searches-without-results';

// What the service answers, by `read(answer)`, or null where nothing is signed in or the answer
// cannot be told.
async function answered(address, init, { credential, ask, read }) {
  try {
    const answer = await askSignedIn(address, init, { credential, ask });
    return answer === null ? null : await read(answer);
  } catch {
    return null;
  }
}

const searchesOf = async (answer) => {
  if (!answer.ok) return null;
  const { searches, keptDays } = await answer.json();
  return { searches, keptDays };
};

// The entries, most searched first, each { words, language, count, last }, `language` a locale on a
// site in several languages and null on one in one, with the days an entry is kept after its words
// were last searched: { searches, keptDays }, or null.
export const readSearches = ({ credential, ask = fetching() }) => answered(SEARCHES_PATH, { method: 'GET' }, { credential, ask, read: searchesOf });

// An entry deleted by its words and its language, a locale or null: { searches, keptDays }, those
// left, { gone } where there was none to delete, or null.
export const deleteSearch = ({ credential, words, language = null, ask = fetching() }) => answered(`${SEARCHES_PATH}/deleted`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ words, language }),
}, { credential, ask, read: async (answer) => (answer.status === 404 ? { gone: true } : searchesOf(answer)) });

// The entries as CSV, saved as `searches-without-results-<day>.csv`. Whether it was.
export const downloadSearches = (options) => downloadCsvFrom({ ...options, path: `${SEARCHES_PATH}.csv`, named: 'searches-without-results' });
