// The budgets of ADR 0005: what the core's images and a site on a server are held to, each a limit
// that fails the run that breaks it, naming the budget, the measure and the limit. compose/budgets.json
// holds them, and ADR 0005 says them with the day they were set; the gate measures each image's size
// (acceptance/image-sizes.test.js), and the server test a site's start, idle memory, save to the
// public page and first byte (server/budgets.test.js). A budget met with room is lowered by a person,
// never raised to let a change through.

import { readFileSync } from 'node:fs';

// The budgets as compose/budgets.json holds them: { setOn, images: { platform, megabytes },
// server: { servers, type, content } }, `setOn` the day they were set, `megabytes` each image's
// limit by its name, and `content` each measure's limits by the content they hold for, `demo` and
// a number of articles, each limit's key naming its unit.
export const readBudgets = () => JSON.parse(readFileSync(new URL('../compose/budgets.json', import.meta.url), 'utf8'));

// What the server test measures, each by its key in compose/budgets.json, which names its unit, its
// words, its unit's symbol, the decimals a measure is said with, and the margin its budget is set
// with above the highest of the runs that set it, as ADR 0005's *Budgets* says.
export const MEASURES = Object.freeze([
  { key: 'startSeconds', name: 'the start', unit: 's', digits: 1, margin: 1.5 },
  { key: 'idleMemoryMebibytes', name: 'the idle memory', unit: 'MiB', digits: 0, margin: 1.25 },
  { key: 'saveToPublicPageSeconds', name: 'the save to the public page', unit: 's', digits: 1, margin: 1.5 },
  { key: 'firstByteMilliseconds', name: 'the first byte of a page', unit: 'ms', digits: 1, margin: 1.5 },
]);

// An image's size, in megabytes of a million bytes, to a tenth, as a registry shows it, and the
// margin its budget is set with above it.
const IMAGE_SIZE = Object.freeze({ unit: 'MB', digits: 1, margin: 1.05 });

const measureOf = (key) => MEASURES.find((one) => one.key === key) ?? (() => { throw new Error(`no measure ${key}`); })();

// `value` in `unit`, with `digits` decimals at most, its thousands apart by commas.
const said = (value, { unit, digits }) => `${value.toLocaleString('en-GB', { maximumFractionDigits: digits })} ${unit}`;

// The limit `value` in `unit`, to the two significant figures a budget is set to at least, so that
// 8 ms is said 8.0 ms beside 7.7 ms, its thousands apart by commas.
export function limitSaid(value, unit) {
  const decimals = value > 0 ? Math.max(0, 1 - Math.floor(Math.log10(value))) : 0;
  return `${value.toLocaleString('en-GB', { minimumFractionDigits: decimals, maximumFractionDigits: Math.max(decimals, 3) })} ${unit}`;
}

// `value` rounded up to a whole number of `step`, past what binary fractions leave over, so that
// 79.99999999999999 steps is 80.
const upTo = (value, step) => Math.ceil(Number((value / step).toFixed(6))) * step;

// The budget of the measure `key` that the runs `values` set, each run's measure as its definition
// takes it: the highest of them, and its margin more, rounded up to two significant figures.
export function budgetFrom(key, values) {
  const { margin } = measureOf(key);
  if (values.length === 0) throw new Error(`no run sets the budget of ${measureOf(key).name}`);
  const wanted = Math.max(...values) * margin;
  const step = 10 ** (Math.floor(Math.log10(wanted)) - 1);
  return Number(upTo(wanted, step).toPrecision(2));
}

// The size budget of an image of `bytes`: its size to a tenth of a megabyte, and a twentieth more,
// rounded up to a whole megabyte.
export const imageBudgetFrom = (bytes) => upTo(Number((bytes / 1e6).toFixed(IMAGE_SIZE.digits)) * IMAGE_SIZE.margin, 1);

// `value`, a measure of `measure`, rounded as it is said, and whether that is over `limit`: a
// measure at its limit holds.
const against = (value, limit, measure) => {
  const rounded = Number(value.toFixed(measure.digits));
  return { rounded, over: rounded > limit };
};

// The words a run fails with where the measure `key`, `value`, is over its limit in `limits`, or null
// where it holds.
export function brokenBudget(key, value, limits) {
  const measure = measureOf(key);
  const limit = limits[key];
  if (typeof limit !== 'number') throw new Error(`no budget of ${measure.name} among ${JSON.stringify(limits)}`);
  const { rounded, over } = against(value, limit, measure);
  return over ? `the budget of ${measure.name} is broken: ${said(rounded, measure)}, over its limit of ${limitSaid(limit, measure.unit)}` : null;
}

// Each image of `sizes`, its name to its size in bytes, beside its budget in `images`, the
// budgets' { platform, megabytes }: { name, line, broken }, `line` its size and its budget in
// words and `broken` whether the gate fails on it, as it does on one over its budget or with none.
function imagesAgainst(sizes, { platform, megabytes }) {
  return Object.entries(sizes).map(([name, bytes]) => {
    const limit = megabytes[name];
    const { rounded, over } = against(bytes / 1e6, limit ?? 0, IMAGE_SIZE);
    const size = `${name} is ${said(rounded, IMAGE_SIZE)} for ${platform}`;
    if (typeof limit !== 'number') return { name, line: `${size}, and has no budget in compose/budgets.json`, broken: true };
    return { name, line: `${size}, ${over ? 'over' : 'within'} its budget of ${limitSaid(limit, IMAGE_SIZE.unit)}`, broken: over };
  });
}

// Each image of `sizes` that is over its budget in `images`, or has none, in the words the gate
// fails with.
export const brokenImageBudgets = (sizes, images) => imagesAgainst(sizes, images).filter(({ broken }) => broken).map(({ line }) => line);

// Each image of `sizes` beside its budget in `images`, a line each, in the order of `sizes`.
export const imageReport = (sizes, images) => imagesAgainst(sizes, images).map(({ line }) => line);

// The budgets of the site the server test measures, from `budgets` as compose/budgets.json holds them
// and the test's `environment`: { servers, type, articles, content, limits, unmeasured }, the adapter
// and the server type they were set on, which every measured run takes; the articles the test adds
// beside the demo content, KONZILO_TEST_ARTICLES, none unless set, as a release sets it; the content
// in words; each measure's limit; and, where the environment's KONZILO_TEST_SERVERS names another
// adapter or none, why the budgets are not measured there, else null. A number of articles the
// budgets have no limits for is refused.
export function serverBudgets({ server: { servers, type, content } }, environment) {
  const given = environment.KONZILO_TEST_ARTICLES || '';
  const counts = Object.keys(content).filter((key) => key !== 'demo');
  if (given !== '' && !counts.includes(given)) throw new Error(`KONZILO_TEST_ARTICLES is the number of articles the budgets are measured at beside the demo content, one of: ${counts.join(', ')}; or none, for the demo content alone`);
  const articles = Number(given || 0);
  const adapter = environment.KONZILO_TEST_SERVERS || '';
  return {
    servers,
    type,
    articles,
    content: articles === 0 ? 'the demo content' : `the demo content and ${articles.toLocaleString('en-GB')} articles`,
    limits: content[given || 'demo'],
    unmeasured: adapter === servers ? null : `the budgets are measured on ${type} alone, the server type they were set on, which KONZILO_TEST_SERVERS=${servers} makes (compose/budgets.json), and here KONZILO_TEST_SERVERS is ${adapter === '' ? 'not set' : adapter}`,
  };
}

// Each measure of `measured`, its key to its value, beside its limit in `limits`, a line each, in
// the order of MEASURES, one not measured said so.
export function budgetReport(measured, limits) {
  return MEASURES.map((measure) => {
    const limit = limitSaid(limits[measure.key], measure.unit);
    if (typeof measured[measure.key] !== 'number') return `${measure.name}: not measured, its limit ${limit}`;
    const { rounded, over } = against(measured[measure.key], limits[measure.key], measure);
    return `${measure.name}: ${said(rounded, measure)}, ${over ? 'over' : 'within'} its limit of ${limit}`;
  });
}
