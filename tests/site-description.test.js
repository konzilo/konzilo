// The checker names every problem in a site description by its path, whatever
// the description holds: a value of the wrong kind is a problem to report, and
// never a crash that hides the others.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { formIn, SCHEMA_TYPES, siteDescription } from '../src/site-description.js';

for (const language of ['Swedish', 'sv-SE', '', 42, null, ['sv_SE']]) {
  test(`names a language of ${JSON.stringify(language)} as a problem, among the others`, () => {
    assert.throws(() => siteDescription({ language }), (error) => {
      assert.notEqual(error.name, 'ReferenceError', error.message);
      assert.match(error.message, new RegExp(`language: ${JSON.stringify(JSON.stringify(language)).slice(1, -1).replace(/[[\]]/g, '\\$&')} is not a locale`));
      assert.match(error.message, /types/);
      return true;
    });
  });
}

test('takes the domain the consent choice is kept on, in lowercase, never a public suffix or a shared domain, nor a name above one', () => {
  const types = { post: { label: 'Post', plural: 'Posts', collection: 'posts', address: '/{slug}/', elements: ['paragraph'] } };
  const read = (domain) => siteDescription({ language: 'en_GB', types, consent: { domain } }).consent;
  assert.deepEqual(read('example.com'), { departures: [], domain: 'example.com' });
  assert.equal(read('www.example.co.uk').domain, 'www.example.co.uk');
  assert.equal(siteDescription({ language: 'en_GB', types }).consent.domain, null);
  for (const [domain, problem] of [
    ['co.uk', /consent\.domain: co\.uk is a public suffix/],
    ['github.io', /consent\.domain: github\.io is a shared domain/],
    ['amazonaws.com', /consent\.domain: amazonaws\.com takes in s3\.amazonaws\.com, which is a shared domain/],
    ['Example.com', /consent\.domain: "Example\.com" must be a domain name in lowercase/],
    ['https://example.com', /consent\.domain: "https:\/\/example\.com" must be a domain name/],
    ['com', /consent\.domain: "com" must be a domain name/],
    [42, /consent\.domain: 42 must be a domain name/],
  ]) {
    assert.throws(() => read(domain), (error) => problem.test(error.message), JSON.stringify(domain));
  }
});

test('lets the pages show data: images unless security.dataImages is false, and refuses any other value', () => {
  const types = { post: { label: 'Post', plural: 'Posts', collection: 'posts', address: '/{slug}/', elements: ['paragraph'] } };
  const read = (security) => siteDescription({ language: 'en_GB', types, ...(security === undefined ? {} : { security }) }).security.dataImages;
  assert.equal(read(undefined), true);
  assert.equal(read({}), true);
  assert.equal(read({ dataImages: true }), true);
  assert.equal(read({ dataImages: false }), false);
  for (const given of ['false', 'no', 0, null, []]) {
    assert.throws(() => read({ dataImages: given }), /security\.dataImages: must be true or false/, JSON.stringify(given));
  }
});

test('takes the departure that counts without storage before consent with what Global Privacy Control and Do Not Track do, and no other departure with it', () => {
  const types = { post: { label: 'Post', plural: 'Posts', collection: 'posts', address: '/{slug}/', elements: ['paragraph'] } };
  const read = (departures) => siteDescription({ language: 'en_GB', types, consent: { departures } }).consent.departures;
  const departure = (privacySignals) => ({ departure: 'statisticsWithoutStorageBeforeConsent', reason: 'Counted from the first page.', ...(privacySignals === undefined ? {} : { privacySignals }) });
  assert.deepEqual(read([departure('stop')]), [{ departure: 'statisticsWithoutStorageBeforeConsent', reason: 'Counted from the first page.', privacySignals: 'stop' }]);
  assert.equal(read([departure('ignore')])[0].privacySignals, 'ignore');
  for (const given of [undefined, 'yes', true]) {
    assert.throws(() => read([departure(given)]), /consent\.departures\.1\.privacySignals: must say whether Global Privacy Control or Do Not Track stops the counting altogether, "stop", or not, "ignore"/, JSON.stringify(given));
  }
  assert.throws(() => read([{ departure: 'tagManagerBeforeConsent', reason: 'Tags wait.', privacySignals: 'stop' }]), /consent\.departures\.1\.privacySignals: is no part of this departure/);
});

describe('the interface language', () => {
  const types = { post: { label: 'Post', plural: 'Posts', collection: 'posts', address: '/{slug}/', elements: ['paragraph'] } };

  test('is the one the site declares, else its language where the core has a catalogue for it, else British English', () => {
    assert.equal(siteDescription({ language: 'sv_SE', interfaceLanguage: 'en', types }).interfaceLanguage, 'en');
    assert.equal(siteDescription({ language: 'en_GB', interfaceLanguage: 'sv', types }).interfaceLanguage, 'sv');
    assert.equal(siteDescription({ language: 'sv_SE', types }).interfaceLanguage, 'sv');
    assert.equal(siteDescription({ language: 'sv_FI', types }).interfaceLanguage, 'sv');
    assert.equal(siteDescription({ language: 'en_US', types }).interfaceLanguage, 'en');
    assert.equal(siteDescription({ language: 'fi', types }).interfaceLanguage, 'en');
    assert.equal(siteDescription({ types }).interfaceLanguage, 'en');
    assert.equal(siteDescription({ languages: ['sv_SE', 'en_GB'], types }).interfaceLanguage, 'sv');
  });

  for (const given of ['de', 'sv_SE', 'Swedish', '', 3, null]) {
    test(`refuses ${JSON.stringify(given)}, in plain words`, () => {
      assert.throws(
        () => siteDescription({ language: 'sv_SE', interfaceLanguage: given, types }),
        (error) => error.message.includes(`interfaceLanguage: ${JSON.stringify(given)} is not a language Konzilo's interface comes in, which are en (British English) and sv (Swedish)`),
      );
    });
  }
});

describe('a site\'s own label', () => {
  const declared = (label) => ({
    language: 'sv_SE',
    types: {
      story: {
        label,
        plural: { en: 'Articles', sv: 'Artiklar' },
        collection: 'articles',
        address: '/{slug}/',
        elements: ['paragraph'],
        fields: { size: { label: { en: 'Size', sv: 'Storlek' }, type: 'string', control: 'text' }, tags: { taxonomy: 'tag' } },
      },
    },
    taxonomies: { tag: { label: { en: 'Tag', sv: 'Etikett' }, plural: 'Etiketter', collection: 'tags' } },
    presentations: { list: { label: { en: 'List', sv: 'Lista' }, options: { date: { label: { en: 'Date', sv: 'Datum' }, type: 'boolean', control: 'toggle' } } } },
    menus: { main: { label: { en: 'Main menu', sv: 'Huvudmeny' } } },
    settings: { footer: { label: { en: 'Footer', sv: 'Sidfot' }, type: 'string', control: 'text' } },
    components: { 'site-card': { label: { en: 'Card', sv: 'Kort' }, form: 'container', body: 'blocks', attributes: { tone: { type: 'string', label: { en: 'Tone', sv: 'Ton' } } } } },
  });

  test('is one text for every language, or a text by interface language, British English among them', () => {
    const read = siteDescription(declared('Artikel'));
    assert.equal(read.types.story.label, 'Artikel');
    assert.deepEqual(read.types.story.plural, { en: 'Articles', sv: 'Artiklar' });
    assert.deepEqual(read.types.story.fields.find((field) => field.name === 'size').label, { en: 'Size', sv: 'Storlek' });
    assert.deepEqual(read.taxonomies.tag.label, { en: 'Tag', sv: 'Etikett' });
    assert.deepEqual(read.presentations.list.label, { en: 'List', sv: 'Lista' });
    assert.deepEqual(read.presentations.list.options[0].label, { en: 'Date', sv: 'Datum' });
    assert.deepEqual(read.menus.main.label, { en: 'Main menu', sv: 'Huvudmeny' });
    assert.deepEqual(read.settings[0].label, { en: 'Footer', sv: 'Sidfot' });
    assert.deepEqual(read.components['site-card'].label, { en: 'Card', sv: 'Kort' });
    assert.deepEqual(read.components['site-card'].attributes.tone.label, { en: 'Tone', sv: 'Ton' });
    assert.deepEqual(siteDescription(declared({ en: 'Article' })).types.story.label, { en: 'Article' });
  });

  for (const [label, problem] of [
    [{ sv: 'Artikel' }, 'types.story.label: gives no en, the British English a label by language needs'],
    [{ en: 'Article', de: 'Artikel' }, 'types.story.label.de: de is not a language Konzilo\'s interface comes in, which are en (British English) and sv (Swedish)'],
    [{ en: 'Article', sv: ' ' }, 'types.story.label.sv: must be a non-empty string'],
    [{}, 'types.story.label: gives no en, the British English a label by language needs'],
    [42, 'types.story.label: must be a non-empty string, or one by interface language, such as { "en": "Article", "sv": "Artikel" }'],
    [['Article'], 'types.story.label: must be a non-empty string, or one by interface language, such as { "en": "Article", "sv": "Artikel" }'],
  ]) {
    test(`refuses ${JSON.stringify(label)}, naming what is wrong`, () => {
      assert.throws(() => siteDescription(declared(label)), (error) => error.message.includes(problem));
    });
  }

  test('of a component is refused as any other, by its path', () => {
    const given = declared('Artikel');
    given.components['site-card'].label = { sv: 'Kort' };
    given.components['site-card'].attributes.tone.label = { en: 'Tone', fi: 'Sävy' };
    assert.throws(() => siteDescription(given), (error) => error.message.includes('components.site-card.label: gives no en')
      && error.message.includes('components.site-card.attributes.tone.label.fi: fi is not a language Konzilo\'s interface comes in'));
  });
});

describe('the built-in types', () => {
  const site = (types, more = {}) => ({ language: 'en_GB', images: { smallestWidth: 400, displayWidth: 1280 }, types, ...more });
  const article = (more = {}) => ({ collection: 'articles', address: '/{slug}/', elements: ['paragraph'], ...more });
  const refused = (declared, problem) => assert.throws(() => siteDescription(declared), (error) => {
    assert.ok(error.message.includes(problem), `${error.message}\ndoes not say\n${problem}`);
    return true;
  });

  test('give an article named with its address and elements every article part, and the three taxonomies', () => {
    const read = siteDescription(site({ article: article() }));
    const { fields } = read.types.article;
    assert.equal(read.types.article.builtIn, 'article');
    assert.deepEqual(fields.map((field) => field.name), ['date', 'modified', 'image', 'breadcrumb', 'eyebrow', 'headline', 'subheadline', 'standfirst', 'authors', 'category', 'topics', 'teaser', 'seo']);
    assert.deepEqual(fields.filter((field) => field.required).map((field) => field.name), ['headline']);
    assert.deepEqual(fields.filter((field) => field.kind === 'terms').map((field) => [field.name, field.taxonomy.name, field.most]), [['authors', 'authors', null], ['category', 'category', 1], ['topics', 'topics', null]]);
    assert.deepEqual(Object.values(read.taxonomies).map(({ name, builtIn, collection, hierarchical, address, feed }) => ({ name, builtIn, collection, hierarchical, address, feed })), [
      { name: 'authors', builtIn: 'authors', collection: 'authors', hierarchical: false, address: null, feed: null },
      { name: 'category', builtIn: 'category', collection: 'categories', hierarchical: true, address: null, feed: null },
      { name: 'topics', builtIn: 'topics', collection: 'topics', hierarchical: false, address: null, feed: null },
    ]);
  });

  test('give a page and a canvas the date and the last change, the name in breadcrumbs, the teaser and the search and sharing fields, in the article\'s order', () => {
    const read = siteDescription(site({ page: { collection: 'pages', hierarchical: true, address: '/{path}/', elements: ['paragraph'] }, canvas: { collection: 'canvases', address: '/landing/{slug}/', elements: ['paragraph'] } }));
    assert.equal(read.types.page.builtIn, 'page');
    assert.equal(read.types.page.hierarchical, true);
    assert.deepEqual(read.types.page.fields.map((field) => field.name), ['date', 'modified', 'breadcrumb', 'teaser', 'seo']);
    assert.equal(read.types.canvas.builtIn, 'canvas');
    assert.deepEqual(read.types.canvas.fields.map((field) => field.name), ['date', 'modified', 'breadcrumb', 'teaser', 'seo']);
    assert.deepEqual(read.types.page.fields.filter((field) => field.required).map((field) => field.name), [], 'each optional to fill in');
    // A feed lists posts by their date, which a page and a canvas now have.
    const fed = siteDescription(site({ page: { collection: 'pages', address: '/pages/{slug}/', feed: '/pages/feed/', elements: ['paragraph'] }, canvas: { collection: 'canvases', address: '/landing/{slug}/', feed: '/landing/feed/', elements: ['paragraph'] } }));
    assert.deepEqual([fed.types.page.feed, fed.types.canvas.feed], ['/pages/feed/', '/landing/feed/']);
    assert.deepEqual(read.taxonomies, {}, 'the taxonomies come with the article alone');
  });

  test('keep a site\'s own types and taxonomies as its own', () => {
    const read = siteDescription(site({ event: article({ label: 'Event', plural: 'Events', collection: 'events', address: '/events/{slug}/', fields: { date: {}, regions: { taxonomy: 'region' } } }) }, { taxonomies: { region: { label: 'Region', plural: 'Regions', collection: 'regions' } } }));
    assert.equal(read.types.event.builtIn, null);
    assert.equal(read.taxonomies.region.builtIn, null);
    assert.deepEqual(read.types.event.fields.map((field) => field.name), ['date', 'regions']);
  });

  test('take a site\'s own fields, before the search and sharing fields', () => {
    const read = siteDescription(site({
      article: article({ fields: { readingTime: { label: 'Reading time', type: 'integer', control: 'number' }, regions: { taxonomy: 'region' } } }),
      page: { collection: 'pages', address: '/pages/{slug}/', elements: ['paragraph'], fields: { lead: { label: 'Lead', type: 'string', control: 'textarea' } } },
    }, { taxonomies: { region: { label: 'Region', plural: 'Regions', collection: 'regions' } } }));
    assert.deepEqual(read.types.article.fields.map((field) => field.name).slice(-4), ['teaser', 'readingTime', 'regions', 'seo']);
    assert.equal(read.types.article.fields.find((field) => field.name === 'readingTime').kind, 'meta');
    assert.deepEqual(read.types.page.fields.map((field) => field.name), ['date', 'modified', 'breadcrumb', 'teaser', 'lead', 'seo']);
  });

  test('take their labels from the catalogues, and a site\'s own label in place of them', () => {
    const read = siteDescription(site({ article: article(), page: { collection: 'pages', address: '/pages/{slug}/', elements: ['paragraph'] }, canvas: { collection: 'canvases', address: '/landing/{slug}/', elements: ['paragraph'] } }));
    assert.deepEqual([read.types.article.label, read.types.article.plural], [{ en: 'Article', sv: 'Artikel' }, { en: 'Articles', sv: 'Artiklar' }]);
    assert.deepEqual([read.types.page.label, read.types.page.plural], [{ en: 'Page', sv: 'Sida' }, { en: 'Pages', sv: 'Sidor' }]);
    assert.deepEqual([read.types.canvas.label, read.types.canvas.plural], [{ en: 'Canvas', sv: 'Arbetsyta' }, { en: 'Canvases', sv: 'Arbetsytor' }]);
    assert.deepEqual(Object.values(read.taxonomies).map((taxonomy) => [taxonomy.label.en, taxonomy.plural.sv]), [['Author', 'Författare'], ['Category', 'Kategorier'], ['Topic', 'Ämnen']]);
    const own = siteDescription(site({ article: article({ label: 'Magazine', plural: { en: 'Magazines', sv: 'Magasin' } }) }, { taxonomies: { topics: { label: 'Tag', plural: 'Tags' } } }));
    assert.equal(own.types.article.label, 'Magazine');
    assert.deepEqual(own.types.article.plural, { en: 'Magazines', sv: 'Magasin' });
    assert.deepEqual([own.taxonomies.topics.label, own.taxonomies.topics.plural], ['Tag', 'Tags']);
    refused(site({ article: article({ label: { sv: 'Magasin' } }) }), 'types.article.label: gives no en');
  });

  test('let a site give each built-in taxonomy an address and a feed, and nothing of its shape, and leave their names to a site without the article', () => {
    const read = siteDescription(site({ article: article({ feed: '/feed/', fields: {} }) }, { taxonomies: { authors: { address: '/authors/{slug}/' }, category: { feed: '/category/{slug}/feed/' } } }));
    assert.equal(read.taxonomies.authors.address, '/authors/{slug}/');
    assert.equal(read.taxonomies.category.feed, '/category/{slug}/feed/');
    assert.equal(read.taxonomies.topics.address, null);
    refused(site({ article: article() }, { taxonomies: { category: { hierarchical: false } } }), 'taxonomies.category.hierarchical: the shape of the built-in taxonomy category is the core\'s; a site gives it an address, a feed and a label of its own, if any');
    refused(site({ article: article() }, { taxonomies: { topics: { collection: 'tags' } } }), 'taxonomies.topics.collection: the shape of the built-in taxonomy topics is the core\'s');
    const without = siteDescription(site({ event: article({ label: 'Event', plural: 'Events', fields: { date: {}, topics: { taxonomy: 'topics' } } }) }, { taxonomies: { topics: { label: 'Topic', plural: 'Topics', collection: 'subjects' } } }));
    assert.deepEqual([without.taxonomies.topics.builtIn, without.taxonomies.topics.collection], [null, 'subjects'], 'without the article, the name is the site\'s own');
  });

  test('give a term an image in authors, and in a taxonomy of the site\'s own that declares it, and never by a site on a built-in taxonomy', () => {
    const read = siteDescription(site({ article: article({ fields: { regions: { taxonomy: 'region' }, places: { taxonomy: 'place' } } }) }, { taxonomies: { region: { label: 'Region', plural: 'Regions', collection: 'regions', image: true }, place: { label: 'Place', plural: 'Places', collection: 'places' } } }));
    assert.deepEqual(Object.values(read.taxonomies).map(({ name, image }) => [name, image]), [['authors', true], ['category', false], ['topics', false], ['region', true], ['place', false]]);
    for (const name of ['authors', 'category', 'topics']) {
      refused(site({ article: article() }, { taxonomies: { [name]: { image: true } } }), `taxonomies.${name}.image: the shape of the built-in taxonomy ${name} is the core's`);
    }
    refused(site({ article: article({ fields: { regions: { taxonomy: 'region' } } }) }, { taxonomies: { region: { label: 'Region', plural: 'Regions', collection: 'regions', image: 'yes' } } }), 'taxonomies.region.image: must be true or false');
  });

  test('refuse a core field redeclared or left out, in plain words', () => {
    refused(site({ article: article({ fields: { headline: { required: true } } }) }), 'types.article.fields.headline: is one of the core\'s fields of the built-in article, which has it without being declared; leave it out of fields');
    refused(site({ article: article({ fields: { category: { taxonomy: 'category' } } }) }), 'types.article.fields.category: is one of the core\'s fields of the built-in article');
    refused(site({ article: article({ fields: { subheadline: false } }) }), 'types.article.fields.subheadline: is one of the core\'s fields of the built-in article, which every article has; a site cannot leave it out');
    refused(site({ page: { collection: 'pages', address: '/{slug}/', elements: ['paragraph'], fields: { seo: null } } }), 'types.page.fields.seo: is one of the core\'s fields of the built-in page, which every page has; a site cannot leave it out');
    refused(site({ page: { collection: 'pages', address: '/{slug}/', elements: ['paragraph'], fields: { date: {} } } }), 'types.page.fields.date: is one of the core\'s fields of the built-in page, which has it without being declared; leave it out of fields');
    refused(site({ page: { collection: 'pages', address: '/{slug}/', elements: ['paragraph'], fields: { standfirst: {} } } }), 'types.page.fields.standfirst: names a field of the core\'s, which the built-in page does not take; give a field of the site\'s own another name');
    refused(site({ article: article({ fields: { excerpt: {} } }) }), 'types.article.fields.excerpt: names a field of the core\'s, which the built-in article does not take');
    refused(site({ article: article({ fields: { tags: { taxonomy: 'topics' } } }) }), 'types.article.fields.tags: a second field for the taxonomy topics');
  });

  // A type offers the structured data types its posts may have, its default first.
  test('offer an article\'s kinds of article, a page and a canvas every structured data type, and a site\'s own type what it declares, else what a page offers', () => {
    const read = siteDescription(site({
      article: article(),
      page: { collection: 'pages', address: '/pages/{slug}/', elements: ['paragraph'] },
      canvas: { collection: 'canvases', address: '/landing/{slug}/', elements: ['paragraph'] },
      event: article({ label: 'Event', plural: 'Events', collection: 'events', address: '/events/{slug}/', structuredDataTypes: ['BlogPosting', 'Article'] }),
      place: article({ label: 'Place', plural: 'Places', collection: 'places', address: '/places/{slug}/' }),
    }));
    const every = ['WebPage', 'AboutPage', 'ContactPage', 'CollectionPage', 'Article', 'BlogPosting', 'NewsArticle'];
    assert.deepEqual(read.types.article.structuredDataTypes, ['Article', 'BlogPosting', 'NewsArticle']);
    assert.deepEqual(read.types.page.structuredDataTypes, every);
    assert.deepEqual(read.types.canvas.structuredDataTypes, every);
    assert.deepEqual(read.types.event.structuredDataTypes, ['BlogPosting', 'Article']);
    assert.deepEqual(read.types.place.structuredDataTypes, every);
    assert.deepEqual([...every, 'JobPosting', 'Event', 'LocalBusiness'].sort(), [...SCHEMA_TYPES].sort(), 'every one the rule data knows, the three a type maps its fields to beside them');
  });

  test('refuse a list of structured data types on a built-in type, and one that is empty, repeats a type or names one the core does not know', () => {
    refused(site({ article: article({ structuredDataTypes: ['Article'] }) }), 'types.article.structuredDataTypes: the built-in article offers the core\'s structured data types; leave it out');
    const own = (structuredDataTypes) => site({ event: article({ label: 'Event', plural: 'Events', structuredDataTypes }) });
    for (const given of [[], 'Article', ['Article', 'Article'], ['Happening'], [42]]) {
      refused(own(given), 'types.event.structuredDataTypes: must list the structured data types the type offers, each once, its default first, among Article, BlogPosting, NewsArticle, WebPage, AboutPage, ContactPage, CollectionPage, JobPosting, Event and LocalBusiness');
    }
  });

  test('let only a page and a canvas be hierarchical', () => {
    refused(site({ article: article({ hierarchical: true, address: '/{path}/' }) }), 'types.article.hierarchical: an article has no parent; only a page and a canvas may be hierarchical');
    assert.equal(siteDescription(site({ canvas: { collection: 'canvases', hierarchical: true, address: '/{path}/', elements: ['paragraph'] } })).types.canvas.hierarchical, true);
  });

  // The editor keeps a site's own fields on a built-in type in a group of their own, in every form
  // of a built-in type a field of that name is in, and a term is a relation, which that group cannot
  // hold. A type of the site's own has its files read apart, so its fields are its own (ADR 0071).
  test('refuse a term on a built-in type named as a field of the site\'s own on a built-in type', () => {
    const regions = { taxonomies: { region: { label: 'Region', plural: 'Regions', collection: 'regions' } } };
    const rating = { label: 'Rating', type: 'integer', control: 'number' };
    refused(site({ article: article({ fields: { rating } }), page: { collection: 'pages', address: '/pages/{slug}/', elements: ['paragraph'], fields: { rating: { taxonomy: 'region' } } } }, regions), 'types.page.fields.rating: the built-in article has a field of the site\'s own by this name, which the editor keeps among the site\'s own fields on every built-in type; give this term another name');
    const read = siteDescription(site({ article: article({ fields: { rating } }), event: article({ label: 'Event', plural: 'Events', collection: 'events', address: '/events/{slug}/', fields: { rating: { taxonomy: 'region' } } }) }, regions));
    assert.equal(read.types.event.fields.find((field) => field.name === 'rating').kind, 'terms', 'a term of that name on a type of the site\'s own is taken');
    const value = siteDescription(site({ article: article({ fields: { rating } }), event: article({ label: 'Event', plural: 'Events', collection: 'events', address: '/events/{slug}/', fields: { rating: { label: 'Stars', type: 'integer', control: 'number' } } }) }, regions));
    assert.equal(value.types.event.fields.find((field) => field.name === 'rating').label, 'Stars', 'and so is a value');
  });

  test('refuse a field of the site\'s own named as a post\'s own status or slug, which its source file keeps under those names', () => {
    const own = { label: 'Own', type: 'string', control: 'text' };
    const event = (fields) => site({ event: article({ label: 'Event', plural: 'Events', collection: 'events', address: '/events/{slug}/', fields }) });
    refused(event({ status: own }), 'types.event.fields.status: a post\'s status is kept under this name; it is not declared');
    refused(event({ slug: own }), 'types.event.fields.slug: a post\'s slug is kept under this name; it is not declared');
  });

  // Konzilo's components as a body stands: in bands on a page and a canvas, in a column of text in
  // an article.
  test('take their body elements by default, Konzilo\'s components among them, where the site names none', () => {
    const type = (collection) => ({ collection, address: `/${collection}/{slug}/` });
    const { types } = siteDescription(site({ page: type('pages'), canvas: type('canvases'), article: type('articles') }));
    const konzilos = ['hero', 'section', 'aside', 'callout', 'sidenote', 'list-directive', 'cards', 'accordion', 'tabs', 'toc', 'choice', 'eyebrow', 'small', 'breadcrumbs'];
    assert.deepEqual(types.page.elements, ['paragraph', 'heading', 'list', 'quote', 'code', 'table', 'embed', 'image', 'gallery', 'post-list', 'form', 'consent-objection', ...konzilos]);
    assert.deepEqual(types.canvas.elements, ['paragraph', 'heading', 'list', 'embed', 'image', 'gallery', 'post-list', 'form', ...konzilos]);
    assert.deepEqual(types.article.elements, ['paragraph', 'heading', 'list', 'quote', 'code', 'table', 'footnotes', 'embed', 'image', 'gallery', 'aside', 'callout', 'sidenote', 'eyebrow', 'list-directive']);
    assert.deepEqual(siteDescription(site({ page: { ...type('pages'), elements: ['paragraph', 'hero'] } })).types.page.elements, ['paragraph', 'hero'], 'a site that names them has those alone');
    assert.throws(() => siteDescription(site({ note: { ...type('notes'), label: 'Note', plural: 'Notes' } })), /types\.note\.elements: must list the elements the type takes, by name/);
    assert.throws(() => siteDescription(site({ page: { ...type('pages'), elements: null } })), /types\.page\.elements: must list the elements the type takes, by name/);
  });
});

// A type's structured data type in the settings offers each type its own, so its declaration
// lists every one the core knows, and has its default from the type.
test('refuses a structured data type in the settings groups declared elsewhere than by type, with a default of its own, or without every type the core knows', () => {
  const site = { language: 'en_GB', types: { post: { label: 'Post', plural: 'Posts', collection: 'posts', address: '/{slug}/', elements: ['paragraph'] } } };
  const schema = { type: 'string', control: 'select', options: ['Article', 'BlogPosting', 'NewsArticle', 'WebPage', 'AboutPage', 'ContactPage', 'CollectionPage', 'JobPosting', 'Event', 'LocalBusiness'], structuredDataTypes: true };
  const refused = (settings, problem) => assert.throws(() => siteDescription(site, { search: settings }), (error) => error.message.includes(problem) || assert.fail(error.message));
  assert.equal(siteDescription(site, { search: { types: { settings: { schema } } } }).groups[0].types[0].settings[0].default, 'WebPage');
  refused({ types: { settings: { schema: { ...schema, default: 'Article' } } } }, 'search.types.settings.schema.structuredDataTypes: a type\'s structured data type has its type\'s default, the first it offers, and declares none');
  refused({ types: { settings: { schema: { ...schema, options: ['Article', 'WebPage'] } } } }, 'search.types.settings.schema.structuredDataTypes: only a select of every structured data type the core knows is a type\'s structured data type');
  refused({ settings: { schema } }, 'search.settings.schema.structuredDataTypes: only a setting of a part per post type is its type\'s structured data type');
});

describe('the settings groups\' texts', () => {
  const types = { post: { label: 'Post', plural: 'Posts', collection: 'posts', address: '/{slug}/', elements: ['paragraph'] } };
  const site = { language: 'en_GB', types };
  const feeds = { settings: { posts: { type: 'integer', control: 'number', min: 1, default: 10 } } };

  test('are the catalogues\', by where each is declared, so that a setting needs nothing else to show', () => {
    const [group] = siteDescription(site, { feeds }).groups;
    assert.deepEqual(group.label, { en: 'Feeds', sv: 'Flöden' });
    assert.deepEqual(group.settings[0].label, { en: 'Posts in each feed', sv: 'Inlägg i varje flöde' });
    assert.equal(group.settings[0].help, undefined);
  });

  // The longest side and the quality of an upload are bounded both ways.
  test('holds a number within the least and the greatest value declared, its default too', () => {
    const posts = (bounds) => ({ feeds: { settings: { posts: { type: 'integer', control: 'number', default: 10, ...bounds } } } });
    const [group] = siteDescription(site, posts({ min: 1, max: 50 })).groups;
    assert.deepEqual([group.settings[0].min, group.settings[0].max], [1, 50]);
    const refused = (bounds, problem) => assert.throws(() => siteDescription(site, posts(bounds)), (error) => error.message.includes(problem) || assert.fail(error.message));
    refused({ max: 5 }, 'feeds.settings.posts.default: the site cannot publish 10 here, which takes a whole number up to 5');
    refused({ min: 20, max: 10 }, 'feeds.settings.posts.max: must not be below its least value, 20');
    refused({ max: 1.5 }, 'feeds.settings.posts.max: must be a whole number');
    assert.throws(() => siteDescription(site, { feeds: { settings: { posts: { type: 'string', control: 'text', max: 5 } } } }), /feeds\.settings\.posts\.max: only a number has a greatest value/);
  });

  test('refuses a setting whose texts the catalogues lack, naming the text it needs', () => {
    const halfLife = { type: 'integer', control: 'number', min: 1, default: 90 };
    assert.throws(
      () => siteDescription(site, { feeds: { settings: { ...feeds.settings, halfLife } } }),
      (error) => error.message.includes('feeds.settings.halfLife: the core\'s catalogues have no text settings.feeds.halfLife.label, which each must give'),
    );
  });

  test('refuses a text written into the declaration, naming where in the catalogues it belongs', () => {
    assert.throws(
      () => siteDescription(site, { feeds: { ...feeds, label: 'Feeds' } }),
      (error) => error.message.includes('feeds.label: is a text an editor reads, which the core\'s catalogues hold, as settings.feeds.label'),
    );
    assert.throws(
      () => siteDescription(site, { feeds: { settings: { posts: { ...feeds.settings.posts, help: 'How many.' } } } }),
      (error) => error.message.includes('feeds.settings.posts.help: is a text an editor reads, which the core\'s catalogues hold, as settings.feeds.posts.help'),
    );
  });
});

describe('a form\'s button text and what an editor may change', () => {
  const types = { post: { label: 'Post', plural: 'Posts', collection: 'posts', address: '/{slug}/', elements: ['paragraph', 'form'] } };
  const fields = [{ name: 'email', label: 'Email', kind: 'email', required: true }];
  const one = (form) => siteDescription({ language: 'en_GB', types, forms: { contact: { label: 'Contact us', fields, ...form } } }).forms.contact;
  const several = (form) => siteDescription({ languages: ['sv_SE', 'en_GB'], types, forms: { contact: { label: 'Contact us', fields, ...form } } }).forms.contact;

  test('has no text of its own and lets an editor change nothing where it declares neither', () => {
    const { button, editable } = one({});
    assert.deepEqual([button, editable], [null, []]);
  });

  test('takes one text for its button, or on a site in several languages one by locale, and the texts an editor may change, its button\'s', () => {
    assert.deepEqual([one({ button: 'Book the assessment', editable: ['button'] }).button, one({ button: 'Book the assessment', editable: ['button'] }).editable], ['Book the assessment', ['button']]);
    assert.equal(several({ button: 'Boka' }).button, 'Boka');
    assert.deepEqual(several({ button: { sv_SE: 'Boka bedömningen', en_GB: 'Book the assessment' } }).button, { sv_SE: 'Boka bedömningen', en_GB: 'Book the assessment' });
    assert.deepEqual(one({ editable: ['button'] }).editable, ['button']);
  });

  test('refuses a button text that is no text, one by locale on a site in one language or short of a language, and an editor\'s text that is not yet the editor\'s', () => {
    for (const [build, form, problem] of [
      [one, { button: '' }, /forms\.contact\.button: must be a non-empty string/],
      [one, { button: 42 }, /forms\.contact\.button: must be a non-empty string/],
      [one, { button: { en_GB: 'Send' } }, /forms\.contact\.button: only a site with several languages gives a form's button a text in each language; give it one text/],
      [several, { button: { sv_SE: 'Boka' } }, /forms\.contact\.button: must give a text in each of the site's languages, and gives none in en_GB/],
      [several, { button: { sv_SE: 'Boka', en_GB: 'Book', de_DE: 'Buchen' } }, /forms\.contact\.button\.de_DE: is not one of the site's languages/],
      [several, { button: { sv_SE: 'Boka', en_GB: '' } }, /forms\.contact\.button\.en_GB: must be a non-empty string/],
      [one, { editable: 'button' }, /forms\.contact\.editable: must list the texts an editor may change where the form is placed, of button/],
      [one, { editable: ['button', 'button'] }, /forms\.contact\.editable: must list the texts an editor may change where the form is placed, of button, each once/],
      [one, { editable: ['placeholder'] }, /forms\.contact\.editable: "placeholder" is no text an editor may change where the form is placed; an editor may change its button/],
      [one, { editable: ['label'] }, /forms\.contact\.editable: "label" is no text an editor may change/],
    ]) {
      assert.throws(() => build(form), (error) => problem.test(error.message), JSON.stringify(form));
    }
  });
});

describe('a form field\'s label', () => {
  const types = { post: { label: 'Post', plural: 'Posts', collection: 'posts', address: '/{slug}/', elements: ['paragraph', 'form'] } };
  const read = (fields) => siteDescription({ language: 'en_GB', types, forms: { contact: { label: 'Contact us', fields } } }).forms.contact.fields;

  test('may hold links, written as Markdown links, and gives its words without them and its parts with them', () => {
    const [privacy, reach, name] = read([
      { name: 'privacy', label: 'I have read the [privacy policy](/privacy-policy/) and the [terms](https://example.com/terms)', kind: 'acceptance' },
      { name: 'reach', label: 'Reach me [by mail](mailto:hello@example.com) or [phone](tel:+4612345)', kind: 'radio', options: ['Email', 'Phone'] },
      { name: 'name', label: 'Your *name* [here]', kind: 'text' },
    ]);
    assert.equal(privacy.label, 'I have read the privacy policy and the terms');
    assert.deepEqual(privacy.labelParts, [
      'I have read the ',
      { href: '/privacy-policy/', text: 'privacy policy' },
      ' and the ',
      { href: 'https://example.com/terms', text: 'terms' },
    ]);
    assert.equal(reach.label, 'Reach me by mail or phone');
    assert.deepEqual(reach.labelParts, ['Reach me ', { href: 'mailto:hello@example.com', text: 'by mail' }, ' or ', { href: 'tel:+4612345', text: 'phone' }]);
    // Nothing else of Markdown: the rest is words as written.
    assert.equal(name.label, 'Your *name* [here]');
    assert.deepEqual(name.labelParts, ['Your *name* [here]']);
  });

  test('refuses a link to an address a menu\'s entry may not have, and a link without words', () => {
    for (const [label, problem] of [
      ['I accept the [policy](javascript:void)', /forms\.contact\.fields\.1\.label: links to "javascript:void", which is no address a link in a label may have: a path of the site's own, such as \/privacy-policy\/, or one that starts with https:\/\/, http:\/\/, mailto: or tel:/],
      ['I accept the [policy](//elsewhere.example/policy/)', /forms\.contact\.fields\.1\.label: links to "\/\/elsewhere\.example\/policy\/"/],
      ['I accept the [policy](privacy-policy)', /forms\.contact\.fields\.1\.label: links to "privacy-policy"/],
      ['I accept the [policy](/privacy policy/)', /forms\.contact\.fields\.1\.label: links to "\/privacy policy\/"/],
      ['I accept the [policy]()', /forms\.contact\.fields\.1\.label: links to ""/],
      ['I accept the [ ](/privacy-policy/)', /forms\.contact\.fields\.1\.label: links to \/privacy-policy\/ with no words/],
    ]) {
      assert.throws(() => read([{ name: 'privacy', label, kind: 'acceptance' }]), (error) => problem.test(error.message), label);
    }
  });
});

describe('a form\'s texts on a site in several languages', () => {
  const types = { post: { label: 'Post', plural: 'Posts', collection: 'posts', address: '/{slug}/', elements: ['paragraph', 'form'] } };
  const one = (form) => siteDescription({ language: 'en_GB', types, forms: { contact: form } }).forms.contact;
  const several = (form) => siteDescription({ languages: ['en_GB', 'sv_SE'], types, forms: { contact: form } }).forms.contact;
  // A form whose label, field labels, help texts and options are each one text or one by locale.
  const translated = {
    label: { en_GB: 'Contact us', sv_SE: 'Kontakta oss' },
    fields: [
      { name: 'topic', label: { en_GB: 'Topic', sv_SE: 'Ämne' }, kind: 'select', required: true, options: [{ en_GB: 'Sales', sv_SE: 'Försäljning' }, 'Support'], help: { en_GB: 'Choose one.', sv_SE: 'Välj ett.' } },
      { name: 'email', label: 'Email', kind: 'email', help: 'We answer within a day.' },
      { name: 'privacy', label: { en_GB: 'I have read the [privacy policy](/en/privacy-policy/)', sv_SE: 'Jag har läst [integritetspolicyn](/sv/integritetspolicy/)' }, kind: 'acceptance' },
    ],
  };

  test('takes the form\'s label and its fields\' labels, help texts and options as one text or one by locale, and gives the form in each language', () => {
    const form = several(translated);
    const shown = (locale) => {
      const { label, fields } = formIn(form, locale);
      return { label, fields: fields.map(({ label: named, labelParts, help, options }) => ({ label: named, labelParts, help, ...(options ? { options } : {}) })) };
    };
    assert.deepEqual(shown('sv_SE'), {
      label: 'Kontakta oss',
      fields: [
        { label: 'Ämne', labelParts: ['Ämne'], help: 'Välj ett.', options: ['Försäljning', 'Support'] },
        { label: 'Email', labelParts: ['Email'], help: 'We answer within a day.' },
        { label: 'Jag har läst integritetspolicyn', labelParts: ['Jag har läst ', { href: '/sv/integritetspolicy/', text: 'integritetspolicyn' }], help: null },
      ],
    });
    assert.deepEqual(shown('en_GB'), {
      label: 'Contact us',
      fields: [
        { label: 'Topic', labelParts: ['Topic'], help: 'Choose one.', options: ['Sales', 'Support'] },
        { label: 'Email', labelParts: ['Email'], help: 'We answer within a day.' },
        { label: 'I have read the privacy policy', labelParts: ['I have read the ', { href: '/en/privacy-policy/', text: 'privacy policy' }], help: null },
      ],
    });
  });

  test('gives a form of plain texts as it was declared, in every language', () => {
    const form = one({ label: 'Contact us', fields: [{ name: 'topic', label: 'Topic', kind: 'radio', options: ['Sales', 'Support'], help: 'Choose one.' }] });
    assert.deepEqual(formIn(form, 'en_GB'), form);
    assert.deepEqual(formIn(form, null), form);
  });

  test('refuses a text by locale short of a language or on a site in one language, a link of a language\'s that leads nowhere, and options alike in a language', () => {
    const field = (more) => ({ label: 'Contact us', fields: [{ name: 'topic', label: 'Topic', kind: 'radio', options: ['Sales', 'Support'], ...more }] });
    for (const [build, form, problem] of [
      [one, { ...translated, fields: [{ name: 'email', label: 'Email', kind: 'email' }] }, /forms\.contact\.label: only a site with several languages gives a form's label a text in each language; give it one text/],
      [one, field({ label: { en_GB: 'Topic' } }), /forms\.contact\.fields\.1\.label: only a site with several languages gives a field's label a text in each language; give it one text/],
      [one, field({ help: { en_GB: 'Choose.' } }), /forms\.contact\.fields\.1\.help: only a site with several languages gives a field's help text a text in each language; give it one text/],
      [one, field({ options: [{ en_GB: 'Sales' }, 'Support'] }), /forms\.contact\.fields\.1\.options\.1: only a site with several languages gives an option a text in each language; give it one text/],
      [several, { ...translated, label: { en_GB: 'Contact us' } }, /forms\.contact\.label: must give a text in each of the site's languages, and gives none in sv_SE/],
      [several, field({ label: { en_GB: 'Topic', sv_SE: 'Ämne', de_DE: 'Thema' } }), /forms\.contact\.fields\.1\.label\.de_DE: is not one of the site's languages/],
      [several, field({ help: { en_GB: 'Choose.', sv_SE: '' } }), /forms\.contact\.fields\.1\.help\.sv_SE: must be a non-empty string/],
      [several, field({ options: [{ en_GB: 'Sales' }, 'Support'] }), /forms\.contact\.fields\.1\.options\.1: must give a text in each of the site's languages, and gives none in sv_SE/],
      [several, field({ options: [{ en_GB: 'Sales', sv_SE: 'Support' }, 'Support'] }), /forms\.contact\.fields\.1\.options: lists "Support" twice in sv_SE; the choices must differ in each language/],
      [several, field({ options: [{ en_GB: 'Sales', sv_SE: '' }, 'Support'] }), /forms\.contact\.fields\.1\.options: must list the choices, each a different, non-empty string, or one by locale/],
      [several, field({ label: { en_GB: 'Topic', sv_SE: 'Läs [villkoren](villkor)' } }), /forms\.contact\.fields\.1\.label\.sv_SE: links to "villkor", which is no address a link in a label may have/],
    ]) {
      assert.throws(() => build(form), (error) => problem.test(error.message), JSON.stringify(form));
    }
  });
});

describe('a field of kind document', () => {
  const types = (fields, more = {}) => ({ report: { label: 'Report', plural: 'Reports', collection: 'reports', address: '/reports/{slug}/', elements: ['paragraph'], fields }, ...more });
  const read = (fields, more) => siteDescription({ language: 'en_GB', types: types(fields, more) });

  test('is a type\'s own field, holding a list of documents, or as many as its most', () => {
    const fields = read({ file: { label: 'File', type: 'document', control: 'document', most: 1, required: true }, annexes: { label: 'Annexes', type: 'document', control: 'document' } }).types.report.fields;
    assert.deepEqual(fields.find((field) => field.name === 'file'), { name: 'file', kind: 'document', label: 'File', type: 'document', control: 'document', required: true, most: 1, translated: false });
    assert.deepEqual(fields.find((field) => field.name === 'annexes'), { name: 'annexes', kind: 'document', label: 'Annexes', type: 'document', control: 'document', required: false, most: null, translated: false });
  });

  test('is refused another control, a most that is no whole number from 1, options, and a built-in type', () => {
    for (const [field, problem] of [
      [{ label: 'File', type: 'document', control: 'text' }, /types\.report\.fields\.file\.control: "text" cannot show a field of the type document, which takes document/],
      [{ label: 'File', type: 'document', control: 'document', most: 0 }, /types\.report\.fields\.file\.most: must be a whole number from 1, the most documents a post takes/],
      [{ label: 'File', type: 'document', control: 'document', options: ['a'] }, /types\.report\.fields\.file\.options: only a field shown as a select has options/],
    ]) {
      assert.throws(() => read({ file: field }), (error) => problem.test(error.message), JSON.stringify(field));
    }
    assert.throws(() => siteDescription({ language: 'en_GB', types: { article: { collection: 'articles', address: '/{slug}/', elements: ['paragraph'], fields: { file: { label: 'File', type: 'document', control: 'document' } } } } }), /types\.article\.fields\.file: a field of kind document is a type of the site's own's; give the documents a type of their own, whose posts name them/);
  });

  test('is no setting\'s type', () => {
    assert.throws(() => siteDescription({ language: 'en_GB', types: types({}), settings: { report: { label: 'Report', type: 'document', control: 'document' } } }), /settings\.report\.type: "document" is not one of/);
  });

  test('keeps the document library\'s folder from every type and taxonomy', () => {
    assert.throws(() => siteDescription({ language: 'en_GB', types: { report: { label: 'Report', plural: 'Reports', collection: 'document-library', address: '/reports/{slug}/', elements: ['paragraph'] } } }), /document-library is the collection of the document library/);
  });

  test('keeps the documents\' folder, which a template reads their facts from, and the design\'s from every type and taxonomy', () => {
    assert.throws(() => siteDescription({ language: 'en_GB', types: { report: { label: 'Report', plural: 'Reports', collection: 'documents', address: '/reports/{slug}/', elements: ['paragraph'] } } }), /documents is the collection of the documents' facts/);
    assert.throws(() => siteDescription({ language: 'en_GB', types: { report: { label: 'Report', plural: 'Reports', collection: 'design', address: '/reports/{slug}/', elements: ['paragraph'] } } }), /design is the collection of the site's design/);
  });
});

// A post's field of the type `post` chooses other posts of the site, held by their IDs (ADR 0088).
describe('a field of the type post', () => {
  const types = (fields, more = {}) => ({
    study: { label: 'Case study', plural: 'Case studies', collection: 'studies', address: '/cases/{slug}/', elements: ['paragraph'], fields },
    industry: { label: 'Industry', plural: 'Industries', collection: 'industries', address: '/industries/{slug}/', elements: ['paragraph'] },
    speaker: { label: 'Speaker', plural: 'Speakers', collection: 'speakers', elements: ['paragraph'] },
    ...more,
  });
  const read = (fields, more) => siteDescription({ language: 'en_GB', images: { smallestWidth: 400, displayWidth: 1200 }, types: types(fields, more) });
  const field = (more = {}) => ({ label: 'Industry', type: 'post', control: 'post', ...more });

  test('chooses among the types it names, as many as its most, and is held the same in every language by default', () => {
    const fields = read({ industry: field({ postTypes: ['industry'], most: 1, required: true }), speakers: field({ label: 'Speakers', postTypes: ['speaker', 'page'], translated: true }) }, { page: { collection: 'pages', address: '/{slug}/', elements: ['paragraph'] } }).types.study.fields;
    assert.deepEqual(fields.find((one) => one.name === 'industry'), { name: 'industry', kind: 'post', label: 'Industry', type: 'post', control: 'post', required: true, most: 1, postTypes: ['industry'], translated: false });
    assert.deepEqual(fields.find((one) => one.name === 'speakers'), { name: 'speakers', kind: 'post', label: 'Speakers', type: 'post', control: 'post', required: false, most: null, postTypes: ['speaker', 'page'], translated: true });
  });

  test('chooses among every type with an address where it names none', () => {
    const [chosen] = read({ related: field() }).types.study.fields;
    assert.deepEqual(chosen.postTypes, ['study', 'industry']);
  });

  test('may be given to a built-in type', () => {
    const site = siteDescription({ language: 'en_GB', images: { smallestWidth: 400, displayWidth: 1200 }, types: { article: { collection: 'articles', address: '/news/{slug}/', elements: ['paragraph'], fields: { industry: field({ postTypes: ['page'] }) } }, page: { collection: 'pages', address: '/{slug}/', elements: ['paragraph'] } } });
    assert.equal(site.types.article.fields.find((one) => one.name === 'industry').kind, 'post');
  });

  test('is refused an unknown key, a type the site does not declare, a list that is no list of names, and a most that is no whole number from 1, naming the field', () => {
    for (const [given, problem] of [
      [field({ postType: 'industry' }), /types\.study\.fields\.industry\.postType: is not part of the site description/],
      [field({ options: ['a'] }), /types\.study\.fields\.industry\.options: is not part of the site description/],
      [field({ postTypes: ['sector'] }), /types\.study\.fields\.industry\.postTypes: "sector" is not a post type the site description declares/],
      [field({ postTypes: [] }), /types\.study\.fields\.industry\.postTypes: must list the post types it chooses among, each once, by name/],
      [field({ postTypes: 'industry' }), /types\.study\.fields\.industry\.postTypes: must list the post types it chooses among, each once, by name/],
      [field({ postTypes: ['industry', 'industry'] }), /types\.study\.fields\.industry\.postTypes: must list the post types it chooses among, each once, by name/],
      [field({ most: 0 }), /types\.study\.fields\.industry\.most: must be a whole number from 1, the most posts a post takes/],
      [field({ most: 1.5 }), /types\.study\.fields\.industry\.most: must be a whole number from 1, the most posts a post takes/],
      [field({ control: 'select' }), /types\.study\.fields\.industry\.control: "select" cannot show a field of the type post, which takes post/],
    ]) {
      assert.throws(() => read({ industry: given }), (error) => problem.test(error.message), JSON.stringify(given));
    }
  });

  test('is still a setting\'s type, which chooses one post with an address', () => {
    const site = siteDescription({ language: 'en_GB', types: types({}), settings: { contact: { label: 'Contact', type: 'post', control: 'post' } } });
    assert.equal(site.settings[0].type, 'post');
  });
});

describe('a setting of the type insert', () => {
  const types = {
    story: { label: 'Story', plural: 'Stories', collection: 'stories', address: '/stories/{slug}/', elements: ['paragraph'] },
    callout: { label: 'Callout', plural: 'Callouts', collection: 'callouts', elements: ['paragraph', 'list'] },
  };
  const read = (setting, more = {}) => siteDescription({ language: 'en_GB', types: { ...types, ...more }, settings: { cta: setting } });

  test('names the one type without an address it chooses a post of, by its name under postType', () => {
    const [setting] = read({ label: 'Call to action', type: 'insert', control: 'insert', postType: 'callout' }).settings;
    assert.deepEqual(setting, { name: 'cta', label: 'Call to action', type: 'insert', control: 'insert', required: false, postType: 'callout' });
  });

  test('is refused a type with an address, a type the site does not declare, and none, each saying why', () => {
    for (const [setting, problem] of [
      [{ label: 'C', type: 'insert', control: 'insert', postType: 'story' }, /settings\.cta\.postType: story has an address, and an insert is a post of a type without one, which a template places/],
      [{ label: 'C', type: 'insert', control: 'insert', postType: 'banner' }, /settings\.cta\.postType: "banner" is not a type the site description declares/],
      [{ label: 'C', type: 'insert', control: 'insert' }, /settings\.cta\.postType: an insert names the type without an address it chooses a post of/],
    ]) {
      assert.throws(() => read(setting), (error) => problem.test(error.message), JSON.stringify(setting));
    }
  });

  test('takes no default and is never required, as a chosen post can stop being published', () => {
    assert.throws(() => read({ label: 'C', type: 'insert', control: 'insert', postType: 'callout', required: true }), /settings\.cta\.required: a chosen insert can stop being published at any time/);
  });

  test('is a setting\'s type alone, never a field\'s, and only a setting of the type insert names a postType', () => {
    assert.throws(() => siteDescription({ language: 'en_GB', types: { ...types, story: { ...types.story, fields: { cta: { label: 'C', type: 'insert', control: 'insert', postType: 'callout' } } } } }), /types\.story\.fields\.cta\.type: only a site setting can choose an insert; a post's field cannot/);
    assert.throws(() => read({ label: 'C', type: 'post', control: 'post', postType: 'callout' }), /settings\.cta\.postType: only a setting of the type insert names a type/);
  });
});

describe('a taxonomy\'s address in each language', () => {
  const types = { post: { label: 'Post', plural: 'Posts', collection: 'posts', address: '/{slug}/', elements: ['paragraph'], fields: { regions: { taxonomy: 'region' } } } };
  const taxonomy = (address) => ({ region: { label: 'Region', plural: 'Regions', collection: 'regions', address } });
  const several = (address) => siteDescription({ languages: ['sv_SE', 'en_GB'], types, taxonomies: taxonomy(address) }).taxonomies.region.address;

  test('is one address in every language, or one in each by locale, as a type\'s is', () => {
    assert.equal(several('/region/{slug}/'), '/region/{slug}/');
    assert.deepEqual(several({ sv_SE: '/region/{slug}/', en_GB: '/area/{slug}/' }), { sv_SE: '/region/{slug}/', en_GB: '/area/{slug}/' });
  });

  test('names each problem of one by locale', () => {
    for (const [address, problem] of [
      [{ sv_SE: '/region/{slug}/' }, /taxonomies\.region\.address: must give an address in each of the site's languages, and gives none in en_GB/],
      [{ sv_SE: '/region/{slug}/', en_GB: '/area/{slug}/', de_DE: '/gebiet/{slug}/' }, /taxonomies\.region\.address\.de_DE: is not one of the site's languages/],
      [{ sv_SE: '/region/{slug}/', en_GB: '/area/' }, /taxonomies\.region\.address\.en_GB: must be a path from the site's root that ends in \/\{slug\}\//],
      [{ sv_SE: '/{slug}/', en_GB: '/area/{slug}/' }, /types\.post\.address: \/\{slug\}\/ is also the address of taxonomies\.region in sv_SE/],
    ]) assert.throws(() => several(address), problem, JSON.stringify(address));
  });

  test('is one address alone on a site in one language', () => {
    assert.throws(() => siteDescription({ language: 'sv_SE', types, taxonomies: taxonomy({ sv_SE: '/region/{slug}/' }) }), /taxonomies\.region\.address: only a site with several languages gives a taxonomy an address in each language; give it one address/);
  });
});

describe('the search page\'s and a feed\'s address in each language', () => {
  const types = (feed, address = '/{slug}/') => ({ post: { label: 'Post', plural: 'Posts', collection: 'posts', address, feed, elements: ['paragraph'], fields: { date: {}, regions: { taxonomy: 'region' } } } });
  const taxonomy = (feed) => ({ region: { label: 'Region', plural: 'Regions', collection: 'regions', address: '/region/{slug}/', feed } });
  const several = ({ search = '/search/', feed = '/feed/', termFeed = '/region/{slug}/feed/', address } = {}) => siteDescription({ languages: ['sv_SE', 'en_GB'], search: { address: search }, types: types(feed, address), taxonomies: taxonomy(termFeed) });

  test('is one path in every language, or one in each by locale, as a type\'s address is', () => {
    const one = several();
    assert.deepEqual([one.search.address, one.types.post.feed, one.taxonomies.region.feed], ['/search/', '/feed/', '/region/{slug}/feed/']);
    const read = several({ search: { sv_SE: '/sok/', en_GB: '/search/' }, feed: { sv_SE: '/flode/', en_GB: '/feed/' }, termFeed: { sv_SE: '/region/{slug}/flode/', en_GB: '/region/{slug}/feed/' } });
    assert.deepEqual(read.search.address, { sv_SE: '/sok/', en_GB: '/search/' });
    assert.deepEqual(read.types.post.feed, { sv_SE: '/flode/', en_GB: '/feed/' });
    assert.deepEqual(read.taxonomies.region.feed, { sv_SE: '/region/{slug}/flode/', en_GB: '/region/{slug}/feed/' });
  });

  test('names each problem of one by locale', () => {
    for (const [given, problem] of [
      [{ search: { sv_SE: '/sok/' } }, /search\.address: must give an address in each of the site's languages, and gives none in en_GB/],
      [{ search: { sv_SE: '/sok/', en_GB: '/search/', de_DE: '/suche/' } }, /search\.address\.de_DE: is not one of the site's languages/],
      [{ search: { sv_SE: '/sok', en_GB: '/search/' } }, /search\.address\.sv_SE: "\/sok" must be a path from the site's root that ends in \//],
      [{ search: { sv_SE: '/_konzilo/sok/', en_GB: '/search/' } }, /search\.address\.sv_SE: \/_konzilo\/sok\/ lies below \/_konzilo\//],
      [{ feed: { sv_SE: '/flode/' } }, /types\.post\.feed: must give an address in each of the site's languages, and gives none in en_GB/],
      [{ feed: { sv_SE: '/flode/', en_GB: '/feed/', de_DE: '/feed/' } }, /types\.post\.feed\.de_DE: is not one of the site's languages/],
      [{ feed: { sv_SE: '/{slug}/flode/', en_GB: '/feed/' } }, /types\.post\.feed\.sv_SE: a type has one feed, so its address holds no \{slug\}/],
      [{ termFeed: { sv_SE: '/region/flode/', en_GB: '/region/{slug}/feed/' } }, /taxonomies\.region\.feed\.sv_SE: a taxonomy has a feed for each term, so its address holds \{slug\}/],
    ]) assert.throws(() => several(given), problem, JSON.stringify(given));
  });

  test('refuses one that collides with another in its language, and lets one language\'s take another\'s word', () => {
    assert.throws(() => several({ feed: { sv_SE: '/region/x/flode/', en_GB: '/feed/' }, termFeed: { sv_SE: '/region/{slug}/flode/', en_GB: '/region/{slug}/feed/' } }), /taxonomies\.region\.feed\.sv_SE: \/region\/\{slug\}\/flode\/ could be the address of the feed of types\.post too, at \/region\/x\/flode\/, in sv_SE/);
    assert.throws(() => several({ feed: '/region/x/feed/', termFeed: { sv_SE: '/region/{slug}/flode/', en_GB: '/region/{slug}/feed/' } }), /taxonomies\.region\.feed\.en_GB: \/region\/\{slug\}\/feed\/ could be the address of the feed of types\.post too, at \/region\/x\/feed\/, in en_GB/);
    assert.deepEqual(several({ feed: { sv_SE: '/region/x/feed/', en_GB: '/feed/' }, termFeed: { sv_SE: '/region/{slug}/flode/', en_GB: '/region/{slug}/feed/' } }).types.post.feed, { sv_SE: '/region/x/feed/', en_GB: '/feed/' });
    const address = { sv_SE: '/nyheter/{slug}/', en_GB: '/news/{slug}/' };
    assert.throws(() => several({ address, search: { sv_SE: '/nyheter/sok/', en_GB: '/search/' } }), /types\.post\.address\.sv_SE: \/nyheter\/\{slug\}\/ can give a post the search page's address, \/nyheter\/sok\//);
    assert.equal(several({ address, search: { sv_SE: '/sok/', en_GB: '/nyheter/sok/' } }).search.address.en_GB, '/nyheter/sok/');
  });

  test('refuses a search page at a feed\'s address in a language, and lets it take another language\'s feed\'s word', () => {
    assert.throws(() => several({ search: { sv_SE: '/sok/', en_GB: '/search/' }, feed: { sv_SE: '/sok/', en_GB: '/feed/' } }), /search\.address\.sv_SE: \/sok\/ could be the address of the feed of types\.post too, at \/sok\/, in sv_SE/);
    assert.throws(() => several({ search: '/region/x/feed/' }), /search\.address: \/region\/x\/feed\/ could be the address of the feed of taxonomies\.region too, at \/region\/\{slug\}\/feed\//);
    assert.throws(() => siteDescription({ language: 'sv_SE', search: { address: '/sok/' }, types: types('/sok/') }), /search\.address: \/sok\/ could be the address of the feed of types\.post too, at \/sok\//, 'and on a site in one language');
    assert.equal(several({ search: { sv_SE: '/feed/', en_GB: '/search/' }, feed: { sv_SE: '/flode/', en_GB: '/feed/' } }).search.address.sv_SE, '/feed/');
  });

  test('is one path alone on a site in one language', () => {
    const one = (given) => siteDescription({ language: 'sv_SE', types: types('/flode/'), taxonomies: taxonomy('/region/{slug}/flode/'), ...given });
    assert.throws(() => one({ search: { address: { sv_SE: '/sok/' } } }), /search\.address: only a site with several languages gives the search page an address in each language; give it one address/);
    assert.throws(() => one({ types: types({ sv_SE: '/flode/' }) }), /types\.post\.feed: only a site with several languages gives a feed an address in each language; give it one address/);
  });
});

describe('the admin path', () => {
  const types = { post: { label: 'Post', plural: 'Posts', collection: 'posts', address: '/{slug}/', elements: ['paragraph'], fields: { date: {} }, feed: '/feed/' } };
  const read = (declared) => siteDescription({ language: 'en_GB', types, ...declared });

  test('is /admin where the site declares none, the one it declares, or none where it is switched off', () => {
    assert.equal(read({}).adminPath, '/admin');
    assert.equal(read({ adminPath: '/editor' }).adminPath, '/editor');
    assert.equal(read({ adminPath: '/sign_in-2' }).adminPath, '/sign_in-2');
    assert.equal(read({ adminPath: false }).adminPath, null);
  });

  test('is refused where it is not a path of one plain segment, with the reason', () => {
    for (const given of ['admin', '/admin/', '/Admin', '/ad min', '/a/b', '/', '', '/admin.php', '/%61dmin', true, null, 42, ['/admin']]) {
      assert.throws(() => read({ adminPath: given }), (error) => /adminPath: .* is not a path of one segment, such as \/admin, of a to z in lowercase, digits, hyphens and underscores, or false/.test(error.message), JSON.stringify(given));
    }
  });

  test('is refused where the site holds the address itself', () => {
    for (const [given, problem] of [
      ['/_konzilo', /adminPath: \/_konzilo is an address the core keeps for the site's own files/],
      ['/_redirects', /adminPath: \/_redirects is an address the core keeps/],
      ['/feed', /adminPath: \/feed is the address of the feed of posts/],
    ]) assert.throws(() => read({ adminPath: given }), (error) => problem.test(error.message), given);
    assert.throws(() => read({ adminPath: '/search', search: { address: '/search/' } }), /adminPath: \/search is the site's search page/);
  });

  test('is refused where it is a language\'s prefix on a site in several languages', () => {
    const several = { languages: ['sv_SE', 'en_GB'], types: { post: { ...types.post, address: { sv_SE: '/{slug}/', en_GB: '/{slug}/' } } } };
    assert.throws(() => siteDescription({ ...several, adminPath: '/en' }), /adminPath: \/en is the prefix of the language en_GB/);
    assert.equal(siteDescription(several).adminPath, '/admin');
  });
});

test('keeps the folder of a type\'s coming versions, and the names a coming version\'s source file holds its own keys under, from a site', () => {
  const post = (more = {}) => ({ label: 'Post', plural: 'Posts', collection: 'posts', address: '/{slug}/', elements: ['paragraph'], ...more });
  const read = (declared) => siteDescription({ language: 'en_GB', types: { post: post() }, ...declared });
  assert.throws(() => read({ types: { post: post({ collection: 'posts-coming' }) } }), /types\.post\.collection: a folder whose name ends in -coming is where a type's coming versions are kept; give the collection another name/);
  assert.throws(() => read({ taxonomies: { tag: { label: 'Tag', plural: 'Tags', collection: 'tags-coming' } } }), /taxonomies\.tag\.collection: a folder whose name ends in -coming is where a type's coming versions are kept/);
  for (const [name, holds] of [['versionOf', 'the post it is of'], ['moment', 'the moment it goes out'], ['dateByMoment', 'whether that moment dates its post']]) {
    assert.throws(() => read({ types: { post: post({ fields: { [name]: { label: 'A field', type: 'string', control: 'string' } } }) } }), (error) => error.message.includes(`types.post.fields.${name}: a coming version's source file keeps ${holds} under this name; give the field another`) || assert.fail(error.message), name);
  }
});
