// The window the editor's sign-in opened, loaded at the editor's address again while the sign-in
// waits, as the link beside a recovery key leads it (ADR 0007), goes on to Forgejo at once, as
// Sveltia would once it had started, and the editor starts in it no further.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { handOn } from '../src/cms/sign-in-window.js';

const EDITOR = 'http://localhost:8002';
const AUTHORIZE = 'http://localhost:8003/login/oauth/authorize?client_id=one&state=csrf';

// A window at `address`, `name`d, opened by `opener`, whose storage holds `waiting`, Sveltia's sign-in
// that waits, under its key; where it goes, and the mark it holds, are kept.
const aWindow = ({ address = `${EDITOR}/`, name = 'auth', opener = { origin: EDITOR }, waiting = { csrfToken: 'csrf', codeVerifier: 'v', realAuthURL: AUTHORIZE } } = {}) => {
  const session = new Map();
  const went = [];
  const location = new URL(address);
  return {
    went,
    session,
    window: {
      name,
      opener,
      location: { origin: location.origin, search: location.search, replace: (to) => went.push(to) },
      localStorage: { getItem: (key) => (key === 'sveltia-cms.auth' && waiting !== null ? JSON.stringify(waiting) : null) },
      sessionStorage: { setItem: (key, value) => session.set(key, value) },
    },
  };
};

test('sends the sign-in window, loaded at the editor\'s address while the sign-in waits, on to Forgejo, with Sveltia\'s mark', () => {
  const one = aWindow();
  assert.equal(handOn(one.window), true);
  assert.deepEqual(one.went, [AUTHORIZE]);
  assert.equal(one.session.get('sveltia-cms.auth-popup'), 'csrf');
});

test('leaves every other window, and the sign-in window as Forgejo sends it back, to the editor', () => {
  const crossOrigin = { get origin() { throw new Error('blocked'); } };
  for (const [what, given] of [
    ['a tab', { name: '', opener: null }],
    ['a window of another name', { name: 'preview' }],
    ['one opened by another origin', { opener: { origin: 'http://localhost:8001' } }],
    ['one opened across origins', { opener: crossOrigin }],
    ['one Forgejo sends back with a code', { address: `${EDITOR}/?code=c&state=csrf` }],
    ['one Forgejo sends back with an error', { address: `${EDITOR}/?error=access_denied&state=csrf` }],
    ['one with no sign-in waiting', { waiting: null }],
    ['one whose sign-in leads elsewhere', { waiting: { csrfToken: 'csrf', realAuthURL: 'https://elsewhere.example/' } }],
    ['one whose sign-in names no address', { waiting: { csrfToken: 'csrf' } }],
  ]) {
    const one = aWindow(given);
    assert.equal(handOn(one.window), false, what);
    assert.deepEqual(one.went, [], what);
  }
});
