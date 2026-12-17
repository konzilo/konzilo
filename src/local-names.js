// The names a local copy may go by (ADR 0002, ADR 0041): `localhost`, the loopback's two
// addresses, and a name of any depth under `.localhost`, such as `acme.localhost`, none of which a
// browser lets leave the machine. Each is a local copy's over `http`, which browsers treat as
// secure there, and whatever in the core treats a local copy otherwise than a public host knows
// one by these names alone.

// The loopback's names, each of which a local copy answers on as on any other, an IPv6 address
// in brackets, as a URL's hostname has it.
export const LOOPBACK = Object.freeze(['localhost', '127.0.0.1', '[::1]']);

// The local names in words, for a message that says which a local copy may go by.
export const LOCAL_NAMES = 'localhost, 127.0.0.1, [::1] or a name under .localhost';

// A name of one label or more under `.localhost`, each label as a hostname's, in lowercase.
const UNDER_LOCALHOST = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+localhost$/;

// Whether `hostname`, as a URL's hostname has it, is a local name.
export function isLocalName(hostname) {
  return LOOPBACK.includes(hostname) || UNDER_LOCALHOST.test(hostname);
}

// Whether `value` is a local copy's origin, and nothing more: `http://` and a local name, with a
// port or without, written as a URL's origin writes it.
export function isLocalOrigin(value) {
  if (typeof value !== 'string' || !URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === 'http:' && isLocalName(url.hostname) && url.origin === value;
}

// Whether a copy whose hosts' origins are `origins` is a local copy: each of them a local copy's
// origin. A server's are not, nor a copy that gives no origin; what a local copy alone has, such as
// demo content and the people a setting lists, follows from this alone (ADR 0002).
export const isLocalCopy = (origins) => origins.length > 0 && origins.every(isLocalOrigin);

// How a Content Security Policy names the origin `value`: as it is, but a local copy's at `[::1]`,
// an IPv6 address, which no browser takes in a policy, and each drops, by the scheme `http:`, which
// lets in every web host, over `http` or `https`. That copy's policies are the wider for it
// (ADR 0002). Any other origin on an IPv6 address is named as it is, which a browser drops, so
// that the policy lets nothing of it in, failing closed.
export function policySource(value) {
  return isLocalOrigin(value) && new URL(value).hostname === '[::1]' ? 'http:' : value;
}
