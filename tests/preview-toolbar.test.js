// The live preview's toolbar, as toolbarOf() gives it to the page: where its link leads. What it
// says, and how the page draws it, is held through the gate in preview-gate.test.js.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { toolbarOf } from '../src/preview/toolbar.js';

const ADMIN = 'https://admin.example';
const linkOf = (about) => toolbarOf({ about, writes: true, language: 'en', adminOrigin: ADMIN }).link.href;

describe('the toolbar\'s link to the form', () => {
  test('leads to a post\'s or a term\'s form on a site in one language, by its ID', () => {
    assert.equal(linkOf({ kind: 'post', file: 'pages/a1b2c3d4e5f6.md', title: 'A page', status: 'draft', at: null, refusals: [] }), `${ADMIN}/#/collections/pages/entries/a1b2c3d4e5f6`);
    assert.equal(linkOf({ kind: 'term', file: 'topics/lamps.json', title: 'Lamps', refusals: [] }), `${ADMIN}/#/collections/topics/entries/lamps`);
  });

  test('opens the form with the page\'s language on the left on a site in several, a translation\'s too', () => {
    assert.equal(linkOf({ kind: 'post', file: 'articles/sv-SE/a1b2c3d4e5f6.md', title: 'Lyktorna', status: 'draft', at: null, refusals: [] }), `${ADMIN}/#/collections/articles/entries/a1b2c3d4e5f6?_locale=sv-SE`);
    assert.equal(linkOf({ kind: 'post', file: 'articles/en-GB/a1b2c3d4e5f6.md', title: 'Lamps', status: 'published', at: null, refusals: [] }), `${ADMIN}/#/collections/articles/entries/a1b2c3d4e5f6?_locale=en-GB`);
    assert.equal(linkOf({ kind: 'term', file: 'categories/sv-SE/hamnar.json', title: 'Hamnar', refusals: [] }), `${ADMIN}/#/collections/categories/entries/hamnar?_locale=sv-SE`);
  });
});

describe('the toolbar\'s timeline', () => {
  const timeline = [
    { at: null, posts: [] },
    { at: '2026-12-24T09:00:00Z', posts: [{ title: 'Q4 report', file: 'pages/q4.md' }], datasets: [{ name: 'figures', label: { en: 'Key figures', sv: 'Nyckeltal' }, rows: 3 }] },
    { at: '2026-12-31T09:00:00Z', posts: [], datasets: [{ name: 'calendar', label: 'Calendar', rows: 1 }] },
  ];
  const labels = (language) => toolbarOf({ about: { kind: 'many' }, writes: false, language, adminOrigin: ADMIN, timeline }).moments.map(({ label }) => label);

  test('labels a moment with the rows of each dataset that go out then, after its posts, in the interface language', () => {
    assert.deepEqual(labels('en'), ['Now', '{moment}: Q4 report, Key figures (3 rows)', '{moment}: Calendar (1 row)']);
    assert.deepEqual(labels('sv'), ['Nu', '{moment}: Q4 report, Nyckeltal (3 rader)', '{moment}: Calendar (1 rad)']);
  });

  test('groups a count of rows by the interface language, as a refusal does', () => {
    const many = [{ at: null, posts: [] }, { at: '2026-12-24T09:00:00Z', posts: [], datasets: [{ name: 'prices', label: 'Prices', rows: 12345 }] }];
    const label = (language) => toolbarOf({ about: { kind: 'many' }, writes: false, language, adminOrigin: ADMIN, timeline: many }).moments[1].label;
    assert.equal(label('en'), '{moment}: Prices (12,345 rows)');
    assert.equal(label('sv'), '{moment}: Prices (12\u00a0345 rader)');
  });
});

// A post's coming versions (ADR 0098), as the toolbar lists them on the post's page.
describe('the toolbar\'s list of a post\'s coming versions', () => {
  const coming = [
    { file: 'articles-coming/dddddddddddd.md', title: 'The offer, open', status: 'scheduled', at: '2099-03-01T08:00:00Z', shown: false },
    { file: 'articles-coming/eeeeeeeeeeee.md', title: 'The offer', status: 'scheduled', at: null, untimed: true, shown: false },
    { file: 'articles-coming/sv-SE/ffffffffffff.md', title: 'The offer', status: 'published', at: null, shown: false },
    { file: 'articles-coming/cccccccccccc.md', title: 'The offer, soon', status: 'draft', at: null, shown: false },
  ];
  const about = (listed = coming) => ({ kind: 'post', file: 'articles/aaaaaaaaaaaa.md', title: 'The offer', status: 'published', at: null, refusals: [], coming: listed });
  const given = (more = {}, language = 'en') => toolbarOf({ about: about(), writes: true, language, adminOrigin: ADMIN, ...more });

  test('names a scheduled one by its moment, and one that waits for triggers, one set to published and a draft by that and by its own title, each leading to its own page in the preview', () => {
    assert.deepEqual(given().versions, [
      { href: '/_konzilo/preview/post/articles-coming/dddddddddddd/', label: '{moment}', at: '2099-03-01T08:00:00Z', current: false },
      { href: '/_konzilo/preview/post/articles-coming/eeeeeeeeeeee/', label: 'Waits for its triggers: ‘The offer’', at: null, current: false },
      { href: '/_konzilo/preview/post/articles-coming/sv-SE/ffffffffffff/', label: 'Published: ‘The offer’', at: null, current: false },
      { href: '/_konzilo/preview/post/articles-coming/cccccccccccc/', label: 'Draft: ‘The offer, soon’', at: null, current: false },
    ]);
    assert.equal(given().versionsLabel, 'Coming versions:');
    assert.deepEqual(given({}, 'sv').versions.map(({ label }) => label), ['{moment}', 'Väntar på sina utlösare: ”The offer”', 'Publicerad: ”The offer”', 'Utkast: ”The offer, soon”']);
    assert.equal(given({}, 'sv').versionsLabel, 'Kommande versioner:');
  });

  // WCAG 2.4.4: links that lead to different pages do not read alike.
  test('numbers the links of coming versions that would read alike, by their order in the list, and no other', () => {
    const alike = [
      { file: 'articles-coming/dddddddddddd.md', title: 'The offer', status: 'draft', at: null, shown: false },
      { file: 'articles-coming/eeeeeeeeeeee.md', title: 'The offer', status: 'scheduled', at: '2099-03-01T08:00:00Z', shown: false },
      { file: 'articles-coming/ffffffffffff.md', title: 'The offer', status: 'scheduled', at: '2099-03-01T08:00:00Z', shown: false },
      { file: 'articles-coming/gggggggggggg.md', title: 'The offer', status: 'draft', at: null, shown: false },
      { file: 'articles-coming/hhhhhhhhhhhh.md', title: 'The offer, soon', status: 'draft', at: null, shown: false },
    ];
    const listed = (language) => toolbarOf({ about: about(alike), writes: true, language, adminOrigin: ADMIN }).versions.map(({ label }) => label);
    assert.deepEqual(listed('en'), ['Draft: ‘The offer’ (1)', '{moment} (1)', '{moment} (2)', 'Draft: ‘The offer’ (2)', 'Draft: ‘The offer, soon’']);
    assert.deepEqual(listed('sv'), ['Utkast: ”The offer” (1)', '{moment} (1)', '{moment} (2)', 'Utkast: ”The offer” (2)', 'Utkast: ”The offer, soon”']);
  });

  test('says of a page shown with one its publishing set holds back which member holds it, as of a post', () => {
    const heldBy = { file: 'articles/bbbbbbbbbbbb.md', id: 'bbbbbbbbbbbb', type: 'story', title: 'The press release', why: 'moment', at: '2099-04-01T08:00:00Z' };
    const shown = (held) => toolbarOf({ about: about([{ ...coming[0], heldBy: held, shown: true }]), writes: true, language: 'en', adminOrigin: ADMIN });
    assert.deepEqual([shown(heldBy).says, shown(heldBy).tone, shown(heldBy).moment], ['Coming version. Held back: goes live {moment} with its publishing set, when ‘The press release’ is due.', 'scheduled', '2099-04-01T08:00:00Z']);
    const draft = shown({ ...heldBy, why: 'draft', at: null });
    assert.deepEqual([draft.says, draft.moment], ['Coming version. Held back: waits for its publishing set, since ‘The press release’ is still a draft.', null]);
  });

  test('lists none on a page that is no post\'s, or whose post has none', () => {
    assert.deepEqual(toolbarOf({ about: { kind: 'term', file: 'topics/lamps.json', title: 'Lamps', refusals: [] }, writes: true, language: 'en', adminOrigin: ADMIN }).versions, []);
    assert.deepEqual(toolbarOf({ about: { ...about(), coming: undefined }, writes: true, language: 'en', adminOrigin: ADMIN }).versions, []);
    assert.deepEqual(toolbarOf({ about: null, writes: true, language: 'en', adminOrigin: ADMIN }).versions, []);
  });

  test('says of a page shown with one which, by its status, and leads to that version\'s form, in its language on a site in several', () => {
    const shown = (index) => toolbarOf({ about: about(coming.map((one, at) => ({ ...one, shown: at === index }))), writes: true, language: 'en', adminOrigin: ADMIN });
    assert.deepEqual([0, 1, 2, 3].map((index) => [shown(index).says, shown(index).tone, shown(index).moment]), [
      ['Coming version, scheduled: goes live {moment}', 'scheduled', '2099-03-01T08:00:00Z'],
      ['Coming version, scheduled: waits for triggers that nothing scheduled says when', 'scheduled', null],
      ['Published coming version', 'published', null],
      ['Draft coming version', 'draft', null],
    ]);
    assert.equal(shown(2).link.href, `${ADMIN}/#/collections/articles-coming/entries/ffffffffffff?_locale=sv-SE`);
    assert.deepEqual(shown(3).versions.map(({ current }) => current), [false, false, false, true]);
  });

  test('leads back to the page without a coming version that its address asks for, and nowhere where it asks for none or for the post\'s own file', () => {
    assert.deepEqual(given({ coming: 'articles-coming/cccccccccccc.md', path: '/the-offer/?page=2' }).without, { href: '/the-offer/?page=2', text: 'Show the page without it' });
    assert.equal(given({ path: '/the-offer/' }).without, null);
    assert.equal(given({ coming: 'articles/aaaaaaaaaaaa.md', path: '/the-offer/' }).without, null);
  });
});
