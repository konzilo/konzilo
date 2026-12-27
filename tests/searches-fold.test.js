// The log of searches without results (ADR 0053): the web server writes a line for each first page
// of a search with words, with the time and the words alone, and the service folds those lines
// into the counts it keeps, in a file of its own, asking the site's index, by the search the route
// runs, whether the words find anything: only those that find nothing are counted. The words are
// trimmed, their runs of spaces made one and lower-cased in the site's language. An entry goes 30
// days after its words were last searched, and once they find something; of more than 5,000 the
// least recently searched go first; and one an Admin or an Editor deletes goes at once. On a site in
// several languages an entry is the words in the language of the search page they were searched
// on, asked of the index in that language alone, as the search page asks.
//
// - The fold, over a log folder, a counts file and the file the builder writes the search in,
//   against a stand-in for Typesense.

import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, describe, test } from 'node:test';

import { ENTRIES_AT_MOST, SEARCHES_KEPT, SEARCHES_LOG, searchesWithoutResults, WORDS_AT_MOST } from '../src/service/searches-without-results.js';

const NOW = 1793361600;
const DAY = 86400;
const TYPESENSE = 'http://typesense:8108';

describe('the log of searches without results', () => {
  const made = [];
  let folder;
  let log;
  let file;
  let search;
  let clock;
  // What the stand-in for Typesense finds, by the words searched, followed by ` in <locale>` where
  // the search is filtered by a language; and what it was asked.
  let index;
  let asked;
  let down;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-searches-fold-${process.pid}-`));
    made.push(folder);
    log = join(folder, 'log');
    mkdirSync(log);
    file = join(folder, 'counts/counts.json');
    search = join(folder, 'search/search.json');
    mkdirSync(join(folder, 'search'));
    writeFileSync(search, JSON.stringify({ collection: 'a-site', key: 'the-scoped-key', index: 'a-site-1' }));
    clock = NOW;
    index = {};
    asked = [];
    down = false;
  });

  after(() => {
    for (const one of made) rmSync(one, { recursive: true, force: true });
  });

  const typesense = async (url, { headers }) => {
    asked.push({ url, key: headers['x-typesense-api-key'] });
    if (down) throw new TypeError('fetch failed');
    const { pathname, searchParams } = new URL(url);
    assert.equal(pathname, '/collections/a-site/documents/search');
    const filter = searchParams.get('filter_by');
    const by = filter === '' ? '' : ` in ${/^language:=(\S+)$/.exec(filter)[1]}`;
    return { ok: true, status: 200, json: async () => ({ found: index[`${searchParams.get('q')}${by}`] ?? 0, hits: [] }) };
  };
  const keeper = (language = 'en_GB', languages = [language]) => searchesWithoutResults({ log, counts: file, search, typesense: TYPESENSE, language: () => language, languages: () => languages, now: () => clock, get: typesense });
  // A line as the web server writes it, its time in seconds with a fraction, and the language of the
  // search page's filter, empty where it has none.
  const searched = (q, at = clock, language = '') => appendFileSync(join(log, SEARCHES_LOG), `${JSON.stringify({ ts: at + 0.25, q, language })}\n`);
  const counts = () => JSON.parse(readFileSync(file, 'utf8')).searches;
  const countsOf = () => Object.fromEntries(Object.entries(counts()).map(([words, { count }]) => [words, count]));

  test('counts the words of each search that finds nothing, with the last time they were searched, and none that find something', async () => {
    index = { lantern: 3 };
    searched('quetzal', NOW - 10);
    searched('quetzal', NOW - 8);
    searched('lantern', NOW - 7);
    searched('heron', NOW - 5);
    await keeper().fold();
    assert.deepEqual(counts(), {
      quetzal: { count: 2, last: NOW - 8 },
      heron: { count: 1, last: NOW - 5 },
    });
    assert.ok(asked.length > 0 && asked.every(({ url, key }) => key === 'the-scoped-key' && url.startsWith(`${TYPESENSE}/collections/a-site/documents/search?`)));
    const query = new URL(asked[0].url).searchParams;
    assert.deepEqual([...query.keys()].sort(), ['filter_by', 'page', 'q']);
    assert.equal(query.get('page'), '1');
    assert.equal(query.get('filter_by'), '');
  });

  test('counts words that differ only in case or spaces as one, lower-cased in the site\'s language', async () => {
    searched('Solar ');
    searched('  solar');
    searched('SOLAR');
    searched('Solar \t  Panel');
    await keeper().fold();
    assert.deepEqual(countsOf(), { solar: 3, 'solar panel': 1 });
    searched('İstanbul');
    await keeper('tr_TR').fold();
    assert.ok(Object.hasOwn(counts(), 'istanbul'), 'a dotted capital I is a dotted small one in Turkish');
  });

  test('counts no search without words, by every post (*), or of words over 100 characters', async () => {
    const longest = 'å'.repeat(WORDS_AT_MOST);
    searched('');
    searched('   ');
    searched('*');
    searched(' * ');
    searched(longest);
    searched(`${longest}b`);
    searched(42);
    appendFileSync(join(log, SEARCHES_LOG), `not json\n${JSON.stringify({ q: 'no time' })}\n`);
    await keeper().fold();
    assert.equal(WORDS_AT_MOST, 100);
    assert.deepEqual(countsOf(), { [longest]: 1 });
  });

  test('asks the index once for words searched many times, and not again for words it found nothing for until the index is made anew', async () => {
    for (let n = 0; n < 5; n++) searched('quetzal');
    await keeper().fold();
    assert.equal(asked.length, 1);
    searched('quetzal');
    await keeper().fold();
    assert.equal(asked.length, 1, 'the same index finds nothing still');
    assert.deepEqual(countsOf(), { quetzal: 6 });
    // A build makes the index anew, after which every entry is asked again, and one whose words
    // now find something goes.
    index = { quetzal: 1 };
    writeFileSync(search, JSON.stringify({ collection: 'a-site', key: 'the-scoped-key', index: 'a-site-2' }));
    await keeper().fold();
    assert.equal(asked.length, 2);
    assert.deepEqual(counts(), {});
  });

  test('lets an entry go 30 days after its words were last searched, and of more than 5,000 the least recently searched first', async () => {
    searched('old', NOW - SEARCHES_KEPT - 1);
    searched('kept', NOW - SEARCHES_KEPT);
    await keeper().fold();
    assert.deepEqual(countsOf(), { kept: 1 });
    assert.equal(SEARCHES_KEPT, 30 * DAY);
    assert.equal(ENTRIES_AT_MOST, 5000);
    const lines = [];
    for (let n = 0; n <= ENTRIES_AT_MOST; n++) lines.push(JSON.stringify({ ts: NOW - ENTRIES_AT_MOST + n, q: `w${n}` }));
    appendFileSync(join(log, SEARCHES_LOG), `${lines.join('\n')}\n`);
    await keeper().fold();
    const left = counts();
    assert.equal(Object.keys(left).length, ENTRIES_AT_MOST);
    assert.ok(!Object.hasOwn(left, 'kept') && !Object.hasOwn(left, 'w0') && Object.hasOwn(left, 'w1') && Object.hasOwn(left, `w${ENTRIES_AT_MOST}`));
  });

  test('counts each line once, across the log\'s rolls', async () => {
    searched('before');
    await keeper().fold();
    searched('rolled');
    renameSync(join(log, SEARCHES_LOG), join(log, 'searches-2026-12-01T12-00-00.000.log'));
    searched('after');
    await keeper().fold();
    await keeper().fold();
    assert.deepEqual(countsOf(), { before: 1, rolled: 1, after: 1 });
  });

  test('keeps the lines for the next fold while the index does not answer, and counts nothing where the site has no search', async () => {
    searched('quetzal');
    down = true;
    await assert.rejects(keeper().fold());
    down = false;
    await keeper().fold();
    assert.deepEqual(countsOf(), { quetzal: 1 });
    writeFileSync(search, JSON.stringify({ collection: 'a-site', key: null, index: null }));
    searched('heron');
    await keeper().fold();
    rmSync(search);
    searched('egret');
    await keeper().fold();
    assert.deepEqual(countsOf(), { quetzal: 1 });
  });

  test('lists the entries, most searched first, and deletes one at once', async () => {
    searched('heron', NOW - 3);
    searched('quetzal', NOW - 2);
    searched('quetzal', NOW - 1);
    searched('egret', NOW);
    const searches = keeper();
    assert.deepEqual(await searches.listed(), [
      { words: 'quetzal', language: null, count: 2, last: new Date((NOW - 1) * 1000).toISOString() },
      { words: 'egret', language: null, count: 1, last: new Date(NOW * 1000).toISOString() },
      { words: 'heron', language: null, count: 1, last: new Date((NOW - 3) * 1000).toISOString() },
    ]);
    assert.equal(await searches.forget('quetzal'), true);
    assert.equal(await searches.forget('quetzal'), false);
    assert.deepEqual((await searches.listed()).map(({ words }) => words), ['egret', 'heron']);
    assert.ok(!readFileSync(file, 'utf8').includes('quetzal'));
    // Searched again, the words are counted anew.
    searched('quetzal');
    assert.deepEqual((await searches.listed()).map(({ words, count }) => [words, count]), [['egret', 1], ['quetzal', 1], ['heron', 1]]);
  });

  test('on a site in one language, counts the words alone, whatever language a hand-made search names', async () => {
    searched('quetzal', NOW, 'en_GB');
    searched('quetzal', NOW, 'xx_YY');
    await keeper().fold();
    assert.deepEqual(countsOf(), { quetzal: 2 });
    assert.equal(new URL(asked[0].url).searchParams.get('filter_by'), '');
  });

  test('on a site in several languages, counts the words in the language of the search page, asking the index in it alone', async () => {
    const several = () => keeper('en_GB', ['en_GB', 'tr_TR']);
    index = { 'solar in en_GB': 2 };
    searched('Solar', NOW - 4, 'en_GB');
    searched('Solar', NOW - 3, 'tr_TR');
    searched('İstanbul', NOW - 2, 'tr_TR');
    searched('İstanbul', NOW - 1, 'en_GB');
    // Not a language of the site, and none: no search page's.
    searched('heron', NOW, 'de_DE');
    searched('heron', NOW);
    const searches = several();
    assert.deepEqual((await searches.listed()).map(({ words, language, count }) => [words, language, count]), [
      ['i̇stanbul', 'en_GB', 1],
      ['istanbul', 'tr_TR', 1],
      ['solar', 'tr_TR', 1],
    ]);
    assert.deepEqual(asked.map(({ url }) => new URL(url).searchParams.get('filter_by')).sort(), ['language:=en_GB', 'language:=en_GB', 'language:=tr_TR', 'language:=tr_TR']);
    // An entry is deleted by its words and its language.
    assert.equal(await searches.forget('solar', 'en_GB'), false);
    assert.equal(await searches.forget('solar', 'tr_TR'), true);
    assert.deepEqual((await searches.listed()).map(({ words, language }) => [words, language]), [['i̇stanbul', 'en_GB'], ['istanbul', 'tr_TR']]);
    // Once the index is made anew, each entry is asked again in its own language.
    index = { 'istanbul in tr_TR': 1 };
    writeFileSync(search, JSON.stringify({ collection: 'a-site', key: 'the-scoped-key', index: 'a-site-2' }));
    assert.deepEqual((await searches.listed()).map(({ words, language }) => [words, language]), [['i̇stanbul', 'en_GB']]);
  });

  test('folds one at a time, however often it is asked meanwhile', async () => {
    for (let n = 0; n < 3; n++) searched('quetzal');
    const searches = keeper();
    await Promise.all([searches.fold(), searches.fold(), searches.listed()]);
    assert.deepEqual(countsOf(), { quetzal: 3 });
  });
});
