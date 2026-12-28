// The text of the HTML an incoming feed gives, without its format (ADR 0079), as an item's title is made
// of it, and its post where its HTML takes too much to read: read through once, whatever it holds.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { textOfHtml } from '../src/feeds/plain-text.js';
import { working } from './lib/worked.js';

describe('the text of HTML', () => {
  for (const [what, html, text] of [
    ['is without its tags and comments', '<p>The <b>whole</b> <!-- not this --> text.</p>', '\n\nThe whole text.\n\n'],
    ['has an empty line about each block, whether or not it is closed', '<h2>One</h2><p>two<p>three<ul><li>four</ul>', '\n\nOne\n\n\n\ntwo\n\nthree\n\n\n\nfour\n\n'],
    ['has a new line for a line break, and a space for a new line', 'one<br>two<br/>three\nfour', 'one\ntwo\nthree four'],
    ['has a space between a table\'s cells', '<tr><td>one</td><td>two</td></tr>', '\n\n one two \n\n'],
    ['has its character references read, by name, number and old number', 'a&nbsp;&amp;&eacute;&check;&#8217;&#x2019;&#146;&#0;&#xd800;&#99999999;', 'a &é✓’’’\ufffd\ufffd\ufffd'],
    ['has those read that HTML takes with no semicolon, and no other', 'AT&ampT &copy 2026 &b &nosuch;', 'AT&T © 2026 &b &nosuch;'],
    ['keeps what is no reference and no tag', 'AT&T; 1 < 2 & a <3', 'AT&T; 1 < 2 & a <3'],
    ['has nothing of scripts, styles, frames, forms\' choices and drawings', 'a<script>if (1<2) "</p>"</script>b<STYLE>p{}</STYLE >c<iframe>d</iframe>e<select><option>f</select>g<svg><title>h</title></svg>i', 'abcegi'],
    ['takes a sign within a quoted value for no end of a tag', '<a title="1 > 0" href=\'x>y\'>one</a>', 'one'],
    ['ends where a tag is cut short', 'one<a href="two', 'one'],
  ]) test(what, () => assert.equal(textOfHtml(html), text));

  // Each of these takes a parser, or a search that begins anew at every mark, time that grows by the square.
  test('is read through once, whatever is left open', () => {
    const many = 300_000;
    for (const [what, html] of Object.entries({
      'formats left open': `<p>${'<b id=1>'.repeat(many)}</p>${'<p>x</p>'.repeat(many)}`,
      'tags cut short': '<a '.repeat(many),
      'signs alone': '<'.repeat(many),
      'quotes left open': '<a b="'.repeat(many),
      'comments left open': '<!--'.repeat(many),
      'drawings left open': '<svg>x'.repeat(many),
      'scripts left open': '<script>x'.repeat(many),
      'references left open': '&a'.repeat(many),
      'references of names there are not': Array.from({ length: many }, (_, at) => `&a${at};`).join(''),
      'spaces': ' '.repeat(many * 5),
      'attributes': `<a ${'b '.repeat(many)}>`,
    })) {
      const worked = working();
      textOfHtml(html);
      assert.ok(worked() < 2000, `${what} took ${worked()} ms`);
    }
  });
});
