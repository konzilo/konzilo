// The lengths a design's values come to (ADR 0100). Konzilo writes each value into the site's
// stylesheet unchanged, whatever formula it is, and works out only what it writes itself where
// CSS takes no custom property: an image's `sizes` (images.js) and the window from which a
// reading area has two columns. For those it reads the few values they stand on, each as a
// browser would, in rem in a window of a given width.
//
// A length is a function of the window's width, both in rem, so that it holds at every text size,
// as a media query in rem does. A pixel is a sixteenth of a rem, which it is at the default text
// size.

import defaultDesign from './default/design.json' with { type: 'json' };

// ---------- A value read ----------

// Why a value cannot be read, in words that follow its name. `ratio`: that it divides by a length,
// which leaves the value without one in a browser that does not.
export class UnreadableLength extends Error {
  ratio = false;
}
const unreadable = (why) => {
  throw new UnreadableLength(why);
};

// The most pieces read for one value, those of every value its var()s name among them, so that values
// that each name the one before it several times over do not go on without end. The type scale's
// longest takes about a hundred.
const MOST_PIECES = 1000;

// What is read so far of the values of one design, which are not changed once they are made:
// `written`, what writtenOut() gave of each, so that values that name one another in a chain are
// not read anew for each value above them; `within`, the names of those it is at, each named by the
// one before it; and `pieces`, how many pieces were cut and written out for them in all.
const READINGS = new WeakMap();
function readingOf(values) {
  if (!READINGS.has(values)) READINGS.set(values, { written: new Map(), within: [], pieces: 0 });
  return READINGS.get(values);
}
// How many pieces reading the lengths among `values` has taken so far.
export const piecesRead = (values) => readingOf(values).pieces;

// The pieces of a CSS value, as CSS's own tokenizer cuts them: a comment, which is none; a space; a
// number with its unit, whose sign belongs to it where it stands against it, so that `2rem -1rem`
// is two lengths and no sum; a name, a function's where a parenthesis follows at once; and a sign.
const PIECE = /\/\*[^]*?\*\/|(?<space>\s+)|(?<number>[+-]?(?:\d*\.)?\d+(?:e[+-]?\d+)?)(?<unit>%|-?[a-z_][\w-]*|--[\w-]*)?|(?<name>-?[a-z_][\w-]*|--[\w-]+)(?<call>\()?|(?<sign>[-+*/(),])/iy;

// The pieces of `value`, no more of them than one value may have, and for each that opens a
// parenthesis, by its place, the place of the one that closes it.
function piecesOf(value, reading) {
  if (value === undefined) unreadable('is missing');
  if (typeof value !== 'string') unreadable('is no text');
  const pieces = [];
  const ends = new Map();
  const open = [];
  PIECE.lastIndex = 0;
  for (let at = 0; at < value.length; at = PIECE.lastIndex) {
    const found = PIECE.exec(value);
    if (!found) unreadable(`holds ${value.slice(at, at + 12)}, which is no part of a length`);
    const { space, number, unit = '', name, call, sign } = found.groups;
    if (call || sign === '(') open.push(pieces.length);
    else if (sign === ')' && open.length > 0) ends.set(open.pop(), pieces.length);
    if (space) pieces.push({ sign: ' ' });
    else if (number) pieces.push({ number: Number(number), unit: unit.toLowerCase() });
    else if (call) pieces.push({ call: name.toLowerCase() });
    else if (name) pieces.push({ name });
    else if (sign) pieces.push({ sign });
    else continue;
    reading.pieces += 1;
    if (pieces.length > MOST_PIECES) unreadable('is too long');
  }
  return { pieces, ends };
}

const pastSpaces = (pieces, from) => {
  let at = from;
  while (pieces[at].sign === ' ') at += 1;
  return at;
};

// The pieces of the design's value `name` with each var() among them replaced by those of the value
// it names, or by what it holds after a comma where the design has no such value, as CSS does it
// before it works anything out: { pieces, walked }, `walked` how many were read for it. A value that
// comes back to itself stops.
function writtenOut(values, name) {
  const reading = readingOf(values);
  const { written, within } = reading;
  const known = written.get(name);
  if (known?.error) throw known.error;
  if (known) return known;
  if (within.includes(name)) unreadable(`comes back to itself, by ${[...within.slice(within.indexOf(name)), name].join(', ')}`);

  const out = [];
  let walked = 0;
  const walk = (count) => {
    walked += count;
    if (walked > MOST_PIECES) unreadable('is too long');
  };
  within.push(name);
  try {
    const { pieces, ends } = piecesOf(values[name], reading);
    // The ends of the var()s whose other value, the one after the comma, is written out.
    const passed = new Set();
    for (let at = 0; at < pieces.length; at++) {
      if (passed.has(at)) continue;
      walk(1);
      if (pieces[at].call !== 'var') {
        out.push(pieces[at]);
        reading.pieces += 1;
        continue;
      }
      const end = ends.get(at) ?? unreadable('leaves a parenthesis open');
      const named = pastSpaces(pieces, at + 1);
      const after = named === end ? end : pastSpaces(pieces, named + 1);
      const { name: one } = pieces[named];
      if (!one?.startsWith('--') || (after !== end && pieces[after].sign !== ',')) unreadable('holds a var() that names no value');
      if (Object.hasOwn(values, one)) {
        const held = writtenOut(values, one);
        walk(held.walked);
        for (const piece of held.pieces) out.push(piece);
        reading.pieces += held.pieces.length;
        at = end;
      } else if (after !== end) {
        passed.add(end);
        at = after;
      } else unreadable(`names ${one}, which the design has no value for`);
    }
    written.set(name, { pieces: out, walked });
  } catch (error) {
    if (error instanceof UnreadableLength) written.set(name, { error });
    throw error;
  } finally {
    within.pop();
  }
  return written.get(name);
}

// What each unit is of the one its kind is read in, a rem or a radian: a length's as a function of
// the window's width.
const LENGTHS = { rem: () => 1, px: () => 1 / 16, vw: (window) => window / 100 };
const ANGLES = { rad: 1, deg: Math.PI / 180, grad: Math.PI / 200, turn: 2 * Math.PI };

// What is read of a value is a term, { kind, at(window) }: a length, an angle or a plain number, by
// its name in KINDS, and what it comes to in a window.
const term = (kind, at) => ({ kind, at });
const KINDS = { length: 'a length', angle: 'an angle', number: 'a number' };

// `terms`, all of one kind, as one term of that kind, or of `kind`, by `work` on what they come to.
function together(terms, work, kind = terms[0].kind) {
  if (terms.some((one) => one.kind !== terms[0].kind)) unreadable(`puts ${terms.map((one) => KINDS[one.kind]).join(' and ')} together`);
  return term(kind, (window) => work(...terms.map(({ at }) => at(window))));
}
// `terms`, each a plain number, as a number.
function numbered(terms, work) {
  if (terms.some(({ kind }) => kind !== 'number')) unreadable('puts a length where a number belongs');
  return together(terms, work);
}

// Each function a length is read by, from its terms: how many it takes, and what it makes of them.
const FUNCTIONS = {
  calc: { takes: 1, of: ([one]) => one },
  min: { of: (terms) => together(terms, Math.min) },
  max: { of: (terms) => together(terms, Math.max) },
  // Where the least is more than the most, the least holds.
  clamp: { takes: 3, of: (terms) => together(terms, (least, wanted, most) => Math.max(least, Math.min(wanted, most))) },
  pow: { takes: 2, of: (terms) => numbered(terms, Math.pow) },
  // Of an angle, or of a number of radians.
  tan: { takes: 1, of: ([one]) => numbered([one.kind === 'angle' ? term('number', one.at) : one], Math.tan) },
  atan2: { takes: 2, of: (terms) => together(terms, Math.atan2, 'angle') },
};

// One term times another, one of which is a number, and one over another, which is a number: Firefox
// divides no length by a length, so a value that does is none there.
function multiplied(one, other) {
  if (one.kind !== 'number' && other.kind !== 'number') unreadable(`multiplies ${KINDS[one.kind]} by ${KINDS[other.kind]}`);
  return term(one.kind === 'number' ? other.kind : one.kind, (window) => one.at(window) * other.at(window));
}
function divided(one, other) {
  if (other.kind !== 'number') throw Object.assign(new UnreadableLength(`divides by ${KINDS[other.kind]}, which not every browser does`), { ratio: true });
  return term(one.kind, (window) => one.at(window) / other.at(window));
}

// The term `pieces` come to: one value, a formula in a function.
function termOf(pieces) {
  let at = 0;
  const isSign = (...signs) => signs.includes(pieces[at]?.sign);
  const space = () => {
    while (isSign(' ')) at += 1;
  };
  const closed = () => {
    if (!isSign(')')) unreadable('is no formula Konzilo can follow');
    at += 1;
  };

  // A number, a length or an angle; a function; or a sum in parentheses.
  const value = () => {
    space();
    const { number, unit, call, sign } = pieces[at] ?? {};
    at += 1;
    if (number !== undefined) {
      if (unit === '') return term('number', () => number);
      if (Object.hasOwn(LENGTHS, unit)) return term('length', (window) => number * LENGTHS[unit](window));
      if (Object.hasOwn(ANGLES, unit)) return term('angle', () => number * ANGLES[unit]);
      unreadable(`is given in ${unit}, which is no share of the window's width and no fixed length`);
    }
    if (sign === '(') {
      const held = sum();
      closed();
      return held;
    }
    if (call === undefined) unreadable('is no formula Konzilo can follow');
    if (!Object.hasOwn(FUNCTIONS, call)) unreadable(`takes ${call}(), which Konzilo does not work out`);
    const terms = [sum()];
    while (isSign(',')) {
      at += 1;
      terms.push(sum());
    }
    closed();
    const { takes = terms.length, of } = FUNCTIONS[call];
    if (terms.length !== takes) unreadable(`gives ${call}() ${terms.length} values, where it takes ${takes}`);
    return of(terms);
  };
  const product = () => {
    let made = value();
    for (space(); isSign('*', '/'); space()) {
      const join = isSign('*') ? multiplied : divided;
      at += 1;
      made = join(made, value());
    }
    return made;
  };
  // A sign between two terms of a sum stands with a space on each side of it.
  const sum = () => {
    let made = product();
    while (isSign('+', '-')) {
      const { sign } = pieces[at];
      if (pieces[at - 1].sign !== ' ' || pieces[at + 1]?.sign !== ' ') unreadable('is no formula Konzilo can follow');
      at += 1;
      made = together([made, product()], sign === '-' ? (one, other) => one - other : (one, other) => one + other);
    }
    return made;
  };

  const made = value();
  space();
  if (at < pieces.length) unreadable('is more than one value');
  return made;
}

// The length the design's value `name` comes to, as a function of the window's width, both in rem.
// Fails with an UnreadableLength where it is no length Konzilo can read, saying why.
export function lengthOf(values, name) {
  const { pieces } = writtenOut(values, name);
  const made = termOf(pieces);
  // No length at all is written without its unit too.
  if (made.kind === 'number' && pieces.every(({ number, sign }) => number === 0 || sign === ' ')) return () => 0;
  if (made.kind !== 'length') unreadable(`comes to ${KINDS[made.kind]}, not to a length`);
  return made.at;
}

// ---------- A measure and its bends ----------

// A measure is a length of the design as what stands on it needs one: `at(window)`, and `bends`,
// the windows where it bends, in order, between which it is a straight line, so that a `sizes`
// can say it as one line for each stretch of windows.
//
// The bends are found by trying windows, since a value may be any formula: a stretch is straight
// where the length at every window tried in it lies on the line between its ends. A stretch that
// is not is one with a bend in it, where the line out of its start meets the line into its end;
// or a curve, as the type scale's power is, which is taken as straight pieces from one point of
// it to another, none of them further from it than CLOSE; or is halved, and each half tried.

// The widest window tried, in rem: 8,000 px. Past it a measure goes on as its last line does.
const WIDEST_TRIED = 500;
// Where in a stretch the windows tried lie, as shares of it, away from the halves and quarters a
// formula's own numbers tend to fall on.
const TRIED = [0.09, 0.27, 0.51, 0.74, 0.93];
// How far off a line a length on it may come by arithmetic's last digits, and how far off a curve a
// straight piece may lie, half a hundredth of a pixel, both in rem; and the narrowest stretch halved.
const EXACT = 1e-9;
const CLOSE = 1 / 3200;
const NARROW_STRETCH = 1e-6;
// The most stretches of one length: a curve far steeper than any a type scale takes has about ten.
const MOST_STRETCHES = 100;

// The line between the points of `at` at the windows `from` and `to`.
const chordOf = (at, from, to) => {
  const [start, end] = [at(from), at(to)];
  return (window) => start + (end - start) * (window - from) / (to - from);
};
const isOnChord = (at, from, to, windows, near) => {
  const chord = chordOf(at, from, to);
  return windows.every((window) => Math.abs(at(window) - chord(window)) <= near);
};
const triedIn = (from, to) => TRIED.map((share) => from + (to - from) * share);

// Where the line out of `from` meets the line into `to`, both straight up to there, or null where
// they are not. Each line is read ever closer to its end, since the bend may stand next to it.
function bendIn(at, from, to) {
  for (let step = (to - from) / 4; step > NARROW_STRETCH; step /= 4) {
    const [out, into] = [chordOf(at, from, from + step), chordOf(at, to - step, to)];
    const apart = out(from) - into(from);
    const met = from + apart * (to - from) / (apart - (out(to) - into(to)));
    if (met > from && met < to && [[from, met], [met, to]].every(([start, end]) => isOnChord(at, start, end, triedIn(start, end), EXACT))) return met;
  }
  return null;
}

// The stretches of `at` from no window at all to the widest tried, each { from, to, near }, `near`
// EXACT where it is a straight line and CLOSE where a piece of a curve; two that go on as one are one.
function stretchesOf(at) {
  const found = [];
  const joints = [];
  const add = (from, to, near) => {
    const last = found.at(-1);
    const goesOn = last?.near === near && isOnChord(at, last.from, to, near === CLOSE ? [...joints, from] : [from], near);
    if (!goesOn) joints.length = 0;
    if (goesOn) {
      joints.push(from);
      last.to = to;
    } else if (found.push({ from, to, near }) > MOST_STRETCHES) unreadable('bends too often to follow');
  };
  const look = (from, to) => {
    const tried = triedIn(from, to);
    if (isOnChord(at, from, to, tried, EXACT)) return add(from, to, EXACT);
    const bend = bendIn(at, from, to);
    if (bend !== null) {
      add(from, bend, EXACT);
      return add(bend, to, EXACT);
    }
    if (to - from < NARROW_STRETCH || isOnChord(at, from, to, tried, CLOSE)) return add(from, to, CLOSE);
    const middle = (from + to) / 2;
    look(from, middle);
    return look(middle, to);
  };
  for (let window = 0; window < WIDEST_TRIED; window += 1) look(window, window + 1);
  return found;
}

// The measure the design's value `name` is. Fails with an UnreadableLength where it is no length
// Konzilo can read, or comes to none in a window, as one over nothing does.
export function measured(values, name) {
  const at = lengthOf(values, name);
  const stretches = stretchesOf((window) => {
    const length = at(window);
    return Number.isFinite(length) ? length : unreadable(`comes to no length in a window of ${window}rem`);
  });
  const curves = stretches.filter(({ near }) => near === CLOSE).map(({ from, to }) => ({ from, to, chord: chordOf(at, from, to) }));
  return measure((window) => (curves.find(({ from, to }) => window > from && window < to)?.chord ?? at)(window), stretches.slice(1).map(({ from }) => from));
}

// ---------- Measures put together ----------

const measure = (at, bends = []) => ({ at, bends: [...new Set(bends)].filter(Number.isFinite).sort((one, other) => one - other) });
export const fixed = (length) => measure(() => length);
// The window's own width.
export const WINDOW = measure((window) => window);
export const sum = (...parts) => measure((window) => parts.reduce((total, part) => total + part.at(window), 0), parts.flatMap(({ bends }) => bends));
export const times = (part, factor) => measure((window) => factor * part.at(window), part.bends);

// The windows where `one` and `other` cross. Each is straight between its bends, where it may also
// jump, as a series does where it changes its columns, so the two are compared just inside each
// stretch.
const INSIDE = 1e-7;
function crossings(one, other) {
  const ends = [...new Set([0, ...one.bends, ...other.bends])].filter((window) => window >= 0).sort((a, b) => a - b);
  ends.push(ends.at(-1) + 1000);
  const found = [];
  for (let i = 0; i < ends.length - 1; i++) {
    const [from, to] = [ends[i] + INSIDE, ends[i + 1] - INSIDE];
    const [before, after] = [one.at(from) - other.at(from), one.at(to) - other.at(to)];
    if (before * after < 0) found.push(from + before * (to - from) / (before - after));
  }
  return found;
}
export const least = (one, other) => measure((window) => Math.min(one.at(window), other.at(window)), [...one.bends, ...other.bends, ...crossings(one, other)]);
export const greatest = (...parts) => parts.reduce((one, other) => measure((window) => Math.max(one.at(window), other.at(window)), [...one.bends, ...other.bends, ...crossings(one, other)]));
// `then` where `test` is at least `limit`, or past it where `strict`, and `otherwise` short of it.
export function switched(test, limit, then, otherwise, { strict = false } = {}) {
  const holds = (window) => (strict ? test.at(window) > limit.at(window) : test.at(window) >= limit.at(window));
  return measure((window) => (holds(window) ? then : otherwise).at(window), [...test.bends, ...limit.bends, ...then.bends, ...otherwise.bends, ...crossings(test, limit)]);
}

// Whether the value `name` divides a length by a length, itself or by a value it names.
export function dividesByLength(values, name) {
  try {
    lengthOf(values, name);
    return false;
  } catch (error) {
    if (!(error instanceof UnreadableLength)) throw error;
    return error.ratio;
  }
}

// ---------- A design's measures ----------

// The values an image's `sizes` and the reading area's columns stand on, each by what it is here.
const MEASURED = Object.freeze({
  wide: '--kz-layout-wide',
  narrow: '--kz-layout-narrow',
  asideLeast: '--kz-layout-aside-min',
  sideMargin: '--kz-layout-side-margin',
  columnGap: '--kz-space-column-gap',
  componentGap: '--kz-space-component-gap',
  band: '--kz-space-band',
  body: '--kz-type-body-size',
  small: '--kz-type-small-size',
  heading2: '--kz-type-heading-2-size',
  heading5: '--kz-type-heading-5-size',
  logo: '--kz-header-logo-height',
});

const READ = new WeakMap();

// The measures of `design`, a whole one, { values, settings }, by the names of MEASURED, and
// `contentArea`, the window less a side margin on each side, at most Wide. A value Konzilo cannot
// read is the default design's here, though the stylesheet has it as it is, and the build's
// log says so once: a wrong guess costs a page some bytes, where a fault would stop the site's build. A
// design's values are not changed once they are made, so their measures are worked out once.
export function measuresOf(design) {
  const known = READ.get(design.values);
  if (known) return known;
  const measures = {};
  for (const [name, value] of Object.entries(MEASURED)) {
    try {
      measures[name] = measured(design.values, value);
    } catch (error) {
      if (!(error instanceof UnreadableLength)) throw error;
      console.warn(`Konzilo: the design's ${value} ${error.message}, so Konzilo works out the widths of images with its default design's in its place.`);
      measures[name] = measured(defaultDesign.values, value);
    }
  }
  measures.contentArea = least(sum(WINDOW, times(measures.sideMargin, -2)), measures.wide);
  READ.set(design.values, measures);
  return measures;
}

// ---------- The reading area's columns ----------

// The windows on which a reading area has two columns, each a media query in rem, which the
// stylesheet sets the columns by, since a media query cannot read a custom property. It has two
// where Narrow, the column gap and the least an Aside is wide fit in the content area: from one
// window on in most designs, on none where Wide leaves no room for them, and up to another where
// the column gap grows past the room there is.
export function readingColumnQueries(design) {
  const { contentArea, narrow, columnGap, asideLeast } = measuresOf(design);
  const room = sum(contentArea, times(narrow, -1), times(columnGap, -1), times(asideLeast, -1));
  const fits = (window) => room.at(window) >= -EXACT;
  // Past its last bend the room goes on as it does there, so one window further on says the rest.
  const ends = [0, ...room.bends, (room.bends.at(-1) ?? 0) + 1000];
  const starts = fits(0) ? [0] : [];
  const stops = [];
  for (const [i, to] of ends.slice(1).entries()) {
    const from = ends[i];
    if (fits(from) === fits(to)) continue;
    const met = from + room.at(from) * (to - from) / (room.at(from) - room.at(to));
    // Rounded so that a window the query names always has the room.
    if (fits(to)) starts.push(Math.ceil(met * 1e4) / 1e4);
    else stops.push(Math.floor(met * 1e4) / 1e4);
  }
  return starts.map((start, i) => `(width >= ${start}rem)${stops[i] === undefined ? '' : ` and (width < ${stops[i]}rem)`}`);
}
