// What a site answers a raise (raise/lib/filled.js, raise/lib/held.js), by the addresses its own people
// and visitors use, over HTTP, so that one way of asking serves the release before and the release
// after it, on a computer and on a server.
//
// A site is `{ origin, get, repository }`: `origin` its hosts, { site, admin, git }, `get` asking as
// fetch does, and `repository` its source repository in Forgejo, `<site>/source`.

const wait = (ms) => new Promise((go) => setTimeout(go, ms));

// What `look` finds, asked every two seconds for `within` ms at most. The error it ends with says what
// the last look threw.
export async function until(what, look, within = 300_000) {
  const deadline = Date.now() + within;
  for (let last = null; ; ) {
    try {
      const found = await look();
      if (found) return found;
    } catch (error) {
      last = error;
    }
    if (Date.now() > deadline) throw new Error(`no ${what} within ${within / 1000} s${last ? `: ${last.message}` : ''}`);
    await wait(2000);
  }
}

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
