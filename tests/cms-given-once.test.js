// A value by locale that a file gives once, as one value for every language, in the editor on a
// site in several languages: a document library entry's title and a translated site setting. The
// content format and the intake read such a value as every language's, so the editor reads it so,
// each language's field showing it from the moment the form opens, the list and a choice of
// documents naming the entry by it, and a save writes it by locale.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { cmsConfig } from '../src/cms/config.js';
import { registerGivenOnce } from '../src/cms/given-once.js';
import { inEnglishAlone, twoLanguages } from './lib/two-languages.js';
import { siteDescription } from '../src/site-description.js';

const place = { forgejo: 'http://localhost:4403', repository: 'lantern/source', clientId: 'the-client', site: 'http://localhost:4401' };

// The formats the editor registers with Sveltia for `config`, by name, each { extension, fromFile,
// toFile }.
const formatsOf = (config) => {
  const formats = {};
  registerGivenOnce({ registerCustomFormat: (name, extension, { fromFile, toFile }) => { formats[name] = { extension, fromFile, toFile }; } }, config);
  return formats;
};

// What Sveltia reads of a file of a collection, or of a collection's file, by the format it names.
const readerOf = (config, collection, file = null) => {
  const found = config.collections.find(({ name }) => name === collection);
  const format = file === null ? found.format : found.files.find((one) => one.name === file).format;
  return formatsOf(config)[format];
};

describe('a document library entry\'s title given once', () => {
  const config = cmsConfig(twoLanguages(), place);
  const format = readerOf(config, 'document-library');

  test('is read as the title in each language, the list, a choice of documents and the form all naming it so', () => {
    assert.ok(format, 'the library is read in a format of the core\'s');
    assert.equal(format.extension, 'json');
    const read = format.fromFile('{\n  "title": "Site assessment report: a sample",\n  "slug": "site-assessment",\n  "file": "/documents/site-assessment-0123456789.pdf",\n  "pages": 4\n}');
    assert.deepEqual(read, {
      title: { en_GB: 'Site assessment report: a sample', sv_SE: 'Site assessment report: a sample' },
      slug: 'site-assessment',
      file: '/documents/site-assessment-0123456789.pdf',
      pages: 4,
    });
    const library = config.collections.find(({ name }) => name === 'document-library');
    assert.equal(library.identifier_field, 'title.en_GB', 'the entry is named by what the form reads');
  });

  test('is written by locale at a save, as the form writes any entry, unchanged or changed', async () => {
    const read = format.fromFile('{"title":"Site assessment report: a sample","slug":"site-assessment","file":"/documents/a-0123456789.pdf"}');
    assert.equal(await format.toFile(read), '{\n  "title": {\n    "en_GB": "Site assessment report: a sample",\n    "sv_SE": "Site assessment report: a sample"\n  },\n  "slug": "site-assessment",\n  "file": "/documents/a-0123456789.pdf"\n}');
    const changed = { ...read, title: { en_GB: 'Site assessment report: a sample', sv_SE: 'Platsbedömning: ett exempel' } };
    assert.deepEqual(JSON.parse(await format.toFile(changed)).title, { en_GB: 'Site assessment report: a sample', sv_SE: 'Platsbedömning: ett exempel' });
  });

  test('leaves a title by locale as it is, and one that is empty or of another kind for the form to refuse', () => {
    const byLocale = { title: { en_GB: 'Annual report', sv_SE: 'Årsredovisning' }, slug: 'annual-report' };
    assert.deepEqual(format.fromFile(JSON.stringify(byLocale)), byLocale);
    assert.deepEqual(format.fromFile('{"title":{"en_GB":"Annual report"},"slug":"a"}').title, { en_GB: 'Annual report' }, 'a language it lacks stays empty');
    assert.deepEqual(format.fromFile('{"title":"  ","slug":"a"}').title, '  ');
    assert.deepEqual(format.fromFile('{"slug":"a"}'), { slug: 'a' });
  });

  test('is the library\'s own JSON on a site in one language, where a title is one text anyway', () => {
    const one = cmsConfig(siteDescription(inEnglishAlone()), place);
    assert.equal(one.collections.find(({ name }) => name === 'document-library').format, 'json');
    assert.equal(Object.keys(formatsOf(one)).length, 0, 'no format of the core\'s');
  });
});

describe('a translated setting given once', () => {
  const config = cmsConfig(twoLanguages(), place);
  const format = readerOf(config, 'settings', 'settings');

  test('is read as each language\'s value, the site\'s own and the core\'s, and nothing else is', () => {
    assert.ok(format, 'the settings file is read in a format of the core\'s');
    const stored = {
      title: 'Lyktgillet',
      footerText: 'Lit by hand',
      search: { publisher: { name: 'Lyktgillet', locality: 'Göteborg', tradeRegister: 'Bolagsverket', supervisoryAuthority: { en_GB: 'The Harbour Authority' }, country: 'SE' } },
    };
    const read = format.fromFile(JSON.stringify(stored, null, 2));
    assert.deepEqual(read.footerText, { en_GB: 'Lit by hand', sv_SE: 'Lit by hand' });
    assert.deepEqual(read.search.publisher.locality, { en_GB: 'Göteborg', sv_SE: 'Göteborg' });
    assert.deepEqual(read.search.publisher.tradeRegister, { en_GB: 'Bolagsverket', sv_SE: 'Bolagsverket' });
    assert.deepEqual(read.search.publisher.supervisoryAuthority, { en_GB: 'The Harbour Authority' }, 'one by locale stays as it is');
    assert.deepEqual([read.title, read.search.publisher.name, read.search.publisher.country], ['Lyktgillet', 'Lyktgillet', 'SE'], 'a setting that is not translated stays once');
  });

  test('leaves the services file in Sveltia\'s own JSON', () => {
    const settings = config.collections.find(({ name }) => name === 'settings');
    assert.equal(settings.files.find((one) => one.name === 'services').format, 'json');
  });
});
