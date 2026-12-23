// What a site answers a raise (raise/lib/filled.js, raise/lib/held.js), by the addresses its own people
// and visitors use, over HTTP, so that one way of asking serves the release before and the release
// after it, on a computer and on a server.
//
// A site is `{ origin, get, repository }`: `origin` its hosts, { site, admin, git }, `get` asking as
// fetch does, and `repository` its source repository in Forgejo, `<site>/source`.

import { until as found } from '../../server/lib/run.js';

// What `look` finds, asked every two seconds for `within` ms at most, which holds a build on a small
// server.
export const until = (what, look, within = 300_000) => found(what, look, within);

// What the site answers `method` at `address` with `body`, as JSON, asked with `credential`. An answer
// that is a refusal is an error that says it.
export async function json({ get }, address, { credential, method = 'GET', body, headers = {} } = {}) {
  const answer = await get(address, { method, headers: { accept: 'application/json', ...(credential ? { authorization: credential } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const said = await answer.text();
  if (!answer.ok) throw new Error(`${method} ${address}: ${answer.status} ${said.slice(0, 300)}`);
  return said ? JSON.parse(said) : null;
}

// The same of the source repository's API in Forgejo, and of the service for editors.
export const forgejo = (site, path, options) => json(site, `${site.origin.git}/api/v1/repos/${site.repository}${path}`, options);
export const service = (site, path, options) => json(site, `${site.origin.admin}/_konzilo${path}`, options);

// The text of the page visitors meet at `address`, or null where there is none.
export async function shownAt({ origin, get }, address) {
  const answer = await get(`${origin.site}${address}`);
  return answer.status === 200 ? answer.text() : null;
}
