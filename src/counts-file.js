// A file of counts, as a log that keeps nothing of the visitor holds them: the log of addresses
// not found (ADR 0040, src/not-found-counts.js) and the log of searches without results (ADR 0053,
// src/service/searches-without-results.js). One file holds the entries under `name`,
//
//   {"<name>": {"<key>": {"count": <times>, "last": <unix time>, …}}}
//
// with whatever else the one keeping them keeps beside. An entry goes `keptFor` seconds after it
// was last counted, and of more than `atMost` the least recently counted go first. It imports
// nothing but Node's own, so that the builder, which has no service, keeps counts with it too.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const byKey = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Entries `[key, entry]` most counted first, the most recently counted first among as many, and
 * then by key, as a page lists them.
 */
export const mostFirst = (entries) => [...entries].sort(([a, x], [b, y]) => y.count - x.count || y.last - x.last || byKey(a, b));

/**
 * The counts kept under `name` in a file. `extra(key, entry)`: what an entry keeps beside its count
 * and its last time, `{}` for nothing, or null for a key that is no entry's. `keptFor`: seconds an
 * entry is kept after it was last counted. `atMost`: the most entries kept.
 *
 * Gives { read(file), write(file, counts, rest), kept(counts, now) }.
 */
export function countsFile({ name, extra = () => ({}), keptFor, atMost }) {
  return {
    /** What `file` holds: { [name]: counts, ...the rest }, its counts without what is no entry. */
    read(file) {
      let given;
      try {
        given = JSON.parse(readFileSync(file, 'utf8'));
      } catch {
        return { [name]: {} };
      }
      if (!isObject(given)) return { [name]: {} };
      const { [name]: held, ...rest } = given;
      const counts = {};
      for (const [key, entry] of Object.entries(isObject(held) ? held : {})) {
        if (!isObject(entry) || !Number.isInteger(entry.count) || entry.count < 1 || !Number.isInteger(entry.last)) continue;
        const more = extra(key, entry);
        if (more !== null) counts[key] = { count: entry.count, last: entry.last, ...more };
      }
      return { ...rest, [name]: counts };
    },

    /** The counts, and what else `rest` holds, written whole in place of the file's, so that no reader ever reads half of them. */
    write(file, counts, rest = {}) {
      mkdirSync(dirname(file), { recursive: true });
      const next = `${file}.konzilo-new`;
      writeFileSync(next, `${JSON.stringify({ ...rest, [name]: counts })}\n`, { mode: 0o600 });
      renameSync(next, file);
    },

    /** The counts without the entries last counted over `keptFor` seconds before `now`, and the least recent of more than `atMost`. */
    kept(counts, now) {
      const left = Object.entries(counts).filter(([, entry]) => now - entry.last <= keptFor);
      left.sort(([a, x], [b, y]) => x.last - y.last || byKey(a, b));
      return Object.fromEntries(left.slice(Math.max(0, left.length - atMost)));
    },
  };
}
