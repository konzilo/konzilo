// A select of a site's own type whose options each have a label in each language, stored by one
// value: `{ "value": "battery", "label": { "en_GB": "Battery", "sv_SE": "Batteri" } }` beside
// options that are a string, their own value and label. The checker reads them, the editor shows
// the labels and stores the value, and a template gets the label in the page's language.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { listSentence, listSettings } from '../src/cms/body/post-list.js';
import { cmsConfig } from '../src/cms/config.js';
import { demoSource } from '../src/demo-source.js';
import { intake } from '../src/intake/index.js';
import { optionLabel } from '@kntnt/konzilo/astro/helpers';
import { siteDescription } from '../src/site-description.js';
import { namedImages, NOW } from './lib/intake.js';
import { declared, inEnglishAlone, POSTS, TWO_LANGUAGES_DEMO, twoLanguages } from './lib/two-languages.js';

// A power source, one option a value with labels and one a string.
const POWER = Object.freeze({
  label: 'Power',
  type: 'string',
  control: 'select',
  options: [{ value: 'battery', label: { en_GB: 'Battery', sv_SE: 'Batteri' } }, 'mains'],
});

// The site in two languages, or in British English alone, its report given `power`.
function withPower(power = POWER, { alone = false } = {}) {
  const given = alone ? inEnglishAlone() : declared();
  given.types.report.fields = { ...given.types.report.fields, power: structuredClone(power) };
  return given;
}

const powerOf = (site) => site.types.report.fields.find((one) => one.name === 'power');

describe('the checker', () => {
  test('reads a select\'s options as their values, each with its label, on a site in two languages', () => {
    const power = powerOf(siteDescription(withPower()));
    assert.deepEqual(power.options, ['battery', 'mains']);
    assert.deepEqual(power.optionLabels, { battery: { en_GB: 'Battery', sv_SE: 'Batteri' }, mains: 'mains' });
  });

  test('takes strings alone as their own values and labels, on a site in two languages and in one', () => {
    for (const alone of [false, true]) {
      const power = powerOf(siteDescription(withPower({ ...POWER, options: ['battery', 'mains'] }, { alone })));
      assert.deepEqual([power.options, power.optionLabels], [['battery', 'mains'], { battery: 'battery', mains: 'mains' }]);
    }
  });

  test('takes a label by the one locale of a site in one language', () => {
    const power = powerOf(siteDescription(withPower({ ...POWER, options: [{ value: 'battery', label: { en_GB: 'Battery' } }, 'mains'] }, { alone: true })));
    assert.deepEqual(power.optionLabels.battery, { en_GB: 'Battery' });
  });

  test('refuses, naming the field, a blank option, an object without a value, a value twice, a label short of a language or naming one the site lacks, and a label twice in one language', () => {
    const at = 'types\\.report\\.fields\\.power\\.options';
    const battery = (label) => ({ value: 'battery', label });
    for (const [options, problem, alone] of [
      [[{ label: { en_GB: 'Battery', sv_SE: 'Batteri' } }, 'mains'], new RegExp(`${at}\\.1\\.value: must be a non-empty string, the value a post's file holds`)],
      [[{ value: '', label: { en_GB: 'Battery', sv_SE: 'Batteri' } }, 'mains'], new RegExp(`${at}\\.1\\.value: must be a non-empty string`)],
      [[battery({ en_GB: 'Battery', sv_SE: 'Batteri' }), 'battery'], new RegExp(`${at}: gives the value "battery" twice; each option's value must differ`)],
      [['mains', 'mains'], new RegExp(`${at}: gives the value "mains" twice`)],
      [[battery({ en_GB: 'Battery' }), 'mains'], new RegExp(`${at}\\.1\\.label: must give a label in each of the site's languages, and gives none in sv_SE`)],
      [[battery({ en_GB: 'Battery', sv_SE: 'Batteri', fi_FI: 'Akku' }), 'mains'], new RegExp(`${at}\\.1\\.label\\.fi_FI: is not one of the site's languages`)],
      [[battery({ en_GB: 'Battery', sv_SE: 'Batteri' }), 'mains'], new RegExp(`${at}\\.1\\.label\\.sv_SE: is not one of the site's languages`), true],
      [[battery({ en_GB: 'Battery', sv_SE: '' }), 'mains'], new RegExp(`${at}\\.1\\.label\\.sv_SE: must be a non-empty string`)],
      [[battery('Battery'), 'mains'], new RegExp(`${at}\\.1\\.label: must give the option's label in each of the site's languages, by locale`)],
      [[battery({ en_GB: 'Power', sv_SE: 'Batteri' }), { value: 'mains', label: { en_GB: 'Power', sv_SE: 'Nät' } }], new RegExp(`${at}: gives the label "Power" twice in en_GB; the labels must differ in each language`)],
      [[battery({ en_GB: 'Battery', sv_SE: 'mains' }), 'mains'], new RegExp(`${at}: gives the label "mains" twice in sv_SE`)],
      [[battery({ en_GB: 'Battery', sv_SE: 'Batteri' }), ' '], new RegExp(`${at}: must list the choices, each a non-empty string or an object of a value and its label by locale`)],
      [[{ value: ' ', label: { en_GB: 'Battery', sv_SE: 'Batteri' } }, 'mains'], new RegExp(`${at}\\.1\\.value: must be a non-empty string`)],
      [[battery({ en_GB: 'Battery', sv_SE: 'Batteri' }), 7], new RegExp(`${at}: must list the choices, each a non-empty string or an object of a value and its label by locale`)],
      [[{ value: 'battery', label: { en_GB: 'Battery', sv_SE: 'Batteri' }, colour: 'red' }], new RegExp(`${at}\\.1\\.colour: is not part of the site description`)],
    ]) {
      assert.throws(() => siteDescription(withPower({ ...POWER, options }, { alone })), problem, JSON.stringify(options));
    }
  });
});

describe('the intake', () => {
  // The report's source files in English and Swedish, each given `power`.
  const fixture = demoSource(twoLanguages(), TWO_LANGUAGES_DEMO).map(({ path, content }) => ({ path, contents: String(content) }));
  const field = (text, key) => new RegExp(`^${key}: (.*)$`, 'm').exec(text ?? '')?.[1];
  const sourceOf = (title) => fixture.find(({ path, contents }) => path.endsWith('.md') && field(contents, 'title') === JSON.stringify(title)).path;
  const SOURCES = [sourceOf(POSTS.report.en_GB.title), sourceOf(POSTS.report.sv_SE.title)];
  const withValue = (contents, power) => contents.replace(/\n---\n/, `\npower: ${JSON.stringify(power)}\n---\n`);
  // `power` the value both files hold, or one by locale, each language's file its own.
  const run = (power, given = withPower()) => intake({
    files: fixture.map((file) => {
      const at = SOURCES.indexOf(file.path);
      if (at === -1) return file;
      return { ...file, contents: withValue(file.contents, typeof power === 'string' ? power : power[['en_GB', 'sv_SE'][at]]) };
    }),
    site: siteDescription(given),
    now: NOW,
    images: namedImages(),
  });

  test('publishes the value in each language\'s file, and refuses a label in its place', () => {
    const result = run('battery');
    assert.deepEqual(result.refusals, []);
    for (const locale of ['en_GB', 'sv_SE']) {
      assert.equal(field(result.files.find((one) => one.path === POSTS.report[locale].file).contents.toString(), 'power'), '"battery"', locale);
    }
    assert.ok(run('Batteri').refusals.some((one) => SOURCES.includes(one.file)), 'a label is no value');
  });

  test('publishes a translated select\'s value of the same list in each language\'s file, which a template gives each page by its language\'s label', () => {
    const given = withPower({ ...POWER, translated: true });
    const site = siteDescription(given);
    assert.equal(powerOf(site).translated, true);
    const result = run({ en_GB: 'mains', sv_SE: 'battery' }, given);
    assert.deepEqual(result.refusals, []);
    const page = (locale, url) => {
      const power = JSON.parse(field(result.files.find((one) => one.path === POSTS.report[locale].file).contents.toString(), 'power'));
      return optionLabel({ id: 'lamps', collection: 'reports', data: { power } }, 'power', new URL(url), { site });
    };
    assert.equal(page('en_GB', 'http://localhost/en/reports/lamps/'), 'mains');
    assert.equal(page('sv_SE', 'http://localhost/sv/rapporter/lyktor/'), 'Batteri');
    assert.ok(run({ en_GB: 'mains', sv_SE: 'Batteri' }, given).refusals.some((one) => one.file === SOURCES[1]), 'a label is no value in a translated select either');
  });
});

describe('the editor\'s configuration', () => {
  const PLACE = { forgejo: 'http://localhost:4403', repository: 'lantern/source', clientId: 'the-client', site: 'http://localhost:4401' };
  const powerIn = (given, language) => {
    const fields = cmsConfig(siteDescription(given), { ...PLACE, language }).collections.find((one) => one.name === 'reports').fields;
    return fields.find((one) => one.name === 'power');
  };

  test('shows each option by its label in the interface language, a string as itself, and stores the value', () => {
    assert.deepEqual(powerIn(withPower(), 'sv').options, [{ value: 'battery', label: 'Batteri' }, { value: 'mains', label: 'mains' }]);
    assert.deepEqual(powerIn(withPower(), 'en').options, [{ value: 'battery', label: 'Battery' }, { value: 'mains', label: 'mains' }]);
    assert.equal(powerIn(withPower(), 'sv').widget, 'select');
  });

  test('shows a label in the site\'s main language where the site lacks the interface language', () => {
    const given = withPower({ ...POWER, options: [{ value: 'battery', label: { en_GB: 'Battery' } }, 'mains'] }, { alone: true });
    assert.deepEqual(powerIn(given, 'sv').options, [{ value: 'battery', label: 'Battery' }, { value: 'mains', label: 'mains' }]);
  });
});

describe('a post list in a body', () => {
  // The site in two languages, its article given the select, and what a body's post list may
  // name in the configuration in `language`.
  const listsIn = (language) => {
    const given = declared();
    given.types.article.fields = { ...given.types.article.fields, power: structuredClone(POWER) };
    const config = cmsConfig(siteDescription(given), { forgejo: 'http://localhost:4403', repository: 'lantern/source', clientId: 'the-client', site: 'http://localhost:4401', language });
    return config.collections.flatMap((one) => one.fields ?? []).find((one) => one.name === 'body' && one.lists)?.lists;
  };

  test('offers a condition on the select by its options\' labels in the interface language, and says it so', () => {
    const lists = listsIn('en');
    assert.deepEqual(lists.types.article.fields.power, { type: 'choice', options: ['battery', 'mains'], optionLabels: { battery: 'Battery', mains: 'mains' }, label: 'Power' });
    assert.deepEqual(listsIn('sv').types.article.fields.power.optionLabels, { battery: 'Batteri', mains: 'mains' });
    assert.equal(listSentence(listSettings('::post-list{type="article" where="power=battery" presentation="list"}'), lists, () => null), '10 articles where power is Battery, as List.');
  });
});

describe('a template', () => {
  const report = (power) => ({ id: 'lamps', collection: 'reports', data: { title: 'Lamps', ...(power === undefined ? {} : { power }) } });

  test('gets the label of the stored value in the page\'s language, by its address or its language tag', () => {
    const site = siteDescription(withPower());
    assert.equal(optionLabel(report('battery'), 'power', new URL('http://localhost/sv/rapporter/lyktor/'), { site }), 'Batteri');
    assert.equal(optionLabel(report('battery'), 'power', new URL('http://localhost/en/reports/lamps/'), { site }), 'Battery');
    assert.equal(optionLabel(report('battery'), 'power', 'sv-SE', { site }), 'Batteri');
    assert.equal(optionLabel(report('mains'), 'power', 'sv-SE', { site }), 'mains', 'a string is its own label');
    assert.equal(report('battery').data.power, 'battery', 'the stored value stays the template\'s');
  });

  test('gets a string option, and a label by the one locale, on a site in one language', () => {
    const site = siteDescription(withPower({ ...POWER, options: [{ value: 'battery', label: { en_GB: 'Battery' } }, 'mains'] }, { alone: true }));
    assert.equal(optionLabel(report('battery'), 'power', new URL('http://localhost/reports/lamps/'), { site }), 'Battery');
    assert.equal(optionLabel(report('mains'), 'power', 'en-GB', { site }), 'mains');
  });

  test('gets null for a post that holds no value', () => {
    assert.equal(optionLabel(report(), 'power', 'en-GB', { site: siteDescription(withPower()) }), null);
  });

  test('is refused a field that is no select of the post\'s type', () => {
    const site = siteDescription(withPower());
    assert.throws(() => optionLabel(report('battery'), 'colour', 'en-GB', { site }), /optionLabel\(\): the type report has no select named colour/);
    assert.throws(() => optionLabel(report('battery'), 'documents', 'en-GB', { site }), /optionLabel\(\): the type report has no select named documents/);
    assert.throws(() => optionLabel(report('battery'), 'power', undefined, { site }), /optionLabel\(\) takes the page's language as its address, Astro\.url, or a language tag/);
  });
});
