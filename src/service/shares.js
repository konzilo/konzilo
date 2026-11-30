// Share links (ADR 0032): an editor shares a post that is not yet published with someone who has no
// account, through a link on the preview's host, `/share/#<secret>`, which shows a static build of
// its own of the published posts and that post as its latest saved version. This module is the
// service's part, in its role for editors (ADR 0044): the links in the service's data, made, listed
// and revoked at /_konzilo/shares by whoever may edit the post, each call checked against Forgejo;
// the share's own address, which takes the secret, sets the share's cookie and answers from the
// share's build, checking the cookie against the store at every request; and the timed duty, which
// ends a link whose post was published, forgets one that ended long ago, and tells the builder
// which links are open, so that it builds each and removes the build of each that ended.
//
// An open link is open for whoever holds it, until its third day, until it is revoked, or until its
// post is published, whichever comes first, and is never extended. The store holds its secret's
// SHA-256 alone, so that neither a copy nor a backup opens a draft; the secret is shown once, as
// the link. Nothing here writes a secret, a cookie or a post to the log.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize, sep } from 'node:path';

import { catalogueFor } from '../catalogues.js';
import { cookieIn } from '../cookies.js';
import { postParts } from '../intake/source.js';
import { chosenIn } from '../intake/settings.js';
import { answerJson, answerMethods, jsonOf } from './answers.js';
import { bodyOf } from './request-body.js';
import { SHARE_PAGE_POLICY, SHARE_PAGES, sharePage } from './share-pages.js';

export const SHARES_PATH = '/_konzilo/shares';
export const SHARE_PATH = '/share';

// The service's data for the links (ADR 0044), a numbered step of store.js: each link's ID, its
// kind, the post's ID, its language on a site in several, else none, and its source file, which the
// builder builds from, the SHA-256 of its secret, who made it and when, when it ends, when it was
// revoked, and when its post was seen published, which ends it too.
export const SHARES_STEP = `CREATE TABLE share_link (
     id TEXT PRIMARY KEY,
     kind TEXT NOT NULL,
     post TEXT NOT NULL,
     language TEXT,
     path TEXT NOT NULL,
     secret_hash BLOB NOT NULL UNIQUE,
     made_by TEXT NOT NULL,
     made_at TEXT NOT NULL,
     ends_at TEXT NOT NULL,
     revoked_at TEXT,
     published_at TEXT
   ) STRICT;
   CREATE INDEX share_link_by_post ON share_link (post);`;

export const OPEN = 'open';
// How long a link lasts.
export const SHARE_DAYS = 3;
const DAY = 86_400_000;
// How long a link that has ended stays listed in its post's form, after which it is forgotten.
export const ENDED_KEPT_DAYS = 30;
// How often a page whose build is being made loads itself again, in seconds.
const LOOKS_AGAIN = 2;
// The most a secret posted takes, and the most a link's call takes, as JSON.
const SECRET_LIMIT = 1024;
const SHARE_LIMIT = 4096;

// A link's ID, as its address and the builder's folder name it.
export const SHARE_ID = /^[A-Za-z0-9_-]{22}$/;
const SECRET = /^[A-Za-z0-9_-]{43}$/;
const POST_ID = /^[A-Za-z0-9_-]{1,64}$/;

const KEPT_NOWHERE = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
// Every answer of the share's own address: never kept, never indexed, sending no referrer.
const SHARED = { ...KEPT_NOWHERE, 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer' };

// What a file of a share's build is served as, by its extension.
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.rss': 'application/rss+xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.md': 'text/markdown; charset=utf-8',
};

// What the builder writes beside a share's pages (src/build/shares.js): { path, version, code,
// address, headers }, and the folder of its pages.
export const SHARE_BUILT = 'built.json';
export const SHARE_PAGES_FOLDER = 'pages';
// What the builder writes beside the builds of the links whose build failed: { <ID>: version }, the
// version of the post it failed at, which the post's form marks as not built.
export const SHARE_FAILED = 'failed.json';

// A share's build in the folder of the builds, `releases`, as the builder last wrote it, or null
// while it has none.
export function shareBuiltIn(releases, id) {
  try {
    return JSON.parse(readFileSync(join(releases, id, SHARE_BUILT), 'utf8'));
  } catch {
    return null;
  }
}

export const sha256 = (text) => createHash('sha256').update(text).digest();

// A link's state at `at`, an ISO 8601 moment: `revoked`, `published`, `expired` or `open`.
const stateOf = (row, at) => {
  if (row.revoked_at !== null) return 'revoked';
  if (row.published_at !== null) return 'published';
  return row.ends_at <= at ? 'expired' : OPEN;
};

// The post a source file holds, by its path: its ID and its language, on a site in several, else
// null.
export function postOf(path) {
  const parts = path.split('/');
  return { post: parts.at(-1).replace(/\.md$/, ''), language: parts.length === 3 ? parts[1] : null };
}

// The links in `store`, as store.js opens it: { make(link), ofPost(post), byId(id), byHash(hash),
// revoke(id, at), published(id, at), open(at), forgetEnded(before), forgetPost(post) }.
export function shareStore(store) {
  const insert = store.prepare(`INSERT INTO share_link (id, kind, post, language, path, secret_hash, made_by, made_at, ends_at)
    VALUES (:id, :kind, :post, :language, :path, :hash, :by, :at, :ends)`);
  const ofPost = store.prepare('SELECT * FROM share_link WHERE post = ? ORDER BY made_at DESC, id');
  const byId = store.prepare('SELECT * FROM share_link WHERE id = ?');
  const byHash = store.prepare('SELECT * FROM share_link WHERE secret_hash = ?');
  const revoke = store.prepare('UPDATE share_link SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL AND published_at IS NULL AND ends_at > ?');
  const published = store.prepare('UPDATE share_link SET published_at = ? WHERE id = ? AND revoked_at IS NULL AND published_at IS NULL AND ends_at > ?');
  const open = store.prepare('SELECT * FROM share_link WHERE revoked_at IS NULL AND published_at IS NULL AND ends_at > ? ORDER BY id');
  const forgetEnded = store.prepare('DELETE FROM share_link WHERE MIN(ends_at, COALESCE(revoked_at, ends_at), COALESCE(published_at, ends_at)) < ?');
  const forgetPost = store.prepare('DELETE FROM share_link WHERE post = ?');
  return {
    make: (link) => insert.run(link),
    ofPost: (post) => ofPost.all(post),
    byId: (id) => byId.get(id) ?? null,
    byHash: (hash) => byHash.get(hash) ?? null,
    revoke: (id, at) => Number(revoke.run(at, id, at).changes) > 0,
    published: (id, at) => Number(published.run(at, id, at).changes) > 0,
    open: (at) => open.all(at),
    forgetEnded: (before) => store.forgot(Number(forgetEnded.run(before).changes)),
    forgetPost: (post) => store.forgot(Number(forgetPost.run(post).changes)),
  };
}

// A link as its post's form lists it, without its secret, which no one is shown again: in `state`,
// and with whether the builder failed to build it.
const shown = (row, state, buildFailed = false) => ({
  id: row.id,
  kind: row.kind,
  language: row.language,
  path: row.path,
  madeBy: row.made_by,
  madeAt: row.made_at,
  endsAt: row.ends_at,
  revokedAt: row.revoked_at,
  publishedAt: row.published_at,
  state,
  buildFailed: state === OPEN && buildFailed,
});

// The service's share links. `store`: as store.js opens it. `record()`: the last public build's
// record, as record.js reads it, which says whether a post is live. `releases`: the folder the
// builder writes each share's build in, each in a folder by the link's ID. `requests`: the file the
// builder reads the open links from. `previewOrigin`: the preview's host's, where a link opens.
// `siteOrigin`: the public site's, which a link ended by publishing leads to. `language()`: the
// site's language, which the share's own pages are in. `personOf(credential)`: who is asking, as
// editors.js has it, { login, admin() }, or null for whoever may not write. `isPost(path)`: whether
// a source file is a post. `readSource(path)`: a file of the source as it stands, its text, or null
// where there is none. `now()`: the moment. `newSecret()`, `newId()`: 32 and 16 random bytes.
export function shareLinks({ store, record = () => null, releases, requests = null, previewOrigin, siteOrigin = null, language = () => null, personOf, isPost = () => true, readSource, now = () => new Date(), warn = console.error, newSecret = () => randomBytes(32), newId = () => randomBytes(16) }) {
  const links = shareStore(store);
  const secure = new URL(previewOrigin).protocol === 'https:';
  // A `__Secure-` name over HTTPS, since `__Host-` needs the path `/`, and a plain one on
  // http://localhost, whose Secure cookie WebKit refuses (ADR 0002).
  const cookieName = secure ? '__Secure-konzilo-share' : 'konzilo-share';
  const at = () => now().toISOString();
  const pageLanguage = () => catalogueFor(language());

  // Writes the file that names the open links to the builder, whole and moved into place.
  const writeOpenLinks = () => {
    if (requests === null) return;
    const open = links.open(at()).map(({ id, path }) => ({ id, path }));
    mkdirSync(dirname(requests), { recursive: true });
    writeFileSync(`${requests}.new`, `${JSON.stringify(open)}\n`);
    renameSync(`${requests}.new`, requests);
  };

  // Whether the last public build made a link's post live, whose page is public now, which ends it.
  const madeLive = (row) => record()?.posts?.[row.path]?.state === 'live';
  // A link's state now, an open one whose post was made live ended by publishing, read without
  // writing anything; the timed duty and a secret posted record it.
  const stateNow = (row) => {
    const state = stateOf(row, at());
    return state === OPEN && madeLive(row) ? 'published' : state;
  };
  // Records the end of a link whose post the last public build made live, and writes the open
  // links anew for the builder; gives the row as it then stands.
  const recordPublished = (row) => {
    if (stateOf(row, at()) !== OPEN || !madeLive(row)) return row;
    links.published(row.id, at());
    writeOpenLinks();
    return links.byId(row.id);
  };
  // The links whose build failed, by their ID, as the builder says.
  const buildsFailed = () => {
    try {
      const failed = JSON.parse(readFileSync(join(releases, SHARE_FAILED), 'utf8'));
      return failed !== null && typeof failed === 'object' ? failed : {};
    } catch {
      return {};
    }
  };

  // Whether the one asking may share the post at `path`: an Admin any, anyone else who may write
  // any but a legal page, which is an Admin's (ADR 0052).
  const legalPages = async () => {
    const settings = await readSource('settings.json');
    if (settings === null) return [];
    try {
      return chosenIn(JSON.parse(settings)).legalPages;
    } catch {
      return [];
    }
  };

  // Whether the post `post` is a legal page, whose links are an Admin's alone to make, list and
  // revoke, and the one asking is no Admin.
  const adminOnly = async (person, post) => (await legalPages()).includes(post) && !await person.admin();

  // Answers `403` where a legal page's links are listed or revoked by someone who is no Admin, or
  // `502` where the source cannot be read to tell, and says whether it answered.
  const refusedAt = async (outgoing, person, post, what) => {
    try {
      if (!await adminOnly(person, post)) return false;
      answerJson(outgoing, 403, { adminOnly: true });
    } catch (error) {
      warn(`A post's share links could not be ${what}, since the source could not be read: ${error.message}`);
      answerJson(outgoing, 502, {});
    }
    return true;
  };

  const answerShares = async (incoming, outgoing, below, searchParams) => {
    const methods = below === '' ? ['GET', 'POST'] : ['DELETE'];
    if (!methods.includes(incoming.method)) return answerMethods(incoming, outgoing, methods);
    const person = await personOf(incoming.headers.authorization);
    if (person === null) {
      incoming.resume();
      return answerJson(outgoing, 401, {});
    }
    if (incoming.method === 'GET') {
      incoming.resume();
      const post = searchParams.get('post');
      if (!POST_ID.test(post ?? '')) return answerJson(outgoing, 400, {});
      if (await refusedAt(outgoing, person, post, 'listed')) return undefined;
      const failed = buildsFailed();
      return answerJson(outgoing, 200, { shares: links.ofPost(post).map((row) => shown(row, stateNow(row), Object.hasOwn(failed, row.id))), days: SHARE_DAYS });
    }
    if (incoming.method === 'DELETE') {
      incoming.resume();
      const id = below.slice(1);
      const row = SHARE_ID.test(id) ? links.byId(id) : null;
      if (row === null) return answerJson(outgoing, 404, {});
      if (await refusedAt(outgoing, person, row.post, 'revoked')) return undefined;
      links.revoke(id, at());
      writeOpenLinks();
      const revoked = links.byId(id);
      return answerJson(outgoing, 200, { share: shown(revoked, stateNow(revoked)) });
    }
    const given = await jsonOf(incoming, outgoing, SHARE_LIMIT);
    if (given === undefined) return undefined;
    const path = given?.path;
    if (typeof path !== 'string' || !isPost(path)) return answerJson(outgoing, 400, {});
    const { post, language: tag } = postOf(path);
    if (!POST_ID.test(post)) return answerJson(outgoing, 400, {});
    let contents;
    let legal;
    try {
      contents = await readSource(path);
      legal = contents === null ? [] : await legalPages();
    } catch (error) {
      warn(`A share link could not be made, since the source could not be read: ${error.message}`);
      return answerJson(outgoing, 502, {});
    }
    if (contents === null) return answerJson(outgoing, 404, {});
    if (legal.includes(post) && !await person.admin()) return answerJson(outgoing, 403, { adminOnly: true });
    // Whoever may edit a post may share it while it is not yet published (ADR 0032).
    const { fields } = postParts(contents);
    if (fields?.status === 'published' || record()?.posts?.[path]?.state === 'live') return answerJson(outgoing, 409, { published: true });
    const secret = newSecret().toString('base64url');
    const id = newId().toString('base64url');
    const made = now();
    links.make({ id, kind: OPEN, post, language: tag, path, hash: sha256(secret), by: person.login, at: made.toISOString(), ends: new Date(made.getTime() + SHARE_DAYS * DAY).toISOString() });
    writeOpenLinks();
    return answerJson(outgoing, 201, { link: `${previewOrigin}${SHARE_PATH}/#${secret}`, share: shown(links.byId(id), OPEN) });
  };

  // One of the share's own pages, with nothing of the draft.
  const page = (outgoing, status, which, { to = null, refresh = null, headers = {} } = {}) => {
    outgoing.writeHead(status, { ...SHARED, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': SHARE_PAGE_POLICY, ...headers });
    outgoing.end(sharePage(which, pageLanguage(), { to, refresh }));
  };
  // A link that has ended, in `state`, or a request with no cookie of an open link: `403`, and, for
  // a link whose post was published, a lead to the published page.
  const ended = (outgoing, row = null, state = null) => {
    const address = state === 'published' ? record()?.posts?.[row.path]?.address : null;
    if (address && siteOrigin) return page(outgoing, 403, SHARE_PAGES.published, { to: new URL(address, siteOrigin).href });
    return page(outgoing, 403, SHARE_PAGES.ended);
  };

  // The page that loads nothing, and the secret it posts: the share's cookie, for its own address
  // alone, expiring with the link, and a lead on to the post's page.
  const answerOpening = async (incoming, outgoing) => {
    if (incoming.method === 'GET' || incoming.method === 'HEAD') {
      incoming.resume();
      return page(outgoing, 200, SHARE_PAGES.opening);
    }
    if (incoming.method !== 'POST') return answerMethods(incoming, outgoing, ['GET', 'HEAD', 'POST']);
    const body = await bodyOf(incoming, SECRET_LIMIT);
    const secret = body === null ? null : new URLSearchParams(body.toString('utf8')).get('secret');
    const row = SECRET.test(secret ?? '') ? links.byHash(sha256(secret)) : null;
    if (row === null) return ended(outgoing);
    const current = recordPublished(row);
    const state = stateOf(current, at());
    if (state !== OPEN) return ended(outgoing, current, state);
    const cookie = [`${cookieName}=${secret}`, `Path=${SHARE_PATH}/${row.id}/`, `Expires=${new Date(row.ends_at).toUTCString()}`, 'HttpOnly', 'SameSite=Lax', ...(secure ? ['Secure'] : [])].join('; ');
    outgoing.writeHead(303, { ...SHARED, location: `${SHARE_PATH}/${row.id}/?post`, 'set-cookie': cookie });
    return outgoing.end();
  };

  // A file of a share's build, by its path below the share's address, `rest`, beginning with `/`:
  // { file, status }, or { slash } for a folder asked for without its last slash, or null.
  const fileOf = (id, rest) => {
    let decoded;
    try {
      decoded = decodeURIComponent(rest);
    } catch {
      return null;
    }
    if (decoded.includes('\0') || decoded.split('/').some((part) => part === '..' || part === '.')) return null;
    const pages = join(releases, id, SHARE_PAGES_FOLDER);
    const wanted = normalize(join(pages, decoded));
    if (wanted !== pages && !wanted.startsWith(`${pages}${sep}`)) return null;
    const kind = (path) => statSync(path, { throwIfNoEntry: false });
    if (decoded.endsWith('/')) return kind(join(wanted, 'index.html'))?.isFile() ? { file: join(wanted, 'index.html'), status: 200 } : null;
    const found = kind(wanted);
    if (found?.isFile()) return { file: wanted, status: 200 };
    if (found?.isDirectory() && kind(join(wanted, 'index.html'))?.isFile()) return { slash: true };
    return null;
  };

  // Below a share's address: its build, to whoever holds the cookie of a link that is open, checked
  // against the store at every request.
  const answerShared = async (incoming, outgoing, id, rest, searchParams) => {
    incoming.resume();
    if (incoming.method !== 'GET' && incoming.method !== 'HEAD') return answerMethods(incoming, outgoing, ['GET', 'HEAD']);
    const row = links.byId(id);
    const given = cookieIn(incoming, cookieName);
    const holds = row !== null && SECRET.test(given ?? '') && timingSafeEqual(sha256(given), Buffer.from(row.secret_hash));
    if (!holds) return ended(outgoing);
    const state = stateNow(row);
    if (state !== OPEN) return ended(outgoing, row, state);
    const built = shareBuiltIn(releases, id);
    if (built === null) return page(outgoing, 503, SHARE_PAGES.preparing, { refresh: LOOKS_AGAIN, headers: { 'retry-after': String(LOOKS_AGAIN) } });
    const base = `${SHARE_PATH}/${id}`;
    if (rest === '/' && searchParams.has('post')) {
      outgoing.writeHead(303, { ...SHARED, location: `${base}${built.address ?? '/'}` });
      return outgoing.end();
    }
    const found = fileOf(id, rest);
    if (found?.slash) {
      outgoing.writeHead(308, { ...SHARED, location: `${base}${rest}/` });
      return outgoing.end();
    }
    const missing = join(releases, id, SHARE_PAGES_FOLDER, '404.html');
    const answer = found ?? (existsSync(missing) ? { file: missing, status: 404 } : null);
    const headers = Object.fromEntries((built.headers ?? []).map(([name, value]) => [name.toLowerCase(), value]));
    if (answer === null) {
      outgoing.writeHead(404, { ...headers, ...SHARED, 'content-type': 'text/plain; charset=utf-8' });
      return outgoing.end();
    }
    let bytes;
    try {
      bytes = readFileSync(answer.file);
    } catch {
      // The build replaced as it was read: the next request reads the new one.
      return page(outgoing, 503, SHARE_PAGES.preparing, { refresh: LOOKS_AGAIN, headers: { 'retry-after': String(LOOKS_AGAIN) } });
    }
    outgoing.writeHead(answer.status, { ...headers, ...SHARED, 'content-type': TYPES[extname(answer.file).toLowerCase()] ?? 'application/octet-stream', 'content-length': bytes.length });
    return outgoing.end(incoming.method === 'HEAD' ? undefined : bytes);
  };

  return {
    owns: (pathname) => pathname === SHARES_PATH || pathname.startsWith(`${SHARES_PATH}/`) || pathname === SHARE_PATH || pathname.startsWith(`${SHARE_PATH}/`),

    async answer(incoming, outgoing, pathname, searchParams) {
      if (pathname === SHARES_PATH || pathname.startsWith(`${SHARES_PATH}/`)) return answerShares(incoming, outgoing, pathname.slice(SHARES_PATH.length), searchParams);
      if (pathname === SHARE_PATH || pathname === `${SHARE_PATH}/`) return answerOpening(incoming, outgoing);
      const below = pathname.slice(SHARE_PATH.length + 1);
      const slash = below.indexOf('/');
      const id = slash === -1 ? below : below.slice(0, slash);
      const rest = slash === -1 ? undefined : below.slice(slash);
      if (!SHARE_ID.test(id)) {
        incoming.resume();
        return ended(outgoing);
      }
      if (rest === undefined) {
        incoming.resume();
        outgoing.writeHead(308, { ...SHARED, location: `${SHARE_PATH}/${id}/` });
        return outgoing.end();
      }
      return answerShared(incoming, outgoing, id, rest, searchParams);
    },

    // The timed duty, at the start and each minute: a link whose post the last public build made
    // live ends, a link that ended more than ENDED_KEPT_DAYS ago is forgotten, and the builder is
    // told which are open, so that it removes the build of each that ended.
    run() {
      for (const row of links.open(at())) recordPublished(row);
      links.forgetEnded(new Date(now().getTime() - ENDED_KEPT_DAYS * DAY).toISOString());
      writeOpenLinks();
    },

    // A post purged (ADR 0078): its links deleted, and their builds with them.
    forgetPost(post) {
      links.forgetPost(post);
      writeOpenLinks();
    },
  };
}
