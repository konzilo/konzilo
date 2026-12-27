// The strict check of an SVG original, which refuses rather than cleans: an SVG can
// carry script, and a browser runs it when the file is opened by its address. It reads
// the file strictly as XML, and gives the reason in plain words, or null. It takes a time that
// grows with the file's size alone, whatever stands in it, since every build checks each drawing.

import sax from 'sax';
import { withoutPhotographs } from './svg-photographs.js';
import { say } from './words.js';

const XHTML = 'http://www.w3.org/1999/xhtml';
const REFERENCES = new Set(['href', 'src']);
const ANIMATIONS = new Set(['animate', 'animatemotion', 'animatetransform', 'animatecolor', 'set']);

// The most elements inside one another, and the most attributes on one: each many times what a drawing
// has. What sharp reads a drawing by takes no more than 256 levels, so that a site whose sharing image is
// deeper could not be built.
const DEEPEST = 200;
const MOST_ATTRIBUTES = 1000;
// How much of a file the parser is given at a time, in characters, so that an element with far more
// attributes than that is refused before all of them are compared with one another.
const PIECE = 16_384;

const still = (mime, base64) => {
  const bytes = Buffer.from(base64.slice(0, 64), 'base64');
  const riff = bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP';
  if (mime === 'jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8;
  if (mime === 'png') return bytes.subarray(1, 4).toString('latin1') === 'PNG';
  // A moving WebP names ANIM among its first chunks.
  return riff && !Buffer.from(base64.slice(0, 256), 'base64').includes('ANIM');
};

// Whether a reference stays in the file: to a `#id`, or a still image in a `data:`.
function isInside(value) {
  const reference = value.trim();
  if (reference.startsWith('#')) return true;
  const data = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=\s]*)$/i.exec(reference);
  return data !== null && still(data[1].toLowerCase(), data[2].replace(/\s/g, ''));
}

// What each url() in a piece of CSS leads to: as far as its parenthesis, or to the end where nothing
// closes it, as a browser reads it. The text is gone through once, since a drawing may come from anyone.
function* addressesIn(css) {
  const opening = /url\(\s*/gi;
  while (opening.exec(css) !== null) {
    const from = opening.lastIndex;
    const quoted = css[from] === '"' || css[from] === "'" ? css.indexOf(css[from], from + 1) : -1;
    let after = quoted + 1;
    while (quoted !== -1 && /\s/.test(css[after] ?? '')) after += 1;
    if (quoted !== -1 && (after === css.length || css[after] === ')')) {
      yield css.slice(from + 1, quoted);
      opening.lastIndex = after;
    } else {
      const end = css.indexOf(')', from);
      yield css.slice(from, end === -1 ? css.length : end);
      opening.lastIndex = end === -1 ? css.length : end;
    }
  }
}

// CSS with each character it spells by its number, or with a backslash before it, as itself, since a browser
// knows `url(` and `@import` however they are spelt.
const spelt = (css) => css.replace(/\\(?:([0-9a-f]{1,6})\s?|([^\n]))/gi, (escape, number, character) => {
  if (number === undefined) return character;
  const point = Number.parseInt(number, 16);
  return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : '\ufffd';
});

// A reference outside the file in a piece of CSS, or null.
const cssReference = (css) => referenceIn(css) ?? (css.includes('\\') ? referenceIn(spelt(css)) : null);
function referenceIn(css) {
  if (/@import/i.test(css)) return '@import';
  if (/image-set\s*\(/i.test(css)) return 'image-set()';
  for (const address of addressesIn(css)) if (!isInside(address)) return `url(${address.trim().slice(0, 60)})`;
  return null;
}

// A drawing's size, { width, height }, by a viewBox of four numbers, else by a width and a height, the size
// in either more than nothing; or null for one that says no proportions.
const isSize = (text) => /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) && /[1-9]/.test(text);
function sizeOf({ width = '', height = '', viewBox = '' }) {
  const box = viewBox.trim().split(/[\s,]+/);
  const boxed = box.length === 4 && box.slice(0, 2).every((text) => /^-?[\d.]+$/.test(text));
  const [across, down] = [box.slice(2), [width, height].map((given) => given.trim().replace(/px$/, ''))].find((size, at) => (at > 0 || boxed) && size.every(isSize)) ?? [];
  return across === undefined ? null : { width: Number(across), height: Number(down) };
}

// What an SVG holds that the site cannot show, by its name in the catalogues.
const part = (name, values = {}) => ({ name: `about.svg-${name}`, values });
const TOO_MANY_ATTRIBUTES = part('attributes', { most: { number: MOST_ATTRIBUTES } });

class Problem extends Error {
  constructor(reason) {
    super('the SVG has a problem');
    this.reason = reason;
  }
}

/**
 * What an SVG is, `bytes` its original's.
 * @returns {{ width: number, height: number } | { reason: object }} Its size, or why the site cannot show it.
 */
export function svgFacts(bytes) {
  try {
    return sizeOf(checkedRoot(bytes)) ?? refuse(part('proportions'));
  } catch (error) {
    if (error instanceof Problem) return { reason: error.reason };
    throw error;
  }
}

// The first problem ends the reading: what follows a fault may be a fault at every character.
const refuse = (what) => {
  throw new Problem(say('refusal.svg', { what }));
};

// The attributes of the drawing's own first tag, by their names, once the whole of it is checked.
function checkedRoot(bytes) {
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) refuse(part('compression'));
  const all = bytes.toString('utf8');
  if (!Buffer.from(all, 'utf8').equals(bytes)) refuse(part('not-utf8'));
  const { text } = withoutPhotographs(all);
  const declared = /^﻿?<\?xml[^>]*encoding\s*=\s*["']([^"']+)["']/i.exec(text)?.[1];
  if (declared && declared.toLowerCase() !== 'utf-8') refuse(part('encoding', { encoding: declared }));
  let root = null;
  // The elements that stand open, each { local, css }, `css` the text of a style as far as it has come.
  const stack = [];
  const parser = sax.parser(true, { xmlns: true, position: false });
  parser.onerror = (error) => refuse(part('malformed', { detail: error.message.split('\n')[0] }));
  parser.ondoctype = (doctype) => {
    if (/\[|<!ENTITY/i.test(doctype)) refuse(part('doctype'));
  };
  parser.onprocessinginstruction = ({ name }) => {
    if (name.toLowerCase() === 'xml-stylesheet') refuse(part('stylesheet'));
  };
  parser.onopentag = (node) => {
    const local = node.local.toLowerCase();
    root ??= node;
    stack.push({ local, css: '' });
    if (stack.length > DEEPEST) refuse(part('deep', { most: DEEPEST }));
    if (local === 'script') refuse(part('script'));
    if (local === 'foreignobject') refuse(part('foreign-object'));
    if (node.uri === XHTML) refuse(part('xhtml'));
    const attributes = Object.values(node.attributes);
    if (attributes.length > MOST_ATTRIBUTES) refuse(TOO_MANY_ATTRIBUTES);
    for (const attribute of attributes) {
      const name = attribute.local.toLowerCase();
      const { value } = attribute;
      if (name.startsWith('on')) refuse(part('handler', { handler: attribute.name }));
      if (/^\s*javascript:/i.test(value)) refuse(part('javascript'));
      if (REFERENCES.has(name) && !isInside(value)) refuse(part('reference', { reference: value.trim().slice(0, 60) }));
      const reference = cssReference(value);
      if (reference) refuse(part('reference', { reference }));
      if (ANIMATIONS.has(local) && name === 'attributename' && (REFERENCES.has(value.toLowerCase().replace(/^xlink:/, '')) || value.toLowerCase().startsWith('on'))) {
        refuse(part('animation'));
      }
    }
  };
  // A style is what all its pieces of text say together, as a browser reads it, a comment or an element
  // between them or not.
  parser.onclosetag = () => {
    const { local, css } = stack.pop();
    const reference = local === 'style' ? cssReference(css) : null;
    if (reference) refuse(part('reference', { reference }));
  };
  const css = (piece) => {
    const open = stack.at(-1);
    if (open?.local === 'style') open.css += piece;
  };
  parser.ontext = css;
  parser.oncdata = css;
  // However long a text or a value is, it is told of whole.
  parser.bufferCheckPosition = Infinity;
  for (let at = text.charCodeAt(0) === 0xfeff ? 1 : 0; at < text.length; at += PIECE) {
    parser.write(text.slice(at, at + PIECE));
    if (parser.attribList.length > MOST_ATTRIBUTES) refuse(TOO_MANY_ATTRIBUTES);
  }
  parser.close();
  if (root?.local !== 'svg') refuse(part('root'));
  return Object.fromEntries(Object.values(root.attributes).map(({ name, value }) => [name, value]));
}
