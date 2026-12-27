// The waits of test/helpers/settle.js fail by their own deadline, saying what they waited for, rather than by the test's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { settle } from './lib/settle.js';

test('settle finds a still page at rest, and fails within its deadline, saying what still moved, in a tab that draws no frames', { skip: !existsSync(chromium.executablePath()) && 'no Chromium', timeout: 30000 }, async () => {
  const browser = await chromium.launch();
  try {
    const tab = await browser.newPage();
    // A tab that draws no frames, as a hidden one or a WebKit whose display is off: no animation frame comes.
    await tab.setContent('<!doctype html><p>Still.</p>');
    await settle(tab);
    await tab.evaluate(() => { window.requestAnimationFrame = () => 0; });
    const started = Date.now();
    await assert.rejects(settle(tab, { within: 2000 }), /the page did not come to rest in 2 s: \{"place":"[^"]*","running":\[\]\}/);
    assert.ok(Date.now() - started < 10000, `it failed after ${Date.now() - started} ms`);
  } finally {
    await browser.close();
  }
});
