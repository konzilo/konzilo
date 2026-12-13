// A mark of one kind taken out of a block's text as the content format writes it, which keeps
// its words: what the act `unmark` does in the structure field (ADR 0065).

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { unmarked } from '../src/cms/structure/unmark.js';

describe('a mark taken out of a text', () => {
  test('takes bold out and keeps its words, every run of it', () => {
    assert.equal(unmarked('Some **bold** words and **more**.', 'strong'), 'Some bold words and more.');
    assert.equal(unmarked('Plural <strong>"quote"</strong>s look odd.', 'strong'), 'Plural "quote"s look odd.');
  });

  test('takes italic out, written with either marker', () => {
    assert.equal(unmarked('Some _italic_ and un*believ*able words.', 'em'), 'Some italic and unbelievable words.');
    assert.equal(unmarked('An <em>odd</em> one.', 'em'), 'An odd one.');
  });

  test('leaves every other mark as it is written', () => {
    assert.equal(unmarked('Some **bold**, _italic_ and ~~old~~.', 'strong'), 'Some bold, _italic_ and ~~old~~.');
    assert.equal(unmarked('Some **bold**, _italic_ and ~~old~~.', 'em'), 'Some **bold**, italic and ~~old~~.');
    assert.equal(unmarked('Some **bold**, _italic_ and ~~old~~.', 's'), 'Some **bold**, _italic_ and old.');
  });

  test('takes one of two marks round the same words out, and one within another', () => {
    assert.equal(unmarked('***Both***', 'strong'), '*Both*');
    assert.equal(unmarked('***Both***', 'em'), '**Both**');
    assert.equal(unmarked('**Bold with _italic_ in it**', 'em'), '**Bold with italic in it**');
    assert.equal(unmarked('**Bold with _italic_ in it**', 'strong'), 'Bold with _italic_ in it');
  });

  test('takes strikethrough, superscript and subscript out', () => {
    assert.equal(unmarked('The <del>old</del> and ~~older~~ price.', 's'), 'The old and older price.');
    assert.equal(unmarked('H<sub>2</sub>O and E = mc<sup>2</sup>.', 'sub'), 'H2O and E = mc<sup>2</sup>.');
    assert.equal(unmarked('H<sub>2</sub>O and E = mc<sup>2</sup>.', 'sup'), 'H<sub>2</sub>O and E = mc2.');
  });

  test('takes a link out and keeps its text, whichever way its address is written', () => {
    assert.equal(unmarked('Read [the guide](https://example.com/guide) and see [Lund](<https://example.com/wiki/Lund_(city)>).', 'a'), 'Read the guide and see Lund.');
    assert.equal(unmarked('Read <a href="https://example.com/guide" target="_blank" rel="noopener">the **guide**</a> first.', 'a'), 'Read the **guide** first.');
    assert.equal(unmarked('See [a_b](/pages/a_b_c/) and [the (old) one](/pages/old_(one)/).', 'a'), 'See a_b and the (old) one.');
  });

  test('keeps an image, a link\'s too, and a footnote\'s mark', () => {
    assert.equal(unmarked('![A lantern](/media/a.webp) and a note[^1].', 'a'), '![A lantern](/media/a.webp) and a note[^1].');
    assert.equal(unmarked('[![The guild](/media/b.webp)](/guild/)', 'a'), '![The guild](/media/b.webp)');
  });

  test('takes inline code out, its words then written so that they are read as typed', () => {
    assert.equal(unmarked('Run `npm test` first.', 'code'), 'Run npm test first.');
    assert.equal(unmarked('The shell runs `` echo `date` `` first.', 'code'), 'The shell runs echo \\`date\\` first.');
    assert.equal(unmarked('Then `2*3*4` and `snake_case` and `_x_`.', 'code'), 'Then 2\\*3\\*4 and snake_case and \\_x\\_.');
  });

  test('reads nothing in inline code, in an address or behind a backslash as a mark', () => {
    assert.equal(unmarked('The `**bold**` of **Markdown**.', 'strong'), 'The `**bold**` of Markdown.');
    assert.equal(unmarked('2\\*3\\*4 and \\_emphasis\\_ and snake_case and _this_.', 'em'), '2\\*3\\*4 and \\_emphasis\\_ and snake_case and this.');
    assert.equal(unmarked('[The _page_](/pages/_draft_/)', 'em'), '[The page](/pages/_draft_/)');
  });

  test('gives a text that holds no such mark as it is, and one of no kind it knows too', () => {
    assert.equal(unmarked('Plain words, 2 * 3 and a_b.', 'strong'), 'Plain words, 2 * 3 and a_b.');
    assert.equal(unmarked('Plain words, 2 * 3 and a_b.', 'em'), 'Plain words, 2 * 3 and a_b.');
    assert.equal(unmarked('Some **bold**.', 'br'), 'Some **bold**.');
  });
});
