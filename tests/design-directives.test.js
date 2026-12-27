// What Konzilo works out before it writes a component's markup, with no browser: how a section's
// blocks fall into its parts, which questions an accordion holds, how a marker is written, whose
// address a link leads to, what a following menu loads, and the picture that is drawn in one colour. How the markup is drawn is
// read by the browsers in tests/design/.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { allQuestions } from '../src/format/questions.js';
import { serviceOf } from '../src/design/directives/actions.js';
import { contactOf } from '../src/design/directives/cards.js';
import { icons } from '../src/design/directives/icon-set.js';
import { iconHtml } from '../src/design/directives/icons.js';
import { panelParts } from '../src/design/directives/panels.js';
import { designPage } from '../src/design/render/context.js';
import { narrowestVersion, oneColor } from '../src/design/render/one-color.js';
import { markerAttributes } from '../src/format/konzilo-components/markers.js';
import { DECK_LINE, sectionParts } from '../src/format/konzilo-components/section.js';
import { render } from './lib/astro-component.js';
import { testDesign, treeOf } from './lib/design.js';

const blocks = (...kinds) => kinds.map((kind) => (typeof kind === 'string' ? { kind, text: kind === 'paragraph' ? 'A short paragraph.' : undefined } : kind));

test('sectionParts groups media, head, deck and body by where they stand and what they are', () => {
  assert.deepEqual(sectionParts(blocks('picture', 'picture', 'eyebrow', 'heading', 'paragraph', 'actions', 'other')),
    { media: [0, 1], head: [2, 3, 4, 5], deck: 4, body: [6], deckLong: false });
  // Nothing but paragraphs after the heading: no deck.
  assert.deepEqual(sectionParts(blocks('heading', 'paragraph', 'paragraph')), { media: [], head: [0], deck: null, body: [1, 2], deckLong: false });
  assert.deepEqual(sectionParts(blocks('heading', 'paragraph')).deck, null);
  // A form or a choice among the section's blocks: no deck.
  assert.deepEqual(sectionParts(blocks('heading', 'paragraph', 'form')), { media: [], head: [0], deck: null, body: [1, 2], deckLong: false });
  assert.equal(sectionParts(blocks('heading', 'paragraph', 'other', 'choice')).deck, null);
  // Actions right after the heading join the head; after something else they stand in the body.
  assert.deepEqual(sectionParts(blocks('heading', 'actions', 'paragraph', 'form')).head, [0, 1]);
  assert.deepEqual(sectionParts(blocks('heading', 'paragraph', 'actions', 'form')).body, [1, 2, 3]);
  // Eyebrows not followed by a heading are labels in the body, and there is no head.
  assert.deepEqual(sectionParts(blocks('eyebrow', 'paragraph', 'heading')), { media: [], head: [], deck: null, body: [0, 1, 2], deckLong: false });
  assert.deepEqual(sectionParts(blocks('paragraph', 'picture')), { media: [], head: [], deck: null, body: [0, 1], deckLong: false });
  assert.deepEqual(sectionParts([]), { media: [], head: [], deck: null, body: [], deckLong: false });
});

test('a deck is long when its text, its white space collapsed, passes DECK_LINE', () => {
  assert.equal(DECK_LINE, 70);
  const deck = (text) => sectionParts([{ kind: 'heading' }, { kind: 'paragraph', text }, { kind: 'other' }]).deckLong;
  assert.equal(deck('a'.repeat(70)), false);
  assert.equal(deck('a'.repeat(71)), true);
  assert.equal(deck(`  ${'word '.repeat(13)}word\n\n   `), false);
  assert.equal(deck(`${'word  \n '.repeat(14)}word`), true);
});

test('iconHtml writes what Icon writes', async () => {
  for (const name of Object.keys(icons)) {
    assert.equal(iconHtml(name), (await render('components/Icon', { name })).trim(), name);
    assert.equal(iconHtml(name, 'kz-card-arrow'), (await render('components/Icon', { name, class: 'kz-card-arrow' })).trim(), name);
  }
  assert.throws(() => iconHtml('no-such-icon'), TypeError);
});

test('an accordion is of questions where every heading, trimmed, ends in a question mark', () => {
  assert.equal(allQuestions(['How long does it take?', ' Can I come along? ']), true);
  assert.equal(allQuestions(['Wie lange dauert es？', 'هل يمكنني المجيء؟']), true);
  assert.equal(allQuestions(['How long does it take?', 'Opening hours']), false);
  assert.equal(allQuestions([]), false);
  assert.equal(allQuestions(['Is it?!']), false);
});

test('a tab\'s panel is text and then components, both there, or it keeps its order', () => {
  const blocks = (...kinds) => kinds.map((kind) => ({ component: kind === 'c' }));
  assert.deepEqual(panelParts(blocks('t', 't', 'c')), { text: [0, 1], parts: [2] });
  assert.deepEqual(panelParts(blocks('t', 'c', 'c')), { text: [0], parts: [1, 2] });
  for (const kinds of [['t', 't'], ['c', 'c'], ['c', 't'], ['t', 'c', 't'], []]) assert.equal(panelParts(blocks(...kinds)), null, kinds.join(''));
});

test('markerAttributes reads a sign for bullets and a numbering for a numbered level', () => {
  assert.deepEqual(markerAttributes('v', 1, false), { 'data-konzilo-sign': 'check' });
  assert.deepEqual(markerAttributes('✓', 1, false), { 'data-konzilo-sign': 'check' });
  assert.deepEqual(markerAttributes('x', 1, false), { 'data-konzilo-sign': 'cross' });
  assert.deepEqual(markerAttributes('✗', 1, false), { 'data-konzilo-sign': 'cross' });
  const numbering = { 1: 'decimal', a: 'lower-latin', A: 'upper-latin', i: 'lower-roman', I: 'upper-roman', α: 'lower-greek', aa: 'double-latin' };
  for (const [value, name] of Object.entries(numbering)) {
    assert.deepEqual(markerAttributes(value, 1, true), { 'data-konzilo-numbering': name }, value);
    assert.deepEqual(markerAttributes(`${value}.`, 1, true), { 'data-konzilo-numbering': name, 'data-konzilo-punctuation': 'period' }, value);
    assert.deepEqual(markerAttributes(`${value})`, 1, true), { 'data-konzilo-numbering': name, 'data-konzilo-punctuation': 'parenthesis' }, value);
    assert.deepEqual(markerAttributes(`(${value})`, 1, true), { 'data-konzilo-numbering': name, 'data-konzilo-punctuation': 'brackets' }, value);
  }
});

test('markerAttributes gives a dotted value below the first level, the nearest level above of its kind, and nothing else', () => {
  // 1/1.1 numbers a third level 2.1.1.
  assert.deepEqual(markerAttributes('1/1.1', 1, true), { 'data-konzilo-numbering': 'decimal' });
  assert.deepEqual(markerAttributes('1/1.1', 2, true), { 'data-konzilo-numbering': 'decimal', 'data-konzilo-dotted': '' });
  assert.deepEqual(markerAttributes('1/1.1', 3, true), { 'data-konzilo-numbering': 'decimal', 'data-konzilo-dotted': '' });
  assert.deepEqual(markerAttributes('A/A.1)', 2, true), { 'data-konzilo-numbering': 'decimal', 'data-konzilo-punctuation': 'parenthesis', 'data-konzilo-dotted': '' });
  assert.deepEqual(markerAttributes('1.a', 2, true), { 'data-konzilo-numbering': 'lower-latin', 'data-konzilo-dotted': '' }, 'a level below the first takes the first, dot and all');
  assert.deepEqual(markerAttributes('1.a', 1, true), { 'data-konzilo-numbering': 'lower-latin' }, 'no dot on the first level');
  assert.deepEqual(markerAttributes('1./a)', 1, true), { 'data-konzilo-numbering': 'decimal', 'data-konzilo-punctuation': 'period' });
  assert.deepEqual(markerAttributes('1./a)', 2, true), { 'data-konzilo-numbering': 'lower-latin', 'data-konzilo-punctuation': 'parenthesis' });
  assert.deepEqual(markerAttributes('1./a)', 3, true), { 'data-konzilo-numbering': 'lower-latin', 'data-konzilo-punctuation': 'parenthesis' });
  // A level of the other kind passes over a value above for the nearest of its own.
  assert.deepEqual(markerAttributes('v/1', 3, false), { 'data-konzilo-sign': 'check' });
  assert.deepEqual(markerAttributes('v/1', 3, true), { 'data-konzilo-numbering': 'decimal' });
  // A value of the other kind on the level itself gives it none; an empty value takes the one above.
  assert.deepEqual(markerAttributes('1', 1, false), {});
  assert.deepEqual(markerAttributes('v', 1, true), {});
  assert.deepEqual(markerAttributes('1/v', 2, true), {});
  assert.deepEqual(markerAttributes('1//', 3, true), { 'data-konzilo-numbering': 'decimal' });
  assert.deepEqual(markerAttributes(' 1 / a ', 2, true), { 'data-konzilo-numbering': 'lower-latin' });
  for (const nothing of [undefined, '', 'z', 'b.', '1.b', '((1))']) assert.deepEqual(markerAttributes(nothing, 1, true), {}, String(nothing));
});

test('serviceOf knows each service by its host and the host\'s subdomains, and nothing else', () => {
  const known = {
    'https://www.linkedin.com/company/example': ['linkedin', 'linkedin'],
    'https://linkedin.com/in/someone': ['linkedin', 'linkedin'],
    'https://m.facebook.com/example': ['facebook', 'facebook'],
    'https://www.instagram.com/example/': ['instagram', 'instagram'],
    'https://www.youtube.com/@example': ['youtube', 'youtube'],
    'https://youtu.be/abc': ['youtube', 'youtube'],
    'https://x.com/example': ['x', 'brand-x'],
    'http://twitter.com/example': ['x', 'brand-x'],
    'https://WWW.LinkedIn.COM./x': ['linkedin', 'linkedin'],
  };
  for (const [href, [service, icon]] of Object.entries(known)) assert.deepEqual(serviceOf(href), { service, icon }, href);
  for (const href of ['https://notlinkedin.com/', 'https://linkedin.com.example.net/', 'https://example.com/x.com', 'mailto:someone@x.com', '/linkedin', '', undefined, 'not a link'])
    assert.equal(serviceOf(href), null, String(href));
  for (const [, icon] of Object.values(known)) {
    assert.ok(Object.hasOwn(icons, icon), icon);
    assert.match(iconHtml(icon), /^<svg class="kz-icon" viewBox="0 0 24 24"/);
  }
  assert.notEqual(icons['brand-x'], icons.x, 'the close mark stays as it is');
});

test('the list stylesheets read only the design: no colour, image or typeface of their own', async () => {
  for (const name of ['markers', 'description-list', 'value-list', 'logos', 'actions']) {
    const css = (await readFile(new URL(`../src/design/css/${name}.css`, import.meta.url), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(|url\(|font-family:(?!\s*var\()/i, name);
  }
  const index = await readFile(new URL('../src/design/css/index.css', import.meta.url), 'utf8');
  for (const name of ['markers', 'description-list', 'value-list', 'logos', 'actions']) assert.match(index, new RegExp(`@import "\\./${name}\\.css";`));
});

test('contactOf finds a number or an address that is the text of its own link', () => {
  assert.equal(contactOf('tel:+442079460000', '+44 20 7946 0000'), 'phone');
  assert.equal(contactOf('tel:+15550100', '(555) 0100'), 'phone');
  assert.equal(contactOf('TEL:112', '112'), 'phone');
  assert.equal(contactOf(' tel:08-123 45', '08–123 45'), 'phone', 'a dash and white space round the address');
  assert.equal(contactOf('mailto:office@example.com', 'office@example.com'), 'email');
  assert.equal(contactOf('MAILTO:office@example.com?subject=Hi', ' office@example.com '), 'email');
  for (const [href, text] of [
    ['tel:+442079460000', 'Call us'],
    ['tel:+442079460000', 'Call +44 20 7946 0000'],
    ['tel:12', '12'],
    ['mailto:office@example.com', 'Write to us'],
    ['mailto:office@example.com', 'office at example.com'],
    ['https://example.com/', '+44 20 7946 0000'],
    ['https://example.com/', 'office@example.com'],
    ['/contact', 'office@example.com'],
    [undefined, '112'],
    ['tel:112', undefined],
  ]) assert.equal(contactOf(href, text), null, `${href} ${text}`);
});

test('narrowestVersion takes the narrowest version a srcset names, or the src where it names none', () => {
  assert.equal(narrowestVersion('/a.webp', '/a-720.webp 720w, /a-360.webp 360w, /a-1600.webp 1600w'), '/a-360.webp');
  assert.equal(narrowestVersion('/a.webp', ' /a,b-509.webp 509w ,/a-1018.webp 1018w'), '/a,b-509.webp');
  assert.equal(narrowestVersion('/a.svg', undefined), '/a.svg');
  assert.equal(narrowestVersion('/a.webp', ''), '/a.webp');
  // A srcset by densities says nothing of widths, and the src stands.
  assert.equal(narrowestVersion('/a.webp', '/a-2x.webp 2x, /a-1x.webp 1x'), '/a.webp');
  // At least so wide, as a logo's mask asks: the narrowest that is, or the widest where none is.
  assert.equal(narrowestVersion('/a.webp', '/a-720.webp 720w, /a-360.webp 360w, /a-1600.webp 1600w', 576), '/a-720.webp');
  assert.equal(narrowestVersion('/a.webp', '/a-720.webp 720w, /a-360.webp 360w', 720), '/a-720.webp');
  assert.equal(narrowestVersion('/a.webp', '/a-509.webp 509w, /a-360.webp 360w', 576), '/a-509.webp');
  assert.equal(narrowestVersion('/a.svg', undefined, 576), '/a.svg');
});

test('oneColor names the picture as the mask\'s source, beside the classes and the style it is given', () => {
  assert.deepEqual(oneColor('/media/mark.svg'), { class: 'kz-one-color', style: '--kz-one-color-shape: url("/media/mark.svg")' });
  assert.deepEqual(oneColor('/_astro/mark.H4sh_400w.webp', { class: 'kz-card-symbol', style: 'inline-size: 4rem' }),
    { class: 'kz-card-symbol kz-one-color', style: 'inline-size: 4rem; --kz-one-color-shape: url("/_astro/mark.H4sh_400w.webp")' });
  // An address with a quotation mark, a backslash or a line break stays one string in CSS.
  assert.equal(oneColor('/media/a"b\\c\nd.svg').style, '--kz-one-color-shape: url("/media/a\\"b\\\\c\\a d.svg")');
  // An address relative to the page is left as it is, drawn as its file: a browser reads one in a custom property from
  // the folder of the stylesheet that uses it. The core writes every address from the site's root.
  assert.deepEqual(oneColor('media/mark.svg', { class: 'kz-card-symbol' }), { class: 'kz-card-symbol' });
  assert.deepEqual(oneColor('../media/mark.svg'), {});
  assert.equal(oneColor('https://cdn.example/mark.svg').class, 'kz-one-color');
  assert.equal(oneColor('data:image/svg+xml,%3Csvg%3E').class, 'kz-one-color');
  assert.equal(oneColor('//cdn.example/mark.svg').class, 'kz-one-color');
  // Without a picture there is nothing to draw, and the attributes stay as they were.
  assert.deepEqual(oneColor(undefined, { class: 'kz-card-symbol' }), { class: 'kz-card-symbol' });
  assert.deepEqual(oneColor('', { class: 'kz-card-symbol' }), { class: 'kz-card-symbol' });
});

test('no class, custom property, file or export of the design is spelt colour, as CSS spells it color', async () => {
  const root = new URL('../src/design/', import.meta.url);
  const files = readdirSync(root, { recursive: true }).map(String);
  assert.deepEqual(files.filter((file) => /colour/i.test(file)), [], 'file names');
  const names = files.filter((file) => /\.(css|js)$/.test(file)).flatMap((file) =>
    [...readFileSync(new URL(file, root), 'utf8').matchAll(/(?:--|\.|\b)kz-[\w-]*colour[\w-]*|^export (?:async )?(?:const|function) \w*colour\w*/gim)].map(([name]) => `${file}: ${name}`));
  assert.deepEqual(names, [], 'classes, custom properties and exports');
});

// The loader every following menu ends with, word for word, so its text is the same on every page of a build, as the
// content security policy needs; the test's components give the polyfill's address as Vite would.
const LOADER = '<script data-konzilo-polyfill="scroll-markers">(function(){const src = "/_astro/scroll-markers-polyfill.js";\nif (!CSS.supports(\'scroll-target-group: auto\')) import(src).catch(() => {});})();</script>';

test('each component that draws a following menu ends it with the polyfill\'s loader, and nothing else writes one', async () => {
  const loaders = (html) => html.split('data-konzilo-polyfill').length - 1;
  const endsWithLoader = (html) => html.replace(/>\s+</g, '><').includes(`</ol>${LOADER}</nav>`);
  const locals = {};
  designPage({ locals }, { design: testDesign(), title: 'Planning a garden' });
  const { content, attributes } = treeOf(':::toc\n\nIn depth\n\n### Soil\n\nWords.\n\n### Water\n\nWords.\n\n:::');
  const toc = await render('directives/Toc', { content, ...attributes }, undefined, { locals });
  assert.ok(endsWithLoader(toc), toc);
  assert.equal(loaders(toc), 1);
  const article = (html, props = {}, slots = {}) => render('page-parts/ArticleBody', props, { default: html, ...slots }, { locals });
  const body = '<p>The lede.</p><h2 id="soil">Soil</h2><p>Words.</p><h2 id="water">Water</h2><p>Words.</p>';
  const whole = await article(body);
  assert.ok(endsWithLoader(whole), whole);
  assert.equal(loaders(whole), 1);
  // No following menu, no loader: none asked for, an Aside of the type's own, or fewer than two stops.
  assert.equal(loaders(await article(body, { menu: false })), 0);
  assert.equal(loaders(await article(body, {}, { aside: '<aside class="kz-aside-block">Facts</aside>' })), 0);
  assert.equal(loaders(await article('<h2 id="soil">Soil</h2>')), 0);
});

// What Temml's MathML relies on, in its own stylesheet for STIX Two Math (dist/Temml-STIX2.css): every class
// it styles, but its equation numbers, which the design does not draw, and none of its font rules.
const TEMML_CLASSES = `mathscr tml-prime menclose tml-cancelto tml-right tml-left tml-shift-left tml-jot tml-small tml-vec ff-narrow
  ff-nudge-left ff-squash tml-sml-pad tml-med-pad tml-lrg-pad wbk-acc wbk-sml wbk-sml-acc wbk-sml-vec wbk-med wbk-med-acc
  wbk-med-vec wbk-lrg wbk-lrg-acc wbk-lrg-vec chr-sml chr-sml-vec chr-med chr-med-vec chr-lrg chr-lrg-vec tml-overline
  tml-underline tml-cancel upstrike downstrike sout tml-xcancel longdiv-top longdiv-arc phasor-bottom phasor-angle tml-fbox
  circle-pad textcircle actuarial tml-tilde-2 tml-tilde-3 tml-tilde-4 tml-hat-1 tml-hat-2 tml-hat-3 tml-hat-4`.split(/\s+/);

test('core.css holds Temml\'s rules for each class its MathML may hold, without its font rules or its equation numbers', () => {
  const core = readFileSync(new URL('../src/design/css/core.css', import.meta.url), 'utf8');
  for (const name of TEMML_CLASSES) assert.match(core, new RegExp(`\\.${name}(?![\\w-])`), name);
  assert.doesNotMatch(core, /@font-face|font-family: STIX2|tml-eqn|tmlEqnNo/);
  assert.deepEqual([...core.matchAll(/font-family:\s*([^;}]+)/g)].map(([, family]) => family.trim()).filter((family) => /math/i.test(family)), ['"STIX Two Math", math']);
});
