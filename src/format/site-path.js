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

export const isSitePath = (address) => address.startsWith('/') && !anotherHost.test(address);
