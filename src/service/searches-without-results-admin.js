// What the *Searches without results* page asks of the service in its role for editors (ADR 0053):
// the words visitors searched the site for without finding anything, folded as the page asks, each
// with its language on a site in several, how often and when last, most searched first; the same
// as CSV, the words, their language's tag on a site in several, the count and the last time in
// UTC; and an entry deleted by its words and its language, such as a name a visitor typed. Admins'
// and Editors', who may write: whoever may not, a Reviewer among them, is told nothing.

import { catalogueFor, text } from '../catalogues.js';
import { momentIn } from '../submission-values.js';
import { answerCsv, answerJson, answerMethods, jsonOf } from './answers.js';
import { languageTag } from '../site-description.js';
import { SEARCHES_KEPT } from './searches-without-results.js';
import { BYTE_ORDER_MARK, row, SEPARATORS } from './submissions-csv.js';

export const SEARCHES_PAGE_PATH = '/_konzilo/searches-without-results';
const DELETED = '/deleted';

// The most the words to delete take, as JSON.
const DELETED_LIMIT = 4096;

// The entries as the page shows them, with the days an entry is kept after its words were last
// searched, which the page says.
const answerOf = (searches) => ({ searches, keptDays: SEARCHES_KEPT / 86400 });

// The entries as CSV, a piece at a time: the header row, after the byte-order mark, in the reader's
// interface language, `language`, and then a row for each entry, most searched first, its language
// as a tag (BCP 47) where the entries have one, its last time in UTC, as a spreadsheet takes a
// moment. `separator`: a name of SEPARATORS.
export function* searchesCsv({ searches, separator, language }) {
  const by = SEPARATORS[separator];
  const catalogue = catalogueFor(language);
  const label = (name, values) => text(catalogue, `searchesWithoutResults.${name}`, values);
  const languages = searches.some((entry) => entry.language !== null);
  yield `${BYTE_ORDER_MARK}${row([label('words'), ...(languages ? [label('language')] : []), label('count'), label('last', { timeZone: 'UTC' })], by)}`;
  const moment = momentIn('UTC');
  for (const entry of searches) {
    yield row([entry.words, ...(languages ? [entry.language === null ? '' : languageTag(entry.language)] : []), String(entry.count), moment(entry.last)], by);
  }
}

// The page's answers. `searches`: the log of searches without results, as
// searches-without-results.js gives it, or null where there is none. `mayWrite(credential)`:
// whether Forgejo says the one holding it may write to the source. `warn`: the service's log.
//
// Gives { owns(pathname), answer(incoming, outgoing, pathname, searchParams) }.
export function searchesPage({ searches, mayWrite, warn = console.error }) {
  // The entries after a fold, or as they are kept where the index does not answer, which the next
  // fold counts.
  const listed = async () => {
    try {
      return await searches.listed();
    } catch (error) {
      warn(`The log of searches without results could not be folded: ${error.message}`);
      return searches.held();
    }
  };

  return {
    owns: (pathname) => pathname === SEARCHES_PAGE_PATH || pathname === `${SEARCHES_PAGE_PATH}.csv` || pathname.startsWith(`${SEARCHES_PAGE_PATH}/`),

    async answer(incoming, outgoing, pathname, searchParams) {
      const below = pathname.slice(SEARCHES_PAGE_PATH.length);
      if (!['', '.csv', DELETED].includes(below)) {
        incoming.resume();
        return answerJson(outgoing, 404, {});
      }
      const method = below === DELETED ? 'POST' : 'GET';
      if (incoming.method !== method) return answerMethods(incoming, outgoing, [method]);
      if (!searches) {
        incoming.resume();
        return answerJson(outgoing, 404, {});
      }
      if (!await mayWrite(incoming.headers.authorization)) {
        incoming.resume();
        return answerJson(outgoing, 401, {});
      }
      if (below === DELETED) {
        const given = await jsonOf(incoming, outgoing, DELETED_LIMIT);
        if (given === undefined) return undefined;
        const language = given?.language ?? null;
        if (typeof given?.words !== 'string' || (language !== null && typeof language !== 'string')) return answerJson(outgoing, 400, {});
        if (!await searches.forget(given.words, language)) return answerJson(outgoing, 404, {});
        return answerJson(outgoing, 200, answerOf(searches.held()));
      }
      incoming.resume();
      if (below === '.csv') {
        const separator = searchParams.get('separator');
        if (!Object.hasOwn(SEPARATORS, separator ?? '')) return answerJson(outgoing, 400, {});
        return answerCsv(outgoing, 'searches-without-results', searchesCsv({ searches: await listed(), separator, language: searchParams.get('language') }), warn);
      }
      return answerJson(outgoing, 200, answerOf(await listed()));
    },
  };
}
