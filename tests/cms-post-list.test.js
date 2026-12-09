// A post list in the body field (ADR 0039): the settings the dialog holds, read from the
// directive and written back in the format's order with each default left out, and the
// sentence the body shows of it, in each interface language. Expected bytes and sentences
// are written by hand.

import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { listLine, listSentence, listSettings, postChoices, withoutGone } from '../src/cms/body/post-list.js';
import { postNames } from '../src/cms/posts/choices.js';

// What the generated configuration gives the field, in British English.
const lists = {
  types: {
    article: {
      label: 'Article',
      plural: 'Articles',
      taxonomies: [{ name: 'category', label: 'Category', plural: 'Categories', folder: 'categories' }, { name: 'topics', label: 'Topic', plural: 'Topics', folder: 'topics' }],
      fields: { date: { type: 'date', label: 'Date' }, modified: { type: 'date', label: 'Modified' }, price: { type: 'number', label: 'Price' }, mood: { type: 'choice', options: ['calm', 'loud'], label: 'Mood' } },
    },
    page: { label: 'Page', plural: 'Pages', taxonomies: [], fields: {} },
  },
  presentations: {
    list: { label: 'List', options: [{ name: 'date', type: 'boolean', required: false, label: 'Date' }, { name: 'excerpt', type: 'boolean', required: false, label: 'Excerpt' }] },
    cards: { label: 'Cards', options: [{ name: 'columns', type: 'string', options: ['2', '3', '4'], required: false, label: 'Columns' }] },
  },
};

// The same in Swedish, as the configuration in Swedish gives it.
const listor = {
  types: {
    article: { ...lists.types.article, label: 'Artikel', plural: 'Artiklar', fields: { ...lists.types.article.fields, price: { type: 'number', label: 'Pris' } } },
    page: { label: 'Sida', plural: 'Sidor', taxonomies: [], fields: {} },
  },
  presentations: {
    list: { label: 'Lista', options: [{ name: 'date', type: 'boolean', required: false, label: 'Datum' }, { name: 'excerpt', type: 'boolean', required: false, label: 'Utdrag' }] },
    cards: { label: 'Kort', options: [{ name: 'columns', type: 'string', options: ['2', '3', '4'], required: false, label: 'Kolumner' }] },
  },
};

const names = new Map([['n1ews', 'News'], ['sp0rt', 'Sport'], ['cu1t', 'Culture'], ['t0pic', 'Harbours']]);
const name = (id) => names.get(id) ?? null;

afterEach(() => useInterfaceLanguage('en'));

describe('a post list\'s settings', () => {
  test('are read from a lone directive, and written back to its bytes', () => {
    for (const line of [
      '::post-list{type="article" presentation="list"}',
      '::post-list{type="article" include="category:n1ews,sp0rt topics:t0pic" exclude="category:cu1t" where="price<10;mood=calm" order="price" direction="descending" offset="2" number="3" leaveOutThis="false" leaveOutShown="false" pages="true" presentation="cards" empty="Nothing yet &amp; &quot;soon&quot; &#125;" columns="3"}',
      '::post-list{type="article" number="3" firstPage="true" presentation="list" date="true"}',
      '::post-list{type="article" order="related" presentation="list"}',
    ]) {
      const settings = listSettings(line);
      assert.notEqual(settings, null, line);
      assert.equal(listLine(settings, lists), line);
    }
  });

  test('hold the terms by ID, the conditions typed out of their escapes, and the rest by type', () => {
    const settings = listSettings('::post-list{type="article" include="category:n1ews,sp0rt" where="mood=a%3Bb%25" offset="2" number="3" leaveOutThis="false" pages="true" presentation="cards" columns="3"}');
    assert.deepEqual(settings.include, { category: ['n1ews', 'sp0rt'] });
    assert.deepEqual(settings.exclude, {});
    assert.deepEqual(settings.where, [{ field: 'mood', op: '=', value: 'a;b%' }]);
    assert.equal(settings.offset, 2);
    assert.equal(settings.number, 3);
    assert.equal(settings.leaveOutThis, false);
    assert.equal(settings.leaveOutShown, true);
    assert.equal(settings.pages, true);
    assert.equal(settings.firstPage, false);
    assert.deepEqual(settings.options, { columns: '3' });
  });

  test('are written in the format\'s order, each only where it is not at its default', () => {
    const settings = {
      ...listSettings('::post-list'),
      presentation: 'cards',
      options: { columns: '4' },
      empty: 'None',
      firstPage: true,
      leaveOutThis: true,
      number: 10,
      offset: 0,
      where: [{ field: 'mood', op: '!=', value: 'a;b' }, { field: 'price', op: '>=', value: '5' }],
      exclude: { topics: ['t0pic'] },
      include: { category: ['n1ews'] },
      type: 'article',
    };
    assert.equal(listLine(settings, lists), '::post-list{type="article" include="category:n1ews" exclude="topics:t0pic" where="mood!=a%3Bb;price>=5" firstPage="true" presentation="cards" empty="None" columns="4"}');
  });

  test('write the options of its presentation alone, in their declared order, and a yes-or-no only when yes', () => {
    const settings = { ...listSettings('::post-list{type="article" presentation="list"}'), options: { excerpt: 'true', columns: '3', date: 'false' } };
    assert.equal(listLine(settings, lists), '::post-list{type="article" presentation="list" excerpt="true"}');
    assert.equal(listLine({ ...settings, options: { excerpt: 'true', date: 'true' } }, lists), '::post-list{type="article" presentation="list" date="true" excerpt="true"}');
  });

  test('leave out a group of terms with none in it, and the direction of a related list', () => {
    const settings = { ...listSettings('::post-list{type="article" presentation="list"}'), include: { category: [], topics: ['t0pic'] }, order: 'related', direction: 'ascending' };
    assert.equal(listLine(settings, lists), '::post-list{type="article" include="topics:t0pic" order="related" presentation="list"}');
  });

  test('keep no first page alone on the list with pages', () => {
    const settings = { ...listSettings('::post-list{type="article" presentation="list"}'), pages: true, firstPage: true };
    assert.equal(listLine(settings, lists), '::post-list{type="article" pages="true" presentation="list"}');
  });

  test('are none for what the dialog could not hold, which stays source', () => {
    for (const line of [
      '::post-list{type="article"}\nmore',
      '::post-list{type=article}',
      '::post-list{#top type="article"}',
      '::post-list[A label]{type="article"}',
      '::post-list{type="article" type="page"}',
      '::post-list{type="article" include="category"}',
      '::post-list{type="article" where="price"}',
      '::post-list{type="article" number="many"}',
      '::post-list{type="article" pages="yes"}',
      '::post-list{type="article" empty="&lt;"}',
      '::form{name="contact"}',
    ]) assert.equal(listSettings(line), null, line);
  });
});

describe('a post list\'s terms', () => {
  test('leave out a term no longer there, and a group left without terms with it', () => {
    const settings = listSettings('::post-list{type="article" include="category:n1ews,g0ne topics:a1so" exclude="category:sp0rt" presentation="list"}');
    const known = { category: [{ id: 'n1ews', name: 'News' }, { id: 'sp0rt', name: 'Sport' }], topics: [{ id: 't0pic', name: 'Harbours' }] };
    const { settings: kept, gone } = withoutGone(settings, lists, known);
    assert.deepEqual(kept.include, { category: ['n1ews'] });
    assert.deepEqual(kept.exclude, { category: ['sp0rt'] });
    assert.deepEqual(gone, [{ taxonomy: 'category', plural: 'Categories', id: 'g0ne' }, { taxonomy: 'topics', plural: 'Topics', id: 'a1so' }]);
    assert.equal(listLine(kept, lists), '::post-list{type="article" include="category:n1ews" exclude="category:sp0rt" presentation="list"}');
  });

  test('keep every term of a taxonomy whose terms are not known', () => {
    const settings = listSettings('::post-list{type="article" include="category:n1ews topics:a1so" presentation="list"}');
    const { settings: kept, gone } = withoutGone(settings, lists, { category: [{ id: 'n1ews', name: 'News' }] });
    assert.deepEqual(kept.include, { category: ['n1ews'], topics: ['a1so'] });
    assert.deepEqual(gone, []);
  });
});

// What a condition on a field of the type `post` offers in the dialog (ADR 0088): this post where
// the list sits in a post of a type the field chooses among, or where that is not known, and a post
// found by search; and this post where the list already says it, so that its refusal is shown.
describe('a post list\'s condition on a field of the type post', () => {
  const industry = { type: 'post', postTypes: ['study', 'page'], most: 1 };

  test('offers this post only where the list sits in a post the field can choose', () => {
    assert.deepEqual(postChoices(industry, 'study'), ['this', 'post']);
    assert.deepEqual(postChoices(industry, null), ['this', 'post'], 'where the post\'s type is not known');
    assert.deepEqual(postChoices(industry, 'article'), ['post']);
    assert.deepEqual(postChoices(industry, 'article', 'aaaaaaaaaaa1'), ['post']);
    assert.deepEqual(postChoices(industry, 'article', 'this'), ['this', 'post'], 'where the list already names it');
  });
});

describe('a post list as a sentence', () => {
  const sentence = (line, model = lists) => listSentence(listSettings(line), model, name);

  test('says what it shows, in British English', () => {
    assert.equal(sentence('::post-list{type="article" include="category:n1ews" exclude="category:sp0rt" order="title" offset="1" presentation="cards" columns="3"}'), '10 articles in News and not in Sport, by title, from the 2nd, as Cards (Columns: 3).');
    assert.equal(sentence('::post-list{type="article" presentation="list"}'), '10 articles, as List.');
    assert.equal(sentence('::post-list{type="page" number="1" presentation="list" date="true" excerpt="true"}'), '1 page, as List (Date: yes, Excerpt: yes).');
    assert.equal(sentence('::post-list{type="article" include="category:n1ews,sp0rt topics:t0pic" exclude="category:cu1t" presentation="list"}'), '10 articles in News or Sport, in Harbours and not in Culture, as List.');
    assert.equal(sentence('::post-list{type="article" where="price<10;mood=calm" order="price" direction="descending" presentation="list"}'), '10 articles where price < 10 and mood is calm, by price, descending, as List.');
    assert.equal(sentence('::post-list{type="article" include="category:n1ews" exclude="category:sp0rt" where="price>10" presentation="list"}'), '10 articles in News and not in Sport where price > 10, as List.');
    assert.equal(sentence('::post-list{type="article" direction="ascending" presentation="list"}'), '10 articles, by date, ascending, as List.');
    assert.equal(sentence('::post-list{type="article" order="related" number="3" leaveOutThis="false" leaveOutShown="false" presentation="list"}'), '3 articles, related to this post, this post among them, the posts shown above among them, as List.');
    assert.equal(sentence('::post-list{type="article" pages="true" presentation="list"}'), '10 articles, with pages of its own, as List.');
    assert.equal(sentence('::post-list{type="article" firstPage="true" presentation="list"}'), '10 articles, on the first page alone, as List.');
    for (const [offset, ordinal] of [[1, '2nd'], [2, '3rd'], [3, '4th'], [10, '11th'], [11, '12th'], [12, '13th'], [20, '21st'], [21, '22nd']]) {
      assert.match(sentence(`::post-list{type="article" offset="${offset}" presentation="list"}`), new RegExp(`from the ${ordinal},`), String(offset));
    }
  });

  // A condition on a field of the type `post` names the post it chooses by its name in breadcrumbs,
  // or this post, and reads as a filter does: *is* where the field takes one post, *is among* where
  // it takes several (ADR 0088).
  test('names the post a field of the type post chooses by its name, its ID where it is not known, and this post', () => {
    const studies = { ...lists, types: { ...lists.types, study: { label: 'Case study', plural: 'Case studies', taxonomies: [], fields: { industry: { type: 'post', postTypes: ['page'], most: 1, label: 'Industry' }, speakers: { type: 'post', postTypes: ['page'], most: null, label: 'Speakers' } } } } };
    const titles = new Map([['aaaaaaaaaaa1', 'Energy'], ['bbbbbbbbbbb1', 'Ada Lind']]);
    const said = (line, model = studies) => listSentence(listSettings(line), model, name, (id) => titles.get(id) ?? null);
    assert.equal(said('::post-list{type="study" where="industry=aaaaaaaaaaa1" presentation="list"}'), '10 case studies where industry is Energy, as List.');
    assert.equal(said('::post-list{type="study" where="industry!=this" presentation="list"}'), '10 case studies where industry is not this post, as List.');
    assert.equal(said('::post-list{type="study" where="industry=gggggggggggg" presentation="list"}'), '10 case studies where industry is gggggggggggg, as List.');
    assert.equal(said('::post-list{type="study" where="speakers=bbbbbbbbbbb1" presentation="list"}'), '10 case studies where Ada Lind is among speakers, as List.');
    assert.equal(said('::post-list{type="study" where="speakers!=this" presentation="list"}'), '10 case studies where this post is not among speakers, as List.');

    useInterfaceLanguage('sv');
    const studier = { ...listor, types: { study: { label: 'Fallstudie', plural: 'Fallstudier', taxonomies: [], fields: { industry: { ...studies.types.study.fields.industry, label: 'Bransch' }, speakers: { ...studies.types.study.fields.speakers, label: 'Talare' } } } } };
    assert.equal(said('::post-list{type="study" where="industry=aaaaaaaaaaa1" presentation="list"}', studier), '10 fallstudier där bransch är Energy, som Lista.');
    assert.equal(said('::post-list{type="study" where="industry!=this" presentation="list"}', studier), '10 fallstudier där bransch inte är detta inlägg, som Lista.');
    assert.equal(said('::post-list{type="study" where="speakers=bbbbbbbbbbb1" presentation="list"}', studier), '10 fallstudier där Ada Lind finns bland talare, som Lista.');
    assert.equal(said('::post-list{type="study" where="speakers!=this" presentation="list"}', studier), '10 fallstudier där detta inlägg inte finns bland talare, som Lista.');
  });

  // The name is the post's name in breadcrumbs, as the field of the type `post` shows it, in the
  // language being edited, from the service's list of titles with every post in it.
  test('names a chosen post by its name in breadcrumbs, as the field shows it', () => {
    const studies = { ...lists, types: { ...lists.types, study: { label: 'Case study', plural: 'Case studies', taxonomies: [], fields: { industry: { type: 'post', postTypes: ['industry'], most: 1, label: 'Industry' } } }, industry: { label: 'Industry', plural: 'Industries', taxonomies: [], fields: {} } } };
    const listed = [
      { id: 'aaaaaaaaaaa1', language: 'en-GB', type: 'industry', title: 'Energy for distribution centres and their fleets', breadcrumb: 'Energy', status: 'published', published: true, address: null },
      { id: 'aaaaaaaaaaa1', language: 'sv-SE', type: 'industry', title: 'Energi för distributionscentraler och deras fordonsflottor', breadcrumb: 'Energi', status: 'published', published: true, address: null },
      { id: 'aaaaaaaaaaa2', language: 'en-GB', type: 'industry', title: 'Retail', status: 'published', published: true, address: null },
    ];
    const said = (line, language) => listSentence(listSettings(line), studies, name, postNames(listed, Object.keys(studies.types), language));
    assert.equal(said('::post-list{type="study" where="industry=aaaaaaaaaaa1" presentation="list"}', 'en-GB'), '10 case studies where industry is Energy, as List.');
    assert.equal(said('::post-list{type="study" where="industry=aaaaaaaaaaa1" presentation="list"}', 'sv-SE'), '10 case studies where industry is Energi, as List.', 'in the language being edited');
    assert.equal(said('::post-list{type="study" where="industry=aaaaaaaaaaa2" presentation="list"}', 'en-GB'), '10 case studies where industry is Retail, as List.', 'by its title, in a list that gives no name');
    assert.equal(said('::post-list{type="study" where="industry=gggggggggggg" presentation="list"}', 'en-GB'), '10 case studies where industry is gggggggggggg, as List.');
  });

  test('says what it shows, in Swedish', () => {
    useInterfaceLanguage('sv');
    const names_ = new Map([['n1ews', 'Nyheter'], ['sp0rt', 'Sport'], ['t0pic', 'Hamnar']]);
    const say = (line) => listSentence(listSettings(line), listor, (id) => names_.get(id) ?? null);
    assert.equal(say('::post-list{type="article" include="category:n1ews" exclude="category:sp0rt" order="title" offset="1" presentation="cards" columns="3"}'), '10 artiklar i Nyheter och inte i Sport, efter titel, från den 2:a, som Kort (Kolumner: 3).');
    assert.equal(say('::post-list{type="article" include="category:n1ews,sp0rt topics:t0pic" presentation="list" date="true"}'), '10 artiklar i Nyheter eller Sport och i Hamnar, som Lista (Datum: ja).');
    assert.equal(say('::post-list{type="article" where="price>=10" order="price" direction="ascending" presentation="list"}'), '10 artiklar där pris ≥ 10, efter pris, stigande, som Lista.');
    assert.equal(say('::post-list{type="article" order="related" leaveOutThis="false" pages="true" presentation="list"}'), '10 artiklar, relaterade till detta inlägg, även detta inlägg, med egna sidor, som Lista.');
    assert.equal(say('::post-list{type="article" firstPage="true" leaveOutShown="false" presentation="list"}'), '10 artiklar, även inlägg som visas ovanför, bara på första sidan, som Lista.');
    for (const [offset, ordinal] of [[1, '2:a'], [2, '3:e'], [10, '11:e'], [11, '12:e'], [20, '21:a'], [21, '22:a'], [22, '23:e']]) {
      assert.match(say(`::post-list{type="article" offset="${offset}" presentation="list"}`), new RegExp(`från den ${ordinal},`), String(offset));
    }
  });

  test('names what the site no longer declares as it is written, and a term not known by its ID', () => {
    assert.equal(sentence('::post-list{type="story" include="category:zz9" presentation="grid" size="big"}'), '10 story in zz9, as grid (size: big).');
    assert.equal(sentence('::post-list{type="article"}'), '10 articles.');
  });
});
