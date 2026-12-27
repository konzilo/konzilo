// A CSS value read as a browser's tokenizer reads it (CSS Syntax 3, section 4), so that Konzilo can
// write one from outside into a stylesheet unchanged: what could end the declaration or the rule
// the value stands in is a fault, and so is what it leaves open, which would take in what follows.
//
// This module imports nothing, so that code in the browser may use it.

// The most characters of a value, and the most brackets it may have inside one another: what no value
// needs, a long gradient among them, and what whoever reads a stranger's design is done with at once.
const MOST_CHARACTERS = 10_000;
const MOST_DEEP = 100;

// A custom property set to one of these alone has no value of its own.
const NO_VALUE = new Set(['initial', 'inherit', 'unset', 'revert', 'revert-layer']);
// What has no place in one value, wherever it stands but in a string: `;` ends the declaration, a
// brace the rule, `!` starts `!important` and `@` a rule.
const MARKS = new Set([';', '{', '}', '!', '@']);
const CLOSING = { '(': ')', '[': ']' };
// The functions whose strings are addresses.
const ADDRESSED = new Set(['url', 'src', 'image', 'image-set', '-webkit-image-set']);
// The functions that put in what is known only as a page is drawn, so that what an address would be
// cannot be read here.
const PUT_IN = new Set(['var', 'attr', 'env', 'if', 'inherit']);

const isSpace = (char) => char === ' ' || char === '\t' || isNewline(char);
const isNewline = (char) => char === '\n' || char === '\r' || char === '\f';
const isNameStart = (char) => char !== undefined && (/[a-z_]/i.test(char) || char >= '\u0080');
const isNamePart = (char) => isNameStart(char) || (char !== undefined && /[\d-]/.test(char));
const NUMBER = /[+-]?(?:\d*\.)?\d+(?:e[+-]?\d+)?/iy;
const ESCAPED = /\\(?:([\da-f]{1,6})(?:\r\n|[ \t\n\r\f])?|([^\da-f\n\r\f]))/iuy;
const UNPRINTED = /[\0-\x08\x0B\x0E-\x1F\x7F]/;

class Fault extends Error {
  constructor(fault) {
    super(fault.kind);
    this.fault = fault;
  }
}
const fail = (fault) => { throw new Fault(fault); };
const unreadable = () => fail({ kind: 'unreadable' });

// A value read: `properties`, those it refers to, and `addresses`, each `{ address, from, to }`, as a
// browser reads it, and where the string or the bare address stands in the text. `ours`: that Konzilo
// is to write the value into a stylesheet, and not that it stands in one, so that what could end its
// rule, or cannot be told of before a page is drawn, is a fault.
function read(text, { ours }) {
  if (ours && text.length > MOST_CHARACTERS) fail({ kind: 'long', most: MOST_CHARACTERS });
  // No text a browser takes in holds these.
  if (text.includes('\0') || !text.isWellFormed()) unreadable();
  // A stylesheet may stand in a page's own HTML, where `</style>` ends it wherever it stands.
  if (ours && text.includes('<')) fail({ kind: 'mark', mark: '<' });

  const properties = [];
  const addresses = [];
  // The brackets open, the innermost last, each with the function it is of and, in var(), what must
  // come next: the property's name, and then a comma or the end.
  const open = [];
  // How many of them are of a function whose strings are addresses.
  let addressed = 0;
  // The value's tokens but its spaces and comments, as far as they tell whether it has a value.
  let tokens = 0;
  let only = null;
  let at = 0;

  const opens = (frame) => {
    if (open.push(frame) > MOST_DEEP) fail({ kind: 'deep', most: MOST_DEEP });
    if (ADDRESSED.has(frame.name)) addressed += 1;
  };
  const closes = () => {
    const frame = open.pop();
    if (ADDRESSED.has(frame?.name)) addressed -= 1;
    return frame;
  };
  const token = (kind, value = null) => {
    tokens += 1;
    only = kind === 'name' ? value : null;
    const frame = open.at(-1);
    if (frame?.next === 'name') {
      if (kind !== 'name' || !/^--./.test(value)) unreadable();
      properties.push(value);
      frame.next = 'end';
    } else if (frame?.next === 'end') {
      if (kind !== ',') unreadable();
      frame.next = null;
    }
  };
  const escape = () => {
    if (at + 1 >= text.length) fail({ kind: 'open', what: 'escape' });
    ESCAPED.lastIndex = at;
    const found = ESCAPED.exec(text);
    if (found === null) unreadable();
    at = ESCAPED.lastIndex;
    if (found[1] === undefined) return found[2];
    const point = parseInt(found[1], 16);
    return point === 0 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff) ? '\ufffd' : String.fromCodePoint(point);
  };
  const name = () => {
    let read = '';
    while (isNamePart(text[at]) || text[at] === '\\') {
      if (text[at] === '\\') read += escape();
      else {
        read += text[at];
        at += 1;
      }
    }
    return read;
  };
  const startsName = () => isNameStart(text[at]) || text[at] === '\\'
    || (text[at] === '-' && (isNameStart(text[at + 1]) || text[at + 1] === '-' || text[at + 1] === '\\'));
  const string = () => {
    const quote = text[at];
    let read = '';
    at += 1;
    while (text[at] !== quote) {
      if (at >= text.length) fail({ kind: 'open', what: 'string' });
      if (isNewline(text[at])) unreadable();
      if (text[at] !== '\\') {
        read += text[at];
        at += 1;
      } else if (at + 1 >= text.length) {
        fail({ kind: 'open', what: 'string' });
      } else if (isNewline(text[at + 1])) {
        at += text.startsWith('\r\n', at + 1) ? 3 : 2;
      } else {
        read += escape();
      }
    }
    at += 1;
    return read;
  };
  const spaces = () => {
    while (isSpace(text[at])) at += 1;
  };
  // An address written without quotes, from after its `url(`, which is no string and holds no comment.
  const bareAddress = () => {
    let read = '';
    while (text[at] !== ')' && !isSpace(text[at])) {
      if (at >= text.length) fail({ kind: 'open', what: 'bracket' });
      if (/["'(]/.test(text[at]) || UNPRINTED.test(text[at])) unreadable();
      if (text[at] === '\\') read += escape();
      else {
        read += text[at];
        at += 1;
      }
    }
    spaces();
    if (at >= text.length) fail({ kind: 'open', what: 'bracket' });
    if (text[at] !== ')') unreadable();
    at += 1;
    return read;
  };

  while (at < text.length) {
    const char = text[at];
    if (isSpace(char)) {
      spaces();
    } else if (text.startsWith('/*', at)) {
      const end = text.indexOf('*/', at + 2);
      if (end === -1) fail({ kind: 'open', what: 'comment' });
      at = end + 2;
    } else if (ours && MARKS.has(char)) {
      fail({ kind: 'mark', mark: char });
    } else if (char === '"' || char === '\'') {
      token('string');
      const from = at;
      const address = string();
      if (ADDRESSED.has(open.at(-1)?.name)) addresses.push({ address, from, to: at });
    } else if (char === ')' || char === ']') {
      const frame = closes();
      if (frame?.close !== char) fail({ kind: 'mark', mark: char });
      if (frame.next === 'name') unreadable();
      at += 1;
    } else if (char === '(' || char === '[') {
      token(char);
      opens({ close: CLOSING[char], name: null, next: null });
      at += 1;
    } else if (NUMBER.lastIndex = at, NUMBER.test(text)) {
      token('number');
      at = NUMBER.lastIndex;
      if (startsName()) name();
    } else if (char === '#') {
      token('#');
      at += 1;
      name();
    } else if (startsName()) {
      const read = name();
      if (text[at] !== '(') {
        token('name', read);
        continue;
      }
      token('function');
      at += 1;
      const called = read.toLowerCase();
      // A function of a stylesheet's own, which no design brings, would leave the property without a value.
      if (ours && called.startsWith('--')) unreadable();
      if (ours && PUT_IN.has(called) && addressed > 0) unreadable();
      if (called === 'url') {
        const start = at;
        spaces();
        if (text[at] !== '"' && text[at] !== '\'') {
          const address = bareAddress();
          addresses.push({ address, from: start, to: at - 1 });
          continue;
        }
        at = start;
      }
      opens({ close: ')', name: called, next: called === 'var' ? 'name' : null });
    } else {
      token(char);
      at += 1;
    }
  }
  if (open.length > 0) fail({ kind: 'open', what: 'bracket' });
  if (ours && (tokens === 0 || (tokens === 1 && only !== null && NO_VALUE.has(only.toLowerCase())))) fail({ kind: 'empty' });
  return { properties, addresses };
}

/**
 * A CSS value, read.
 * @param {string} text The value, as it is to stand after a declaration's colon.
 * @returns {{ fault: object | null, properties: string[], addresses: string[] }} `properties` are the
 *   custom properties it refers to by `var()`, and `addresses` what each `url()` and each image
 *   leads to, both as a browser reads them, escapes undone. `fault` is null, or the first reason not
 *   to write the value into a stylesheet: `{ kind: 'mark', mark }`, a mark that could end the
 *   declaration or the rule; `{ kind: 'open', what }`, a `bracket`, a `string`, a `comment` or an
 *   `escape` it leaves open; `{ kind: 'long', most }`, more characters than `most`; `{ kind: 'deep',
 *   most }`, more brackets inside one another; `{ kind: 'unreadable' }`, what no browser reads; or
 *   `{ kind: 'empty' }`, no value.
 */
export function readValue(text) {
  try {
    const { properties, addresses } = read(text, { ours: true });
    return { fault: null, properties, addresses: addresses.map(({ address }) => address) };
  } catch (error) {
    if (!(error instanceof Fault)) throw error;
    return { fault: error.fault, properties: [], addresses: [] };
  }
}

// A text as a string of CSS: what could end the string, or be read as an escape, by its number.
const quoted = (text) => `"${text.replace(/["\\\n\r\f]/g, (mark) => `\\${mark.codePointAt(0).toString(16)} `)}"`;

/**
 * A value with other addresses in the place of its own.
 * @param {string} text A value a design has, or any stylesheet.
 * @param {(address: string) => string | null} led The address to put in the place of one, given as a
 *   browser reads it, or null to leave it as it is.
 * @returns {string | null} The value, each other character of it as it stood; null where no browser
 *   reads it.
 */
export function withAddresses(text, led) {
  let made = '';
  let done = 0;
  try {
    for (const { address, from, to } of read(text, { ours: false }).addresses) {
      const other = led(address);
      if (other === null) continue;
      made += text.slice(done, from) + quoted(other);
      done = to;
    }
  } catch (error) {
    if (!(error instanceof Fault)) throw error;
    return null;
  }
  return made + text.slice(done);
}
