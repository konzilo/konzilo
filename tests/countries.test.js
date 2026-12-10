// A text shown as a country (`"control": "country"`): the choice of one of every country, held by
// its two-letter code, ISO 3166-1 alpha-2, and named by Intl in whatever language it is shown in.
// The publisher's country of the Search and sharing settings is one; a site's developer may declare
// a field of their own as one (site-description.js, format/countries.js).

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { cmsConfig } from '../src/cms/config.js';
import { countryCodeOf, countryName } from '../src/format/countries.js';
import { siteDescription } from '../src/site-description.js';
import { run, sourcePost, written } from './lib/intake.js';

const office = (country = { label: 'Country', type: 'string', control: 'country' }) => ({
  language: 'en_GB',
  types: {
    office: {
      label: 'Office',
      plural: 'Offices',
      collection: 'offices',
      address: '/offices/{slug}/',
      elements: ['paragraph'],
      fields: { city: { label: 'City', type: 'string', control: 'text' }, country },
    },
  },
});

const PATH = 'offices/aaaaaaaaaaaa.md';
const post = (country) => sourcePost({ title: 'Lund', slug: 'lund', status: 'published', city: 'Lund', ...(country === undefined ? {} : { country }) }, 'Text.');

describe('a field of the site\'s own shown as a country', () => {
  test('is declared as a text shown as a country, the same in every language unless it says otherwise', () => {
    const field = siteDescription(office()).types.office.fields.find((one) => one.name === 'country');
    assert.equal(field.control, 'country');
    assert.equal(field.type, 'string');
    assert.equal(field.translated, false);
  });

  test('takes no options of its own, nor a type other than a text', () => {
    assert.throws(() => siteDescription(office({ label: 'Country', type: 'string', control: 'country', options: ['SE', 'NO'] })), /types\.office\.fields\.country\.options: only a field shown as a select has options/);
    assert.throws(() => siteDescription(office({ label: 'Country', type: 'number', control: 'country' })), /types\.office\.fields\.country\.control: "country" cannot show a field of the type number/);
  });

  test('is offered in the form as a choice of every country, named in the Admin\'s language', () => {
    const place = { forgejo: 'http://localhost:4403', repository: 'lantern/source', clientId: 'the-client', site: 'http://localhost:4401', language: 'sv' };
    const fields = cmsConfig(siteDescription(office()), place).collections.find((one) => one.name === 'offices').fields;
    const country = fields.find((one) => one.name === 'country') ?? fields.filter((one) => one.name.startsWith('group-')).flatMap((one) => one.fields).find((one) => one.name === 'country');
    assert.equal(country.widget, 'select');
    assert.deepEqual(country.options.find(({ value }) => value === 'NO'), { value: 'NO', label: 'Norge' });
  });

  test('publishes a country\'s code as it is, and refuses anything else, naming the field', () => {
    const given = run({ [PATH]: post('SE') }, office());
    assert.deepEqual(given.refusals, []);
    assert.match(written(given)['offices/lund.md'], /^country: "SE"$/m);
    for (const country of ['Sweden', 'se', 'XX']) {
      const refused = run({ [PATH]: post(country) }, office());
      assert.deepEqual(refused.refusals.map(({ file, field, name }) => [file, field.name, name]), [[PATH, 'country', 'refusal.value-country']], country);
    }
  });
});

describe('a country\'s name and code', () => {
  test('names a code in a language, and gives back what is no code as it is', () => {
    assert.equal(countryName('SE', 'sv-SE'), 'Sverige');
    assert.equal(countryName('SE', 'en-GB'), 'Sweden');
    assert.equal(countryName('Sverige', 'en-GB'), 'Sverige');
  });

  test('finds the code a name gives in any of the languages, ignoring case and spaces around it', () => {
    assert.equal(countryCodeOf('Sverige', ['sv-SE', 'en-GB']), 'SE');
    assert.equal(countryCodeOf('  sweden ', ['sv-SE', 'en-GB']), 'SE');
    assert.equal(countryCodeOf('NORGE', ['sv-SE']), 'NO');
    assert.equal(countryCodeOf('se', ['en-GB']), 'SE', 'a code written in any case');
    assert.equal(countryCodeOf('Sverige', ['en-GB']), null, 'a name in no language given');
    assert.equal(countryCodeOf('Lantern Bay', ['en-GB', 'sv-SE']), null);
    assert.equal(countryCodeOf('', ['en-GB']), null);
  });
});
