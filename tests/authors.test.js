// An article's authors, in the order its editor gave them: the intake keeps the order the
// source holds, each author once, while every other terms field stays sorted; and the
// article's structured data names them in that order, each a Person with a stable @id and
// its page's address where the authors have pages, or the publisher where it has none.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { focalPointPosition } from '../src/astro/image-versions.js';
import { headTags } from '../src/astro/search-and-sharing.js';
import { siteDescription } from '../src/site-description.js';
import { run, sourcePost, written } from './lib/intake.js';

const declared = {
  language: 'en_GB',
  images: { smallestWidth: 1, displayWidth: 1 },
  types: {
    article: { collection: 'articles', address: '/{slug}/', elements: ['paragraph'] },
  },
};
const site = siteDescription(declared);

// Two authors, Ada Lind and Ben Holm, and two topics.
const terms = {
  'authors/adaadaadaada.json': { name: 'Ada Lind', slug: 'ada-lind', description: 'Keeps the harbour\'s history.' },
  'authors/benbenbenben.json': { name: 'Ben Holm', slug: 'ben-holm' },
  'topics/harbourharbo.json': { name: 'Harbours', slug: 'harbours' },
  'topics/lanternlante.json': { name: 'Lanterns', slug: 'lanterns' },
};
const article = (fields) => run({ 'articles/111111111111.md': sourcePost({ title: 'Harbour lights', slug: 'harbour-lights', status: 'published', headline: 'Harbour lights', ...fields }, 'Text.'), ...terms }, site);
const fileOf = (result) => written(result)['articles/harbour-lights.md'];

describe('the intake', () => {
  test('writes an article\'s authors in the order the source gives them, each once, and its topics sorted', () => {
    const result = article({ authors: ['benbenbenben', 'adaadaadaada', 'benbenbenben'], topics: ['lanternlante', 'harbourharbo'] });
    assert.deepEqual(result.refusals, []);
    assert.match(fileOf(result), /\nauthors: \["ben-holm","ada-lind"\]\n/);
    assert.match(fileOf(result), /\ntopics: \["harbours","lanterns"\]\n/);
    const other = article({ authors: ['adaadaadaada', 'benbenbenben'], topics: ['harbourharbo', 'lanternlante'] });
    assert.match(fileOf(other), /\nauthors: \["ada-lind","ben-holm"\]\n/);
    assert.match(fileOf(other), /\ntopics: \["harbours","lanterns"\]\n/);
  });
});

// An article as Astro hands a template one, its authors as references, in the order its
// file holds them.
const ORIGIN = 'https://www.example.com';
const PUBLISHER = { '@id': `${ORIGIN}/#publisher` };
const entry = (authors) => ({
  id: 'harbour-lights',
  collection: 'articles',
  body: 'The lantern keeps the harbour.',
  data: { title: 'Harbour lights', date: new Date('2026-10-20T08:00:00Z'), modified: new Date('2026-10-21T09:30:00Z'), headline: 'Why the harbour keeps its lanterns lit', authors: authors.map((id) => ({ collection: 'authors', id })), category: [], topics: [] },
});
// The terms of the authors' collection, by their IDs, as Astro's getEntries() gives them.
const authorEntries = {
  'ada-lind': { id: 'ada-lind', collection: 'authors', data: { name: 'Ada Lind', description: 'Keeps the harbour\'s history.' } },
  'ben-holm': { id: 'ben-holm', collection: 'authors', data: { name: 'Ben Holm' } },
  'en-GB/ben-holm': { id: 'en-GB/ben-holm', collection: 'authors', data: { name: 'Ben Holm' } },
};
const getEntries = async (references) => references.map(({ collection, id }) => (collection === 'authors' ? authorEntries[id] : undefined));

// The head of an article on the site `of`, its type's structured data type `schema`.
const headOf = (authors, of = site, schema = 'Article') => headTags(
  { entry: entry(authors), path: '/harbour-lights/', settings: { title: 'The Quiet Lantern', search: { separator: '–', types: { article: { schema } } } }, site: of, origin: ORIGIN, locale: 'en_GB', languageTag: 'en-GB' },
  { getImage: () => assert.fail('no image to make'), getEntries },
);

// The article node of an article's graph and the nodes it names as its authors, in order,
// on the site `of`.
async function authorsInGraph(authors, of = site, schema = 'Article') {
  const nodes = JSON.parse((await headOf(authors, of, schema)).at(-1).text)['@graph'];
  const article = nodes.find((node) => node['@id'] === `${ORIGIN}/harbour-lights/#article`);
  const named = [article.author].flat().map(({ '@id': id }) => nodes.find((node) => node['@id'] === id));
  return { article, named, nodes };
}

describe('the structured data', () => {
  test('names an article\'s authors as its author, in the order its file holds them, each a Person by a stable @id', async () => {
    const { article, named } = await authorsInGraph(['ben-holm', 'ada-lind']);
    assert.deepEqual(article.author, [{ '@id': `${ORIGIN}/#author-ben-holm` }, { '@id': `${ORIGIN}/#author-ada-lind` }]);
    assert.deepEqual(named, [
      { '@type': 'Person', '@id': `${ORIGIN}/#author-ben-holm`, name: 'Ben Holm' },
      { '@type': 'Person', '@id': `${ORIGIN}/#author-ada-lind`, name: 'Ada Lind' },
    ]);
    assert.deepEqual(article.publisher, PUBLISHER);
  });

  test('gives each author its page\'s address where the authors have pages, by the same @id', async () => {
    const paged = siteDescription({ ...declared, taxonomies: { authors: { address: '/authors/{slug}/' } } });
    const { named } = await authorsInGraph(['ben-holm', 'ada-lind'], paged);
    assert.deepEqual(named, [
      { '@type': 'Person', '@id': `${ORIGIN}/#author-ben-holm`, name: 'Ben Holm', url: `${ORIGIN}/authors/ben-holm/` },
      { '@type': 'Person', '@id': `${ORIGIN}/#author-ada-lind`, name: 'Ada Lind', url: `${ORIGIN}/authors/ada-lind/` },
    ]);
  });

  test('names an author in a language\'s folder by the slug every language shares, without a page, which only the main language\'s terms have', async () => {
    const paged = siteDescription({ ...declared, taxonomies: { authors: { address: '/authors/{slug}/' } } });
    const { named } = await authorsInGraph(['en-GB/ben-holm'], paged);
    assert.deepEqual(named, [{ '@type': 'Person', '@id': `${ORIGIN}/#author-ben-holm`, name: 'Ben Holm' }]);
  });

  test('gives an author with a portrait its image, at its address on the public host, with its size and its alt text', async () => {
    const portrait = { src: 'ada-portrait', alt: 'Ada on the quay', focalPoint: { x: 0.5, y: 0.2 } };
    const asked = [];
    const getImage = async (options) => {
      asked.push(options);
      return { src: `/_astro/${options.src}.webp`, attributes: { width: 800, height: 1000 } };
    };
    const withPortrait = async (references) => references.map(({ id }) => (id === 'ada-lind' ? { ...authorEntries[id], data: { ...authorEntries[id].data, image: portrait } } : authorEntries[id]));
    const tags = await headTags(
      { entry: entry(['ben-holm', 'ada-lind']), path: '/harbour-lights/', settings: { title: 'The Quiet Lantern', search: { separator: '–' } }, site, origin: ORIGIN, locale: 'en_GB', languageTag: 'en-GB' },
      { getImage, getEntries: withPortrait },
    );
    const nodes = JSON.parse(tags.at(-1).text)['@graph'];
    assert.deepEqual(nodes.filter((node) => node['@type'] === 'Person'), [
      { '@type': 'Person', '@id': `${ORIGIN}/#author-ben-holm`, name: 'Ben Holm' },
      { '@type': 'Person', '@id': `${ORIGIN}/#author-ada-lind`, name: 'Ada Lind', image: { '@type': 'ImageObject', url: `${ORIGIN}/_astro/ada-portrait.webp`, contentUrl: `${ORIGIN}/_astro/ada-portrait.webp`, width: 800, height: 1000, caption: 'Ada on the quay' } },
    ]);
    assert.deepEqual(asked, [{ src: 'ada-portrait' }]);
  });

  test('an author\'s page shares the author\'s portrait, cropped around its focal point, and an author without one the default', async () => {
    const paged = siteDescription({ ...declared, taxonomies: { authors: { address: '/authors/{slug}/' } } });
    const asked = [];
    const getImage = async (options) => {
      asked.push(options);
      return { src: `/_astro/${options.src}.jpg`, attributes: { width: 1200, height: 630 } };
    };
    const page = (data) => headTags(
      { entry: { id: 'ada-lind', collection: 'authors', data }, path: '/authors/ada-lind/', settings: { title: 'The Quiet Lantern', search: { separator: '–', image: { src: 'default', alt: 'The lantern' } } }, site: paged, origin: ORIGIN, locale: 'en_GB', languageTag: 'en-GB' },
      { getImage, getEntries },
    );
    const shared = (tags) => tags.filter(({ attributes }) => ['og:image', 'og:image:alt'].includes(attributes?.property)).map(({ attributes }) => attributes.content);
    assert.deepEqual(shared(await page({ name: 'Ada Lind', image: { src: 'ada-portrait', alt: 'Ada on the quay', focalPoint: { x: 0.5, y: 0.2 } } })), [`${ORIGIN}/_astro/ada-portrait.jpg`, 'Ada on the quay']);
    assert.deepEqual(asked[0].position, focalPointPosition({ x: 0.5, y: 0.2 }));
    assert.deepEqual(shared(await page({ name: 'Ada Lind' })), [`${ORIGIN}/_astro/default.jpg`, 'The lantern']);
  });

  // An author's page is a profile page, about the author (ADR 0090): the first page of its list,
  // whose later pages stay collections of pages, kept from search engines; a topic's page is a
  // collection of pages as before.
  test('makes the first page of an author\'s list a ProfilePage about the author, its Person with its biography and portrait, and leaves later pages and a topic\'s page collections of pages', async () => {
    const paged = siteDescription({ ...declared, taxonomies: { authors: { address: '/authors/{slug}/' }, topics: { address: '/topics/{slug}/' } } });
    const getImage = async ({ src }) => ({ src: `/_astro/${src}.webp`, attributes: { width: 800, height: 1000 } });
    const graphOf = async (term, path, page = 1) => JSON.parse((await headTags(
      { entry: term, path, page, settings: { title: 'The Quiet Lantern', search: { separator: '–' } }, site: paged, origin: ORIGIN, locale: 'en_GB', languageTag: 'en-GB' },
      { getImage, getEntries },
    )).at(-1).text)['@graph'];
    const ada = { id: 'ada-lind', collection: 'authors', data: { name: 'Ada Lind', description: 'Keeps the harbour\'s history.', image: { src: 'ada-portrait', alt: 'Ada on the quay' } } };
    const nodes = await graphOf(ada, '/authors/ada-lind/');
    const page = `${ORIGIN}/authors/ada-lind/`;
    const webpage = nodes.find((node) => node['@id'] === `${page}#webpage`);
    assert.equal(webpage['@type'], 'ProfilePage');
    assert.deepEqual(webpage.mainEntity, { '@id': `${ORIGIN}/#author-ada-lind` });
    assert.deepEqual(nodes.filter((node) => node['@type'] === 'Person'), [{
      '@type': 'Person',
      '@id': `${ORIGIN}/#author-ada-lind`,
      name: 'Ada Lind',
      url: page,
      description: 'Keeps the harbour\'s history.',
      image: { '@type': 'ImageObject', url: `${ORIGIN}/_astro/ada-portrait.webp`, contentUrl: `${ORIGIN}/_astro/ada-portrait.webp`, width: 800, height: 1000, caption: 'Ada on the quay' },
    }]);
    const later = await graphOf(ada, '/authors/ada-lind/page/2/', 2);
    const laterPage = later.find((node) => node['@id'].endsWith('#webpage'));
    assert.equal(laterPage['@type'], 'CollectionPage');
    assert.equal(laterPage.mainEntity, undefined);
    assert.equal(later.some((node) => node['@type'] === 'Person'), false);
    const topic = await graphOf({ id: 'harbours', collection: 'topics', data: { name: 'Harbours', description: 'Where boats rest.' } }, '/topics/harbours/');
    assert.deepEqual(topic.find((node) => node['@id'].endsWith('#webpage')), { '@type': 'CollectionPage', '@id': `${ORIGIN}/topics/harbours/#webpage`, url: `${ORIGIN}/topics/harbours/`, name: 'Harbours – The Quiet Lantern', description: 'Where boats rest.', isPartOf: { '@id': `${ORIGIN}/#website` }, inLanguage: 'en-GB' });
    assert.equal(topic.some((node) => node['@type'] === 'Person'), false);
  });

  test('names the publisher as the author of an article without authors', async () => {
    const { article, named } = await authorsInGraph([]);
    assert.deepEqual(article.author, PUBLISHER);
    assert.equal(named[0]['@id'], PUBLISHER['@id']);
  });

  // Whether a post is an article is whether its structured data type is a kind of article, and
  // an article offers only those: a kind of web page given its type is passed over.
  test('keeps an article\'s article node and its authors when its type is given a kind of web page, which an article does not offer, and its og:type', async () => {
    const { article, named, nodes } = await authorsInGraph(['ben-holm'], site, 'WebPage');
    assert.equal(article['@type'], 'Article');
    assert.deepEqual(named, [{ '@type': 'Person', '@id': `${ORIGIN}/#author-ben-holm`, name: 'Ben Holm' }]);
    assert.equal(nodes.find((node) => node['@id'] === `${ORIGIN}/harbour-lights/#webpage`)['@type'], 'WebPage');
    assert.equal((await authorsInGraph(['ben-holm'], site, 'NewsArticle')).article['@type'], 'NewsArticle');
    const tags = Object.fromEntries((await headOf(['ben-holm'], site, 'WebPage')).filter(({ attributes }) => attributes?.property).map(({ attributes }) => [attributes.property, attributes.content]));
    assert.equal(tags['og:type'], 'article');
    assert.equal(tags['article:published_time'], '2026-10-20T08:00:00Z');
  });

  test('gives a type of the site\'s own with a date no article node and og:type website, unless an Admin gives it a kind of article, which makes it one, with the publisher as its author', async () => {
    const own = siteDescription({ ...declared, types: { story: { label: 'Story', plural: 'Stories', collection: 'stories', address: '/stories/{slug}/', elements: ['paragraph'], fields: { date: {}, seo: {} } } } });
    const story = { id: 'night-watch', collection: 'stories', body: 'The keeper watches.', data: { title: 'Night watch', date: new Date('2026-10-02T20:00:00Z') } };
    const head = (types) => headTags(
      { entry: story, path: '/stories/night-watch/', settings: { title: 'The Quiet Lantern', search: { separator: '–', types } }, site: own, origin: ORIGIN, locale: 'en_GB', languageTag: 'en-GB' },
      { getImage: () => assert.fail('no image to make'), getEntries },
    );
    const typed = (tags) => tags.find(({ attributes }) => attributes?.property === 'og:type').attributes.content;
    const graph = (tags) => JSON.parse(tags.at(-1).text)['@graph'];
    const plain = await head({ story: { schema: 'WebPage' } });
    assert.equal(typed(plain), 'website');
    assert.equal(graph(plain).some((node) => node['@id'].endsWith('#article')), false);
    const chosen = await head({ story: { schema: 'BlogPosting' } });
    assert.equal(typed(chosen), 'article');
    assert.deepEqual(graph(chosen).find((node) => node['@id'].endsWith('#article')).author, PUBLISHER);
  });
});
