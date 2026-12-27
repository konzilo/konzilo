// The windows in which a reading area has two columns, as the design's stylesheet says them, against the same worked out
// by trying every window. That a browser switches there is held by tests/design/reading-area.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { designCss } from '../src/design/design-css.js';
import { READING_AREAS, readingDesign, windowsOf } from './design/lib/reading-areas.js';
import { render } from './lib/astro-component.js';

test('two columns start, and end where they do, exactly where the design leaves room for the text, the gap and the aside', () => {
  for (const [name, area] of Object.entries(READING_AREAS)) {
    const css = designCss(readingDesign(area));
    const found = [...css.matchAll(/@media screen and \(width >= ([\d.]+)rem\)(?: and \(width < ([\d.]+)rem\))? \{\n {2}:root \{ --kz-reading-columns: 2; \}\n\}/g)].map(([, from, to]) => ({ from: Number(from), to: to === undefined ? null : Number(to) }));
    const expected = windowsOf(area);
    assert.equal(expected.length, name === 'never' ? 0 : 1, name);
    assert.equal(expected[0]?.to !== null && expected.length > 0, name === 'bounded', name);
    assert.equal(found.length, expected.length, `${name}: ${JSON.stringify(found)} for ${JSON.stringify(expected)}`);
    assert.equal(css.split('--kz-reading-columns: 2').length - 1, expected.length, `${name}: and nowhere else`);
    found.forEach((window, i) => {
      assert.ok(Math.abs(window.from - expected[i].from) < 0.02, `${name}: from ${window.from} for ${expected[i].from}`);
      assert.ok(window.to === expected[i].to || Math.abs(window.to - expected[i].to) < 0.02, `${name}: to ${window.to} for ${expected[i].to}`);
    });
  }
});

test('a reading area writes no script and no count of columns, its flow first where its aside stacks after it', async () => {
  const html = await render('components/ReadingArea', { side: 'start', stack: 'after' }, { default: '<p>Words.</p>', aside: '<aside class="kz-aside-block"><p>Beside.</p></aside>' });
  assert.doesNotMatch(html, /<script|data-konzilo-columns/);
  assert.ok(html.indexOf('kz-reading-area-flow') < html.indexOf('kz-reading-area-aside'));
});
