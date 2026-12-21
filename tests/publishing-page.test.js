// The *Publishing* page's part of the coming versions (ADR 0098), drawn on a React of a few lines
// from what the service answers: each coming version by its post's title, leading to its form, with
// its status, what would refuse it and who saved it last, after the posts, of which none is a
// coming version; a failed one among the posts too, named as a coming version of its post; and no
// part where the site has none.

import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { publishingPage } from '../src/cms/publishing/view.js';
import { aReact, find, textOf } from './lib/react.js';

const SITE = 'https://www.example.com';
const OFFER = { file: 'articles/aaaaaaaaaaaa.md', id: 'aaaaaaaaaaaa', title: 'The offer', status: 'live', address: '/the-offer/', warnings: [] };
const PRICES = { file: 'articles/bbbbbbbbbbbb.md', id: 'bbbbbbbbbbbb', title: 'Prices', status: 'live', address: '/prices/', warnings: [] };
const coming = (id, fields) => ({ file: `articles-coming/${id}.md`, id, type: 'article', title: 'The offer', versionOf: 'aaaaaaaaaaaa', stillShown: false, dateByMoment: false, saved: null, ...fields });
const EBBA = { moment: '2026-12-04T08:00:00Z', account: { login: 'ebba', name: 'Ebba Editor' } };

const waits = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
afterEach(() => {
  Object.assign(globalThis, waits);
  delete globalThis.fetch;
  delete globalThis.__SVELTIA_CMS_REACT__;
  useInterfaceLanguage('en');
});

// The page as it draws what the service answers, `status`.
async function drawn(status, language = 'en') {
  useInterfaceLanguage(language);
  const { react, draw } = aReact();
  globalThis.__SVELTIA_CMS_REACT__ = react;
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ others: { refusals: [], warnings: [] }, ...status }) });
  // The page asks again in a while, which a drawing once has no while for.
  Object.assign(globalThis, { setTimeout: () => null, clearTimeout: () => {} });
  return draw(publishingPage({ site: SITE, collectionOf: (folder) => folder, credential: () => 'token anna' }));
}

const partOf = (tree) => find(tree, (element) => element.type === 'section' && element.props['data-coming'] !== undefined)[0];
const rowsOf = (table) => find(table, (element) => element.type === 'tr').filter((row) => find(row, (cell) => cell.type === 'td').length > 0).map((row) => find(row, (cell) => cell.type === 'td'));

describe('the Publishing page\'s part of the coming versions', () => {
  test('lists each coming version by its post\'s title, leading to its form, with its status and who saved it last, after the posts', async () => {
    const tree = await drawn({
      posts: [OFFER],
      coming: [
        coming('cccccccccccc', { status: 'draft', saved: { moment: '2026-12-02T08:00:00Z', account: null } }),
        coming('dddddddddddd', { status: 'scheduled', at: '2027-01-01T08:00:00Z', saved: EBBA }),
      ],
    });
    const part = partOf(tree);
    const [heading] = find(part, (element) => element.type === 'h3');
    assert.equal(textOf(heading), 'Coming versions');
    const [table] = find(part, (element) => element.type === 'table');
    assert.equal(table.props['aria-labelledby'], heading.props.id, 'the table is named by the heading above it');
    assert.deepEqual(find(table, (element) => element.type === 'th').map(textOf), ['Post', 'Status', 'Last saved']);
    const rows = rowsOf(table);
    assert.deepEqual(rows.map(([post]) => [textOf(post), find(post, (element) => element.type === 'a')[0].props.href]), [
      ['The offer', '#/collections/articles-coming/entries/dddddddddddd'],
      ['The offer', '#/collections/articles-coming/entries/cccccccccccc'],
    ], 'a post\'s in the order of their moments, a draft last');
    assert.match(textOf(rows[0][1]), /^Scheduled: goes live .*2027/);
    assert.equal(textOf(rows[1][1]), 'A draft, which is not on the site.');
    assert.match(textOf(rows[0][2]), /^4 December 2026 at \d\d:00 by Ebba Editor$/);
    assert.match(textOf(rows[1][2]), /^2 December 2026 at \d\d:00$/, 'the moment alone where Forgejo has no record of the account');
    const all = find(tree, (element) => element.type === 'table');
    assert.equal(all.length, 2);
    assert.equal(all[1].props['aria-labelledby'], heading.props.id, 'after the posts');
    assert.deepEqual(rowsOf(all[0]).map(([title]) => textOf(title)), ['The offer'], 'no coming version among the posts');
  });

  // An empty cell for what is not known holds an em dash (The Chicago Manual of Style, on empty cells), and
  // says so in words to a screen reader.
  test('holds a dash where the last save cannot be told, which a screen reader is told in words', async () => {
    const tree = await drawn({ posts: [OFFER], coming: [coming('cccccccccccc', { status: 'draft', saved: null })] });
    const [[, , saved]] = rowsOf(find(partOf(tree), (element) => element.type === 'table')[0]);
    const [dash, words] = find(saved, (element) => element.type === 'span');
    assert.deepEqual([textOf(dash), dash.props['aria-hidden']], ['—', true]);
    assert.equal(textOf(words), 'Not known');
    assert.equal(words.props.style.clip, 'rect(0 0 0 0)', 'unseen');
  });

  test('is not there where the site has no coming version', async () => {
    assert.equal(partOf(await drawn({ posts: [OFFER], coming: [] })), undefined);
    assert.equal(partOf(await drawn({ posts: [OFFER] })), undefined);
  });

  test('shows what would refuse a scheduled coming version at its moment', async () => {
    const foreseen = [{ field: 'title', reason: 'give it a title', foreseen: true, at: '2027-01-01T08:00:00Z' }];
    const tree = await drawn({ posts: [OFFER], coming: [coming('dddddddddddd', { status: 'scheduled', at: '2027-01-01T08:00:00Z', foreseen })] });
    const [[, status]] = rowsOf(find(partOf(tree), (element) => element.type === 'table')[0]);
    assert.match(textOf(status), /^Scheduled: goes live .* It will be refused on .*:the field title: give it a title$/);
  });

  test('puts a failed coming version among the posts too, with the failures, named as a coming version of its post', async () => {
    const refusals = [{ field: 'title', reason: 'give it a title' }];
    const tree = await drawn({ posts: [PRICES, OFFER], coming: [coming('dddddddddddd', { status: 'failed', refusals }), coming('cccccccccccc', { status: 'draft' })] });
    const [posts, versions] = find(tree, (element) => element.type === 'table');
    const rows = rowsOf(posts);
    assert.deepEqual(rows.map(([title]) => textOf(title)), ['Coming version of ‘The offer’', 'Prices', 'The offer'], 'the failures first');
    assert.equal(find(rows[0][0], (element) => element.type === 'a')[0].props.href, '#/collections/articles-coming/entries/dddddddddddd');
    assert.equal(textOf(rows[0][1]), 'Could not be published. The post is left as it is.the field title: give it a title');
    assert.equal(rowsOf(versions).length, 2, 'and in its own part with the others');
  });

  test('lists the versions of each post together, the posts by their titles, and a version in a language with its language', async () => {
    const tree = await drawn({
      posts: [],
      coming: [
        { ...coming('cccccccccccc', { status: 'waiting-for-post', at: null }), file: 'articles-coming/sv-SE/cccccccccccc.md', title: 'Priser' },
        { ...coming('eeeeeeeeeeee', { status: 'draft' }), file: 'articles-coming/en-GB/eeeeeeeeeeee.md', title: 'An offer' },
        { ...coming('dddddddddddd', { status: 'being-published' }), file: 'articles-coming/en-GB/dddddddddddd.md', title: 'An offer' },
      ],
    });
    const rows = rowsOf(find(partOf(tree), (element) => element.type === 'table')[0]);
    assert.deepEqual(rows.map(([post, status]) => [textOf(post), textOf(status)]), [
      ['An offer', 'English (UK): Being published, which takes at most about a minute.'],
      ['An offer', 'English (UK): A draft, which is not on the site.'],
      ['Priser', 'Swedish (Sweden): Waits for its post to be published.'],
    ]);
  });

  // ADR 0008: a change only an Admin may make that waits for Forgejo's feed to name who pushed it.
  test('says that a file waiting for Forgejo to name who saved it is being published, before what was refused, in each language', async () => {
    const status = { posts: [OFFER], others: { refusals: [{ file: 'menus/main.json', name: 'refusal.setting-shape', values: {}, reason: 'settings are a map' }], warnings: [], unconfirmed: [{ file: 'settings.json' }] } };
    const items = (tree) => find(tree, (element) => element.type === 'h3' && /Menus and settings|Menyer och inställningar/.test(textOf(element))).length === 1 ? find(tree, (element) => element.type === 'li').map(textOf) : [];
    const [first, second] = items(await drawn(status));
    assert.equal(first, 'The file settings.json: goes live once Forgejo has confirmed that an Admin saved it; until then visitors get the last version an Admin left');
    assert.match(second, /^The file menus\/main\.json: /);
    assert.equal(items(await drawn(status, 'sv'))[0], 'Filen settings.json: publiceras när Forgejo har bekräftat att en Admin sparade den; tills dess får besökare den senaste versionen som en Admin lämnade');
  });

  test('says that a dataset waiting for Forgejo to name its data source is on its way, naming both, in each language', async () => {
    const waiting = { file: 'datasets/share-price.csv', dataset: { name: 'share-price', label: 'Share price' }, from: { source: { field: { en: 'Stock exchange', sv: 'Börsen' } } } };
    const status = { posts: [OFFER], others: { refusals: [], warnings: [], unconfirmed: [waiting] } };
    const [first] = find(await drawn(status), (element) => element.type === 'li').map(textOf);
    assert.equal(first, 'The dataset ‘Share price’ (share-price): goes live once Forgejo has confirmed that the change comes from the data source Stock exchange; until then the change is not on the site');
    const [svensk] = find(await drawn(status, 'sv'), (element) => element.type === 'li').map(textOf);
    assert.match(svensk, /publiceras när Forgejo har bekräftat att ändringen kommer från datakällan Börsen; tills dess syns ändringen inte på webbplatsen$/);
  });

  test('tells a deletion that waits for Forgejo in words of its own, by whose it is to be, and one the build refused, in a part of their own', async () => {
    const gone = (id, from) => ({ file: `articles/${id}.md`, gone: { id, type: 'article', title: 'The offer' }, ...(from ? { from } : {}) });
    const status = {
      posts: [OFFER],
      others: {
        refusals: [{ file: 'articles/dddddddddddd.md', post: { id: 'dddddddddddd', type: 'article', title: 'The offer' }, gone: true, name: 'refusal.feed-post-gone', values: { by: 'ebba' }, reason: 'held' }],
        warnings: [],
        unconfirmed: [gone('aaaaaaaaaaaa'), gone('bbbbbbbbbbbb', { feed: true }), gone('cccccccccccc', { source: { field: { en: 'Stock exchange', sv: 'Börsen' } } }), gone('eeeeeeeeeeee', { feed: true, released: true })],
      },
    };
    const items = (tree, heading) => {
      const [part] = find(tree, (element) => element.type === 'section' && find(element, (one) => one.type === 'h3' && textOf(one) === heading).length === 1);
      return part ? find(part, (element) => element.type === 'li').map(textOf) : [];
    };
    const tree = await drawn(status);
    assert.deepEqual(items(tree, 'Menus and settings'), []);
    assert.deepEqual(items(tree, 'Deleted posts'), [
      'The article ‘The offer’ (aaaaaaaaaaaa): leaves the site once Forgejo has confirmed that an Admin deleted it; until then visitors see it',
      'The article ‘The offer’ (bbbbbbbbbbbb): leaves the site once Forgejo has confirmed that the feed deleted it; until then visitors see it',
      'The article ‘The offer’ (cccccccccccc): leaves the site once Forgejo has confirmed that the data source Stock exchange deleted it; until then visitors see it',
      'The article ‘The offer’ (eeeeeeeeeeee): leaves the site once Forgejo has confirmed that it no longer belongs to its feed; until then visitors see it',
      'The article ‘The offer’ (dddddddddddd): this post is made from a feed, and only the feed takes it off the site; ebba deleted its source file, so visitors still see it',
    ]);
    assert.match(items(await drawn(status, 'sv'), 'Raderade inlägg')[2], /försvinner från webbplatsen när Forgejo har bekräftat att datakällan Börsen raderade det; tills dess ser besökare det$/);
  });

  test('tells a change no one was named for as one whose origin could not be confirmed, and not as refused', async () => {
    const status = {
      posts: [OFFER],
      feeds: [{ address: 'https://example.com/feed', failure: null, refused: [{ title: 'Release a' }, { title: 'Release b', unconfirmed: true }] }],
      sources: [{ name: 'exchange', label: 'Stock exchange', failure: null, stale: false, successAt: null, refused: { posts: [{ path: 'releases/a.md', title: 'Report', unconfirmed: true }], datasets: [{ name: 'share-price', label: 'Share price', unconfirmed: true }, { name: 'volume', label: 'Volume' }] } }],
    };
    assert.deepEqual(find(await drawn(status), (element) => element.type === 'li').map(textOf), [
      'The feed https://example.com/feed: the build refused the post of the item ‘Release a’.',
      'The feed https://example.com/feed: it could not be confirmed that the last change to the post of the item ‘Release b’ comes from the feed.',
      'The data source Stock exchange: it could not be confirmed that the last change to the post ‘Report’ comes from the data source.',
      'The data source Stock exchange: it could not be confirmed that the last change to the dataset Share price comes from the data source.',
      'The data source Stock exchange: the build refused its rows of the dataset Volume.',
    ]);
  });

  test('says it in Swedish', async () => {
    const tree = await drawn({ posts: [OFFER], coming: [coming('dddddddddddd', { status: 'failed', reason: { name: 'failure.not-built', values: {}, reason: 'the site could not be built' }, saved: EBBA })] }, 'sv');
    const part = partOf(tree);
    assert.equal(textOf(find(part, (element) => element.type === 'h3')[0]), 'Kommande versioner');
    assert.deepEqual(find(part, (element) => element.type === 'th').map(textOf), ['Inlägg', 'Status', 'Senast sparad']);
    assert.match(textOf(rowsOf(part)[0][2]), /^4 december 2026 kl\. \d\d:00 av Ebba Editor$/);
    assert.equal(textOf(rowsOf(find(tree, (element) => element.type === 'table')[0])[0][0]), 'Kommande version av ”The offer”');
  });
});
