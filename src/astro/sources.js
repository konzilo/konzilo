// What a site's templates are given of a data source (ADR 0079), reached as `lastSuccess()` from
// `@kntnt/konzilo/astro`: the moment of the source's last successful run whose data the site
// shows, as the build knew it, which the builder tells the site's build (src/source-successes.js),
// so that a page can say how new the source's data is. A developer's own build and the live
// preview are told none.
//
//   import { lastSuccess } from '@kntnt/konzilo/astro';
//   const at = lastSuccess('exchange');
//   {at && <p>Prices as of <time datetime={at.toISOString()}>{at.toLocaleTimeString('en-GB', { timeZone: 'Europe/Stockholm', timeStyle: 'short' })}</time></p>}

import { successesIn } from '../source-successes.js';
import { describedSite } from './languages.js';

// The moment the data source `name` last succeeded, a Date of the call's own, or null before a
// first success, or where the build was told none. Throws for a name the site does not declare,
// naming it. `site`: the site description as checked, by default the site's own; `environment`:
// where the build was told, by default the process's.
export function lastSuccess(name, { site = describedSite(), environment = process.env } = {}) {
  const declared = site.sources ?? {};
  if (!Object.hasOwn(declared, name)) {
    const names = Object.keys(declared);
    throw new Error(`Konzilo: lastSuccess(): the site declares no data source ‘${name}’; it declares ${names.length === 0 ? 'none' : new Intl.ListFormat('en-GB').format(names.map((one) => `‘${one}’`))}`);
  }
  const at = successesIn(environment).get(name);
  return at ? new Date(at) : null;
}
