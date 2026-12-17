// The budgets of ADR 0005: what the core's images and a site on a server are held to, each a limit
// that fails the run that breaks it, naming the budget, the measure and the limit. compose/budgets.json
// holds them, and ADR 0005 says them with the day they were set; the gate measures each image's size
// (acceptance/image-sizes.test.js), and the server test a site's start, idle memory, save to the
// public page and first byte (server/budgets.test.js). A budget met with room is lowered by a person,
// never raised to let a change through.

import { readFileSync } from 'node:fs';

// The budgets as compose/budgets.json holds them: { date, images: { platform, megabytes },
// server: { servers, type, content } }, `megabytes` each image's limit by its name, and `content`
// each measure's limits by the content they hold for, `demo` and a number of articles.
export const readBudgets = () => JSON.parse(readFileSync(new URL('../compose/budgets.json', import.meta.url), 'utf8'));

// What the server test measures, each by its key in compose/budgets.json, its words, its unit and
// the decimals it is said with.
export const MEASURES = Object.freeze([
  { key: 'start', name: 'the start', unit: 's', digits: 1 },
  { key: 'idleMemory', name: 'the idle memory', unit: 'MiB', digits: 0 },
  { key: 'saveToPublicPage', name: 'the save to the public page', unit: 's', digits: 1 },
  { key: 'firstByte', name: 'the first byte of a page', unit: 'ms', digits: 1 },
]);

const measureOf = (key) => MEASURES.find((one) => one.key === key) ?? (() => { throw new Error(`no measure ${key}`); })();

// `value` in `unit`, with `digits` decimals at most, its thousands apart by commas.
const said = (value, { unit, digits }) => `${value.toLocaleString('en-GB', { maximumFractionDigits: digits })} ${unit}`;

// The words a run fails with where the measure `key`, `value`, is over its limit in `limits`, or null
// where it holds, a measure at its limit among those.
export function brokenBudget(key, value, limits) {
  const measure = measureOf(key);
  const limit = limits[key];
  if (typeof limit !== 'number') throw new Error(`no budget of ${measure.name} among ${JSON.stringify(limits)}`);
  const rounded = Number(value.toFixed(measure.digits));
  if (rounded <= limit) return null;
  return `the budget of ${measure.name} is broken: ${said(rounded, measure)}, over its limit of ${said(limit, measure)}`;
}

// Each image of `sizes`, its name to its size in bytes, that is over its budget in `images`, the
// budgets' { platform, megabytes }, or has none, in the words the gate fails with: its size in
// megabytes of a million bytes, to a tenth, as a registry shows it, which a size at its budget to
// a tenth holds.
export function brokenImageBudgets(sizes, { platform, megabytes }) {
  const size = { unit: 'MB', digits: 1 };
  return Object.entries(sizes).flatMap(([name, bytes]) => {
    const measured = Number((bytes / 1e6).toFixed(size.digits));
    const limit = megabytes[name];
    if (typeof limit !== 'number') return [`${name} is ${said(measured, size)} for ${platform}, and has no budget in compose/budgets.json`];
    return measured > limit ? [`${name} is ${said(measured, size)} for ${platform}, over its budget of ${said(limit, size)}`] : [];
  });
}

// The budgets of the site the server test measures, from `budgets` as compose/budgets.json holds them
// and the test's `environment`: { servers, type, articles, content, limits }, the adapter and the
// server type they were set on, which every measured run takes; the articles the test adds beside
// the demo content, KONZILO_TEST_ARTICLES, none unless set, as a release sets it; the content in
// words; and each measure's limit. A number of articles the budgets have no limits for is refused.
export function serverBudgets({ server: { servers, type, content } }, environment) {
  const given = environment.KONZILO_TEST_ARTICLES || '';
  const counts = Object.keys(content).filter((key) => key !== 'demo');
  if (given !== '' && !counts.includes(given)) throw new Error(`KONZILO_TEST_ARTICLES is the number of articles the budgets are measured at beside the demo content, one of: ${counts.join(', ')}; or none, for the demo content alone`);
  const articles = Number(given || 0);
  return {
    servers,
    type,
    articles,
    content: articles === 0 ? 'the demo content' : `the demo content and ${articles.toLocaleString('en-GB')} articles`,
    limits: content[given || 'demo'],
  };
}

// Each measure of `measured`, its key to its value, beside its limit in `limits`, a line each, in
// the order of MEASURES, one not measured said so.
export function budgetReport(measured, limits) {
  return MEASURES.map((measure) => {
    const limit = said(limits[measure.key], measure);
    if (typeof measured[measure.key] !== 'number') return `${measure.name}: not measured, its limit ${limit}`;
    const value = Number(measured[measure.key].toFixed(measure.digits));
    return `${measure.name}: ${said(value, measure)}, ${value > limits[measure.key] ? 'over' : 'within'} its limit of ${limit}`;
  });
}
