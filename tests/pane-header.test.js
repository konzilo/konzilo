// What a pane's header says of how its language stands, on a site in several languages (ADR 0064):
// its language's publish status, from that language's file, a warning in words, or that the
// language is disabled for the post, with a way to enable it where the form may be changed; and
// nothing on a site in one language, nor over the preview.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { paneState } from '../src/cms/publishing/pane-header.js';

const ID = 'a1b2c3d4e5f6';
const status = (...posts) => ({ posts, others: { refusals: [], warnings: [] }, reason: null });
const file = (tag, state, more = {}) => ({ file: `articles/${tag}/${ID}.md`, status: state, stillShown: false, ...more });
// A pane of a saved article's form, its language on, on a site in two languages.
const pane = (more = {}) => ({ several: true, mode: 'edit', locale: 'sv-SE', on: true, saved: true, readonly: false, collection: 'articles', id: ID, ...more });

describe('what a pane\'s header says of its language', () => {
  test('shows its own language\'s status: a translation still a draft beside a live original', () => {
    const both = status(file('en-GB', 'live', { warnings: [] }), file('sv-SE', 'draft'));
    assert.deepEqual(paneState(pane({ locale: 'en-GB' }), both), { tone: 'good', words: 'Live' });
    assert.deepEqual(paneState(pane(), both), { tone: 'quiet', words: 'Draft' });
  });

  test('names each status in a word or two, its tone as the publish status has it', () => {
    const one = (state, more) => paneState(pane(), status(file('sv-SE', state, more)));
    assert.deepEqual(one('being-published'), { tone: 'busy', words: 'Being published' });
    assert.deepEqual(one('failed', { reason: 'refused' }), { tone: 'bad', words: 'Publishing failed' });
    assert.deepEqual(one('scheduled', { at: '2999-01-01T08:00:00Z' }), { tone: 'quiet', words: 'Scheduled' });
    assert.deepEqual(one('held-back', { heldBy: { why: 'draft', title: 'Lamps' } }), { tone: 'quiet', words: 'Held back' });
    assert.deepEqual(one('live', { warnings: [{ reason: 'narrow' }] }), { tone: 'good', words: 'Live' });
  });

  // A warning is said in words, never by the dot's colour alone (WCAG 1.4.1).
  test('says in words a scheduled post that will be refused, and one held back that will stay held', () => {
    const one = (state, more) => paneState(pane(), status(file('sv-SE', state, more)));
    const refused = [{ reason: 'narrow' }];
    assert.deepEqual(one('scheduled', { at: '2999-01-01T08:00:00Z', foreseen: [{ at: '2999-01-01T08:00:00Z', reason: 'narrow' }] }), { tone: 'bad', words: 'Scheduled, will be refused' });
    assert.deepEqual(one('held-back', { at: '2999-01-01T08:00:00Z', heldBy: { why: 'moment', title: 'Lamps' }, foreseen: [{ hold: true, at: '2999-01-01T08:00:00Z', holder: { title: 'Lamps' }, refusals: refused }] }), { tone: 'bad', words: 'Held back, will stay held' });
  });

  test('says a save the service has not seen yet is being published, and a language never saved is not saved yet', () => {
    assert.deepEqual(paneState(pane(), status(file('en-GB', 'live', { warnings: [] }))), { tone: 'busy', words: 'Being published' });
    assert.deepEqual(paneState(pane({ saved: false }), status()), { tone: 'quiet', words: 'Not saved yet' });
    assert.deepEqual(paneState(pane({ id: undefined }), status()), { tone: 'quiet', words: 'Not saved yet' });
  });

  // ADR 0098: a coming version's form holds its languages side by side, each with its own status.
  test('shows a coming version\'s own status in its form, and that it waits for its post', () => {
    const coming = (state, more = {}) => ({ file: `articles-coming/sv-SE/${ID}.md`, status: state, stillShown: false, versionOf: 'aaaaaaaaaaaa', ...more });
    const one = (state, more) => paneState(pane({ collection: 'articles-coming' }), { ...status(file('sv-SE', 'live', { warnings: [] })), coming: [coming(state, more)] });
    assert.deepEqual(one('draft'), { tone: 'quiet', words: 'Draft' });
    assert.deepEqual(one('waiting-for-post', { at: null }), { tone: 'quiet', words: 'Waits for its post' });
    assert.deepEqual(one('waiting-for-post', { at: '2999-01-01T08:00:00Z', foreseen: [{ at: '2999-01-01T08:00:00Z', reason: 'narrow' }] }), { tone: 'bad', words: 'Waits for its post, will be refused' });
    assert.deepEqual(one('no-post'), { tone: 'quiet', words: 'Has no post' });
    const out = { file: `articles-coming/sv-SE/${ID}.md`, status: 'went-out', post: `articles/sv-SE/aaaaaaaaaaaa.md` };
    assert.deepEqual(paneState(pane({ collection: 'articles-coming' }), { ...status(), coming: [], wentOut: [out] }), { tone: 'good', words: 'Is now the post' }, 'one that has gone out in the pane\'s language');
    assert.deepEqual(paneState(pane(), { ...status(file('sv-SE', 'live', { warnings: [] })), coming: [coming('draft')] }), { tone: 'good', words: 'Live' }, 'the post\'s own form shows the post\'s');
  });

  test('says a language disabled for the post is disabled, offering to enable it where the form may be changed', () => {
    assert.deepEqual(paneState(pane({ on: false }), status()), { off: true, turnOn: true });
    assert.deepEqual(paneState(pane({ on: false, readonly: true }), status()), { off: true, turnOn: false });
  });

  test('says nothing on a site in one language, over the preview, or while the status cannot be told', () => {
    const live = status(file('sv-SE', 'live', { warnings: [] }));
    assert.equal(paneState(pane({ several: false }), live), null);
    assert.equal(paneState(pane({ mode: 'preview' }), live), null);
    assert.equal(paneState(pane(), null), null);
    assert.equal(paneState(pane(), undefined), null);
  });
});
