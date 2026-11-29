// What the body field's link tooltip makes of its boxes: Open in new tab, and the three marks a
// link may carry in `rel`. A link keeps what the tooltip does not offer, and an unchanged box
// changes no byte of what the link holds (ADR 0030, ADR 0035).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { linkBoxes, linkWithBoxes } from '../src/cms/body/link-options.js';

const none = { newTab: false, nofollow: false, sponsored: false, ugc: false };

test('the boxes show what a link holds', () => {
  assert.deepEqual(linkBoxes({ target: null, rel: null }), none);
  assert.deepEqual(linkBoxes({ target: '_blank', rel: 'noopener nofollow ugc' }), { newTab: true, nofollow: true, sponsored: false, ugc: true });
  assert.deepEqual(linkBoxes({ target: null, rel: 'sponsored' }), { ...none, sponsored: true });
});

test('ticking Open in new tab gives target="_blank", and unticking it takes it away', () => {
  assert.deepEqual(linkWithBoxes({ target: null, rel: null }, { ...none, newTab: true }), { target: '_blank', rel: null });
  assert.deepEqual(linkWithBoxes({ target: '_blank', rel: null }, none), { target: null, rel: null });
});

test('each mark gives its word, and several are written once each, in the format\'s order', () => {
  assert.deepEqual(linkWithBoxes({ target: null, rel: null }, { ...none, nofollow: true }), { target: null, rel: 'nofollow' });
  assert.deepEqual(linkWithBoxes({ target: null, rel: null }, { ...none, sponsored: true }), { target: null, rel: 'sponsored' });
  assert.deepEqual(linkWithBoxes({ target: null, rel: null }, { ...none, ugc: true }), { target: null, rel: 'ugc' });
  assert.deepEqual(linkWithBoxes({ target: null, rel: 'ugc' }, { ...none, ugc: true, nofollow: true, sponsored: true }), { target: null, rel: 'nofollow sponsored ugc' });
  assert.deepEqual(linkWithBoxes({ target: null, rel: 'nofollow' }, none), { target: null, rel: null });
});

test('noopener and noreferrer, which are not offered, stay through any change', () => {
  assert.deepEqual(linkWithBoxes({ target: '_blank', rel: 'noopener noreferrer' }, { ...none, nofollow: true }), { target: null, rel: 'noreferrer noopener nofollow' });
  assert.deepEqual(linkWithBoxes({ target: '_blank', rel: 'noopener' }, none), { target: null, rel: 'noopener' });
  assert.deepEqual(linkWithBoxes({ target: null, rel: 'noreferrer nofollow' }, none), { target: null, rel: 'noreferrer' });
});

test('what no box changed stays as the link holds it, byte for byte', () => {
  const held = { target: '_blank', rel: 'ugc  noopener nofollow' };
  assert.deepEqual(linkWithBoxes(held, linkBoxes(held)), held);
  assert.deepEqual(linkWithBoxes(held, { ...linkBoxes(held), newTab: false }), { target: null, rel: held.rel });
});

test('a word the format does not take is kept for the check to speak of, after the format\'s own', () => {
  assert.deepEqual(linkWithBoxes({ target: null, rel: 'external nofollow' }, { ...none, nofollow: true, ugc: true }), { target: null, rel: 'nofollow ugc external' });
});
