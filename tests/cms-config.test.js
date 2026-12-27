// Sveltia's configuration, made from the site description: every post type and
// taxonomy gets a collection of files named by an ID, references go by that ID,
// and a sign-in can only go through Forgejo's OAuth.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { cmsConfig } from '../src/cms/config.js';
import { countryOptions } from '../src/format/countries.js';
import { siteAstroConfig } from '../src/astro/site-config.js';
import { designRatios } from '../src/design-ratios.js';
import { demoSource } from '../src/demo-source.js';
import { SCHEMA_TYPES, SEO_KEYS, siteDescription } from '../src/site-description.js';
import { declared as twoLanguagesDeclared, twoLanguages } from './lib/two-languages.js';

const file = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const place = { forgejo: 'http://localhost:4403', repository: 'lantern/source', clientId: 'the-client', site: 'http://localhost:4401' };
const description = siteDescription(JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8')));
const config = cmsConfig(description, place);
const collection = (name) => config.collections.find((one) => one.name === name);
// A field of a form, where it stands alone or in one of the form's field groups (ADR 0071).
const field = (fields, name) => fields.find((one) => one.name === name) ?? fields.filter((one) => one.name.startsWith('group-')).flatMap((one) => one.fields).find((one) => one.name === name);

test('signs in through Forgejo alone, with no token option', () => {
  assert.deepEqual(config.backend, {
    name: 'forgejo',
    repo: 'lantern/source',
    branch: 'main',
    base_url: 'http://localhost:4403',
    api_root: 'http://localhost:4403/api/v1',
    app_id: 'the-client',
    auth_methods: ['oauth'],
  });
  assert.equal(config.publish_mode, 'simple');
});

test('makes no reference to anything outside this copy of the site', () => {
  assert.deepEqual(config.media_libraries, { stock_assets: { providers: [] } });
  for (const value of [config.site_url, config.display_url, config.backend.base_url, config.backend.api_root]) {
    assert.match(value, /^http:\/\/localhost:/);
  }
});

test('names every post and term by an ID an editor cannot change', () => {
  for (const name of ['articles', 'pages', 'canvases', 'authors', 'categories', 'topics']) {
    assert.deepEqual(collection(name).slug, { template: '{{uuid_short}}', editable: false }, name);
    assert.equal(collection(name).folder, name);
    assert.equal(collection(name).create, true);
  }
});

test('makes a new post a draft, and leaves out what the intake derives', () => {
  const { fields } = collection('articles');
  assert.equal(field(fields, 'status').default, 'draft');
  assert.deepEqual(field(fields, 'status').options.map((option) => option.value), ['draft', 'scheduled', 'published']);
  assert.equal(field(fields, 'modified'), undefined);
  assert.equal(field(fields, 'oldAddresses'), undefined);
});

test('edits a body in Konzilo\'s own field, which knows what its type takes and which forms the site has', () => {
  for (const type of Object.values(description.types)) {
    const body = field(collection(type.collection).fields, 'body');
    assert.equal(body.widget, type.editor === 'structure' ? 'konzilo-structure' : 'konzilo-body', type.collection);
    assert.deepEqual(body.elements, type.elements);
    assert.deepEqual(body.forms, Object.keys(description.forms ?? {}));
    assert.deepEqual(body.editable, { forms: { contact: [] } });
    assert.equal(body.required, false);
  }
});

test('says of an article\'s body field that its text is an article\'s, whose headings a page draws smaller, and of no other', () => {
  for (const name of ['articles', 'articles-coming']) assert.equal(field(collection(name).fields, 'body').textClass, 'kz-article-body', name);
  for (const name of ['pages', 'canvases']) assert.equal(field(collection(name).fields, 'body').textClass, undefined, name);
});

test('tells a body\'s field which texts an editor may change of each form where it is placed', () => {
  const fields = [{ name: 'email', label: 'Email', kind: 'email', required: true }];
  const declared = JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
  declared.forms = { contact: { label: 'Contact', fields }, booking: { label: 'Booking', button: 'Book', editable: ['button'], fields } };
  const body = field(cmsConfig(siteDescription(declared), place).collections.find((one) => one.name === 'pages').fields, 'body');
  assert.deepEqual(body.forms, ['contact', 'booking']);
  assert.deepEqual(body.editable, { forms: { contact: [], booking: ['button'] } });
});

test('gives a body that takes post lists what a list may name, as the intake checks it, with the labels its dialog shows and the type of the post it sits in', () => {
  const page = field(collection('pages').fields, 'body');
  const dated = { date: { type: 'date', label: 'Date' }, modified: { type: 'date', label: 'Last modified' } };
  assert.deepEqual(page.lists, {
    types: {
      article: {
        label: 'Article',
        plural: 'Articles',
        taxonomies: [
          { name: 'authors', label: 'Author', plural: 'Authors', folder: 'authors' },
          { name: 'category', label: 'Category', plural: 'Categories', folder: 'categories' },
          { name: 'topics', label: 'Topic', plural: 'Topics', folder: 'topics' },
        ],
        ranks: ['category', 'topics'],
        fields: dated,
      },
      page: { label: 'Page', plural: 'Pages', taxonomies: [], ranks: [], fields: dated },
      canvas: { label: 'Canvas', plural: 'Canvases', taxonomies: [], ranks: [], fields: dated },
      report: { label: 'Report', plural: 'Reports', taxonomies: [], ranks: [], fields: { date: dated.date } },
    },
    // Konzilo's own, which every site has.
    presentations: {
      cards: { label: 'Cards', options: [] },
      featured: { label: 'Featured', options: [] },
      filtered: { label: 'Filtered', options: [{ name: 'filters', type: 'string', required: false, label: 'Filters' }] },
      rows: { label: 'Rows', options: [{ name: 'pictures', type: 'boolean', required: false, label: 'Pictures' }, { name: 'group', type: 'string', options: ['year'], required: false, label: 'Group' }] },
    },
  });
  assert.equal(page.within, 'page', 'the type of its post beside the site’s, for a list ordered as related');
  assert.equal(field(collection('articles').fields, 'body').lists, undefined, 'and one that takes none, nothing');
  assert.equal(field(collection('articles').fields, 'body').within, undefined);

  const swedish = field(cmsConfig(description, { ...place, language: 'sv' }).collections.find((one) => one.name === 'pages').fields, 'body').lists;
  assert.equal(swedish.types.article.plural, 'Artiklar');
  assert.equal(swedish.types.article.taxonomies[1].plural, 'Kategorier');
  assert.equal(swedish.types.article.fields.modified.label, 'Senast ändrad');
});

test('reads a post list\'s terms from the main language\'s folder on a site in several languages', () => {
  const { language: _one, ...declared } = JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
  declared.languages = ['sv_SE', 'en_GB'];
  const lists = field(cmsConfig(siteDescription(declared), place).collections.find((one) => one.name === 'pages').fields, 'body').lists;
  assert.equal(lists.types.article.taxonomies[1].folder, 'categories/sv-SE');
});

test('tells a body\'s field each form\'s label, and whether the site counts visits without storage, for its block menu', () => {
  const fields = [{ name: 'email', label: 'Email', kind: 'email', required: true }];
  const declared = JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
  declared.forms = { contact: { label: 'Contact us', fields }, booking: { label: 'Book a call', fields } };
  const bodyOf = (given) => field(cmsConfig(siteDescription(structuredClone(given)), place).collections.find((one) => one.name === 'pages').fields, 'body');
  assert.deepEqual(bodyOf(declared).formLabels, { contact: 'Contact us', booking: 'Book a call' });
  assert.equal(Object.hasOwn(bodyOf(declared), 'countsWithoutStorage'), false, 'a site that counts no visits so says nothing of it');
  declared.consent = { departures: [{ departure: 'statisticsWithoutStorageBeforeConsent', privacySignals: 'stop', reason: 'We count every visit, and store nothing before consent.' }] };
  assert.equal(bodyOf(declared).countsWithoutStorage, true);
  delete declared.forms;
  assert.deepEqual(bodyOf(declared).formLabels, {});
});

test('tells a body\'s field each form\'s label in the interface language where the site has that language, else in its main language', () => {
  const fields = [{ name: 'email', label: 'Email', kind: 'email', required: true }];
  const { language: _one, ...declared } = JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
  declared.languages = ['sv_SE', 'en_GB'];
  declared.forms = { contact: { label: { sv_SE: 'Kontakta oss', en_GB: 'Contact us' }, fields }, booking: { label: 'Book a call', fields } };
  const formLabels = (language) => field(cmsConfig(siteDescription(structuredClone(declared)), { ...place, language }).collections.find((one) => one.name === 'pages').fields, 'body').formLabels;
  assert.deepEqual(formLabels('en'), { contact: 'Contact us', booking: 'Book a call' });
  assert.deepEqual(formLabels('sv'), { contact: 'Kontakta oss', booking: 'Book a call' });
  // And the Site settings page each form's part by the same.
  const parts = (language) => field(cmsConfig(siteDescription(structuredClone(declared)), { ...place, language }).collections.find((one) => one.name === 'settings').files[0].fields, 'forms').fields.map(({ name, label }) => [name, label]);
  assert.deepEqual(parts('en'), [['contact', 'Contact us'], ['booking', 'Book a call']]);
  assert.deepEqual(parts('sv'), [['contact', 'Kontakta oss'], ['booking', 'Book a call']]);
  declared.languages = ['sv_SE', 'fi_FI'];
  declared.forms.contact.label = { sv_SE: 'Kontakta oss', fi_FI: 'Ota yhteyttä' };
  assert.deepEqual(formLabels('en'), { contact: 'Kontakta oss', booking: 'Book a call' });
});

test('tells a body\'s field every public host the site answers on, and what each type and taxonomy a link may lead to is called, for internal links', () => {
  const declared = JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
  declared.taxonomies.topics.address = '/topics/{slug}/';
  const body = field(cmsConfig(siteDescription(declared), place).collections.find((one) => one.name === 'articles').fields, 'body');
  assert.deepEqual(body.links, {
    hosts: ['localhost:4401', '127.0.0.1:4401', '[::1]:4401'],
    types: { article: 'Article', page: 'Page', canvas: 'Canvas', report: 'Report' },
    taxonomies: { topics: 'Topic' },
  });
  const swedish = field(cmsConfig(siteDescription(declared), { ...place, site: 'https://www.example.com', language: 'sv' }).collections.find((one) => one.name === 'articles').fields, 'body');
  assert.deepEqual(swedish.links, { hosts: ['www.example.com'], types: { article: 'Artikel', page: 'Sida', canvas: 'Arbetsyta', report: 'Rapport' }, taxonomies: { topics: 'Ämne' } });
  // A local copy by any of its names answers on the loopback's too (ADR 0002).
  const hostsFor = (site) => field(cmsConfig(siteDescription(declared), { ...place, site }).collections.find((one) => one.name === 'articles').fields, 'body').links.hosts;
  assert.deepEqual(hostsFor('http://acme.localhost:4401'), ['acme.localhost:4401', 'localhost:4401', '127.0.0.1:4401', '[::1]:4401']);
  assert.deepEqual(hostsFor('http://[::1]:4401'), ['[::1]:4401', 'localhost:4401', '127.0.0.1:4401']);
});

test('refers to a term and a parent by ID', () => {
  const category = field(collection('articles').fields, 'category');
  assert.equal(category.widget, 'relation');
  assert.equal(category.collection, 'categories');
  assert.equal(category.value_field, '{{slug}}');
  assert.equal(category.multiple, false, 'an article has one category or none');
  assert.equal(category.required, false);
  assert.equal(field(collection('articles').fields, 'topics').collection, 'topics');
  assert.equal(field(collection('articles').fields, 'topics').multiple, true);
  assert.equal(field(collection('pages').fields, 'parent').collection, 'pages');
  assert.equal(field(collection('articles').fields, 'parent'), undefined);
  assert.equal(field(collection('categories').fields, 'parent').collection, 'categories');
  assert.equal(field(collection('topics').fields, 'parent'), undefined);
});

// A relation keeps no order an editor could set, and an article's first author is its main one
// (ADR 0062), so the authors are chosen in a field of the core's own, which reads and adds to
// the authors' files where the source keeps them.
test('chooses an article\'s authors in the core\'s own field, by the folder of their files', () => {
  assert.deepEqual(field(collection('articles').fields, 'authors'), { name: 'authors', label: 'Authors', widget: 'konzilo-authors', folder: 'authors', required: false });
  const { language: _one, ...declared } = JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
  declared.languages = ['sv_SE', 'en_GB'];
  const several = cmsConfig(siteDescription(declared), place);
  const authors = field(several.collections.find((one) => one.name === 'articles').fields, 'authors');
  assert.equal(authors.folder, 'authors/sv-SE', 'where an author\'s file in the main language is, which every author has');
  assert.equal(authors.i18n, 'duplicate', 'and the same in every language');
});

test('gives the built-in types and taxonomies the core\'s labels in the interface language, and an author a biography', () => {
  // Each type's coming versions' collection is named for its type (tests/cms-config-coming.test.js).
  const labels = (made) => Object.fromEntries(made.collections.filter((one) => one.label_singular && !one.name.endsWith('-coming')).map((one) => [one.name, [one.label_singular, one.label]]));
  // The singular as Sveltia puts it in a phrase of its own (labels in phrases, below).
  assert.deepEqual(labels(config), {
    articles: ['article', 'Articles'],
    pages: ['page', 'Pages'],
    canvases: ['canvas', 'Canvases'],
    reports: ['report', 'Reports'],
    authors: ['author', 'Authors'],
    categories: ['category', 'Categories'],
    topics: ['topic', 'Topics'],
    'image-library': ['image', 'Image library'],
    'document-library': ['document', 'Document library'],
  });
  const swedish = cmsConfig(description, { ...place, language: 'sv' });
  // The sample type of the site's own by the labels the site gives it in each language.
  assert.deepEqual(Object.values(labels(swedish)).slice(0, 7), [['artikel', 'Artiklar'], ['sida', 'Sidor'], ['arbetsyta', 'Arbetsytor'], ['rapport', 'Rapporter'], ['författare', 'Författare'], ['kategori', 'Kategorier'], ['ämne', 'Ämnen']]);
  assert.equal(field(collection('articles').fields, 'authors').label, 'Authors');
  assert.equal(field(swedish.collections.find((one) => one.name === 'articles').fields, 'category').label, 'Kategori');
  assert.equal(field(collection('authors').fields, 'description').label, 'Biography');
  assert.equal(field(swedish.collections.find((one) => one.name === 'authors').fields, 'description').label, 'Biografi');
  assert.equal(field(collection('categories').fields, 'description').label, 'Description');
});

test('gives a term an image after its description, as a featured image is chosen, in authors and in a taxonomy that declares it alone', () => {
  const featured = field(collection('articles').fields, 'image');
  const image = field(collection('authors').fields, 'image');
  assert.deepEqual(collection('authors').fields.map((one) => one.name).slice(-2), ['description', 'image']);
  assert.deepEqual(image, { ...featured, label: 'Portrait', required: false });
  assert.equal(field(cmsConfig(description, { ...place, language: 'sv' }).collections.find((one) => one.name === 'authors').fields, 'image').label, 'Porträtt');
  assert.equal(image.alt, true, 'its alt text required once an image is chosen');
  for (const name of ['categories', 'topics']) assert.equal(field(collection(name).fields, 'image'), undefined, name);
  const declared = JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
  declared.types.report.fields = { ...declared.types.report.fields, regions: { taxonomy: 'region' }, places: { taxonomy: 'place' } };
  declared.taxonomies = { ...declared.taxonomies, region: { label: 'Region', plural: 'Regions', collection: 'regions', image: true }, place: { label: 'Place', plural: 'Places', collection: 'places' } };
  const own = cmsConfig(siteDescription(declared), place);
  const of = (name) => own.collections.find((one) => one.name === name).fields;
  assert.deepEqual([field(of('regions'), 'image').widget, field(of('regions'), 'image').label], [featured.widget, 'Image']);
  assert.equal(field(of('places'), 'image'), undefined);
  const { language: _one, ...several } = declared;
  several.languages = ['sv_SE', 'en_GB'];
  const inLanguages = cmsConfig(siteDescription(several), place).collections.find((one) => one.name === 'authors').fields;
  assert.equal(field(inLanguages, 'image').i18n, true, 'its alt text written in each language');
  assert.equal(field(inLanguages, 'image').chosenIn, 'sv-SE', 'the image itself chosen in the main language\'s form');
  assert.equal(field(inLanguages, 'description').i18n, true, 'and its description');
  assert.equal(image.chosenIn, undefined, 'on a site in one language, chosen where it is written');
  assert.deepEqual(['name', 'slug', 'parent'].map((name) => field(cmsConfig(siteDescription(several), place).collections.find((one) => one.name === 'categories').fields, name).i18n), [true, true, 'duplicate'], 'a name and a slug in each language');
  assert.equal(field(config.collections.find((one) => one.name === 'categories').fields, 'slug').maxlength, 240, 'the most a slug may hold, said before the save');
});

test('shows the site\'s settings and groups in one file, and a menu in its own', () => {
  const [settings] = collection('settings').files;
  assert.equal(settings.file, 'settings.json');
  // Share links' group is there where share links are, with the live preview's host.
  for (const name of ['title', 'logo', 'logoDark', 'icon', ...description.groups.map((group) => group.name).filter((name) => name !== 'shareLinks')]) {
    assert.ok(field(settings.fields, name), name);
  }
  assert.ok(field(cmsConfig(description, { ...place, preview: 'http://localhost:4404' }).collections.find((one) => one.name === 'settings').files[0].fields, 'shareLinks'));
  for (const [name, menu] of Object.entries(description.menus)) {
    const one = collection('menus').files.find((entry) => entry.name === name);
    assert.equal(one.file, `menus/${name}.json`);
    assert.equal(one.label, { main: 'Main menu', social: 'Social links' }[name]);
    assert.equal(menu.label.sv, { main: 'Huvudmeny', social: 'Sociala länkar' }[name]);
  }
});

// The services an Admin declares (ADR 0049), a plain form of their own under the site's settings
// (ADR 0029), with the fields declaredServices() checks, the id among them, which the core's own
// field keeps out of sight, and the hosts visitors reach the site on, which the check at Save
// refuses a service.
describe('the services an Admin declares', () => {
  const services = (made = config) => made.collections.find((one) => one.name === 'settings').files.find((one) => one.name === 'services');
  const list = (made) => services(made).fields[0];
  const shape = (fields) => fields.map((one) => [one.name, one.widget, ...(one.fields ? [shape(one.fields)] : []), ...(one.field ? [shape([one.field])] : [])]);

  test('are a file of their own under the site\'s settings, services.json, a list of services', () => {
    assert.deepEqual([services().file, services().format, services().label], ['services.json', 'json', 'Services']);
    assert.equal(services().fields.length, 1);
    assert.deepEqual([list().name, list().widget, list().label, list().label_singular, list().summary], ['services', 'list', 'Services', 'service', '{{fields.name}}']);
  });

  test('give each service the fields the build checks, its id in the core\'s own field', () => {
    assert.deepEqual(shape(list().fields), [
      ['id', 'konzilo-service-id'],
      ['name', 'string'],
      ['category', 'select'],
      ['provider', 'object', [['name', 'string'], ['country', 'string'], ['privacyPolicy', 'string']]],
      ['purpose', 'text'],
      ['storage', 'list', [['name', 'string'], ['kind', 'select'], ['lifetime', 'string'], ['party', 'select']]],
      ['hosts', 'object', ['scripts', 'frames', 'connections', 'images', 'styles', 'fonts'].map((kind) => [kind, 'list', [['host', 'string']]])],
      ['transfers', 'list', [['country', 'string'], ['safeguards', 'select']]],
    ]);
    const fields = Object.fromEntries(list().fields.map((one) => [one.name, one]));
    const inner = (name, member) => fields[name].fields.find((one) => one.name === member);
    const values = (field) => field.options.map((one) => one.value);
    assert.deepEqual(values(fields.category), ['functional', 'statistics', 'marketing'], 'necessary only through a departure');
    assert.deepEqual(values(inner('storage', 'kind')), ['cookie', 'localStorage', 'sessionStorage', 'other']);
    assert.deepEqual(values(inner('storage', 'party')), ['first', 'third']);
    assert.deepEqual(values(inner('transfers', 'safeguards')), ['adequacy', 'scc', 'bcr']);
    assert.equal(inner('transfers', 'safeguards').multiple, true);
    assert.equal(fields.id.required, false);
    for (const name of ['name', 'category', 'provider', 'purpose']) assert.equal(fields[name].required, true, name);
    for (const name of ['storage', 'hosts', 'transfers']) assert.equal(fields[name].required, false, name);
    assert.deepEqual(fields.category.options.map((one) => one.label), ['Functional', 'Statistics', 'Marketing']);
  });

  test('are labelled in the interface language', () => {
    const swedish = cmsConfig(description, { ...place, language: 'sv' });
    assert.deepEqual([services(swedish).label, list(swedish).label, list(swedish).label_singular], ['Tjänster', 'Tjänster', 'tjänst']);
    assert.deepEqual(list(swedish).fields.find((one) => one.name === 'category').options.map((one) => one.label), ['Funktionella', 'Statistik', 'Marknadsföring']);
  });

  test('tell the check at Save every public host the site answers on', () => {
    assert.deepEqual(config.konzilo.services, { file: 'services.json', publicHosts: ['localhost:4401', '127.0.0.1:4401', '[::1]:4401'] });
    assert.deepEqual(cmsConfig(description, { ...place, site: 'https://www.example.com' }).konzilo.services.publicHosts, ['www.example.com']);
  });
});

// The start page is chosen as the page for addresses not found is, among the site's pages, once,
// on a site in several languages too, whose start page in each language is the chosen page's
// translation in it (ADR 0033, ADR 0042).
test('lets an Admin choose a page as the start page, as the page for addresses not found, once on a site in several languages too', () => {
  const [settings] = collection('settings').files;
  const group = field(settings.fields, 'startPage');
  assert.equal(group.label, 'Start page');
  assert.deepEqual(group.fields.map(({ name, label, widget, collection: among }) => ({ name, label, widget, among })), [{ name: 'page', label: 'Start page', widget: 'relation', among: 'pages' }]);
  assert.deepEqual(field(field(settings.fields, 'notFound').fields, 'page').collection, 'pages');
  assert.equal(field(cmsConfig(description, { ...place, language: 'sv' }).collections.find((one) => one.name === 'settings').files[0].fields, 'startPage').label, 'Startsida');
  const declared = JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
  delete declared.language;
  declared.languages = ['sv_SE', 'en_GB'];
  const several = cmsConfig(siteDescription(declared), place).collections.find((one) => one.name === 'settings').files[0].fields;
  assert.equal(field(field(several, 'startPage').fields, 'page').collection, 'pages');
  assert.ok(field(several, 'notFound'));
});

// The live preview's pane beside every post's form, a post of a type without an address on a page
// of the preview's own, its body drawn by the site's design (ADR 0082), and beside the form of each
// type's coming versions (ADR 0098).
test('shows the live preview beside the form of every type, those without an address too, and of its coming versions', () => {
  const declared = JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
  declared.types.callout = { label: 'Callout', plural: 'Callouts', collection: 'callouts', elements: ['paragraph'] };
  const made = cmsConfig(siteDescription(declared), { ...place, preview: 'http://localhost:4404' });
  assert.deepEqual(made.konzilo.preview, { origin: 'http://localhost:4404', collections: ['articles', 'pages', 'canvases', 'reports', 'callouts', 'articles-coming', 'pages-coming', 'canvases-coming', 'reports-coming', 'callouts-coming'], starts: { en_GB: '/' } });
});

// The editor's link to the live preview leads elsewhere than a post's form to the start page, in
// each language under its prefix, the main language's first, and from a saved post's form to the
// post in a language's folder (ADR 0032, ADR 0042).
test('gives the link to the live preview the start page and the folder of each language, the main language\'s first', () => {
  const declared = JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
  delete declared.language;
  declared.languages = ['sv_SE', 'en_GB', 'en_US'];
  const made = cmsConfig(siteDescription(declared), { ...place, preview: 'http://localhost:4404' });
  assert.deepEqual(made.konzilo.preview.starts, { sv_SE: '/sv/', en_GB: '/en-gb/', en_US: '/en-us/' });
  assert.deepEqual(Object.keys(made.konzilo.preview.starts), ['sv_SE', 'en_GB', 'en_US']);
  assert.deepEqual(Object.entries(made.konzilo.preview.folders), [['sv_SE', 'sv-SE'], ['en_GB', 'en-GB'], ['en_US', 'en-US']]);
});

// An insert setting chooses among the posts of its one type without an address, by title, and
// offers none that is a draft; a post setting still chooses among the pages (ADR 0082).
test('lets an Admin choose an insert among its type\'s posts that are not drafts, by title, and a post as before', () => {
  const declared = JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
  declared.types.callout = { label: 'Callout', plural: 'Callouts', collection: 'callouts', elements: ['paragraph'] };
  declared.settings = { ...declared.settings, callout: { label: 'Callout', type: 'insert', control: 'insert', postType: 'callout' }, contact: { label: 'Contact', type: 'post', control: 'post' } };
  const fields = cmsConfig(siteDescription(declared), place).collections.find((one) => one.name === 'settings').files[0].fields;
  const callout = field(fields, 'callout');
  assert.deepEqual(
    [callout.widget, callout.collection, callout.value_field, callout.display_fields, callout.search_fields, callout.required, callout.allow_add, callout.filters],
    ['relation', 'callouts', '{{slug}}', ['group-name.title'], ['group-name.title'], false, false, [{ field: 'group-status.status', values: ['draft'], exclude: true }]],
  );
  const contact = field(fields, 'contact');
  assert.deepEqual([contact.widget, contact.collection, contact.filters], ['relation', 'pages', undefined]);
});

// A line under an entry, as a large menu shows it, at every depth of the menu: one line of at
// most the characters the intake takes, never required.
test('gives each entry of a menu, at every depth, a line of description, labelled in the interface language', () => {
  const descriptions = (made) => {
    const found = [];
    const walk = (fields) => {
      for (const one of fields) {
        if (one.name === 'description') found.push(one);
        if (one.fields) walk(one.fields);
      }
    };
    walk(made.collections.find((one) => one.name === 'menus').files[0].fields);
    return found;
  };
  const english = descriptions(config);
  assert.equal(english.length, 3);
  for (const one of english) {
    assert.deepEqual({ label: one.label, widget: one.widget, required: one.required, maxlength: one.maxlength }, { label: 'Description', widget: 'string', required: false, maxlength: 160 });
    assert.equal(one.hint, 'A line under the entry, which a large menu shows. Plain text, at most 160 characters.');
  }
  assert.deepEqual(descriptions(cmsConfig(description, { ...place, language: 'sv' })).map((one) => one.label), ['Beskrivning', 'Beskrivning', 'Beskrivning']);
});

// Sveltia gives a field's default to a setting the settings file lacks only where the file holds
// its group, and then writes it into the file at the next save; where the file lacks the group it
// shows a switch off and a number empty. So a setting with a default is the core's field, which
// shows Sveltia's own field with the default while the file holds nothing (ADR 0033).
test('gives each setting with a default the core\'s field for a setting, which shows Sveltia\'s own field with that default, and leaves Sveltia no default to write', () => {
  const [settings] = collection('settings').files;
  const setting = (group, ...path) => path.reduce((fields, name, at) => (at === path.length - 1 ? field(fields, name) : field(fields, name).fields), field(settings.fields, group).fields);
  const shown = (one) => ({ widget: one.widget, shows: one.field.widget, default: one.field.default });
  assert.deepEqual(shown(setting('related', 'freshness')), { widget: 'konzilo-setting', shows: 'boolean', default: true });
  assert.deepEqual(shown(setting('related', 'halfLife')), { widget: 'konzilo-setting', shows: 'number', default: 90 });
  assert.equal(setting('related', 'halfLife').field.value_type, 'int');
  assert.deepEqual(shown(setting('ai', 'home', 'markdown')), { widget: 'konzilo-setting', shows: 'boolean', default: true });
  assert.deepEqual(shown(setting('ai', 'types', 'page', 'llmsFull')), { widget: 'konzilo-setting', shows: 'boolean', default: true }, 'the default for its type');
  assert.deepEqual(shown(setting('feeds', 'item')), { widget: 'konzilo-setting', shows: 'select', default: 'The summary' });
  assert.deepEqual(shown(setting('search', 'separator')), { widget: 'konzilo-setting', shows: 'string', default: '–' });
  // Its label and help are where Sveltia shows a field's, and it is never required.
  const freshness = setting('related', 'freshness');
  assert.deepEqual([freshness.label, freshness.hint, freshness.required], ['Freshness', freshness.field.hint, false]);
  assert.ok(freshness.hint);
  // A setting without a default is Sveltia's own field, as before.
  assert.equal(setting('search', 'description').widget, 'text');
  assert.equal(setting('tagManager', 'site').widget, 'number');
  // Nothing in the settings file has a default that Sveltia would write into it.
  const defaults = [];
  const walk = (fields, at) => {
    for (const one of fields) {
      if ('default' in one) defaults.push(`${at}${one.name}`);
      if (one.fields) walk(one.fields, `${at}${one.name}.`);
    }
  };
  walk(settings.fields, '');
  assert.deepEqual(defaults, []);
});

test('keeps what the published files never hold out of the form', () => {
  assert.doesNotMatch(JSON.stringify(config), /"recipients"|"retention"/);
});

// A form's recipients are where its visitors' messages go, and its retention how long they are
// kept, which an Admin keeps in the service, on the Mail page, and no file of the site's holds
// (ADR 0044).
test('declares no recipients or retention in any settings group, and so in no file of the source', () => {
  const groups = JSON.parse(readFileSync(file('src/format/settings-groups.json'), 'utf8'));
  assert.doesNotMatch(JSON.stringify(groups), /recipient|retention/i);
  for (const language of ['en', 'sv']) {
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(file(`src/catalogues/${language}.json`), 'utf8'))).filter((name) => name.startsWith('settings.') && /recipient|retention/i.test(name)), [], language);
  }
});

test('gives a field only a plain value as its default, which is all Sveltia takes, and a field group its fields\' defaults', () => {
  const plainValue = (value) => ['string', 'number', 'boolean'].includes(typeof value);
  const walk = (fields) => {
    for (const one of fields) {
      if ('default' in one && one.widget === 'konzilo-group') assert.deepEqual(one.default, Object.fromEntries(one.fields.filter((member) => 'default' in member).map((member) => [member.name, member.default])), one.name);
      else if ('default' in one) assert.ok(plainValue(one.default), one.name);
      if (one.fields) walk(one.fields);
    }
  };
  for (const { fields, files } of config.collections) {
    if (fields) walk(fields);
    for (const one of files ?? []) walk(one.fields);
  }
});

// The Submissions page (ADR 0045) is the editor's on a site that declares a form, and on no other.
test('tells the editor whether the site takes forms, so that it shows the Submissions page', () => {
  assert.equal(config.konzilo.forms, true);
  const declared = JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
  delete declared.forms;
  for (const type of Object.values(declared.types)) type.elements = type.elements.filter((element) => element !== 'form');
  assert.equal(Object.hasOwn(cmsConfig(siteDescription(declared), place).konzilo, 'forms'), false);
});

// The *Searches without results* page (ADR 0053) is the editor's on a site with search, and on no
// other, which has no search to count.
test('tells the editor whether the site has search, so that it shows the Searches without results page', () => {
  assert.equal(config.konzilo.search, true);
  const declared = JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
  delete declared.search;
  assert.equal(Object.hasOwn(cmsConfig(siteDescription(declared), place).konzilo, 'search'), false);
});

describe('the interface language', () => {
  const declared = () => JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
  const swedish = siteDescription({ ...declared(), language: 'sv_SE' });
  const title = (made) => field(made.collections.find((one) => one.name === 'pages').fields, 'title').label;

  test('takes the core\'s labels in the site\'s interface language, or in the one it is made for, and says which', () => {
    assert.equal(title(cmsConfig(swedish, place)), 'Titel');
    assert.equal(cmsConfig(swedish, place).konzilo.language, 'sv');
    assert.equal(title(cmsConfig(swedish, { ...place, language: 'en' })), 'Title');
    assert.equal(cmsConfig(swedish, { ...place, language: 'en' }).konzilo.language, 'en');
    assert.equal(title(config), 'Title');
    assert.equal(config.konzilo.language, 'en');
    assert.equal(title(cmsConfig(siteDescription({ ...declared(), interfaceLanguage: 'sv' }), place)), 'Titel');
  });

  test('shows a site\'s own label given by language in the interface language, and one given as one text in every language', () => {
    const given = declared();
    given.language = 'sv_SE';
    given.types.article.label = { en: 'Article', sv: 'Artikel' };
    given.types.article.plural = { en: 'Articles', sv: 'Artiklar' };
    given.types.article.fields = { size: { label: { en: 'Size', sv: 'Storlek' }, type: 'string', control: 'text' } };
    given.taxonomies.category.label = { en: 'Section', sv: 'Avdelning' };
    given.taxonomies.category.plural = { en: 'Sections', sv: 'Avdelningar' };
    given.taxonomies.topics.plural = 'Tags';
    given.menus.main.label = { en: 'Main menu', sv: 'Huvudmeny' };
    given.settings.footerText.label = { en: 'Footer text', sv: 'Sidfotstext' };
    given.components = { 'site-card': { label: { en: 'Card', sv: 'Kort' }, form: 'container', body: 'blocks', attributes: { tone: { type: 'string', label: { en: 'Tone', sv: 'Ton' } } } } };
    const site = siteDescription(given);
    for (const [language, words] of [
      ['sv', { articles: 'Artiklar', article: 'Artikel', size: 'Storlek', section: 'Avdelning', sections: 'Avdelningar', pages: 'Sidor', menu: 'Huvudmeny', footer: 'Sidfotstext', card: 'Kort', tone: 'Ton' }],
      ['en', { articles: 'Articles', article: 'Article', size: 'Size', section: 'Section', sections: 'Sections', pages: 'Pages', menu: 'Main menu', footer: 'Footer text', card: 'Card', tone: 'Tone' }],
    ]) {
      const made = cmsConfig(site, { ...place, language });
      const one = (name) => made.collections.find((each) => each.name === name);
      assert.equal(one('articles').label, words.articles, language);
      assert.equal(one('articles').label_singular, words.article.toLowerCase(), language, 'as Sveltia puts it in a phrase');
      assert.equal(field(one('articles').fields, 'size').label, words.size, language);
      assert.equal(field(one('articles').fields, 'category').label, words.section, language);
      assert.equal(one('categories').label, words.sections, language);
      assert.equal(one('pages').label, words.pages, language, 'the core\'s, where the site gives none');
      assert.equal(one('menus').files[0].label, words.menu, language);
      assert.equal(field(one('settings').files[0].fields, 'footerText').label, words.footer, language);
      assert.equal(made.konzilo.components['site-card'].label, words.card, language);
      assert.equal(made.konzilo.components['site-card'].attributes.tone.label, words.tone, language);
      // One text is the same in every language.
      assert.equal(one('topics').label, 'Tags', language);
    }
  });

  test('keeps the defaults that visitors read in the content\'s language, whatever the interface language', () => {
    const consentOf = (made) => field(made.collections.find((one) => one.name === 'settings').files[0].fields, 'consent').fields;
    for (const language of ['sv', 'en']) {
      const one = consentOf(cmsConfig(siteDescription({ ...declared(), language: 'sv_SE', interfaceLanguage: 'en' }), { ...place, language }));
      assert.equal(field(one, 'bannerTitle').field.default, 'Din integritet', language);
      assert.equal(field(one, 'placeholderQuestion').field.default, 'Vill du låta {service} spela upp det här innehållet?', language);
      const { language: _, ...inOne } = declared();
      const several = consentOf(cmsConfig(siteDescription({ ...inOne, languages: ['sv_SE', 'en_GB'] }), { ...place, language }));
      assert.deepEqual(field(several, 'bannerTitle').fields.map((each) => [each.name, each.field.default]), [['sv_SE', 'Din integritet'], ['en_GB', 'Your privacy']], language);
    }
    const english = consentOf(cmsConfig(siteDescription({ ...declared(), language: 'en_GB', interfaceLanguage: 'sv' }), place));
    assert.equal(field(english, 'bannerTitle').field.default, 'Your privacy');
  });

  test('shows the banner\'s text with no default, since the banner writes it from the services\' facts where it is empty, and says so in the interface language', () => {
    const consentOf = (made) => field(made.collections.find((one) => one.name === 'settings').files[0].fields, 'consent').fields;
    for (const [language, hint] of [['sv', /^Lämnas den tom skrivs bannerns text utifrån fakta om de tjänster som ber om samtycke/], ['en', /^Left empty, the banner’s text is written from the facts of the services that ask for consent/]]) {
      const text = field(consentOf(cmsConfig(siteDescription({ ...declared(), language: 'sv_SE', interfaceLanguage: 'en' }), { ...place, language })), 'bannerText');
      assert.equal(text.widget, 'text', language);
      assert.equal('default' in text, false, language);
      assert.match(text.hint, hint, language);
    }
  });

  test('shows the core\'s settings groups in the interface language, Breadcrumbs among them, with their headings, labels and help', () => {
    const breadcrumbs = (language) => {
      const made = cmsConfig(swedish, { ...place, language });
      const group = field(made.collections.find((one) => one.name === 'settings').files[0].fields, 'breadcrumbs');
      const article = field(field(group.fields, 'types').fields, 'article');
      const current = field(article.fields, 'current');
      return { heading: group.label, description: group.hint, label: current.label, help: current.hint };
    };
    assert.deepEqual(breadcrumbs('sv'), {
      heading: 'Brödsmulor',
      description: 'Om en sidas brödsmulor slutar med sidan själv, per typ. Den strukturerade datan har alltid med sidan själv; en sida direkt under startsidan har inga brödsmulor utan den.',
      label: 'Sidan själv sist',
      help: 'När den är av slutar brödsmulorna på nivån ovanför sidan, utom när sidans fält Brödsmula är ifyllt.',
    });
    assert.deepEqual(breadcrumbs('en'), {
      heading: 'Breadcrumbs',
      description: 'Whether a page’s breadcrumbs end with the page itself, by type. The structured data always holds the page itself; a page right under the start page has no breadcrumbs without it.',
      label: 'The page itself last',
      help: 'Off, the breadcrumbs end at the level above the page, unless the page’s field Breadcrumb is filled in.',
    });
  });

  test('shows the meta line\'s format by type, in the interface language, the article\'s default in the content\'s language, none for a page, and no format for a canvas', () => {
    for (const [language, heading] of [['sv', 'Metarad'], ['en', 'Meta line']]) {
      const made = cmsConfig(swedish, { ...place, language });
      const group = field(made.collections.find((one) => one.name === 'settings').files[0].fields, 'metaLine');
      const format = (type) => field(field(field(group.fields, 'types').fields, type).fields, 'format');
      assert.equal(group.label, heading, language);
      // The article's, which has a default, in the core's field for a setting, which shows Sveltia's.
      const { label, field: shown } = format('article');
      assert.deepEqual({ label, widget: shown.widget, default: shown.default }, { label: 'Format', widget: 'string', default: 'Av {authors}, publicerad den {date} under {category}' }, language);
      assert.deepEqual([format('page').widget, format('page').default], ['string', undefined], language);
      assert.equal(field(field(group.fields, 'types').fields, 'canvas'), undefined, `${language}: a canvas is its body alone`);
    }
  });

  test('offers each type\'s structured data types in the settings, its default first and chosen', () => {
    const made = cmsConfig(swedish, { ...place, language: 'en' });
    const group = field(made.collections.find((one) => one.name === 'settings').files[0].fields, 'search');
    // Each has a default, so it is the core's field for a setting, which shows Sveltia's select.
    const schema = (type) => {
      const one = field(field(field(group.fields, 'types').fields, type).fields, 'schema');
      assert.equal(one.widget, 'konzilo-setting', type);
      return one.field;
    };
    const every = ['WebPage', 'AboutPage', 'ContactPage', 'CollectionPage', 'Article', 'BlogPosting', 'NewsArticle'];
    assert.equal(schema('article').widget, 'select');
    assert.deepEqual(schema('article').options.map(({ value }) => value), ['Article', 'BlogPosting', 'NewsArticle']);
    assert.equal(schema('article').default, 'Article');
    for (const type of ['page', 'canvas']) {
      assert.deepEqual(schema(type).options.map(({ value }) => value), every, type);
      assert.equal(schema(type).default, 'WebPage', type);
    }
    assert.deepEqual(schema('article').options[1], { value: 'BlogPosting', label: 'BlogPosting' });
  });

  test('shows the half-life of related posts among the settings groups in the interface language, with its default, and the switch for freshness', () => {
    const related = (language) => {
      const made = cmsConfig(swedish, { ...place, language });
      const group = field(made.collections.find((one) => one.name === 'settings').files[0].fields, 'related');
      // Each in the core's field for a setting, which shows Sveltia's own field with its default.
      const setting = (name) => {
        const { label, field: shown } = field(group.fields, name);
        return { label, widget: shown.widget, default: shown.default };
      };
      return { heading: group.label, freshness: setting('freshness'), halfLife: setting('halfLife') };
    };
    assert.deepEqual(related('sv'), {
      heading: 'Relaterade inlägg',
      freshness: { label: 'Färskhet', widget: 'boolean', default: true },
      halfLife: { label: 'Halveringstid i dagar', widget: 'number', default: 90 },
    });
    assert.deepEqual(related('en'), {
      heading: 'Related posts',
      freshness: { label: 'Freshness', widget: 'boolean', default: true },
      halfLife: { label: 'Half-life in days', widget: 'number', default: 90 },
    });
  });

  // The longest side and quality an upload is converted to in the browser, from 1, and
  // the quality to 100, as Sveltia's own number field holds them.
  test('shows how images are converted before they are uploaded among the settings groups, with their defaults and their bounds', () => {
    const upload = (language) => {
      const made = cmsConfig(swedish, { ...place, language });
      const group = field(made.collections.find((one) => one.name === 'settings').files[0].fields, 'imageUpload');
      const setting = (name) => {
        const { label, field: shown } = field(group.fields, name);
        return { label, widget: shown.widget, default: shown.default, min: shown.min, max: shown.max };
      };
      return { heading: group.label, longestSide: setting('longestSide'), quality: setting('quality') };
    };
    assert.deepEqual(upload('en'), {
      heading: 'Image uploads',
      longestSide: { label: 'Longest side in pixels', widget: 'number', default: 3840, min: 1, max: 16383 },
      quality: { label: 'Quality', widget: 'number', default: 90, min: 1, max: 100 },
    });
    assert.deepEqual(upload('sv'), {
      heading: 'Bilduppladdning',
      longestSide: { label: 'Längsta sida i pixlar', widget: 'number', default: 3840, min: 1, max: 16383 },
      quality: { label: 'Kvalitet', widget: 'number', default: 90, min: 1, max: 100 },
    });
  });

  test('shows every settings text of the catalogues in the settings groups, and in Swedish nothing beside them but the site\'s own', () => {
    const given = declared();
    given.forms = { contact: { label: 'Contact', fields: [{ name: 'email', label: 'Email', kind: 'email', required: true }] } };
    // A job posting's, an event's and an office's types, whose structured data types the Admin's setting per type names.
    given.types.event = { label: 'Event', plural: 'Events', collection: 'events', address: '/events/{slug}/', elements: ['paragraph'], structuredDataTypes: ['Event'], fields: { starts: { label: 'Starts', type: 'moment', control: 'moment' }, stream: { label: 'Stream', type: 'string', control: 'text' } }, structuredData: { startDate: 'starts', location: { url: 'stream' } } };
    given.types.vacancy = { label: 'Vacancy', plural: 'Vacancies', collection: 'vacancies', address: '/jobs/{slug}/', elements: ['paragraph'], structuredDataTypes: ['JobPosting'], fields: { date: {}, office: { label: 'Office', type: 'post', control: 'post', postTypes: ['office'], most: 1 } }, structuredData: { jobLocation: { office: 'office' } } };
    given.types.office = { label: 'Office', plural: 'Offices', collection: 'offices', address: '/offices/{slug}/', elements: ['paragraph'], structuredDataTypes: ['LocalBusiness'], fields: { city: { label: 'City', type: 'string', control: 'text' } }, structuredData: { address: { addressLocality: 'city' } } };
    const site = siteDescription(given);
    const catalogue = (language) => JSON.parse(readFileSync(file(`src/catalogues/${language}.json`), 'utf8'));
    const groupsIn = (language) => {
      const fields = cmsConfig(site, { ...place, preview: 'http://localhost:4404', language }).collections.find((one) => one.name === 'settings').files[0].fields;
      return fields.filter((one) => site.groups.some((group) => group.name === one.name));
    };
    const shown = (fields, texts = new Set()) => {
      for (const one of fields) {
        texts.add(one.label);
        if (one.hint) texts.add(one.hint);
        for (const option of one.options ?? []) texts.add(option.label);
        if (one.fields) shown(one.fields, texts);
        if (one.field) shown([one.field], texts);
      }
      return texts;
    };
    for (const language of ['en', 'sv']) {
      const texts = shown(groupsIn(language));
      const settings = Object.entries(catalogue(language)).filter(([name]) => name.startsWith('settings.'));
      // A hint may go on to name a ceiling the server sets, as share links' do.
      assert.deepEqual(settings.filter(([, one]) => ![...texts].some((shownText) => shownText === one || shownText?.startsWith?.(`${one} `))), [], `${language}: settings texts the form does not show`);
    }
    const swedish = new Set(Object.values(catalogue('sv')));
    // A label the site gives by language is the site's own in each.
    const own = new Set([...Object.values(site.types).flatMap((type) => (typeof type.plural === 'object' ? Object.values(type.plural) : [type.plural])), ...Object.values(site.forms).map((form) => form.label)]);
    // Or a hint of the catalogue's that names the server's ceiling in the catalogue's words.
    const ceiling = new RegExp(`^${catalogue('sv')['form.shareLinksCeiling'].replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace('{days}', '[0-9]+')}$`);
    const withCeiling = (one) => [...swedish].some((text) => one.startsWith(`${text} `) && ceiling.test(one.slice(text.length + 1)));
    // Or a country's name, which Intl gives in Swedish (format/countries.js).
    const countries = new Set(countryOptions('sv').map(({ label }) => label));
    assert.deepEqual([...shown(groupsIn('sv'))].filter((one) => !swedish.has(one) && !own.has(one) && !withCeiling(one) && !countries.has(one)), [], 'texts in neither the Swedish catalogue nor the site description');
  });

  test('labels a select\'s options in the interface language and keeps their values, and keeps each default visitors read in the content\'s language', () => {
    for (const [language, labels] of [['sv', ['Sammanfattningen', 'Hela texten']], ['en', ['The summary', 'The whole text']]]) {
      const groups = cmsConfig(description, { ...place, language }).collections.find((one) => one.name === 'settings').files[0].fields;
      const item = field(field(groups, 'feeds').fields, 'item').field;
      assert.deepEqual(item.options, [{ value: 'The summary', label: labels[0] }, { value: 'The whole text', label: labels[1] }], language);
      assert.equal(item.default, 'The summary', language);
      assert.equal(field(field(groups, 'consent').fields, 'bannerTitle').field.default, 'Your privacy', language);
    }
  });

  test('is written by konzilo-cms beside the site\'s own: one configuration in each language the interface comes in', (t) => {
    const folder = mkdtempSync(join(tmpdir(), `konzilo-cms-${process.pid}-`));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    const site = join(folder, 'site');
    mkdirSync(site);
    writeFileSync(join(site, 'site-description.json'), JSON.stringify({ ...declared(), language: 'sv_SE' }));
    const ran = spawnSync(process.execPath, [file('bin/konzilo-cms.js'), site, join(folder, 'out/config.json')], {
      encoding: 'utf8',
      env: { ...process.env, KONZILO_FORGEJO_ORIGIN: 'http://localhost:1', KONZILO_SITE_ORIGIN: 'http://localhost:2', KONZILO_REPOSITORY: 'a/b', KONZILO_OAUTH_CLIENT: 'c' },
    });
    assert.equal(ran.status, 0, ran.stderr);
    const written = (name) => JSON.parse(readFileSync(join(folder, 'out', name), 'utf8'));
    assert.deepEqual(readdirSync(join(folder, 'out')).sort(), ['config.en.json', 'config.json', 'config.sv.json']);
    assert.equal(written('config.json').konzilo.language, 'sv');
    assert.equal(title(written('config.json')), 'Titel');
    assert.equal(title(written('config.sv.json')), 'Titel');
    assert.equal(title(written('config.en.json')), 'Title');
    assert.equal(written('config.en.json').konzilo.language, 'en');
  });
});

test('writes each language in a folder of its own on a site in several', () => {
  const { language: _one, ...declared } = JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
  declared.languages = ['sv_SE', 'en_GB'];
  for (const type of Object.values(declared.types)) {
    if (typeof type.address === 'string') type.address = { sv_SE: type.address, en_GB: type.address.replace(/^\/(?=[a-z]+\/)/, '/en-') };
  }
  const several = cmsConfig(siteDescription(declared), place);
  assert.deepEqual(several.i18n.locales, ['sv-SE', 'en-GB']);
  assert.equal(several.i18n.default_locale, 'sv-SE');
  assert.equal(several.i18n.canonical_slug.key, 'translationKey');
  const { fields } = several.collections[0];
  assert.equal(field(fields, 'title').i18n, true);
  assert.equal(field(fields, 'status').i18n, true);
  // Each language's form offers its own language's terms to a trigger.
  const inEach = (collection) => [`${collection}/sv-SE`, { 'sv-SE': `${collection}/sv-SE`, 'en-GB': `${collection}/en-GB` }];
  assert.deepEqual(field(fields, 'triggers').taxonomies.map(({ folder, folders }) => [folder, folders]), [inEach('authors'), inEach('categories'), inEach('topics')]);
});

// Sveltia draws a post's languages in two panes, each a language's form or the preview, and opens
// the main language's on the left, as the configuration's first and default language (ADR 0064).
test('keeps the main language first on a site in three, and gives a site in one no languages at all', () => {
  const inThree = twoLanguagesDeclared();
  inThree.languages = [...inThree.languages, 'de_DE'];
  for (const kind of [...Object.values(inThree.types), ...Object.values(inThree.taxonomies)]) {
    if (typeof kind.address === 'object' && kind.address !== null) kind.address = { ...kind.address, de_DE: `/de${kind.address.en_GB}` };
  }
  // A form's text given by locale gives one in every language (ADR 0045), and so does the search
  // page's and a feed's address (ADR 0042), the German its English.
  const inGerman = (value) => {
    if (Array.isArray(value)) return value.map(inGerman);
    if (typeof value !== 'object' || value === null) return value;
    if (typeof value.en_GB === 'string' && typeof value.sv_SE === 'string') return { ...value, de_DE: value.en_GB };
    return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, inGerman(one)]));
  };
  if (inThree.forms) inThree.forms = inGerman(inThree.forms);
  if (inThree.search) inThree.search = inGerman(inThree.search);
  for (const kind of [...Object.values(inThree.types), ...Object.values(inThree.taxonomies)]) {
    if (kind.feed) kind.feed = inGerman(kind.feed);
  }
  const three = cmsConfig(siteDescription(inThree), place);
  assert.deepEqual(three.i18n.locales, ['en-GB', 'sv-SE', 'de-DE']);
  assert.equal(three.i18n.default_locale, 'en-GB');
  // Nothing of the panes is the configuration's: a site in one language has no i18n, which leaves
  // Sveltia's panes and the core's menu of the preview as a site in one language has them.
  assert.ok(!JSON.stringify(config).includes('"i18n"'));
});

test('every file of the demo source fits the collections, by ID', () => {
  const files = demoSource(description, file('site-template/demo-content'));
  const paths = files.map((one) => one.path);
  assert.ok(paths.includes('settings.json'));
  assert.ok(paths.includes('menus/main.json'));
  assert.ok(paths.some((path) => /^media\/.+\.webp$/.test(path)));
  assert.equal(paths.includes('consent.json'), false, 'the intake makes that');
  const posts = files.filter((one) => /^(articles|pages)\//.test(one.path));
  assert.equal(posts.length, 16);
  for (const post of posts) assert.match(post.path, /^(articles|pages)\/[0-9a-f]{12}\.md$/);
  assert.deepEqual(posts.filter((one) => /\nstatus: "draft"\n/.test(one.content)).map((one) => /\ntitle: "(.*)"\n/.exec(`\n${one.content}`)[1]), ['Distant workshops and the river']);

  const terms = new Set(files.filter((one) => one.path.startsWith('categories/')).map((one) => /([0-9a-f]{12})\.json$/.exec(one.path)[1]));
  const article = posts.find((one) => one.content.includes('title: "Quiet harbours and the lantern"')).content;
  assert.match(article, /\nslug: "quiet-harbours-and-the-lantern"\n/);
  assert.match(article, /\nstatus: "published"\n/);
  assert.doesNotMatch(article, /\nmodified:/);
  const categories = JSON.parse(/\ncategory: (\[.*\])\n/.exec(article)[1]);
  assert.equal(categories.length, 1);
  for (const id of categories) assert.ok(terms.has(id), id);
  assert.match(article, /\nimage: \{"src":"\/media\/quiet-harbours-and-the-lantern-737b017c8a\.webp",/);
});

test('gives a child page its parent by ID, and gives the same files each time', () => {
  const files = demoSource(description, file('site-template/demo-content'));
  const child = files.find((one) => one.path.startsWith('pages/') && one.content.includes('title: "Bright librarys and the bridge"'));
  const parent = files.find((one) => one.path.startsWith('pages/') && one.content.includes('title: "Northern orchards and the lantern"'));
  const parentId = /([0-9a-f]{12})\.md$/.exec(parent.path)[1];
  assert.match(child.content, new RegExp(`\\nparent: "${parentId}"\\n`));
  assert.deepEqual(demoSource(description, file('site-template/demo-content')).map((one) => one.path), files.map((one) => one.path));
});

test('makes nothing from inside another\'s form, but for a post\'s category and topics', () => {
  const allowed = [];
  const walk = (fields) => {
    for (const one of fields ?? []) {
      if (one.widget === 'relation' && one.allow_add !== false) allowed.push(one.name);
      walk(one.fields);
    }
  };
  for (const entry of config.collections) {
    walk(entry.fields);
    for (const file of entry.files ?? []) walk(file.fields);
  }
  assert.deepEqual([...new Set(allowed)].sort(), ['category', 'topics']);
});

test('holds search and sharing in closed parts, each key once, with nothing required', () => {
  for (const type of Object.values(description.types)) {
    const seo = field(collection(type.collection).fields, 'seo');
    if (!seo) continue;
    assert.equal(seo.accordion, true);
    assert.equal(seo.collapsed, true);
    assert.equal(seo.required, false);
    assert.deepEqual(seo.fields.map((part) => part.name), ['search', 'sharing', 'advanced']);
    const keys = seo.fields.flatMap((part) => {
      assert.equal(part.accordion, true);
      assert.equal(part.collapsed, true);
      assert.equal(part.required, false);
      return part.fields.map((one) => {
        assert.equal(one.required, false);
        return one.name;
      });
    });
    assert.deepEqual([...keys].sort(), [...SEO_KEYS].sort());
    assert.deepEqual(field(field(seo.fields, 'advanced').fields, 'schema').options, [...SCHEMA_TYPES]);
    // What the field holds is a name: the levels themselves follow from where the post sits.
    const breadcrumb = field(field(seo.fields, 'search').fields, 'breadcrumb');
    assert.equal(breadcrumb.label, 'Name in breadcrumbs');
    assert.match(breadcrumb.hint, /instead of the label a menu gives the post, or its title/i);
    assert.match(breadcrumb.hint, /follow/i);
  }
});

describe('the canonical address', () => {
  const declared = () => JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
  const canonicalOf = (made, name) => field(field(made.collections.find((one) => one.name === name).fields, 'search').fields, 'canonical');

  test('is a field of search, after the description, which shows the post\'s own address from its type\'s address and its slug while it is empty', () => {
    assert.deepEqual(field(collection('articles').fields, 'search').fields.map((one) => one.name), ['title', 'description', 'canonical', 'noindex', 'nofollow']);
    const canonical = canonicalOf(config, 'articles');
    assert.equal(canonical.label, 'Canonical address');
    assert.equal(canonical.required, false);
    assert.equal(canonical.widget, 'konzilo-text');
    assert.equal(canonical.fallback, 'ownAddress');
    assert.equal(canonical.address, '/{slug}/');
    assert.equal(canonicalOf(config, 'pages').address, '/pages/{path}/');
    assert.equal(canonical.placeholder, 'The post’s own address');
    assert.match(canonical.hint, /published elsewhere first/);
  });

  test('takes a whole http:// or https:// address alone, and says so', () => {
    const [source, words] = canonicalOf(config, 'articles').pattern;
    const pattern = new RegExp(source);
    for (const address of ['https://elsewhere.example.org/the-original/', 'http://elsewhere.example.org', 'https://elsewhere.example.org:8443/a?b=c#d']) assert.ok(pattern.test(address), address);
    for (const address of ['the-original/', '/the-original/', '//elsewhere.example.org/', 'ftp://elsewhere.example.org/', 'https://', 'https://elsewhere.example.org/the original/', 'https://keeper@elsewhere.example.org/']) assert.ok(!pattern.test(address), address);
    assert.equal(words, 'Write a whole web address, starting with https:// or http://, such as https://www.example.com/the-original/.');
  });

  test('on a site in several languages shows the address in the language of the pane, after its prefix', () => {
    const given = declared();
    delete given.language;
    given.languages = ['sv_SE', 'en_GB'];
    given.types.page.address = { sv_SE: '/sidor/{path}/', en_GB: '/pages/{path}/' };
    const made = cmsConfig(siteDescription(given), place);
    assert.deepEqual(canonicalOf(made, 'articles').address, { 'sv-SE': '/sv/{slug}/', 'en-GB': '/en/{slug}/' });
    assert.deepEqual(canonicalOf(made, 'pages').address, { 'sv-SE': '/sv/sidor/{path}/', 'en-GB': '/en/pages/{path}/' });
  });

  test('on a site in several languages gives the slug\'s link the address in the language of the pane, as the canonical address has it', () => {
    const given = declared();
    delete given.language;
    given.languages = ['sv_SE', 'en_GB'];
    given.types.page.address = { sv_SE: '/sidor/{path}/', en_GB: '/pages/{path}/' };
    const made = cmsConfig(siteDescription(given), place);
    const slugOf = (name) => field(made.collections.find((one) => one.name === name).fields, 'slug');
    assert.deepEqual(slugOf('articles').address, { 'sv-SE': '/sv/{slug}/', 'en-GB': '/en/{slug}/' });
    assert.deepEqual(slugOf('pages').address, { 'sv-SE': '/sv/sidor/{path}/', 'en-GB': '/en/pages/{path}/' });
    // A site in one language keeps its slug as it was: its type's address, and no language.
    const alone = field(collection('pages').fields, 'slug');
    assert.equal(alone.address, '/pages/{path}/');
    assert.equal(alone.i18n, undefined);
  });

  test('of a type whose address holds a term names the field and the term files the form reads it from, as the slug\'s link does', () => {
    const given = declared();
    given.types.article.address = '/{category}/{year}/{slug}/';
    const made = cmsConfig(siteDescription(given), place);
    const articles = made.collections.find((one) => one.name === 'articles').fields;
    for (const one of [canonicalOf(made, 'articles'), field(articles, 'slug')]) {
      assert.equal(one.address, '/{category}/{year}/{slug}/');
      assert.deepEqual(one.addressTerms, [{ name: 'category', collection: 'categories' }]);
      assert.equal(one.termFolder, null);
    }
    assert.equal(canonicalOf(config, 'articles').addressTerms, undefined);
    const several = declared();
    several.types.article.address = '/{category}/{slug}/';
    delete several.language;
    several.languages = ['sv_SE', 'en_GB'];
    assert.equal(canonicalOf(cmsConfig(siteDescription(several), place), 'articles').termFolder, 'sv-SE');
  });

  test('is in the interface language', () => {
    const swedish = cmsConfig(siteDescription({ ...declared(), language: 'sv_SE' }), place);
    const canonical = canonicalOf(swedish, 'articles');
    assert.equal(canonical.label, 'Kanonisk adress');
    assert.equal(canonical.placeholder, 'Inläggets egen adress');
    assert.equal(canonical.pattern[1], 'Skriv en hel webbadress som börjar med https:// eller http://, till exempel https://www.example.com/originalet/.');
  });
});

test('says where the live preview is, and which collections have pages to show there', () => {
  const given = cmsConfig(description, { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2', preview: 'http://localhost:3' });
  const withPages = Object.values(description.types).filter((type) => type.address).map((type) => type.collection);
  const { groups: _groups, collectionGroups: _listed, forms: _forms, search: _search, services: _services, languages: _languages, adminPaths: _adminPaths, components: _components, ...konzilo } = given.konzilo;
  assert.deepEqual(konzilo, { language: 'en', timeZone: 'UTC', preview: { origin: 'http://localhost:3', collections: [...withPages, ...withPages.map((collection) => `${collection}-coming`)], starts: { en_GB: '/' } }, shares: true });
  assert.ok(withPages.length > 0);
  const { groups: _none, collectionGroups: _shown, forms: _taken, search: _searched, services: _declared, languages: _named, adminPaths: _paths, components: _had, ...without } = cmsConfig(description, { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' }).konzilo;
  assert.deepEqual(without, { language: 'en', timeZone: 'UTC' });
});

// Share links (ADR 0032) open on the live preview's host: each post's form has their field beside its
// status, after the list of its coming versions, where this copy has that host, which writes nothing
// to the post's file, and none where not.
test('gives each post\'s form its share links beside its status, where the live preview has a host', () => {
  const place = { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' };
  const names = (config) => config.collections.filter((one) => Object.values(description.types).some((type) => type.collection === one.name)).map((one) => one.fields.map((made) => made.name));
  for (const fields of names(cmsConfig(description, { ...place, preview: 'http://localhost:3' }))) {
    assert.deepEqual(fields.slice(fields.indexOf('group-status') + 1, fields.indexOf('group-status') + 3), ['konzilo-coming-versions', 'konzilo-shares'], fields.join(' '));
  }
  const shares = cmsConfig(description, { ...place, preview: 'http://localhost:3' }).collections[0].fields.find((made) => made.name === 'konzilo-shares');
  assert.deepEqual({ ...shares, i18n: undefined }, { name: 'konzilo-shares', label: 'Share links', widget: 'konzilo-shares', required: false, languages: [], i18n: undefined });
  for (const fields of names(cmsConfig(description, place))) assert.ok(!fields.includes('konzilo-shares'));
});

// The server allows both kinds of share link, personal links alone, or none (ADR 0032): with
// none, no form has the field, while the Share links page lists the personal links' records an
// earlier setting left, for as long as they are kept, which the service alone knows.
test('gives no form its share links where the server allows none, and keeps the Share links page', () => {
  const place = { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2', preview: 'http://localhost:3' };
  const has = (config) => config.collections.some((one) => (one.fields ?? []).some((made) => made.name === 'konzilo-shares'));
  assert.ok(has(cmsConfig(description, { ...place, shareLinks: { kinds: ['personal'], ceilings: { days: 30, recordDays: null } } })));
  assert.ok(!has(cmsConfig(description, { ...place, shareLinks: { kinds: [], ceilings: { days: 30, recordDays: null } } })));
  assert.equal(cmsConfig(description, { ...place, shareLinks: { kinds: ['personal'], ceilings: { days: 30, recordDays: null } } }).konzilo.shares, true, 'and the Share links page lists them');
  assert.equal(cmsConfig(description, { ...place, shareLinks: { kinds: [], ceilings: { days: 30, recordDays: null } } }).konzilo.shares, true, 'and the Share links page the records still kept');
  assert.equal(cmsConfig(description, { ...place, preview: null, shareLinks: { kinds: [], ceilings: { days: 30, recordDays: null } } }).konzilo.shares, undefined, 'none where there is no preview\'s host');
});

// How long share links last is an Admin's site setting, under the server's ceilings, which the
// form holds a value to, naming the ceiling: a link 30 days where the server sets none, and a
// personal link's record as long as an Admin sets where it sets none. Where share links are off,
// or where this copy has no live preview's host, the group is not there.
test('shows how long share links last among the settings groups, held under the server\'s ceilings', () => {
  const place = { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2', preview: 'http://localhost:3' };
  const shareGroup = (config) => field(config.collections.find((one) => one.name === 'settings').files[0].fields, 'shareLinks');
  const shown = (config) => {
    const group = shareGroup(config);
    return {
      heading: group.label,
      ...Object.fromEntries(group.fields.map(({ name, label, hint, field: made }) => [name, { label, hint, widget: made.widget, default: made.default, min: made.min, max: made.max }])),
    };
  };
  assert.deepEqual(shown(cmsConfig(description, place)), {
    heading: 'Share links',
    days: { label: 'Days a link lasts', hint: 'A new link of either kind ends after this many days, unless it is revoked or its post is published first. A change holds for links made after it. This server allows at most 30.', widget: 'number', default: 3, min: 1, max: 30 },
    recordDays: { label: 'Days a personal link’s record is kept', hint: 'How long a personal link’s recipient’s e-mail address, and when each of their browsers opened it, are kept after the link ends; 0 removes them as it ends. The Privacy texts page states it.', widget: 'number', default: 30, min: 0, max: undefined },
  });
  const limited = shown(cmsConfig(description, { ...place, language: 'sv', shareLinks: { kinds: ['open', 'personal'], ceilings: { days: 7, recordDays: 10 } } }));
  assert.equal(limited.heading, 'Delningslänkar');
  assert.deepEqual([limited.days.max, limited.recordDays.max], [7, 10]);
  assert.match(limited.days.hint, /Servern tillåter högst 7\.$/);
  assert.match(limited.recordDays.hint, /Servern tillåter högst 10\.$/);
  assert.deepEqual(Object.keys(shown(cmsConfig(description, { ...place, shareLinks: { kinds: ['personal'], ceilings: { days: 30, recordDays: null } } }))), ['heading', 'days', 'recordDays']);
  assert.equal(shareGroup(cmsConfig(description, { ...place, shareLinks: { kinds: [], ceilings: { days: 30, recordDays: null } } })), undefined);
  assert.equal(shareGroup(cmsConfig(description, { ...place, preview: null })), undefined);
});

test('holds search and sharing per language on a site in several', () => {
  const { language: _one, ...declared } = JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
  declared.languages = ['sv_SE', 'en_GB'];
  for (const type of Object.values(declared.types)) {
    if (typeof type.address === 'string') type.address = { sv_SE: type.address, en_GB: type.address.replace(/^\/(?=[a-z]+\/)/, '/en-') };
  }
  const several = cmsConfig(siteDescription(declared), place);
  const fields = several.collections.find((one) => one.name === 'articles').fields;
  const groups = fields.filter((one) => ['search', 'sharing', 'structured'].includes(one.name));
  assert.deepEqual(groups.map((one) => one.name), ['search', 'sharing', 'structured']);
  for (const group of groups) {
    assert.equal(group.i18n, true);
    for (const one of group.fields) assert.equal(one.i18n, true);
  }
});

// The teaser is each language's own: its image with its alt text, its headline and its text, so
// that each pane shows them and a save writes them in that language's file.
test('holds the teaser per language on a site in several, every field of it', () => {
  for (const collection of cmsConfig(twoLanguages(), place).collections.filter((one) => one.fields?.some((each) => each.name === 'teaser'))) {
    const teaser = field(collection.fields, 'teaser');
    assert.equal(teaser.i18n, true, collection.name);
    assert.deepEqual(teaser.fields.map((one) => [one.name, one.i18n]), [['image', true], ['headline', true], ['text', true]], collection.name);
  }
  const one = field(config.collections[0].fields, 'teaser');
  assert.deepEqual(one.fields.map((each) => Object.hasOwn(each, 'i18n')), [false, false, false], 'nothing of a language on a site in one');
});

describe('the image library', () => {
  const describedWith = (elements) => siteDescription({
    language: 'en_GB',
    images: { smallestWidth: 400, displayWidth: 1280 },
    types: { page: { label: 'Page', plural: 'Pages', collection: 'pages', address: '/{slug}/', elements } },
  });
  const place = { forgejo: 'http://git', repository: 'a/b', clientId: 'c', site: 'http://site' };
  const libraryOf = (elements) => cmsConfig(describedWith(elements), place).collections.find(({ name }) => name === 'image-library');

  test('is a collection of its own, in a folder of its own, each entry an image with its texts', () => {
    const library = libraryOf(['paragraph', 'image']);
    assert.equal(library.folder, 'image-library');
    assert.equal(library.format, 'json');
    assert.equal(library.create, true);
    assert.equal(library.i18n, undefined, 'in one language, since what a post holds of it is the post’s');
    // Lossless compression, which the file's own field draws, and a field of its own writes,
    // and the display width, a field of its own after the file.
    assert.deepEqual(library.fields.map(({ name, widget, required }) => [name, widget, required]), [['src', 'konzilo-image', true], ['lossless', 'konzilo-lossless', false], ['displayWidth', 'konzilo-display-width', false], ['focalPoint', 'konzilo-focal-point', false], ['alt', 'string', true], ['caption', 'string', false]]);
    assert.equal(library.fields[0].upload, true, 'its own file is uploaded, not chosen');
    assert.equal(library.thumbnail, 'src');
  });

  test('is there on every site, since every image field chooses from it, the logo\'s too', () => {
    assert.equal(libraryOf(['paragraph']).folder, 'image-library');
    const settings = cmsConfig(describedWith(['paragraph']), place).collections.find(({ name }) => name === 'settings').files[0].fields;
    assert.deepEqual(settings.filter(({ name }) => ['logo', 'logoDark', 'icon'].includes(name)).map(({ widget, alt }) => [widget, alt]), [['konzilo-image', true], ['konzilo-image', false], ['konzilo-image', false]]);
    // Beside each image an import of a design may replace, that it may (ADR 0100).
    for (const { name, hint } of settings.filter(({ name }) => ['logo', 'logoDark', 'icon'].includes(name))) assert.match(hint ?? '', /imports a design/, name);
  });

  test('tells a body how narrow an upload may be', () => {
    const [page] = cmsConfig(describedWith(['paragraph', 'image']), place).collections;
    assert.equal(page.fields.find(({ name }) => name === 'body').smallestWidth, 400);
  });

  test('gives the focal point, and every place a post holds an image, a frame for each aspect ratio the site\'s design names and the sharing image\'s', () => {
    const sharing = { ratio: 1200 / 630, text: '1.91:1', contexts: ['sharing'] };
    const plain = cmsConfig(describedWith(['paragraph', 'image', 'gallery']), place);
    const focus = (config) => config.collections.find(({ name }) => name === 'image-library').fields.find(({ name }) => name === 'focalPoint');
    assert.deepEqual(focus(plain).frames, [sharing], 'only the sharing image\'s where the design names none');
    const designed = cmsConfig(describedWith(['paragraph', 'image', 'gallery']), { ...place, ratios: { gallery: '1:1', hero: '21:9', card: '1:1' } });
    const frames = [{ ratio: 1, text: '1:1', contexts: ['gallery', 'card'] }, { ratio: 21 / 9, text: '21:9', contexts: ['hero'] }, sharing];
    assert.deepEqual(focus(designed).frames, frames);
    const [page] = designed.collections;
    assert.deepEqual(page.fields.find(({ name }) => name === 'body').frames, frames);
  });

  test('lets a post move the focal point of its featured image, its teaser\'s and its sharing image, by the same frames, and the settings\' images not', () => {
    const designed = cmsConfig(description, { ...place, ratios: { card: '1:1' } });
    const { fields } = designed.collections.find(({ name }) => name === 'articles');
    const card = { ratio: 1, text: '1:1', contexts: ['card'] };
    const sharing = { ratio: 1200 / 630, text: '1.91:1', contexts: ['sharing'] };
    assert.deepEqual(field(fields, 'image').frames, [card, sharing]);
    assert.deepEqual(field(field(fields, 'teaser').fields, 'image').frames, [card, sharing]);
    assert.deepEqual(field(field(fields, 'sharing').fields, 'image').frames, [card, sharing]);
    const settings = designed.collections.find(({ name }) => name === 'settings').files[0].fields;
    assert.deepEqual(settings.filter(({ name }) => ['logo', 'icon'].includes(name)).map(({ frames }) => frames), [undefined, undefined]);
  });

  test('is no name a type may take', () => {
    assert.throws(() => siteDescription({
      language: 'en_GB',
      types: { picture: { label: 'Picture', plural: 'Pictures', collection: 'image-library', address: '/{slug}/', elements: ['paragraph'] } },
    }), /image-library is the collection of the image library/);
  });
});

// A post's field of the type `post` (ADR 0088): the core's field, a search among the posts of the
// types it chooses among, by their titles, types and states, as many as its most allows.
describe('a field of the type post', () => {
  const types = {
    study: { label: 'Case study', plural: 'Case studies', collection: 'studies', address: '/cases/{slug}/', elements: ['paragraph'], fields: { industry: { label: 'Industry', type: 'post', control: 'post', postTypes: ['industry'], most: 1, required: true }, speakers: { label: 'Speakers', type: 'post', control: 'post', postTypes: ['speaker', 'industry'] } } },
    industry: { label: { en: 'Industry', sv: 'Bransch' }, plural: 'Industries', collection: 'industries', address: '/industries/{slug}/', elements: ['paragraph'] },
    speaker: { label: 'Speaker', plural: 'Speakers', collection: 'speakers', elements: ['paragraph'] },
  };
  const made = (more = {}, language) => cmsConfig(siteDescription({ language: 'en_GB', images: { smallestWidth: 400, displayWidth: 1280 }, types, ...more }), { ...place, ...(language ? { language } : {}) });

  test('chooses among the posts of its types by search, as many as its most allows, each type by its label in the interface language', () => {
    const { fields } = made().collections.find(({ name }) => name === 'studies');
    // A required one stands in a group of the core's of its own, whose menu never restores it to nothing.
    const alone = field(fields, 'industry');
    assert.equal(alone.widget, 'konzilo-group');
    const one = alone.field;
    assert.deepEqual([one.widget, one.label, one.multiple, one.max, one.required, one.types], ['konzilo-posts', 'Industry', false, undefined, true, [{ name: 'industry', label: 'Industry' }]]);
    const some = field(fields, 'speakers');
    assert.deepEqual([some.multiple, some.max, some.required, some.types.map(({ name }) => name)], [true, undefined, false, ['speaker', 'industry']]);
    const swedish = field(made({}, 'sv').collections.find(({ name }) => name === 'studies').fields, 'industry').field;
    assert.deepEqual(swedish.types, [{ name: 'industry', label: 'Bransch' }]);
  });

  test('gives a post list\'s dialog and sentence the types it chooses among and how many it takes', () => {
    const config = made({ types: { ...types, study: { ...types.study, elements: ['paragraph', 'post-list'] } }, presentations: { list: { label: 'List' } } });
    const { lists } = field(config.collections.find(({ name }) => name === 'studies').fields, 'body');
    assert.deepEqual([lists.types.study.fields.industry.postTypes, lists.types.study.fields.industry.most], [['industry'], 1]);
    assert.deepEqual([lists.types.study.fields.speakers.postTypes, lists.types.study.fields.speakers.most], [['speaker', 'industry'], null]);
  });

  test('stands among a built-in type\'s own fields, in the core\'s group', () => {
    const config = made({ types: { ...types, article: { collection: 'articles', address: '/news/{slug}/', elements: ['paragraph'], fields: { industry: { label: 'Industry', type: 'post', control: 'post', postTypes: ['industry'] } } } } });
    const own = config.collections.find(({ name }) => name === 'articles').fields.find(({ name }) => name === 'group-own');
    assert.deepEqual(own.fields.map(({ name, widget }) => [name, widget]), [['industry', 'konzilo-posts']]);
  });

  test('is held the same in every language on a site in several, unless it says otherwise, and its languages are compared at Save', () => {
    const config = made({ language: undefined, languages: ['en_GB', 'sv_SE'], types: { ...types, study: { ...types.study, address: { en_GB: '/cases/{slug}/', sv_SE: '/fall/{slug}/' } }, industry: { ...types.industry, address: { en_GB: '/industries/{slug}/', sv_SE: '/branscher/{slug}/' } } } });
    const { fields } = config.collections.find(({ name }) => name === 'studies');
    assert.equal(field(fields, 'industry').i18n, 'duplicate');
    assert.deepEqual(config.konzilo.alike.studies.map(({ name }) => name), ['industry', 'speakers']);
  });
});

describe('the document library', () => {
  const REPORT = { label: 'Report', plural: 'Reports', collection: 'reports', elements: ['paragraph'], fields: { file: { label: 'File', type: 'document', control: 'document', most: 1 }, annexes: { label: 'Annexes', type: 'document', control: 'document', most: 3, required: true }, appendices: { label: 'Appendices', type: 'document', control: 'document' } } };
  const describedIn = (languages) => siteDescription({ ...(languages.length === 1 ? { language: languages[0] } : { languages }), images: { smallestWidth: 400, displayWidth: 1280 }, types: { report: REPORT } });
  const place = { forgejo: 'http://git', repository: 'a/b', clientId: 'c', site: 'http://site' };
  const made = (languages = ['en_GB']) => cmsConfig(describedIn(languages), place);
  const libraryOf = (config) => config.collections.find(({ name }) => name === 'document-library');

  test('is a collection of its own, in a folder of its own, each entry a PDF with its page count, its cover, its title and its slug', () => {
    const library = libraryOf(made());
    assert.equal(library.fields.find(({ name }) => name === 'slug').maxlength, 240);
    assert.deepEqual([library.folder, library.format, library.extension, library.create, library.i18n], ['document-library', 'json', 'json', true, undefined]);
    assert.deepEqual(library.fields.map(({ name, widget, required }) => [name, widget, required]), [
      ['file', 'konzilo-document-file', true],
      ['pages', 'konzilo-document-pages', false],
      ['cover', 'konzilo-document-cover', false],
      ['title', 'string', true],
      ['slug', 'string', true],
    ]);
    // The PDF goes into `documents/`, saved with the entry, and the cover, as any image, into `media/`.
    assert.deepEqual([library.fields[0].media_folder, library.fields[0].public_folder], ['/documents', '/documents']);
    assert.equal(library.fields[2].media_folder, undefined);
    assert.equal(library.fields[2].smallestWidth, 400);
    assert.deepEqual([library.identifier_field, library.summary, library.thumbnail], ['title', '{{title}}', 'cover.src']);
    assert.equal(new RegExp(library.fields[4].pattern[0]).test('annual-report_2026'), true);
    assert.equal(new RegExp(library.fields[4].pattern[0]).test('Annual report'), false);
    assert.equal(library.slug.template, '{{uuid_short}}', 'each entry named by an ID that never changes');
  });

  test('holds a title per language on a site in several, the main language\'s required, by which the entry is named', () => {
    const library = libraryOf(made(['sv_SE', 'en_GB']));
    const title = library.fields.find(({ name }) => name === 'title');
    assert.equal(title.widget, 'object');
    assert.deepEqual(title.fields.map(({ name, required }) => [name, required]), [['sv_SE', true], ['en_GB', false]]);
    assert.deepEqual([library.identifier_field, library.summary], ['title.sv_SE', '{{title.sv_SE}}']);
  });

  test('is what a field of kind document chooses from by search, as many as its most allows', () => {
    const { fields } = made().collections.find(({ name }) => name === 'reports');
    const one = field(fields, 'file');
    assert.deepEqual([one.widget, one.collection, one.value_field, one.display_fields, one.search_fields, one.multiple, one.max, one.required, one.allow_add], ['relation', 'document-library', '{{slug}}', ['title'], ['title'], false, undefined, false, false]);
    const some = field(fields, 'annexes');
    assert.deepEqual([some.label, some.multiple, some.max, some.required], ['Annexes', true, 3, true]);
    const any = field(fields, 'appendices');
    assert.deepEqual([any.multiple, any.max], [true, undefined]);
    const several = field(made(['sv_SE', 'en_GB']).collections.find(({ name }) => name === 'reports').fields, 'file');
    assert.deepEqual([several.display_fields, several.i18n], [['title.sv_SE'], 'duplicate']);
  });

  test('is no name a type may take', () => {
    assert.throws(() => siteDescription({
      language: 'en_GB',
      types: { report: { label: 'Report', plural: 'Reports', collection: 'document-library', address: '/{slug}/', elements: ['paragraph'] } },
    }), /document-library is the collection of the document library/);
  });
});

// A post's form in field groups: each one section with one menu over every field it covers. A
// group of several fields is one field of Sveltia's, of the core's own type or an object, which
// the editor reads from and writes to a source file whose fields stay flat (ADR 0071).
describe('the form\'s field groups', () => {
  const shape = (name, made = config) => made.collections.find((one) => one.name === name).fields.map((one) => (one.name.startsWith('group-') ? [one.name, one.fields.map((member) => member.name)] : one.name));

  test('give the article its form in story 23\'s order, with no publishing row', () => {
    assert.deepEqual(shape('articles'), [
      ['group-name', ['title', 'breadcrumb', 'slug']],
      ['group-status', ['status', 'date', 'triggers', 'publishedWith']],
      'konzilo-coming-versions',
      'image',
      ['group-terms', ['authors', 'category', 'topics']],
      ['group-headline', ['eyebrow', 'headline', 'subheadline']],
      'standfirst',
      'body',
      'teaser',
      'search',
      'sharing',
      'structured',
      'otherAddresses',
    ]);
  });

  // A page and a canvas take the article's sections that they have, in its order, beside their
  // parent and body; their status says whether they are published, as an article's does.
  test('give a page and a canvas the article\'s name, status and date, and teaser, in its order, with no publishing row', () => {
    assert.deepEqual(shape('pages'), [['group-name', ['title', 'breadcrumb', 'slug']], ['group-status', ['status', 'date', 'triggers', 'publishedWith']], 'konzilo-coming-versions', 'parent', 'body', 'teaser', 'search', 'sharing', 'structured', 'otherAddresses']);
    assert.deepEqual(shape('canvases'), [['group-name', ['title', 'breadcrumb', 'slug']], ['group-status', ['status', 'date', 'triggers', 'publishedWith']], 'konzilo-coming-versions', 'body', 'teaser', 'search', 'sharing', 'structured', 'otherAddresses']);
    for (const name of ['pages', 'canvases']) {
      const { fields } = collection(name);
      assert.equal(field(fields, 'group-status').label, 'Status and date', name);
      assert.equal(field(fields, 'date').widget, 'datetime');
      assert.equal(field(fields, 'date').labelled, false, 'the date and time under the status\'s choices, with no label of their own');
      assert.equal(field(fields, 'modified'), undefined, 'the last change is the intake\'s');
      assert.equal(field(fields, 'publishing'), undefined);
    }
  });

  // A teaser falls back to what its type has: a page's to its title, and no text or image of its own.
  test('show in a page\'s teaser and its search and sharing fields what they fall back to, and offer its teaser no main image to fall back to', () => {
    const teaser = field(collection('pages').fields, 'teaser');
    assert.deepEqual(teaser.fields.map(({ name, fallback }) => [name, fallback]), [['image', undefined], ['headline', 'teaserHeadline'], ['text', 'teaserText']]);
    assert.equal(field(collection('articles').fields, 'teaser').fields[0].fallback, true, 'an article\'s falls back to its main image');
    const search = field(collection('pages').fields, 'search');
    assert.deepEqual(search.fields.slice(0, 2).map(({ name, fallback }) => [name, fallback]), [['title', 'searchTitle'], ['description', 'searchDescription']]);
    assert.equal(search.fields[0].separator, '–', 'the separator\'s default, which the title tag takes until the site\'s settings give another');
    const sharing = field(collection('canvases').fields, 'sharing');
    assert.deepEqual(sharing.fields.map(({ name, fallback }) => [name, fallback]), [['image', undefined], ['title', 'socialTitle'], ['description', 'socialDescription']]);
  });

  test('draw a group of the core\'s fields in the core\'s own field, and the terms, which only Sveltia draws, in an object', () => {
    const fields = collection('articles').fields;
    for (const name of ['group-name', 'group-status', 'group-headline']) {
      assert.equal(field(fields, name).widget, 'konzilo-group', name);
      assert.equal(field(fields, name).required, false, name);
    }
    const terms = field(fields, 'group-terms');
    assert.equal(terms.widget, 'object');
    assert.equal(terms.required, true, 'its fields show, with no box to tick');
    assert.equal(terms.collapsed, false);
    // Each has a name for the section, which a heading shows only where the group asks for one.
    for (const name of ['group-name', 'group-status', 'group-terms', 'group-headline']) assert.equal(typeof field(fields, name).label, 'string', name);
    assert.equal(field(fields, 'group-headline').label, 'Headline');
    assert.equal(field(cmsConfig(description, { ...place, language: 'sv' }).collections[0].fields, 'group-headline').label, 'Rubrik');
  });

  // The headline's optional parts are buttons until wanted, and the date and time stand under the
  // status's choices, with the time zone under them; none of these shows a label of its own, which
  // still names it for a screen reader and in a refusal.
  test('show the main headline and the status with their labels, and the eyebrow, the subheadline and the date without', () => {
    const shown = (made) => {
      const fields = made.collections.find((one) => one.name === 'articles').fields;
      return ['group-headline', 'group-status'].flatMap((name) => field(fields, name).fields.map((one) => [one.name, one.label, one.labelled !== false, one.add ?? null]));
    };
    assert.deepEqual(shown(config), [
      ['eyebrow', 'Eyebrow', false, 'Add an eyebrow'],
      ['headline', 'Main headline', true, null],
      ['subheadline', 'Subheadline', false, 'Add a subheadline'],
      ['status', 'Status', true, null],
      ['date', 'Date', false, null],
      ['triggers', 'Triggers', false, null],
      ['publishedWith', 'Published with', true, null],
    ]);
    assert.deepEqual(shown(cmsConfig(description, { ...place, language: 'sv' })), [
      ['eyebrow', 'Dårrad', false, 'Lägg till dårrad'],
      ['headline', 'Huvudrubrik', true, null],
      ['subheadline', 'Nedryckare', false, 'Lägg till nedryckare'],
      ['status', 'Status', true, null],
      ['date', 'Datum', false, null],
      ['triggers', 'Utlösare', false, null],
      ['publishedWith', 'Publiceras med', true, null],
    ]);
    // A scheduled post's triggers show while it is scheduled, and its date not while they hold its
    // moments (ADR 0076); they are offered the site's types and taxonomies.
    const triggers = field(collection('articles').fields, 'triggers');
    assert.equal(triggers.widget, 'konzilo-triggers');
    assert.equal(triggers.hiddenWhen, 'notScheduled');
    assert.equal(field(collection('articles').fields, 'date').hiddenWhen, 'scheduledByTriggers');
    assert.deepEqual(triggers.types.map(({ name }) => name), Object.keys(description.types));
    assert.ok(triggers.taxonomies.length > 0 && triggers.taxonomies.every(({ label, folder }) => typeof label === 'string' && typeof folder === 'string'));
    // Sveltia takes a date and time in the browser's zone, which the editor names under it, and
    // writes it in UTC (cms-time-zone.test.js).
    assert.deepEqual([field(collection('articles').fields, 'date').input_timezone, field(collection('articles').fields, 'date').output_utc], ['local', true]);
  });

  // A publishing set (ADR 0084): the other posts a post is published with, on a site in one language
  // or several, and on a site in several the choice that its translations go out together, last in
  // the status group, after the triggers.
  test('put the posts a post is published with, and on a site in several languages the choice to publish its translations together, last in the status group', () => {
    const members = (made, name) => field(made.collections.find((one) => one.name === name).fields, 'group-status').fields;
    const one = members(config, 'articles');
    assert.deepEqual(one.map(({ name }) => name), ['status', 'date', 'triggers', 'publishedWith']);
    assert.equal(one.at(-1).widget, 'konzilo-published-with');
    assert.deepEqual(one.at(-1).types.map(({ name }) => name), Object.keys(description.types));
    const { language: _one, ...declared } = JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
    const inTwo = cmsConfig(siteDescription({ ...declared, languages: ['sv_SE', 'en_GB'] }), { ...place, language: 'en' });
    // On a site in several, a status per language, and the set, alike in each, in a group of its
    // own under it, since Sveltia keeps one way per field.
    const fields = inTwo.collections.find((one) => one.name === 'articles').fields;
    assert.deepEqual(members(inTwo, 'articles').map(({ name }) => name), ['status', 'date', 'triggers']);
    assert.equal(fields[fields.findIndex((one) => one.name === 'group-status') + 1].name, 'group-set');
    const set = field(fields, 'group-set');
    assert.deepEqual([set.label, set.i18n], ['Publishing set', 'duplicate']);
    const two = set.fields;
    assert.deepEqual(two.map(({ name }) => name), ['publishedWith', 'translationsTogether']);
    assert.deepEqual({ widget: two.at(-1).widget, label: two.at(-1).label, labelled: two.at(-1).labelled, i18n: two.at(-1).i18n }, { widget: 'konzilo-translations-together', label: 'Publish the translations together', labelled: false, i18n: 'duplicate' });
    // With what a coming version's status group holds beside them (tests/cms-config-coming.test.js).
    assert.deepEqual(inTwo.konzilo.groups['yaml-frontmatter']['group-status'], ['status', 'date', 'triggers', 'moment', 'dateByMoment']);
    assert.deepEqual(inTwo.konzilo.groups['yaml-frontmatter']['group-set'], ['publishedWith', 'translationsTogether']);
  });

  test('give the slug its default from the name in breadcrumbs, and leave the required working name and main headline without one', () => {
    const fields = collection('articles').fields;
    assert.equal(field(fields, 'slug').computed, 'slug');
    assert.equal(field(fields, 'title').label, 'Working name');
    for (const name of ['title', 'headline']) {
      assert.equal(field(fields, name).required, true, name);
      assert.equal(field(fields, name).default, undefined, name);
    }
    assert.equal(field(fields, 'status').default, 'draft');
    assert.deepEqual(field(fields, 'group-status').default, { status: 'draft' }, 'a new post is a draft');
  });

  // The site names a post without a name in breadcrumbs by the menu entry that leads to it, which
  // the field shows while it is empty (parts/menu-label.js).
  test('give the name in breadcrumbs the menus\' source files, in the order the site declares them, by language on a site in several, and none where it has no menu', () => {
    for (const name of ['articles', 'pages', 'canvases']) assert.deepEqual(field(collection(name).fields, 'breadcrumb').menus, ['menus/main.json', 'menus/social.json'], name);
    const declared = JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
    const withFooter = cmsConfig(siteDescription({ ...declared, menus: { footer: { label: 'Footer' }, main: { label: 'Main' } } }), place);
    assert.deepEqual(field(withFooter.collections.find((one) => one.name === 'pages').fields, 'breadcrumb').menus, ['menus/footer.json', 'menus/main.json']);
    const { language: _one, ...inSeveral } = declared;
    const several = cmsConfig(siteDescription({ ...inSeveral, languages: ['sv_SE', 'en_GB'] }), place);
    assert.deepEqual(field(several.collections.find((one) => one.name === 'pages').fields, 'breadcrumb').menus, { 'sv-SE': ['menus/sv-SE/main.json', 'menus/sv-SE/social.json'], 'en-GB': ['menus/en-GB/main.json', 'menus/en-GB/social.json'] });
    const { menus: _menus, ...without } = declared;
    assert.equal(field(cmsConfig(siteDescription(without), place).collections.find((one) => one.name === 'pages').fields, 'breadcrumb').menus, undefined);
  });

  // Sveltia tells a format nothing of a file's collection, so the built-in types' files are read
  // in one of its two names for YAML front matter, and a type of the site's own in the other.
  test('tell the editor which fields each group holds, by the format a type\'s files are read in, so that a source file keeps them flat', () => {
    assert.deepEqual(config.konzilo.groups, {
      'yaml-frontmatter': {
        'group-name': ['title', 'breadcrumb', 'slug'],
        // With what a coming version's status group holds beside them, last.
        'group-status': ['status', 'date', 'triggers', 'publishedWith', 'moment', 'dateByMoment'],
        'group-terms': ['authors', 'category', 'topics'],
        'group-headline': ['eyebrow', 'headline', 'subheadline'],
      },
      // The sample type of the site's own, a report, has its own fields outside the core's groups.
      frontmatter: {
        'group-name': ['title', 'slug'],
        'group-status': ['status', 'date', 'triggers', 'publishedWith', 'moment', 'dateByMoment'],
      },
    });
    for (const name of ['articles', 'pages', 'canvases']) assert.equal(collection(name).format, 'yaml-frontmatter', name);
    assert.equal(collection('reports').format, 'frontmatter');
  });

  test('keep each field\'s language on a site in several: a group of fields alike in each is alike, and one with a text per language is per language', () => {
    const { language: _one, ...declared } = JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
    declared.languages = ['sv_SE', 'en_GB'];
    for (const type of Object.values(declared.types)) {
      if (typeof type.address === 'string') type.address = { sv_SE: type.address, en_GB: type.address.replace(/^\/(?=[a-z]+\/)/, '/en-') };
    }
    const { fields } = cmsConfig(siteDescription(declared), place).collections[0];
    // A translation's slug is its own (ADR 0042), so it stands in the name's group, as on a site
    // in one language.
    assert.deepEqual(fields.slice(0, 3).map((one) => one.name), ['group-name', 'group-status', 'group-set']);
    assert.equal(field(fields, 'group-slug'), undefined);
    assert.equal(field(fields, 'group-name').i18n, true);
    assert.deepEqual(field(fields, 'group-name').fields.map((one) => [one.name, one.i18n]), [['title', true], ['breadcrumb', true], ['slug', true]]);
    // A status, a date and triggers per language, each translation's own.
    assert.equal(field(fields, 'group-status').i18n, true);
    assert.deepEqual(field(fields, 'group-status').fields.map((one) => [one.name, one.i18n]), [['status', true], ['date', true], ['triggers', true]]);
    assert.equal(field(fields, 'group-set').i18n, 'duplicate');
    assert.equal(field(fields, 'group-terms').i18n, 'duplicate');
    assert.equal(field(fields, 'group-headline').i18n, true);
  });

  // Each translation has its own other addresses, written in its own pane, and a new translation's
  // list starts empty, as a field per language does in Sveltia (ADR 0036, ADR 0042).
  test('give each translation its own other addresses on a site in several, and nothing of a language on a site in one', () => {
    const several = cmsConfig(twoLanguages(), place);
    for (const collection of several.collections.filter((one) => one.fields?.some((each) => each.name === 'otherAddresses'))) {
      const other = field(collection.fields, 'otherAddresses');
      assert.equal(other.i18n, true, collection.name);
      assert.deepEqual(other.fields.map((one) => [one.name, one.i18n]), [['address', true], ['answer', true]], collection.name);
      assert.equal(Object.hasOwn(other, 'default'), false, `${collection.name}: a new translation's list starts empty`);
    }
    const one = field(config.collections[0].fields, 'otherAddresses');
    assert.equal(Object.hasOwn(one, 'i18n'), false);
    assert.deepEqual(one.fields.map((each) => Object.hasOwn(each, 'i18n')), [false, false]);
  });

  test('group the core\'s fields of a site\'s own type as the built-in types group them, so that a field is in the same group in every form', () => {
    const made = cmsConfig(siteDescription({
      language: 'en_GB',
      images: { smallestWidth: 400, displayWidth: 1280 },
      types: {
        article: { collection: 'articles', address: '/{slug}/', elements: ['paragraph'] },
        story: { label: 'Story', plural: 'Stories', collection: 'stories', address: '/stories/{slug}/', elements: ['paragraph'], fields: { date: {}, mood: { label: 'Mood', type: 'string', control: 'text' }, headline: { required: true }, topics: { taxonomy: 'topics' } } },
      },
    }), place);
    assert.deepEqual(shape('stories', made), [['group-name', ['title', 'slug']], ['group-status', ['status', 'date', 'triggers', 'publishedWith']], 'konzilo-coming-versions', 'publishing', 'body', 'mood', ['group-headline', ['headline']], ['group-terms', ['topics']], 'otherAddresses']);
    assert.equal(made.collections.find((one) => one.name === 'stories').format, 'frontmatter');
    assert.deepEqual(made.konzilo.groups.frontmatter['group-status'], ['status', 'date', 'triggers', 'publishedWith', 'moment', 'dateByMoment']);
    assert.deepEqual(made.konzilo.groups['yaml-frontmatter']['group-status'], ['status', 'date', 'triggers', 'publishedWith', 'moment', 'dateByMoment']);
  });
});

// A label in the middle of one of Sveltia's phrases, such as "Lägg till {name}" and "{count}
// {label}", stands there as it does in the middle of a sentence. The core's own labels for these
// places are its texts per language, and a label the site description gives, the site's own or a
// built-in type's, has its first letter lowered there, but in an abbreviation (ADR 0066).
describe('labels in phrases', () => {
  const declared = () => JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
  const swedish = cmsConfig(siteDescription({ ...declared(), language: 'sv_SE' }), place);
  const one = (made, name) => made.collections.find((each) => each.name === name);

  test('give a post\'s other addresses, which Sveltia counts and adds to, as they stand in a phrase', () => {
    for (const [made, words] of [[swedish, ['andra adresser', 'annan adress']], [config, ['other addresses', 'other address']]]) {
      const other = one(made, 'articles').fields.find((each) => each.name === 'otherAddresses');
      assert.deepEqual([other.label, other.label_singular], words);
    }
    const [entries] = one(swedish, 'menus').files[0].fields;
    assert.deepEqual([entries.label, entries.label_singular], ['poster', 'post'], 'and a menu\'s entries');
  });

  // Sveltia names a collection by its singular label in "Skapar {name}" and in a relation's
  // "Lägg till {name}", and by its plural alone.
  test('give a collection\'s singular label as it stands in a phrase, the core\'s and the site\'s alike, and an abbreviation as it is', () => {
    const singular = (made) => Object.fromEntries(made.collections.filter((each) => each.label_singular && !each.name.endsWith('-coming')).map((each) => [each.name, each.label_singular]));
    assert.deepEqual(singular(swedish), { articles: 'artikel', pages: 'sida', canvases: 'arbetsyta', reports: 'rapport', authors: 'författare', categories: 'kategori', topics: 'ämne', 'image-library': 'bild', 'document-library': 'dokument' });
    assert.deepEqual(singular(config), { articles: 'article', pages: 'page', canvases: 'canvas', reports: 'report', authors: 'author', categories: 'category', topics: 'topic', 'image-library': 'image', 'document-library': 'document' });
    assert.equal(one(swedish, 'articles').label, 'Artiklar', 'its plural stands alone');
    const given = declared();
    given.language = 'sv_SE';
    given.types.faq = { label: 'FAQ', plural: { en: 'FAQs', sv: 'FAQ' }, collection: 'faqs', address: '/faq/{slug}/', elements: ['paragraph'] };
    given.taxonomies.category.label = { en: 'Section', sv: 'Avdelning' };
    const made = cmsConfig(siteDescription(given), place);
    assert.equal(one(made, 'faqs').label_singular, 'FAQ');
    assert.equal(one(made, 'categories').label_singular, 'avdelning');
    assert.equal(one(cmsConfig(siteDescription(given), { ...place, language: 'en' }), 'categories').label_singular, 'section');
  });

  // On a site in several languages a setting that is translated is an object of a text per
  // language, which an editor adds by ticking "Lägg till {label}".
  test('give a translated setting\'s label as it stands in a phrase on a site in several languages', () => {
    const { language: _one, ...given } = declared();
    given.languages = ['sv_SE', 'en_GB'];
    for (const type of Object.values(given.types)) {
      if (typeof type.address === 'string') type.address = { sv_SE: type.address, en_GB: type.address.replace(/^\/(?=[a-z]+\/)/, '/en-') };
    }
    given.settings.faqTitle = { label: 'FAQ title', type: 'string', control: 'text', translated: true };
    const settings = one(cmsConfig(siteDescription(given), { ...place, language: 'sv' }), 'settings').files[0].fields;
    assert.equal(field(settings, 'footerText').widget, 'object');
    assert.equal(field(settings, 'footerText').label, 'text i sidfoten');
    assert.equal(field(settings, 'faqTitle').label, 'FAQ title');
    assert.equal(field(field(settings, 'consent').fields, 'bannerTitle').label, 'banner: titel', 'and the core\'s, in Swedish');
  });

  // A post's structured data type is among those its type offers, and its type's own, before a
  // site sets one, is the first of them.
  test('offer a post the structured data types its type offers, and preset its type\'s default, the first of them', () => {
    const given = declared();
    given.types.story = { label: 'Story', plural: 'Stories', collection: 'stories', address: '/stories/{slug}/', elements: ['paragraph'], fields: { date: {}, seo: {} } };
    given.types.review = { label: 'Review', plural: 'Reviews', collection: 'reviews', address: '/reviews/{slug}/', elements: ['paragraph'], fields: { seo: {} }, structuredDataTypes: ['BlogPosting', 'Article'] };
    const made = cmsConfig(siteDescription(given), place);
    const schema = (name) => field(one(made, name).fields.find((each) => each.name === 'structured').fields, 'schema');
    const every = ['WebPage', 'AboutPage', 'ContactPage', 'CollectionPage', 'Article', 'BlogPosting', 'NewsArticle'];
    assert.deepEqual(['articles', 'pages', 'canvases', 'stories', 'reviews'].map((name) => [schema(name).options, schema(name).preset]), [
      [['Article', 'BlogPosting', 'NewsArticle'], 'Article'],
      [every, 'WebPage'],
      [every, 'WebPage'],
      [every, 'WebPage'],
      [['BlogPosting', 'Article'], 'BlogPosting'],
    ]);
  });

  // The structured data type's own, while a post has none, is "{type} (förvald för {plural})".
  test('give the type\'s plural to the structured data type as it stands in a phrase', () => {
    const schema = (made, name) => field(one(made, name).fields.find((each) => each.name === 'structured').fields, 'schema');
    assert.equal(schema(swedish, 'articles').typeLabel, 'artiklar');
    const given = declared();
    given.types.faq = { label: 'FAQ', plural: 'FAQs', collection: 'faqs', address: '/faq/{slug}/', elements: ['paragraph'], fields: { seo: {} } };
    assert.equal(schema(cmsConfig(siteDescription(given), place), 'faqs').typeLabel, 'FAQs');
  });
});

// A site's own fields on a built-in type stand in a group of their own, after the body and before
// the closed bars, so that they keep out of the core's order; and since a field is in the same
// group in every form, a field of that name on a type of the site's own is in it too (ADR 0071).
describe('a site\'s own fields in a group of their own', () => {
  const declared = () => JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
  const shape = (made, name) => made.collections.find((one) => one.name === name).fields.map((one) => (one.name.startsWith('group-') ? [one.name, one.fields.map((member) => member.name)] : one.name));
  const withOwn = () => {
    const given = declared();
    given.types.article.fields = { rating: { label: 'Rating', type: 'number', control: 'number', required: true }, mood: { label: 'Mood', type: 'string', control: 'select', options: ['calm', 'stormy'] } };
    given.types.page.fields = { sidebar: { label: 'Sidebar', type: 'boolean', control: 'toggle' } };
    return given;
  };

  test('put a site\'s own fields on the built-in article in one group, after the body and before the teaser', () => {
    const made = cmsConfig(siteDescription(withOwn()), place);
    assert.deepEqual(shape(made, 'articles').slice(7, 10), ['body', ['group-own', ['rating', 'mood']], 'teaser']);
    const own = field(made.collections[0].fields, 'group-own');
    assert.equal(own.widget, 'konzilo-group', 'with the core\'s menu, which never restores a required field to nothing');
    assert.equal(own.label, 'Other fields');
    assert.equal(field(cmsConfig(siteDescription(withOwn()), { ...place, language: 'sv' }).collections[0].fields, 'group-own').label, 'Övriga fält');
    assert.deepEqual(own.fields.map((one) => [one.name, one.label, one.widget, one.required]), [['rating', 'Rating', 'number', true], ['mood', 'Mood', 'select', false]]);
  });

  test('put a page\'s after its body and before the teaser', () => {
    assert.deepEqual(shape(cmsConfig(siteDescription(withOwn()), place), 'pages'), [['group-name', ['title', 'breadcrumb', 'slug']], ['group-status', ['status', 'date', 'triggers', 'publishedWith']], 'konzilo-coming-versions', 'parent', 'body', ['group-own', ['sidebar']], 'teaser', 'search', 'sharing', 'structured', 'otherAddresses']);
  });

  test('tell the editor the group\'s fields in every form, so that a source file keeps them flat', () => {
    assert.deepEqual(cmsConfig(siteDescription(withOwn()), place).konzilo.groups['yaml-frontmatter']['group-own'], ['rating', 'mood', 'sidebar']);
    assert.equal(config.konzilo.groups['yaml-frontmatter']['group-own'], undefined, 'and no group where the site has no fields of its own');
  });

  // A site's own field that says nothing is held as its kind is, a number and a select the same in
  // each language, and so is its group, which takes the first group's label where it is alone.
  test('hold the group the same in each language on a site in several, as each of its fields is', () => {
    const { language: _one, ...given } = withOwn();
    given.languages = ['sv_SE', 'en_GB'];
    for (const type of Object.values(given.types)) {
      if (typeof type.address === 'string') type.address = { sv_SE: type.address, en_GB: type.address.replace(/^\/(?=[a-z]+\/)/, '/en-') };
    }
    const { fields } = cmsConfig(siteDescription(given), place).collections[0];
    assert.equal(field(fields, 'group-own'), undefined);
    const own = field(fields, 'group-ownAlike');
    assert.deepEqual([own.label, own.i18n], ['Övriga fält', 'duplicate'], 'in the interface language, the main language\'s');
    assert.deepEqual(own.fields.map((one) => one.i18n), ['duplicate', 'duplicate']);
  });

  // A term is Sveltia's relation, which only Sveltia's own field draws, with its dialog that adds
  // a term (ADR 0071).
  test('leave a term of a taxonomy of the site\'s own alone, where it is declared, and put a term of a built-in taxonomy among the terms', () => {
    const given = withOwn();
    given.taxonomies.tags = { label: 'Tag', plural: 'Tags', collection: 'tags' };
    given.types.article.fields = { tags: { taxonomy: 'tags' }, ...given.types.article.fields };
    given.types.page.fields = { ...given.types.page.fields, topics: { taxonomy: 'topics' } };
    const made = cmsConfig(siteDescription(given), place);
    assert.deepEqual(shape(made, 'articles').slice(7, 11), ['body', 'tags', ['group-own', ['rating', 'mood']], 'teaser']);
    assert.deepEqual(shape(made, 'pages').slice(4, 9), ['body', ['group-own', ['sidebar']], ['group-terms', ['topics']], 'teaser', 'search']);
  });

  // A type of the site's own has its files read in a format of its own, which holds no group of
  // the site's own fields, so a field named as one of them on a built-in type stands where it is
  // declared, and so does a term of that name.
  test('keep a site\'s own type\'s fields in the order declared, with the core\'s in their groups, a field named as one of the site\'s own on a built-in type among them', () => {
    const given = withOwn();
    given.taxonomies.regions = { label: 'Region', plural: 'Regions', collection: 'regions' };
    given.types.review = { label: 'Review', plural: 'Reviews', collection: 'reviews', address: '/reviews/{slug}/', elements: ['paragraph'], fields: { verdict: { label: 'Verdict', type: 'string', control: 'text' }, eyebrow: {}, rating: { label: 'Stars', type: 'number', control: 'number' }, headline: { required: true }, price: { label: 'Price', type: 'number', control: 'number' }, mood: { taxonomy: 'regions' }, topics: { taxonomy: 'topics' } } };
    const made = cmsConfig(siteDescription(given), place);
    assert.deepEqual(shape(made, 'reviews'), [['group-name', ['title', 'slug']], ['group-status', ['status', 'triggers', 'publishedWith']], 'konzilo-coming-versions', 'publishing', 'body', 'verdict', ['group-headline', ['eyebrow', 'headline']], 'rating', 'price', 'mood', ['group-terms', ['topics']], 'otherAddresses']);
    assert.equal(field(made.collections.find((one) => one.name === 'reviews').fields, 'rating').label, 'Stars', 'with its own label');
    assert.equal(made.konzilo.groups.frontmatter['group-own'], undefined);
    assert.deepEqual(made.konzilo.groups['yaml-frontmatter']['group-own'], ['rating', 'mood', 'sidebar']);
  });
});

// Sveltia's own menu restores a field without a default to nothing, required or not, so a required
// field that would stand alone with it stands in a group of the core's by itself, whose menu
// greys Restore Default there, and which holds the field's value under the field's own name
// (ADR 0071).
describe('a required field that stands alone', () => {
  const declared = () => JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
  const withReview = () => {
    const given = declared();
    given.taxonomies.regions = { label: 'Region', plural: 'Regions', collection: 'regions' };
    given.types.review = {
      label: 'Review', plural: 'Reviews', collection: 'reviews', address: '/reviews/{slug}/', elements: ['paragraph'],
      fields: {
        excerpt: { required: true },
        image: { required: true },
        verdict: { label: { en: 'Verdict', sv: 'Omdöme' }, type: 'string', control: 'text', required: true },
        stars: { label: 'Stars', type: 'integer', control: 'number', required: true },
        price: { label: 'Price', type: 'number', control: 'number' },
        standfirst: { required: true },
        region: { taxonomy: 'regions', required: true },
      },
    };
    return given;
  };
  const reviews = (made) => made.collections.find((one) => one.name === 'reviews').fields;

  test('is a group of the core\'s by itself, under its own name, with its label, language and hint', () => {
    const fields = reviews(cmsConfig(siteDescription(withReview()), place));
    for (const [name, widget] of [['excerpt', 'text'], ['image', 'konzilo-image'], ['verdict', 'string'], ['stars', 'number'], ['standfirst', 'text']]) {
      const alone = fields.find((one) => one.name === name);
      assert.equal(alone.widget, 'konzilo-group', name);
      assert.equal(alone.required, false, `${name}: the group's own check stops a save without it`);
      assert.equal(alone.label, alone.field.label, name);
      assert.deepEqual([alone.field.name, alone.field.widget, alone.field.required, 'default' in alone.field], [name, widget, true, false], name);
      assert.equal(alone.fields, undefined, `${name}: one field, whose value is the group's`);
    }
    assert.equal(fields.find((one) => one.name === 'verdict').label, 'Verdict');
    assert.equal(reviews(cmsConfig(siteDescription(withReview()), { ...place, language: 'sv' })).find((one) => one.name === 'verdict').label, 'Omdöme');
  });

  test('keeps its place, and an optional field and a term stay as they are', () => {
    const fields = reviews(cmsConfig(siteDescription(withReview()), place));
    assert.deepEqual(fields.map((one) => one.name).slice(5, 13), ['excerpt', 'image', 'verdict', 'stars', 'price', 'standfirst', 'region', 'otherAddresses']);
    assert.equal(fields.find((one) => one.name === 'price').widget, 'number');
    const region = fields.find((one) => one.name === 'region');
    assert.deepEqual([region.widget, region.required], ['relation', true], 'only Sveltia draws a relation');
  });

  test('keeps its language on a site in several', () => {
    const { language: _one, ...given } = withReview();
    given.languages = ['sv_SE', 'en_GB'];
    for (const type of Object.values(given.types)) {
      if (typeof type.address === 'string') type.address = { sv_SE: type.address, en_GB: type.address.replace(/^\/(?=[a-z]+\/)/, '/en-') };
    }
    const fields = reviews(cmsConfig(siteDescription(given), place));
    assert.deepEqual(['excerpt', 'image', 'verdict'].map((name) => fields.find((one) => one.name === name).i18n), [true, true, true]);
    assert.equal(fields.find((one) => one.name === 'verdict').field.i18n, true, 'a text per language');
    assert.equal(fields.find((one) => one.name === 'stars').field.i18n, 'duplicate', 'a number the same in each');
  });

  test('is in no group a source file is read into, since it holds its field under the field\'s own name', () => {
    const { groups } = cmsConfig(siteDescription(withReview()), place).konzilo;
    assert.deepEqual(Object.keys(groups.frontmatter).sort(), ['group-name', 'group-status']);
  });
});

// The editor's frames are the ratios the site draws in: its design's, and over them those its own
// Astro configuration hands to konzilo({ images }). The default design draws a gallery in 4:3.
describe('the aspect ratios of a site\'s design, as the editor\'s configuration reads them', () => {
  const integration = file('src/astro/index.js');
  const siteWith = (config) => {
    const folder = mkdtempSync(join(tmpdir(), `konzilo-design-ratios-${process.pid}-`));
    if (config !== null) writeFileSync(join(folder, 'astro.config.mjs'), config);
    return folder;
  };

  test('are each context\'s that names one, the design\'s with the site\'s konzilo({ images }) over them', async () => {
    const folder = siteWith(`import konzilo from ${JSON.stringify(integration)};\nexport default { integrations: [[konzilo({ images: { card: { ratio: ' 1:1 ' }, hero: { widths: [800] }, gallery: { ratio: '16:9' } } })]] };\n`);
    try {
      assert.deepEqual(designRatios(await siteAstroConfig(folder)), { gallery: '16:9', card: '1:1' });
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test('are read with the site\'s folder as the working folder, as Astro reads its configuration, wherever the command is run from', async () => {
    const folder = siteWith(`import { readFileSync } from 'node:fs';\nimport konzilo from ${JSON.stringify(integration)};\nconst ratio = readFileSync('./design/ratio.txt', 'utf8').trim();\nexport default { integrations: [konzilo({ images: { card: { ratio } } })] };\n`);
    mkdirSync(join(folder, 'design'));
    writeFileSync(join(folder, 'design', 'ratio.txt'), '3:2\n');
    const here = process.cwd();
    try {
      process.chdir(tmpdir());
      assert.deepEqual(designRatios(await siteAstroConfig(folder, (message) => assert.fail(message))), { card: '3:2', gallery: '4:3' });
      assert.equal(process.cwd(), realpathSync(tmpdir()), 'and the working folder is given back');
    } finally {
      process.chdir(here);
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test('are the design\'s alone for a site that gives none, and none for one without Konzilo or whose configuration cannot be read, which is said', async () => {
    const warned = [];
    const none = siteWith(null);
    const plain = siteWith(`import konzilo from ${JSON.stringify(integration)};\nexport default { integrations: [konzilo()] };\n`);
    const broken = siteWith('throw new Error(\'no design\');\n');
    try {
      assert.deepEqual(designRatios(await siteAstroConfig(plain, (message) => warned.push(message))), { gallery: '4:3' });
      for (const folder of [none, broken]) assert.deepEqual(designRatios(await siteAstroConfig(folder, (message) => warned.push(message))), {});
      assert.equal(warned.length, 1);
      assert.match(warned[0], /could not read the site's Astro configuration from astro\.config\.mjs: no design/);
    } finally {
      for (const folder of [none, plain, broken]) rmSync(folder, { recursive: true, force: true });
    }
  });
});

// The publisher's place, register and supervisory authority are written in each language, and its
// name, its country and other details once, in the site settings (ADR 0052).
describe('the publisher on the settings page', () => {
  const publisherOf = (made) => {
    const search = field(made.collections.find((one) => one.name === 'settings').files[0].fields, 'search');
    return field(search.fields, 'publisher').fields;
  };
  const PER_LANGUAGE = ['tradeRegister', 'supervisoryAuthority', 'locality'];

  test('offers the place, register and supervisory authority in each language, and the country and the other details once, on a site in several languages', () => {
    const fields = publisherOf(cmsConfig(twoLanguages(), place));
    for (const name of PER_LANGUAGE) {
      const one = field(fields, name);
      assert.equal(one.widget, 'object', name);
      assert.deepEqual(one.fields.map(({ name: locale, label }) => [locale, label]), [['en_GB', 'en-GB'], ['sv_SE', 'sv-SE']], name);
    }
    assert.equal(field(field(fields, 'supervisoryAuthority').fields, 'sv_SE').widget, 'text', 'a text area in each language');
    for (const name of ['name', 'organisationNumber', 'vatNumber', 'street', 'postalCode', 'country', 'email', 'telephone', 'profiles']) assert.notEqual(field(fields, name).widget, 'object', name);
  });

  test('offers each detail once on a site in one language', () => {
    const fields = publisherOf(config);
    for (const name of PER_LANGUAGE) assert.notEqual(field(fields, name).widget, 'object', name);
  });

  test('offers the country as a choice of every country, each named in the Admin\'s language and ordered by that name, which stores its code', () => {
    for (const [language, sweden, first] of [['en', 'Sweden', 'Afghanistan'], ['sv', 'Sverige', 'Afghanistan']]) {
      const country = field(publisherOf(cmsConfig(twoLanguages(), { ...place, language })), 'country');
      assert.equal(country.widget, 'select', language);
      assert.equal(country.required, false, language);
      assert.equal(country.options.length, 249, `${language}: every country ISO 3166-1 gives a code`);
      assert.deepEqual(country.options.find(({ value }) => value === 'SE'), { value: 'SE', label: sweden }, language);
      assert.equal(country.options[0].label, first, language);
    }
    const swedish = field(publisherOf(cmsConfig(twoLanguages(), { ...place, language: 'sv' })), 'country').options.map(({ label }) => label);
    assert.ok(swedish.indexOf('Österrike') > swedish.indexOf('Zimbabwe'), 'ordered as Swedish orders text, Ö after Z');
    assert.ok(swedish.indexOf('Åland') < swedish.indexOf('Österrike') && swedish.indexOf('Åland') > swedish.indexOf('Zimbabwe'));
  });

  // The settings page brings what it saves through the core's own steps, which read a name in each
  // of the site's languages (cms/settings/register.js).
  // ADR 0093: the Redirects page and Addresses not found refuse a rule at the site's admin path.
  test('names the addresses of the site\'s admin path, and none where it is switched off', () => {
    assert.deepEqual(config.konzilo.adminPaths, ['/admin']);
    assert.deepEqual(cmsConfig(twoLanguages(), place).konzilo.adminPaths, ['/admin', '/en/admin', '/sv/admin']);
    const declared = JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
    assert.equal(cmsConfig(siteDescription({ ...declared, adminPath: false }), place).konzilo.adminPaths, undefined);
  });

  test('names the site\'s languages, which the settings page\'s save brings the settings through the core\'s steps in', () => {
    assert.deepEqual(cmsConfig(twoLanguages(), place).konzilo.languages, [{ locale: 'en_GB', tag: 'en-GB' }, { locale: 'sv_SE', tag: 'sv-SE' }]);
    assert.deepEqual(config.konzilo.languages, description.languages.map(({ locale, tag }) => ({ locale, tag })));
    assert.equal(config.konzilo.languages.length, 1);
  });
});

// The editor's list of collections in its list groups, under a heading each (ADR 0092): a post
// type with an address under Content, one without under Inserts, every taxonomy under Terms, the
// two libraries, then the site's settings and its menus, each group's in the order they had.
describe('the list groups of the editor\'s collections', () => {
  // A site shaped as the demo is: types with an address and inserts, declared in among each other.
  const demoShaped = () => {
    const declared = JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
    const { article, page, canvas, report } = declared.types;
    const insert = (singular, plural, collection) => ({ label: singular, plural, collection, elements: ['paragraph'] });
    declared.types = { page, canvas, band: insert('Band', 'Bands', 'bands'), article, office: insert('Office', 'Offices', 'offices'), report };
    return cmsConfig(siteDescription(declared), place);
  };

  test('gives a site shaped as the demo five groups, Content, Inserts, Terms, Libraries and Settings, in that order', () => {
    assert.deepEqual(demoShaped().konzilo.collectionGroups, [
      { name: 'content', collections: ['pages', 'canvases', 'articles', 'reports'] },
      { name: 'inserts', collections: ['bands', 'offices'] },
      { name: 'terms', collections: ['authors', 'categories', 'topics'] },
      { name: 'libraries', collections: ['image-library', 'document-library'] },
      { name: 'settings', collections: ['settings', 'menus'] },
    ]);
  });

  // Each type's coming versions' collection is in no group, and comes after them all (ADR 0098).
  const inAGroup = (made) => made.collections.map(({ name }) => name).filter((name) => !name.endsWith('-coming'));

  test('gives Sveltia the collections in the order of their groups, so that every list of them it draws has it', () => {
    const made = demoShaped();
    assert.deepEqual(inAGroup(made), made.konzilo.collectionGroups.flatMap(({ collections }) => collections));
    assert.deepEqual(made.collections.map(({ name }) => name).slice(inAGroup(made).length), ['pages-coming', 'canvases-coming', 'bands-coming', 'articles-coming', 'offices-coming', 'reports-coming']);
  });

  test('leaves out a group with nothing in it, Inserts on a site with no type without an address', () => {
    assert.deepEqual(config.konzilo.collectionGroups.map(({ name }) => name), ['content', 'terms', 'libraries', 'settings']);
    assert.deepEqual(inAGroup(config), config.konzilo.collectionGroups.flatMap(({ collections }) => collections));
  });
});
