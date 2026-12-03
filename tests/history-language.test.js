// The language a form's History follows (ADR 0074): on a site in several languages, the language of
// the pane the panel stands beside, that language's file, and its unsaved changes alone; on a site
// in one language, the form as it is.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { draftIn, fileIn, paneLanguage } from '../src/cms/history/language.js';

const form = (locale) => ({ mode: 'edit', locale });
const preview = (locale) => ({ mode: 'preview', locale });
const VALUES = { 'sv-SE': { title: 'Lyktor' }, 'en-GB': { title: 'Lanterns' } };

test('follows the form in the pane beside the panel, the second, where it holds one', () => {
  assert.equal(paneLanguage({ panes: [form('sv-SE'), form('en-GB')], values: VALUES }), 'en-GB');
  assert.equal(paneLanguage({ panes: [form('en-GB'), form('sv-SE')], values: VALUES }), 'sv-SE', 'after a swap too');
});

test('follows the one form beside a preview, on either side', () => {
  assert.equal(paneLanguage({ panes: [form('en-GB'), preview('en-GB')], values: VALUES }), 'en-GB');
  assert.equal(paneLanguage({ panes: [preview('sv-SE'), form('sv-SE')], values: VALUES }), 'sv-SE');
});

test('follows the one pane shown, a form or its preview', () => {
  assert.equal(paneLanguage({ panes: [form('en-GB'), null], values: VALUES }), 'en-GB');
  assert.equal(paneLanguage({ panes: [null, form('en-GB')], values: VALUES }), 'en-GB');
  assert.equal(paneLanguage({ panes: [preview('en-GB'), null], values: VALUES }), 'en-GB', 'switched with its preview');
});

test('takes the first language the form holds where no pane names one it holds', () => {
  assert.equal(paneLanguage({ panes: [null, null], values: VALUES }), 'sv-SE');
  assert.equal(paneLanguage({ values: VALUES }), 'sv-SE');
  assert.equal(paneLanguage({ panes: [form('de-DE'), null], values: VALUES }), 'sv-SE');
  assert.equal(paneLanguage({ panes: [form('de-DE'), form('en-GB')], values: VALUES }), 'en-GB');
});

test('takes the one language of a site in one language, as before', () => {
  const values = { _default: { title: 'Lanterns' } };
  assert.equal(paneLanguage({ panes: [form('_default'), preview('_default')], values }), '_default');
  assert.equal(paneLanguage({ panes: [], values }), '_default');
  assert.equal(paneLanguage({ panes: [], values: {} }), '_default');
});

test('reads the file of the form in that language, and none where the language has none yet', () => {
  const entry = { locales: { 'sv-SE': { path: 'articles/sv-SE/0123456789ab.md' }, 'en-GB': { path: 'articles/en-GB/0123456789ab.md' } } };
  assert.equal(fileIn(entry, 'en-GB'), 'articles/en-GB/0123456789ab.md');
  assert.equal(fileIn(entry, 'sv-SE'), 'articles/sv-SE/0123456789ab.md');
  assert.equal(fileIn(entry, 'de-DE'), null);
  assert.equal(fileIn({ locales: { _default: { path: 'articles/0123456789ab.md' } } }, '_default'), 'articles/0123456789ab.md');
  assert.equal(fileIn(null, 'en-GB'), null);
});

test('sees a draft as holding one language alone, its values, its locales and its slugs', () => {
  const draft = {
    collectionName: 'articles',
    originalLocales: { 'sv-SE': true, 'en-GB': true },
    currentLocales: { 'sv-SE': true, 'en-GB': true },
    originalSlugs: { _: 'lanterns' },
    currentSlugs: { _: 'lanterns' },
    originalValues: { 'sv-SE': { title: 'Lyktor' }, 'en-GB': { title: 'Lanterns' } },
    currentValues: { 'sv-SE': { title: 'Lyktor, osparat' }, 'en-GB': { title: 'Lanterns' } },
  };
  const english = draftIn(draft, 'en-GB');
  assert.deepEqual(english.originalValues, { 'en-GB': { title: 'Lanterns' } });
  assert.deepEqual(english.currentValues, { 'en-GB': { title: 'Lanterns' } });
  assert.deepEqual(english.originalLocales, { 'en-GB': true });
  assert.deepEqual(english.currentLocales, { 'en-GB': true });
  assert.deepEqual(english.currentSlugs, { _: 'lanterns' }, 'a slug every language shares is kept');
  assert.equal(english.collectionName, 'articles');
  assert.deepEqual(draft.currentValues['sv-SE'], { title: 'Lyktor, osparat' }, 'the draft itself untouched');
});

test('sees the draft of a site in one language as it is', () => {
  const draft = { currentValues: { _default: {} }, originalValues: { _default: {} } };
  assert.equal(draftIn(draft, '_default'), draft);
});
