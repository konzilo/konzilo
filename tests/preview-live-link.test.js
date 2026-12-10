// The link to the live preview on every view of the editor (ADR 0032): from a post's form to the
// page the preview beside it shows, at the moment the post goes out, and from anywhere else to the
// site's start page; greyed, with its reason, for a post never saved or one the site cannot publish.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { folderOf, isNewEntry, liveLink, pageShown, startOf } from '../src/cms/preview/live.js';

const origin = 'https://preview.example.test';
const posts = ['articles', 'pages'];
const start = '/';
const FORM = '#/collections/articles/entries/aaaaaaaaaaaa';

test('leads from a post\'s form to its page, at the moment it goes out, and at now where it is out already or has none', () => {
  const scheduled = { form: 'articles/aaaaaaaaaaaa', address: '/en/a-post/', moment: '2099-03-01T08:00:00Z', refusals: [] };
  assert.deepEqual(liveLink({ hash: FORM, origin, start, posts, shown: scheduled }), { href: 'https://preview.example.test/en/a-post/?konzilo-moment=2099-03-01T08%3A00%3A00Z', to: 'post', why: null });
  const out = { ...scheduled, moment: null };
  assert.equal(liveLink({ hash: FORM, origin, start, posts, shown: out }).href, 'https://preview.example.test/en/a-post/?konzilo-moment=now');
});

// Whether or not the pane beside the form is on, or has shown the page yet, the link leads to the
// post's page, by an address of the live preview's own that resolves a saved post to it.
test('leads from a saved post\'s form to its page before the preview beside it has shown one, or with none beside it', () => {
  const own = { href: 'https://preview.example.test/_konzilo/preview/post/articles/aaaaaaaaaaaa/', to: 'post', why: null };
  assert.deepEqual(liveLink({ hash: FORM, origin, start, posts, shown: null }), own);
  // A page the preview showed for another form is not this one's.
  assert.deepEqual(liveLink({ hash: FORM, origin, start, posts, shown: { form: 'articles/bbbbbbbbbbbb', address: '/en/b/', moment: null, refusals: [] } }), own);
  // On a site in several languages, in the folder of the editor's language where the site has it.
  assert.equal(liveLink({ hash: FORM, origin, start, posts, folder: 'sv', shown: null }).href, 'https://preview.example.test/_konzilo/preview/post/articles/sv/aaaaaaaaaaaa/');
  // A form whose preview has no page and says nothing against it.
  assert.deepEqual(liveLink({ hash: FORM, origin, start, posts, shown: { form: 'articles/aaaaaaaaaaaa', address: null, moment: null, refusals: [] } }), own);
});

test('leads from every other view to the site\'s start page, now', () => {
  const startPage = { href: 'https://preview.example.test/?konzilo-moment=now', to: 'start', why: null };
  for (const hash of ['', '#/collections/articles', '#/pages/publishing', '#/collections/settings/entries/site', '#/collections/categories/entries/meadows', '#/collections/articles/entries/a%2Fb']) {
    assert.deepEqual(liveLink({ hash, origin, start, posts, shown: null }), startPage, hash);
  }
  // A page the preview showed for another form is not this one's.
  assert.deepEqual(liveLink({ hash: '#/collections/articles', origin, start, posts, shown: { form: 'articles/aaaaaaaaaaaa', address: '/en/a-post/', moment: null, refusals: [] } }), startPage);
  assert.equal(liveLink({ hash: '#/collections/articles', origin, start: '/sv/', posts, shown: null }).href, 'https://preview.example.test/sv/?konzilo-moment=now');
});

test('is greyed for a post never saved, and for one the site cannot publish, saying why', () => {
  assert.deepEqual(liveLink({ hash: '#/collections/articles/new', origin, start, posts, shown: null }), { href: null, to: 'post', why: 'unsaved' });
  const refused = { form: 'articles/aaaaaaaaaaaa', address: null, moment: null, refusals: [{ field: 'title', reason: 'required' }] };
  assert.deepEqual(liveLink({ hash: FORM, origin, start, posts, shown: refused }), { href: null, to: 'post', why: 'refused' });
  // A refusal above the last good page leaves that page to go to.
  assert.equal(liveLink({ hash: FORM, origin, start, posts, shown: { ...refused, address: '/en/a-post/' } }).href, 'https://preview.example.test/en/a-post/?konzilo-moment=now');
  // A new entry of a collection the preview does not show has no page to wait for.
  assert.equal(liveLink({ hash: '#/collections/categories/new', origin, start, posts, shown: null }).to, 'start');
});

test('knows a new entry\'s form by its address', () => {
  assert.equal(isNewEntry('#/collections/articles/new'), true);
  assert.equal(isNewEntry('#/collections/articles/new?x=1'), true);
  assert.equal(isNewEntry('#/collections/articles/newer'), false);
  assert.equal(isNewEntry('#/collections/articles'), false);
  assert.equal(isNewEntry(undefined), false);
});

test('leads to the start page in the editor\'s language where the site has it, else in its main language', () => {
  const starts = { en_GB: '/en/', sv_SE: '/sv/', fi_FI: '/fi/' };
  assert.equal(startOf(starts, 'sv'), '/sv/');
  assert.equal(startOf(starts, 'en'), '/en/');
  assert.equal(startOf(starts, 'de'), '/en/');
  assert.equal(startOf({ sv_SE: '/' }, 'en'), '/');
});

test('asks for a saved post\'s page in the editor\'s language where the site has it, else in its main language, and in no folder on a site in one', () => {
  const folders = { en_GB: 'en', sv_SE: 'sv' };
  assert.equal(folderOf(folders, 'sv'), 'sv');
  assert.equal(folderOf(folders, 'de'), 'en');
  assert.equal(folderOf(undefined, 'sv'), null);
});

test('tells whoever watches the page the preview shows for a form, and of a form with none', () => {
  const told = [];
  const stop = pageShown.watch(() => told.push(pageShown.get()));
  pageShown.set({ form: 'articles/aaaaaaaaaaaa', address: '/en/a-post/', moment: null, refusals: [] });
  pageShown.set(null);
  stop();
  pageShown.set({ form: 'articles/bbbbbbbbbbbb', address: '/en/b/', moment: null, refusals: [] });
  assert.deepEqual(told, [{ form: 'articles/aaaaaaaaaaaa', address: '/en/a-post/', moment: null, refusals: [] }, null]);
});
