// A coming version as it is begun (ADR 0098): what the new form is filled with, and what of it
// counts as where the form starts from, by which Sveltia tells unsaved changes and to which *Revert
// All Changes* gives each field back; the post it is a coming version of above all, which nobody
// could name again.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { beginVersion, registerBeginning } from '../src/cms/post-status/begin.js';

const POST = 'aaaaaaaaaaaa';
const TITLE = 'group-name.title';

beforeEach(() => {
  globalThis.location = { hash: '#/collections/articles/entries/aaaaaaaaaaaa' };
  // Sveltia's ways with a form, as far as a beginning takes them.
  globalThis.konziloSveltia = {
    entries: () => [],
    restore: async (draft, backup) => { Object.assign(draft.currentValues, backup.currentValues); },
    saveBackup: async () => {},
  };
  globalThis.konziloForms = { backupOf: async () => null, letBackupGo: async () => {}, offerBackup: () => {}, takeOfferBack: () => {} };
  registerBeginning({ versions: ['articles-coming'], postsOf: () => 'articles' });
});
afterEach(() => {
  for (const name of ['location', 'konziloSveltia', 'konziloForms', 'konziloNewForm']) delete globalThis[name];
});

// The new form as Sveltia makes it, once the core has filled it with what was begun from a post's
// form that holds `title` in each of `languages`; `opened`, the maps Sveltia first gave it.
async function begun({ languages, title, keep }) {
  const each = (values) => Object.fromEntries(languages.map((language) => [language, { ...values }]));
  beginVersion({ collection: 'articles-coming', post: POST, from: 'post', values: each({ [TITLE]: title }), locales: null, keep });
  const opened = each({ [TITLE]: '' });
  const draft = { isNew: true, collectionName: 'articles-coming', currentValues: each({ [TITLE]: '' }), originalValues: { ...opened }, currentLocales: {} };
  globalThis.konziloNewForm(draft);
  await new Promise(setImmediate);
  return { draft, opened };
}

describe('a coming version begun', () => {
  test('from a form with unsaved changes counts them as unsaved, and starts from its post in every language, so that Revert All Changes leaves it the post', async () => {
    const { draft, opened } = await begun({ languages: ['sv', 'en'], title: 'The offer, opened', keep: true });
    for (const language of ['sv', 'en']) {
      assert.equal(draft.currentValues[language][TITLE], 'The offer, opened');
      assert.equal(draft.currentValues[language].versionOf, POST);
      assert.deepEqual(draft.originalValues[language], { [TITLE]: '', versionOf: POST }, 'the post, and nothing else of what it was filled with');
      assert.deepEqual(opened[language], { [TITLE]: '' }, 'given as a map of its own, since Sveltia looks once at each it is given');
    }
  });

  test('from a form with none starts from all that it was filled with, and counts nothing as changed', async () => {
    const { draft } = await begun({ languages: ['_default'], title: 'The offer', keep: false });
    assert.equal(draft.currentValues._default.versionOf, POST);
    assert.deepEqual(draft.originalValues, draft.currentValues);
  });
});
