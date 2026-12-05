// How a build tells the site's build when each data source last succeeded (ADR 0079): an
// environment variable of the site's build, which holds { <name>: <moment> } as JSON, as the
// service wrote it for the build, and which `lastSuccess()` of `@kntnt/konzilo/astro` reads.
// It imports nothing, so that the builder and a template read it alike.

export const SOURCE_SUCCESSES = 'KONZILO_SOURCE_SUCCESSES';

// The moments `environment` holds, by the source's name, each a Date: none where it holds none, as
// in a developer's own build or the live preview, or none that can be read.
export function successesIn(environment = process.env) {
  let read;
  try {
    read = JSON.parse(environment[SOURCE_SUCCESSES] ?? '{}');
  } catch {
    return new Map();
  }
  if (read === null || typeof read !== 'object' || Array.isArray(read)) return new Map();
  const moments = new Map();
  for (const [name, at] of Object.entries(read)) {
    const moment = typeof at === 'string' ? new Date(at) : null;
    if (moment && !Number.isNaN(moment.valueOf())) moments.set(name, moment);
  }
  return moments;
}
