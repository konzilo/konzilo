// The log of searches without results (ADR 0053), as the service keeps it. The web server writes a
// line to a log of its own for each GET of the route to search that asks for the first page with
// words, not every post (`*`), whatever its type and terms, holding the time, the words as the
// visitor sent them and the language the search is filtered by, the search page's on a site in
// several languages, and nothing else, `{"ts":<seconds>,"q":"<words>","language":"<locale>"}`; it
// rolls the file over to one older file beside it once it is large. The service folds those lines
// into its counts, in a file of its own that no backup or archive holds, every five minutes and as
// the page is opened: each line once, as log-lines.js reads them.
//
// An entry is the words of a search in their language. On a site in several languages that is the
// language of the search page they were searched on, one of the site's; a search in none of them,
// which no search page sends, counts not. On a site in one language it is none, whatever a
// hand-made search names. At a fold the words are trimmed, their runs of spaces made one and
// lower-cased in their language, or the site's, so that "Solar" and "solar " are one entry, and
// each entry that is not one yet is searched for in the site's index, by the search the route runs,
// with the key the builder wrote for it, the words alone, on the first page, filtered by their
// language as the search page filters, or by nothing: words that find something are not counted.
// Once the builder has made the index anew, every entry is searched for again, and one whose words
// now find something goes. Words of more than 100 characters are not counted. An entry goes 30 days
// after its words were last searched, and of more than 5,000 the least recently searched go first.
// Nothing of a visitor is ever kept: the counts file holds (src/counts-file.js)
//
//   {"searches": {"<words>[\t<locale>]": {"count": <searches>, "last": <unix time>}}, "log": …, "index": …}
//
// where `log` is where the last fold stopped and `index` the index it searched; an entry's key is
// its words, and after a tab its language where it has one.

import { readFileSync } from 'node:fs';

import { isObject } from '../checks.js';
import { countsFile, mostFirst } from '../counts-file.js';
import { LOCALE } from '../site-description.js';
import { lineOf, unreadLines } from './log-lines.js';

/** The web server's log, in the folder it writes it in; a roll leaves the older one beside it. */
export const SEARCHES_LOG = 'searches.log';
const ROLLED = /^searches-.*\.log$/;

/** Seconds an entry is kept after its words were last searched. */
export const SEARCHES_KEPT = 30 * 86400;

/** The most entries the counts keep. */
export const ENTRIES_AT_MOST = 5000;

/** The most characters of words counted. */
export const WORDS_AT_MOST = 100;

// How long the index is waited for, for one search, in milliseconds.
const ANSWERED_WITHIN = 10_000;

/**
 * The words a search counts under, as `language`, a locale, writes them in small letters, or null
 * for a search that counts not: one without words, by every post, or of more than 100 characters.
 */
export function wordsOf(given, language = null) {
  if (typeof given !== 'string') return null;
  let words = given.trim().replace(/\s+/gu, ' ');
  try {
    words = words.toLocaleLowerCase(language?.replace('_', '-') ?? undefined);
  } catch {
    words = words.toLowerCase();
  }
  if (words === '' || words === '*' || [...words].length > WORDS_AT_MOST) return null;
  return words;
}

// An entry's key in the counts, by its words and its language, or null for none; the words hold no
// tab, which a run of spaces became one space.
const keyOf = (words, language) => (language === null ? words : `${words}\t${language}`);

// What a key says: { words, language }, or null for a key that is no entry's.
function entryOf(key) {
  const [words, language = null, ...more] = key.split('\t');
  if (more.length > 0 || wordsOf(words) !== words || (language !== null && !LOCALE.test(language))) return null;
  return { words, language };
}

const searchCounts = countsFile({ name: 'searches', extra: (key) => (entryOf(key) === null ? null : {}), keptFor: SEARCHES_KEPT, atMost: ENTRIES_AT_MOST });

// The search the route runs, as the builder wrote it for the service: { collection, key, index },
// or null where the site has no search, or none is indexed yet.
function searchOf(file) {
  let given;
  try {
    given = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
  if (!isObject(given) || typeof given.collection !== 'string' || typeof given.key !== 'string' || given.key === '') return null;
  return { collection: given.collection, key: given.key, index: typeof given.index === 'string' ? given.index : null };
}

/**
 * The log of searches without results. `log`: the folder the web server writes its log in.
 * `counts`: the file the counts are kept in. `search`: the file the builder writes the search the
 * route runs in. `typesense`: Typesense's origin, where the service reaches it. `language()`: the
 * site's main language, a locale, or null. `languages()`: the locales of the site's languages, of
 * which a site in one language has one or none. `now`: the clock, in seconds. `get`: what reaches
 * Typesense.
 */
export function searchesWithoutResults({ log, counts, search, typesense, language = () => null, languages = () => [], now = () => Math.floor(Date.now() / 1000), get = fetch }) {
  // Whether the site's index finds anything by `words` in `language`, by the search the route runs,
  // filtered by the language as the search page filters, or by nothing. Throws where the index
  // does not answer.
  const finds = async ({ collection, key }, { words, language }) => {
    const query = new URLSearchParams({ q: words, page: '1', filter_by: language === null ? '' : `language:=${language}` });
    const answer = await get(`${typesense}/collections/${encodeURIComponent(collection)}/documents/search?${query}`, {
      headers: { 'x-typesense-api-key': key },
      signal: AbortSignal.timeout(ANSWERED_WITHIN),
    });
    if (!answer.ok) throw new Error(`Typesense answered ${answer.status} to a search`);
    const { found } = await answer.json();
    return typeof found === 'number' && found > 0;
  };

  // Folds the lines written since the last fold into the counts, and lets go what is kept no
  // longer. Where the index does not answer, it throws and leaves everything as it was, so that
  // the next fold reads the same lines again.
  const foldNow = async () => {
    const { searches, log: position, index: searched, ...rest } = searchCounts.read(counts);
    const { lines, position: next } = unreadLines({ folder: log, file: SEARCHES_LOG, rolled: ROLLED }, position);
    const site = searchOf(search);
    const main = language();
    const several = languages().length > 1 ? new Set(languages()) : null;
    const newly = new Map();
    if (site !== null) {
      for (const line of lines) {
        const asked = lineOf(line);
        if (asked === null) continue;
        const searchedIn = several === null ? null : several.has(asked.language) ? asked.language : undefined;
        const words = searchedIn !== undefined && wordsOf(asked.q, searchedIn ?? main);
        if (!words) continue;
        const key = keyOf(words, searchedIn);
        const known = newly.get(key) ?? { count: 0, last: 0 };
        newly.set(key, { count: known.count + 1, last: Math.max(known.last, asked.at) });
      }
    }
    const anew = site !== null && site.index !== searched;
    const asking = new Set([...newly.keys()].filter((key) => anew || !Object.hasOwn(searches, key)));
    if (anew) for (const key of Object.keys(searches)) asking.add(key);
    const found = new Set();
    for (const key of asking) if (await finds(site, entryOf(key))) found.add(key);
    for (const [key, { count, last }] of newly) {
      if (found.has(key)) continue;
      const known = searches[key] ?? { count: 0, last: 0 };
      searches[key] = { count: known.count + count, last: Math.max(known.last, last) };
    }
    for (const key of found) delete searches[key];
    const left = searchCounts.kept(searches, now());
    searchCounts.write(counts, left, { ...rest, ...(next ? { log: next } : {}), ...(site !== null ? { index: site.index } : searched === undefined ? {} : { index: searched }) });
    return left;
  };

  // One fold at a time: one asked for while another runs waits for it, and then runs.
  let last = Promise.resolve();
  const fold = () => {
    const folding = last.then(foldNow, foldNow);
    last = folding.catch(() => {});
    return folding;
  };

  const shown = (left) => mostFirst(Object.entries(left))
    .map(([key, { count, last: at }]) => ({ ...entryOf(key), count, last: new Date(at * 1000).toISOString() }));

  return {
    /** Folds what the web server has written since the last fold into the counts. */
    fold,

    /**
     * The entries, after a fold: each { words, language, count, last }, `language` the locale of
     * the search page on a site in several languages and null on one in one, `last` the moment
     * they were last searched, most searched first.
     */
    async listed() {
      return shown(await fold());
    },

    /** The entries as they are kept, without a fold, as listed() gives them. */
    held: () => shown(searchCounts.read(counts).searches),

    /**
     * Takes an entry, its words in `language`, a locale or null, out of the counts at once, after a
     * fold where the index answers. Whether there was one.
     */
    async forget(words, language = null) {
      await fold().catch(() => {});
      const forgetting = last.then(() => {
        const { searches, ...rest } = searchCounts.read(counts);
        if (typeof words !== 'string' || (language !== null && typeof language !== 'string')) return false;
        const key = keyOf(words, language);
        if (entryOf(key) === null || !Object.hasOwn(searches, key)) return false;
        delete searches[key];
        searchCounts.write(counts, searches, rest);
        return true;
      });
      last = forgetting.catch(() => {});
      return forgetting;
    },
  };
}
