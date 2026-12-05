// What an Admin's *Sources* page is shown of each data source the site description declares, and
// what it may save (ADR 0079): each source's settings, kept in the service's data and never in
// Git, as the mail settings are (ADR 0003), a secret one never shown back; whether it is turned
// off; and what the *Publishing* page shows to everyone who may write of each source that fails or
// is stale.

import { failing, refusedOf, stale } from './source-records.js';

// The longest value a setting may have: a key or an address, not a document.
const VALUE_AT_MOST = 4096;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const NOTHING_REFUSED = Object.freeze({ posts: [], datasets: [] });

// A source's settings as the page is shown them, in the order declared: each { name, label,
// secret }, with `set`, whether a value is kept, for a secret one, and `value`, the value kept or
// '', for one that is not.
const settingsShown = (declared, kept) => declared.settings.map(({ name, label, secret }) => (secret
  ? { name, label, secret, set: typeof kept[name] === 'string' && kept[name] !== '' }
  : { name, label, secret, value: typeof kept[name] === 'string' ? kept[name] : '' }));

// A run held back as the page is shown it, without the answer it holds: { at, posts: { count,
// total, titles }, datasets }, or null.
const heldShown = (held) => (held === null ? null : { at: held.at, posts: held.posts, datasets: held.datasets });

// What the page is shown: each source the site declares, in the order declared, { name, label,
// every, staleAfter, off, runAt, successAt, changeAt, failure, failing, stale, settings, held,
// refused }, `stale` at `now`, counted from `since`, when the service started, before a first
// success, and `refused` what the last build refused of what it wrote, as it wrote it, { posts,
// datasets } (refusedOf()). `records`: as sourceRecords() gives them. `record`: the last build's,
// as record.js reads it, or null.
export function sourcesShown({ records, site, record, now, since }) {
  const refused = refusedOf({ record, site });
  return {
    sources: Object.values(site.sources).map((declared) => {
      const kept = records.of(declared.name);
      return {
        name: declared.name,
        label: declared.label,
        every: declared.every,
        staleAfter: declared.staleAfter,
        off: kept.off,
        runAt: kept.runAt,
        successAt: kept.successAt,
        changeAt: kept.changeAt,
        failure: kept.failure,
        failing: failing(kept),
        stale: stale(kept, declared, now, since),
        settings: settingsShown(declared, kept.settings),
        held: heldShown(kept.held),
        refused: refused.get(declared.name) ?? NOTHING_REFUSED,
      };
    }),
  };
}

// What the *Publishing* page shows of the data sources, to everyone who may write: each that fails,
// is stale, or has a post or a dataset the last build refused as it wrote it, until that ends,
// { name, label, failure, stale, successAt, refused }, `failure` its last failure where it fails,
// else null. A source an Admin turned off shows none, since it runs not at all by an Admin's choice.
export function sourcesFailing({ records, site, record, now, since }) {
  return sourcesShown({ records, site, record, now, since }).sources
    .filter((one) => !one.off && (one.failing || one.stale || one.refused.posts.length > 0 || one.refused.datasets.length > 0))
    .map(({ name, label, failure, failing: fails, stale: old, successAt, refused }) => ({ name, label, failure: fails ? failure : null, stale: old, successAt, refused }));
}

// What an Admin saves of a source, `given`, { settings, off }, either left out to keep what is
// kept, checked against `declared`, its declaration, and `kept`, its settings as kept: { problems },
// by where each is, `settings.<name>` or `off`, or { settings, off }, what to keep. Each value is a
// text, trimmed, of no control character; a secret one left blank keeps its value, and one that is
// not secret is cleared. A setting the declaration no longer names is not kept.
export function checkSourceSettings(given, { declared, kept, off }) {
  if (!isObject(given)) return { problems: { '': 'malformed' } };
  const problems = {};
  const declaredOf = new Map(declared.settings.map((one) => [one.name, one]));
  const settings = Object.fromEntries(Object.entries(kept).filter(([name]) => declaredOf.has(name)));
  if (given.settings !== undefined && !isObject(given.settings)) problems.settings = 'malformed';
  for (const [name, value] of Object.entries(isObject(given.settings) ? given.settings : {})) {
    const setting = declaredOf.get(name);
    if (!setting) problems[`settings.${name}`] = 'unknown';
    else if (typeof value !== 'string' || /[\0-\x1f\x7f]/.test(value.trim())) problems[`settings.${name}`] = 'malformed';
    else if (value.trim().length > VALUE_AT_MOST) problems[`settings.${name}`] = 'too-long';
    else if (!(setting.secret && value.trim() === '')) settings[name] = value.trim();
  }
  if (given.off !== undefined && typeof given.off !== 'boolean') problems.off = 'malformed';
  if (Object.keys(problems).length > 0) return { problems };
  return { settings, off: given.off ?? off };
}
