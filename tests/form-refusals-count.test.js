// The count of the open form's refusals beside Save (ADR 0097), in a page under jsdom, and how it
// leads to each refused block in turn: a button that says how many refusals the page has, gone at
// none, whose press asks the field that holds the next refusal's block to show it.

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, test } from 'node:test';

import { lineStart } from '../src/cms/form-refusals/caret.js';
import { refusalsCount } from '../src/cms/form-refusals/count.js';
import { bodiesIn } from '../src/cms/form-refusals/draft.js';
import { blockAfter, leader, refusedBlocks } from '../src/cms/form-refusals/lead.js';
import { LEAD_EVENT } from '../src/cms/form-refusals/list.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

const WORDS = { one: '1 problem on the page', many: (n) => `${n} problems on the page`, next: 'Show the next problem' };
const refusal = (locale, path, line) => ({ locale, field: null, block: { path, name: 'section' }, line, reason: 'A section holds a heading.' });

describe('the count beside Save', () => {
  const page = (count) => {
    const { window } = new JSDOM('<!doctype html><body><div id="bar"></div></body>');
    const state = { count, led: 0 };
    const element = refusalsCount(window.document, { count: () => state.count, words: WORDS, lead: () => {
      state.led += 1;
    } });
    window.document.getElementById('bar').append(element);
    return { window, element, state, button: element.querySelector('button') };
  };

  test('says how many refusals the page has, in a button named by those words, beside an icon', () => {
    const { element, button, state } = page(4);
    assert.equal(button.hidden, false);
    assert.equal(button.type, 'button');
    assert.equal(button.textContent.replace('warning', '').trim(), '4 problems on the page');
    assert.equal(button.querySelector('.konzilo-icon[aria-hidden="true"]').textContent, 'warning');
    assert.equal(button.title, 'Show the next problem');
    state.count = 1;
    element.follow();
    assert.equal(button.textContent.replace('warning', '').trim(), '1 problem on the page');
  });

  test('is gone at none, and stays a place whose changes a screen reader is told of', () => {
    const { element, button, state } = page(0);
    assert.equal(element.getAttribute('role'), 'status');
    assert.equal(element.hidden, false);
    assert.equal(button.hidden, true);
    assert.equal(button.textContent.replace('warning', '').trim(), '');
    state.count = 2;
    element.follow();
    assert.equal(button.hidden, false);
    state.count = 0;
    element.follow();
    assert.equal(button.hidden, true);
  });

  test('leads on when pressed', () => {
    const { button, state } = page(2);
    button.click();
    button.click();
    assert.equal(state.led, 2);
  });
});

describe('leading to each refused block in turn', () => {
  const LIST = [refusal('en-GB', '2', 3), refusal('en-GB', '2', 3), refusal('en-GB', '4.1', 9), refusal('sv-SE', '1', 1)];

  test('takes each block once, with every refusal that stands on it, in the list\'s order', () => {
    assert.deepEqual(refusedBlocks(LIST).map(({ locale, path, line, refusals }) => [locale, path, line, refusals.length]), [['en-GB', '2', 3, 2], ['en-GB', '4.1', 9, 1], ['sv-SE', '1', 1, 1]]);
  });

  test('goes from a block to the next, after the last to the first, and from one that is gone to the next down the page', () => {
    const blocks = refusedBlocks(LIST);
    assert.equal(blockAfter(blocks, blocks[0]), blocks[1]);
    assert.equal(blockAfter(blocks, blocks[2]), blocks[0]);
    assert.equal(blockAfter(blocks, { locale: 'en-GB', path: '3', line: 5 }), blocks[1], 'the block last shown has been put right');
    assert.equal(blockAfter(blocks, { locale: 'en-GB', path: '9', line: 20 }), blocks[2], 'none further down its page: the next language\'s');
    assert.equal(blockAfter(blocks, { locale: 'sv-SE', path: '9', line: 20 }), blocks[0]);
  });

  // A field as one hears the count: it shows the blocks of its own language, and says so.
  const fields = (...locales) => {
    const target = new EventTarget();
    const asked = [];
    target.addEventListener(LEAD_EVENT, (event) => {
      asked.push(event.detail);
      if (locales.includes(event.detail.locale)) event.preventDefault();
    });
    return { target, asked };
  };

  test('asks the field to show the next refusal\'s block at each press, by its path as the page and the fields count it, from 0, and its line', () => {
    const { target, asked } = fields('en-GB', 'sv-SE');
    const lead = leader({ refusals: () => LIST, target, fieldOf: () => null });
    lead();
    lead();
    lead();
    lead();
    assert.deepEqual(asked.map(({ locale, path, line }) => [locale, path, line]), [['en-GB', '1', 3], ['en-GB', '3.0', 9], ['sv-SE', '0', 1], ['en-GB', '1', 3]]);
    assert.deepEqual(Object.keys(asked[0]), ['refusal', 'locale', 'path', 'line']);
    assert.equal(asked[0].refusal, LIST[0]);
    assert.equal(asked[0].refusal.block.path, '2', 'the refusal\'s own path counts from 1');
  });

  test('asks by no path for a refusal that stands on no block of the page\'s, as a footnote\'s text', () => {
    const { target, asked } = fields(null);
    leader({ refusals: () => [refusal(null, 'footnote a', 7)], target, fieldOf: () => null })();
    assert.deepEqual(asked.map(({ path, line }) => [path, line]), [[null, 7]]);
  });

  test('passes a language no form shows, and does nothing where no block can be shown', () => {
    const { target, asked } = fields('sv-SE');
    const lead = leader({ refusals: () => LIST, target, fieldOf: () => null });
    assert.equal(lead().locale, 'sv-SE');
    assert.equal(lead().locale, 'sv-SE');
    assert.deepEqual(asked.map(({ locale }) => locale), ['en-GB', 'en-GB', 'sv-SE', 'en-GB', 'en-GB', 'sv-SE']);
    assert.equal(leader({ refusals: () => LIST, target: new EventTarget(), fieldOf: () => null })(), null);
    assert.equal(leader({ refusals: () => [], target, fieldOf: () => null })(), null);
  });

  test('brings a field Sveltia has not drawn yet into sight, and asks again once it is there', () => {
    const target = new EventTarget();
    const done = [];
    let drawn = false;
    target.addEventListener(LEAD_EVENT, (event) => {
      done.push('asked');
      if (drawn) event.preventDefault();
    });
    const waits = [];
    const lead = leader({ refusals: () => LIST, target, fieldOf: (locale) => (locale === 'en-GB' ? { scrollIntoView: () => done.push('scrolled') } : null), later: (work) => waits.push(work) });
    assert.equal(lead().path, '2');
    assert.deepEqual(done, ['asked', 'scrolled']);
    waits.shift()();
    assert.deepEqual(done, ['asked', 'scrolled', 'asked']);
    drawn = true;
    waits.shift()();
    assert.deepEqual(done, ['asked', 'scrolled', 'asked', 'asked']);
    assert.equal(waits.length, 0, 'shown, so it asks no more');
  });
});

// Sveltia's draft of a form holds each language's values flat by key path, and which languages
// are on for the post.
test('the bodies a draft holds are those of each language that is on, a site in one language\'s by no language', () => {
  assert.deepEqual(bodiesIn({ currentLocales: { 'en-GB': true, 'sv-SE': true, 'de-DE': false }, currentValues: { 'en-GB': { title: 'A', body: 'English' }, 'sv-SE': { title: 'B', body: 'Svenska' }, 'de-DE': { body: 'Deutsch' } } }), [{ locale: 'en-GB', body: 'English' }, { locale: 'sv-SE', body: 'Svenska' }]);
  assert.deepEqual(bodiesIn({ currentLocales: { _default: true }, currentValues: { _default: { title: 'A', body: 'Text' } } }), [{ locale: null, body: 'Text' }]);
  assert.deepEqual(bodiesIn({ currentLocales: { _default: true }, currentValues: { _default: { title: 'A setting' } } }), [], 'a form with no body');
  assert.deepEqual(bodiesIn(null), []);
});

test('a line of a body shown as Markdown starts where a textarea counts it', () => {
  const text = 'One\n\n:::section\nÅäö\n:::';
  assert.equal(lineStart(text, 1), 0);
  assert.equal(lineStart(text, 3), 5);
  assert.equal(text.slice(lineStart(text, 4)), 'Åäö\n:::');
  assert.equal(lineStart(text, 9), text.length - 3, 'a line past the end is the last');
});
