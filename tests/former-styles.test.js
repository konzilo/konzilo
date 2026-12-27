// What a site is told whose own stylesheets and templates hold a class or a custom property of
// Konzilo's by the name it had before each began with `kz-` (src/former-styles.js, ADR 0100): the file
// and the line, with the name it has now. It is a warning, since such a rule breaks no build, and a
// name that is the site's own is none of Konzilo's, however it begins.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { FORMER_STYLE_NAMES } from '../src/former-style-names.js';
import { formerStyles } from '../src/former-styles.js';
import { siteRefusal } from '../src/site-packages.js';

const CLOSING = /^A warning, which stops nothing: Konzilo's CSS classes and custom properties begin with kz-, so what the lines above name no longer reaches what Konzilo draws\. docs\/site-design\.md in Konzilo's repository lists the names it has\.$/;

let site;
beforeEach(() => {
  site = mkdtempSync(join(tmpdir(), `konzilo-former-styles-${process.pid}-`));
});
afterEach(() => rmSync(site, { recursive: true, force: true }));

const holds = (files) => {
  for (const [path, text] of Object.entries({ 'package.json': '{ "engines": { "konzilo": "0.45" } }', ...files })) {
    mkdirSync(dirname(join(site, path)), { recursive: true });
    writeFileSync(join(site, path), text);
  }
};
// The lines without the last, which is the same for every site that has any.
const told = () => {
  const lines = formerStyles(site);
  if (lines.length > 0) assert.match(lines.at(-1), CLOSING);
  return lines.slice(0, -1);
};

test('each former name in a stylesheet is told once for the file, by the lines it stands on, with the name it has now', () => {
  holds({
    'src/styles/site.css': ':root {\n  --konzilo-consent-accent: #168b83;\n}\n.konzilo-form,\nform.konzilo-form:focus-within {\n  color: var(--kn-text);\n}\n.kn-card .konzilo-form { margin: 0; }\n',
  });
  assert.deepEqual(told(), [
    'src/styles/site.css:2: warning: the custom property --konzilo-consent-accent is --kz-consent-accent now',
    'src/styles/site.css:4: warning: the class konzilo-form is kz-form now, here and on lines 5 and 8',
    'src/styles/site.css:6: warning: the custom property --kn-text is --kz-text now',
    'src/styles/site.css:8: warning: the class kn-card is kz-card now',
  ]);
  assert.equal(siteRefusal(site), null, 'a site is not refused for it');
});

test('a name on very many lines is told by ten of them and how many more there are, however long the file is', () => {
  const toldOf = (count) => {
    holds({ 'src/styles/site.css': '.konzilo-form { color: red; }\n'.repeat(count) });
    return told();
  };
  const NAMED = 'src/styles/site.css:1: warning: the class konzilo-form is kz-form now, here';
  assert.deepEqual(toldOf(10), [`${NAMED} and on lines 2, 3, 4, 5, 6, 7, 8, 9 and 10`]);
  assert.deepEqual(toldOf(11), [`${NAMED}, on lines 2, 3, 4, 5, 6, 7, 8, 9 and 10, and on 1 more`]);
  const from = performance.now();
  assert.deepEqual(toldOf(60_000), [`${NAMED}, on lines 2, 3, 4, 5, 6, 7, 8, 9 and 10, and on 59990 more`]);
  assert.ok(performance.now() - from < 5_000, 'the lines are counted once, going forward');
});

test('a template\'s classes are found wherever a template writes them, and so are its styles\' and its script\'s', () => {
  holds({
    'src/pages/index.astro': [
      '---',
      "const open = Astro.props.open ? 'konzilo-search' : '';",
      '---',
      '<section class="wide kn-section" style="--kn-accent: red">',
      "  <div class:list={['kn-card', { 'kn-featured': open, own: true }]}></div>",
      "  <p class={open ? 'kn-pill' : `kn-icon ${open}`}>Text of .5 and more</p>",
      '</section>',
      '<style>',
      '  section.konzilo-gallery { gap: 1rem; }',
      '</style>',
      '<script>',
      "  document.querySelector('.konzilo-lightbox-open')?.classList.add('konzilo-form-sent');",
      '</script>',
    ].join('\n'),
  });
  assert.deepEqual(told().map((line) => line.replace(/^src\/pages\/index\.astro:(\d+): warning: the (?:class|custom property) (\S+) is (\S+) now$/, '$1 $2 $3')), [
    '4 kn-section kz-section',
    '4 --kn-accent --kz-accent',
    '5 kn-card kz-card',
    '5 kn-featured kz-featured',
    '6 kn-pill kz-pill',
    '6 kn-icon kz-icon',
    '9 konzilo-gallery kz-gallery',
    '12 konzilo-lightbox-open kz-lightbox-open',
    '12 konzilo-form-sent kz-form-sent',
  ]);
});

// The names told of, each with its line, whatever is said of it.
const names = () => told().map((line) => line.replace(/^\S+?:(\d+): warning: the (?:class|custom property) (\S+) .*$/, '$1 $2'));

test('a class is found in a selector of the attribute, quoted or not', () => {
  holds({ 'src/one.css': '[class="kn-card"] {}\n[class~=kn-pill] {}\n[class*=\'konzilo-form\' i], [ class |= "kn-icon" ] {}\n[title="kn-card"], [class="kn-lantern"] {}\n' });
  assert.deepEqual(names(), ['1 kn-card', '2 kn-pill', '3 konzilo-form', '3 kn-icon']);
  holds({ 'src/one.css': '', 'src/one.astro': '<p class=kn-card>Text</p>\n<style>\n  [class~=kn-pill] { color: red; }\n</style>\n' });
  assert.deepEqual(names(), ['1 kn-card', '3 kn-pill']);
});

test('a class is found where a script gives it to what lists or sets classes', () => {
  holds({ 'src/one.js': [
    'const one = clsx("kn-pill", open && \'kn-card\');',
    'const two = classNames({ "kn-icon": open });',
    "const three = cx('kn-section');",
    "node.setAttribute('class', 'kn-featured');",
    "document.getElementsByClassName('konzilo-form');",
    "localStorage.setItem('konzilo-consent', 'kn-card');",
  ].join('\n') });
  assert.deepEqual(names(), ['1 kn-pill', '1 kn-card', '2 kn-icon', '3 kn-section', '4 kn-featured', '5 konzilo-form']);
});

test('a class is found after two slashes that begin no comment, in a template\'s text, its styles and an address', () => {
  holds({ 'src/one.astro': [
    '---',
    "const one = 1; // class='kn-card'",
    '---',
    '<p>One // two <b class="kn-pill">three</b></p>',
    '<div style="background: url(//cdn.example/a.png)" class="kn-section"></div>',
    '{items.map((item) => ( // class="kn-card"',
    '  // class="kn-card"',
    '  <p>{item}</p>',
    '))}',
    '<style>',
    '  .own { background: url(//cdn.example/a.png); } .kn-icon { color: red; }',
    '  /* .kn-card */',
    '</style>',
    '<script>',
    "  const two = `url(//cdn.example/a.png)`; node.className = 'kn-featured'; // .kn-card",
    '</script>',
    '<!-- <style> .kn-card {} </style> -->',
  ].join('\n') });
  assert.deepEqual(names(), ['4 kn-pill', '5 kn-section', '11 kn-icon', '15 kn-featured']);
});

test('a name of the site\'s own, a comment, and what is no class and no custom property are told of by nobody', () => {
  holds({
    'src/styles/site.css': [
      '/* .konzilo-form was here; --kn-text too. */',
      '.konzilo-forms-of-ours, .kn-lantern, .site-kn-card { --kn-lantern: 1px; }',
      '[data-konzilo-form], #konzilo-search, konzilo-consent { color: red; }',
      '.kz-form { color: var(--kz-text); }',
    ].join('\n'),
    'src/pages/index.astro': [
      '---',
      '// The class kn-card is Konzilo\'s: class="kn-card".',
      "import Form from '../konzilo-form/konzilo-form.astro';",
      '---',
      '<!-- <p class="kn-card"></p> -->',
      '<div id="konzilo-search" data-konzilo-form="kn-card" class="site-kn-card"><konzilo-consent></konzilo-consent></div>',
      '<a href="https://example.org/konzilo-form">konzilo-form</a>',
      "<script>localStorage.getItem('konzilo-consent');</script>",
    ].join('\n'),
    'content/articles/a.md': 'class="kn-card"',
    'node_modules/theirs/index.css': '.kn-card { color: red; }',
    'README.md': '.kn-card',
  });
  assert.deepEqual(formerStyles(site), []);
});

test('a name with another word now is told by it, and one nothing has any longer as gone', () => {
  holds({ 'src/one.css': '.kn-search-box {}\n.kn-table-scroll {}\n.kn-embed-stage {}\n.kn-embed-stage p { gap: var(--kn-space-4); }\n' });
  assert.deepEqual(told(), [
    'src/one.css:1: warning: the class kn-search-box is kz-search-panel now',
    'src/one.css:2: warning: the class kn-table-scroll is kz-table now',
    'src/one.css:3: warning: the class kn-embed-stage names nothing of Konzilo\'s now, here and on line 4',
    'src/one.css:4: warning: the custom property --kn-space-4 names nothing of Konzilo\'s now',
  ]);
});

// What a person is told to write is a name Konzilo has, and each it no longer has is told as gone.
test('each name it gives in place of another is one Konzilo\'s own files have', () => {
  const folder = fileURLToPath(new URL('../src/', import.meta.url));
  const has = new Set(readdirSync(folder, { recursive: true }).map(String).filter((name) => /\.(?:css|js|astro|json)$/.test(name) && !name.startsWith('former-'))
    .flatMap((name) => readFileSync(join(folder, name), 'utf8').match(/(?<![\w-])(?:--)?kz-[\w-]*\w/g) ?? []));
  // What a template writes with a kind in it, such as a form's field.
  const written = (name) => has.has(name) || has.has(name.replace(/-\w+$/, ''));
  const began = [...FORMER_STYLE_NAMES.keys()].map((former) => /^(?:--)?(?:konzilo|kn)-(?=\w)/.exec(former)?.[0]);
  assert.deepEqual(new Set(began), new Set(['konzilo-', 'kn-', '--konzilo-', '--kn-']));
  for (const [former, now] of FORMER_STYLE_NAMES) {
    if (now !== null) assert.ok(written(now) && now.startsWith('--') === former.startsWith('--'), `${former}: ${now}`);
  }
});
