// Whether an address that begins with `/` is a path on the site, as a browser reads it. To a browser a `\` is a `/`, and it
// passes over each tab and line end, so that `/\host/` and `//host/` are both the address of another host. It imports
// nothing, so that the editor's code in the browser and the web server's rules hold to the same words.

// How an address begins that a browser reads as another host's, in the part of a regular expression's syntax that
// JavaScript and the web server read alike.
export const ANOTHER_HOST = '^/[\\t\\n\\r]*[/\\\\]';

// The same of what a redirect pattern makes of an address as the browser sent it, whose percent signs are not read: also
// one that would begin so with them read, though a browser does not read them, since whoever asks for it means no page.
export const ANOTHER_HOST_SENT = '^/(?:[\\t\\n\\r]|%0[9AaDd])*(?:[/\\\\]|%2[Ff]|%5[Cc])';

const anotherHost = new RegExp(ANOTHER_HOST);

// An address without its place on the page, and that place, `#` and what follows it, or '' for none. A query stands before
// the place (RFC 3986, section 3), and a `?` in the place begins none.
export function atPlace(address) {
  const at = address.indexOf('#');
  return at === -1 ? [address, ''] : [address.slice(0, at), address.slice(at)];
}

// The address a redirect leads a request to: its target, `to`, with the request's `query`, null or '' for none, unless the
// target has one of its own.
export function withQuery(to, query) {
  const [before, place] = atPlace(to);
  return query === null || query === '' || before.includes('?') ? to : `${before}?${query}${place}`;
}

// What the path of an address holds that no page of a site has in its own, its percent signs read: a control character, a
// part that is `.` or `..`, or a `\` first. A browser reads each as something else than what is there. In the part of a
// regular expression's syntax that JavaScript and the web server read alike, whose own rule is the same (compose/web/Caddyfile).
export const NO_ADDRESS = '[\\x00-\\x1f\\x7f]|^/+\\\\|(?:^|/)[.][.]?(?:/|$)';

const noAddress = new RegExp(NO_ADDRESS);

// Whether a page may be at `path`, as a browser sends it, without its query. Its other letters say nothing here, so only
// ASCII's percent signs are read, which leaves a path that is no text as it is.
export const isPageable = (path) => !noAddress.test(path.replace(/%([0-7][0-9A-Fa-f])/g, (_, code) => String.fromCharCode(Number.parseInt(code, 16))));

export const isSitePath = (address) => address.startsWith('/') && !anotherHost.test(address);
