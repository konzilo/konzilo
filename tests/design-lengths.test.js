// The reader of a design's lengths (ADR 0100): what a value comes to in a window of a given
// width, in rem, whatever formula it is written as, and the measures the core works out an image's
// `sizes` and the reading area's one breakpoint from. What a browser makes of the same values is
// acceptance/design-lengths.test.js's.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import defaultDesign from '../src/design/default/design.json' with { type: 'json' };
import { VALUE_NAMES } from '../src/design/format.js';
import { dividesByLength, lengthOf, measuresOf, piecesRead, readingColumnQueries, UnreadableLength } from '../src/design/lengths.js';

// What `value` comes to in a window `rem` wide, among `others`, the design's other values.
const read = (value, rem = 60, others = {}) => lengthOf({ ...others, '--kz-tried': value }, '--kz-tried')(rem);
const near = (found, expected, what) => assert.ok(Math.abs(found - expected) < 1e-9, `${what}: ${found}, not ${expected}`);

describe('a length of a design', () => {
  test('is read in rem, pixels and shares of the window\'s width', () => {
    for (const [value, rem] of [['45rem', 45], ['.5rem', 0.5], ['-1.25REM', -1.25], ['1e1rem', 10], ['24px', 1.5], ['50vw', 30], ['0', 0], [' 2rem /* the least */ ', 2]]) near(read(value), rem, value);
  });

  test('is worked out from the formula it is written as', () => {
    for (const [value, rem] of [
      ['calc(1rem + 2 * (50vw - 8px) / 4)', 15.75],
      ['calc(-1 * 2rem)', -2],
      ['min(100vw, 45rem)', 45],
      ['max(100vw, 45rem, 70rem)', 70],
      ['clamp(1rem, 0.4286rem + 2.8571vw, 3rem)', 0.4286 + 2.8571 * 0.6],
      // Where the least is more than the most, the least holds.
      ['clamp(3rem, 1vw, 2rem)', 3],
      ['CALC( 1rem * pow(2, 3) )', 8],
      ['calc(1rem * tan(45deg))', 1],
      [`calc(${'('.repeat(400)}1rem${')'.repeat(401)}`, 1],
      ['calc(1rem * tan(0.125turn))', 1],
      // The window's width as a number of rem.
      ['calc(1rem * tan(atan2(100vw, 1rem)))', 60],
    ]) near(read(value), rem, value);
  });

  test('follows a value another value names, as its text stands, and what a var() holds for a value the design has not', () => {
    const others = { '--kz-type-window': 'clamp(0, (tan(atan2(100vw, 1rem)) - 24) / 66, 1)', '--kz-type-base': 'calc(1 + 0.5 * var(--kz-type-window))', '--kz-space-pair': '1rem + 2rem' };
    near(read('calc(2rem * pow(var( --kz-type-base ), 2))', 57, others), 2 * 1.25 ** 2, 'a formula over two values');
    near(read('calc(2 * var(--kz-space-pair))', 57, others), 4, 'the text goes in before the sum');
    near(read('var(--kz-none, var(--kz-type-none, 3rem))', 57, others), 3, 'what a var() holds');
  });

  test('that cannot be read says why, and never goes on without end', () => {
    const others = {
      '--kz-one': 'calc(1rem + var(--kz-two))', '--kz-two': 'var(--kz-one)',
      ...Object.fromEntries(Array.from({ length: 40 }, (_, at) => [`--kz-many-${at + 1}`, `calc(var(--kz-many-${at}) + var(--kz-many-${at}))`])), '--kz-many-0': '1rem',
      ...Object.fromEntries(Array.from({ length: 40 }, (_, at) => [`--kz-empty-${at + 1}`, `var(--kz-empty-${at})var(--kz-empty-${at})`])), '--kz-empty-0': '',
    };
    for (const [value, why] of [
      ['var(--kz-one)', /comes back to itself, by --kz-one, --kz-two, --kz-one/],
      ['var(--kz-tried)', /comes back to itself, by --kz-tried, --kz-tried/],
      ['var(--kz-many-40)', /too long/], ['var(--kz-empty-40)', /too long/],
      ['var(--kz-none)', /names --kz-none, which the design has no value for/],
      ['var(2rem)', /var\(\) that names no value/],
      ['2em', /given in em/], ['50%', /given in %/], ['10vh', /given in vh/], ['1rem-1rem', /given in rem-1rem/],
      ['auto', /no formula/], ['', /no formula/], ['1rem 2rem', /more than one value/], ['1rem + 2rem', /more than one value/],
      ['calc(1rem -1rem)', /no formula/], ['calc(1rem + (2rem)', /parenthesis open|no formula/], ['calc(1rem +)', /no formula/],
      ['calc(1rem + 2)', /puts a length and a number together/], ['pow(2rem, 2)', /a length where a number belongs/], ['calc(1rem * 1rem)', /multiplies a length by a length/], ['calc(1rem * (100vw / 1rem))', /divides by a length, which not every browser does/], ['2', /a number, not to a length/], ['atan2(1rem, 1rem)', /comes to an angle/],
      ['clamp(1rem, 2rem)', /gives clamp\(\) 2 values/], ['round(1rem, 2rem)', /takes round\(\)/], ['constructor(1rem)', /takes constructor\(\)/],
      ['"2rem"', /no part of a length/], [2, /no text/], [undefined, /missing/],
      [`calc(${'('.repeat(5000)}1rem${')'.repeat(5001)}`, /too long/], [`calc(${'('.repeat(400)}1rem`, /no formula/],
    ]) assert.throws(() => read(value, 60, others), (error) => error instanceof UnreadableLength && why.test(error.message), String(value).slice(0, 40));
  });
});

describe('the work of reading a design\'s values', () => {
  // The first 500 values the format has, each as `written` makes it of the next one's name, the last `0`.
  const names = VALUE_NAMES.slice(0, 500);
  const designed = (written) => Object.fromEntries(names.map((name, at) => [name, at + 1 < names.length ? written(names[at + 1]) : '0']));
  for (const [what, written] of [
    ['long and name one another in a chain', (next) => `var(${next}) ${'1 '.repeat(4500)}`],
    ['short and name one another in a chain', (next) => `calc(var(${next}) + 1rem)`],
    ['each name the next many times over', (next) => `var(${next}) `.repeat(300)],
    ['each hold the next where the design has no such value, one in another', (next) => `${'var(--kz-none, '.repeat(90)}var(${next})${')'.repeat(90)}`],
  ]) test(`is no more than two thousand pieces a value, where they are ${what}`, () => {
    const values = designed(written);
    for (const name of names) dividesByLength(values, name);
    const read = piecesRead(values);
    assert.ok(read > 0 && read <= names.length * 2000, `${read} pieces for ${names.length} values`);
    for (const name of names) dividesByLength(values, name);
    assert.equal(piecesRead(values), read, 'a value read once is not read again');
  });
});

// The default design with `values` in place of its own.
const designOf = (values = {}) => ({ ...defaultDesign, values: { ...defaultDesign.values, ...values } });
// What the build's log is told while a test `t` runs.
function warningsIn(t) {
  const { mock } = t.mock.method(console, 'warn', () => {});
  return () => mock.calls.map(({ arguments: [message] }) => message);
}
const bendsNear = (found, expected) => assert.ok(found.length === expected.length && found.every((bend, i) => Math.abs(bend - expected[i]) < 1e-6), `bends at ${found}, not ${expected}`);

describe('a design\'s measures', () => {
  test('bend where the formulas they are written as do, whichever those are', (t) => {
    const warned = warningsIn(t);
    const measures = measuresOf(designOf({
      '--kz-layout-narrow': 'min(45rem, 60vw)',
      '--kz-space-band': 'max(2rem, min(5rem, 10vw - 1rem), 6vw)',
      '--kz-space-component-gap': 'calc(1rem + 1vw)',
      // A step from one length to the next within a hundredth of a rem, on a window of 48rem.
      '--kz-layout-aside-min': 'clamp(14rem, 14rem + (100vw - 48rem) * 999, 18rem)',
    }));
    assert.deepEqual(warned(), []);
    assert.deepEqual(measures.wide.bends, []);
    bendsNear(measures.sideMargin.bends, [(1 - 0.4286) / 0.028571, (3 - 0.4286) / 0.028571]);
    bendsNear(measures.narrow.bends, [75]);
    bendsNear(measures.band.bends, [30, 60, 5 / 0.06]);
    bendsNear(measures.componentGap.bends, []);
    bendsNear(measures.asideLeast.bends, [48, 48 + 4 / 999]);
    near(measures.asideLeast.at(48 + 2 / 999), 16, 'half way up the step');
    near(measures.contentArea.at(60), 60 - 2 * (0.4286 + 2.8571 * 0.6), 'the content area between the side margins');
    near(measures.contentArea.at(200), 75, 'the content area at Wide');
  });

  test('take a curve as straight pieces, none a hundredth of a pixel off it and none below it', (t) => {
    const warned = warningsIn(t);
    const { heading2, body } = measuresOf(designOf());
    assert.deepEqual(warned(), [], 'every value of the default design is read');
    bendsNear(body.bends, [24.375, 90]);
    assert.ok(heading2.bends.length <= 10, `${heading2.bends.length} bends`);
    for (let window = 20; window < 120; window += 0.1) {
      const share = Math.min(1, Math.max(0, (window - 24.375) / 65.625));
      const drawn = (1.0625 + 0.125 * share) * (1.067 + 0.058 * share) ** 4;
      const off = heading2.at(window) - drawn;
      assert.ok(off > -1e-9 && off < 0.01 / 16, `${off} rem off at ${window}rem`);
    }
  });

  test('take the default design\'s value for one that cannot be read, with a warning that names it', (t) => {
    const warned = warningsIn(t);
    const design = designOf({ '--kz-layout-wide': '80em', '--kz-space-band': 'calc(1rem / (100vw - 48rem) * 1rem)', '--kz-type-base': 'var(--kz-type-base)', '--kz-layout-narrow': '40rem' });
    const measures = measuresOf(design);
    near(measures.wide.at(60), 75, 'Wide');
    near(measures.band.at(100), 5, 'the band');
    near(measures.heading2.at(20), 1.0625 * 1.067 ** 4, 'a size whose base comes back to itself');
    near(measures.narrow.at(60), 40, 'Narrow, the design\'s own');
    assert.deepEqual(warned().map((message) => /^Konzilo: the design's (--[\w-]+) /.exec(message)?.[1]), ['--kz-layout-wide', '--kz-space-band', '--kz-type-small-size', '--kz-type-heading-2-size', '--kz-type-heading-5-size']);
    assert.match(warned()[0], /^Konzilo: the design's --kz-layout-wide is given in em, .*, so Konzilo works out the widths of images with its default design's in its place\.$/);
    // Lengths that come to nothing between two windows tried, or bend without end, are read no further.
    const wild = designOf({ '--kz-layout-wide': 'calc(1rem * pow((tan(atan2(100vw, 1rem)) - 48.2) * (tan(atan2(100vw, 1rem)) - 48.8), 0.5))', '--kz-layout-narrow': 'calc(1rem * tan(tan(atan2(100vw, 1rem))))' });
    near(measuresOf(wild).wide.at(60), 75, 'Wide');
    assert.deepEqual(warned().slice(5).map((message) => /(--[\w-]+) (comes to no length|bends too often)/.exec(message)?.slice(1)), [['--kz-layout-wide', 'comes to no length'], ['--kz-layout-narrow', 'bends too often']]);
    // Each is told of once, however many images are drawn in the design.
    measuresOf(design);
    assert.equal(warned().length, 7);
  });
});

describe('the reading area\'s two columns', () => {
  const queries = (values) => readingColumnQueries(designOf(values));
  test('stand from the window on which Narrow, the column gap and the least Aside fit in the content area', () => {
    assert.deepEqual(queries(), ['(width >= 66.5775rem)']);
    // 45rem, 3rem and 14rem in the window less 2rem on each side.
    assert.deepEqual(queries({ '--kz-layout-side-margin': '2rem', '--kz-space-column-gap': '48px' }), ['(width >= 66rem)']);
    // Exactly as wide as Wide lets them be.
    assert.deepEqual(queries({ '--kz-layout-side-margin': '2rem', '--kz-space-column-gap': '3.6rem', '--kz-layout-wide': '62.6rem' }), ['(width >= 66.6rem)']);
  });
  test('stand on no window where Wide has no room for them, and up to one where the gap outgrows it', () => {
    assert.deepEqual(queries({ '--kz-layout-wide': '60rem' }), []);
    assert.deepEqual(queries({ '--kz-layout-side-margin': '0', '--kz-space-column-gap': '10vw', '--kz-layout-narrow': '40rem', '--kz-layout-aside-min': '10rem', '--kz-layout-wide': '60rem' }), ['(width >= 55.5556rem) and (width < 100rem)']);
  });
});
