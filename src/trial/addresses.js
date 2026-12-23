// What a release answers by an address someone keeps, which an update's trial is compared with the
// live site by (ADR 0013): the pages, feeds, documents and other files a visitor, a reader's program
// or a search engine asks for again, and the redirects that lead on from an address. What nobody
// keeps is left out, since the next build may name it otherwise with nothing lost: the build's own
// files, named by what they hold; the parts of a sitemap, as many as its addresses need; and the
// core's own below `/_konzilo/`, which its own pages alone name (ADR 0034).

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';

import { RELEASE_REDIRECTS } from '../build/release.js';
import { isSource, matcher } from '../format/redirects.js';
import { rulesHolding } from '../service/not-found.js';

const filesIn = (folder) => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? filesIn(join(folder, entry.name)) : [join(folder, entry.name)]));

// The files a web server answers a folder's address with, a page and a feed.
const FOLDERS = ['index.html', 'index.rss'];

const RESERVED = ['/_konzilo/', '/_astro/'];
const SITEMAP_PART = /^\/sitemap-[1-9][0-9]*\.xml$/;
// A file a page loads whose name ends in a hash, of letters and digits, but not in its measures.
const HASHED = /[.-](?!\d+x\d+\.)(?=[\w-]*[\dA-Z])[\w-]{8,}\.(?:css|m?js|map|woff2?|[ot]tf|webp|avif|png|jpe?g|gif|svg)$/;
const isKept = (address) => !RESERVED.some((folder) => address.startsWith(folder)) && !SITEMAP_PART.test(address) && !HASHED.test(basename(address));

// The addresses of the files in the folder `pages`, a release's, sorted, each as a visitor asks for it
// but for what a browser writes with a percent sign.
export const addressesIn = (pages) => filesIn(pages)
  .map((path) => `/${relative(pages, path)}`)
  .filter(isKept)
  .map((path) => (FOLDERS.includes(basename(path)) ? path.slice(0, -basename(path).length) : path))
  .sort();

// The redirects of the release in the folder `release`, as its build wrote them: each { from, to, status },
// its status as text, and `to` only where it leads on; a pattern's `from` begins with `^`.
export function rulesIn(release) {
  const file = join(release, RELEASE_REDIRECTS);
  const lines = existsSync(file) ? readFileSync(file, 'utf8').split('\n').map((line) => line.split(' ')) : [];
  return lines.filter(({ length }) => length === 2 || length === 3).map(([from, ...rest]) => ({ from, ...(rest.length === 2 ? { to: rest[0] } : {}), status: rest.at(-1) }));
}

// A path as a browser sends it.
function asSent(path) {
  const url = new URL('https://site.invalid/');
  url.pathname = path;
  return url.pathname;
}

// Whether the redirects `rules` lead on from an address, or say that it is gone for good:
// `answers(path, query)`, the path as a file's address or as a browser sends it, and its query, or null.
export function answersIn(rules) {
  const holding = rulesHolding(rules);
  const exactly = matcher(rules.filter(({ from }) => isSource(from)));
  return (path, query = null) => {
    const sent = asSent(path);
    const rule = (query === null ? undefined : exactly.answer(sent, query)) ?? holding(sent);
    return rule !== undefined && String(rule.status) !== '404';
  };
}

// Those of `addresses`, as a verdict names them (verdict.js), a redirect's with its query and a
// pattern's `from` among them, that the release whose pages are in `pages` neither has nor answers.
export function lackingIn(pages, addresses) {
  const rules = rulesIn(dirname(pages));
  const has = new Set([...addressesIn(pages), ...rules.map(({ from }) => from)]);
  const answers = answersIn(rules);
  return addresses.filter((address) => !has.has(address) && (address.startsWith('^') || !answers(...address.split('?'))));
}
