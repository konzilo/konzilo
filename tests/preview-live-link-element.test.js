// The link to the live preview as the editor draws it (ADR 0032), in a page under jsdom: a link in
// words and an icon, that the browser follows in the same window, or in a new tab by its own means;
// greyed, with its reason beside it in words, where it leads nowhere; and a question first where the
// form holds unsaved changes, which are kept before the link is followed.

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

import { liveLinkIn } from '../src/cms/preview/live-link.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

const WORDS = { name: 'Live preview', post: 'This page in the live preview', start: 'The start page in the live preview', unsaved: 'Save the post first.', refused: 'The site cannot publish it.' };
const PAGE = 'https://preview.example.test/en/a-post/?konzilo-moment=now';

const page = ({ link = { href: PAGE, to: 'post', why: null }, modified = false, answer = true } = {}) => {
  const { window } = new JSDOM('<!doctype html><body><div id="bar"></div></body>', { url: 'https://admin.example.test/#/collections/articles/entries/aaaaaaaaaaaa' });
  const done = [];
  const state = { link, modified };
  const element = liveLinkIn(window.document, {
    link: () => state.link,
    words: WORDS,
    modified: () => state.modified,
    ask: async () => {
      done.push('asked');
      return answer;
    },
    keep: async () => done.push('kept'),
    go: (href) => done.push(`went to ${href}`),
  });
  window.document.getElementById('bar').append(element);
  const anchor = element.querySelector('a');
  const click = (init = {}) => {
    const event = new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init });
    anchor.dispatchEvent(event);
    return event.defaultPrevented;
  };
  return { window, element, anchor, done, state, click };
};

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

test('is a link named in words, beside its icon, to the page it leads to, followed by the browser', () => {
  const { anchor, click, done } = page();
  assert.equal(anchor.getAttribute('href'), PAGE);
  assert.equal(anchor.textContent.replace('visibility', '').trim(), 'Live preview');
  assert.equal(anchor.querySelector('[aria-hidden="true"]').textContent, 'visibility');
  assert.equal(anchor.title, 'This page in the live preview');
  assert.equal(anchor.hasAttribute('target'), false, 'the same window');
  assert.equal(click(), false, 'the browser follows it');
  assert.deepEqual(done, []);
});

test('is greyed where it leads nowhere, with its reason beside it in words, and follows where it leads as that changes', () => {
  const { element, anchor, click, state } = page({ link: { href: null, to: 'post', why: 'unsaved' } });
  const why = element.querySelector('.konzilo-live-link-why');
  assert.equal(anchor.hasAttribute('href'), false);
  assert.equal(anchor.getAttribute('aria-disabled'), 'true');
  assert.equal(anchor.getAttribute('role'), 'link');
  assert.equal(why.hidden, false);
  assert.equal(why.textContent, 'Save the post first.');
  assert.equal(anchor.getAttribute('aria-describedby'), why.id);
  assert.equal(click(), true, 'goes nowhere');
  state.link = { href: null, to: 'post', why: 'refused' };
  element.follow();
  assert.equal(why.textContent, 'The site cannot publish it.');
  state.link = { href: 'https://preview.example.test/?konzilo-moment=now', to: 'start', why: null };
  element.follow();
  assert.equal(anchor.getAttribute('href'), 'https://preview.example.test/?konzilo-moment=now');
  assert.equal(anchor.hasAttribute('aria-disabled'), false);
  assert.equal(anchor.hasAttribute('aria-describedby'), false);
  assert.equal(why.hidden, true);
  assert.equal(anchor.title, 'The start page in the live preview');
});

test('is followed in the same window, though the editor marks a link to another origin to open in a new tab as it is pressed', () => {
  const { anchor, click } = page();
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  assert.equal(click(), false);
  assert.equal(anchor.hasAttribute('target'), false);
  assert.equal(anchor.hasAttribute('rel'), false);
});

test('looks again where it leads as it is pointed at, focused or clicked, for a view whose address changed unannounced', () => {
  const { window, anchor, click, state, done } = page({ link: { href: null, to: 'post', why: 'unsaved' } });
  state.link = { href: PAGE, to: 'post', why: null };
  anchor.dispatchEvent(new window.Event('pointerenter'));
  assert.equal(anchor.getAttribute('href'), PAGE);
  state.link = { href: null, to: 'post', why: 'refused' };
  anchor.dispatchEvent(new window.FocusEvent('focus'));
  assert.equal(anchor.hasAttribute('href'), false);
  state.link = { href: PAGE, to: 'post', why: null };
  assert.equal(click(), false, 'followed, where it leads now');
  assert.equal(anchor.getAttribute('href'), PAGE);
  assert.deepEqual(done, []);
});

test('asks first where the form holds unsaved changes, and keeps them before it leaves', async () => {
  const { click, done } = page({ modified: true });
  assert.equal(click(), true);
  await settled();
  assert.deepEqual(done, ['asked', 'kept', `went to ${PAGE}`]);
});

test('stays where the question is answered no', async () => {
  const { click, done } = page({ modified: true, answer: false });
  assert.equal(click(), true);
  await settled();
  assert.deepEqual(done, ['asked']);
});

test('leaves a new tab to the browser, unasked, since the form stays open', () => {
  const { click, done } = page({ modified: true });
  assert.equal(click({ metaKey: true }), false);
  assert.equal(click({ ctrlKey: true }), false);
  assert.equal(click({ shiftKey: true }), false);
  assert.deepEqual(done, []);
});
