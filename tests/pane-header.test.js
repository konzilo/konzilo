// What a pane's header says of how its language stands, on a site in several languages (ADR 0064):
// its language's publish status, from that language's file, or that the language is turned off
// for the post, with a way to turn it on where the form may be changed; and nothing on a site in
// one language, nor over the preview.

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

  test('says a save the service has not seen yet is being published, and a language never saved is not saved yet', () => {
    assert.deepEqual(paneState(pane(), status(file('en-GB', 'live', { warnings: [] }))), { tone: 'busy', words: 'Being published' });
    assert.deepEqual(paneState(pane({ saved: false }), status()), { tone: 'quiet', words: 'Not saved yet' });
    assert.deepEqual(paneState(pane({ id: undefined }), status()), { tone: 'quiet', words: 'Not saved yet' });
  });

  test('says a language turned off for the post is off, offering to turn it on where the form may be changed', () => {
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
