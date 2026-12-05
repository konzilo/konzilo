// The core's fetch, which a data source's module is handed as `fetch` (ADR 0044): fetch as Node
// gives it, but that it reaches public addresses alone, and every address a redirect leads to
// alone, unless a setting names the host, as the feed reader's reads do (ADR 0079), and that what
// its answers hold counts towards the run's limit. A refused address rejects as a failed fetch
// does, with a TypeError that says why, so that the module may catch it; an answer that passes the
// limit fails the run as too large, whatever the module makes of it.

import { lookup as resolved } from 'node:dns/promises';

import { MOST_ANSWER_BYTES } from '../format/sources.js';
import { mayReach, REDIRECTING, REDIRECTS } from '../public-addresses.js';

const refused = (message) => new TypeError(message);

// `get`: Node's fetch, or what stands in for it. `lookup`, `privateHosts`: as mayReach() takes
// them. `most`: the bytes every answer of the run may hold together. `tooLarge()`: what is told
// once they pass it. Gives `fetch(input, init)`.
export function sourceFetch({ get = fetch, lookup = resolved, privateHosts = [], most = MOST_ANSWER_BYTES, tooLarge = () => {} } = {}) {
  let held = 0;
  let passed = false;
  // Each piece of an answer, counted as it is read.
  const counted = (body) => body.pipeThrough(new TransformStream({
    transform(piece, stream) {
      held += piece.byteLength;
      if (held > most) {
        if (!passed) tooLarge();
        passed = true;
        stream.error(new RangeError(`the answers a run fetches hold at most ${most} bytes together, its limit`));
        return;
      }
      stream.enqueue(piece);
    },
  }));

  return async (input, init = {}) => {
    const given = input instanceof Request ? input : null;
    let url;
    try {
      url = new URL(given ? given.url : String(input));
    } catch {
      throw refused(`${String(input)} is no address`);
    }
    let method = (init.method ?? given?.method ?? 'GET').toUpperCase();
    let body = init.body ?? (given ? await given.arrayBuffer() : undefined);
    const headers = new Headers(init.headers ?? given?.headers);
    for (let followed = 0; ; followed += 1) {
      if (url.protocol !== 'http:' && url.protocol !== 'https:') throw refused(`${url.href} is neither http nor https`);
      let reachable;
      try {
        reachable = await mayReach(url, { lookup, privateHosts });
      } catch (error) {
        throw refused(`${url.host} cannot be found: ${error.message}`);
      }
      if (!reachable) throw refused(`${url.host} leads to a private network, which a data source does not reach unless a setting names the host`);
      const answer = await get(url.href, { ...init, method, headers, body, redirect: 'manual' });
      const location = REDIRECTING.has(answer.status) ? answer.headers.get('location') : null;
      if (location === null) {
        const made = new Response(answer.body ? counted(answer.body) : null, { status: answer.status, statusText: answer.statusText, headers: answer.headers });
        Object.defineProperties(made, { url: { value: url.href }, redirected: { value: followed > 0 } });
        return made;
      }
      await answer.body?.cancel().catch(() => {});
      if (followed >= REDIRECTS) throw refused(`${url.href} leads on through more than ${REDIRECTS} redirects`);
      url = new URL(location, url);
      if (answer.status === 303 || ((answer.status === 301 || answer.status === 302) && method === 'POST')) {
        method = 'GET';
        body = undefined;
        headers.delete('content-type');
        headers.delete('content-length');
      }
    }
  };
}
