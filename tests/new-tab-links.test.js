// Every link the editor's own code makes to open a new tab says so, in words a screen reader reads
// and nobody sees (WCAG G201), as `newTabLink()` gives them: the *Publishing* page's link to a live
// post's page and the link beside the slug in the article parts, drawn here on a React of a few
// lines, and any other such link, which the editor's code may make only by `newTabLink()`. A link
// an editor writes in a body opens a new tab by the editor's own choice, which the format's rules
// name and not the editor's code, and is not held here. The *Mail* and *Users* pages' link to the
// local mailbox is drawn in mail-view.test.js and users-view.test.js.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { publishingPage } from '../src/cms/publishing/view.js';
import { aReact, find, textOf } from './lib/react.js';

// The article parts' fields bring their style sheet, which the editor's build takes and Node
// cannot: here it is nothing.
registerHooks({
  load: (url, context, next) => (url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context)),
});
const { registerParts } = await import('../src/cms/parts/register.js');
const { SLUG_WIDGET } = await import('../src/cms/parts/widgets.js');

const SITE = 'https://www.example.com';
const LANGUAGES = [['en', 'Show the page', 'Show the page ↗', '(opens in a new tab)'], ['sv', 'Visa sidan', 'Visa sidan ↗', '(öppnas i en ny flik)']];

const waits = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
afterEach(() => {
  Object.assign(globalThis, waits);
  delete globalThis.fetch;
  delete globalThis.__SVELTIA_CMS_REACT__;
});

// The link `words`, then `note`, unseen, in a new tab of its own.
function assertSaysNewTab(link, href, words, note, language) {
  assert.deepEqual([link.props.href, link.props.target, link.props.rel], [href, '_blank', 'noopener'], language);
  assert.equal(textOf(link), `${words} ${note}`, language);
  const [unseen] = find(link, (element) => element.type === 'span');
  assert.equal(textOf(unseen), note, language);
  assert.equal(unseen.props.style?.position, 'absolute', `${language}: the note is unseen`);
  assert.equal(unseen.props.style.clip, 'rect(0 0 0 0)', language);
}

test('the Publishing page\'s link to a live post\'s page says it opens a new tab', async () => {
  const status = { posts: [{ file: 'articles/a-post.md', title: 'A post', status: 'live', address: '/articles/a-post/' }], others: { refusals: [], warnings: [] } };
  for (const [language, words, , note] of LANGUAGES) {
    useInterfaceLanguage(language);
    const { react, draw } = aReact();
    globalThis.__SVELTIA_CMS_REACT__ = react;
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => status });
    // The page asks again in a while, which a drawing once has no while for.
    Object.assign(globalThis, { setTimeout: () => null, clearTimeout: () => {} });
    const tree = await draw(publishingPage({ site: SITE, collectionOf: (folder) => folder, credential: () => 'token anna' }));
    const links = find(tree, (element) => element.type === 'a' && element.props.target);
    assert.equal(links.length, 1, language);
    assertSaysNewTab(links[0], `${SITE}/articles/a-post/`, words, note, language);
  }
});

test('the link beside the slug to the post\'s page says it opens a new tab, and keeps its look', async () => {
  for (const [language, , words, note] of LANGUAGES) {
    useInterfaceLanguage(language);
    const { react, draw } = aReact();
    globalThis.__SVELTIA_CMS_REACT__ = react;
    const widgets = {};
    registerParts({ registerFieldType: (name, widget) => { widgets[name] = widget; } }, { site_url: SITE });
    const field = { get: (key) => ({ label: 'Slug', address: '/articles/{slug}/' })[key] };
    const entry = { get: (key) => ({ slug: 'a-post', collection: 'articles', data: { title: 'A post', slug: 'a-post' } })[key] };
    const Slug = widgets[SLUG_WIDGET];
    const tree = await draw(() => react.createElement(Slug, { value: 'a-post', onChange: () => {}, field, forID: 'slug', entry }));
    const links = find(tree, (element) => element.type === 'a');
    assert.equal(links.length, 1, language);
    assertSaysNewTab(links[0], `${SITE}/articles/a-post/`, words, note, language);
    assert.equal(links[0].props.className, 'konzilo-part-button', language);
  }
});

// A link opens a new tab by `target="_blank"`, or a script by `window.open()`: in the editor's own
// code only `newTabLink()` may do either, which says so.
test('the editor\'s own code opens a new tab only by newTabLink(), which says so', () => {
  const editorCode = fileURLToPath(new URL('../src/cms/', import.meta.url));
  const opening = [];
  for (const file of readdirSync(editorCode, { recursive: true }).filter((one) => one.endsWith('.js'))) {
    readFileSync(`${editorCode}${file}`, 'utf8').split('\n').forEach((line, at) => {
      if (/_blank|window\.open\(/.test(line)) opening.push(`${file}:${at + 1}`);
    });
  }
  const own = readFileSync(`${editorCode}admin-page.js`, 'utf8').split('\n').findIndex((line) => line.startsWith('export const newTabLink'));
  assert.deepEqual(opening, [`admin-page.js:${own + 1}`]);
});
