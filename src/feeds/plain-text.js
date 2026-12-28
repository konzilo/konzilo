// The text of the HTML an incoming feed gives, without its format (ADR 0079). It is gone through once,
// from its beginning to its end, and no tree is made of it, so that it takes as long as it is long and
// gives no more than it holds, whatever is left open in it: a parser opens each format left open anew in
// every paragraph that follows, by which a few kilobytes become gigabytes.

import { parseFragment } from 'parse5';

// What stands in lines of its own, apart from what is before and after it.
const BLOCKS = new Set(['address', 'article', 'aside', 'blockquote', 'caption', 'center', 'dd', 'details', 'div', 'dl', 'dt', 'figcaption', 'figure', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'tr', 'ul']);
const BREAKS = { br: '\n', td: ' ', th: ' ' };
// What holds no text to read, with where it ends.
const NO_TEXT = new Map(['script', 'style', 'template', 'noscript', 'iframe', 'title', 'textarea', 'select', 'svg', 'math', 'object', 'canvas', 'video', 'audio'].map((name) => [name, new RegExp(`</${name}(?=[\\s/>])`, 'gi')]));

const REFERENCE = /&(?:#x([0-9a-f]+);?|#([0-9]+);?|([a-z][a-z0-9]{0,40});?)/gi;
// The numbers 128 to 159 stand for the signs of an older alphabet, as every browser takes them.
const older = new TextDecoder('windows-1252');
function numbered(code) {
  if (code >= 0x80 && code < 0xa0) return older.decode(Uint8Array.of(code));
  return code === 0 || code > 0x10ffff || (code >= 0xd800 && code < 0xe000) ? '\ufffd' : String.fromCodePoint(code);
}
// What reads a text's character references, a name's by the parser, which has some 2,200 of them and reads
// some with no semicolon, as `&copy 2026`: each is asked for once, and what comes after more than that many
// stays as it is written.
const MOST_NAMES = 2500;
function decoder() {
  const names = new Map();
  return (text) => text.replace(REFERENCE, (whole, hex, number, name) => {
    if (name === undefined) return numbered(hex === undefined ? Number(number) : Number.parseInt(hex, 16));
    if (!names.has(name) && names.size < MOST_NAMES) names.set(name, parseFragment(whole).childNodes[0].value);
    return names.get(name) ?? whole;
  });
}

// Where the tag whose name ends at `from` ends, past what stands in quotes as a value, or -1.
function tagEnd(html, from) {
  for (let at = from; at < html.length; at += 1) {
    if (html[at] === '>') return at;
    if (html[at] === '=') {
      while (/\s/.test(html[at + 1] ?? '')) at += 1;
      const quote = html[at + 1];
      if (quote === '"' || quote === "'") {
        at = html.indexOf(quote, at + 2);
        if (at === -1) return -1;
      }
    }
  }
  return -1;
}

/**
 * The text HTML holds, its character references read, and each run of spaces and new lines as one space.
 * @param {string} html What a feed gives as HTML.
 * @returns {string} With an empty line about each block, and a new line for each line break.
 */
export function textOfHtml(html) {
  const pieces = [];
  const decoded = decoder();
  // What no end was found of, which is not looked for again.
  const endless = new Set();
  const take = (text) => pieces.push(decoded(text).replace(/\s+/g, ' '));
  const made = () => pieces.join('').replace(/ +/g, ' ');
  let at = 0;
  while (at < html.length) {
    const open = html.indexOf('<', at);
    if (open === -1) break;
    const [, closing, name] = /^<(\/?)([a-z][^\s/>]*)/i.exec(html.slice(open, open + 40)) ?? [];
    if (name === undefined && !/[!?/]/.test(html[open + 1] ?? '')) {
      take(html.slice(at, open + 1));
      at = open + 1;
      continue;
    }
    take(html.slice(at, open));
    let end;
    if (name === undefined) end = html.startsWith('<!--', open) ? html.indexOf('-->', open + 2) : html.indexOf('>', open);
    else end = tagEnd(html, open + 1 + name.length);
    // A tag or a comment cut short holds all the rest.
    if (end === -1) return made();
    at = html.indexOf('>', end) + 1;
    const known = name?.toLowerCase();
    if (BLOCKS.has(known)) pieces.push('\n\n');
    else if (Object.hasOwn(BREAKS, known ?? '') && (known !== 'br' || closing === '')) pieces.push(BREAKS[known]);
    const ends = closing === '' && html[end - 1] !== '/' ? NO_TEXT.get(known) : undefined;
    if (ends === undefined || endless.has(known)) continue;
    ends.lastIndex = at;
    const over = ends.exec(html);
    if (over === null) endless.add(known);
    else at = over.index;
  }
  take(html.slice(at));
  return made();
}
