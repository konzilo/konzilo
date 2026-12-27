// What a page calls a taxonomy (src/astro/taxonomy-labels.js, src/design/words.js): the label the site's
// description gives it, and for a built-in one it gives none, the word the components have of their own.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { taxonomyLabels } from '../src/astro/taxonomy-labels.js';
import { CATALOGUES } from '../src/catalogues.js';
import { pageContext } from '../src/design/render/context.js';
import { siteDescription } from '../src/site-description.js';
import { testDesign } from './lib/design.js';

const LANGUAGES = Object.keys(CATALOGUES);
const described = (taxonomies, types = {}) => siteDescription({
  language: 'en_GB', images: { smallestWidth: 1200, displayWidth: 1200 }, types: { article: { collection: 'articles', address: '/{slug}/' }, ...types }, taxonomies,
});
const calledIn = (site, language) => pageContext({ design: testDesign(), title: 'T', language, taxonomies: taxonomyLabels(site, language) }).words.taxonomies;

test('a built-in taxonomy the site gives no label is called by the components\' own word, in each language, whatever the editor calls it', () => {
  const site = described({ category: { address: '/category/{slug}/' } });
  assert.deepEqual(Object.keys(site.taxonomies).sort(), ['authors', 'category', 'topics']);
  for (const language of LANGUAGES) {
    assert.deepEqual(taxonomyLabels(site, language), {}, `${language}: nothing of the editor's words goes to the page`);
    const own = (name) => CATALOGUES[language][`site.components.${name}`];
    assert.deepEqual(calledIn(site, language), { category: own('category'), topics: own('topics'), authors: own('authors') });
  }
});

test('a built-in taxonomy the site gives a label is called by it, by language or in one for all', () => {
  const site = described({ category: { label: { en: 'Section', sv: 'Avdelning' } }, topics: { label: 'Theme' } });
  assert.deepEqual(['en', 'sv'].map((language) => calledIn(site, language)), [
    { category: 'Section', topics: 'Theme', authors: 'Author' }, { category: 'Avdelning', topics: 'Theme', authors: 'Författare' },
  ]);
});

test('a taxonomy of the site\'s own is called by its label, by its terms\' collection too, but where that is another taxonomy\'s name', () => {
  const site = described({
    solution: { label: 'Solution', plural: 'Solutions', collection: 'answers' },
    kind: { label: 'Kind', plural: 'Kinds', collection: 'category' },
  }, { story: { label: 'Story', plural: 'Stories', collection: 'stories', address: '/stories/{slug}/', elements: ['paragraph'], fields: { solutions: { taxonomy: 'solution' }, kinds: { taxonomy: 'kind' } } } });
  assert.deepEqual(calledIn(site, 'en'), { category: 'Category', topics: 'Topic', authors: 'Author', solution: 'Solution', answers: 'Solution', kind: 'Kind' });
});
