// The value of the cookie `name` in a request's Cookie header, or null, for each part of the core
// that reads a cookie of its own: the preview's gate and a share link's own address.

export const cookieIn = (incoming, name) => (incoming.headers.cookie ?? '').split(';').map((pair) => pair.trim()).find((pair) => pair.startsWith(`${name}=`))?.slice(name.length + 1) ?? null;
