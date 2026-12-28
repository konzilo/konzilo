// The HTML an incoming feed gives, read, for its items' texts. What stands deeper in it than a post's
// body may go (format/reading-limits.js) is there as its text alone, so that whoever walks the tree may
// do so by calling itself, whatever the feed holds. The tree itself may grow far past the HTML, by formats
// left open, so that it is made in a process of its own (read-apart.js).

import { parseFragment } from 'parse5';

import { DEEPEST } from '../format/reading-limits.js';

// The block and the text it becomes are levels of a body too.
const DEEPEST_READ = DEEPEST - 10;

// What holds no text to read.
const NO_TEXT = new Set(['script', 'style', 'template', 'noscript', 'iframe']);

// The text within a node, in its order, a space between two elements.
function textWithin(node) {
  const words = [];
  const left = [...node.childNodes].reverse();
  while (left.length > 0) {
    const one = left.pop();
    if (one.nodeName === '#text') words.push(one.value);
    else if (!NO_TEXT.has(one.nodeName)) {
      if (one.childNodes) words.push(' ');
      for (const child of (one.childNodes ?? []).toReversed()) left.push(child);
    }
  }
  return words.join('');
}

// The fragment `html` is, as parse5 gives it.
export function fragmentOf(html) {
  const fragment = parseFragment(html);
  let level = [fragment];
  for (let depth = 0; level.length > 0; depth += 1) {
    if (depth === DEEPEST_READ) for (const node of level) if (node.childNodes?.length > 0) node.childNodes = [{ nodeName: '#text', value: textWithin(node), parentNode: node }];
    level = level.flatMap((node) => node.childNodes ?? []);
  }
  return fragment;
}
