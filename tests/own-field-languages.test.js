// A field of the site's own written per language or held the same in each (ADR 0042),
// by its `translated`, on the site in two languages the suites share (tests/lib/two-languages.js),
// with fields of the site's own added to its report and its article: the checker reads it, the
// editor's configuration holds it as Sveltia's `true` or `duplicate`, the check at Save refuses
// languages that differ in a field held the same in each, and the intake reads such a field from
// the main language's file.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { differingAlike, notedAlike } from '../src/cms/alike.js';
import { cmsConfig } from '../src/cms/config.js';
import { demoSource } from '../src/demo-source.js';
import { intake } from '../src/intake/index.js';
import { siteDescription } from '../src/site-description.js';
import { namedImages, NOW, run as runIntake, sourcePost } from './lib/intake.js';
import { declared, POSTS, TWO_LANGUAGES_DEMO, twoLanguages } from './lib/two-languages.js';

// The fields of the site's own the tests add: one of each kind, none saying how it is held.
const OWN = Object.freeze({
  subtitle: { label: 'Subtitle', type: 'string', control: 'text' },
  summary: { label: 'Summary', type: 'string', control: 'textarea' },
  edition: { label: 'Edition', type: 'string', control: 'select', options: ['first', 'second'] },
  share: { label: 'Share', type: 'number', control: 'number' },
  lamps: { label: 'Lamps', type: 'integer', control: 'number' },
  lit: { label: 'Lit', type: 'boolean', control: 'toggle' },
  counted: { label: 'Counted', type: 'date', control: 'date' },
});

// The fixture's description as declared, its report given OWN and `extra`, and its article `article`.
// `alone`: the site in British English alone, each type and taxonomy at its English address.
function withOwn({ extra = {}, article = {}, alone = false } = {}) {
  const given = declared();
  given.types.report.fields = { ...given.types.report.fields, ...structuredClone(OWN), ...extra };
  given.types.article.fields = article;
  if (alone) {
    delete given.languages;
    given.language = 'en_GB';
    for (const type of [...Object.values(given.types), ...Object.values(given.taxonomies ?? {})]) if (type.address && typeof type.address === 'object') type.address = type.address.en_GB;
  }
  return given;
}

const translatedOf = (site, type) => Object.fromEntries(site.types[type].fields.filter((one) => one.kind === 'meta' || one.kind === 'document').map((one) => [one.name, one.translated]));

describe('the checker', () => {
  test('holds a text per language, and a select, a number, a boolean, a date and a document the same in each, where a field says nothing', () => {
    assert.deepEqual(translatedOf(siteDescription(withOwn()), 'report'), {
      documents: false, subtitle: true, summary: true, edition: false, share: false, lamps: false, lit: false, counted: false,
    });
  });

  test('takes translated true or false on a field of any kind, on a site in two languages and in one', () => {
    const flipped = (value) => Object.fromEntries(Object.entries(OWN).map(([name, field]) => [name, { ...field, translated: value }]));
    for (const alone of [false, true]) {
      const on = translatedOf(siteDescription(withOwn({ extra: { ...flipped(true), documents: { label: 'Documents', type: 'document', control: 'document', translated: true } }, alone })), 'report');
      assert.ok(Object.values(on).every((one) => one === true), JSON.stringify(on));
      const off = translatedOf(siteDescription(withOwn({ extra: flipped(false), alone })), 'report');
      assert.ok(Object.values(off).every((one) => one === false), JSON.stringify(off));
    }
  });

  test('refuses any other value of translated, naming the field', () => {
    for (const value of ['yes', 1, null, 'duplicate']) {
      assert.throws(() => siteDescription(withOwn({ extra: { subtitle: { ...OWN.subtitle, translated: value } } })), /types\.report\.fields\.subtitle\.translated: must be true or false/, JSON.stringify(value));
      assert.throws(() => siteDescription(withOwn({ extra: { documents: { label: 'Documents', type: 'document', control: 'document', translated: value } } })), /types\.report\.fields\.documents\.translated: must be true or false/, JSON.stringify(value));
    }
  });

  test('refuses a field of one name on two built-in types held per language on one and the same in each on the other, on a site in several languages', () => {
    const given = withOwn({ article: { mood: { label: 'Mood', type: 'string', control: 'text' } } });
    given.types.page.fields = { mood: { label: 'Mood', type: 'string', control: 'text', translated: false } };
    assert.throws(() => siteDescription(given), /types\.page\.fields\.mood\.translated: the built-in article has a field of the site's own by this name written per language/);
    given.types.page.fields.mood.translated = true;
    assert.doesNotThrow(() => siteDescription(given));
  });
});

describe('the editor\'s configuration', () => {
  const PLACE = { forgejo: 'http://localhost:4403', repository: 'lantern/source', clientId: 'the-client', site: 'http://localhost:4401' };
  const made = (given) => cmsConfig(siteDescription(given), PLACE);
  const fieldsOf = (config, collection) => config.collections.find((one) => one.name === collection).fields;
  // A field, where it stands alone, in a group of the core's, or as a group of one's own field.
  const fieldIn = (fields, name) => fields.flatMap((one) => (one.fields && one.name.startsWith('group-') ? one.fields : one.field ? [one.field] : [one])).find((one) => one.name === name);
  const languageOf = (fields, name) => {
    const alone = fields.find((one) => one.name === name);
    if (alone) return alone.i18n;
    return fields.find((one) => one.fields?.some((member) => member.name === name))?.i18n;
  };

  test('writes Sveltia\'s true for a field written per language, and its duplicate for one the same in each', () => {
    const fields = fieldsOf(made(withOwn()), 'reports');
    assert.deepEqual(Object.fromEntries(['subtitle', 'summary', 'edition', 'share', 'lamps', 'lit', 'counted', 'documents'].map((name) => [name, languageOf(fields, name)])), {
      subtitle: true, summary: true, edition: 'duplicate', share: 'duplicate', lamps: 'duplicate', lit: 'duplicate', counted: 'duplicate', documents: 'duplicate',
    });
  });

  test('holds a field as its translated says, whatever its kind', () => {
    const fields = fieldsOf(made(withOwn({ extra: {
      subtitle: { ...OWN.subtitle, translated: false },
      edition: { ...OWN.edition, translated: true },
      lit: { ...OWN.lit, translated: true },
      documents: { label: 'Documents', type: 'document', control: 'document', translated: true },
    } })), 'reports');
    assert.deepEqual(['subtitle', 'edition', 'lit', 'documents'].map((name) => languageOf(fields, name)), ['duplicate', true, true, true]);
  });

  test('keeps a built-in type\'s own fields that differ in their way in two groups, those the same in each under those per language', () => {
    const config = made(withOwn({ article: { mood: { label: 'Mood', type: 'string', control: 'text' }, rating: { label: 'Rating', type: 'integer', control: 'number' } } }));
    const fields = fieldsOf(config, 'articles');
    const own = fields.find((one) => one.name === 'group-own');
    const alike = fields.find((one) => one.name === 'group-ownAlike');
    assert.deepEqual([own.label, own.i18n, own.fields.map((one) => one.name)], ['Other fields', true, ['mood']]);
    assert.deepEqual([alike.label, alike.i18n, alike.fields.map((one) => one.name)], ['Other fields, the same in every language', 'duplicate', ['rating']]);
    assert.equal(fields.indexOf(alike), fields.indexOf(own) + 1);
    assert.deepEqual(config.konzilo.groups['yaml-frontmatter']['group-own'], ['mood']);
    assert.deepEqual(config.konzilo.groups['yaml-frontmatter']['group-ownAlike'], ['rating']);
  });

  test('keeps a built-in type\'s own fields all the same in each in the second group alone, under the first group\'s label', () => {
    const fields = fieldsOf(made(withOwn({ article: { rating: { label: 'Rating', type: 'integer', control: 'number' } } })), 'articles');
    assert.equal(fields.find((one) => one.name === 'group-own'), undefined);
    const alike = fields.find((one) => one.name === 'group-ownAlike');
    assert.deepEqual([alike.label, alike.i18n], ['Other fields', 'duplicate']);
  });

  test('names the fields of the site\'s own held the same in each, by collection, which the check at Save compares', () => {
    const config = made(withOwn({ article: { rating: { label: 'Rating', type: 'integer', control: 'number' } } }));
    assert.deepEqual(config.konzilo.alike.reports.map(({ name }) => name), ['documents', 'edition', 'share', 'lamps', 'lit', 'counted']);
    assert.deepEqual(config.konzilo.alike.articles, [{ name: 'rating', label: 'Rating', type: 'integer' }]);
    assert.equal(config.konzilo.alike.pages, undefined);
  });

  // Sveltia draws a field held the same in each read-only in another language's pane, and hides
  // its hint there; the editor gives each such field it draws on its own, outside a group of the
  // core's, the words the core's group says, in the other languages' panes alone (ADR 0042).
  test('says in the other languages\' panes of each field the same in each that Sveltia draws on its own where it is written', () => {
    const ALIKE = 'The same in every language, written in English (UK).';
    const noted = notedAlike(made(withOwn({ article: { rating: { label: 'Rating', type: 'integer', control: 'number' } } })));
    const hints = (collection) => Object.fromEntries(fieldsOf(noted, collection).filter((one) => one.hint_localized).map((one) => [one.name, one.hint_localized]));
    const each = { 'en-GB': '', 'sv-SE': ALIKE };
    assert.deepEqual(hints('reports'), { documents: each, edition: each, share: each, lamps: each, lit: each, counted: each });
    assert.deepEqual(hints('articles'), { 'group-terms': each });
    assert.deepEqual(hints('pages'), { parent: each });
    assert.deepEqual(hints('categories'), { parent: each });
    // A term's image is written per language, and says itself where it is chosen (image/field.js).
    assert.deepEqual(hints('authors'), {});
    // A field written per language, the core's own groups, which say it themselves, and what holds
    // nothing in the file say nothing.
    for (const name of ['subtitle', 'group-set', 'publishing']) assert.equal(fieldsOf(noted, 'reports').find((one) => one.name === name)?.hint_localized, undefined, name);
    assert.equal(fieldsOf(noted, 'articles').find((one) => one.name === 'group-ownAlike').hint_localized, undefined);
  });

  test('keeps a field\'s own hint in the main language\'s pane where it says where it is written in the others', () => {
    const given = made(withOwn());
    fieldsOf(given, 'reports').find((one) => one.name === 'edition').hint = 'Which printing.';
    assert.deepEqual(fieldsOf(notedAlike(given), 'reports').find((one) => one.name === 'edition').hint_localized, { 'en-GB': 'Which printing.', 'sv-SE': 'The same in every language, written in English (UK).' });
  });

  test('says nothing of where a field is written on a site in one language', () => {
    const given = made(withOwn({ alone: true }));
    assert.deepEqual(notedAlike(given), given);
  });

  test('is the same, byte for byte, on a site in one language with or without translated', () => {
    const flipped = Object.fromEntries(Object.entries(OWN).map(([name, field]) => [name, { ...field, translated: name === 'subtitle' ? false : true }]));
    const without = JSON.stringify(made(withOwn({ alone: true, article: { rating: { label: 'Rating', type: 'integer', control: 'number' } } })));
    const withIt = JSON.stringify(made(withOwn({ alone: true, extra: flipped, article: { rating: { label: 'Rating', type: 'integer', control: 'number', translated: true } } })));
    assert.equal(withIt, without);
    assert.equal(JSON.parse(without).konzilo.alike, undefined);
    assert.ok(!without.includes('"i18n"'));
  });
});

describe('the check at Save', () => {
  const FIELDS = [{ name: 'edition', label: 'Edition', type: 'string' }, { name: 'lit', label: 'Lit', type: 'boolean' }, { name: 'documents', label: 'Documents', type: 'document' }];
  const forms = (english, swedish) => [{ language: 'en-GB', data: english }, { language: 'sv-SE', data: swedish }];

  test('lets languages through that hold the same value of each field held the same in each, or none where the main language holds none', () => {
    assert.deepEqual(differingAlike(forms({ edition: 'first', lit: true, documents: ['a1'] }, { edition: 'first', lit: true, documents: ['a1'] }), FIELDS, 'en-GB'), []);
    assert.deepEqual(differingAlike(forms({ lit: false }, { edition: '', documents: [] }), FIELDS, 'en-GB'), []);
  });

  test('names each field whose value differs in another language from the main language\'s', () => {
    assert.deepEqual(differingAlike(forms({ edition: 'first', lit: true, documents: ['a1'] }, { edition: 'second', lit: true, documents: ['a1', 'b2'] }), FIELDS, 'en-GB'), ['Edition', 'Documents']);
    assert.deepEqual(differingAlike(forms({}, { lit: true }), FIELDS, 'en-GB'), ['Lit']);
  });
});

describe('the intake', () => {
  // The report's English and Swedish source files, and the content files they are published as.
  const site = siteDescription(withOwn({ extra: { subtitle: { ...OWN.subtitle, required: true } } }));
  const fixture = demoSource(twoLanguages(), TWO_LANGUAGES_DEMO).map(({ path, content }) => ({ path, contents: String(content) }));
  const field = (text, key) => new RegExp(`^${key}: (.*)$`, 'm').exec(text ?? '')?.[1];
  const sourceOf = (title) => fixture.find(({ path, contents }) => path.endsWith('.md') && field(contents, 'title') === JSON.stringify(title)).path;
  const REPORT = { en_GB: sourceOf(POSTS.report.en_GB.title), sv_SE: sourceOf(POSTS.report.sv_SE.title) };
  const CONTENT = { en_GB: POSTS.report.en_GB.file, sv_SE: POSTS.report.sv_SE.file };

  // A source file with fields added after its own, or taken out where undefined.
  function changed(contents, fields) {
    const [, head, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(contents);
    const lines = head.split('\n').filter((line) => !Object.hasOwn(fields, line.slice(0, line.indexOf(':'))));
    for (const [key, value] of Object.entries(fields)) if (value !== undefined) lines.push(`${key}: ${typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : JSON.stringify(value)}`);
    return `---\n${lines.join('\n')}\n---\n${body}`;
  }
  const report = (english, swedish) => intake({
    files: fixture.map((file) => (file.path === REPORT.en_GB ? { ...file, contents: changed(file.contents, english) } : file.path === REPORT.sv_SE ? { ...file, contents: changed(file.contents, swedish) } : file)),
    site,
    now: NOW,
    images: namedImages(),
  });
  const contentOf = (result, locale) => result.files.find((one) => one.path === CONTENT[locale])?.contents.toString();
  const warningsOf = (result, locale) => result.warnings.filter((one) => one.file === REPORT[locale]);
  const ENGLISH = { subtitle: 'A count of the lamps', edition: 'first', share: 0.5, lamps: 144, lit: true, counted: '2026-10-01' };

  test('publishes a translation that lacks the fields held the same in each with the main language\'s values, without a warning', () => {
    const result = report(ENGLISH, { subtitle: 'En räkning av lyktorna' });
    assert.deepEqual(result.refusals, []);
    const swedish = contentOf(result, 'sv_SE');
    assert.deepEqual(['subtitle', 'edition', 'share', 'lamps', 'lit', 'counted'].map((name) => field(swedish, name)), ['"En räkning av lyktorna"', '"first"', '0.5', '144', 'true', '2026-10-01']);
    assert.deepEqual(warningsOf(result, 'sv_SE'), []);
    assert.deepEqual(warningsOf(result, 'en_GB'), []);
  });

  test('publishes a translation that holds another value of such a field with the main language\'s, and warns, naming the post and the field', () => {
    const result = report(ENGLISH, { subtitle: 'En räkning av lyktorna', edition: 'second', lamps: 140, lit: true });
    assert.deepEqual(result.refusals, []);
    const swedish = contentOf(result, 'sv_SE');
    assert.deepEqual([field(swedish, 'edition'), field(swedish, 'lamps')], ['"first"', '144']);
    const warned = warningsOf(result, 'sv_SE');
    assert.deepEqual(warned.map((one) => one.field.label), ['Edition', 'Lamps']);
    for (const one of warned) {
      assert.equal(one.post.title, POSTS.report.sv_SE.title);
      assert.match(one.reason, /the same in every language/);
    }
    assert.match(warned[0].reason, /so it is published with the value in English \(UK\)$/);
  });

  test('takes a translation\'s none of such a field where the main language holds none, and warns of a value it holds', () => {
    const result = report({ subtitle: 'A count of the lamps' }, { subtitle: 'En räkning av lyktorna', edition: 'second' });
    assert.equal(field(contentOf(result, 'sv_SE'), 'edition'), undefined);
    assert.deepEqual(warningsOf(result, 'sv_SE').map((one) => one.field.label), ['Edition']);
  });

  test('publishes a translation that lacks a required value of a field written per language with the main language\'s, and warns, naming the post and the field', () => {
    const result = report(ENGLISH, {});
    assert.deepEqual(result.refusals, []);
    assert.equal(field(contentOf(result, 'sv_SE'), 'subtitle'), '"A count of the lamps"');
    const warned = warningsOf(result, 'sv_SE');
    assert.deepEqual(warned.map((one) => one.field.label), ['Subtitle']);
    assert.equal(warned[0].post.title, POSTS.report.sv_SE.title);
    assert.match(warned[0].reason, /so it is published with the value in English \(UK\) until it is saved with its own$/);
  });

  test('keeps a translation\'s own value of a field written per language', () => {
    const result = report(ENGLISH, { subtitle: 'En räkning av lyktorna', summary: 'Kort' });
    assert.equal(field(contentOf(result, 'sv_SE'), 'summary'), '"Kort"');
    assert.equal(field(contentOf(result, 'en_GB'), 'summary'), undefined);
  });

  test('still refuses the main language\'s post that lacks a required value', () => {
    const result = report({}, {});
    assert.ok(result.refusals.some((one) => one.file === REPORT.en_GB && one.field?.label === 'Subtitle'), JSON.stringify(result.refusals));
  });

  test('writes the same files on a site in one language, with or without translated', () => {
    const files = { 'reports/1a2b3c4d5e6f.md': sourcePost({ title: 'The lamp count', slug: 'the-lamp-count', status: 'published', subtitle: 'A count', edition: 'first', lamps: 144 }) };
    const alone = (extra) => runIntake(files, siteDescription(withOwn({ alone: true, extra })));
    const without = alone({});
    const withIt = alone({ subtitle: { ...OWN.subtitle, translated: false }, edition: { ...OWN.edition, translated: true }, lamps: { ...OWN.lamps, translated: true } });
    assert.deepEqual(without.refusals, []);
    assert.deepEqual(withIt.files.map(({ path, contents }) => [path, String(contents)]), without.files.map(({ path, contents }) => [path, String(contents)]));
    assert.deepEqual(withIt.warnings, without.warnings);
  });
});
