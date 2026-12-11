// The core's own icons in the editor, in Material Symbols, Sveltia's icon font: one rule gives each
// its look, by the class `konzilo-icon`, in a stylesheet the editor always loads, and each icon the
// core draws takes it, so that how the core's icons look is set in one place.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { liveLinkIn } from '../src/cms/preview/live-link.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const cms = fileURLToPath(new URL('../src/cms/', import.meta.url));

// Every rule of every stylesheet under src/cms, as { file, selector, body }.
const rules = () => readdirSync(cms, { recursive: true })
  .filter((name) => name.endsWith('.css'))
  .flatMap((file) => [...readFileSync(join(cms, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map(([, selector, body]) => ({ file, selector: selector.trim(), body })));

const iconRules = () => rules().filter(({ body }) => /font-feature-settings:\s*'liga'/.test(body) && /font-family:\s*'Material Symbols Outlined'/.test(body));

test('one rule in the editor\'s stylesheets gives an icon its Material Symbols look, by the core\'s own class', () => {
  const found = iconRules();
  assert.equal(found.length, 1, found.map(({ file, selector }) => `${file}: ${selector}`).join('\n'));
  const [rule] = found;
  assert.equal(rule.selector, '.konzilo-icon');
  assert.match(rule.body, /display:\s*inline-block/);
});

test('the rule stands in a stylesheet the editor always loads', () => {
  const [rule] = iconRules();
  const editor = readFileSync(join(cms, 'editor.js'), 'utf8');
  assert.ok(editor.includes(`import './${rule.file}';`), `editor.js imports ${rule.file}`);
});

test('the link to the live preview draws its icon by the core\'s own class', () => {
  const { window } = new JSDOM('<!doctype html><body></body>');
  const element = liveLinkIn(window.document, {
    link: () => ({ href: 'https://preview.example.test/', to: 'start', why: null }),
    words: { name: 'Live preview', post: '', start: '', unsaved: '', refused: '' },
    modified: () => false,
    ask: async () => true,
    keep: async () => {},
    go: () => {},
  });
  const icon = element.querySelector('a [aria-hidden="true"]');
  assert.equal(icon.className, 'konzilo-icon');
  assert.equal(icon.textContent, 'visibility');
});

test('a library entry\'s Download button draws its icon by the core\'s own class', async () => {
  const { window } = new JSDOM('<!doctype html><body></body>');
  globalThis.document = window.document;
  try {
    const { downloadButton } = await import('../src/cms/download.js');
    const button = downloadButton(window.document.body, { src: () => '', names: new Map(), status: {}, note: {} });
    const icon = button.querySelector('[aria-hidden="true"]');
    assert.equal(icon.className, 'konzilo-icon');
    assert.equal(icon.textContent, 'download');
  } finally {
    delete globalThis.document;
  }
});
