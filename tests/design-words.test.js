// The words a component and the page's frame write, `src/design/words.js`: the core's in the page's
// language, and the site's own where it gives one.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { siteTexts } from '../src/astro/site-texts.js';
import { componentWords, countText, headerWords } from '../src/design/words.js';

test('the words are the core\'s in the page\'s language, and British English where it writes none in it', () => {
  assert.equal(componentWords({}, 'sv-SE').contents, 'Innehåll');
  assert.equal(componentWords({}, 'sv-SE').recommendedReading, 'Rekommenderad läsning');
  assert.equal(componentWords({}, 'de-DE').contents, 'Contents');
  assert.equal(componentWords().contents, 'Contents');
  assert.deepEqual(componentWords({}, 'sv_SE').taxonomies, { category: 'Kategori', topics: 'Ämne', authors: 'Författare' });
  assert.deepEqual(headerWords({}, 'sv-SE'), {
    skip: 'Hoppa till innehållet', menu: 'Meny', mainMenu: 'Huvudmeny', linkMenu: 'Huvudlänkar', openSearch: 'Sök', closeSearch: 'Stäng sökrutan', language: 'Språk',
    search: 'Sök', searchHeading: 'Sök', searchLabel: 'Sök', languages: 'Språk',
  });
});

test('a site\'s own text goes before the core\'s, from the texts of the page\'s language', () => {
  const { texts } = siteTexts([], { }, {});
  assert.deepEqual(componentWords(texts['']), componentWords());
  const own = { ...texts[''], recommendedReading: 'Read more', languageSwitcher: 'Other languages', search: { ...texts[''].search, title: 'Find', label: 'Find a post' }, components: { ...texts[''].components, seeAlso: 'More' }, frame: { ...texts[''].frame, menu: 'All pages' } };
  assert.equal(componentWords(own).recommendedReading, 'Read more');
  assert.equal(componentWords(own).seeAlso, 'More');
  const { menu, languages, searchHeading, searchLabel, search } = headerWords(own);
  assert.deepEqual({ menu, languages, searchHeading, searchLabel, search }, { menu: 'All pages', languages: 'Other languages', searchHeading: 'Find', searchLabel: 'Find a post', search: 'Search' });
});

test('a filtered list says how many of its posts it shows, in the type\'s own words', () => {
  const type = { label: 'Article', plural: 'Articles' };
  assert.equal(countText(componentWords(), 3, 9, type), 'Showing 3 of 9 articles');
  assert.equal(countText(componentWords(), 9, 9, type), 'Showing 9 articles');
  assert.equal(countText(componentWords(), 1, 1, type), 'Showing 1 article');
  assert.equal(countText(componentWords({}, 'sv-SE'), 3, 9, { label: 'Artikel', plural: 'Artiklar' }), 'Visar 3 av 9 artiklar');
});
