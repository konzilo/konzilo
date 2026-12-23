// Sveltia's configuration for the coming versions of a site's posts (ADR 0098): each type has a
// collection of its own for them, in the folder beside the type's, with the type's form, which the
// editor's navigation leaves out; the form says what it is above its fields, and its status group
// holds the moment a version goes out apart from the post's date.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { cmsConfig } from '../src/cms/config.js';
import { siteDescription } from '../src/site-description.js';
import { twoLanguages } from './lib/two-languages.js';

const file = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const place = { forgejo: 'http://localhost:4403', repository: 'lantern/source', clientId: 'the-client', site: 'http://localhost:4401', preview: 'http://localhost:4404' };
const declared = () => JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'));
const config = cmsConfig(siteDescription(declared()), place);
const inTwo = cmsConfig(twoLanguages(), place);
const collection = (name, made = config) => made.collections.find((one) => one.name === name);
const group = (fields, name) => fields.find((one) => one.name === name);
// A form's fields by name, a group of the core's with the fields it holds.
const shape = (name, made = config) => collection(name, made).fields.map((one) => (one.name.startsWith('group-') && one.fields ? [one.name, one.fields.map((each) => each.name)] : one.name));

describe('a collection for each type\'s coming versions', () => {
  test('stands in the folder beside the type\'s, in the type\'s format, each entry named by an ID of its own', () => {
    for (const name of ['pages', 'canvases', 'articles']) {
      const posts = collection(name);
      const versions = collection(`${name}-coming`);
      assert.equal(versions.folder, `${name}-coming`, name);
      assert.equal(versions.extension, 'md');
      assert.equal(versions.format, posts.format);
      assert.deepEqual(versions.slug, { template: '{{uuid_short}}', editable: false });
      assert.equal(versions.identifier_field, 'group-name.title');
      assert.equal(versions.summary, '{{group-name.title}}');
    }
  });

  test('begins no entry by itself, since a coming version is begun from its post', () => {
    assert.equal(collection('articles-coming').create, false);
  });

  test('is named for its type, as its coming versions, in the interface language', () => {
    assert.equal(collection('articles-coming').label, 'Articles (coming versions)');
    assert.equal(collection('articles-coming').label_singular, 'article (coming version)');
    const swedish = cmsConfig(siteDescription(declared()), { ...place, language: 'sv' });
    assert.equal(collection('pages-coming', swedish).label, `${collection('pages', swedish).label} (kommande versioner)`);
    assert.equal(collection('pages-coming', swedish).label_singular, `${collection('pages', swedish).label_singular} (kommande version)`);
  });

  test('holds its post\'s languages side by side on a site in several, each in its folder', () => {
    assert.equal(collection('articles-coming', inTwo).i18n, true);
    assert.equal(collection('articles-coming').i18n, undefined);
  });

  test('is in no list group, so that the editor\'s navigation leaves it out, and comes after every collection that is in one', () => {
    const grouped = config.konzilo.collectionGroups.flatMap(({ collections }) => collections);
    assert.deepEqual(grouped.filter((name) => name.endsWith('-coming')), []);
    assert.deepEqual(config.collections.map(({ name }) => name), [...grouped, 'articles-coming', 'pages-coming', 'canvases-coming', 'reports-coming']);
  });

  test('has a pane of the live preview, as its type\'s collection has, and no choice of a post leads to it', () => {
    assert.deepEqual(config.konzilo.preview.collections, ['articles', 'pages', 'canvases', 'reports', 'articles-coming', 'pages-coming', 'canvases-coming', 'reports-coming']);
    const relations = JSON.stringify(config.collections).match(/"collection":"[^"]+"/g) ?? [];
    assert.deepEqual(relations.filter((one) => one.includes('-coming')), []);
  });

  test('holds each field of the site\'s own the same in every language, as its type\'s does', () => {
    const several = twoLanguages();
    const made = cmsConfig(several, place);
    for (const [name, fields] of Object.entries(made.konzilo.alike ?? {}).filter(([name]) => !name.endsWith('-coming'))) assert.deepEqual(made.konzilo.alike[`${name}-coming`], fields, name);
  });
});

describe('the form of a coming version', () => {
  test('is its type\'s, with what says it is a coming version above its fields, and the share links under its status as in a post\'s', () => {
    assert.deepEqual(shape('articles-coming'), [
      'versionOf',
      ['group-name', ['title', 'breadcrumb', 'slug']],
      ['group-status', ['status', 'moment', 'triggers', 'dateByMoment', 'date', 'publishedWith']],
      'konzilo-shares',
      ...shape('articles').slice(shape('articles').indexOf('konzilo-shares') + 1),
    ]);
    assert.deepEqual(shape('pages-coming').slice(3), shape('pages').slice(shape('pages').indexOf('konzilo-shares')));
  });

  test('has the share links\' field as its type\'s form has it, in each language of a site in several, and none where the copy has no preview\'s host', () => {
    const shares = (name, description) => collection(name, description).fields.find((field) => field.name === 'konzilo-shares');
    assert.deepEqual(shares('articles-coming'), shares('articles'));
    assert.deepEqual(shares('articles-coming', inTwo), shares('articles', inTwo));
    assert.ok(shares('articles-coming', inTwo).languages.length > 1);
    assert.equal(collection('articles-coming', cmsConfig(siteDescription(declared()), { ...place, preview: null })).fields.some((field) => field.name === 'konzilo-shares'), false);
  });

  test('names its post in a field of its own, which knows the collection the post\'s form is in', () => {
    const [versionOf] = collection('pages-coming').fields;
    assert.deepEqual(versionOf, { name: 'versionOf', label: 'Coming version', widget: 'konzilo-version-of', required: false, readonly: true, collection: 'pages' });
    assert.equal(collection('pages-coming', inTwo).fields[0].i18n, 'duplicate');
  });

  test('names its post in a field read-only to Sveltia, which its Clear and Clear All, and its restoring of defaults, leave alone, since nobody could name the post again', () => {
    for (const made of [config, inTwo]) {
      for (const { name, fields } of made.collections.filter((one) => one.name.endsWith('-coming'))) assert.equal(fields.find((one) => one.name === 'versionOf').readonly, true, name);
    }
  });

  test('has the three choices of status, a draft at first', () => {
    const status = group(collection('articles-coming').fields, 'group-status');
    assert.deepEqual(status.fields[0].options.map(({ value }) => value), ['draft', 'scheduled', 'published']);
    assert.deepEqual(status.default, { status: 'draft' });
  });

  test('holds the moment it goes out in a field of its own, shown while it is scheduled for a moment alone, and its triggers, which keep a moment alone there', () => {
    const { fields } = group(collection('articles-coming').fields, 'group-status');
    const moment = fields.find((one) => one.name === 'moment');
    assert.deepEqual(moment, { name: 'moment', label: 'Moment', widget: 'datetime', required: false, input_timezone: 'local', output_utc: true, hiddenWhen: 'notScheduledByMoment' });
    const triggers = fields.find((one) => one.name === 'triggers');
    assert.equal(triggers.momentIn, 'moment');
    assert.equal(triggers.hiddenWhen, 'notScheduled');
    assert.equal(group(collection('articles').fields, 'group-status').fields.find((one) => one.name === 'triggers').momentIn, undefined);
  });

  test('holds the post\'s date, always in sight and labelled, and before it the choice to date the post by the moment the version goes out, off at first', () => {
    const { fields } = group(collection('articles-coming').fields, 'group-status');
    const date = fields.find((one) => one.name === 'date');
    assert.deepEqual(date, { name: 'date', label: 'Date', widget: 'konzilo-version-date', required: false, input_timezone: 'local', output_utc: true, collection: 'articles' });
    const choice = fields.find((one) => one.name === 'dateByMoment');
    assert.deepEqual(choice, { name: 'dateByMoment', label: 'Date the post by the moment this version goes out', widget: 'konzilo-date-by-moment', required: false, labelled: false });
    const swedish = cmsConfig(siteDescription(declared()), { ...place, language: 'sv' });
    assert.equal(group(collection('articles-coming', swedish).fields, 'group-status').fields.find((one) => one.name === 'dateByMoment').label, 'Datera posten till tidpunkten då versionen går ut');
  });

  test('has neither the date nor its choice where its type has no date', () => {
    const own = declared();
    own.types.note = { label: 'Note', plural: 'Notes', collection: 'notes', elements: ['paragraph'] };
    const made = cmsConfig(siteDescription(own), place);
    assert.deepEqual(shape('notes-coming', made)[2], ['group-status', ['status', 'moment', 'triggers', 'publishedWith']]);
  });

  test('on a site in several languages gives each language its own status, moment, triggers, date and choice, and keeps the publishing set alike in a group of its own', () => {
    const { fields } = collection('articles-coming', inTwo);
    const status = group(fields, 'group-status');
    assert.equal(status.i18n, true);
    assert.deepEqual(status.fields.map((one) => [one.name, one.i18n]), [['status', true], ['moment', true], ['triggers', true], ['dateByMoment', true], ['date', true]]);
    assert.deepEqual(group(fields, 'group-set').fields.map((one) => one.name), ['publishedWith', 'translationsTogether']);
  });

  test('reads a coming version\'s moment and its choice into the status group, in every format', () => {
    for (const format of Object.keys(config.konzilo.groups)) assert.deepEqual(config.konzilo.groups[format]['group-status'], ['status', 'date', 'triggers', 'publishedWith', 'moment', 'dateByMoment'], format);
  });
});

// What a post's form holds of its coming versions (ADR 0098): the field type of the status, which
// draws a published post's as one line with its acts, and the list of the post's coming versions
// under the status group.
describe('a post\'s form, for its coming versions', () => {
  test('draws the status with the core\'s own field, which keeps the three choices and knows the collection of the type\'s coming versions', () => {
    const status = group(collection('articles').fields, 'group-status').fields[0];
    assert.equal(status.widget, 'konzilo-status');
    assert.deepEqual(status.options, [{ value: 'draft', label: 'Draft' }, { value: 'scheduled', label: 'Scheduled' }, { value: 'published', label: 'Published' }]);
    assert.equal(status.default, 'draft');
    assert.equal(status.versions, 'articles-coming');
    assert.equal(status.address, true);
  });

  test('says of a type with no address that its posts have no page', () => {
    const own = declared();
    own.types.note = { label: 'Note', plural: 'Notes', collection: 'notes', elements: ['paragraph'] };
    const made = cmsConfig(siteDescription(own), place);
    assert.equal(group(collection('notes', made).fields, 'group-status').fields[0].address, false);
  });

  test('draws a coming version\'s status with the same field, in the form of the versions\' own collection', () => {
    const status = group(collection('pages-coming').fields, 'group-status').fields[0];
    assert.equal(status.widget, 'konzilo-status');
    assert.equal(status.versions, 'pages-coming');
  });

  test('lists the post\'s coming versions under the status, in a field that writes nothing to the post\'s file', () => {
    for (const name of ['articles', 'pages', 'canvases']) {
      const names = shape(name);
      const at = names.findIndex((one) => Array.isArray(one) && one[0] === 'group-status');
      assert.equal(names[at + 1], 'konzilo-coming-versions', name);
      assert.deepEqual(collection(name).fields.find((one) => one.name === 'konzilo-coming-versions'), { name: 'konzilo-coming-versions', label: 'Coming versions', widget: 'konzilo-coming-versions', required: false, posts: name, versions: `${name}-coming` });
    }
    const swedish = cmsConfig(siteDescription(declared()), { ...place, language: 'sv' });
    assert.equal(collection('articles', swedish).fields.find((one) => one.name === 'konzilo-coming-versions').label, 'Kommande versioner');
  });

  test('lists them under the publishing set on a site in several languages, the same field in every language\'s pane', () => {
    const names = collection('articles', inTwo).fields.map((one) => one.name);
    assert.deepEqual(names.slice(1, 4), ['group-status', 'group-set', 'konzilo-coming-versions']);
    assert.equal(collection('articles', inTwo).fields.find((one) => one.name === 'konzilo-coming-versions').i18n, 'duplicate');
  });

  test('gives a coming version\'s own form no such list', () => {
    assert.ok(!shape('articles-coming').includes('konzilo-coming-versions'));
  });
});

