// A coming version's form (ADR 0098), without a browser: what its status group shows by its
// status, its triggers beside the moment a moment alone stays in, the source file a Save writes,
// which names its post and holds its date and its moment apart, and the check at Save of a moment
// another coming version of the same post has.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { notedAlike } from '../src/cms/alike.js';
import { cmsConfig } from '../src/cms/config.js';
import { languageOfPane, otherAtMoment, postKnown, versionsIn } from '../src/cms/coming-version/model.js';
import { hiddenBy } from '../src/cms/groups/menu.js';
import { inPane } from '../src/cms/publishing/status.js';
import { sourceFormat } from '../src/cms/groups/source.js';
import { othersAtSave, rowsOf, writtenTo } from '../src/cms/schedule/model.js';
import { notedMoments } from '../src/cms/time-zone.js';
import { siteDescription } from '../src/site-description.js';
import { twoLanguages } from './lib/two-languages.js';

const LATER = '2026-12-01T09:00:00Z';
const launch = { published: [[{ words: 'launch' }]], since: '2026-11-20T10:00:00Z' };

describe('what a coming version\'s status group shows', () => {
  test('its moment only while it is scheduled for a moment alone', () => {
    assert.equal(hiddenBy('notScheduledByMoment', { status: 'draft', moment: LATER }), true);
    assert.equal(hiddenBy('notScheduledByMoment', { status: 'published', moment: LATER }), true);
    assert.equal(hiddenBy('notScheduledByMoment', { status: 'scheduled', moment: '' }), false);
    assert.equal(hiddenBy('notScheduledByMoment', { status: 'scheduled', moment: LATER, triggers: '' }), false);
    assert.equal(hiddenBy('notScheduledByMoment', { status: 'scheduled', moment: '', triggers: [[launch]] }), true);
  });
});

describe('the triggers a coming version\'s form holds', () => {
  test('a moment alone is its moment, never its date, and other triggers are held without a moment', () => {
    const date = '2026-03-03T08:00:00Z';
    assert.deepEqual(rowsOf({ date, moment: LATER, triggers: '' }, 'moment'), [[{ moment: LATER }]]);
    assert.deepEqual(rowsOf({ date, moment: '', triggers: '' }, 'moment'), []);
    assert.deepEqual(rowsOf({ date, moment: '', triggers: [[launch]] }, 'moment'), [[launch]]);
    assert.deepEqual(writtenTo([[{ moment: LATER }]], 'moment'), { moment: LATER, triggers: '' });
    assert.deepEqual(writtenTo([[{ moment: LATER }, launch]], 'moment'), { moment: '', triggers: [[{ moment: LATER }, launch]] });
  });

  test('a post\'s are held as they always were, a moment alone in its date', () => {
    assert.deepEqual(rowsOf({ date: LATER, triggers: '' }), [[{ moment: LATER }]]);
    assert.deepEqual(writtenTo([[{ moment: LATER }]]), { date: LATER, triggers: '' });
  });
});

describe('the cycle of posts that wait for each other', () => {
  test('never runs through a coming version, whose going out is no publishing that a post waits for', () => {
    const posts = [
      { file: 'articles/bbbbbbbbbbbb.md', status: 'scheduled', type: 'article', title: 'The programme', triggers: [[launch]] },
      { file: 'articles-coming/cccccccccccc.md', status: 'scheduled', type: 'article', title: 'The launch', triggers: [[launch]] },
    ];
    assert.deepEqual(othersAtSave(posts, { folder: 'articles', id: 'aaaaaaaaaaaa', language: null }).map(({ file }) => file), ['articles/bbbbbbbbbbbb.md']);
  });
});

describe('the source file a Save of a coming version writes', () => {
  const file = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
  const made = cmsConfig(siteDescription(JSON.parse(readFileSync(file('site-template/files/site-description.json'), 'utf8'))), { forgejo: 'http://localhost:4403', repository: 'lantern/source', clientId: 'the-client', site: 'http://localhost:4401' });
  const format = sourceFormat(made.konzilo.groups[made.collections.find((one) => one.name === 'articles-coming').format]);
  // Sveltia's own formatter of YAML front matter, as far as these files go.
  const serialize = (data) => JSON.stringify(data);
  const written = (data) => JSON.parse(format.toFile(data, { serialize }));

  test('names its post and holds its date and its moment apart', () => {
    const read = format.fromFile('---\nversionOf: aaaaaaaaaaaa\ntitle: The offer\nstatus: scheduled\ndate: 2026-03-03T08:00:00Z\nmoment: 2026-12-01T09:00:00Z\n---\nThe body.\n');
    assert.equal(read.versionOf, 'aaaaaaaaaaaa');
    assert.deepEqual(read['group-status'], { status: 'scheduled', date: '2026-03-03T08:00:00Z', moment: '2026-12-01T09:00:00Z' });
    assert.deepEqual(written(read), { versionOf: 'aaaaaaaaaaaa', title: 'The offer', status: 'scheduled', date: '2026-03-03T08:00:00Z', moment: '2026-12-01T09:00:00Z', body: 'The body.' });
  });

  test('holds the choice to date the post by the moment only while it is on, and then no date', () => {
    const on = { versionOf: 'aaaaaaaaaaaa', 'group-name': { title: 'The offer' }, 'group-status': { status: 'scheduled', moment: LATER, triggers: '', date: '', dateByMoment: true, publishedWith: '' }, body: '' };
    assert.deepEqual(written(on), { versionOf: 'aaaaaaaaaaaa', title: 'The offer', status: 'scheduled', moment: LATER, dateByMoment: true, body: '' });
    const off = { ...on, 'group-status': { ...on['group-status'], date: '2026-03-03T08:00:00Z', dateByMoment: '' } };
    assert.deepEqual(written(off), { versionOf: 'aaaaaaaaaaaa', title: 'The offer', status: 'scheduled', date: '2026-03-03T08:00:00Z', moment: LATER, body: '' });
  });
});

describe('the check at Save of a moment another coming version of the same post has', () => {
  const others = [
    { id: 'bbbbbbbbbbbb', title: 'The offer, opened', versionOf: 'aaaaaaaaaaaa', status: 'scheduled', moment: LATER, triggers: null },
    { id: 'cccccccccccc', title: 'The offer, as a draft', versionOf: 'aaaaaaaaaaaa', status: 'draft', moment: '2026-12-24T09:00:00Z', triggers: null },
    { id: 'dddddddddddd', title: 'Another page', versionOf: 'eeeeeeeeeeee', status: 'scheduled', moment: '2026-12-31T09:00:00Z', triggers: null },
    { id: 'ffffffffffff', title: 'The offer, by triggers', versionOf: 'aaaaaaaaaaaa', status: 'scheduled', moment: '2027-01-01T09:00:00Z', triggers: [[launch]] },
  ];
  const mine = { id: 'gggggggggggg', versionOf: 'aaaaaaaaaaaa' };

  test('finds the other, scheduled for the same moment, however the moment is written', () => {
    assert.equal(otherAtMoment(others, { ...mine, moment: LATER })?.title, 'The offer, opened');
    assert.equal(otherAtMoment(others, { ...mine, moment: '2026-12-01T10:00:00+01:00' })?.title, 'The offer, opened');
  });

  test('finds none at another moment, in a draft, in another post\'s coming version, in one that waits for triggers, or in itself', () => {
    assert.equal(otherAtMoment(others, { ...mine, moment: '2026-12-02T09:00:00Z' }), null);
    assert.equal(otherAtMoment(others, { ...mine, moment: '2026-12-24T09:00:00Z' }), null);
    assert.equal(otherAtMoment(others, { ...mine, moment: '2026-12-31T09:00:00Z' }), null);
    assert.equal(otherAtMoment(others, { ...mine, moment: '2027-01-01T09:00:00Z' }), null);
    assert.equal(otherAtMoment(others, { id: 'bbbbbbbbbbbb', versionOf: 'aaaaaaaaaaaa', moment: LATER }), null);
    assert.equal(otherAtMoment(others, { ...mine, moment: '' }), null);
  });

  test('reads the coming versions of a type from their folder in the source, each file by its ID, a language\'s from its folder', async () => {
    const files = {
      'articles-coming/sv-SE': ['bbbbbbbbbbbb.md', 'cccccccccccc.md', '.gitkeep'],
      'articles-coming/sv-SE/bbbbbbbbbbbb.md': '---\nversionOf: aaaaaaaaaaaa\ntitle: Erbjudandet\nstatus: scheduled\nmoment: 2026-12-01T09:00:00Z\n---\n',
      'articles-coming/sv-SE/cccccccccccc.md': '---\nversionOf: aaaaaaaaaaaa\ntitle: 2027\nstatus: scheduled\ntriggers:\n  - - moment: 2026-12-24T09:00:00Z\n---\n',
    };
    const reader = { names: async (path) => files[path] ?? null, text: async (path) => files[path] ?? null };
    assert.deepEqual(await versionsIn(reader, 'articles-coming/sv-SE'), [
      { id: 'bbbbbbbbbbbb', title: 'Erbjudandet', versionOf: 'aaaaaaaaaaaa', status: 'scheduled', moment: '2026-12-01T09:00:00Z', triggers: null },
      { id: 'cccccccccccc', title: '2027', versionOf: 'aaaaaaaaaaaa', status: 'scheduled', moment: null, triggers: [[{ moment: '2026-12-24T09:00:00Z' }]] },
    ]);
    assert.deepEqual(await versionsIn(reader, 'pages-coming'), [], 'a folder the source does not hold has none');
  });

  test('but one whose file cannot be read, which the others are read beside', async () => {
    const files = {
      'articles-coming': ['bbbbbbbbbbbb.md', 'cccccccccccc.md', 'dddddddddddd.md'],
      'articles-coming/bbbbbbbbbbbb.md': '---\nversionOf: aaaaaaaaaaaa\ntitle: The offer\nstatus: published\n---\n',
      'articles-coming/cccccccccccc.md': '---\ntitle: *Unknown\n---\n',
      'articles-coming/dddddddddddd.md': `---\ntitle: ${'['.repeat(5000)}${']'.repeat(5000)}\n---\n`,
    };
    const reader = { names: async (path) => files[path] ?? null, text: async (path) => files[path] ?? null };
    assert.deepEqual((await versionsIn(reader, 'articles-coming')).map(({ id }) => id), ['bbbbbbbbbbbb']);
  });
});

describe('what stands under a coming version\'s fields', () => {
  const place = { forgejo: 'http://localhost:4403', repository: 'lantern/source', clientId: 'the-client', site: 'http://localhost:4401' };
  const fieldsOf = (made) => made.collections.find((one) => one.name === 'articles-coming').fields;

  test('the time zone a moment is taken in, under its moment and under its date', () => {
    const status = fieldsOf(notedMoments(cmsConfig(twoLanguages(), place), 'In your zone.')).find((one) => one.name === 'group-status');
    assert.deepEqual(status.fields.filter((one) => one.hint).map((one) => [one.name, one.hint]), [['moment', 'In your zone.'], ['date', 'In your zone.']]);
  });

  test('nothing of where it is written under what names its post, which nobody writes', () => {
    const [versionOf] = fieldsOf(notedAlike(cmsConfig(twoLanguages(), place)));
    assert.equal(versionOf.name, 'versionOf');
    assert.equal(versionOf.hint_localized, undefined);
  });
});

describe('the post a coming version is of, as the publish status says of it', () => {
  const status = { posts: [
    { file: 'articles/aaaaaaaaaaaa.md', status: 'live', title: 'The offer', date: '2026-10-01T08:00:00.000Z' },
    { file: 'pages/en-GB/bbbbbbbbbbbb.md', status: 'live', title: 'Terms', date: '2026-01-01T00:00:00Z' },
    { file: 'pages/sv-SE/bbbbbbbbbbbb.md', status: 'draft', title: 'Villkor' },
    { file: 'pages/cccccccccccc.md', status: 'being-published' },
  ] };

  test('is known by its title, the date its content file holds and whether nothing of it is published, in the language of the form\'s pane', () => {
    assert.deepEqual(postKnown(status, { collection: 'articles', id: 'aaaaaaaaaaaa', language: null }), { title: 'The offer', date: '2026-10-01T08:00:00Z', unpublished: false });
    assert.deepEqual(postKnown(status, { collection: 'pages', id: 'bbbbbbbbbbbb', language: 'sv-SE' }), { title: 'Villkor', date: null, unpublished: true });
    assert.deepEqual(postKnown(status, { collection: 'pages', id: 'bbbbbbbbbbbb', language: 'en-GB' }), { title: 'Terms', date: '2026-01-01T00:00:00Z', unpublished: false });
    assert.deepEqual(postKnown(status, { collection: 'pages', id: 'cccccccccccc', language: null }), { title: 'cccccccccccc', date: null, unpublished: false }, 'by its ID where no build has read its title, and as published while that is not known');
  });

  test('is not known where the source holds no file of it, in its type\'s collection and the pane\'s language', () => {
    assert.equal(postKnown(status, { collection: 'articles', id: 'zzzzzzzzzzzz', language: null }), null);
    assert.equal(postKnown(status, { collection: 'pages', id: 'aaaaaaaaaaaa', language: null }), null);
    assert.equal(postKnown(status, { collection: 'pages', id: 'bbbbbbbbbbbb', language: 'de-DE' }), null);
  });

  test('the language of a form\'s pane is one of the site\'s, and none on a site in one, whatever Sveltia calls its one pane, by the rule the pane\'s files are found by', () => {
    assert.equal(languageOfPane('sv-SE'), 'sv-SE');
    assert.equal(languageOfPane('_default'), null);
    assert.equal(languageOfPane(null), null);
    assert.equal(languageOfPane(undefined), undefined, 'not known until the field is drawn');
    const files = [{ file: 'pages/en-GB/bbbbbbbbbbbb.md' }, { file: 'pages/sv-SE/bbbbbbbbbbbb.md' }];
    for (const pane of ['sv-SE', '_default', null]) {
      const language = languageOfPane(pane);
      assert.deepEqual(inPane(files, pane), language === null ? files : files.filter(({ file }) => file.split('/')[1] === language), String(pane));
    }
  });
});
