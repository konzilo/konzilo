// What stands where the label of tabs, of cards that lead on and of a list of logos is written: a line of text
// first is the label, and every other block there is drawn as what it is, between the label and the row of tabs, the
// cards or the logos. The check has no reason for any of it. How it stands on the page is held by
// tests/design/body-intro.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { a, h, image, item, leaf, list, p, quote } from './lib/body-model.js';
import { renderMarkdown } from './lib/design.js';
import { check } from '../src/format/konzilo-components/checks.js';

const md = String.raw;
// A body's Markdown drawn as a page draws it, without the line break a body ends with.
const page = (markdown, options = {}) => renderMarkdown(markdown, options).trim();
// The HTML from a component's start to where its row of tabs, its cards or its logos begin.
const before = (html, row) => html.slice(0, html.indexOf(row));
const CARDS = '<ul class="kz-card-grid kz-cards"';
const LOGOS = '<ul class="kz-logos-list"';

test('tabs whose intro is a list draw the list as a list above the row of tabs, with no label and no name taken from one', () => {
  const html = page(md`:::tabs

- A list in the label
- Second

## One

Text one.

:::`);
  assert.equal(html, [
    '<div class="kz-tabs">',
    '<div class="kz-tabs-intro"><ul>\n<li>A list in the label</li>\n<li>Second</li>\n</ul></div>',
    '<details class="kz-tabs-item" name="tabs-1" open><summary class="kz-tabs-tab">One</summary><div class="kz-tabs-panel"><p>Text one.</p></div></details>',
    '</div>',
  ].join(''));
});

// A navigation landmark takes a name (APG, Landmark Regions), and these cards take theirs from their label.
// With no line of text to take it from, the landmark is named by the page's context's word, in the site's language, as
// a table of contents with no label is by `contents`.
test('cards that lead on whose intro is a quotation draw it as a quotation above the cards, with no label, and are named by the site\'s word', () => {
  const markdown = md`:::cards{type="navigation"}

> A quote in the label

### [A page](/a/)

:::`;
  assert.equal(before(page(markdown), CARDS), '<nav class="kz-cards-nav" aria-label="See also"><div class="kz-cards-intro"><blockquote>\n<p>A quote in the label</p>\n</blockquote></div>');
  assert.match(page(markdown, { language: 'sv' }), /^<nav class="kz-cards-nav" aria-label="Se även"><div class="kz-cards-intro">/);
  // A label names them, and the word stands nowhere.
  assert.doesNotMatch(page(':::cards{type="navigation"}\n\nWhere next\n\n> A quotation\n\n### [A page](/a/)\n\n:::'), /aria-label=/);
});

test('a list of logos whose intro is a heading draws it as a heading of its level above the logos, with no label', () => {
  const html = page(md`:::list{type="logos"}

### Trusted by

- ![A name](/media/a.svg)

:::`);
  assert.equal(before(html, LOGOS), '<div class="kz-logos"><div class="kz-logos-intro"><h3 id="trusted-by">Trusted by</h3></div>');
  assert.match(html, /<ul class="kz-logos-list" role="list"><li>/, 'the list takes no name from a label');
});

// One body for each of the three, its intro written in place of `INTRO`, and where its row begins.
const THREE = {
  tabs: { markdown: ':::tabs\n\nINTRO\n\n## One\n\nText one.\n\n:::', row: '<details class="kz-tabs-item"' },
  cards: { markdown: ':::cards{type="navigation"}\n\nINTRO\n\n### [A page](/a/)\n\n:::', row: CARDS },
  logos: { markdown: ':::list{type="logos"}\n\nINTRO\n\n- ![A name](/media/a.svg)\n\n:::', row: LOGOS },
};
// What each draws before its row for an intro, its label named `<name>-1` where it has one.
const drawn = (name, intro, options) => before(page(THREE[name].markdown.replace('INTRO', intro), options), THREE[name].row);
// Each one's start tag, named by its label or not, and its label.
const START = {
  tabs: (named) => (named ? '<div class="kz-tabs" role="group" aria-labelledby="tabs-1">' : '<div class="kz-tabs">'),
  cards: (named) => (named ? '<nav class="kz-cards-nav" aria-labelledby="navigation-1">' : '<nav class="kz-cards-nav">'),
  logos: () => '<div class="kz-logos">',
};
const LABEL = {
  tabs: (words) => `<div class="kz-tabs-label" id="tabs-1"><p data-konzilo-type="label">${words}</p></div>`,
  cards: (words) => `<div class="kz-cards-label" id="navigation-1"><p data-konzilo-type="label">${words}</p></div>`,
  logos: (words) => `<p class="kz-logos-label" id="logos-1" data-konzilo-type="label">${words}</p>`,
};
const INTRO = { tabs: 'kz-tabs-intro', cards: 'kz-cards-intro', logos: 'kz-logos-intro' };

// A styled list draws the first Markdown list it holds, so a list written before a list of logos is that list, and no
// intro of one holds a list: a quotation stands there in its place.
test('a paragraph and then a list, or a quotation over logos, are the label, naming the component, and the block as what it is under it', () => {
  for (const name of ['tabs', 'cards']) {
    assert.equal(drawn(name, 'Our plans\n\n- First\n- Second'),
      `${START[name](true)}${LABEL[name]('Our plans')}<div class="${INTRO[name]}"><ul>\n<li>First</li>\n<li>Second</li>\n</ul></div>`, name);
  }
  assert.equal(drawn('logos', 'Our plans\n\n> Words.'), `${START.logos()}${LABEL.logos('Our plans')}<div class="kz-logos-intro"><blockquote>\n<p>Words.</p>\n</blockquote></div>`);
  assert.match(page(THREE.logos.markdown.replace('INTRO', 'Our plans\n\n> Words.')), /<ul class="kz-logos-list" role="list" aria-labelledby="logos-1">/, 'the logos are named by the label');
});

test('in each of the three, two paragraphs are the label and a paragraph', () => {
  for (const name of Object.keys(THREE)) {
    assert.equal(drawn(name, 'Our plans\n\nEach has its own *page*.'),
      `${START[name](true)}${LABEL[name]('Our plans')}<div class="${INTRO[name]}"><p>Each has its own <em>page</em>.</p></div>`, name);
  }
});

// An eyebrow right before a card's heading is that card's own (content-format.md), so one that is a label has a
// block after it.
test('in each of the three, an eyebrow or small print first is the label, with its marks', () => {
  for (const name of Object.keys(THREE)) {
    assert.equal(drawn(name, '::eyebrow[Our **plans**]\n\nMore words.'),
      `${START[name](true)}${LABEL[name]('Our <strong>plans</strong>')}<div class="${INTRO[name]}"><p>More words.</p></div>`, `${name}: an eyebrow`);
    assert.equal(drawn(name, '::small[Our [plans](/plans/)]'), `${START[name](true)}${LABEL[name]('Our <a href="/plans/">plans</a>')}`, `${name}: small print`);
  }
  assert.equal(drawn('tabs', '::eyebrow[Our plans]'), `${START.tabs(true)}${LABEL.tabs('Our plans')}`, 'an eyebrow alone over tabs');
});

test('an intro of one paragraph is the label alone, and no intro draws nothing, in each of the three, in the live preview too', () => {
  const arrow = '<svg class="kz-icon kz-card-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true" focusable="false"><path d="M5 12h14" />\n  <path d="m12 5 7 7-7 7" /></svg>';
  const tab = '<details class="kz-tabs-item" name="tabs-1" open><summary class="kz-tabs-tab">One</summary><div class="kz-tabs-panel"><p>Text one.</p></div></details></div>';
  const card = `<ul class="kz-card-grid kz-cards" role="list"><li><article class="kz-card" data-konzilo-variant="link" data-konzilo-surface="raised"><h3 class="kz-card-heading" data-konzilo-type="heading-5" id="a-page"><a class="kz-card-link" href="/a/">A page</a></h3><p class="kz-card-text" data-konzilo-type="small">Its text.</p>${arrow}</article></li></ul></nav>`;
  const logo = '<li><span class="kz-logo kz-one-color" style="--kz-one-color-shape: url(&quot;/media/a.svg&quot;)"><img src="/media/a.svg" alt="A name"></span></li></ul></div>';
  const cases = [
    [':::tabs\n\nOur **plans**\n\n## One\n\nText one.\n\n:::', `<div class="kz-tabs" role="group" aria-labelledby="tabs-1"><div class="kz-tabs-label" id="tabs-1"><p data-konzilo-type="label">Our <strong>plans</strong></p></div>${tab}`],
    [':::tabs\n\n## One\n\nText one.\n\n:::', `<div class="kz-tabs">${tab}`],
    [':::cards{type="navigation"}\n\nWhere [next](/next/)\n\n### [A page](/a/)\n\nIts text.\n\n:::', `<nav class="kz-cards-nav" aria-labelledby="navigation-1"><div class="kz-cards-label" id="navigation-1"><p data-konzilo-type="label">Where <a href="/next/">next</a></p></div>${card}`],
    [':::cards{type="navigation"}\n\n### [A page](/a/)\n\nIts text.\n\n:::', `<nav class="kz-cards-nav">${card}`],
    [':::list{type="logos"}\n\nTrusted *by*\n\n- ![A name](/media/a.svg)\n\n:::', `<div class="kz-logos"><p class="kz-logos-label" id="logos-1" data-konzilo-type="label">Trusted <em>by</em></p><ul class="kz-logos-list" role="list" aria-labelledby="logos-1">${logo}`],
    [':::list{type="logos"}\n\n- ![A name](/media/a.svg)\n\n:::', `<div class="kz-logos"><ul class="kz-logos-list" role="list">${logo}`],
  ];
  for (const [markdown, html] of cases) assert.equal(page(markdown), html, markdown);
  assert.equal(page(cases[0][0], { preview: true }), '<div data-konzilo-block="0" class="kz-tabs" role="group" aria-labelledby="tabs-1"><div class="kz-tabs-label" id="tabs-1"><p data-konzilo-type="label" data-konzilo-block="0.0">Our <strong>plans</strong></p></div><details class="kz-tabs-item" name="tabs-1" open><summary class="kz-tabs-tab" data-konzilo-block="0.1">One</summary><div class="kz-tabs-panel"><p data-konzilo-block="0.2">Text one.</p></div></details></div>');
  assert.equal(before(page(cases[2][0], { preview: true }), CARDS), '<nav data-konzilo-block="0" class="kz-cards-nav" aria-labelledby="navigation-1"><div class="kz-cards-label" id="navigation-1"><p data-konzilo-type="label" data-konzilo-block="0.0">Where <a href="/next/">next</a></p></div>');
  assert.equal(before(page(cases[4][0], { preview: true }), LOGOS), '<div data-konzilo-block="0" class="kz-logos"><p class="kz-logos-label" id="logos-1" data-konzilo-type="label" data-konzilo-block="0.0">Trusted <em>by</em></p>');
});

test('in the live preview each element drawn for a block of the intro keeps the block\'s mark, and none carries two', () => {
  const unmarked = (html) => html.replace(/ data-konzilo-block="[^"]*"/g, '');
  for (const name of Object.keys(THREE)) {
    const intro = name === 'logos' ? 'Our plans\n\n### A heading\n\n> Words.' : 'Our plans\n\nMore words.\n\n- First\n- Second';
    const markdown = THREE[name].markdown.replace('INTRO', intro);
    const preview = page(markdown, { preview: true });
    assert.equal(unmarked(preview), page(markdown), name);
    const inside = before(preview, THREE[name].row);
    const marks = [...inside.matchAll(/<(p|ul|h3|blockquote)\b[^>]*? data-konzilo-block="(0\.\d)"/g)].map((match) => `${match[1]} ${match[2]}`);
    assert.deepEqual(marks, name === 'logos' ? ['p 0.0', 'h3 0.1', 'blockquote 0.2'] : ['p 0.0', 'p 0.1', 'ul 0.2'], name);
    assert.doesNotMatch(preview, /data-konzilo-block="[^"]*"[^>]*data-konzilo-block=/, name);
  }
});

// A block the core draws, a component, a post list, a form and a picture standing alone, is taken through its block's
// slot, as an item's block is: the stand-ins of the core's own rendering, and the picture with its lightbox.
test('a block of the intro that the core draws is taken through its slot, in each of the three', () => {
  for (const name of Object.keys(THREE)) {
    const warnings = [];
    const html = drawn(name, 'Our plans\n\n![A bed](/media/bed.webp)\n\n::form{name="contact"}\n\n::post-list{type="article" presentation="cards"}\n\n::site-note[A note of the site\'s own]', { warn: (message) => warnings.push(message) });
    assert.deepEqual(warnings, [], name);
    // Its lightbox is the core's own (src/astro/lightbox.js).
    assert.equal(html.replace(/<button class="kz-lightbox-open"[^>]*>/, '<button>').replace(/<dialog class="kz-modal kz-lightbox"[^]*?<\/dialog>/, '<dialog>'), [
      `${START[name](true)}${LABEL[name]('Our plans')}<div class="${INTRO[name]}">`,
      '<figure><button><img src="/media/bed.webp" alt="A bed"></button></figure><dialog>',
      '<form class="kz-form" data-name="contact"></form><div class="test-post-list" data-presentation="cards"></div><p class="test-own" data-component="site-note">A note of the site\'s own</p></div>',
    ].join(''), name);
  }
  // A picture standing alone first is a picture, and no label.
  assert.match(drawn('tabs', '![A bed](/media/bed.webp)'), /^<div class="kz-tabs"><div class="kz-tabs-intro"><figure><button [^>]*><img src="\/media\/bed\.webp" alt="A bed"><\/button><\/figure><dialog /);
});

// Only a list of logos can hold a heading where its label is written, since tabs and cards begin an item at each. An
// eyebrow first there is the label, as any line of text first is, and names the list; the heading
// after it is drawn as a heading, under the label. An eyebrow further down, right before a heading, is the heading's
// own, in a heading group, as in every part.
test('an eyebrow first over logos is the label also where a heading follows it, which is drawn as a heading under it', () => {
  const NAMED = /<ul class="kz-logos-list" role="list" aria-labelledby="logos-1">/;
  const headed = THREE.logos.markdown.replace('INTRO', '::eyebrow[Our customers]\n\n### Trusted by');
  assert.equal(before(page(headed), LOGOS), `<div class="kz-logos">${LABEL.logos('Our customers')}<div class="kz-logos-intro"><h3 id="trusted-by">Trusted by</h3></div>`);
  assert.match(page(headed), NAMED, 'the logos are named by the eyebrow');
  assert.equal(drawn('logos', '::eyebrow[Our customers]\n\nMore words.\n\n### Trusted by'),
    `<div class="kz-logos">${LABEL.logos('Our customers')}<div class="kz-logos-intro"><p>More words.</p><h3 id="trusted-by">Trusted by</h3></div>`);
  // Small print first is the label over a heading too.
  assert.equal(drawn('logos', '::small[Our customers]\n\n### Trusted by'), `<div class="kz-logos">${LABEL.logos('Our customers')}<div class="kz-logos-intro"><h3 id="trusted-by">Trusted by</h3></div>`);
  // Of two eyebrows before a heading the first is the label and the second the heading's own.
  assert.equal(drawn('logos', '::eyebrow[Our customers]\n\n::eyebrow[Since 2011]\n\n### Trusted by'),
    `<div class="kz-logos">${LABEL.logos('Our customers')}<div class="kz-logos-intro"><hgroup class="kz-heading-group"><p class="kz-heading-group-eyebrow" data-konzilo-type="label">Since 2011</p><h3 class="kz-heading-group-heading" id="trusted-by">Trusted by</h3></hgroup></div>`);
  // An eyebrow after the first block, right before a heading, is the heading's own.
  assert.equal(drawn('logos', 'Trusted by\n\n::eyebrow[Our customers]\n\n### Those who plant'),
    `<div class="kz-logos">${LABEL.logos('Trusted by')}<div class="kz-logos-intro"><hgroup class="kz-heading-group"><p class="kz-heading-group-eyebrow" data-konzilo-type="label">Our customers</p><h3 class="kz-heading-group-heading" id="those-who-plant">Those who plant</h3></hgroup></div>`);
  // In the live preview the label keeps the eyebrow's mark, and the heading its own.
  assert.equal(before(page(headed, { preview: true }), LOGOS), '<div data-konzilo-block="0" class="kz-logos"><p class="kz-logos-label" id="logos-1" data-konzilo-type="label" data-konzilo-block="0.0">Our customers</p><div class="kz-logos-intro"><h3 id="trusted-by" data-konzilo-block="0.1">Trusted by</h3></div>');
});

// A block element straight inside a paragraph, or a list item outside a list, is no valid HTML.
test('what is drawn for an intro is valid HTML: no block inside a paragraph and no list item outside a list', () => {
  const intros = ['- A list\n- Second', '> A quotation', '| A | table |\n|---|---|\n| one | two |', '```\ncode\n```', 'Words\n\n- A list', '1. First\n2. Second\n\nWords', '::small[Small print]\n\n> A quotation\n\n- A list'];
  for (const name of Object.keys(THREE)) for (const intro of intros) {
    const html = page(THREE[name].markdown.replace('INTRO', intro));
    assert.doesNotMatch(html, /<p\b[^>]*>(?:(?!<\/p>)[^])*<(?:p|ul|ol|li|blockquote|table|pre|h[1-6]|div)\b/, `${name}: ${intro}`);
    assert.doesNotMatch(html.replace(/<(ul|ol)\b[^]*?<\/\1>/g, ''), /<li\b/, `${name}: ${intro}`);
  }
});

test('the check has no reason for what stands where the label of the three is written', () => {
  const quotation = quote([p('A quotation')]);
  const intros = [
    [list(item('A list'), item('Second'))], [quotation], [image('A bed')], [p('Words'), list(item('A list'))], [p('Words'), p('More words')],
    [leaf('eyebrow', 'An eyebrow'), quotation], [leaf('small', 'Small print')], [quotation, p('Words'), image('A bed')],
  ];
  for (const intro of intros) {
    assert.deepEqual(check('tabs', {}, [...intro, h(2, 'One'), p('Text one.')]), []);
    assert.deepEqual(check('cards', { type: 'navigation' }, [...intro, h(3, a('/a/', 'A page'))]), []);
  }
  // A list written before the logos is the list that is drawn, so a list of logos' intro holds none.
  const logos = list(item(image('A name', '../media/a.svg')));
  for (const intro of [[h(3, 'Trusted by')], [quotation], [p('Words'), h(3, 'Trusted by'), p('More words')], [leaf('eyebrow', 'An eyebrow'), h(2, 'Trusted by')], [image('A bed')]]) {
    assert.deepEqual(check('list', { type: 'logos' }, [...intro, logos]), []);
  }
});
