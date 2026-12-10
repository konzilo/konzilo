// The admin path (ADR 0093): the path on the public host that leads to the editor's address
// with a temporary redirect, `/admin` unless the site description names another or switches it
// off. The web server answers it at the site's root and under each language's prefix, with and
// without a last slash, and nothing below it; no post, term page, other address or rule may take
// it there.

// The path a site has where its description names none.
export const ADMIN_PATH = '/admin';

// A path of one plain segment: a slash, then a to z in lowercase, digits, hyphens and underscores.
export const ADMIN_PATH_SHAPE = /^\/[a-z0-9_-]+$/;

// An address adminPaths() gives: an admin path, at the root or under a language's prefix, which is
// a language subtag or a whole language tag in lowercase.
export const ADMIN_ADDRESS_SHAPE = new RegExp(`^(?:\\/[a-z0-9-]+)?${ADMIN_PATH_SHAPE.source.slice(1)}`);

// The addresses at which a site, as checked (site-description.js), answers its admin path: at its
// root, and on a site in several languages under each language's prefix too, in the order of its
// languages; none where the path is switched off.
export function adminPaths({ adminPath = null, languages = [] }) {
  if (adminPath === null) return [];
  return [adminPath, ...(languages.length > 1 ? languages.map(({ prefix }) => `/${prefix}${adminPath}`) : [])];
}

const decoded = (path) => {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
};

// The admin path an address on the site falls on, one of `paths` as adminPaths() gives them, or
// null: its path, with or without a last slash, as written or decoded, whatever its query, which
// the web server answers before it looks at the query.
export function adminPathAt(address, paths) {
  if (typeof address !== 'string' || paths.length === 0) return null;
  const path = address.split(/[?#]/)[0];
  const key = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
  return paths.find((one) => one === key || one === decoded(key)) ?? null;
}
