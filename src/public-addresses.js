// Which addresses the core reaches for what an outside party names: an incoming feed's address
// (ADR 0079) and what a data source's module fetches (ADR 0044). Neither reaches a private
// address unless a setting names its host, since what lies there is the site's own network,
// Forgejo and the site's other containers among it, or the server's. Each redirect is followed by
// hand, so that every address it leads to is checked before it is asked, by one loop both share
// (followRedirects()).

import { lookup as resolved } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

// The addresses that are not public: the loopback, the private networks of RFC 1918, link-local
// and unique-local addresses, those of carrier-grade NAT (RFC 6598) and the unspecified address,
// an IPv4 address mapped into IPv6 too.
const NOT_PUBLIC = new BlockList();
for (const [network, prefix] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16]]) NOT_PUBLIC.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10]]) NOT_PUBLIC.addSubnet(network, prefix, 'ipv6');

// The most redirects a read follows, and the statuses that redirect.
export const REDIRECTS = 5;
export const REDIRECTING = new Set([301, 302, 303, 307, 308]);

// The hosts a setting names, apart by spaces or commas, in lowercase.
export const hostsNamed = (setting) => (setting ?? '').split(/[\s,]+/).filter(Boolean).map((host) => host.toLowerCase());

// A host as a setting names it and an address is looked up by: in lowercase, an IPv6 address
// without its brackets.
export const bareHost = (host) => host.replace(/^\[(.*)\]$/, '$1').toLowerCase();

// The addresses `host`, a name or an address, leads to by `lookup`, as DNS answers, each
// { address, family }, where every one is public; null where one is not, or none is found. Throws
// where the host leads nowhere.
export async function publicAddresses(host, { lookup = resolved } = {}) {
  const bare = bareHost(host);
  const found = isIP(bare) ? [{ address: bare, family: isIP(bare) }] : await lookup(bare, { all: true, verbatim: true });
  return found.length > 0 && found.every(({ address }) => !NOT_PUBLIC.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4')) ? found : null;
}

// Whether `url` may be reached: its host is one of `privateHosts`, or every address it leads to,
// by `lookup`, as DNS answers, is public. Throws where its host leads nowhere.
export async function mayReach(url, { lookup = resolved, privateHosts = [] } = {}) {
  if (privateHosts.includes(bareHost(url.hostname))) return true;
  return (await publicAddresses(url.hostname, { lookup })) !== null;
}

// Why followRedirects() reached no answer: `scheme`, an address neither http nor https; `not-found`,
// a host that leads nowhere; `not-public`, a host on a private network no setting names;
// `redirects`, more redirects than it follows; and `location`, a redirect to no address.
export const UNREACHED = Object.freeze({ SCHEME: 'scheme', NOT_FOUND: 'not-found', NOT_PUBLIC: 'not-public', REDIRECTS: 'redirects', LOCATION: 'location' });

// A refusal of followRedirects(): a TypeError, as a failed fetch rejects with, with its `kind`, one
// of UNREACHED, and the `url` it stopped at.
export class Unreached extends TypeError {
  constructor(kind, url, message) {
    super(message);
    this.kind = kind;
    this.url = url;
  }
}

// The headers a request drops where a redirect leads to another origin, as Node's fetch drops them,
// so that a credential meant for one host is never handed to another.
const CREDENTIALS = Object.freeze(['authorization', 'proxy-authorization', 'cookie']);
// What a request drops where a redirect turns it into a GET with no body.
const BODY_HEADERS = Object.freeze(['content-type', 'content-length', 'content-encoding', 'content-language', 'content-location']);

// Asks `url`, a URL, by `ask(url, { method, headers, body })`, which asks it without following a
// redirect, and follows each redirect by hand, at most REDIRECTS, as fetch would: every address
// checked by reach() before it is asked, a 303, or a 301 or 302 to a POST, asked again as a GET
// with no body, and the credentials dropped where it leads to another origin. Gives { answer, url,
// followed }: the last answer, the address it came from and how many redirects led there. Throws
// Unreached where it stops, and what ask() throws. `lookup`, `privateHosts`: as mayReach() takes
// them. `reach(url)`: whether an address may be reached, as mayReach() answers, by it where not
// given. `method`, `headers`, `body`: the request's.
export async function followRedirects(url, { ask, lookup = resolved, privateHosts = [], reach = (at) => mayReach(at, { lookup, privateHosts }), method = 'GET', headers = {}, body = undefined }) {
  const asking = new Headers(headers);
  let at = url;
  let how = method.toUpperCase();
  let sent = body;
  for (let followed = 0; ; followed += 1) {
    if (at.protocol !== 'http:' && at.protocol !== 'https:') throw new Unreached(UNREACHED.SCHEME, at, `${at.href} is neither http nor https`);
    let reachable;
    try {
      reachable = await reach(at);
    } catch (error) {
      throw new Unreached(UNREACHED.NOT_FOUND, at, `${at.host} cannot be found: ${error.message}`);
    }
    if (!reachable) throw new Unreached(UNREACHED.NOT_PUBLIC, at, `${at.host} leads to a private network, which is not reached unless a setting names the host`);
    const answer = await ask(at, { method: how, headers: asking, body: sent });
    const location = REDIRECTING.has(answer.status) ? answer.headers.get('location') : null;
    if (location === null) return { answer, url: at, followed };
    await answer.body?.cancel().catch(() => {});
    if (followed >= REDIRECTS) throw new Unreached(UNREACHED.REDIRECTS, at, `${at.href} leads on through more than ${REDIRECTS} redirects`);
    let next;
    try {
      next = new URL(location, at);
    } catch {
      throw new Unreached(UNREACHED.LOCATION, at, `${at.href} redirects to ${location}, which is no address`);
    }
    if (next.origin !== at.origin) for (const name of CREDENTIALS) asking.delete(name);
    if (answer.status === 303 || ((answer.status === 301 || answer.status === 302) && how === 'POST')) {
      how = how === 'HEAD' ? 'HEAD' : 'GET';
      sent = undefined;
      for (const name of BODY_HEADERS) asking.delete(name);
    }
    at = next;
  }
}
