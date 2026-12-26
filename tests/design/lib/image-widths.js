// How wide a design draws its pictures, worked out by hand from what its stylesheets do, apart from Konzilo's own
// arithmetic (src/design/images.js) and to be held against it; the designs it is held in; and what a `sizes` says.

import assert from 'node:assert/strict';
import { WIDEST } from '../../../src/astro/image-versions.js';
import { HERO_HEIGHTS } from '../../../src/design/images.js';
import { designWith } from './designs.js';
import { clampOf, fluid, MARGIN } from './measures.js';

/**
 * A design of these widths and spaces, its pictures where `hero` and `side` say, with the spaces it was made from, in
 * px, under `layout` and `gaps`.
 */
export function measured({ narrow = 720, wide = 1200, gaps = { component: [18, 20], column: [40, 50], band: [50, 80] }, hero = 'behind', side = 'start' } = {}) {
  const design = designWith({
    settings: { hero: { picture: hero, height: 'half', surface: 'none' }, section: { 'picture-side': side } },
    values: {
      '--kz-layout-narrow': `${narrow / 16}rem`, '--kz-layout-wide': `${wide / 16}rem`, '--kz-layout-side-margin': clampOf(MARGIN),
      '--kz-space-component-gap': clampOf(gaps.component), '--kz-space-column-gap': clampOf(gaps.column), '--kz-space-band': clampOf(gaps.band), '--kz-header-logo-height': '2.25rem',
    },
  });
  return { ...design, layout: { narrow, wide }, gaps };
}
const ROOMY = { component: [21, 24], column: [48, 60], band: [60, 96] };
const TIGHT = { component: [7, 8], column: [16, 20], band: [20, 32] };
// Designs far apart in width and space, one whose text may be wider than its content, a hero's picture in each place the
// design may put it, and a section's picture on each side.
export const DESIGNS = {
  default: measured(),
  other: measured({ narrow: 560, wide: 1440, gaps: ROOMY, hero: 'end', side: 'alternate' }),
  small: measured({ narrow: 480, wide: 800, gaps: TIGHT, hero: 'start-bleed', side: 'corners-bleed' }),
  large: measured({ narrow: 960, wide: 1800, hero: 'end-bleed', side: 'corners' }),
  inverted: measured({ narrow: 960, wide: 800, hero: 'start' }),
  none: measured({ hero: 'none' }),
};
// A camera's photo, 3:2, which a card's or a teaser's 16:9 crop draws as wide as its card, for a picture whose
// proportions a test's drawing does not turn on; a picture the CSS crops always has its own.
export const PHOTO = 1.5;
export const photos = (count) => Array(count).fill(PHOTO);

// The content area, a window less its side margins, 16 to 48 px each, at most Wide, and the reading column in it, at most
// Narrow. In px at a text size of 16.
export const contentArea = (r, px) => Math.min(px - 2 * fluid(MARGIN, px), r.layout.wide);
export const readingColumn = (r, px) => Math.min(contentArea(r, px), r.layout.narrow);
// A series of two items as its grid lays it out (cards.css): `auto-fill` tracks at
// least the greatest of its terms wide, `gap` apart, the item in the first. Two items are the widest a series draws an
// item at, whatever the number, since one item takes a third. The terms times 999 are the CSS's switches.
export function widestOfSeries(row, minimum, gap) {
  const two = (row - gap) * 0.99 / 2;
  const least = Math.max(two, Math.min(two, (3 * minimum + 2 * gap - row) * 999), Math.min(row, (2 * minimum + gap - row) * 999));
  const tracks = Math.max(1, Math.floor((row + gap) / (least + gap)));
  return (row - (tracks - 1) * gap) / tracks;
}
export const DRAWN = {
  // A body's figure stands in the reading column, at most its width.
  body: readingColumn,
  // A gallery in that column: its pictures in columns of at least 12rem, the component gap apart (core.css).
  gallery: (r, px) => widestOfSeries(readingColumn(r, px), 12 * 16, fluid(r.gaps.component, px)),
  // The lightbox fits the whole picture in the window, at most its width (modal.css).
  lightbox: (r, px) => px,
  // A hero's picture where the design puts it, a picture of 16:9 cropped to cover its box at the design's height in a
  // window `high` tall: behind its text the band, the window's width; beside it, half the
  // content area less half the column gap, out to the window's edge where it bleeds, and above the text on a window up
  // to 40rem, as wide as the content area or, bleeding, the window (hero.css); each as wide as its height makes a
  // picture of 16:9 where that is wider. With no picture in the design, a hero's picture stands at the end
  hero: (r, px, high = 900) => heroCovered(r, px, high, 16 / 9),
  // A card in a series across the content area, each at least 15rem, the column gap apart (cards.css).
  card: (r, px) => widestOfSeries(contentArea(r, px), 15 * 16, fluid(r.gaps.column, px)),
};

// The sizes of a `sizes`, split at the commas outside any parentheses.
export function sizesIn(sizes) {
  const all = [''];
  let depth = 0;
  for (const character of sizes) {
    depth += character === '(' ? 1 : character === ')' ? -1 : 0;
    if (character === ',' && depth === 0) all.push('');
    else all[all.length - 1] += character;
  }
  return all.map((one) => one.trim());
}

// A length a `sizes` holds, as a browser reads it in a window `px` wide and `high` tall: rem, vw, vh and px, added and
// taken away in calc(), and the least or the greatest of several in min() and max(), as the core writes a display
// width, min(…, 632px), and a picture cropped to cover a box as tall as a share of the window says max(…, 75vh). Read
// once, into a function of the window.
function lengthOf(text) {
  let at = 0;
  const space = () => { while (text[at] === ' ') at += 1; };
  const term = () => {
    space();
    const call = /^(calc|min|max)\(/.exec(text.slice(at));
    if (call) {
      at += call[0].length;
      const all = [expression()];
      for (space(); text[at] === ','; space()) {
        at += 1;
        all.push(expression());
      }
      assert.equal(text[at], ')', `a parenthesis closes ${call[1]}() in ${text}`);
      at += 1;
      if (call[1] === 'calc') return all[0];
      const pick = Math[call[1]];
      return (px, high) => pick(...all.map((one) => one(px, high)));
    }
    const unit = /^(-?[\d.]+)(rem|vw|vh|px)/.exec(text.slice(at));
    if (!unit) throw new Error(`not a length a sizes holds: ${text}`);
    at += unit[0].length;
    const number = Number(unit[1]);
    return { rem: () => number * 16, vw: (px) => number * px / 100, vh: (px, high) => number * high / 100, px: () => number }[unit[2]];
  };
  function expression() {
    let value = term();
    for (space(); text[at] === '+' || text[at] === '-'; space()) {
      const sign = text[at] === '-' ? -1 : 1;
      at += 1;
      const [before, next] = [value, term()];
      value = (px, high) => before(px, high) + sign * next(px, high);
    }
    return value;
  }
  const value = expression();
  assert.equal(at, text.length, `one length in ${text}`);
  return value;
}

// What a `sizes` says at a window `px` wide and `high` tall, read as a browser reads one: the first size whose condition
// holds.
const READ = new Map();
export function sizesAt(sizes, px, high = 900) {
  if (!READ.has(sizes)) {
    READ.set(sizes, sizesIn(sizes).map((size) => {
      const [, from, length] = /^\(min-width: ([\d.]+)rem\) (.+)$/.exec(size) ?? [undefined, 0, size];
      return { from: Number(from) * 16, length: lengthOf(length) };
    }));
  }
  const holds = READ.get(sizes).find(({ from }) => px >= from);
  if (!holds) throw new Error(`${sizes} says nothing for a window ${px}px wide`);
  return holds.length(px, high);
}

// The size of body text, from 17 px in a window of 390 px to 19 px in one of 1440 px, and a heading's or the small
// text's: the body's times the base of the scale to the power of its step, the base, too, a straight line, from 1.067 to
// 1.125.
export const share = (px) => Math.min(1, Math.max(0, (px - 390) / 1050));
export const bodySize = (px) => 17 + 2 * share(px);
export const scaleSize = (name, px) => bodySize(px) * (1.067 + 0.058 * share(px)) ** { 'heading-2': 4, 'heading-5': 1, small: -2 }[name];
export const gaps = (r, px) => ({ column: fluid(r.gaps.column, px), component: fluid(r.gaps.component, px) });
export const halfOf = (r, px) => (contentArea(r, px) - gaps(r, px).column) / 2;
// A section lays its picture beside its text from a window of 48rem, and its head beside an accordion from 60rem; a
// part of 2fr and 3fr takes three fifths (section.css).
export const sideBySide = (px) => px >= 48 * 16;

// An item of a series of `count` items in a row `row` wide, `gap` apart, as cards.css lays it out: its tracks at least
// the greatest of its terms, four, three or two shares of the row a hair under each, or the whole row, each switched
// on by its term times 999 once the row is short of so many items of 15rem; the number of items sets the shares: two
// for two, three for one, three, and 5, 6 or 9 more than a multiple of 12, four and then two for 4 more than a multiple
// of 6, and four and then three for any other.
export function seriesItem(row, gap, count) {
  const minimum = 15 * 16;
  const [four, three, two] = [4, 3, 2].map((k) => (row - (k - 1) * gap) * 0.99 / k);
  let [wide, middle] = [four, three];
  if (count % 6 === 4) middle = two;
  if (count === 1 || count === 3 || [5, 6, 9].includes(count % 12)) [wide, middle] = [three, three];
  if (count === 2) [wide, middle] = [two, two];
  const least = Math.max(wide, Math.min(middle, (4 * minimum + 3 * gap - row) * 999), Math.min(two, (3 * minimum + 2 * gap - row) * 999), Math.min(row, (2 * minimum + gap - row) * 999));
  const tracks = Math.max(1, Math.floor((row + gap) / (least + gap)));
  return (row - (tracks - 1) * gap) / tracks;
}

// The places a series of the directives stands in, each its row and its gap in a window `px` wide: across a band's
// content area; in a section's body beside its picture, beside a heading with a form, at Narrow, or in two columns of at
// least 18rem; and in an accordion in each of them but two columns, which holds none, or beside a section's head, whose
// answer stands 0.75em in from each edge, or 1.75em from its start where it is of questions, and whose series takes the
// component gap.
export function seriesPlaces(r, px) {
  const { column, component } = gaps(r, px);
  const area = contentArea(r, px);
  const body = bodySize(px);
  const share = sideBySide(px) ? (area - column) * 3 / 5 : area;
  const rows = [area, sideBySide(px) ? halfOf(r, px) : area, share, Math.min(area, r.layout.narrow)];
  // Where the design sets its pictures corner to corner, the text beside a cropped picture stands in half the content
  // area less the column gap (section.css).
  if (r.settings.section['picture-side'].startsWith('corners')) rows.push(sideBySide(px) ? area / 2 - column : area);
  return [
    ...rows.map((row) => [row, column]),
    [area >= 2 * 18 * 16 + column ? halfOf(r, px) : area, column],
    ...[...rows, px >= 60 * 16 ? (area - column) * 3 / 5 : area].flatMap((row) => [[row - 1.5 * body, component], [row - 2.5 * body, component]]),
  ];
}
export const widestItem = (r, px, count) => Math.max(...seriesPlaces(r, px).map(([row, gap]) => seriesItem(row, gap, count)));

// The places Konzilo knows a series stands in, each its row and its gap in a window `px` wide, by the
// section's rules (section.css): at the top of a section's body across the content area, as "Read more" and a page's
// loose blocks stand too; beside its photo, half the content area less half the column gap from 48rem; beside a photo
// corner to corner, half the content area less the column gap; after a form beside the heading, three fifths of the
// content area less the column gap from 48rem; at Narrow, as a centred section's, one with a form or a choice, and an
// article's reading column; and in a column of two of at least 18rem, body="columns". In an accordion in one of them,
// 1.5em narrower, or 2.5em where it is of questions, at the component gap; and an accordion alone beside a section's
// head stands in three fifths from 60rem (rule 4).
export function knownRow(r, px, place) {
  const { column, component } = gaps(r, px);
  const area = contentArea(r, px);
  const rows = {
    across: area,
    beside: sideBySide(px) ? halfOf(r, px) : area,
    corners: sideBySide(px) ? area / 2 - column : area,
    form: sideBySide(px) ? (area - column) * 3 / 5 : area,
    narrow: Math.min(area, r.layout.narrow),
    columns: area >= 2 * 18 * 16 + column ? halfOf(r, px) : area,
    head: px >= 60 * 16 ? (area - column) * 3 / 5 : area,
  };
  if (typeof place === 'string') return [rows[place], column];
  return [rows[place.accordion] - (place.questions ? 2.5 : 1.5) * bodySize(px), component];
}
export const KNOWN = [
  'across', 'beside', 'corners', 'form', 'narrow', 'columns',
  ...['across', 'beside', 'narrow', 'head'].flatMap((accordion) => [{ accordion }, { accordion, questions: true }]),
];

// Every place Konzilo knows a series stands in, in a design: each row a series stands in, beside a photo corner to
// corner only where the design sets its pictures so, and an accordion in each but a body in columns, which holds none,
// and alone beside a section's head, of plain answers and of questions.
export function knownPlaces(r) {
  const rows = ['across', 'beside', ...(r.settings.section['picture-side'].startsWith('corners') ? ['corners'] : []), 'form', 'narrow', 'columns'];
  return [...rows, ...[...rows.filter((row) => row !== 'columns'), 'head'].flatMap((accordion) => [{ accordion }, { accordion, questions: true }])];
}

// How wide a teaser of `presentation`, the `n`th of `count`, is drawn in a list `row` wide, where the list stands in no
// section's body in columns: featured by its list's own width, the column gap apart wherever it stands, and else as an
// item of a series of `count`, `gap` apart, the component gap in an accordion (post-list.css, cards.css).
export const teaserIn = (presentation, count, n, row, gap, r, px) => (presentation === 'featured' ? featuredItem(row, gaps(r, px).column, n === 0) : seriesItem(row, gap, count));
// The ladder's steps √2 apart from Narrow, below it too, and the cap.
export const ladderOf = (r) => [...Array.from({ length: 24 }, (_, k) => Math.round(r.layout.narrow * 2 ** ((k - 12) / 2))).filter((step) => step < WIDEST * 0.9), WIDEST];

// How wide the one teaser of a list that asked for one post is drawn in a list `row` wide, in cards and featured alike
// (post-list.css): its picture beside its words from a list of 40rem, half the list less half the column gap, and under
// it stacked as a card as wide as the list.
export const onePost = (row, column) => (row >= 40 * 16 ? (row - column) / 2 : row);

// The header's height at the most, in px (header.css): the taller of 4rem and its identity with 0.75rem above and below,
// and its 1px hairline, the identity the taller of the logo and a line of the name or the slogan, 0.66 of their size at
// its largest.
export const headerMost = (r) => Math.max(64, Math.max(36, 0.66 * scaleSize('heading-5', 1e5), 0.66 * scaleSize('small', 1e5)) + 24) + 1;

// A hero's picture beside its text at `place`, of proportions `ratio`, by the hero's share of the window's height, in a
// window `px` wide and `high` tall, as tall as its media: past 40rem the hero less its band space, and bleeding the hero
// and the header; above the text, at least 16:9 of its width, and the hero less its band space and the column gap, or
// bleeding, less one band space and with the header; the hero's text none (hero.css).
export function heroBesideAt(r, place, share, ratio, px, high) {
  const bleed = place.endsWith('-bleed');
  const whole = bleed ? px : contentArea(r, px);
  const header = bleed ? headerMost(r) : 0;
  const { column } = gaps(r, px);
  const band = fluid(r.gaps.band, px);
  if (px > 40 * 16) return Math.max(whole / 2 - column / 2, ratio * (bleed ? share * high + (1 - share) * header : share * high - 2 * band));
  return Math.max(whole, ratio * Math.max(whole * 9 / 16 + header, share * high - (bleed ? band - header : 2 * band) - column));
}
// A hero's picture where the design puts it, of proportions `ratio`, cropped to cover its box at the design's height:
// behind its text the band, the window's width and at least its share of the window's height, the header's not taken
// off; beside it as heroBesideAt() says, at the end where the design has no picture.
export function heroCovered(r, px, high, ratio) {
  const share = HERO_HEIGHTS[r.settings.hero.height] ?? 0;
  if (r.settings.hero.picture === 'behind') return Math.max(px, share * high * ratio);
  return heroBesideAt(r, r.settings.hero.picture === 'none' ? 'end' : r.settings.hero.picture, share, ratio, px, high);
}

// How wide the design's CSS draws each other picture it draws from a body, from the specs' words, in a window `px`
// wide and `high` tall: { picture, options, drawn }. `ratio` is a picture's width over its height. A picture cropped to
// cover its box is drawn as wide as the box, or as its height times the picture's proportions where that is wider: a
// hero's box at least its share of the window, the header's height not taken off, and the hero's text none; a
// section's photo beside its text up to a square and 85% of the window's height; and one corner to corner as tall as its
// band, up to 85% of the window's height beside text no taller.
export function otherPictures(r) {
  const area = (px) => contentArea(r, px);
  const column = (px) => gaps(r, px).column;
  const beside = (px, then) => (sideBySide(px) ? then : area(px));
  // A hero's text beside its picture, and the picture, from a window past 40rem (hero.css).
  const heroHalf = (px, whole) => (px > 40 * 16 ? whole / 2 - column(px) / 2 : whole);
  const side = r.settings.section['picture-side'];
  const heroBeside = (place, share, ratio) => (px, high) => heroBesideAt(r, place, share, ratio, px, high);
  const cropped = (ratio) => (px, high) => {
    if (!sideBySide(px)) return side === 'corners-bleed' ? px : area(px);
    if (side === 'corners') return Math.max(area(px) / 2, 0.85 * high * ratio);
    if (side === 'corners-bleed') return Math.max(px / 2, 0.85 * high * ratio);
    return Math.max(halfOf(r, px), ratio * Math.min(halfOf(r, px), 0.85 * high));
  };
  const pictures = [
    // A section's photo fills its media: beside the text half the content area less half the column gap, corner to
    // corner exactly half of it, or from the middle to the window's edge, and above the text on a narrower window the
    // content area's width or the window's (section.css), cropped to cover it beside the text.
    ...[1.5, 0.75, 16 / 9].map((ratio) => ({ picture: 'section-photo', options: { layout: 'cropped', ratio }, drawn: cropped(ratio) })),
    // A picture behind a band's text covers the band, as wide as the window, and in a hero as tall as its share.
    ...[[undefined, 0, 16 / 9], ['third', 1 / 3, 1.5], ['half', 1 / 2, 3], ['full', 1, 0.75], ['two-thirds', 2 / 3, 16 / 9]].map(([height, share, ratio]) => ({
      picture: 'band', options: { height, ratio }, drawn: (px, high) => Math.max(px, share * high * ratio),
    })),
    { picture: 'section-photo', options: { layout: 'badges' }, drawn: (px) => beside(px, halfOf(r, px)) },
    // Beside a form it is shown whole, at most 16rem wide, and 26rem beside the text.
    { picture: 'section-photo', options: { layout: 'offered' }, drawn: (px) => (sideBySide(px) ? Math.min(halfOf(r, px), 26 * 16) : Math.min(area(px), 16 * 16)) },
    // A figure in a section's body takes the body's width: across the content area, beside the picture, beside the
    // picture corner to corner, at Narrow, or in three fifths after a form beside the heading.
    { picture: 'section-body', options: { layout: 'across' }, drawn: area },
    { picture: 'section-body', options: { layout: 'beside' }, drawn: (px) => beside(px, halfOf(r, px)) },
    { picture: 'section-body', options: { layout: 'corners' }, drawn: (px) => beside(px, area(px) / 2 - column(px)) },
    { picture: 'section-body', options: { layout: 'narrow' }, drawn: (px) => Math.min(area(px), r.layout.narrow) },
    { picture: 'section-body', options: { layout: 'form' }, drawn: (px) => beside(px, (area(px) - column(px)) * 3 / 5) },
    ...['start', 'end', 'start-bleed', 'end-bleed'].flatMap((place) => [[undefined, 0, 1.5], ['half', 1 / 2, 1.5], ['full', 1, 16 / 9], ['third', 1 / 3, 3]].map(([height, share, ratio]) => ({
      picture: 'hero', options: { side: place, height, ratio }, drawn: heroBeside(place, share, ratio),
    }))),
    // A logo is 4rem high, its width by its proportions, at most 16rem and its text's width; a badge 4rem high, at most
    // 8rem wide (hero.css, section.css).
    ...[[0.5, undefined], [3, 'end'], [5, 'start-bleed'], [undefined, undefined]].map(([ratio, place]) => ({
      picture: 'hero-logo', options: { ratio, side: place }, drawn: (px) => Math.min(16 * 16, 4 * 16 * (ratio ?? Infinity), place ? heroHalf(px, area(px)) : area(px)),
    })),
    ...[0.5, 1.5, 3, undefined].map((ratio) => ({ picture: 'badge', options: { ratio }, drawn: () => Math.min(8 * 16, 4 * 16 * (ratio ?? Infinity)) })),
    // A logo in a list of logos is as high as the list's logos, 2.5rem on the narrowest window to 4.5rem at 90rem, and
    // at most four times as wide (logos.css).
    ...[0.5, 2, 6, undefined].map((ratio) => ({ picture: 'logo', options: { ratio }, drawn: (px) => fluid([40, 72], px) * Math.min(4, ratio ?? Infinity) })),
    // A card's symbol is shown whole in a box twice as wide as high at 1.25 times the size of a heading 2, or in a square
    // of 1.25em of the card's heading, a heading 5 (cards.css).
    ...[0.5, 1.5, 4, undefined].flatMap((ratio) => [
      { picture: 'symbol', options: { layout: 'item', ratio }, drawn: (px) => 1.25 * scaleSize('heading-2', px) * Math.min(2, ratio ?? Infinity) },
      { picture: 'symbol', options: { layout: 'heading', ratio }, drawn: (px) => 1.25 * scaleSize('heading-5', px) * Math.min(1, ratio ?? Infinity) },
    ]),
  ];
  return pictures;
}

// The widest an item of a series of `count` is drawn in any row up to `room` px wide, at either gap, by brute force.
export function widestWithin(r, px, room, count) {
  const { column, component } = gaps(r, px);
  let widest = 0;
  for (let row = Math.min(room, 100); row <= room; row += 0.25) for (const gap of [column, component]) widest = Math.max(widest, seriesItem(row, gap, count));
  return widest;
}

// `featured` lays out by its list's own width, wherever the list stands (post-list.css): one column under 32rem; from
// 32rem two, the latest across both; from 50rem three, the latest over two; the column gap apart.
export function featuredItem(row, gap, first) {
  if (row >= 50 * 16) return first ? 2 * (row - 2 * gap) / 3 + gap : (row - 2 * gap) / 3;
  if (row >= 32 * 16) return first ? row : (row - gap) / 2;
  return row;
}
// The places a post list stands in, each its row in a window `px` wide: only directly in a section, which the checks
// hold it to, since a part drawn from its tree cannot draw one, so a
// series' places but an accordion's: across a band's content area, as a page's loose blocks and a term's page put it
// too; in a section's body beside its picture, corner to corner where the design sets pictures so, after a form beside
// the heading, at Narrow, as an article's reading column is, and in two columns of at least 18rem.
export function listPlaces(r, px) {
  const area = contentArea(r, px);
  const { column } = gaps(r, px);
  const rows = [area, sideBySide(px) ? halfOf(r, px) : area, sideBySide(px) ? (area - column) * 3 / 5 : area, Math.min(area, r.layout.narrow), area >= 2 * 18 * 16 + column ? halfOf(r, px) : area];
  if (r.settings.section['picture-side'].startsWith('corners')) rows.push(sideBySide(px) ? area / 2 - column : area);
  return rows;
}
// The widest a teaser of each kind is drawn in any place a post list stands in, in a window `px` wide: one of a series
// of `count`, as cards and filtered draw them; the latest post of `featured` and another; and a lone teaser of `cards`,
// which fills its column beside a quotation (section.css, body="columns"), where an item of a series of one takes a
// third of its row.
export const widestTeaser = (r, px, count) => Math.max(...listPlaces(r, px).map((row) => seriesItem(row, gaps(r, px).column, count)));
// A row's picture in `rows`, its row the list's width (content-loop.css): 22% of the row, at least 5rem and at most
// 14rem, beside its words, and the row's own width on a window of 24rem or less, where it stacks; whatever the number
// of posts.
export const rowPicture = (row, px) => (px <= 24 * 16 ? row : Math.min(14 * 16, Math.max(5 * 16, 0.22 * row)));
// A document's cover in `rows`: in the same column, whole and as wide as it, and on a phone it stays beside
// its words, so never as wide as the row.
export const rowCover = (row) => Math.min(14 * 16, Math.max(5 * 16, 0.22 * row));
// A cover's proportions, an A4 page's, upright.
export const A4 = 210 / 297;
export const TEASERS = {
  ...Object.fromEntries([1, 2, 3, 4, 5, 7].map((count) => [`filtered-${count}`, (r, px) => widestTeaser(r, px, count)])),
  ...Object.fromEntries([1, 3, 7].map((count) => [`rows-${count}`, (r, px) => Math.max(...listPlaces(r, px).map((row) => rowPicture(row, px)))])),
  'rows-cover': (r, px) => Math.max(...listPlaces(r, px).map((row) => rowCover(row))),
  'featured-first': (r, px) => Math.max(...listPlaces(r, px).map((row) => featuredItem(row, gaps(r, px).column, true))),
  'featured-other': (r, px) => Math.max(...listPlaces(r, px).map((row) => featuredItem(row, gaps(r, px).column, false))),
  'cards-1': (r, px) => Math.max(widestTeaser(r, px, 1), contentArea(r, px) >= 2 * 18 * 16 + gaps(r, px).column ? halfOf(r, px) : contentArea(r, px)),
};
