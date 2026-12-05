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
