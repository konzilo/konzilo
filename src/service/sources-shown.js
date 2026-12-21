// What an Admin's *Sources* page is shown of each data source the site description declares (ADR
// 0079): its runs, its settings, a secret one never shown back, only whether a value is kept,
// whether it is turned off, and its run held back; and what the *Publishing* page shows to everyone
// who may write of each source that fails or is stale.

import { failing, refusedOf, stale } from './source-records.js';

const NOTHING_REFUSED = Object.freeze({ posts: [], datasets: [] });

// A source's settings as the page is shown them, in the order declared: each { name, label,
// secret }, with `set`, whether a value is kept, for a secret one, and `value`, the value kept or
// '', for one that is not.
const settingsShown = (declared, kept) => declared.settings.map(({ name, label, secret }) => (secret
  ? { name, label, secret, set: typeof kept[name] === 'string' && kept[name] !== '' }
  : { name, label, secret, value: typeof kept[name] === 'string' ? kept[name] : '' }));

// A run held back as the page is shown it, without the answer it holds: { at, posts, datasets }, as
// source-records.js keeps them, or null.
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
