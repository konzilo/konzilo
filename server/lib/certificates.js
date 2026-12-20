// The certificates a run of the server test obtains (docs/agents/release.md, step 5), counted from
// its sites' hosts and each time a scenario's web server starts with no data of Caddy's, and so
// obtains a certificate for each of its site's names: Caddy's data is derived, no backup holds it,
// and a restore removes it with the rest (compose/README.md). Let's Encrypt counts a certificate for
// exactly the names of one it has issued already as a renewal, which counts against the 5 a week
// of those names rather than the 50 new certificates a week of the zone's registered domain
// (letsencrypt.org/docs/rate-limits); each run's names are fresh, so each counts once against the
// zone's limit, and every time against its own.
//
// A scenario that makes a web server's data anew, or a site with names of its own, is a line of
// OBTAINED, and release.md's count and the site test's header follow it (tests/server-certificates.test.js).

import { outside, SCENARIOS } from './scenarios.js';

// A site's names below its zone, by host: the public host, `www`, which leads to it, the admin host,
// Forgejo's and the preview's, each with a certificate of its own.
export function siteNames(zone) {
  return { site: zone, www: `www.${zone}`, admin: `cms.${zone}`, git: `git.cms.${zone}`, preview: `preview.cms.${zone}` };
}

export const HOSTS = Object.freeze(Object.keys(siteNames('zone')));

// Each time a run's web server obtains a certificate for every name of a site: the file, the stage
// of its scenario (server/lib/scenarios.js), none in the budgets' file, which has one, the site
// whose names it obtains them for, the server, and what makes its data anew. An update keeps the
// web server's data, and so does a start of the whole project again.
export const OBTAINED = Object.freeze([
  { file: 'site', stage: 'install', site: 'site', server: 'first', what: 'the install of the site, by the line' },
  { file: 'site', stage: 'rollback', site: 'site', server: 'first', what: 'the rollback from the version that does not come up, whose backup, taken in again, removes the site\'s data, Caddy\'s with it' },
  { file: 'site', stage: 'rest', site: 'site', server: 'second', what: 'the restore onto the second server, which takes the site\'s names' },
  { file: 'budgets', stage: null, site: 'budgets', server: 'budgets', what: 'the install of the budgets\' site, by the line' },
]);

const stages = new Set(Object.values(SCENARIOS).map(({ through }) => through).filter(Boolean));
for (const { file, stage } of OBTAINED) {
  if (file === 'site' ? !stages.has(stage) : stage !== null) throw new Error(`no stage ${stage} of the ${file} file, where its web server obtains certificates`);
}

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
