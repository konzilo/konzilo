// The strict check of an SVG original, which refuses rather than cleans: an SVG can
// carry script, and a browser runs it when the file is opened by its address. It reads
// the file strictly as XML, and gives the reason in plain words, or null. It takes a time that
// grows with the file's size alone, whatever stands in it, since every build checks each drawing.

import sax from 'sax';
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

// A reference outside the file in a piece of CSS, or null.
function cssReference(css) {
  if (/@import/i.test(css)) return '@import';
  if (/image-set\s*\(/i.test(css)) return 'image-set()';
  for (const address of addressesIn(css)) if (!isInside(address)) return `url(${address.trim().slice(0, 60)})`;
  return null;
}

// Whether a drawing says its proportions: by a viewBox of four numbers, or by a width and a height, the
// size in either more than nothing.
const isSize = (text) => /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) && /[1-9]/.test(text);
const proportioned = ({ width = '', height = '', viewBox = '' }) => {
  const box = viewBox.trim().split(/[\s,]+/);
  if (box.length === 4 && box.slice(0, 2).every((text) => /^-?[\d.]+$/.test(text)) && box.slice(2).every(isSize)) return true;
  return [width, height].every((given) => isSize(given.trim().replace(/px$/, '')));
};

// The drawing's size, from its viewBox, else its width and height: { width, height }.
export function svgSize(text) {
  const open = /<svg\b[^>]*>/i.exec(text)?.[0] ?? '';
  const attribute = (name) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(open)?.[1];
  const box = attribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
  if (box?.length === 4) return { width: box[2], height: box[3] };
  return { width: Number.parseFloat(attribute('width')), height: Number.parseFloat(attribute('height')) };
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

// Why the site cannot show this SVG, or null. `bytes` are the original's.
export function svgProblem(bytes) {
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return say('refusal.svg', { what: part('compression') });
  const text = bytes.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(bytes)) return say('refusal.svg', { what: part('not-utf8') });
  const declared = /^﻿?<\?xml[^>]*encoding\s*=\s*["']([^"']+)["']/i.exec(text)?.[1];
  if (declared && declared.toLowerCase() !== 'utf-8') return say('refusal.svg', { what: part('encoding', { encoding: declared }) });
  let root = null;
  const stack = [];
  // The first problem ends the reading: what follows a fault may be a fault at every character.
  const refuse = (what) => {
    throw new Problem(say('refusal.svg', { what }));
  };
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
    stack.push(local);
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
  parser.onclosetag = () => stack.pop();
  const css = (inner) => {
    if (stack.at(-1) !== 'style') return;
    const reference = cssReference(inner);
    if (reference) refuse(part('reference', { reference }));
  };
  parser.ontext = css;
  parser.oncdata = css;
  try {
    for (let at = text.charCodeAt(0) === 0xfeff ? 1 : 0; at < text.length; at += PIECE) {
      parser.write(text.slice(at, at + PIECE));
      if (parser.attribList.length > MOST_ATTRIBUTES) refuse(TOO_MANY_ATTRIBUTES);
    }
    parser.close();
  } catch (error) {
    if (error instanceof Problem) return error.reason;
    throw error;
  }
  if (!root || root.local !== 'svg') return say('refusal.svg', { what: part('root') });
  const given = Object.fromEntries(Object.values(root.attributes).map((attribute) => [attribute.local, attribute.value]));
  if (!proportioned(given)) return say('refusal.svg', { what: part('proportions') });
  return null;
}
