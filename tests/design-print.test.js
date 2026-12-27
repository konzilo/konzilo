// Paper, in the stylesheets as they are written: what each part leaves out, keeps on one sheet or replaces there, and
// that nothing takes the sheet from the reader. How each engine prints it is held by tests/design/print.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { generate, parse as parseCss, walk } from 'css-tree';
import { designStyles } from '../src/design/draw.js';
import { PRINT_STYLE } from '../src/astro/link-notes.js';
import { testDesign } from './lib/design.js';

const FOLDER = new URL('../src/design/css/', import.meta.url);
const read = (name) => readFileSync(new URL(name, FOLDER), 'utf8');

// The rules of a stylesheet that apply on paper, each `{ selector, declarations }`, from its print blocks.
function printRules(css) {
  const rules = [];
  walk(parseCss(css), {
    visit: 'Rule',
    enter(node) {
      const media = this.atrule;
      if (!media || media.name !== 'media' || generate(media.prelude) !== 'print') return;
      const declarations = {};
      node.block.children.forEach((declaration) => { if (declaration.type === 'Declaration') declarations[declaration.property] = generate(declaration.value).trim() + (declaration.important ? ' !important' : ''); });
      rules.push({ selector: generate(node.prelude), declarations });
    },
  });
  return rules;
}

// Every stylesheet a site loads: the design's, whole, each file of it, and the core's own rule for a page's notes.
const STYLESHEETS = {
  whole: designStyles(testDesign()),
  ...Object.fromEntries(readdirSync(FOLDER).filter((name) => name.endsWith('.css')).map((name) => [name, read(name)])),
  notes: PRINT_STYLE,
};

test('no @page rule sets a margin box, a counter, a size or margins, so the reader\'s print dialog has the sheet', () => {
  for (const [name, css] of Object.entries(STYLESHEETS)) {
    walk(parseCss(css), { visit: 'Atrule', enter(node) { assert.notEqual(node.name, 'page', `${name}: ${generate(node)}`); } });
    assert.doesNotMatch(css, /counter\(\s*pages?\s*\)/, name);
  }
});

test('no Surface is forced onto paper: only a One-colour picture\'s fill and a formula\'s enclosure keep their background', () => {
  const forced = [];
  for (const [name, css] of Object.entries(STYLESHEETS)) {
    walk(parseCss(css), {
      visit: 'Declaration',
      enter(node) {
        if (!/print-color-adjust$/.test(node.property) || generate(node.value) !== 'exact') return;
        forced.push(`${name}: ${generate(this.rule.prelude)}`);
      },
    });
  }
  assert.ok(forced.every((rule) => !rule.includes('data-konzilo-surface')), forced.join('\n'));
  assert.ok(forced.length > 0 && forced.every((rule) => /\.kz-one-color|menclose/.test(rule)), forced.join('\n'));
});

// What each part's stylesheet does on paper: what it leaves out, what it keeps on one sheet, what it replaces.
const PRINT_RULES = {
  'base.css': ['h2'],
  'button.css': ['button:not(:has(img,picture,video))', 'button.kz-button:not(:has(img,picture,video))', '.kz-button', '.kz-actions .kz-action'],
  'callout.css': ['.kz-callout'],
  'card.css': ['.kz-card'],
  'content-loop.css': ['.kz-content-row', '.kz-pill'],
  'core.css': ['.kz-form-send', '.kz-link-note', '.kz-link-notes', '.kz-link-notes-heading', '.kz-link-notes-item', '.kz-link-notes-number', '.kz-pager', '.kz-printed-page', 'figure.kz-embed'],
  'fact-box.css': ['.kz-fact-box'],
  'figure.css': ['.kz-figure'],
  'footer.css': ['.kz-footer'],
  'header.css': ['.kz-header-control', '.kz-skip-link'],
  'key-figures.css': ['.kz-key-figures-item'],
  'page.css': ['.kz-page-main'],
  'reading-area.css': ['.kz-reading-area'],
  'search-panel.css': ['.kz-search-panel'],
  'table-of-contents.css': ['.kz-toc[data-konzilo-follow]'],
  'table.css': ['tr'],
  'timeline.css': ['.kz-timeline-item'],
  'video.css': ['.kz-video video'],
  'visitor-filters.css': ['.kz-visitor-filters'],
};

test('every part that leaves out, replaces or keeps together something on paper has its rule for print', () => {
  for (const [file, selectors] of Object.entries(PRINT_RULES)) {
    const printed = printRules(read(file)).map(({ selector }) => selector);
    for (const selector of selectors) assert.ok(printed.some((rule) => rule.includes(selector)), `${file} has a print rule for ${selector}`);
  }
  // The reset layer holds no part's rule on paper, and no !important that no site could undo.
  for (const { selector, declarations } of printRules(read('base.css'))) {
    assert.ok(!/button|\.kz-/.test(selector), `base.css: ${selector}`);
    assert.ok(Object.values(declarations).every((value) => !value.endsWith('!important')), `base.css: ${selector}`);
  }
});
