// A table's caption in the body field (ADR 0021, ADR 0030): how a structured table the field can
// hold becomes a caption and a table as remark's tree has them, and how the two are written back
// in the format's one fixed shape. The editor itself is the acceptance suite's.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { captionedTable, hasCaption, structuredTable } from '../src/cms/body/table-caption.js';
import { checkBody } from '../src/format/body.js';
import { handsFor } from '../src/cms/body/check.js';
import { reader } from '../src/intake/reader.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/structured-table/${name}.md`, import.meta.url), 'utf8').replace(/\n$/, '');
const text = (value) => ({ type: 'text', value });
const cell = (...children) => ({ type: 'tableCell', children });
const row = (...cells) => ({ type: 'tableRow', children: cells });
const hands = handsFor(reader, { elements: ['paragraph', 'table'] });

const PLAIN = '<table>\n<caption>What to bring</caption>\n<thead>\n<tr><th>Item</th></tr>\n</thead>\n<tbody>\n<tr><td>Tent</td></tr>\n</tbody>\n</table>';

describe('a structured table the field holds', () => {
  test('is its caption and a table of one header row and the rows below it', () => {
    assert.deepEqual(captionedTable(PLAIN), [
      { type: 'tableCaption', children: [text('What to bring')] },
      { type: 'table', align: [null], children: [row(cell(text('Item'))), row(cell(text('Tent')))] },
    ]);
  });

  test('keeps each column\'s alignment', () => {
    const html = '<table>\n<caption>Prices</caption>\n<thead>\n<tr><th>Item</th><th style="text-align: right">Price</th><th style="text-align: center">Note</th><th style="text-align: left">Shop</th></tr>\n</thead>\n<tbody>\n<tr><td>Tent</td><td style="text-align: right">120</td><td style="text-align: center">Light</td><td style="text-align: left">Ours</td></tr>\n</tbody>\n</table>';
    assert.deepEqual(captionedTable(html)[1].align, [null, 'right', 'center', 'left']);
    assert.equal(structuredTable(...captionedTable(html)), html);
  });

  test('reads the formats a caption and a cell take, and their escapes', () => {
    const [caption] = captionedTable(fixture('caption-formats'));
    assert.deepEqual(caption.children, [
      text('What to '),
      { type: 'strong', children: [text('bring')] },
      text(' for '),
      { type: 'emphasis', children: [text('two')] },
      text(': '),
      { type: 'link', url: 'https://example.com/list?a=1&b=2', title: null, target: null, rel: null, children: [text('the list')] },
      text(', 4\u00a0m'),
      { type: 'superscript', children: [text('2')] },
      text(' and H'),
      { type: 'subscript', children: [text('2')] },
      text('O'),
    ]);
    const [, table] = captionedTable(fixture('cell-code-and-strikethrough'));
    assert.deepEqual(table.children[1].children, [
      cell({ type: 'inlineCode', value: 'a < b & c' }),
      cell({ type: 'delete', children: [text('old')] }, text(' new, '), { type: 'strong', children: [{ type: 'delete', children: [text('gone')] }] }),
    ]);
  });

  test('of every fixture it holds, is written back to the byte', () => {
    for (const name of ['caption', 'caption-formats', 'caption-without-class', 'cell-code-and-strikethrough']) {
      const html = fixture(name);
      assert.equal(structuredTable(...captionedTable(html)), html, name);
    }
    const colons = readFileSync(new URL('./fixtures/colons/in-a-structured-table.md', import.meta.url), 'utf8').replace(/\n$/, '');
    assert.equal(structuredTable(...captionedTable(colons)), colons);
  });

  test('reads a link with `target` and `rel` in the order the format gives them, and writes it back to the byte', () => {
    const html = fixture('caption-link-in-a-new-tab');
    const read = captionedTable(html);
    assert.deepEqual(read[0].children, [{ type: 'link', url: 'https://example.com/list', title: null, target: '_blank', rel: 'noreferrer noopener', children: [text('The list')] }]);
    assert.equal(structuredTable(...read), html);
    const inCell = PLAIN.replace('<td>Tent</td>', '<td><a href="/tents/?a=1&amp;b=2" rel="sponsored">Tent</a></td>');
    assert.deepEqual(captionedTable(inCell)[1].children[1].children[0].children[0], { type: 'link', url: '/tents/?a=1&b=2', title: null, target: null, rel: 'sponsored', children: [text('Tent')] });
    assert.equal(structuredTable(...captionedTable(inCell)), inCell);
  });

  test('is none with a footer section, a merged cell, no caption or no row below its header', () => {
    for (const name of ['footer-section', 'merged-rows', 'merged-columns', 'merged-both-ways', 'aligned-and-merged', 'header-and-footer-only', 'header-row-and-caption', 'cell-whitespace', 'cell-escapes']) {
      assert.equal(captionedTable(fixture(name)), null, name);
    }
  });

  test('is none where writing it back would change a byte, which then stays source', () => {
    for (const html of [
      PLAIN.replace('Tent', 'Tent &gt; tarp'),
      PLAIN.replace('Tent', '<b>Tent</b>'),
      PLAIN.replace('Tent', 'Tent<!-- -->'),
      PLAIN.replace('\n<tbody>', '\n\n<tbody>'),
      PLAIN.replace('<td>Tent</td>', '<td style="text-align: right">Tent</td>'),
      PLAIN.replace('<td>Tent</td>', '<td>Tent</td><td>Two</td>'),
      PLAIN.replace('What to bring', '<a target="_blank" href="https://example.com/">What to bring</a>'),
      PLAIN.replace('What to bring', '<a href="https://example.com/" rel="nofollow" target="_blank">What to bring</a>'),
      PLAIN.replace('What to bring', '<a href="https://example.com/" title="x">What to bring</a>'),
      PLAIN.replace('What to bring', '<a href="https://example.com/&#x41;">What to bring</a>'),
      PLAIN.replace('<table>', '<table class="x">'),
      `${PLAIN}\n`,
    ]) assert.equal(captionedTable(html), null, html);
  });
});

describe('a caption and its table, written', () => {
  const table = { type: 'table', align: [null, 'right'], children: [row(cell(text('Item')), cell(text('Price'))), row(cell(text('Tent & <pegs>')), cell(text('120')))] };

  test('are the structured form, with `&` and `<` escaped in text and `&` and `"` in an address', () => {
    const caption = { type: 'tableCaption', children: [text('A < B & '), { type: 'link', url: 'https://example.com/?a=1&b="2"', title: null, children: [{ type: 'strong', children: [text('C')] }] }] };
    const written = structuredTable(caption, table);
    assert.equal(written, '<table>\n<caption>A &lt; B &amp; <a href="https://example.com/?a=1&amp;b=&quot;2&quot;"><strong>C</strong></a></caption>\n<thead>\n<tr><th>Item</th><th style="text-align: right">Price</th></tr>\n</thead>\n<tbody>\n<tr><td>Tent &amp; &lt;pegs></td><td style="text-align: right">120</td></tr>\n</tbody>\n</table>');
    const { body, problems } = checkBody(written, hands);
    assert.deepEqual(problems, []);
    assert.equal(body, written, 'the intake writes it as it stands');
  });

  test('write each mark the format gives a cell, and an internal link', () => {
    const caption = { type: 'tableCaption', children: [{ type: 'link', url: 'konzilo:abc123', title: null, children: [text('See')] }] };
    const marked = { type: 'table', align: [null], children: [row(cell(text('X'))), row(cell(
      { type: 'emphasis', children: [text('a')] },
      { type: 'delete', children: [text('b')] },
      { type: 'superscript', children: [text('c')] },
      { type: 'subscript', children: [text('d')] },
      { type: 'inlineCode', value: 'e < f' },
    ))] };
    assert.equal(structuredTable(caption, marked), '<table>\n<caption><a href="konzilo:abc123">See</a></caption>\n<thead>\n<tr><th>X</th></tr>\n</thead>\n<tbody>\n<tr><td><em>a</em><del>b</del><sup>c</sup><sub>d</sub><code>e &lt; f</code></td></tr>\n</tbody>\n</table>');
  });

  test('write a link with `target` or `rel` as its raw tag, as the field writes such a link anywhere', () => {
    const caption = { type: 'tableCaption', children: [{ type: 'konziloRawLink', url: 'https://example.com/?a="1"&b=2', target: '_blank', rel: 'nofollow ugc', children: [text('Prices')] }] };
    const one = { type: 'table', align: [null], children: [row(cell(text('X'))), row(cell({ type: 'konziloRawLink', url: '/x/', target: null, rel: 'sponsored', children: [text('Y')] }))] };
    const written = structuredTable(caption, one);
    assert.equal(written, '<table>\n<caption><a href="https://example.com/?a=&quot;1&quot;&amp;b=2" target="_blank" rel="nofollow ugc">Prices</a></caption>\n<thead>\n<tr><th>X</th></tr>\n</thead>\n<tbody>\n<tr><td><a href="/x/" rel="sponsored">Y</a></td></tr>\n</tbody>\n</table>');
    const { body, problems } = checkBody(written, hands);
    assert.deepEqual(problems, []);
    assert.equal(body, written, 'the intake writes it as it stands');
  });

  test('are none where the table holds what the structured form cannot', () => {
    const caption = { type: 'tableCaption', children: [text('A caption')] };
    const withFormula = { type: 'table', align: [null], children: [row(cell(text('X'))), row(cell({ type: 'konziloFormula', value: 'x' }))] };
    assert.equal(structuredTable(caption, withFormula), null);
    const titled = { type: 'tableCaption', children: [{ type: 'link', url: '/a/', title: 'A title', children: [text('a')] }] };
    assert.equal(structuredTable(titled, table), null);
  });

  test('have a caption only where it holds more than spaces', () => {
    assert.equal(hasCaption({ type: 'tableCaption', children: [] }), false);
    assert.equal(hasCaption({ type: 'tableCaption', children: [text('   ')] }), false);
    assert.equal(hasCaption({ type: 'tableCaption', children: [{ type: 'strong', children: [text(' ')] }] }), false);
    assert.equal(hasCaption({ type: 'tableCaption', children: [text(' ')] }), true);
    assert.equal(hasCaption({ type: 'tableCaption', children: [text('x')] }), true);
    assert.equal(hasCaption({ type: 'tableCaption', children: [{ type: 'inlineCode', value: 'x' }] }), true);
  });
});
