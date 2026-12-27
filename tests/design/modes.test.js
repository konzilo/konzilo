// Which of a design's two modes a Surface has its colours from: the nearest mode's round it, or its own, whatever the page
// has, while its colour scheme, which the browser draws form controls and scrollbars by, is light or dark as the Surface
// itself is. Against the default design's own values, in Chromium.
import test from 'node:test';
import assert from 'node:assert/strict';
import { designStyles } from '../../src/design/draw.js';
import { testDesign } from '../lib/design.js';
import { openBrowser } from './lib/engines.js';

const DESIGN = testDesign();
// Which are dark, or light, in both modes, and which are as the mode is.
const SCHEMES = { page: null, raised: null, tint: null, brand: 'dark', inverse: 'dark', accent: 'dark' };
const rgb = (hex) => `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(', ')})`;

test('a Surface takes its colours from the nearest mode, and its colour scheme from itself', { timeout: 60_000 }, async () => {
  const kinds = Object.keys(SCHEMES);
  const browser = await openBrowser('chromium');
  try {
    const tab = await browser.newPage();
    for (const [mode, other] of [['light', 'dark'], ['dark', 'light']]) {
      const surface = (kind, at, attributes = '') => `<div data-konzilo-surface="${kind}" data-at="${kind} ${at}" ${attributes}><i style="color: var(--kz-text-muted)">Words</i></div>`;
      await tab.setContent(`<!doctype html><html lang="en" data-konzilo-mode="${mode}"><head><style>${designStyles(DESIGN)}</style></head><body data-konzilo-surface="page">${kinds.map((kind) => `
        ${surface(kind, 'plain')}
        <div data-konzilo-mode="${other}">${surface(kind, 'nested')}</div>
        ${surface(kind, 'own', `data-konzilo-mode="${other}"`)}`).join('')}</body></html>`);
      const found = await tab.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-at]')].map((node) => {
        const style = getComputedStyle(node);
        return [node.dataset.at, { background: style.backgroundColor, text: style.color, muted: getComputedStyle(node.firstElementChild).color, scheme: style.colorScheme }];
      })));
      for (const kind of kinds) for (const [at, nearest] of [['plain', mode], ['nested', other], ['own', other]]) {
        const value = (role) => rgb(DESIGN.values[`--kz-${kind}-${role}-${nearest}`]);
        assert.deepEqual(found[`${kind} ${at}`], { background: value('background'), text: value('text'), muted: value('text-muted'), scheme: SCHEMES[kind] ?? nearest }, `a page in ${mode} mode, ${kind}, ${at}`);
      }
    }
  } finally {
    await browser.close();
  }
});
