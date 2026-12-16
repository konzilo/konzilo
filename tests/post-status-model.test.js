// How a post stands in its form (ADR 0098), as values: whether its form draws the status as the one
// line of a published post, what a new coming version's form holds by what it is begun from, which
// of a post's coming versions a pane's language lists, how many will wait once the post is
// unpublished, and where a person lands who leaves a coming version's form.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { begunValues, hasVersionIn, landingOf, maybeOut, oldBackupOf, pageOf, rowsOf, savedStatus, savedTitle, standsPublished, waitingOnce } from '../src/cms/post-status/model.js';

const STATUS = 'group-status.status';

describe('whether a post stands published in its form', () => {
  test('goes by the status its file holds, never by what the form holds unsaved', () => {
    assert.equal(standsPublished({ saved: 'published', live: false }), true);
    assert.equal(standsPublished({ saved: 'draft', live: false }), false);
    assert.equal(standsPublished({ saved: null, live: false }), false, 'a post never saved');
  });

  test('takes a scheduled post that is live on the site as published, since it went out at its moment', () => {
    assert.equal(standsPublished({ saved: 'scheduled', live: true }), true);
    assert.equal(standsPublished({ saved: 'scheduled', live: false }), false, 'one that waits');
    assert.equal(standsPublished({ saved: 'draft', live: true }), false, 'a draft on its way off the site');
  });

  test('reads the saved status from the entry Sveltia holds now, which a save brings up to date, in the language of the pane', () => {
    const entry = (status) => ({ id: 'e1', locales: { _default: { content: { [STATUS]: status } } } });
    const draft = { originalEntry: entry('draft') };
    assert.equal(savedStatus({ draft, entries: [entry('published')], locale: '_default', path: STATUS }), 'published');
    assert.equal(savedStatus({ draft, entries: [], locale: '_default', path: STATUS }), 'draft', 'as the form was opened, where Sveltia holds the entry no more');
    const inTwo = { id: 'e2', locales: { 'en-GB': { content: { [STATUS]: 'published' } }, 'sv-SE': { content: { [STATUS]: 'draft' } } } };
    assert.equal(savedStatus({ draft: { originalEntry: inTwo }, entries: [inTwo], locale: 'sv-SE', path: STATUS }), 'draft');
    assert.equal(savedStatus({ draft: { originalEntry: inTwo }, entries: [inTwo], locale: 'en-GB', path: STATUS }), 'published');
  });

  test('gives a new post, and a language with no file, no saved status', () => {
    assert.equal(savedStatus({ draft: { isNew: true }, entries: [], locale: '_default', path: STATUS }), null);
    const one = { id: 'e3', locales: { 'en-GB': { content: { [STATUS]: 'published' } } } };
    assert.equal(savedStatus({ draft: { originalEntry: one }, entries: [one], locale: 'sv-SE', path: STATUS }), null);
    assert.equal(savedStatus({ draft: null, entries: [], locale: '_default', path: STATUS }), null);
  });

  test('takes a file that names no status as a draft\'s', () => {
    const none = { id: 'e4', locales: { _default: { content: {} } } };
    assert.equal(savedStatus({ draft: { originalEntry: none }, entries: [none], locale: '_default', path: STATUS }), 'draft');
  });

  test('knows a scheduled post whose moment alone has passed as one that may have gone out, before the service has said', () => {
    const now = '2026-12-15T12:00:00Z';
    assert.equal(maybeOut({ saved: 'scheduled', date: '2026-12-01T08:00:00Z', triggers: '', now }), true);
    assert.equal(maybeOut({ saved: 'scheduled', date: '2027-01-01T08:00:00Z', triggers: '', now }), false);
    assert.equal(maybeOut({ saved: 'scheduled', date: '2026-12-01T08:00:00Z', triggers: [[{ moment: '2026-12-01T08:00:00Z' }]], now }), false, 'triggers tell no moment known ahead');
    assert.equal(maybeOut({ saved: 'published', date: '2026-12-01T08:00:00Z', triggers: '', now }), false);
    assert.equal(maybeOut({ saved: 'scheduled', date: '', triggers: '', now }), false);
  });
});

// A type's coming versions that are not yet saved share one draft backup, whichever post each is
// begun from, so one left from an earlier beginning stands in the way of the next.
describe('a draft backup left from an earlier beginning of a coming version', () => {
  const backup = (post) => ({ currentValues: { 'en-GB': { versionOf: post, 'group-name.title': 'Left' }, 'sv-SE': { versionOf: post } } });

  test('is offered where it is of the same post and the new one takes no unsaved changes with it', () => {
    assert.equal(oldBackupOf({ backup: backup('aaaaaaaaaaaa'), post: 'aaaaaaaaaaaa', taking: false }), 'offer');
    assert.equal(oldBackupOf({ backup: { currentValues: { _default: { versionOf: 12 } } }, post: '12', taking: false }), 'offer', 'an ID read as a number');
  });

  test('is let go where it is of another post, whose form it would make of the new one, or of none', () => {
    assert.equal(oldBackupOf({ backup: backup('bbbbbbbbbbbb'), post: 'aaaaaaaaaaaa', taking: false }), 'let-go');
    assert.equal(oldBackupOf({ backup: { currentValues: { _default: {} } }, post: 'aaaaaaaaaaaa', taking: false }), 'let-go');
    assert.equal(oldBackupOf({ backup: {}, post: 'aaaaaaaaaaaa', taking: false }), 'let-go');
  });

  test('is let go where the new one takes unsaved changes with it, which are then in no other keeping', () => {
    assert.equal(oldBackupOf({ backup: backup('aaaaaaaaaaaa'), post: 'aaaaaaaaaaaa', taking: true }), 'let-go');
  });

  test('is nothing to do anything with where there is none', () => {
    assert.equal(oldBackupOf({ backup: null, post: 'aaaaaaaaaaaa', taking: false }), 'none');
    assert.equal(oldBackupOf({ backup: undefined, post: 'aaaaaaaaaaaa', taking: true }), 'none');
  });
});

describe('what a new coming version\'s form holds', () => {
  const own = { versionOf: '', 'group-name.title': '', 'group-status.status': 'draft', 'group-status.moment': '', teaser: null, body: '' };

  test('begun from the post\'s form: what the form holds, unsaved changes among them, as a draft that names the post, with the post\'s date and none of what says when the post went out', () => {
    const form = {
      'group-name.title': 'The offer, as written and not saved',
      'group-name.slug': 'the-offer',
      'group-status.status': 'published',
      'group-status.date': '2026-10-01T08:00:00Z',
      'group-status.triggers.0.0.moment': '2026-10-01T08:00:00Z',
      'group-status.publishedWith.0': 'bbbbbbbbbbbb',
      'group-set.translationsTogether': false,
      'topics.0': 't1',
      'topics.1': 't2',
      'teaser.headline': 'Read this',
      body: 'New words.\n',
    };
    assert.deepEqual(begunValues({ from: 'post', values: form, own, post: 'aaaaaaaaaaaa' }), {
      versionOf: 'aaaaaaaaaaaa',
      'group-name.title': 'The offer, as written and not saved',
      'group-name.slug': 'the-offer',
      'group-status.status': 'draft',
      'group-status.moment': '',
      'group-status.date': '2026-10-01T08:00:00Z',
      'topics.0': 't1',
      'topics.1': 't2',
      'teaser.headline': 'Read this',
      body: 'New words.\n',
    });
  });

  test('lets nothing the new form holds as Sveltia made it stand over, or under, what is taken: a group\'s own empty value goes where its fields are taken', () => {
    const made = { versionOf: '', 'group-name': '', 'group-status.status': 'draft', teaser: null, 'search.title': '', body: '' };
    const form = { 'group-name.title': 'Erbjudandet', 'group-name.slug': 'erbjudandet', 'group-status.status': 'published', 'teaser.headline': 'Läs', search: null, body: 'Ord.\n' };
    assert.deepEqual(begunValues({ from: 'post', values: form, own: made, post: 'aaaaaaaaaaaa' }), {
      versionOf: 'aaaaaaaaaaaa',
      'group-name.title': 'Erbjudandet',
      'group-name.slug': 'erbjudandet',
      'group-status.status': 'draft',
      'teaser.headline': 'Läs',
      search: null,
      body: 'Ord.\n',
    });
  });

  test('begun from another coming version: that version\'s fields, its date and its choice to date the post among them, as a draft with no moment and no triggers', () => {
    const version = {
      versionOf: 'aaaaaaaaaaaa',
      'group-name.title': 'The offer on the first day',
      'group-status.status': 'scheduled',
      'group-status.moment': '2031-03-01T08:00:00Z',
      'group-status.triggers.0.0.published.0.0.type': 'article',
      'group-status.dateByMoment': true,
      'group-status.date': '',
      'group-status.publishedWith.0': 'cccccccccccc',
      body: 'From the first day.\n',
    };
    assert.deepEqual(begunValues({ from: 'version', values: version, own, post: 'aaaaaaaaaaaa' }), {
      versionOf: 'aaaaaaaaaaaa',
      'group-name.title': 'The offer on the first day',
      'group-status.status': 'draft',
      'group-status.moment': '',
      'group-status.dateByMoment': true,
      'group-status.date': '',
      teaser: null,
      body: 'From the first day.\n',
    });
  });

  test('begun from nothing: what a new form holds, naming the post', () => {
    assert.deepEqual(begunValues({ from: 'nothing', values: { 'group-name.title': 'Not taken' }, own, post: 'aaaaaaaaaaaa' }), { ...own, versionOf: 'aaaaaaaaaaaa' });
  });

  test('leaves what it is begun from as it is', () => {
    const form = { 'group-status.status': 'published', body: 'Words.\n' };
    begunValues({ from: 'post', values: form, own, post: 'aaaaaaaaaaaa' });
    assert.deepEqual(form, { 'group-status.status': 'published', body: 'Words.\n' });
  });
});

describe('a post\'s coming versions, as its form lists them', () => {
  const file = (language, status, more = {}) => ({ language, file: `articles-coming/${language ? `${language}/` : ''}x.md`, status, moment: null, saved: null, ...more });
  const one = [
    { id: 'v1', collection: 'articles-coming', languages: [file(null, 'scheduled', { moment: '2031-03-01T08:00:00Z', at: '2031-03-01T08:00:00Z' })] },
    { id: 'v2', collection: 'articles-coming', languages: [file(null, 'draft')] },
  ];
  const two = [
    { id: 'v1', collection: 'articles-coming', languages: [file('en-GB', 'scheduled'), file('sv-SE', 'draft')] },
    { id: 'v2', collection: 'articles-coming', languages: [file('en-GB', 'draft')] },
  ];

  test('are each a row with the form it opens and how its file stands, in the order the service gives', () => {
    assert.deepEqual(rowsOf(one, null).map(({ id, href, file: held }) => [id, href, held.status]), [
      ['v1', '#/collections/articles-coming/entries/v1', 'scheduled'],
      ['v2', '#/collections/articles-coming/entries/v2', 'draft'],
    ]);
  });

  test('show, on a site in several languages, how each stands in the language of the pane, and one with no file in it as such', () => {
    assert.deepEqual(rowsOf(two, 'sv-SE').map(({ id, file: held }) => [id, held?.status ?? null]), [['v1', 'draft'], ['v2', null]]);
    assert.deepEqual(rowsOf(two, 'en-GB').map(({ id, file: held }) => [id, held?.status ?? null]), [['v1', 'scheduled'], ['v2', 'draft']]);
  });

  test('count as waiting, once the post is unpublished, those set to go out in that language: scheduled or published, and none that is a draft, was refused, has no post, or has no file in it', () => {
    assert.equal(waitingOnce(one, null), 1);
    assert.equal(waitingOnce(two, 'en-GB'), 1);
    assert.equal(waitingOnce(two, 'sv-SE'), 0);
    const more = [
      { id: 'a', languages: [file(null, 'held-back')] },
      { id: 'b', languages: [file(null, 'being-published', { draft: false })] },
      { id: 'c', languages: [file(null, 'failed')] },
      { id: 'd', languages: [file(null, 'waiting-for-post')] },
      { id: 'e', languages: [file(null, 'no-post')] },
      { id: 'f', languages: [file(null, 'draft', { draft: true })] },
      { id: 'g', languages: [file(null, 'being-published', { draft: true })] },
    ];
    assert.equal(waitingOnce(more, null), 3, 'one just saved as a draft is a draft');
    assert.equal(waitingOnce([], null), 0);
  });

  test('tell whether a post has a coming version in a language, whatever its status', () => {
    assert.equal(hasVersionIn(one, null), true);
    assert.equal(hasVersionIn(two, 'sv-SE'), true);
    assert.equal(hasVersionIn([{ id: 'v2', collection: 'articles-coming', languages: [file('en-GB', 'draft')] }], 'sv-SE'), false);
    assert.equal(hasVersionIn([], null), false);
  });
});

// A post is named in the questions of its form's acts, and of its coming version's, by the title
// the site knows it by, not by what a form holds unsaved.
describe('the title a post is named by in the questions of the acts', () => {
  const entry = (id, path, locale, content) => ({ id: `e-${id}-${locale}`, slug: id, locales: { [locale]: { path, content } } });
  const entries = [
    { id: 'e-a', slug: 'aaaaaaaaaaaa', locales: { 'en-GB': { path: 'articles/en-GB/aaaaaaaaaaaa.md', content: { 'group-name.title': 'The offer' } }, 'sv-SE': { path: 'articles/sv-SE/aaaaaaaaaaaa.md', content: { 'group-name.title': 'Erbjudandet' } } } },
    entry('cccccccccccc', 'articles-coming/cccccccccccc.md', '_default', { 'group-name.title': 'The offer, rewritten', versionOf: 'aaaaaaaaaaaa' }),
    entry('bbbbbbbbbbbb', 'pages/bbbbbbbbbbbb.md', '_default', { title: 'A page' }),
    entry('dddddddddddd', 'articles/dddddddddddd.md', '_default', { 'group-name.title': '  ' }),
  ];

  test('is the title its saved file holds, in the language of the pane', () => {
    assert.equal(savedTitle({ entries, collection: 'articles', id: 'aaaaaaaaaaaa', locale: 'sv-SE' }), 'Erbjudandet');
    assert.equal(savedTitle({ entries, collection: 'articles', id: 'aaaaaaaaaaaa', locale: 'en-GB' }), 'The offer');
    assert.equal(savedTitle({ entries, collection: 'pages', id: 'bbbbbbbbbbbb', locale: '_default' }), 'A page');
  });

  test('is none of a coming version\'s, nor where the post is not held, has no file in the language, or no title', () => {
    assert.equal(savedTitle({ entries, collection: 'articles', id: 'cccccccccccc', locale: '_default' }), null);
    assert.equal(savedTitle({ entries, collection: 'articles', id: 'eeeeeeeeeeee', locale: '_default' }), null);
    assert.equal(savedTitle({ entries, collection: 'articles', id: 'aaaaaaaaaaaa', locale: 'de-DE' }), null);
    assert.equal(savedTitle({ entries, collection: 'articles', id: 'dddddddddddd', locale: '_default' }), null);
  });
});

// What the question at *Unpublish* says of the post's address: what a visitor meets there once
// the page has left the site.
describe('what a post\'s address shows once it is unpublished', () => {
  const settings = { startPage: { page: 'aaaaaaaaaaaa' }, notFound: { page: 'bbbbbbbbbbbb' } };

  test('is the page for addresses not found, for a post of a type with an address', () => {
    assert.equal(pageOf({ address: true, settings, id: 'cccccccccccc' }), 'not-found');
    assert.equal(pageOf({ address: true, settings: null, id: 'aaaaaaaaaaaa' }), 'not-found', 'where the settings cannot be read');
    assert.equal(pageOf({ address: true, settings: { startPage: {} }, id: 'aaaaaaaaaaaa' }), 'not-found');
  });

  test('is the site\'s own start page, for the start page an Admin chose', () => {
    assert.equal(pageOf({ address: true, settings, id: 'aaaaaaaaaaaa' }), 'own-start');
  });

  test('is nothing of an address for the page for addresses not found, which has none, and for a type with no address', () => {
    assert.equal(pageOf({ address: true, settings, id: 'bbbbbbbbbbbb' }), 'none');
    assert.equal(pageOf({ address: false, settings, id: 'cccccccccccc' }), 'none');
  });
});

// Leaving a coming version's form leads to what lists it, its post's form. A coming version may
// stand while its post is gone, as one restored from the *Deleted* page whose post is still deleted
// does, and its post's form is then no place to land in.
describe('where a person lands who leaves a coming version\'s form', () => {
  const held = (id, ...paths) => ({ id: `e-${id}`, slug: id, locales: Object.fromEntries(paths.map((path, at) => [`l${at}`, { path, content: {} }])) });
  const entries = [held('aaaaaaaaaaaa', 'articles/aaaaaaaaaaaa.md'), held('cccccccccccc', 'articles-coming/cccccccccccc.md'), held('bbbbbbbbbbbb', 'articles/en-GB/bbbbbbbbbbbb.md', 'articles/sv-SE/bbbbbbbbbbbb.md')];

  test('is its post\'s form, where the editor holds the post', () => {
    assert.equal(landingOf({ posts: 'articles', post: 'aaaaaaaaaaaa', entries }), '#/collections/articles/entries/aaaaaaaaaaaa');
    assert.equal(landingOf({ posts: 'articles', post: 'bbbbbbbbbbbb', entries }), '#/collections/articles/entries/bbbbbbbbbbbb', 'a post in several languages');
  });

  test('is the list of the type\'s posts where the post is gone, and where nothing tells the post', () => {
    assert.equal(landingOf({ posts: 'articles', post: 'dddddddddddd', entries }), '#/collections/articles', 'a post the source holds no file of');
    assert.equal(landingOf({ posts: 'articles', post: null, entries }), '#/collections/articles');
    assert.equal(landingOf({ posts: 'articles', post: 'aaaaaaaaaaaa', entries: [] }), '#/collections/articles');
  });

  test('takes no coming version, and no entry of another collection, for the post', () => {
    assert.equal(landingOf({ posts: 'articles', post: 'cccccccccccc', entries }), '#/collections/articles');
    assert.equal(landingOf({ posts: 'pages', post: 'aaaaaaaaaaaa', entries }), '#/collections/pages');
  });
});
