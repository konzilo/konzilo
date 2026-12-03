// The log of searches without results (ADR 0053), as the service keeps it. The web server writes a
// line to a log of its own for each GET of the route to search that asks for the first page with
// words, not every post (`*`), of at most 100 characters, whatever its type and terms, holding the
// time and the words as the visitor sent them and nothing else, `{"ts":<seconds>,"q":"<words>"}`;
// it rolls the file over to one older file beside it once it is large. The service folds those
// lines into its counts, in a file of its own that no backup or archive holds, every five minutes
// and as the page is opened: each line once, as log-lines.js reads them.
//
// At a fold the words are trimmed, their runs of spaces made one and lower-cased in the site's
// language, so that "Solar" and "solar " are one entry, and each that is not an entry yet is
// searched for in the site's index, by the search the route runs, with the key the builder wrote
// for it, the words alone, on the first page, filtered by nothing: words that find something are
// not counted. Once the builder has made the index anew, every entry is searched for again, and
// one whose words now find something goes. An entry also goes 30 days after its words were last
// searched, and of more than 5,000 the least recently searched go first. Nothing of a visitor is
// ever kept: the counts file holds
//
//   {"searches": {"<words>": {"count": <searches>, "last": <unix time>}}, "log": …, "index": …}
//
// where `log` is where the last fold stopped and `index` the index it searched.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { unreadLines } from './log-lines.js';

/** The web server's log, in the folder it writes it in; a roll leaves the older one beside it. */
export const SEARCHES_LOG = 'searches.log';
const ROLLED = /^searches-.*\.log$/;

/** The file the builder writes beside the route to search, for the service: the search it runs. */
export const SEARCH_FILE = 'search.json';

/** Seconds an entry is kept after its words were last searched. */
export const KEPT = 30 * 86400;

/** The most entries the counts keep. */
export const SEARCHES = 5000;

/** The most characters of words counted. */
export const WORDS_AT_MOST = 100;

// How long the index is waited for, for one search, in milliseconds.
const ANSWERED_WITHIN = 10_000;

/**
 * The words a search counts under, as `language`, the site's locale, writes them in small letters,
 * or null for a search that counts not: one without words, by every post, or of more than 100
 * characters.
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

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// What a file holds: { searches, ...the rest }, its counts without what is no entry.
function readCountsFile(file) {
  let given;
  try {
    given = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return { searches: {} };
  }
  if (!isObject(given)) return { searches: {} };
  const { searches, ...rest } = given;
  const counts = {};
  for (const [words, entry] of Object.entries(isObject(searches) ? searches : {})) {
    if (wordsOf(words) !== words || !isObject(entry)) continue;
    const { count, last } = entry;
    if (Number.isInteger(count) && count >= 1 && Number.isInteger(last)) counts[words] = { count, last };
  }
  return { ...rest, searches: counts };
}

// The counts, and what else `rest` holds, written whole in place of the file's, so that no reader
// ever reads half of them.
function writeCounts(file, searches, rest) {
  mkdirSync(dirname(file), { recursive: true });
  const next = `${file}.konzilo-new`;
  writeFileSync(next, `${JSON.stringify({ ...rest, searches })}\n`, { mode: 0o600 });
  renameSync(next, file);
}

// The counts without the entries last searched over 30 days ago, and the least recent of more
// than 5,000.
function kept(counts, now) {
  const left = Object.entries(counts).filter(([, entry]) => now - entry.last <= KEPT);
  left.sort(([a, x], [b, y]) => x.last - y.last || (a < b ? -1 : a > b ? 1 : 0));
  return Object.fromEntries(left.slice(Math.max(0, left.length - SEARCHES)));
}

// What a line of the log says: { q, at }, the words as the visitor sent them, or null for one that
// says nothing counted.
function lineOf(line) {
  let given;
  try {
    given = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isObject(given) || typeof given.q !== 'string' || typeof given.ts !== 'number' || !Number.isFinite(given.ts)) return null;
  return { q: given.q, at: Math.floor(given.ts) };
}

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
 * site's main language, a locale, or null. `now`: the clock, in seconds. `get`: what reaches
 * Typesense.
 */
export function searchesWithoutResults({ log, counts, search, typesense, language = () => null, now = () => Math.floor(Date.now() / 1000), get = fetch }) {
  // Whether the site's index finds anything by `words`, by the search the route runs. Throws where
  // the index does not answer.
  const finds = async ({ collection, key }, words) => {
    const query = new URLSearchParams({ q: words, page: '1', filter_by: '' });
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
    const { searches, log: position, index: searched, ...rest } = readCountsFile(counts);
    const { lines, position: next } = unreadLines({ folder: log, file: SEARCHES_LOG, rolled: ROLLED }, position);
    const site = searchOf(search);
    const locale = language();
    const newly = new Map();
    if (site !== null) {
      for (const line of lines) {
        const asked = lineOf(line);
        const words = asked && wordsOf(asked.q, locale);
        if (!words) continue;
        const known = newly.get(words) ?? { count: 0, last: 0 };
        newly.set(words, { count: known.count + 1, last: Math.max(known.last, asked.at) });
      }
    }
    const anew = site !== null && site.index !== searched;
    const asking = new Set([...newly.keys()].filter((words) => anew || !Object.hasOwn(searches, words)));
    if (anew) for (const words of Object.keys(searches)) asking.add(words);
    const found = new Set();
    for (const words of asking) if (await finds(site, words)) found.add(words);
    for (const [words, { count, last }] of newly) {
      if (found.has(words)) continue;
      const known = searches[words] ?? { count: 0, last: 0 };
      searches[words] = { count: known.count + count, last: Math.max(known.last, last) };
    }
    for (const words of found) delete searches[words];
    const left = kept(searches, now());
    writeCounts(counts, left, { ...rest, ...(next ? { log: next } : {}), ...(site !== null ? { index: site.index } : searched === undefined ? {} : { index: searched }) });
    return left;
  };

  // One fold at a time: one asked for while another runs waits for it, and then runs.
  let last = Promise.resolve();
  const fold = () => {
    const folding = last.then(foldNow, foldNow);
    last = folding.catch(() => {});
    return folding;
  };

  const shown = (left) => Object.entries(left)
    .sort(([a, x], [b, y]) => y.count - x.count || y.last - x.last || (a < b ? -1 : a > b ? 1 : 0))
    .map(([words, { count, last: at }]) => ({ words, count, last: new Date(at * 1000).toISOString() }));

  return {
    /** Folds what the web server has written since the last fold into the counts. */
    fold,

    /** The entries, after a fold: each { words, count, last }, `last` the moment they were last searched, most searched first. */
    async listed() {
      return shown(await fold());
    },

    /** The entries as they are kept, without a fold, as listed() gives them. */
    held: () => shown(readCountsFile(counts).searches),

    /** Takes an entry out of the counts at once, after a fold where the index answers. Whether there was one. */
    async forget(words) {
      await fold().catch(() => {});
      const forgetting = last.then(() => {
        const { searches, ...rest } = readCountsFile(counts);
        if (typeof words !== 'string' || !Object.hasOwn(searches, words)) return false;
        delete searches[words];
        writeCounts(counts, searches, rest);
        return true;
      });
      last = forgetting.catch(() => {});
      return forgetting;
    },
  };
}
