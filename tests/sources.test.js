// Data sources: modules of a site's own, declared under `sources` in its site description, which
// the core runs on a schedule and whose answer it checks against one contract before it writes
// anything (ADR 0025, ADR 0060). The checker refuses a declaration that breaks the rules, and
// checkAnswer() gives a source's answer back or fails it as `invalid` or `too-large`, naming
// where in the answer each reason lies.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { wordsIn } from '../src/refusals.js';
import { checkAnswer, MOST_ANSWER_BYTES, MOST_STATE_BYTES, sourceAccount } from '../src/format/sources.js';
import { siteDescription } from '../src/site-description.js';

const notice = {
  label: 'Notice',
  plural: 'Notices',
  collection: 'notices',
  address: '/notices/{slug}/',
  elements: ['paragraph'],
  fields: {
    price: { label: 'Price', type: 'number', control: 'number' },
    shares: { label: 'Shares', type: 'integer', control: 'number' },
    listed: { label: 'Listed', type: 'boolean', control: 'toggle' },
    day: { label: 'Day', type: 'date', control: 'date' },
    starts: { label: 'Starts', type: 'moment', control: 'moment' },
    market: { label: 'Market', type: 'string', control: 'select', options: ['main', 'first-north'] },
    summary: { label: 'Summary', type: 'string', control: 'textarea' },
    attachments: { label: 'Attachments', type: 'document', control: 'document', most: 2 },
    related: { label: 'Related', type: 'post', control: 'post', postTypes: ['notice'], most: 2 },
  },
};

const prices = {
  label: 'Share prices',
  columns: [
    { name: 'date', type: 'date', required: true, label: 'Date' },
    { name: 'share', type: 'string', required: true, label: 'Share' },
    { name: 'close', type: 'number', required: true, label: 'Closing price' },
    { name: 'volume', type: 'integer', label: 'Volume' },
    { name: 'halted', type: 'boolean', label: 'Halted' },
    { name: 'checked', type: 'moment', label: 'Checked' },
    { name: 'note', type: 'string', label: 'Note', translated: true },
  ],
  key: ['date', 'share'],
  source: 'exchange',
};

const exchange = {
  label: { en: 'Stock exchange', sv: 'Börsen' },
  module: 'sources/exchange.js',
  types: ['notice', 'article'],
  datasets: ['share-price'],
  every: 15,
  staleAfter: 60,
  settings: {
    apiKey: { label: 'API key', secret: true },
    market: { label: { en: 'Market', sv: 'Marknad' } },
  },
};

const article = { collection: 'articles', address: '/articles/{slug}/', elements: ['paragraph'] };

const declared = {
  language: 'en_GB',
  images: { smallestWidth: 400, displayWidth: 800 },
  types: { notice, article },
  datasets: { 'share-price': prices },
  sources: { exchange },
};

const refused = (description, problem) => assert.throws(() => siteDescription(description), (error) => error.message.includes(problem) || assert.fail(error.message));
const withSource = (source, name = 'exchange', datasets = declared.datasets) => ({ ...declared, datasets, sources: { [name]: source } });

describe('the site description\'s data sources', () => {
  test('take a source that writes a type and a dataset, with a secret and a plain setting', () => {
    const checked = siteDescription(declared);
    assert.deepEqual(checked.sources, {
      exchange: {
        name: 'exchange',
        label: { en: 'Stock exchange', sv: 'Börsen' },
        module: 'sources/exchange.js',
        types: ['notice', 'article'],
        datasets: ['share-price'],
        every: 15,
        staleAfter: 60,
        settings: [
          { name: 'apiKey', label: 'API key', secret: true },
          { name: 'market', label: { en: 'Market', sv: 'Marknad' }, secret: false },
        ],
      },
    });
    assert.equal(checked.datasets['share-price'].source, 'exchange');
  });

  test('take a package specifier as a source\'s module, and leave out what it writes none of', () => {
    const checked = siteDescription(withSource({ label: 'Calendar', module: '@example/sources/calendar.js', types: ['notice'], every: 1440, staleAfter: 1440 }, 'calendar', {}));
    assert.deepEqual(checked.sources.calendar.datasets, []);
    assert.deepEqual(checked.sources.calendar.settings, []);
    assert.equal(checked.sources.calendar.module, '@example/sources/calendar.js');
  });

  test('are none where the description declares none', () => {
    assert.deepEqual(siteDescription({ language: 'en_GB', types: { notice } }).sources, {});
  });

  test('give each source a machine account named by it', () => {
    assert.equal(sourceAccount('exchange'), 'source-exchange');
  });

  test('refuse sources that are no object, and a source that is none or holds a key of no source\'s', () => {
    refused({ ...declared, datasets: {}, sources: [] }, 'sources: must be an object');
    refused(withSource([]), 'sources.exchange: must be an object');
    refused(withSource({ ...exchange, schedule: '18:00' }), 'sources.exchange.schedule: is not part of the site description');
  });

  test('refuse a name that is not lower case with hyphens, or too long for its machine account', () => {
    refused(withSource({ ...exchange, datasets: [] }, 'Stock_Exchange', {}), "sources.Stock_Exchange: a source's name must be lowercase letters and digits, with single hyphens inside, starting with a letter");
    const long = 'a'.repeat(34);
    refused(withSource({ ...exchange, datasets: [] }, long, {}), `sources.${long}: a source's name is at most 33 characters, so that its machine account, source-${long}, is a Forgejo login`);
    assert.doesNotThrow(() => siteDescription(withSource({ ...exchange, datasets: [] }, 'a'.repeat(33), {})));
  });

  test('refuse a source without a label', () => {
    refused(withSource({ ...exchange, label: undefined }), 'sources.exchange.label: must be a non-empty string');
  });

  test('refuse a module that is no path in the site repository and no package specifier', () => {
    refused(withSource({ ...exchange, module: undefined }), 'sources.exchange.module: must be the path of a JavaScript module in the site repository');
    refused(withSource({ ...exchange, module: '../exchange.js' }), 'sources.exchange.module: must be the path of a JavaScript module in the site repository');
    refused(withSource({ ...exchange, module: 'sources/exchange.ts' }), 'sources.exchange.module: must be the path of a JavaScript module in the site repository');
  });

  test('refuse a type the site does not declare, one named twice, and a list that is none', () => {
    refused(withSource({ ...exchange, types: ['notice', 'release'] }), 'sources.exchange.types: the site declares no post type release');
    refused(withSource({ ...exchange, types: ['notice', 'notice'] }), 'sources.exchange.types: names the post type notice twice');
    refused(withSource({ ...exchange, types: 'notice' }), 'sources.exchange.types: must list the post types the source writes, by name');
  });

  test('refuse a type whose posts need an image, which a source brings none of', () => {
    const pictured = { ...notice, fields: { image: { required: true } } };
    refused({ ...declared, types: { notice: pictured, article } }, 'sources.exchange.types: the post type notice requires a featured image, and a source brings no image');
  });

  test('refuse a source that writes nothing', () => {
    refused(withSource({ ...exchange, types: [], datasets: [] }, 'exchange', {}), 'sources.exchange: must write a post type or a dataset, under types or datasets');
  });

  test('refuse a dataset the site does not declare, and a dataset and a source that disagree on who writes it', () => {
    refused(withSource({ ...exchange, datasets: ['share-price', 'calendar'] }), 'sources.exchange.datasets: the site declares no dataset calendar');
    refused(withSource(exchange, 'exchange', { 'share-price': { ...prices, source: undefined } }), 'sources.exchange.datasets: the dataset share-price is written by editors, and names no source; give it "source": "exchange", or take it out here');
    refused(withSource({ ...exchange, datasets: [] }), 'datasets.share-price.source: the source exchange does not list the dataset under its datasets');
    refused({ ...declared, sources: { exchange, other: { ...exchange, datasets: ['share-price'] } } }, 'sources.other.datasets: the dataset share-price names the source exchange as the one that writes it');
  });

  test('refuse a dataset that names a source the site does not declare', () => {
    refused({ ...declared, sources: undefined }, 'datasets.share-price.source: the site declares no data source exchange');
  });

  test('refuse an interval that is no whole number of minutes from 1 to 1440', () => {
    for (const every of [0, 1441, 2.5, '15', undefined]) refused(withSource({ ...exchange, every, staleAfter: 1440 }), 'sources.exchange.every: must be a whole number of minutes from 1 to 1440');
  });

  test('refuse a staleness shorter than the interval, or no whole number of minutes', () => {
    refused(withSource({ ...exchange, staleAfter: 10 }), 'sources.exchange.staleAfter: must be a whole number of minutes no less than every, 15');
    refused(withSource({ ...exchange, staleAfter: undefined }), 'sources.exchange.staleAfter: must be a whole number of minutes no less than every, 15');
    refused(withSource({ ...exchange, staleAfter: 60.5 }), 'sources.exchange.staleAfter: must be a whole number of minutes no less than every, 15');
  });

  test('refuse settings that are no object, a setting without a label, a secret that is no flag, and a key of no setting\'s', () => {
    refused(withSource({ ...exchange, settings: [] }), 'sources.exchange.settings: must be an object');
    refused(withSource({ ...exchange, settings: { apiKey: { secret: true } } }), 'sources.exchange.settings.apiKey.label: must be a non-empty string');
    refused(withSource({ ...exchange, settings: { apiKey: { label: 'Key', secret: 'yes' } } }), 'sources.exchange.settings.apiKey.secret: must be true or false');
    refused(withSource({ ...exchange, settings: { apiKey: { label: 'Key', default: 'x' } } }), 'sources.exchange.settings.apiKey.default: is not part of the site description');
    refused(withSource({ ...exchange, settings: { 'api-key': { label: 'Key' } } }), "sources.exchange.settings.api-key: a setting's name must be letters, digits and underscores, starting with a lowercase letter");
  });
});

describe('a source\'s answer, as checkAnswer() checks it', () => {
  const site = siteDescription(declared);
  const source = site.sources.exchange;
  const twoLanguages = siteDescription({ ...declared, language: undefined, languages: ['en_GB', 'sv_SE'] });

  const pdf = Buffer.from('%PDF-1.7\n%âãÏÓ\n').toString('base64');
  const png = Buffer.from('\x89PNG\r\n\x1a\n\0\0\0\rIHDR', 'latin1').toString('base64');

  const post = {
    key: 'release-17',
    type: 'notice',
    title: 'The harbour opens at dawn',
    date: '2026-11-25T08:00:00Z',
    fields: { price: 112.5, shares: 18400, listed: true, day: '2026-11-25', market: 'main', summary: 'A line.\nAnother.', attachments: [{ name: 'release.pdf', title: 'The release', bytes: pdf }, { name: 'chart.png', title: 'The chart', bytes: png }] },
    body: 'The harbour opens at **dawn**.',
  };
  const article = {
    key: 'article-1',
    type: 'article',
    title: 'An article',
    date: '2026-11-25 09:00+01:00',
    fields: {
      headline: 'An article', standfirst: 'In short.', category: 'c1', topics: ['t1', 't2'], teaser: { headline: 'Read', text: 'More' },
      search: { title: 'Search title', noindex: true }, sharing: { title: 'Shared' }, structured: { schema: 'NewsArticle' },
    },
  };
  const row = { date: '2026-11-03', share: 'KNZ A', close: 113, volume: null, halted: true, checked: '2026-11-03T17:30:00Z', note: 'Halted at noon' };
  const answer = {
    posts: [post, article, { key: 'release-9', withdrawn: true }],
    rows: { 'share-price': { put: [row, { date: '2026-11-03', share: 'KNZ B', close: 99.75 }], remove: [{ date: '2026-11-02', share: 'KNZ A' }] } },
    state: { since: '2026-11-25T08:00:00Z', seen: [17, 18] },
  };

  // The reasons of an answer checked, each `[at, name]`.
  const reasons = (given, on = site) => {
    const checked = checkAnswer(on.sources.exchange, on, given);
    assert.equal(checked.failure, 'invalid', JSON.stringify(checked));
    return checked.reasons.map(({ at, reason }) => [at, reason.name]);
  };
  const withPost = (changed) => ({ posts: [{ ...post, ...changed }] });
  const withFields = (fields) => withPost({ fields });
  const withRows = (rows) => ({ rows: { 'share-price': rows } });

  test('gives back an answer of every shape the contract takes', () => {
    assert.deepEqual(checkAnswer(source, site, answer), { answer });
  });

  test('gives back an answer that leaves out its posts, rows and state as none', () => {
    assert.deepEqual(checkAnswer(source, site, {}), { answer: { posts: [], rows: {}, state: null } });
    assert.deepEqual(checkAnswer(source, site, { posts: [{ key: 'one', type: 'notice', title: 'One', date: '2026-11-25T08:00:00Z' }] }).answer.posts.length, 1);
  });

  test('gives back the answer as JSON carries it', () => {
    const at = new Date('2026-11-25T08:00:00Z');
    assert.deepEqual(checkAnswer(source, site, { posts: [{ ...post, date: at }], state: undefined }).answer.posts[0].date, '2026-11-25T08:00:00.000Z');
  });

  test('takes a translated column by locale on a site in several languages, and as one text on a site in one', () => {
    const note = { en_GB: 'Halted at noon', sv_SE: 'Stoppad vid lunch' };
    assert.equal(checkAnswer(twoLanguages.sources.exchange, twoLanguages, withRows({ put: [{ ...row, note }] })).failure, undefined);
    assert.deepEqual(reasons(withRows({ put: [{ ...row, note }] })), [['rows["share-price"].put[0].note', 'sourceAnswer.invalidString']]);
    assert.deepEqual(reasons(withRows({ put: [{ ...row, note: 'Halted' }] }), twoLanguages), [['rows["share-price"].put[0].note', 'sourceAnswer.invalidObject']]);
    assert.deepEqual(reasons(withRows({ put: [{ ...row, note: { en_GB: 'Halted', de_DE: 'Gestoppt' } }] }), twoLanguages), [['rows["share-price"].put[0].note.de_DE', 'sourceAnswer.invalidLocale']]);
  });

  test('fails an answer that is no object, holds a key of no answer\'s, or is not JSON', () => {
    assert.deepEqual(reasons([]), [['answer', 'sourceAnswer.invalidObject']]);
    assert.deepEqual(reasons(undefined), [['answer', 'sourceAnswer.invalidObject']]);
    assert.deepEqual(reasons({ posts: [], drafts: [] }), [['drafts', 'sourceAnswer.invalidKey']]);
    const cycle = {};
    cycle.state = cycle;
    assert.deepEqual(reasons(cycle), [['answer', 'sourceAnswer.invalidJson']]);
    assert.deepEqual(reasons({ state: 10n }), [['answer', 'sourceAnswer.invalidJson']]);
  });

  test('fails posts that are no list, and a post that is no object or holds a key of no post\'s', () => {
    assert.deepEqual(reasons({ posts: {} }), [['posts', 'sourceAnswer.invalidList']]);
    assert.deepEqual(reasons({ posts: ['one'] }), [['posts[0]', 'sourceAnswer.invalidObject']]);
    assert.deepEqual(reasons(withPost({ slug: 'opens' })), [['posts[0].slug', 'sourceAnswer.invalidKey']]);
    assert.deepEqual(reasons({ posts: [{ key: 'gone', withdrawn: true, title: 'Gone' }] }), [['posts[0].title', 'sourceAnswer.invalidKey']]);
  });

  test('fails a post without a key of the source\'s own, or with one an earlier post has', () => {
    assert.deepEqual(reasons(withPost({ key: '' })), [['posts[0].key', 'sourceAnswer.invalidText']]);
    assert.deepEqual(reasons(withPost({ key: 17 })), [['posts[0].key', 'sourceAnswer.invalidText']]);
    assert.deepEqual(reasons({ posts: [post, { key: post.key, withdrawn: true }] }), [['posts[1].key', 'sourceAnswer.invalidKeyTwice']]);
  });

  test('fails a withdrawal that is not true', () => {
    assert.deepEqual(reasons({ posts: [{ key: 'gone', withdrawn: false }] }), [['posts[0].withdrawn', 'sourceAnswer.invalidWithdrawn']]);
  });

  test('fails a type the source does not write, a title that is none, a date that is no moment and a body that is no text', () => {
    assert.deepEqual(reasons(withPost({ type: 'page' })), [['posts[0].type', 'sourceAnswer.invalidType']]);
    assert.deepEqual(reasons(withPost({ title: ' ' })), [['posts[0].title', 'sourceAnswer.invalidText']]);
    assert.deepEqual(reasons(withPost({ date: 'yesterday' })), [['posts[0].date', 'sourceAnswer.invalidMoment']]);
    assert.deepEqual(reasons(withPost({ date: undefined })), [['posts[0].date', 'sourceAnswer.invalidMoment']]);
    assert.deepEqual(reasons(withPost({ body: ['text'] })), [['posts[0].body', 'sourceAnswer.invalidString']]);
    assert.deepEqual(reasons(withPost({ fields: [] })), [['posts[0].fields', 'sourceAnswer.invalidObject']]);
  });

  test('fails a field the type does not declare, and one the core writes itself', () => {
    assert.deepEqual(reasons(withFields({ colour: 'red' })), [['posts[0].fields.colour', 'sourceAnswer.invalidField']]);
    assert.deepEqual(reasons(withFields({ search: { title: 'A' } })), [['posts[0].fields.search', 'sourceAnswer.invalidField']]);
    assert.deepEqual(reasons({ posts: [{ ...article, fields: { headline: 'An article', date: '2026-11-25T08:00:00Z', modified: '2026-11-25T08:00:00Z' } }] }), [
      ['posts[0].fields.date', 'sourceAnswer.invalidFieldDate'],
      ['posts[0].fields.modified', 'sourceAnswer.invalidFieldModified'],
    ]);
  });

  test('fails a value that is not of its field\'s type, each named by its place', () => {
    assert.deepEqual(reasons(withFields({ price: 'seven', shares: 1.5, listed: 'yes', day: '2026-02-30', starts: 'tonight', market: 'side', summary: 3 })), [
      ['posts[0].fields.price', 'sourceAnswer.invalidNumber'],
      ['posts[0].fields.shares', 'sourceAnswer.invalidInteger'],
      ['posts[0].fields.listed', 'sourceAnswer.invalidBoolean'],
      ['posts[0].fields.day', 'sourceAnswer.invalidDate'],
      ['posts[0].fields.starts', 'sourceAnswer.invalidMoment'],
      ['posts[0].fields.market', 'sourceAnswer.invalidChoice'],
      ['posts[0].fields.summary', 'sourceAnswer.invalidString'],
    ]);
  });

  test('takes a moment in any form a source file reads one in', () => {
    assert.equal(checkAnswer(source, site, withFields({ starts: '2026-11-05T18:30:00+01:00' })).failure, undefined);
  });

  test('takes a field left empty as null', () => {
    assert.equal(checkAnswer(source, site, withFields({ price: null, market: null, attachments: null })).failure, undefined);
  });

  test('fails the core\'s text fields, terms, teaser and search and sharing fields not of their shape', () => {
    const fields = {
      headline: 5, category: ['c1', 'c2'], topics: [''], teaser: { headline: 'Read', image: { src: '/media/a.webp', alt: 'A' } },
      search: { noindex: 'yes', robots: 'none' }, sharing: { image: { src: '/media/a.webp', alt: 'A' } }, structured: { schema: 7 },
    };
    assert.deepEqual(reasons({ posts: [{ ...article, fields }] }), [
      ['posts[0].fields.headline', 'sourceAnswer.invalidString'],
      ['posts[0].fields.category', 'sourceAnswer.invalidMost'],
      ['posts[0].fields.topics[0]', 'sourceAnswer.invalidText'],
      ['posts[0].fields.teaser.image', 'sourceAnswer.invalidImage'],
      ['posts[0].fields.search.robots', 'sourceAnswer.invalidKey'],
      ['posts[0].fields.search.noindex', 'sourceAnswer.invalidBoolean'],
      ['posts[0].fields.sharing.image', 'sourceAnswer.invalidImage'],
      ['posts[0].fields.structured.schema', 'sourceAnswer.invalidString'],
    ]);
  });

  // A field of the type `post` holds the chosen posts by their IDs, as a field of terms holds its terms.
  test('takes a field of the type post as one ID or a list of them, and fails one not of that shape', () => {
    assert.equal(checkAnswer(source, site, withFields({ related: ['a1', 'a2'] })).failure, undefined);
    assert.equal(checkAnswer(source, site, withFields({ related: 'a1' })).failure, undefined);
    assert.deepEqual(reasons(withFields({ related: { id: 'a1' } })), [['posts[0].fields.related', 'sourceAnswer.invalidPosts']]);
    assert.deepEqual(reasons(withFields({ related: ['a1', 'a2', 'a3'] })), [['posts[0].fields.related', 'sourceAnswer.invalidMost']]);
    assert.deepEqual(reasons(withFields({ related: [''] })), [['posts[0].fields.related[0]', 'sourceAnswer.invalidText']]);
  });

  test('fails a featured image, which a source brings none of', () => {
    assert.deepEqual(reasons({ posts: [{ ...article, fields: { headline: 'An article', image: { src: '/media/a.webp', alt: 'A' } } }] }), [['posts[0].fields.image', 'sourceAnswer.invalidImage']]);
  });

  test('fails a document that is not a file of a type the document library takes, in base64, with a name and a title', () => {
    const one = { name: 'release.pdf', title: 'The release', bytes: pdf };
    assert.deepEqual(reasons(withFields({ attachments: one })), [['posts[0].fields.attachments', 'sourceAnswer.invalidList']]);
    assert.deepEqual(reasons(withFields({ attachments: ['a', 'b', 'c'].map((name) => ({ ...one, name: `${name}.pdf` })) })), [['posts[0].fields.attachments', 'sourceAnswer.invalidMost']]);
    assert.deepEqual(reasons(withFields({ attachments: [{ ...one, name: '', title: undefined, size: 3 }] })), [
      ['posts[0].fields.attachments[0].size', 'sourceAnswer.invalidKey'],
      ['posts[0].fields.attachments[0].name', 'sourceAnswer.invalidText'],
      ['posts[0].fields.attachments[0].title', 'sourceAnswer.invalidText'],
    ]);
    assert.deepEqual(reasons(withFields({ attachments: [{ ...one, bytes: '%PDF-1.7' }] })), [['posts[0].fields.attachments[0].bytes', 'sourceAnswer.invalidBase64']]);
    assert.deepEqual(reasons(withFields({ attachments: [{ ...one, bytes: Buffer.from('hello, world').toString('base64') }] })), [['posts[0].fields.attachments[0].bytes', 'sourceAnswer.invalidDocumentKind']]);
  });

  test('takes a document of several megabytes, and fails base64 that is not padded or holds a character of none', () => {
    const large = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(6_000_000, 0x20)]).toString('base64');
    assert.equal(checkAnswer(source, site, withFields({ attachments: [{ name: 'report.pdf', title: 'The report', bytes: large }] })).failure, undefined);
    const one = { name: 'release.pdf', title: 'The release' };
    assert.deepEqual(reasons(withFields({ attachments: [{ ...one, bytes: pdf.replace(/=+$/, '') }] })), [['posts[0].fields.attachments[0].bytes', 'sourceAnswer.invalidBase64']]);
    assert.deepEqual(reasons(withFields({ attachments: [{ ...one, bytes: `${pdf.slice(0, 4)}-${pdf.slice(5)}` }] })), [['posts[0].fields.attachments[0].bytes', 'sourceAnswer.invalidBase64']]);
    assert.deepEqual(reasons(withFields({ attachments: [{ ...one, bytes: 'JVBE=Rg=' }] })), [['posts[0].fields.attachments[0].bytes', 'sourceAnswer.invalidBase64']]);
  });

  test('fails a document\'s name that is no plain file name', () => {
    const one = { title: 'The release', bytes: pdf };
    for (const name of ['reports/release.pdf', '..\\release.pdf', '..', 'release..pdf']) {
      assert.deepEqual(reasons(withFields({ attachments: [{ ...one, name }] })), [['posts[0].fields.attachments[0].name', 'sourceAnswer.invalidDocumentName']], name);
    }
  });

  test('fails a document\'s name an earlier document of the same field has', () => {
    const one = { name: 'release.pdf', title: 'The release', bytes: pdf };
    const checked = checkAnswer(source, site, withFields({ attachments: [one, { ...one, title: 'The release again' }] }));
    assert.deepEqual(checked.reasons, [{ at: 'posts[0].fields.attachments[1].name', reason: { name: 'sourceAnswer.invalidDocumentNameTwice', values: { name: 'release.pdf', at: 'posts[0].fields.attachments[0]' } } }]);
  });

  test('fails a post without a value in a field its type requires, named by its place', () => {
    const required = siteDescription({ ...declared, types: { ...declared.types, notice: { ...notice, fields: { ...notice.fields, excerpt: { required: true }, market: { ...notice.fields.market, required: true }, attachments: { ...notice.fields.attachments, required: true } } } } });
    const { fields } = post;
    const checked = checkAnswer(required.sources.exchange, required, withFields({ ...fields, excerpt: '  ', market: null, attachments: [] }));
    assert.deepEqual(checked.reasons.map(({ at, reason }) => [at, reason.name]), [
      ['posts[0].fields.market', 'sourceAnswer.invalidFieldRequired'],
      ['posts[0].fields.attachments', 'sourceAnswer.invalidFieldRequired'],
      ['posts[0].fields.excerpt', 'sourceAnswer.invalidFieldRequired'],
    ]);
    assert.equal(wordsIn('en', checked.reasons[0].reason), 'the post type notice requires a value in this field');
    const bare = checkAnswer(required.sources.exchange, required, withPost({ fields: undefined }));
    assert.deepEqual(bare.reasons.map(({ at }) => at), ['posts[0].fields.market', 'posts[0].fields.attachments', 'posts[0].fields.excerpt']);
    assert.equal(checkAnswer(required.sources.exchange, required, withFields({ ...fields, excerpt: 'In short.' })).failure, undefined);
  });

  test('fails rows that are no object, a dataset the source does not write, and a dataset\'s rows not of their shape', () => {
    assert.deepEqual(reasons({ rows: [] }), [['rows', 'sourceAnswer.invalidObject']]);
    assert.deepEqual(reasons({ rows: { calendar: { put: [] } } }), [['rows.calendar', 'sourceAnswer.invalidDataset']]);
    assert.deepEqual(reasons(withRows({ put: {}, add: [] })), [['rows["share-price"].add', 'sourceAnswer.invalidKey'], ['rows["share-price"].put', 'sourceAnswer.invalidList']]);
    assert.deepEqual(reasons(withRows({ put: ['row'] })), [['rows["share-price"].put[0]', 'sourceAnswer.invalidObject']]);
  });

  test('fails a row put whose values do not fit their columns', () => {
    const put = [{ date: '3 Nov', share: 'KNZ\nA', close: '113', volume: 1.5, halted: 'no', checked: 'noon', note: 5, open: 1 }];
    assert.deepEqual(reasons(withRows({ put })), [
      ['rows["share-price"].put[0].open', 'sourceAnswer.invalidKey'],
      ['rows["share-price"].put[0].date', 'sourceAnswer.invalidDate'],
      ['rows["share-price"].put[0].share', 'sourceAnswer.invalidLineBreak'],
      ['rows["share-price"].put[0].close', 'sourceAnswer.invalidNumber'],
      ['rows["share-price"].put[0].volume', 'sourceAnswer.invalidInteger'],
      ['rows["share-price"].put[0].halted', 'sourceAnswer.invalidBoolean'],
      ['rows["share-price"].put[0].checked', 'sourceAnswer.invalidMoment'],
      ['rows["share-price"].put[0].note', 'sourceAnswer.invalidString'],
    ]);
  });

  test('fails a row put without a required value, and one without a required translated value in a language', () => {
    assert.deepEqual(reasons(withRows({ put: [{ date: '2026-11-03', share: '' }] })), [
      ['rows["share-price"].put[0].share', 'sourceAnswer.invalidRequired'],
      ['rows["share-price"].put[0].close', 'sourceAnswer.invalidRequired'],
    ]);
    const required = siteDescription({
      ...declared, language: undefined, languages: ['en_GB', 'sv_SE'],
      datasets: { 'share-price': { ...prices, columns: prices.columns.map((column) => (column.name === 'note' ? { ...column, required: true } : column)) } },
    });
    const checked = checkAnswer(required.sources.exchange, required, withRows({ put: [{ ...row, note: { en_GB: 'Halted' } }] }));
    assert.deepEqual(checked.reasons.map(({ at, reason }) => [at, reason.name, reason.values]), [['rows["share-price"].put[0].note.sv_SE', 'sourceAnswer.invalidTranslation', { language: { language: 'sv-SE' } }]]);
  });

  test('reads a row\'s texts trimmed, as a dataset\'s file is read: a value of spaces is empty, and keys that differ in spaces are one', () => {
    assert.deepEqual(reasons(withRows({ put: [{ ...row, share: '   ' }] })), [['rows["share-price"].put[0].share', 'sourceAnswer.invalidRequired']]);
    assert.deepEqual(reasons(withRows({ put: [{ ...row, share: 'AGM' }, { ...row, share: 'AGM ' }] })), [['rows["share-price"].put[1]', 'sourceAnswer.invalidRowTwice']]);
    assert.deepEqual(reasons(withRows({ put: [{ ...row, share: 'AGM' }], remove: [{ date: ' 2026-11-03 ', share: ' AGM' }] })), [['rows["share-price"].remove[0]', 'sourceAnswer.invalidRowBoth']]);
    assert.equal(checkAnswer(source, site, withRows({ put: [{ ...row, share: 'KNZ A\n', note: ' Halted ' }] })).failure, undefined);
    assert.deepEqual(reasons(withRows({ put: [{ ...row, note: 'Halted\rat noon' }] })), [['rows["share-price"].put[0].note', 'sourceAnswer.invalidLineBreak']]);
  });

  test('fails a row removed that is not named by its key, and a key put or removed twice, or put and removed', () => {
    assert.deepEqual(reasons(withRows({ remove: [{ date: '2026-11-03' }] })), [['rows["share-price"].remove[0].share', 'sourceAnswer.invalidRequired']]);
    assert.deepEqual(reasons(withRows({ remove: [{ date: '2026-11-03', share: 'KNZ A', close: 1 }] })), [['rows["share-price"].remove[0].close', 'sourceAnswer.invalidKey']]);
    assert.deepEqual(reasons(withRows({ put: [row, { ...row, close: 1 }] })), [['rows["share-price"].put[1]', 'sourceAnswer.invalidRowTwice']]);
    assert.deepEqual(reasons(withRows({ remove: [{ date: '2026-11-03', share: 'KNZ A' }, { date: '2026-11-03', share: 'KNZ A' }] })), [['rows["share-price"].remove[1]', 'sourceAnswer.invalidRowTwice']]);
    assert.deepEqual(reasons(withRows({ put: [{ ...row, checked: undefined, date: '2026-11-03' }], remove: [{ date: '2026-11-03', share: 'KNZ A' }] })), [['rows["share-price"].remove[0]', 'sourceAnswer.invalidRowBoth']]);
  });

  test('names each reason in British English and in Swedish', () => {
    const checked = checkAnswer(source, site, withFields({ price: 'seven' }));
    assert.equal(wordsIn('en', checked.reasons[0].reason), '‘seven’ is not a number');
    assert.equal(wordsIn('sv', checked.reasons[0].reason), '”seven” är inget tal');
    for (const given of [{ drafts: [] }, withPost({ type: 'page' }), { rows: { calendar: {} } }, withFields({ attachments: [{ name: 'a', title: 'a', bytes: 'aGVsbG8=' }] })]) {
      const { reasons: each } = checkAnswer(source, site, given);
      for (const language of ['en', 'sv']) assert.doesNotThrow(() => wordsIn(language, each[0].reason));
    }
  });

  test('names each reason whole in its modules, and the catalogues hold every reason it names and no other', () => {
    const modules = ['format/sources.js', 'format/column-types.js', 'service/sources.js'].map((name) => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8')).join('\n');
    const named = new Set([...modules.matchAll(/'(sourceAnswer\.[a-zA-Z0-9]+)'/g)].map(([, name]) => name));
    const catalogue = Object.keys(JSON.parse(readFileSync(new URL('../src/catalogues/en.json', import.meta.url), 'utf8'))).filter((key) => key.startsWith('sourceAnswer.'));
    assert.deepEqual([...named].sort(), catalogue.sort());
  });

  test('fails an answer or a state over its limit as too large, naming which', () => {
    assert.equal(MOST_ANSWER_BYTES, 10_000_000);
    assert.equal(MOST_STATE_BYTES, 64_000);
    const large = checkAnswer(source, site, withPost({ body: 'x'.repeat(MOST_ANSWER_BYTES) }));
    assert.equal(large.failure, 'too-large');
    assert.deepEqual(large.reasons.map(({ at, reason }) => [at, reason.name]), [['answer', 'sourceAnswer.tooLargeAnswer']]);
    const state = checkAnswer(source, site, { state: 'x'.repeat(MOST_STATE_BYTES) });
    assert.equal(state.failure, 'too-large');
    assert.deepEqual(state.reasons.map(({ at, reason }) => [at, reason.name]), [['state', 'sourceAnswer.tooLargeState']]);
    assert.equal(checkAnswer(source, site, { state: 'x'.repeat(MOST_STATE_BYTES - 2) }).failure, undefined);
  });

  test('says the size taken in the unit of its limit, rounded up, so that it is never the limit', () => {
    const said = (given) => ['en', 'sv'].map((language) => wordsIn(language, checkAnswer(source, site, given).reasons[0].reason));
    assert.deepEqual(said({ state: 'x'.repeat(MOST_STATE_BYTES - 1) }), ['the state takes 64.1 kB, and a state takes at most 64 kB', 'tillståndet tar 64,1 kB, och ett tillstånd tar högst 64 kB']);
    assert.deepEqual(said({ state: 'x'.repeat(MOST_ANSWER_BYTES + 1_234_567) }), ['the answer takes 11.3 MB, and an answer takes at most 10 MB', 'svaret tar 11,3 MB, och ett svar tar högst 10 MB']);
  });
});
