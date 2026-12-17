// The core's fetch, which a data source's module is handed as `fetch` (ADR 0044): fetch as Node
// gives it, but that it reaches public addresses alone, and every address a redirect leads to
// alone, unless a setting names the host, as the feed reader's reads do (ADR 0079), by the redirect
// loop they share, which drops a request's credentials where a redirect leads to another origin, as
// Node's fetch does; and that what its answers hold counts towards the run's limit. A refused
// address rejects as a failed fetch does, with a TypeError that says why, so that the module may
// catch it; an answer that passes the limit fails the run as too large, whatever the module makes
// of it. It holds what the module asks through it alone: node:net, node:http and the like reach
// what the container's network reaches, which on a server is the data sources' proxy alone, which
// holds them to public addresses too (proxy.js). There, where the network knows no name outside
// it, the proxy looks each address up and checks it, and the fetch asks it whether an address may
// be reached before it asks the address, so that it refuses just as it does without a proxy.

import { lookup as resolved } from 'node:dns/promises';

import { MOST_ANSWER_BYTES } from '../format/sources.js';
import { followRedirects, mayReach, UNREACHED, Unreached } from '../public-addresses.js';
import { reachableThrough } from './proxy.js';

const refused = (message) => new TypeError(message);

// `get`: Node's fetch, or what stands in for it. `lookup`, `privateHosts`: as mayReach() takes
// them. `proxies`: the proxy each scheme's requests go through, { http, https }, as proxiesIn()
// gives them, which is asked in place of `lookup` and `privateHosts`. `most`: the bytes every
// answer of the run may hold together. `tooLarge()`: what is told once they pass it. Gives
// `fetch(input, init)`.
export function sourceFetch({ get = fetch, lookup = resolved, privateHosts = [], proxies = {}, most = MOST_ANSWER_BYTES, tooLarge = () => {} } = {}) {
  const asked = Object.fromEntries(Object.entries(proxies).filter(([, proxy]) => proxy).map(([scheme, proxy]) => [`${scheme}:`, reachableThrough(proxy)]));
  const reach = (url) => (asked[url.protocol] ?? ((at) => mayReach(at, { lookup, privateHosts })))(url);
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
    let reached;
    try {
      reached = await followRedirects(url, {
        ask: (at, how) => get(at.href, { ...init, ...how, redirect: 'manual' }),
        reach,
        method: init.method ?? given?.method ?? 'GET',
        headers: init.headers ?? given?.headers,
        body: init.body ?? (given ? await given.arrayBuffer() : undefined),
      });
    } catch (error) {
      if (error instanceof Unreached && error.kind === UNREACHED.NOT_PUBLIC) throw refused(`${error.url.host} leads to a private network, which a data source does not reach unless a setting names the host`);
      throw error;
    }
    const { answer, followed } = reached;
    const made = new Response(answer.body ? counted(answer.body) : null, { status: answer.status, statusText: answer.statusText, headers: answer.headers });
    Object.defineProperties(made, { url: { value: reached.url.href }, redirected: { value: followed > 0 } });
    return made;
  };
}
