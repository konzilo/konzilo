// The widths and sizes in which a site's design draws its images (ADR 0022, ADR 0100): each context
// of the core's, and each picture the core draws itself, from a body or through Astro's
// getImage(). A `sizes` says how wide the CSS draws the picture, worked out from the design's own
// values, and its widths are steps of one ladder.
//
// A `sizes` stands in the HTML, where no custom property reaches, so the core works it out. Each
// width here is a measure (lengths.js), a function of the window's width that is a straight line
// between its bends, so that a `sizes` says it exactly, one line for each stretch of windows. A
// picture the CSS crops to cover a box as tall as a share of the window is drawn wider where the
// box is taller than the picture's proportions, which a `sizes` says in vh (A picture cropped to
// cover its box, below).
//
// `design` is a whole one, { values, settings, assets }, everywhere here.

import { sizesNoWider, WIDEST } from '../astro/image-versions.js';
import { fixed, greatest, least, measured, measuresOf, sum, switched, times, WINDOW } from './lengths.js';

// The narrowest window a design is made for, in rem. Below it the narrowest stretch of a `sizes`
// goes on as it is, which says a little more than is drawn, since a clamp only stops a margin or a
// gap from shrinking further.
const NARROWEST = 20;
// A window as wide as the widest version of an image, in rem, where a length that goes on growing
// is taken for the most it comes to.
const WIDE = WIDEST / 16;

// `then` on a window of at least `rem`, or past it where `strict`, and `otherwise` on a narrower one.
const fromWindow = (rem, then, otherwise, options) => switched(WINDOW, fixed(rem), then, otherwise, options);
// The most a measure comes to.
const mostOf = ({ at, bends }) => Math.max(...[NARROWEST, ...bends.filter((window) => window > NARROWEST && window < WIDE), WIDE].map(at));

// ---------- A series' columns ----------

// The columns a series of `count` items steps down through as its row narrows (cards.css): two for
// two; three for one, three, and 5, 6 or 9 more than a multiple of 12; four and then two for 4
// more than a multiple of 6, which leaves no lone item where three would; four and then three for
// any other; and last one.
function columnSteps(count) {
  requireCount(count);
  if (count === 2) return [2, 1];
  if (count === 1 || count === 3 || [5, 6, 9].includes(count % 12)) return [3, 2, 1];
  return count % 6 === 4 ? [4, 2, 1] : [4, 3, 2, 1];
}
// A series has a whole number of items, at least one.
function requireCount(count) {
  if (!Number.isInteger(count) || count < 1) throw new Error(`a series of at least one item, not ${count}`);
}
// A k-th of a row `row` wide, its items `gap` apart.
const shareOf = (row, gap, k) => times(sum(row, times(gap, -(k - 1))), 1 / k);
// The factor by which a series' CSS turns a length into a switch (cards.css).
export const SWITCH = 999;
// The row from which the CSS lays out k columns of at least `minimum`, `gap` apart. It switches by a
// term times SWITCH, `(k × minimum + (k − 1) × gap − row) × 999`, which falls under a k-th of the
// row a hair before the row holds k columns: k columns where
// (km + (k − 1)g − row) × 999 ≤ (row − (k − 1)g) / k, so from row ≥ km × 999k / (999k + 1) + (k − 1)g,
// two from 2m × 1998/1999 + g.
const columnsFrom = (k, gap, minimum) => sum(fixed(k * minimum * (k * SWITCH) / (k * SWITCH + 1)), times(gap, k - 1));

// An item of a series of `count` items in a row `row` wide, `gap` apart, each column at least
// `minimum`. Where four fall to two, three stand for a sliver of a pixel between, narrower than
// two, which the series' width leaves out, since it says the wider.
function seriesItem(row, gap, count, minimum = CARD.minimum) {
  const switches = columnSteps(count).filter((k) => k > 1).reverse();
  return switches.reduce((drawn, k) => switched(row, columnsFrom(k, gap, minimum), shareOf(row, gap, k), drawn), row);
}
// The widest an item of a series of `count` is drawn in any row no wider than `room`, `gap` apart:
// the room's own item, or, where a row is narrower, the widest an item is just short of a switch
// to more columns, where it has fewer.
function seriesItemWithin(room, gap, count) {
  const steps = columnSteps(count);
  const peaks = steps.slice(0, -1).map((k, i) => shareOf(columnsFrom(k, gap, CARD.minimum), gap, steps[i + 1]));
  return greatest(least(room, greatest(...peaks)), seriesItem(room, gap, count));
}

// ---------- A picture cropped to cover its box ----------

// A picture the CSS crops to cover its box, by `object-fit: cover`, is drawn as wide as the box, or,
// where the box is taller than the picture's proportions, as wide as the box's height times them,
// `ratio` its width over its height. Where the box's height follows from the window's, a `sizes`
// says it in vh, which every engine reads in one, and which is never less than the svh the CSS
// sets the heights by. A drawing is then { box, tall }: `box` the box's width and `tall` its height
// times the picture's proportions, `vh` hundredths of the window's height and `base`, a width, at
// most `cap`, which is NONE where nothing caps it and 0 on windows where the CSS does not crop the
// picture.
const NONE = 1e5;
const isNone = (length) => length >= NONE / 100;
// The proportions of a picture the core crops so, which are never guessed: one from a body has the
// width and height the core writes on every raster image it makes, one made through getImage() its
// master's, and a band's or a hero's the width and height it requires with its versions.
const isRatio = (ratio) => ratio > 0 && Number.isFinite(ratio);
// A picture's proportions, its width over its height, from the two as an image's attributes, a
// component's props or a master give them, numbers or their text; undefined where either is
// missing or not more than nothing.
export function ratioFrom(wide, high) {
  const [w, h] = [Number(wide), Number(high)];
  return w > 0 && h > 0 ? w / h : undefined;
}
function proportions(ratio) {
  if (isRatio(ratio)) return ratio;
  throw new TypeError(`A picture the CSS crops to cover its box needs its proportions, its width over its height, to say how wide it is drawn, not ${ratio}`);
}
function covering(box, ratio, { vh = 0, base = fixed(0), cap = fixed(NONE) } = {}) {
  return { box, tall: { vh: vh * ratio, base: times(base, ratio), cap: times(cap, ratio) } };
}
const drawingOf = (drawn) => (drawn.box ? drawn : { box: drawn });

// ---------- Stretches and sizes ----------

// A number as a `sizes` writes it, to four decimals.
const written = (number) => String(Number(number.toFixed(4)));
// A stretch's width at a window.
const stretchAt = ({ slope, intercept }, window) => slope * window + intercept;
const floor = (number) => Math.floor(number * 1e4) / 1e4;
// The straight line `part` is from `from` to `to`, read a third and two thirds in.
function lineOf(part, from, to) {
  const [near, far] = [from + (to - from) / 3, from + 2 * (to - from) / 3];
  const slope = (part.at(far) - part.at(near)) / (far - near);
  return { slope, intercept: part.at(near) - slope * near };
}
const isSameLine = (one, other) => Math.abs(one.slope - other.slope) < 1e-7 && Math.abs(one.intercept - other.intercept) < 5e-4;

// The straight stretches of a drawing, from the narrowest window on, each { from, slope, intercept }
// of its box, `from` in rem, and where it covers its box, `tall`, the lines of its height's `base`
// and `cap` there.
function stretches(drawing) {
  const { box, tall } = drawingOf(drawing);
  const parts = tall ? [box, tall.base, tall.cap] : [box];
  // A clamp whose numbers are rounded may bend a hair past the narrowest window, which is no bend.
  const starts = [NARROWEST, ...[...new Set(parts.flatMap(({ bends }) => bends))].filter((window) => window > NARROWEST + 0.01).sort((a, b) => a - b)];
  const found = [];
  starts.forEach((from, i) => {
    const to = starts[i + 1] ?? from + 2;
    const middle = (from + to) / 2;
    const last = found.at(-1);
    // The stretch before goes on over this one: a height's to its end too.
    const goesOn = () => {
      if (tall) last.tall.to = to;
    };
    // Where two clamps end within a hundredth of a rem of each other, the stretch between them is a
    // sliver the one before it covers, its box to within a ten-thousandth of a rem and its height to
    // within a thousandth, a 60th of a pixel. One where a width jumps wider, as where two places a
    // series stands in change their columns together, it does not cover, and it stays.
    if (i > 0 && starts[i + 1] !== undefined && to - from < 0.01) {
      const lines = [last, ...(tall ? [last.tall.base, last.tall.cap] : [])];
      if (parts.every((part, j) => part.at(middle) <= stretchAt(lines[j], middle) + (j === 0 ? 1e-4 : 1e-3))) return goesOn();
    }
    const stretch = { from, ...lineOf(box, from, to) };
    if (tall) stretch.tall = { vh: tall.vh, base: lineOf(tall.base, from, to), cap: lineOf(tall.cap, from, to), to };
    // A bend of a part that leaves the whole straight, such as the content area reaching Wide under
    // Narrow, is none.
    if (last && isSameLine(last, stretch) && (!tall || (isSameLine(last.tall.base, stretch.tall.base) && isSameLine(last.tall.cap, stretch.tall.cap)))) return goesOn();
    found.push(stretch);
  });
  return found;
}

// A length a `sizes` holds: rem, vw, vh, or several in calc(), the ones added first. `slope` is the
// share of the window's width, `vh` hundredths of its height and `intercept` rem.
function lengthText({ slope, intercept, vh = 0 }) {
  const terms = [[slope * 100, 'vw'], [vh, 'vh'], [intercept, 'rem']].filter(([value]) => written(Math.abs(value)) !== '0');
  if (terms.length === 0) return '0rem';
  if (terms.length === 1) return `${written(terms[0][0])}${terms[0][1]}`;
  const ordered = [...terms.filter(([value]) => value > 0), ...terms.filter(([value]) => value < 0)];
  return `calc(${ordered.map(([value, unit], i) => (i === 0 ? `${written(value)}${unit}` : `${value < 0 ? '-' : '+'} ${written(Math.abs(value))}${unit}`)).join(' ')})`;
}

// Whether a stretch's picture can be drawn wider than its box: where the CSS crops it there and its
// height, at most its cap, can come to more than the box's width somewhere in the stretch.
function covers({ from, slope, intercept, tall }) {
  if (!tall) return false;
  const ends = [from, tall.to];
  const box = ends.map((window) => slope * window + intercept);
  const cap = ends.map((window) => stretchAt(tall.cap, window));
  if (cap.every((length, i) => length <= box[i] + 1e-6)) return false;
  return tall.vh > 0 || ends.some((window, i) => stretchAt(tall.base, window) > box[i] + 1e-6);
}

// A stretch's width as a `sizes` says it: its box's, or, where the picture may be drawn wider by its
// box's height, the greater of the two, max(box, min(cap, height)).
function sizeOf(stretch) {
  const box = lengthText(stretch);
  if (!covers(stretch)) return box;
  const { vh, base, cap } = stretch.tall;
  const height = lengthText({ ...base, vh });
  return `max(${box}, ${isNone(stretchAt(cap, stretch.from)) ? height : `min(${lengthText(cap)}, ${height})`})`;
}

// Chromium and WebKit tell a media query's length apart from a window's to about a 64th of a pixel,
// so the next window they all tell from an edge is a 32nd of a pixel past it, in rem.
const APART = 0.002;
// A drawing as a `sizes`, its widest windows first, each stretch from its window on by `min-width`,
// which every engine reads in a `sizes`, where a range such as `(width >= 40rem)` Safari has read
// only since 16.4, and whose text holds no angle bracket for a reader of the HTML to stop at. A
// stretch that goes on from the one before starts at its edge; one whose box starts wider or
// narrower than the one before, as a series' second column or a hero's picture beside its text
// past the window it stands above it on, starts APART on the side where the wider of the two holds,
// so that a `sizes` never says less than is drawn.
function sizesOf(drawing) {
  const found = stretches(drawing);
  return found.map((stretch, i) => {
    if (i === 0) return sizeOf(stretch);
    const [after, before] = [stretchAt(stretch, stretch.from), stretchAt(found[i - 1], stretch.from)];
    const edge = floor(stretch.from) + (Math.abs(after - before) < 1e-6 ? 0 : after > before ? -APART : APART);
    return `(min-width: ${written(edge)}rem) ${sizeOf(stretch)}`;
  }).reverse().join(', ');
}

// ---------- The lengths of the core's own CSS ----------

// What the core's CSS draws by lengths of its own, not of the design: a gallery's least column, and
// the aspect ratio it crops its pictures to.
export const GALLERY = Object.freeze({ minimum: 12, ratio: '4:3' });
// A series of cards' least column (cards.css). A card's picture has no one ratio: 16:9, `box` its
// height over its width, a person's square, and behind the text the card's own, at least `behind`
// rem high (card.css, cards.css), so the card crops it, and the image is not cropped to it.
export const CARD = Object.freeze({ minimum: 15, box: 9 / 16, person: 1, behind: 20 });
// The widest window, in rem, on which a hero's picture beside its text stands above it instead
// (hero.css).
export const HERO_STACKED = 40;
// A hero's least height, a share of the window's height less the header's, or of all of it under a
// header the page starts under, by its `height` (hero.css).
export const HERO_HEIGHTS = Object.freeze({ third: 1 / 3, half: 1 / 2, 'two-thirds': 2 / 3, full: 1 });

// ---------- The widths ----------

// Two widths within a tenth of each other are near duplicates, which a browser choosing between them
// gains nothing from (ADR 0022).
const NEAR = 0.9;

// The design's ladder of widths: steps a factor of √2 apart, two to each doubling, from Narrow, the
// reading column at its widest, so that a body's image on a wide screen is made at exactly its
// width at density 1 and 2; and the widest version the core makes.
function ladderOf(design) {
  const { narrow, wide } = measuresOf(design);
  const anchor = mostOf(least(narrow, wide)) * 16;
  const steps = [WIDEST];
  for (let k = -12; k < 12; k++) {
    const step = Math.round(anchor * 2 ** (k / 2));
    if (step >= 1 && step < WIDEST * NEAR) steps.push(step);
  }
  return [...new Set(steps)].sort((a, b) => a - b);
}

// The widths a picture made through Astro's getImage() asks for of a master `own` pixels wide,
// against near duplicates as versionWidths() is: none wider than the master, or than WIDEST where
// the master is wider, and in place of each width wider than it or within a tenth below it, that
// width once. versionWidths() applies the tenth only where a width asked for is wider than the
// master, which a body's image always asks for, with the lightbox's widths; this applies it whether
// or not, so that a teaser or an opening asks for the versions the core makes of the same master in
// a body, and shares its files. Where the master's width is not known, the widths as given.
export function masterWidths(widths, own) {
  if (!(own > 0)) return [...widths];
  const widest = Math.min(Math.round(own), WIDEST);
  const asked = [...new Set(widths.map(Math.round))].sort((a, b) => a - b);
  const kept = asked.filter((one) => one < widest * NEAR);
  return kept.length === asked.length ? kept : [...kept, widest];
}

// The widths of a picture drawn so: from the step that covers its box at the narrowest window at
// density 1 to the step that covers its widest drawing at density 2, or the widest step, which a
// drawing that grows with the window's height, or past the widest window, takes.
function widthsOf(drawing, steps) {
  const runs = stretches(drawing);
  // In pixels, to a thousandth, so that arithmetic's last digit does not take a step past the one a
  // width meets.
  const pixels = (rem) => Math.round(rem * 16 * 1000) / 1000;
  const narrowest = pixels(stretchAt(runs[0], NARROWEST));
  let widest = runs.at(-1).slope > 1e-9 ? Infinity : 0;
  runs.forEach((run, i) => {
    const ends = (line) => [stretchAt(line, run.from), stretchAt(line, runs[i + 1]?.from ?? run.from)];
    widest = Math.max(widest, ...ends(run));
    if (!covers(run)) return;
    if (run.tall.vh > 0 && isNone(stretchAt(run.tall.cap, run.from))) widest = Infinity;
    else widest = Math.max(widest, ...ends(run.tall.vh > 0 ? run.tall.cap : run.tall.base));
  });
  widest = pixels(widest);
  const first = steps.find((step) => step >= narrowest) ?? WIDEST;
  const last = steps.find((step) => step >= Math.min(2 * widest, WIDEST)) ?? WIDEST;
  return steps.filter((step) => step >= first && step <= last);
}
// A picture drawn so, as its widths on the design's ladder and its sizes.
const drawnPicture = (design, drawing) => ({ widths: widthsOf(drawing, ladderOf(design)), sizes: sizesOf(drawing) });

// ---------- The core's contexts ----------

// Half a row less half the gap, as two columns of it are, and as a hero's or a section's picture
// beside its text is.
const halfOf = (row, gap) => shareOf(row, gap, 2);

// The box of a hero's picture where the design puts it (hero.css): behind the text it covers the
// band, the window's width; beside it, half the content area less half the column gap, or from the
// middle to the window's edge where it bleeds; and on a window up to 40rem above the text, the
// content area's width or, bleeding, the window's. A design with no picture in its hero puts one a
// page gives at the end.
function heroPicture(place, contentArea, columnGap) {
  if (place === 'behind') return WINDOW;
  const whole = place.endsWith('-bleed') ? WINDOW : contentArea;
  return fromWindow(HERO_STACKED, halfOf(whole, columnGap), whole, { strict: true });
}

// The proportions the `hero` context counts its picture at: 16:9, cropped to cover the hero's box at
// the design's height, as an article's opening draws one, so that a hero the core draws loads a
// version that covers any picture no wider than 16:9, and at worst, for a photo of 3:2, one a step
// of the ladder wider than it needs.
export const HERO_CONTEXT_RATIO = 16 / 9;

// A hero's picture where the design puts it, of proportions `ratio`, cropped to cover its box at the
// design's height: behind its text as the band's, beside it as the hero's, at the end where the
// design's hero has no picture.
function heroDrawing(design, ratio) {
  const { picture, height } = design.settings.hero;
  return picture === 'behind' ? bandDrawing({ height, ratio }) : heroBeside(design, picture === 'none' ? 'end' : picture, { height, ratio });
}

// The widths, sizes and aspect ratio in which `design` draws an image, by the core's contexts, as
// konzilo({ images }) takes them (image-versions.js).
export function imageContexts(design) {
  const { contentArea, narrow, columnGap, componentGap } = measuresOf(design);
  const column = least(contentArea, narrow);
  const drawings = {
    // A body's figure, in the reading column: Narrow, or the content area where that is narrower.
    body: column,
    // A gallery in that column, at its widest column, two items' (a lone item takes a third).
    gallery: seriesItem(column, componentGap, 2, GALLERY.minimum),
    // The lightbox, which fits each picture whole in the window, so at most the window's width.
    lightbox: WINDOW,
    // A hero's picture where the design puts it, of 16:9.
    hero: heroDrawing(design, HERO_CONTEXT_RATIO),
    // A card in a series across the content area, at its widest column.
    card: seriesItem(contentArea, columnGap, 2),
  };
  const contexts = Object.fromEntries(Object.entries(drawings).map(([name, drawn]) => [name, drawnPicture(design, drawn)]));
  // A gallery's pictures are cropped to its ratio.
  contexts.gallery.ratio = GALLERY.ratio;
  return contexts;
}

// ---------- The places a series stands in ----------

// What the core's CSS draws these pictures by that the design does not hold. A section sets its
// picture beside its text from a window of `beside` rem, and its head beside an accordion from
// `wide` rem, in parts of 2fr and 3fr, `share` the second; a body in columns takes two of at least
// `columns` rem; and a photo it crops grows to fill no more than `most` of the window's height
// (section.css). An accordion's answer stands `padding` em from its edges together, `questions`
// where it is of questions (accordion.css).
export const SECTION = Object.freeze({ beside: 48, wide: 60, share: 3 / 5, columns: 18, most: 0.85 });
export const ACCORDION = Object.freeze({ padding: 1.5, questions: 2.5 });

// The design's `section.picture-side`, and whether it sets a section's cropped photo corner to corner
// (section.css).
const pictureSide = (design) => design.settings.section['picture-side'];
export const cornerToCorner = (design) => pictureSide(design).startsWith('corners');

// The text beside a picture a section crops corner to corner stands in half the content area less the
// column gap.
const besideCorners = (area, gap) => sum(times(area, 1 / 2), times(gap, -1));
// A column of a section's body in two, each at least 18rem where two fit, and else the whole content
// area (section.css, body="columns").
const inColumns = (area, gap) => switched(area, sum(fixed(2 * SECTION.columns), gap), halfOf(area, gap), area);

// The rows a series stands in at the top of a section's body, by the body's layout: `across` the
// content area, as the recommended reading and a page's loose blocks stand too; `beside` the photo, half the
// content area less half the column gap from 48rem; `corners`, beside a photo corner to corner,
// half the content area less the column gap; `form`, after a form beside the heading, three fifths
// of the content area less the column gap from 48rem; `narrow`, at Narrow, as a centred section's
// or one with a form or a choice and an article's reading column; `columns`, a column of a body in
// two, body="columns"; and `head`, where an accordion stands alone beside the section's head, three
// fifths from 60rem (section.css, rules 1 to 4).
export const SERIES_ROWS = Object.freeze(['across', 'beside', 'corners', 'form', 'narrow', 'columns', 'head']);
function bodyRow(design, layout) {
  const { contentArea: area, narrow, columnGap: gap } = measuresOf(design);
  const share = times(sum(area, times(gap, -1)), SECTION.share);
  switch (layout) {
    case 'across': return area;
    case 'beside': return fromWindow(SECTION.beside, halfOf(area, gap), area);
    case 'corners': return fromWindow(SECTION.beside, besideCorners(area, gap), area);
    case 'form': return fromWindow(SECTION.beside, share, area);
    case 'narrow': return least(area, narrow);
    case 'columns': return inColumns(area, gap);
    case 'head': return fromWindow(SECTION.wide, share, area);
    default: throw new Error(`a series stands in no place ${layout}: it stands ${SERIES_ROWS.join(', ')}, or in an accordion in one of them`);
  }
}
// A place a series stands in as its row and its gap: a place is one of SERIES_ROWS, or
// `{ accordion, questions }` in an accordion standing in one, whose answer stands 1.5em in from its
// edges, or 2.5em where it is of questions, and whose series takes the component gap
// (accordion.css, cards.css).
function rowAndGap(design, place) {
  const { columnGap, componentGap, body } = measuresOf(design);
  if (!place?.accordion) return [bodyRow(design, place), columnGap];
  const padding = place.questions ? ACCORDION.questions : ACCORDION.padding;
  return [sum(bodyRow(design, place.accordion), times(body, -padding)), componentGap];
}
// The parts a component draws what it holds in, by the names their renderer gives them: an
// accordion's answer, a tab's panel, a choice's panel, a fact box, a callout, a table of contents'
// flow, a hero's text and a list's intro.
const PARTS = Object.freeze(['accordion', 'tabs', 'choice', 'aside', 'callout', 'toc', 'hero', 'list']);

// Whether `place` is a place for a post list, as a component hands it on as it renders a block's
// slot, and the presentation there takes it as the prop `place`: one of SERIES_ROWS but `head`,
// beside which only an accordion stands; an accordion's answer in one of them but `columns`, which
// holds none, `{ accordion, questions }`; or the parts it stands within, from the outermost in,
// `{ within }`, each a name of PARTS or an item of a series of so many, `{ series: count }`.
export function isPlace(place) {
  if (typeof place === 'string') return SERIES_ROWS.includes(place) && place !== 'head';
  if (!place || typeof place !== 'object') return false;
  if (Object.hasOwn(place, 'within')) {
    return Array.isArray(place.within) && place.within.length > 0
      && place.within.every((part) => PARTS.includes(part) || (Number.isInteger(part?.series) && part.series >= 1));
  }
  return SERIES_ROWS.includes(place.accordion) && place.accordion !== 'columns' && [undefined, false, true].includes(place.questions);
}

// The rows of SERIES_ROWS a series itself stands in, in a design: every one but `head`, beside which
// only an accordion stands, and `corners` only where the design sets a section's cropped photo
// corner to corner.
const rowsIn = (design) => SERIES_ROWS.filter((row) => row !== 'head' && (row !== 'corners' || cornerToCorner(design)));

// The places a series of a component may stand in: each row a series stands in (rowsIn()); and an
// accordion in each but a body in columns, which holds none, and alone beside a section's head, of
// plain answers and of questions. Where nothing says which it stands in, a series' picture says the
// widest it is drawn in any of them, so that it never says less than is drawn. A post list stands
// only directly in a section, which the checks hold it to, so never in an accordion (`list`).
export function seriesPlaces(design, { list = false } = {}) {
  const rows = rowsIn(design);
  if (list) return rows;
  const accordions = [...rows.filter((row) => row !== 'columns'), 'head'].flatMap((accordion) => [{ accordion }, { accordion, questions: true }]);
  return [...rows, ...accordions];
}

// Whether a part stands where the places above are counted, `within` the parts it stands in from the
// outermost in: at the top of a section's body or a page's, or in an accordion that stands there.
const isCounted = (within) => within.length === 0 || (within.length === 1 && within[0] === 'accordion');

// How wide an item of a series of `count` items is drawn: in its `place`, where the part around it
// knows it; else the widest in any place a series, or a post list, stands in; and within a part
// deeper than those, whose place a renderer does not know, in any row the part leaves room for, at
// either gap, as an upper bound.
function seriesDrawn(design, count, { list = false, within = [], place } = {}) {
  if (place !== undefined) return seriesItem(...rowAndGap(design, place), count);
  if (isCounted(within)) return greatest(...seriesPlaces(design, { list }).map((one) => seriesItem(...rowAndGap(design, one), count)));
  const room = roomOf(design, within);
  const { columnGap, componentGap } = measuresOf(design);
  return greatest(seriesItemWithin(room, columnGap, count), seriesItemWithin(room, componentGap, count));
}

// How wide a part drawn within others, `within` them from the outermost in, may draw what it holds,
// at the most: a part stands within the content area; an accordion's answer stands 1.5em in from
// its edges; a card's, a step's or a reason's words in an item of its series, `{ series: count }`;
// and a tab, a choice's panel, a fact box, a callout, a hero's text, a list's intro and a table of
// contents' flow in the room they stand in (accordion.css, cards.css).
function roomOf(design, within = []) {
  const { contentArea, body } = measuresOf(design);
  return within.reduce((room, part, at) => {
    if (part === 'accordion') return sum(room, times(body, -ACCORDION.padding));
    if (part?.series) return seriesDrawn(design, part.series, { within: within.slice(0, at) });
    return room;
  }, contentArea);
}

// ---------- The pictures drawn from a body ----------

// A picture shown whole at a height, its width by its proportions, `ratio` its width over its height,
// at most `widest`: a hero's logo and a section's badge are 4rem high, at most 16rem and 8rem wide
// (hero.css, section.css); a logo in a list of logos is as high as the list's logos, a clamp of the
// window, at most four times as wide (logos.css); and a card's symbol is shown whole by the card,
// `symbol="item"`, in a box `itemBox` times as wide as high at `size` times the size of a heading
// 2, or in its heading in a square of `size` em of the card's heading, a heading 5 (cards.css).
export const LOGO = Object.freeze({ height: 4, widest: 16 });
export const BADGE = Object.freeze({ height: 4, widest: 8 });
export const LOGOS = Object.freeze({ height: 'clamp(2.5rem, 1.9286rem + 2.8571vw, 4.5rem)', widest: 4 });
export const SYMBOL = Object.freeze({ size: 1.25, itemBox: 2 });
// A picture a form offers beside it stands at most 16rem wide, and 26rem from a window of 48rem
// (section.css).
export const OFFER = Object.freeze({ narrow: 16, wide: 26 });
const whole = (height, ratio, widest) => times(height, Math.min(widest, isRatio(ratio) ? ratio : Infinity));
const LOGOS_HEIGHT = measured({ '--kz-logo-height': LOGOS.height }, '--kz-logo-height');

// The header's height at the most, in rem (header.css): the taller of 4rem and its identity with
// 0.75rem above and below, and its hairline; its identity at most the design's logo beside its
// name, or above it where the brand stands in a column, and its slogan beside them, or under them
// where the design puts it there, a line of words 0.66 of its size, the type at its largest. A site
// with no logo, name or slogan has a lower one.
export const HEADER = Object.freeze({ least: 4, padding: 0.75, hairline: 0.0625, cap: 0.66, gap: 0.5 });
function headerMost(design) {
  const { header } = design.settings;
  const measures = measuresOf(design);
  const logo = mostOf(measures.logo);
  const name = mostOf(measures.heading5) * HEADER.cap;
  const slogan = mostOf(measures.small) * HEADER.cap;
  const brand = header.identity === 'both' && header['brand-axis'] === 'column' ? logo + HEADER.gap + name : Math.max(logo, name);
  const identity = header['slogan-place'] === 'below' ? brand + HEADER.gap + slogan : Math.max(brand, slogan);
  return Math.max(HEADER.least, identity + 2 * HEADER.padding) + HEADER.hairline;
}

// A picture behind a band's text covers the band (band.css): as wide as the window, and, in a hero of
// a height, at least that share of the window's height, so as wide as its proportions make that
// where they are wider than the band's.
function bandDrawing({ height, ratio } = {}) {
  const share = HERO_HEIGHTS[height];
  return share ? covering(WINDOW, proportions(ratio), { vh: 100 * share }) : WINDOW;
}

// A hero's picture beside its text covers its media (hero.css), as wide as heroPicture() says. On a
// window past 40rem the media is as tall as the hero's row, at least the hero's height less its
// band space above and below, and bleeding, out over that space and the header's height above it;
// on a narrower one it stands in the row above the text, at least 16:9 of its width, and what the
// text leaves of the hero's height less the band space and the column gap under it, and bleeding,
// out over the band space and the header above it. The header's height is its most (headerMost()),
// the hero's the window's share without the header taken off, and the text's none, so that a `sizes`
// says no less than is drawn where the text fits the hero.
function heroBeside(design, side, { height, ratio } = {}) {
  const { contentArea, columnGap, band } = measuresOf(design);
  const bleeds = side.endsWith('-bleed');
  const width = bleeds ? WINDOW : contentArea;
  const wideBy = proportions(ratio);
  const share = HERO_HEIGHTS[height] ?? 0;
  const header = fixed(bleeds ? headerMost(design) : 0);
  const stacked = (then, otherwise) => fromWindow(HERO_STACKED, otherwise, then, { strict: true });
  const above = stacked(times(sum(times(width, 9 / 16), header), wideBy), fixed(0));
  const beside = bleeds ? times(header, 1 - share) : times(band, -2);
  const over = bleeds ? sum(header, times(band, -1), times(columnGap, -1)) : sum(times(band, -2), times(columnGap, -1));
  return covering(greatest(heroPicture(side, contentArea, columnGap), above), wideBy, { vh: 100 * share, base: stacked(over, beside) });
}

// How wide the core's CSS draws each picture it draws from a body or a teaser, and whether that is
// at most the picture's own width, its display width where the editor gave it one (`capped`), or
// stretched to its box whatever that is.
function pictureDrawing(design, picture, { layout, side, ratio, height, count, behind = false, person = false, list = false, within = [], place } = {}) {
  const { contentArea: area, narrow, columnGap: gap, heading2, heading5 } = measuresOf(design);
  const beside = (then, otherwise = area) => fromWindow(SECTION.beside, then, otherwise);
  const half = halfOf(area, gap);
  switch (picture) {
    // A picture behind a band's text.
    case 'band': return { drawn: bandDrawing({ height, ratio }) };
    // A section's photo fills its media (section.css): beside the text half the content area less
    // half the column gap, and corner to corner, which the section does to a picture neither a form
    // offers nor badges stand with, exactly half of it, or from the middle to the window's edge;
    // above the text, on a narrower window, the content area's width or, bleeding, the window's. One
    // a form offers is shown whole at most so wide. Beside the text a photo it crops covers a box
    // that grows with the text, up to a square and 85svh, and corner to corner as tall as its band,
    // which beside text no taller is up to 85svh.
    case 'section-photo': {
      if (layout === 'offered') return { drawn: beside(least(half, fixed(OFFER.wide)), least(area, fixed(OFFER.narrow))), capped: true };
      if (layout !== 'cropped') return { drawn: beside(half) };
      const wideBy = proportions(ratio);
      const crop = (box, cap) => covering(box, wideBy, { vh: 100 * SECTION.most, cap: beside(cap, fixed(0)) });
      if (pictureSide(design) === 'corners') return { drawn: crop(beside(times(area, 1 / 2)), fixed(NONE)) };
      if (pictureSide(design) === 'corners-bleed') return { drawn: crop(beside(times(WINDOW, 1 / 2), WINDOW), fixed(NONE)) };
      return { drawn: crop(beside(half), half) };
    }
    // A figure in a section's body is drawn at most its width and the body's: across the content
    // area, beside the picture, beside a picture corner to corner, at Narrow, or in three fifths
    // after a form beside the heading (section.css).
    case 'section-body': {
      const bodies = {
        across: area,
        beside: beside(half),
        corners: beside(besideCorners(area, gap)),
        narrow: least(area, narrow),
        form: beside(times(sum(area, times(gap, -1)), SECTION.share)),
      };
      if (!Object.hasOwn(bodies, layout)) throw new Error(`a section's body stands ${Object.keys(bodies).join(', ')}, not ${layout}`);
      return { drawn: bodies[layout], capped: true };
    }
    // A figure a component passes through as the core wrote it, in a part drawn from its tree, at
    // most its width and the room the part leaves it.
    case 'figure': return { drawn: roomOf(design, within), capped: true };
    // A card's picture fills its item of a series of `count`: cropped to 16:9 of its width, a
    // person's portrait to a square, or behind its text, to the card, at least 20rem high (card.css,
    // cards.css).
    case 'series': {
      const item = seriesDrawn(design, count, { list, within, place });
      const wideBy = proportions(ratio);
      return { drawn: behind ? greatest(item, fixed(CARD.behind * wideBy)) : times(item, Math.max(1, wideBy * (person ? CARD.person : CARD.box))) };
    }
    // A hero's picture beside its text fills its media (hero.css).
    case 'hero': return { drawn: heroBeside(design, side ?? 'end', { height, ratio }) };
    case 'hero-logo': return { drawn: least(whole(fixed(LOGO.height), ratio, LOGO.widest / LOGO.height), side ? heroPicture('end', area, gap) : area), capped: true };
    case 'badge': return { drawn: whole(fixed(BADGE.height), ratio, BADGE.widest / BADGE.height), capped: true };
    case 'logo': return { drawn: whole(LOGOS_HEIGHT, ratio, LOGOS.widest) };
    case 'symbol': {
      const inHeading = layout === 'heading';
      return { drawn: whole(times(inHeading ? heading5 : heading2, SYMBOL.size), ratio, inHeading ? 1 : SYMBOL.itemBox) };
    }
    default: throw new Error(`the core draws no picture ${picture} from a body`);
  }
}

// The `sizes` of a picture the core draws itself, the width its CSS draws it at, in place of the
// body's, which every image in a body has: `band`, behind a band's text, by the hero's `height`
// where it stands in a hero; `section-photo`, by its `layout`, `cropped`, `badges` or `offered`;
// `section-body`, a figure in a section's body, by the body's `layout`, `across`, `beside`,
// `corners`, `narrow` or `form`; `figure`, a figure a component passes through, by the parts it
// stands `within`; `series`, a card's picture, by its series' `count`, whether it stands `behind`
// the text or is a `person`'s portrait, its `place` or the parts it stands `within`, and `list` for
// a post list's teaser; `hero`, a hero's picture beside its text, by its `side` and the hero's
// `height`; `hero-logo` and `badge`, by the picture's `ratio` and, for a logo, whether the hero has
// a picture at its `side`; `logo`, in a list of logos, by its `ratio`; and `symbol`, a card's, by
// its `layout`, `item` or `heading`.
//
// `ratio` is the picture's width over its height. A picture the CSS crops to cover its box requires
// it, `band` in a hero of a height, `section-photo` `cropped`, `series` and `hero`; where the CSS
// shows a picture whole and it is not known, the sizes says the widest the CSS allows. `display` is
// the display width the editor gave it, in pixels, which each size is no wider than where the CSS
// draws the picture no wider than its own width.
export function pictureSizes(design, picture, { display = null, ...options } = {}) {
  const { sizes, capped } = keptOf(design, [picture, options], () => {
    const { drawn, capped = false } = pictureDrawing(design, picture, options);
    return { sizes: sizesOf(drawn), capped };
  });
  return capped && display ? sizesNoWider(sizes, display) : sizes;
}

// What `work` gives for a design by `key`, worked out once: a site draws the same few pictures, a
// card's in a series of three, on page after page, and the widest of every place a series stands in
// takes milliseconds. Like its measures, a design is not changed once it is made.
const KEPT = new WeakMap();
function keptOf(design, key, work) {
  if (!KEPT.has(design)) KEPT.set(design, new Map());
  const [kept, name] = [KEPT.get(design), JSON.stringify(key)];
  if (!kept.has(name)) kept.set(name, work());
  return kept.get(name);
}

// The display width the editor gave a picture, which the core writes into each of its `sizes` as
// min(…, <n>px) (sizesNoWider()), or null.
function displayWidthOf(sizes) {
  const found = /,\s*(\d+(?:\.\d+)?)px\)\s*$/.exec(String(sizes ?? ''));
  return found ? Number(found[1]) : null;
}

// The sizes of the width the design draws a picture at, as an image's attributes, `image`, in place
// of the body's: pictureSizes() with the picture's proportions from its width and height, and its
// display width from its sizes, which the core writes on every raster image it makes. Nothing for a
// picture with no versions, such as an SVG, which keeps what the core wrote.
export function imageSizes(image, design, picture, options = {}) {
  const { srcset, sizes, width, height } = image ?? {};
  if (!srcset) return {};
  return { sizes: pictureSizes(design, picture, { ...options, ratio: ratioFrom(width, height), display: displayWidthOf(sizes) }) };
}

// The `sizes` of a picture behind a band's text, whatever the design: the band's width, the window's,
// and in a hero of a `height`, `third`, `half`, `two-thirds` or `full`, as wide as its `ratio` makes
// that share of the window's height where that is wider, which such a hero requires.
export const bandPictureSizes = (options) => sizesOf(bandDrawing(options));

// The proportions of the picture a `Band` or a `Hero` is given versions of, from the width and height
// it requires with a `srcset`: its sizes follows them where the band is taller than they are. None
// without a `srcset`.
export function bandPictureRatio(component, { srcset, pictureWidth, pictureHeight }) {
  if (!srcset) return undefined;
  const ratio = ratioFrom(pictureWidth, pictureHeight);
  if (ratio !== undefined) return ratio;
  throw new TypeError(`A ${component} given a srcset requires pictureWidth and pictureHeight, its picture's own width and height, by which it works out the picture's sizes: give them from Astro's getImage(), as image.attributes.width and image.attributes.height`);
}

// ---------- The pictures made through getImage() ----------

// The widths and sizes, { widths, sizes }, of a picture that fills an item of a series of `count`
// items, as a card's picture in `:::cards` or a post list's teaser: the widest its item is drawn in
// any place a series stands in, at each window, or in its `place`, as wide as its `ratio` makes its
// crop. `list`: a post list's, whose places leave out an accordion's; `person`: a person's portrait,
// which its card crops to a square. Null where its `ratio` is not given: a picture made through
// getImage() is a master, whose proportions Astro's import gives, and one that is not is made in no
// versions and written as given.
export function seriesPicture(design, count, options = {}) {
  requireCount(count);
  return isRatio(options.ratio) ? drawnPicture(design, pictureDrawing(design, 'series', { ...options, count }).drawn) : null;
}

// The widths and sizes of a hero's picture where the design puts it, as an article's opening makes
// its main image: behind its text as the band's, beside it as the hero's, by the design's hero
// height and the picture's `ratio`; null where it is not given, as seriesPicture().
export const heroPictureOf = (design, { ratio } = {}) => (isRatio(ratio) ? drawnPicture(design, heroDrawing(design, ratio)) : null);

// ---------- A post list's teasers ----------

// `featured` lays out by its list's own width, by container queries (post-list.css): one column under
// `two` rem; from it two, the latest across both; from `three` rem three, the latest over two; the
// column gap apart wherever it stands.
export const FEATURED = Object.freeze({ two: 32, three: 50 });
function featuredItem(row, gap, first) {
  const two = first ? row : shareOf(row, gap, 2);
  const three = first ? sum(times(shareOf(row, gap, 3), 2), gap) : shareOf(row, gap, 3);
  return switched(row, fixed(FEATURED.three), three, switched(row, fixed(FEATURED.two), two, row));
}
// A list that asked for one post, or found one in all, in `cards` or `featured`, draws its teaser
// across the list's own width, by a container query (post-list.css): its picture beside its text
// from `beside` rem, each half the list less half the column gap, and under it stacked as a card as
// wide as the list.
export const ONE_POST = Object.freeze({ beside: 40 });
const onePostItem = (row, gap) => switched(row, fixed(ONE_POST.beside), halfOf(row, gap), row);

// A row of `rows` draws its picture at its start, the row as wide as the list (content-loop.css):
// `share` of the row, at least `least` and at most `most` rem, beside its words, and as wide as the
// row on a window of `stacked` rem or less, where the row stacks; its box is 3:2, `box` its height
// over its width. A document's cover there stands in the column alone, whole at its own proportions
// and as wide as the column, and on a phone it stays beside the words rather than stacking over
// them, so it is never as wide as the row.
export const ROW = Object.freeze({ least: 5, share: 0.22, most: 14, stacked: 24, box: 2 / 3 });
const rowColumn = (row) => least(fixed(ROW.most), greatest(fixed(ROW.least), times(row, ROW.share)));
const rowPicture = (row) => fromWindow(ROW.stacked, rowColumn(row), row, { strict: true });

// The widths and sizes of each teaser's picture in a post list of `count` posts as `presentation`
// draws it, `cards`, `featured`, `filtered` or `rows`, one for each teaser, in order. `ratios` is
// each picture's width over its height; null for a teaser whose picture's is not given, as
// seriesPicture().
//
// - In `cards` and `filtered` a picture fills an item of a series of `count`, every teaser counted,
//   the ones a filtered list's pills hide too; but a lone teaser of `cards` fills its column beside a
//   quotation (section.css, body="columns"). In `featured` the latest post and the others follow the
//   list's own columns. Each is cropped to 16:9 of its width, so as wide as its proportions make that.
// - In `rows` each row's picture stands at its start, small, whatever the number of posts, by the
//   list's width, cropped to 3:2 (ROW); a document's cover there, where `covers` says so of the
//   teaser, as wide as that column at every window, uncropped.
// - `place` is where the list stands, as isPlace() has it. Where it is known, as a section knows its
//   body's, each picture says the width it is drawn at there. Where it is not, the widest it is drawn
//   in any place a post list stands in. Within an item, `{ within }`, what a series says there: in an
//   accordion at the top of a body the widest of every place an accordion stands in, and deeper, the
//   room's upper bound.
// - `number` is 1 where the list draws one post as its whole, since it asked for one or found one: in
//   `cards` and `featured` its one teaser goes across its own width, its picture beside its words from
//   ONE_POST.beside rem.
export function teaserPictures(design, presentation, count, ratios = [], { place, number, covers = [] } = {}) {
  if (count < 1) return [];
  const crop = (drawn, at, box = CARD.box) => (isRatio(ratios[at]) ? drawnPicture(design, times(drawn, Math.max(1, ratios[at] * box))) : null);
  const each = (made) => Array.from({ length: count }, (_, at) => made(at));
  if (presentation === 'rows') {
    const drawn = byListWidth(design, place, rowPicture, 0);
    const cover = covers.some(Boolean) ? drawnPicture(design, byListWidth(design, place, rowColumn, 0)) : null;
    return each((at) => (covers[at] ? cover : crop(drawn, at, ROW.box)));
  }
  if (number === 1 && count === 1 && ['cards', 'featured'].includes(presentation)) return [crop(byListWidth(design, place, onePostItem, ONE_POST.beside), 0)];
  if (presentation === 'featured') {
    const [first, other] = [true, false].map((latest) => byListWidth(design, place, (row, gap) => featuredItem(row, gap, latest), latest ? FEATURED.three : FEATURED.two));
    return each((at) => crop(at === 0 ? first : other, at));
  }
  if (!['cards', 'filtered'].includes(presentation)) throw new Error(`the core has no post-list presentation ${presentation}`);
  const drawn = teaserDrawn(design, presentation, count, place);
  return each((at) => crop(drawn, at));
}
// How wide a teaser of `cards` or `filtered` is drawn: as an item of its series, but a lone teaser of
// `cards`, which fills a column of a body in two, in that place, and where its place is not known,
// the wider of the two. Within an item, a list draws its teasers as a series of a component there.
function teaserDrawn(design, presentation, count, place) {
  if (place?.within) return seriesDrawn(design, count, { within: place.within });
  const series = seriesDrawn(design, count, { list: true, place });
  if (presentation !== 'cards' || count !== 1) return series;
  const [column] = rowAndGap(design, 'columns');
  if (place === undefined) return greatest(series, column);
  return place === 'columns' ? column : series;
}
// How wide a teaser laid out by its list's own width is drawn, `item(row, gap)` in a list `row` wide,
// the column gap apart wherever it stands: in its place; where it is not known, the widest of every
// place a post list stands in; within an item counted among a series' places, an accordion at the
// top of a body, the widest of those places, accordions' among them; and deeper, the widest in any
// list no wider than its room, the room's own or, where the list is narrower, just short of `widest`
// rem, the width from which the teaser shares its row, as the latest post with two, another with
// one, or the one post's picture with its text.
function byListWidth(design, place, item, widest) {
  const { columnGap } = measuresOf(design);
  const within = place?.within;
  if (within && !isCounted(within)) {
    const room = roomOf(design, within);
    return greatest(least(room, fixed(widest)), item(room, columnGap));
  }
  const places = within ? seriesPlaces(design) : place === undefined ? seriesPlaces(design, { list: true }) : [place];
  return greatest(...places.map((one) => item(rowAndGap(design, one)[0], columnGap)));
}

// ---------- A term's portrait ----------

// A term's image, such as an author's portrait, is drawn round in a square box (portrait.css): on its
// term's page over its name, `term` rem, and in an article's byline before the author's name,
// `byline` rem.
export const PORTRAIT = Object.freeze({ term: 6, byline: 1.5 });

// The widths and sizes of a term's portrait in `place`, `term` or `byline`, made through getImage():
// its square box, cropped to cover it, so as wide as the picture's proportions, `ratio`, make that;
// null where they are not given, as seriesPicture().
export function portraitPictureOf(design, place, { ratio } = {}) {
  if (!Object.hasOwn(PORTRAIT, place)) throw new Error(`a portrait stands on a term's page, term, or in a byline, byline, not ${place}`);
  return isRatio(ratio) ? drawnPicture(design, times(fixed(PORTRAIT[place]), Math.max(1, ratio))) : null;
}
