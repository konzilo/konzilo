// The certificates a run of the server test obtains (docs/agents/release.md, step 5), counted from
// its sites' hosts and each time a scenario's web server starts with no data of Caddy's, and so
// obtains a certificate for each of its site's names: Caddy's data is derived, no backup holds it,
// and a restore removes it with the rest (compose/README.md). Let's Encrypt counts a certificate for
// exactly the names of one it has issued already as a renewal, which counts against the 5 a week
// of those names rather than the 50 new certificates a week of the zone's registered domain
// (letsencrypt.org/docs/rate-limits); each run's names are fresh, so each counts once against the
// zone's limit, and every time against its own, but for a run that takes an ended run's names again
// (KONZILO_TEST_NAMES, server/lib/lab.js), which takes none of the zone's.
//
// A scenario that makes a web server's data anew, or a site with names of its own, says so by its
// mark in server/lib/scenarios.js, from which OBTAINED is made, and release.md's count and the site
// test's header follow it (tests/server-certificates.test.js).

import { outside, SCENARIOS } from './scenarios.js';

// A site's names below its zone, by host: the public host, `www`, which leads to it, the admin host,
// Forgejo's and the preview's, each with a certificate of its own.
export function siteNames(zone) {
  return { site: zone, www: `www.${zone}`, admin: `cms.${zone}`, git: `git.cms.${zone}`, preview: `preview.cms.${zone}` };
}

export const HOSTS = Object.freeze(Object.keys(siteNames('zone')));

// Each time a run of `scenarios` has a web server obtain a certificate for every name of a site:
// the file, the stage of its scenario, none in the budgets' file, which has one, the site whose
// names it obtains them for, the server, and what makes its data anew, as each scenario marks the
// web servers its own stage starts with no data of Caddy's. A scenario with no such mark is refused,
// so that none is left out of the count.
export function obtainedBy(scenarios) {
  return Object.entries(scenarios).flatMap(([name, { files, through, freshWebServers }]) => {
    if (!Array.isArray(freshWebServers)) throw new Error(`the scenario ${name} says not which web servers its stage starts with no data of Caddy's, freshWebServers, so the certificates it obtains cannot be counted`);
    return freshWebServers.map(({ site, server, what }) => ({ file: files[0], stage: through, site, server, what }));
  });
}

export const OBTAINED = Object.freeze(obtainedBy(SCENARIOS));

// The certificates a run with the focus `focus`, or none, null, obtains: { obtained, names,
// mostOfOne, byServer, takings }, how many in all, for how many names, which the zone's weekly
// limit counts, the most of any one name, which its own counts, how many on each server, and the
// lines of OBTAINED it takes.
export function certificatesOf(focus) {
  const takings = OBTAINED.filter(({ file, stage }) => !outside(focus, file, stage ?? undefined));
  const bySite = new Map();
  const byServer = {};
  for (const { site, server } of takings) {
    bySite.set(site, (bySite.get(site) ?? 0) + 1);
    byServer[server] = (byServer[server] ?? 0) + HOSTS.length;
  }
  return { obtained: takings.length * HOSTS.length, names: bySite.size * HOSTS.length, mostOfOne: Math.max(0, ...bySite.values()), byServer, takings };
}

const times = (n) => ({ 1: 'once', 2: 'twice' })[n] ?? `${n} times`;
const said = ({ obtained, names, mostOfOne }) => `${obtained} for ${names} names, none more than ${times(mostOfOne)}`;

// A line of how `found`, the certificates a run's sites obtained, each { name }, stands to
// `counted`, what certificatesOf counts for the run.
export function countedLine(found, counted) {
  const each = new Map();
  for (const { name } of found) each.set(name, (each.get(name) ?? 0) + 1);
  const most = Math.max(0, ...each.values());
  if (found.length === counted.obtained && each.size === counted.names && most === counted.mostOfOne) return `as counted for it: ${said(counted)} (server/lib/certificates.js)`;
  return `not as counted for it, ${said(counted)}: ${found.length} for ${each.size} names, one of them ${times(most)}; server/lib/certificates.js and docs/agents/release.md, step 5, are to follow a run that passed`;
}
