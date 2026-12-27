// What the collections test asks of a site's description and of what the intake reads
// (acceptance/lib/collections.js): the forms the editor has, which entries of the source each holds,
// what an entry keeps once its optional fields are cleared, what a new entry's required fields may
// hold, whether a saved file says the same as before, which field a refusal is about, and what
// became of an entry on the site. All of it as values, with no browser and no site.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { entriesIn, formsOf, faultsOf, keptOf, readOtherwise, refusalsBy, refusedFor, requiredOf } from '../acceptance/lib/collections.js';
import { fieldNamed } from '../src/intake/words.js';
import { siteDescription } from '../src/site-description.js';
import { NOW } from './lib/intake.js';
import { twoLanguages } from './lib/two-languages.js';

const declared = () => JSON.parse(readFileSync(new URL('../site-template/files/site-description.json', import.meta.url), 'utf8'));
const template = siteDescription(declared());
const formNamed = (name, description = template) => formsOf(description).find((one) => one.name === name);

describe('the forms of a site\'s collections', () => {
  test('are every collection of the editor\'s and every file of one, a collection the site declares among them', () => {
    const own = declared();
    own.types.note = { label: 'Note', plural: 'Notes', collection: 'notes', elements: ['paragraph'] };
    const names = (description) => formsOf(description).map(({ name }) => name);
    assert.deepEqual(names(template), [
      'articles', 'pages', 'canvases', 'reports', 'authors', 'categories', 'topics', 'image-library', 'document-library',
      'settings/settings', 'settings/services', 'menus/main', 'menus/social', 'articles-coming', 'pages-coming', 'canvases-coming', 'reports-coming',
    ]);
    assert.deepEqual(names(siteDescription(own)).filter((name) => !names(template).includes(name)), ['notes', 'notes-coming']);
  });

  test('say how a new entry is begun: in the form itself, from its post, or not at all once the file is there', () => {
    assert.deepEqual([formNamed('articles').begun, formNamed('authors').begun, formNamed('articles-coming').begun, formNamed('settings/services').begun], ['itself', 'itself', 'from-post', 'file']);
    assert.equal(formNamed('articles-coming').posts, 'articles');
  });

  test('hold the entries of the source by their files, a post\'s languages in one, and no other file', () => {
    const paths = ['.gitattributes', 'articles/19bc03135804.md', 'articles/.keep', 'media/a.webp', 'menus/main.json', 'pages-coming/280636fe4b06.md', 'redirects.json', 'settings.json', 'topics/12c2f597fa83.json'];
    assert.deepEqual(entriesIn(formsOf(template), paths).map(({ form, id, files }) => [form.name, id, files]), [
      ['articles', '19bc03135804', ['articles/19bc03135804.md']],
      ['topics', '12c2f597fa83', ['topics/12c2f597fa83.json']],
      ['settings/settings', 'settings', ['settings.json']],
      ['menus/main', 'main', ['menus/main.json']],
      ['pages-coming', '280636fe4b06', ['pages-coming/280636fe4b06.md']],
    ]);
    const inTwo = entriesIn(formsOf(twoLanguages()), ['articles/en-GB/19bc03135804.md', 'articles/sv-SE/19bc03135804.md', 'articles/sv-SE/2314bdcf26e3.md', 'image-library/1308aa6da978.json']);
    assert.deepEqual(inTwo.map(({ id, files }) => [id, files]), [
      ['19bc03135804', ['articles/en-GB/19bc03135804.md', 'articles/sv-SE/19bc03135804.md']],
      ['2314bdcf26e3', ['articles/sv-SE/2314bdcf26e3.md']],
      ['1308aa6da978', ['image-library/1308aa6da978.json']],
    ]);
  });
});

describe('what an entry keeps once its optional fields are cleared', () => {
  // A form's values as Sveltia holds them, flat.
  const article = {
    'group-name.title': 'Quiet harbours', 'group-name.breadcrumb': 'Harbours', 'group-name.slug': 'quiet-harbours',
    'group-status.status': 'draft', 'group-status.date': '2026-01-14T08:00:00Z',
    'group-terms.authors.0': '99ac6e965089', 'group-headline.headline': 'Quiet harbours and the lantern', 'group-headline.eyebrow': 'Harbours',
    standfirst: 'A lantern.', body: 'Text.', search: null, 'sharing.title': 'Harbours',
  };

  test('is its required fields, which a person fills in again, those in a group among them', () => {
    assert.deepEqual(keptOf(formNamed('articles'), article), { again: { 'group-name.title': 'Quiet harbours', 'group-status.status': 'draft', 'group-headline.headline': 'Quiet harbours and the lantern' }, still: {} });
    assert.deepEqual(keptOf(formNamed('topics'), { name: 'Rivers', slug: 'rivers', description: 'Of rivers.' }).again, { name: 'Rivers' });
    assert.deepEqual(keptOf(formNamed('settings/settings'), { title: 'A site', 'search.publisher.name': 'A publisher' }), { again: {}, still: {} });
  });

  test('is a required field\'s value whole, one that a site\'s own type declares among them', () => {
    const own = declared();
    own.types.note = { label: 'Note', plural: 'Notes', collection: 'notes', elements: ['paragraph'], fields: { image: { required: true }, excerpt: { required: true } } };
    const held = { 'group-name.title': 'A note', 'group-status.status': 'draft', 'image.src': '/media/a.webp', 'image.alt': 'A', excerpt: 'Of it.', body: 'Text.' };
    const { body: _body, ...required } = held;
    assert.deepEqual(keptOf(formNamed('notes', siteDescription(own)), held).again, required);
  });

  test('is what says when a scheduled post goes out too, without which it is not scheduled', () => {
    const triggers = { 'group-status.triggers.0.0.moment': '2999-01-01T08:00:00Z' };
    assert.deepEqual(keptOf(formNamed('articles'), { ...article, 'group-status.status': 'scheduled', ...triggers }).again, {
      'group-name.title': 'Quiet harbours', 'group-status.status': 'scheduled', 'group-status.date': '2026-01-14T08:00:00Z', ...triggers, 'group-headline.headline': 'Quiet harbours and the lantern',
    });
    const version = { 'group-name.title': 'Early lanterns', 'group-status.status': 'scheduled', 'group-status.moment': '2999-01-01T08:00:00Z', 'group-status.date': '2026-01-14T08:00:00Z', body: 'Text.' };
    assert.deepEqual(keptOf(formNamed('pages-coming'), version).again, { 'group-name.title': 'Early lanterns', 'group-status.status': 'scheduled', 'group-status.moment': '2999-01-01T08:00:00Z' });
  });

  test('is, still, what the form offers nobody to fill in again: the status of a published post, and a coming version\'s post', () => {
    const { again, still } = keptOf(formNamed('articles'), { ...article, 'group-status.status': 'published' });
    assert.deepEqual([again['group-status.status'], still], [undefined, { 'group-status.status': 'published' }]);
    assert.deepEqual(keptOf(formNamed('pages-coming'), { versionOf: 'e4c7e2d76e9d', 'group-name.title': 'Early lanterns', 'group-status.status': 'published' }), {
      again: { 'group-name.title': 'Early lanterns', 'group-status.status': 'published' }, still: { versionOf: 'e4c7e2d76e9d' },
    });
  });
});

describe('what a new entry\'s required fields may hold', () => {
  const entries = entriesIn(formsOf(template), ['pages/25213bf40d4a.md', 'categories/2b33e3ffdd65.json', 'authors/99ac6e965089.json']);
  const image = { src: '/media/a.webp', alt: 'A' };
  const required = (name, description, more) => requiredOf(formNamed(name, description), { words: 'New in it', entries, image, ...more });

  test('is words for a text, and published for a post, whose page then shows them, with a draft for a coming version', () => {
    assert.deepEqual(required('articles'), { values: { 'group-name.title': 'New in it', 'group-status.status': 'published', 'group-headline.headline': 'New in it' }, uploads: [] });
    assert.deepEqual(required('articles-coming'), { values: { 'group-name.title': 'New in it', 'group-status.status': 'draft', 'group-headline.headline': 'New in it' }, uploads: [] });
    assert.deepEqual(required('settings/services'), { values: {}, uploads: [] });
  });

  test('is a file to upload in a library, and a text its pattern takes', () => {
    assert.deepEqual(required('image-library'), { values: { alt: 'New in it' }, uploads: [{ path: 'src', kind: 'image' }] });
    assert.deepEqual(required('document-library'), { values: { title: 'New in it', slug: 'new-in-it' }, uploads: [{ path: 'file', kind: 'document' }] });
  });

  test('is, for what a type of the site\'s own requires, an entry of the collection a field chooses from, an option, a number, a moment that has passed and an image of the library', () => {
    const own = declared();
    own.types.note = {
      label: 'Note', plural: 'Notes', collection: 'notes', elements: ['paragraph'],
      fields: {
        image: { required: true },
        category: { taxonomy: 'category', required: true },
        stars: { label: 'Stars', type: 'integer', control: 'number', required: true },
        kind: { label: 'Kind', type: 'string', control: 'select', options: ['long', 'short'], required: true },
        starts: { label: 'Starts', type: 'moment', control: 'moment', required: true },
        about: { label: 'About', type: 'post', control: 'post', postTypes: ['page'], required: true },
        mood: { label: 'Mood', type: 'string', control: 'text' },
      },
    };
    const { values, uploads } = required('notes', siteDescription(own));
    assert.deepEqual(uploads, []);
    const { starts, 'group-name.title': _title, 'group-status.status': _status, ...rest } = values;
    assert.ok(Date.parse(starts) < Date.now(), starts);
    assert.deepEqual(rest, { 'image.src': '/media/a.webp', 'image.alt': 'A', 'group-terms.category.0': '2b33e3ffdd65', stars: 1, kind: 'long', 'about.0': '25213bf40d4a' });
  });

  test('is what is given for a field no value is known for, and says which field lacks one', () => {
    const form = { name: 'charts', begun: 'itself', fields: [{ name: 'title', widget: 'string' }, { name: 'shape', widget: 'site-shape' }] };
    assert.throws(() => requiredOf(form, { words: 'New', entries: [] }), /charts, the field shape: .*site-shape/);
    assert.deepEqual(requiredOf(form, { words: 'New', entries: [], given: { 'charts.shape': 'round' } }).values, { title: 'New', shape: 'round' });
  });
});

describe('whether saved files say what they said, as the intake reads them', () => {
  const before = {
    'articles/aaaaaaaaaaaa.md': '---\ntitle: "The offer"\nslug: "the-offer"\nstatus: "published"\ndate: 2026-01-14T08:00:00Z\nheadline: "The offer"\ncategory: ["cccccccccccc"]\n---\n\nText.\n',
    'articles/bbbbbbbbbbbb.md': '---\ntitle: "A draft"\nstatus: "draft"\nheadline: "A draft"\nstandfirst: "Not out."\n---\n\nText.\n',
    'articles-coming/dddddddddddd.md': '---\nversionOf: "aaaaaaaaaaaa"\ntitle: "The offer"\nstatus: "draft"\nheadline: "The offer, opened"\n---\n\nOther text.\n',
    'categories/cccccccccccc.json': '{ "name": "Offers" }\n',
    'image-library/eeeeeeeeeeee.json': '{ "src": "/media/a-0123456789.webp", "alt": "A lantern" }\n',
    'settings.json': '{ "title": "The site" }\n',
  };
  const otherwise = (saved) => readOtherwise(before, { ...before, ...saved }, { site: template, now: NOW });

  test('they do where they are only written in another way', () => {
    assert.deepEqual(otherwise({
      'articles/aaaaaaaaaaaa.md': '---\ntitle: The offer\nslug: the-offer\nheadline: The offer\nstatus: published\ncategory: cccccccccccc\ndate: 2026-01-14T08:00:00Z\nstandfirst: ""\n---\n\nText.\n',
      'articles-coming/dddddddddddd.md': '---\ntitle: The offer\nheadline: The offer, opened\nstatus: draft\nversionOf: aaaaaaaaaaaa\n---\nOther text.\n',
      'image-library/eeeeeeeeeeee.json': '{\n  "alt": "A lantern",\n  "src": "/media/a-0123456789.webp",\n  "caption": ""\n}\n',
    }), []);
  });

  test('and where one does not, it is named with what is read otherwise: a post\'s, a draft\'s, a coming version\'s, a term\'s, a library\'s and a setting\'s', () => {
    for (const [path, words, others, told] of [
      ['articles/aaaaaaaaaaaa.md', 'headline: "The offer"', 'headline: "The offers"', /The offers/],
      ['articles/bbbbbbbbbbbb.md', 'standfirst: "Not out."\n', '', /Not out\./],
      ['articles-coming/dddddddddddd.md', 'Other text.', 'Another text.', /Another text\./],
      ['articles-coming/dddddddddddd.md', 'versionOf: "aaaaaaaaaaaa"\n', '', /versionOf/],
      ['categories/cccccccccccc.json', 'Offers', 'Bargains', /bargains/i],
      ['image-library/eeeeeeeeeeee.json', 'A lantern', 'A lamp', /A lamp/],
      ['settings.json', 'The site', 'Another site', /Another site/],
    ]) {
      const found = otherwise({ [path]: before[path].replace(words, others) });
      assert.deepEqual(found.map((one) => one.path), [path]);
      assert.match(found[0].how, told, path);
    }
  });

  test('a file that is gone is named too', () => {
    const { 'categories/cccccccccccc.json': _gone, ...left } = before;
    assert.deepEqual(readOtherwise(before, left, { site: template, now: NOW }).map(({ path }) => path), ['categories/cccccccccccc.json']);
  });
});

describe('which of an entry\'s optional fields the site refuses to be without', () => {
  const path = 'articles/aaaaaaaaaaaa.md';
  const whole = { [path]: '---\ntitle: "The offer"\nstatus: "published"\nheadline: "The offer"\nstandfirst: "It is here."\neyebrow: "Offers"\nsearch:\n  title: "The offer in search"\n---\n\nText.\n', 'topics/cccccccccccc.json': '{ "name": "Offers", "description": "Of offers." }\n' };
  const cleared = { [path]: '---\ntitle: The offer\nstatus: published\nheadline: The offer\n---\n', 'topics/cccccccccccc.json': '{ "name": "Offers" }\n' };
  // A fault of the kind the clearing is there to find: an intake that refuses a field left empty.
  const refusing = (faults) => (files) => faults.filter(({ file, empty }) => empty.test(files[file])).map(({ file, field }) => ({ file, ...(field ? { field: fieldNamed(template.types.article, field) } : {}), reason: 'needs a value' }));

  test('is the one its refusal names', () => {
    const refusals = refusing([{ file: path, empty: /^(?![^]*standfirst)/, field: 'standfirst' }]);
    assert.deepEqual(refusedFor({ before: whole, after: cleared, path, refusals }), ['standfirst']);
  });

  test('is told by the intake\'s own refusals, of a post and of a coming version read as its post', () => {
    // No optional field is refused empty, so a title stands for one.
    const version = 'articles-coming/dddddddddddd.md';
    const slugged = whole[path].replace('---\n', '---\nslug: the-offer\n');
    const before = { ...whole, [path]: slugged, [version]: slugged.replace('---\n', '---\nversionOf: aaaaaaaaaaaa\n').replace('"published"', '"draft"') };
    const refusals = refusalsBy({ site: template, now: NOW });
    for (const one of [path, version]) {
      assert.deepEqual(refusedFor({ before, after: before, path: one, refusals }), [], one);
      assert.deepEqual(refusedFor({ before, after: { ...before, [one]: before[one].replace('title: "The offer"\n', '') }, path: one, refusals }), ['title'], one);
    }
  });

  test('is, where a refusal names none, each one the file is refused without, one at a time', () => {
    const refusals = refusing([{ file: path, empty: /^(?![^]*standfirst)/ }, { file: path, empty: /^(?![^]*search)/ }]);
    assert.deepEqual(refusedFor({ before: whole, after: cleared, path, refusals }), ['standfirst', 'search']);
    const term = 'topics/cccccccccccc.json';
    assert.deepEqual(refusedFor({ before: whole, after: cleared, path: term, refusals: refusing([{ file: term, empty: /^(?![^]*description)/ }]) }), ['description']);
  });

  test('is all of them together where the file is refused without no single one', () => {
    const refusals = refusing([{ file: path, empty: /^(?![^]*(?:standfirst|eyebrow))/ }]);
    assert.deepEqual(refusedFor({ before: whole, after: cleared, path, refusals }), ['standfirst, eyebrow, search and body together']);
  });

  test('is none where the intake takes the file', () => {
    assert.deepEqual(refusedFor({ before: whole, after: cleared, path, refusals: refusing([]) }), []);
  });
});

describe('what became of an entry on the site', () => {
  const forms = formsOf(template);
  const entry = (name, id, files) => ({ form: forms.find((one) => one.name === name), id, files });
  const POST = entry('articles', 'aaaaaaaaaaaa', ['articles/aaaaaaaaaaaa.md']);
  const VERSION = entry('articles-coming', 'dddddddddddd', ['articles-coming/dddddddddddd.md']);
  const record = (posts, more = {}) => ({ outcome: 'live', reason: null, posts, terms: {}, refusals: [], ...more });
  const live = { state: 'live', title: 'The offer', address: '/the-offer/', refusals: [] };
  const pages = { '/the-offer/': { status: 200, text: '<title>The offer &amp; more</title>' }, '/category/offers/': { status: 200, text: 'Offers' } };
  const get = async (address) => pages[address] ?? { status: 404, text: '' };
  const faults = (one, source, made, texts = ['The offer & more']) => faultsOf({ entry: one, source: { [one.files[0]]: source }, record: made, get, texts });

  test('is its public page for a published post, which shows its words', async () => {
    const source = '---\ntitle: The offer\nstatus: published\n---\n';
    assert.deepEqual(await faults(POST, source, record({ [POST.files[0]]: live })), []);
    assert.match((await faults(POST, source, record({ [POST.files[0]]: live }), ['Another title']))[0], /\/the-offer\/.*none of its words/);
    assert.match((await faults(POST, source, record({ [POST.files[0]]: { ...live, address: '/gone/' } })))[0], /\/gone\/ answers 404/);
    assert.match((await faults(POST, source, record({})))[0], /tells nothing of it/);
    const refused = { ...live, state: 'refused', refusals: [{ field: fieldNamed(template.types.article, 'standfirst'), reason: 'needs a value' }] };
    assert.match((await faults(POST, source, record({ [POST.files[0]]: refused })))[0], /refused it, for the field standfirst: needs a value/);
  });

  test('is, for one that is not out, what its status says: a draft is nowhere, and a scheduled one waits', async () => {
    const [file] = POST.files;
    assert.deepEqual(await faults(POST, '---\nstatus: draft\n---\n', record({ [file]: { ...live, state: 'off', address: null } })), []);
    assert.deepEqual(await faults(POST, '---\nstatus: scheduled\ndate: 2999-01-01T08:00:00Z\n---\n', record({ [file]: { ...live, state: 'waiting', address: null } })), []);
    assert.match((await faults(POST, '---\nstatus: draft\n---\n', record({ [file]: live })))[0], /is live, where its status draft leaves it off/);
  });

  test('is, for a coming version, that it still stands for its post, which it names', async () => {
    const [file] = VERSION.files;
    const source = '---\nversionOf: aaaaaaaaaaaa\nstatus: draft\n---\n';
    assert.deepEqual(await faults(VERSION, source, record({ [file]: { state: 'off', versionOf: 'aaaaaaaaaaaa', address: null, refusals: [] } })), []);
    assert.match((await faults(VERSION, '---\nstatus: draft\n---\n', record({ [file]: { state: 'off', versionOf: null, why: 'no-post', address: null, refusals: [] } })))[0], /no-post/);
  });

  test('is, for a term, its page where it has one, and for what has no page, that the build refuses nothing of it', async () => {
    const TERM = entry('categories', 'cccccccccccc', ['categories/cccccccccccc.json']);
    const [file] = TERM.files;
    assert.deepEqual(await faults(TERM, '{ "name": "Offers" }', record({}, { terms: { [file]: '/category/offers/' } }), ['Offers']), []);
    assert.deepEqual(await faults(TERM, '{ "name": "Offers" }', record({}), ['Offers']), []);
    assert.match((await faults(TERM, '{ "name": "Offers" }', record({}, { terms: { [file]: '/category/none/' } }), ['Offers']))[0], /\/category\/none\/ answers 404/);
    assert.match((await faults(TERM, '{ "name": "Offers" }', record({}, { refusals: [{ file, field: { name: 'slug', label: 'Slug' }, reason: 'needs a value' }] }), ['Offers']))[0], /refused it, for the field slug: needs a value/);
  });
});
