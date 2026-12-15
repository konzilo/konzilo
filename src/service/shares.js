// Share links (ADR 0032): an editor shares a post that is not yet published with someone who has no
// account, through a link on the preview's host, `/share/#<secret>`, which shows a static build of
// its own of the published posts and that post as its latest saved version. This module is the
// service's part, in its role for editors (ADR 0044): the links in the service's data, made, listed
// and revoked at /_konzilo/shares by whoever may edit the post, each call checked against Forgejo,
// and every link of the site listed there for an Admin's *Share links* page, who revokes any;
// the share's own address, which takes the secret, sets the share's cookie and answers from the
// share's build, checking the cookie against the store at every request; and the timed duty, which
// ends a link whose post was published, forgets one that ended long ago, and tells the builder
// which links are open, so that it builds each and removes the build of each that ended.
//
// A coming version of a published post (ADR 0098) is shared as a post that is not yet published
// is, by a link made for its own source file, whatever its status: the link shows the version in
// its post's place, and ends when the version goes out, its page then leading to the post's
// published page. It ends, too, as one that has run its time, when the version's file leaves the
// source and when the version is left with no page to be shown as: its post unpublished or gone.
// A legal page's coming version is shared by an Admin alone.
//
// A link is open for the days an Admin set when it was made, under the server's ceiling, until it
// is revoked, or until its post is published, whichever comes first, and is never extended; a
// lowered ceiling and a kind the server turns off end it sooner (share-settings.js). An open link
// opens for whoever holds it. A personal link is made for one e-mail address, and mailed there
// through the mail the forms' submissions go by (ADR 0003); in each browser it opens only once a
// one-time code, mailed to that address when the page is asked for one, has been typed in, and
// each browser it opens in is recorded with its moment, which the post's form lists. The store
// holds a secret's SHA-256 alone, so that neither a copy nor a backup opens a draft; an open
// link's secret is shown once, as the link, and a personal link's only to its recipient. Nothing
// here writes a secret, a code, a cookie or a post to the log. A local copy's mail lands in its
// local mailbox (local-mailbox.js), so there a personal link, with its secret, and each of its
// codes are read in the mailbox, as the forms' mails are.

import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, fstatSync, mkdirSync, openSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize, sep } from 'node:path';

import { wentOutAs } from '../build/status.js';
import { catalogueFor } from '../catalogues.js';
import { cookieIn } from '../cookies.js';
import { isComingFolder, NO_POST, POST_UNPUBLISHED, postFileOf, VERSION_OF } from '../format/coming-version.js';
import { documentHeaders, documentTag } from '../format/documents.js';
import { UTC } from '../format/time-zone.js';
import { givenId } from '../intake/chosen-posts.js';
import { postParts } from '../intake/source.js';
import { chosenIn } from '../intake/settings.js';
import { postOf, SHARE_FAILED, SHARE_ID, SHARE_PAGES_FOLDER, SHARE_PATH, shareBuiltIn } from '../share-builds.js';
import { OPEN, PERSONAL, shareFigures, shareServerSettings } from '../share-settings.js';
import { languageTag } from '../site-description.js';
import { answerJson, answerMethods, jsonOf } from './answers.js';
import { isEmailAddress } from './email-address.js';
import { ADAPTERS, MAIL_OFF, mailSettingsIn } from './mail.js';
import { bodyOf } from './request-body.js';
import { minutesIn, SHARE_MAILS, SHARE_PAGE_POLICY, SHARE_PAGES, shareMail, sharePage } from './share-pages.js';

export const SHARES_PATH = '/_konzilo/shares';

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

// The service's data for personal links, a numbered step of store.js after SHARES_STEP: each one's
// address; each one-time code asked for, by the SHA-256 of the link's ID and the code, with when it
// was asked for and whether it was used; each wrong try at a code, by its link, with when; and each
// browser it opened in, by the SHA-256 of the browser's own cookie, with when.
export const PERSONAL_SHARES_STEP = `ALTER TABLE share_link ADD COLUMN address TEXT;
   CREATE TABLE share_code (
     link TEXT NOT NULL,
     code_hash BLOB NOT NULL,
     asked_at TEXT NOT NULL,
     used INTEGER NOT NULL DEFAULT 0
   ) STRICT;
   CREATE INDEX share_code_by_link ON share_code (link, asked_at);
   CREATE TABLE share_try (
     link TEXT NOT NULL,
     tried_at TEXT NOT NULL
   ) STRICT;
   CREATE INDEX share_try_by_link ON share_try (link, tried_at);
   CREATE TABLE share_opening (
     link TEXT NOT NULL,
     cookie_hash BLOB NOT NULL UNIQUE,
     opened_at TEXT NOT NULL
   ) STRICT;
   CREATE INDEX share_opening_by_link ON share_opening (link);`;

// The service's data for the links of coming versions (ADR 0098), a numbered step of store.js after
// PERSONAL_SHARES_STEP: the ID of the post a link's coming version named when the link was made,
// and none for a post's own link. The link's own `post` and `path` are then the coming version's.
export const VERSION_SHARES_STEP = 'ALTER TABLE share_link ADD COLUMN version_of TEXT;';

export { OPEN, PERSONAL };
// The server's settings where none is given: both kinds, and a link's ceiling alone.
const SERVER_DEFAULTS = shareServerSettings({});
const DAY = 86_400_000;
const MINUTE = 60_000;
// How long an open link that has ended stays listed in its post's form, after which it is
// forgotten.
export const ENDED_KEPT_DAYS = 30;
// How long a one-time code lasts, in minutes, which is also the window the limits below count in;
// how many codes may be mailed for one link in that window, each of which opens, so that nobody
// fills its recipient's mailbox and a first mail that is slow can still be typed; and how many
// wrong tries a link takes in it, after which no try is taken until the window has passed, so that
// guessing gets nowhere and whoever holds a forwarded link stops its recipient for no longer.
export const CODE_MINUTES = 10;
export const CODES_AT_ONCE = 3;
export const CODE_TRIES = 5;
// How long the site settings are waited for, in milliseconds, so that a source that does not answer
// holds neither the timed duty nor an editor for long.
export const SETTINGS_WAIT = 10_000;
// How often a page whose build is being made loads itself again, in seconds.
const LOOKS_AGAIN = 2;
// The most a secret posted takes, sent as a form's own encoding.
const SECRET_LIMIT = 1024;
// The most a code's form takes, sent as a form's own encoding.
const CODE_FORM_LIMIT = 1024;
// The most a link's call takes, as JSON.
const SHARE_LIMIT = 4096;

const SECRET = /^[A-Za-z0-9_-]{43}$/;
const POST_ID = /^[A-Za-z0-9_-]{1,64}$/;
const CODE = /^[0-9]{6}$/;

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

export const sha256 = (text) => createHash('sha256').update(text).digest();

// A link's state at `at`, an ISO 8601 moment: `revoked`, `published`, `expired` or `open`.
const stateOf = (row, at) => {
  if (row.revoked_at !== null) return 'revoked';
  if (row.published_at !== null) return 'published';
  return row.ends_at <= at ? 'expired' : OPEN;
};

// The links in `store`, as store.js opens it: { make(link), remove(id), ofPost(post), every(),
// keepsPersonal(), whether a personal link's record is kept, byId(id), byHash(hash), revoke(id,
// at), published(id, at), open(at), forgetEnded(openBefore, personalBefore), forgetPost(post),
// endAt(id, at) }, the last moving a link's end earlier; and a personal link's codes, wrong tries
// and openings: { codeAsked(link, hash, at), which gives the code's row, codeRemoved(row),
// codesSince(link, at), the codes asked for after `at`, the earliest first, codeUsed(code),
// triedWrong(link, at), triesSince(link, at), the moments of the wrong tries after `at`, the
// earliest first, forgetCodes(before, at), opened(link, hash, at), openedBy(hash),
// openingsOf(link), everyOpening() }, the last the moments of every link's openings, by its ID.
export function shareStore(store) {
  const insert = store.prepare(`INSERT INTO share_link (id, kind, post, language, path, secret_hash, made_by, made_at, ends_at, address, version_of)
    VALUES (:id, :kind, :post, :language, :path, :hash, :by, :at, :ends, :address, :versionOf)`);
  const remove = store.prepare('DELETE FROM share_link WHERE id = ?');
  const ofPost = store.prepare('SELECT * FROM share_link WHERE post = ? ORDER BY made_at DESC, id');
  const every = store.prepare('SELECT * FROM share_link ORDER BY made_at DESC, id');
  const keepsPersonal = store.prepare("SELECT 1 FROM share_link WHERE kind = 'personal' LIMIT 1");
  const byId = store.prepare('SELECT * FROM share_link WHERE id = ?');
  const byHash = store.prepare('SELECT * FROM share_link WHERE secret_hash = ?');
  const revoke = store.prepare('UPDATE share_link SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL AND published_at IS NULL AND ends_at > ?');
  const published = store.prepare('UPDATE share_link SET published_at = ? WHERE id = ? AND revoked_at IS NULL AND published_at IS NULL AND ends_at > ?');
  const open = store.prepare('SELECT * FROM share_link WHERE revoked_at IS NULL AND published_at IS NULL AND ends_at > ? ORDER BY id');
  const forgetEnded = store.prepare(`DELETE FROM share_link
    WHERE MIN(ends_at, COALESCE(revoked_at, ends_at), COALESCE(published_at, ends_at)) < (CASE kind WHEN 'personal' THEN :personal ELSE :open END)`);
  const forgetPost = store.prepare('DELETE FROM share_link WHERE post = :post OR version_of = :post');
  const endAt = store.prepare('UPDATE share_link SET ends_at = ? WHERE id = ? AND ends_at > ?');
  // What is kept of a link no longer kept.
  const orphanCodes = store.prepare('DELETE FROM share_code WHERE link NOT IN (SELECT id FROM share_link)');
  const orphanTries = store.prepare('DELETE FROM share_try WHERE link NOT IN (SELECT id FROM share_link)');
  const orphanOpenings = store.prepare('DELETE FROM share_opening WHERE link NOT IN (SELECT id FROM share_link)');
  const forgotWithLinks = (count) => store.forgot(count + [orphanCodes, orphanTries, orphanOpenings].reduce((sum, orphans) => sum + Number(orphans.run().changes), 0));

  const codeAsked = store.prepare('INSERT INTO share_code (link, code_hash, asked_at) VALUES (?, ?, ?)');
  const codeRemoved = store.prepare('DELETE FROM share_code WHERE rowid = ?');
  const codesSince = store.prepare('SELECT rowid, * FROM share_code WHERE link = ? AND asked_at > ? ORDER BY asked_at, rowid');
  const codeUsed = store.prepare('UPDATE share_code SET used = 1 WHERE rowid = ?');
  const triedWrong = store.prepare('INSERT INTO share_try (link, tried_at) VALUES (?, ?)');
  const triesSince = store.prepare('SELECT tried_at FROM share_try WHERE link = ? AND tried_at > ? ORDER BY tried_at, rowid');
  // A code or a wrong try from before `before` counts no more, and a link that is no longer open
  // needs neither.
  const stillOpen = 'SELECT id FROM share_link WHERE revoked_at IS NULL AND published_at IS NULL AND ends_at > :at';
  const forgetCodes = store.prepare(`DELETE FROM share_code WHERE asked_at < :before OR link NOT IN (${stillOpen})`);
  const forgetTries = store.prepare(`DELETE FROM share_try WHERE tried_at < :before OR link NOT IN (${stillOpen})`);
  const opened = store.prepare('INSERT INTO share_opening (link, cookie_hash, opened_at) VALUES (?, ?, ?)');
  const openedBy = store.prepare('SELECT link FROM share_opening WHERE cookie_hash = ?');
  const openingsOf = store.prepare('SELECT opened_at FROM share_opening WHERE link = ? ORDER BY opened_at, rowid');
  const everyOpening = store.prepare('SELECT link, opened_at FROM share_opening ORDER BY opened_at, rowid');
  return {
    make: (link) => insert.run({ address: null, versionOf: null, ...link }),
    remove: (id) => store.forgot(Number(remove.run(id).changes)),
    ofPost: (post) => ofPost.all(post),
    every: () => every.all(),
    keepsPersonal: () => keepsPersonal.get() !== undefined,
    byId: (id) => byId.get(id) ?? null,
    byHash: (hash) => byHash.get(hash) ?? null,
    revoke: (id, at) => Number(revoke.run(at, id, at).changes) > 0,
    published: (id, at) => Number(published.run(at, id, at).changes) > 0,
    open: (at) => open.all(at),
    forgetEnded: (openBefore, personalBefore) => forgotWithLinks(Number(forgetEnded.run({ open: openBefore, personal: personalBefore }).changes)),
    forgetPost: (post) => forgotWithLinks(Number(forgetPost.run({ post }).changes)),
    endAt: (id, at) => endAt.run(at, id, at),
    codeAsked: (link, hash, at) => codeAsked.run(link, hash, at).lastInsertRowid,
    codeRemoved: (row) => store.forgot(Number(codeRemoved.run(row).changes)),
    codesSince: (link, at) => codesSince.all(link, at),
    codeUsed: (code) => codeUsed.run(code.rowid),
    triedWrong: (link, at) => triedWrong.run(link, at),
    triesSince: (link, at) => triesSince.all(link, at).map((row) => row.tried_at),
    forgetCodes: (before, at) => store.forgot([forgetCodes, forgetTries].reduce((sum, forget) => sum + Number(forget.run({ before, at }).changes), 0)),
    opened: (link, hash, at) => opened.run(link, hash, at),
    openedBy: (hash) => openedBy.get(hash)?.link ?? null,
    openingsOf: (link) => openingsOf.all(link).map((row) => row.opened_at),
    everyOpening: () => {
      const openings = new Map();
      for (const { link, opened_at: at } of everyOpening.all()) openings.set(link, [...openings.get(link) ?? [], at]);
      return openings;
    },
  };
}

// The service's share links. `store`: as store.js opens it. `record()`: the last public build's
// record, as record.js reads it, which says whether a post is live. `releases`: the folder the
// builder writes each share's build in, each in a folder by the link's ID. `requests`: the file the
// builder reads the open links from. `previewOrigin`: the preview's host's, where a link opens.
// `siteOrigin`: the public site's, which a link ended by publishing leads to. `language()`: the
// site's language, which the share's own pages are in. `timeZone()`: the site's time zone, which a
// personal link's mail names its end in. `personOf(credential)`: who is asking, as
// editors.js has it, { login, admin() }, or null for whoever may not write. `isPost(path)`: whether
// a source file is a post. `versionPosts(id)`: the IDs of the posts the coming version `id` names,
// as the source stands, none for anything else. `readSource(path, { signal })`: a file of the source as it stands, its
// text, or null where there is none, given up as `signal` aborts. `settingsWait`: how long the site
// settings are waited for, in milliseconds. `deliver(settings, mail)`: hands a mail to the adapter
// an Admin chose, as mail-delivery.js gives it, or null where the service sends none. `mailStart`:
// the mail settings in use until an Admin keeps any, as mail.js's mailSettingsIn() takes them.
// `postTitles()`: each post's title, by its source file, a Map, which the *Share links* page names
// a post by; it throws where the source cannot be read. `kinds`: the kinds the server allows, OPEN
// and PERSONAL, and `ceilings`: its { days, recordDays }, the latter null where it sets none, as
// share-settings.js reads them; with no kind, nothing here answers but `404`, but the *Share links*
// page's list of the records still kept, and the timed duty ends every open link. `now()`: the
// moment. `newSecret()`, `newId()`: 32 and 16 random bytes. `newCode()`: a one-time code's number,
// below a million.
export function shareLinks({ store, record = () => null, releases, requests = null, previewOrigin, siteOrigin = null, language = () => null, timeZone = () => UTC, personOf, isPost = () => true, versionPosts = async () => [], readSource, deliver = null, mailStart = MAIL_OFF, postTitles = async () => new Map(), kinds = SERVER_DEFAULTS.kinds, ceilings = SERVER_DEFAULTS.ceilings, settingsWait = SETTINGS_WAIT, now = () => new Date(), warn = console.error, newSecret = () => randomBytes(32), newId = () => randomBytes(16), newCode = () => randomInt(0, 1_000_000) }) {
  const links = shareStore(store);
  // Whether the server allows a kind of link; a link of a kind it does not is no link at all.
  const allowed = (kind) => kinds.includes(kind);
  const ofAllowedKind = (row) => (row !== null && allowed(row.kind) ? row : null);
  const secure = new URL(previewOrigin).protocol === 'https:';
  // A `__Secure-` name over HTTPS, since `__Host-` needs the path `/`, and a plain one on
  // http://localhost, whose Secure cookie WebKit refuses (ADR 0002).
  const cookieName = secure ? '__Secure-konzilo-share' : 'konzilo-share';
  // A personal link's secret, which a browser holds while it asks for a code and types it in, and
  // which opens nothing.
  const codeCookieName = secure ? '__Secure-konzilo-share-code' : 'konzilo-share-code';
  const at = () => now().toISOString();
  const pageLanguage = () => catalogueFor(language());

  // How the site sends mail, as an Admin set it on the *Mail* page, or as the site starts, and
  // whether it sends any, which a personal link needs; and whether a personal link can be made now,
  // which takes both the server's leave and the site's mail.
  const mailSettings = () => mailSettingsIn(store, mailStart);
  const mails = () => deliver !== null && mailSettings().adapter !== MAIL_OFF.adapter && ADAPTERS.includes(mailSettings().adapter);
  const personalNow = () => allowed(PERSONAL) && mails();
  // Mails `written`, { subject, text }, to `to`, in the site's language, or throws, saying why.
  const mailTo = async (to, written) => {
    const settings = mailSettings();
    const { refused } = await deliver(settings, { from: settings[settings.adapter].sender, to: [to], replyTo: null, ...written, language: languageTag(language() ?? null), date: now() });
    if (refused.length > 0) throw new Error('the mail server refused the address');
  };

  // Writes the file that names the open links to the builder, whole and moved into place.
  const writeOpenLinks = () => {
    if (requests === null) return;
    const open = links.open(at()).map(({ id, path }) => ({ id, path }));
    mkdirSync(dirname(requests), { recursive: true });
    writeFileSync(`${requests}.new`, `${JSON.stringify(open)}\n`);
    renameSync(`${requests}.new`, requests);
  };

  // Whether a link is a coming version's (ADR 0098), by the folder of its source file.
  const ofVersion = (row) => isComingFolder(row.path.split('/')[0]);
  // What the last public build's record says of the post a coming version's link shows the version
  // in the place of, the post the version's file named when that build read it, or, where it read
  // no such file, when the link was made; or undefined.
  const postOfVersion = (row) => {
    const posts = record()?.posts ?? {};
    const named = posts[row.path]?.versionOf ?? row.version_of;
    return named ? posts[postFileOf(row.path, named)] : undefined;
  };
  // Whether the last public build made a link's post live, whose page is public now, which ends it.
  // A coming version's link ends so when the version has gone out: while its file stands, the
  // record says of it when it went out; once the save that brings it into its post's own file has
  // removed it, the record says of the post that its content is from that file.
  const madeLive = (row) => {
    const entry = record()?.posts?.[row.path];
    if (!ofVersion(row)) return entry?.state === 'live';
    return entry ? Boolean(entry.out) : postOfVersion(row)?.fromVersion === row.path;
  };
  // Whether the last public build left a coming version's link nothing to show: the version has no
  // post, or its post is not published, a draft, one that waits or one its publishing set holds
  // back, so that no page is the version's post's.
  const UNPUBLISHED = ['off', 'waiting', 'held-back'];
  const unshown = (row) => {
    const entry = ofVersion(row) ? record()?.posts?.[row.path] : undefined;
    if (!entry) return false;
    if (entry.why === NO_POST || entry.why === POST_UNPUBLISHED) return true;
    const post = postOfVersion(row);
    return !post || UNPUBLISHED.includes(post.state);
  };
  // A link's state now, an open one whose post was made live ended by publishing, and one left
  // with nothing to show ended as one that has run its time, read without writing anything; the
  // timed duty and a secret posted record it.
  const stateNow = (row) => {
    const state = stateOf(row, at());
    if (state !== OPEN) return state;
    return madeLive(row) ? 'published' : unshown(row) ? 'expired' : OPEN;
  };
  // Records the end of a link whose post the last public build made live, or left with nothing to
  // show, and writes the open links anew for the builder; gives the row as it then stands.
  const recordEnd = (row) => {
    if (stateOf(row, at()) !== OPEN) return row;
    if (madeLive(row)) links.published(row.id, at());
    else if (unshown(row)) links.endAt(row.id, at());
    else return row;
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
  // The moments a browser first opened a link, a personal one's, the earliest first.
  const openingsOf = (row) => (row.kind === PERSONAL ? links.openingsOf(row.id) : []);
  // A link as its post's form lists it, without its secret, which no one is shown again: in its
  // state now, marked where the builder failed to build it while open, by `failed`, as
  // buildsFailed() gives it, and, a personal link, with its address and its openings, read from
  // the store unless given.
  const shown = (row, { failed = {}, openings = openingsOf(row) } = {}) => {
    const state = stateNow(row);
    return {
      id: row.id,
      kind: row.kind,
      language: row.language,
      path: row.path,
      madeBy: row.made_by,
      madeAt: row.made_at,
      // One that ended before its time, which the timed duty has yet to record, ended by now.
      endsAt: state === 'expired' && row.ends_at > at() ? at() : row.ends_at,
      revokedAt: row.revoked_at,
      publishedAt: row.published_at,
      state,
      buildFailed: state === OPEN && Object.hasOwn(failed, row.id),
      ...(row.kind === PERSONAL ? { address: row.address, openings } : {}),
    };
  };

  // A file of the source as it stands, or null where there is none; throws where the source cannot
  // be read, and where it is not read within SETTINGS_WAIT, naming the file as `named`, which is
  // never a post's path, since the log holds no post.
  const readWithin = async (path, named) => {
    const stop = new AbortController();
    let timer;
    const timedOut = new Promise((_, fail) => {
      timer = setTimeout(() => {
        stop.abort();
        fail(new Error(`${named} was not read within ${settingsWait / 1000} seconds`));
      }, settingsWait);
    });
    try {
      return await Promise.race([readSource(path, { signal: stop.signal }), timedOut]);
    } finally {
      clearTimeout(timer);
    }
  };

  // The site settings an Admin saved, settings.json as it stands, or null where there is none;
  // throws where the source cannot be read, where it is not read within SETTINGS_WAIT, and where it
  // holds no JSON, which is no sign that an Admin saved nothing. They choose the legal pages, and
  // give the days a link lasts and a personal link's record is kept, under the server's ceilings.
  const siteSettings = async () => {
    const settings = await readWithin('settings.json', 'settings.json');
    if (settings === null) return null;
    try {
      return JSON.parse(settings);
    } catch {
      throw new Error('settings.json holds no JSON');
    }
  };
  // The figures, { days, recordDays }, from the site settings, kept as last read for a timed duty
  // that cannot read them; null until they have been read since the start.
  let lastFigures = null;
  const figuresOf = (settings) => {
    lastFigures = shareFigures(settings, ceilings);
    return lastFigures;
  };

  // The site settings, or `502` where the source cannot be read, and undefined.
  const settingsOr502 = async (outgoing, what) => {
    try {
      return await siteSettings();
    } catch (error) {
      warn(`A post's share links could not be ${what}, since the source could not be read: ${error.message}`);
      answerJson(outgoing, 502, {});
      return undefined;
    }
  };

  // Answers `403` where a legal page's links, chosen in the site settings, `settings`, are made,
  // listed or revoked by someone who is no Admin (ADR 0052), and says whether it answered. `posts`:
  // the IDs of the posts the links are of, a coming version's link being its post's here, since a
  // legal page's coming version is an Admin's alone, as a change to the page is (ADR 0098).
  const refusedAt = async (outgoing, person, posts, settings) => {
    const legal = chosenIn(settings).legalPages;
    if (!posts.some((post) => legal.includes(post)) || await person.admin()) return false;
    answerJson(outgoing, 403, { adminOnly: true });
    return true;
  };
  // The post a link is of, for that: its own, or the one its coming version named.
  const postOfLink = (row) => row.version_of ?? row.post;

  // The *Share links* page's list, an Admin's alone: every link of the site, open, and ended while
  // its record is kept, the latest made first, each with its post's ID and title, a personal one
  // with its recipient and openings, as its post's form shows them, with the kinds the server
  // allows, which the page filters by. A link of a kind the server no longer allows is not listed,
  // but a personal link that has ended, whose record outlives the setting and is listed while it
  // is kept. An Editor is told only that the page is an Admin's. A post whose title cannot be read
  // is named by its ID. A coming version's link has its post's title, and the post's ID as
  // `versionOf`, by which the page names it as a coming version of that post; its `post` and its
  // `path` are the coming version's own, which its form is found by.
  const answerSiteShares = async (outgoing, person) => {
    if (!await person.admin()) return answerJson(outgoing, 403, { adminOnly: true });
    let titles = new Map();
    try {
      titles = await postTitles();
    } catch (error) {
      warn(`The share links were listed without their posts' titles, since the source could not be read: ${error.message}`);
    }
    const failed = buildsFailed();
    const openings = links.everyOpening();
    const listed = (row) => allowed(row.kind) || (row.kind === PERSONAL && stateNow(row) !== OPEN);
    const shares = links.every().filter(listed).map((row) => ({
      ...shown(row, { failed, openings: openings.get(row.id) ?? [] }),
      post: row.post,
      title: titles.get(row.version_of ? postFileOf(row.path, row.version_of) : row.path) ?? null,
      ...(row.version_of ? { versionOf: row.version_of } : {}),
    }));
    return answerJson(outgoing, 200, { shares, kinds });
  };

  const answerShares = async (incoming, outgoing, below, searchParams) => {
    const methods = below === '' ? ['GET', 'POST'] : ['DELETE'];
    if (!methods.includes(incoming.method)) return answerMethods(incoming, outgoing, methods);
    const person = await personOf(incoming.headers.authorization);
    if (person === null) {
      incoming.resume();
      return answerJson(outgoing, 401, {});
    }
    if (incoming.method === 'GET' && !searchParams.has('post')) {
      incoming.resume();
      return answerSiteShares(outgoing, person);
    }
    if (incoming.method === 'GET') {
      incoming.resume();
      const post = searchParams.get('post');
      if (!POST_ID.test(post ?? '')) return answerJson(outgoing, 400, {});
      const settings = await settingsOr502(outgoing, 'listed');
      const rows = links.ofPost(post);
      // A coming version with no link yet is its post's by what its file names (ADR 0098).
      let named = [];
      try {
        named = await versionPosts(post);
      } catch (error) {
        warn(`Which post a coming version names could not be read, so its links are listed as any post's: ${error.message}`);
      }
      if (settings === undefined || await refusedAt(outgoing, person, [post, ...named, ...rows.map(postOfLink)], settings)) return undefined;
      const failed = buildsFailed();
      const shares = rows.filter((row) => allowed(row.kind)).map((row) => shown(row, { failed }));
      // With the kinds the form may make, how many days a new link lasts, and whether a personal
      // link can be made now, which it cannot where the site sends no mail.
      return answerJson(outgoing, 200, { shares, kinds, days: figuresOf(settings).days, personal: personalNow() });
    }
    if (incoming.method === 'DELETE') {
      incoming.resume();
      const id = below.slice(1);
      const row = SHARE_ID.test(id) ? links.byId(id) : null;
      if (row === null) return answerJson(outgoing, 404, {});
      const settings = await settingsOr502(outgoing, 'revoked');
      if (settings === undefined || await refusedAt(outgoing, person, [postOfLink(row)], settings)) return undefined;
      links.revoke(id, at());
      writeOpenLinks();
      return answerJson(outgoing, 200, { share: shown(links.byId(id)) });
    }
    const given = await jsonOf(incoming, outgoing, SHARE_LIMIT);
    if (given === undefined) return undefined;
    const path = given?.path;
    if (typeof path !== 'string' || !isPost(path)) return answerJson(outgoing, 400, {});
    const { post, language: tag } = postOf(path);
    if (!POST_ID.test(post)) return answerJson(outgoing, 400, {});
    const kind = given.kind ?? OPEN;
    if (kind !== OPEN && kind !== PERSONAL) return answerJson(outgoing, 400, {});
    // A kind the server does not allow is never made.
    if (!allowed(kind)) return answerJson(outgoing, 409, { kindOff: true });
    const address = kind === PERSONAL && typeof given.address === 'string' ? given.address.trim() : null;
    if (kind === PERSONAL && !isEmailAddress(address)) return answerJson(outgoing, 400, { address: 'not-email' });
    // Where the service cannot send mail, no personal link is made.
    if (kind === PERSONAL && !mails()) return answerJson(outgoing, 409, { mailOff: true });
    // A coming version's link is made for the version's own file (ADR 0098), and shows the version
    // in the place of the post that file names.
    const version = isComingFolder(path.split('/')[0]);
    let contents;
    let settings;
    let versionOf = null;
    let postStands = true;
    try {
      contents = await readSource(path);
      settings = contents === null ? null : await siteSettings();
      versionOf = contents !== null && version ? givenId(postParts(contents).fields?.[VERSION_OF]) : null;
      if (versionOf !== null) postStands = await readSource(postFileOf(path, versionOf)) !== null;
    } catch (error) {
      warn(`A share link could not be made, since the source could not be read: ${error.message}`);
      return answerJson(outgoing, 502, {});
    }
    // A coming version whose file went as it was brought into its post's own has gone out, which
    // a form of it opened before is told as of one whose file still stands.
    if (contents === null && version && wentOutAs(record(), path) !== null) return answerJson(outgoing, 409, { published: true });
    if (contents === null) return answerJson(outgoing, 404, {});
    if (await refusedAt(outgoing, person, [versionOf ?? post], settings)) return undefined;
    if (version) {
      // Whoever may edit a coming version may share it, whatever its status, until it goes out,
      // while it has a post that is published, in whose place the link shows it.
      const asked = { path, version_of: versionOf };
      const read = record()?.posts?.[path];
      if (versionOf === null || !postStands || read?.why === NO_POST) return answerJson(outgoing, 409, { noPost: true });
      if (madeLive(asked)) return answerJson(outgoing, 409, { published: true });
      if (read?.why === POST_UNPUBLISHED || UNPUBLISHED.includes(postOfVersion(asked)?.state)) return answerJson(outgoing, 409, { postUnpublished: true });
    } else {
      // Whoever may edit a post may share it while it is not yet published (ADR 0032).
      const { fields } = postParts(contents);
      if (fields?.status === 'published' || record()?.posts?.[path]?.state === 'live') return answerJson(outgoing, 409, { published: true });
    }
    const secret = newSecret().toString('base64url');
    const id = newId().toString('base64url');
    const made = now();
    // It lasts the days an Admin set, under the server's ceiling, which a later change leaves as
    // it is.
    const ends = new Date(made.getTime() + figuresOf(settings).days * DAY);
    const link = `${previewOrigin}${SHARE_PATH}/#${secret}`;
    links.make({ id, kind, post, language: tag, path, hash: sha256(secret), by: person.login, at: made.toISOString(), ends: ends.toISOString(), address, versionOf });
    if (kind === PERSONAL) {
      // The link goes to its recipient alone, and is not kept where it could not be mailed.
      try {
        await mailTo(address, shareMail(SHARE_MAILS.link, pageLanguage(), { name: person.name ?? person.login, link, ends }, timeZone()));
      } catch (error) {
        links.remove(id);
        writeOpenLinks();
        warn(`A personal share link could not be mailed, and was not made: ${error.message}`);
        return answerJson(outgoing, 502, { mailFailed: true });
      }
    }
    writeOpenLinks();
    const share = shown(links.byId(id));
    return answerJson(outgoing, 201, kind === PERSONAL ? { share } : { link, share });
  };

  // One of the share's own pages, with nothing of the draft; `wait`, where a limit stops what was
  // asked, the minutes until it no longer does.
  const page = (outgoing, status, which, { to = null, refresh = null, action = null, wait = null, headers = {} } = {}) => {
    outgoing.writeHead(status, { ...SHARED, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': SHARE_PAGE_POLICY, ...headers });
    const language = pageLanguage();
    const values = { minutes: CODE_MINUTES, ...(wait === null ? {} : { wait: minutesIn(language, wait) }) };
    outgoing.end(sharePage(which, language, { to, refresh, action, values }));
  };
  // A cookie for the share's own address of the link `row` alone, which lasts as `lasting` says;
  // one that expires with the link; and one cleared.
  const cookieOf = (row, name, value, lasting) => [`${name}=${value}`, `Path=${SHARE_PATH}/${row.id}/`, lasting, 'HttpOnly', 'SameSite=Lax', ...(secure ? ['Secure'] : [])].join('; ');
  const cookieFor = (row, name, value) => cookieOf(row, name, value, `Expires=${new Date(row.ends_at).toUTCString()}`);
  const cleared = (row, name) => cookieOf(row, name, '', 'Max-Age=0');
  // Whether `given`, a cookie's value, is the secret of the link `row`.
  const isSecretOf = (row, given) => SECRET.test(given ?? '') && timingSafeEqual(sha256(given), Buffer.from(row.secret_hash));
  // A link that has ended, in `state`, or a request with no cookie of an open link: `403`, and, for
  // a link whose post was published, a lead to the published page, which for a coming version that
  // has gone out is its post's.
  const ended = (outgoing, row = null, state = null) => {
    const address = state === 'published' ? (ofVersion(row) ? postOfVersion(row) : record()?.posts?.[row.path])?.address : null;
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
    const row = SECRET.test(secret ?? '') ? ofAllowedKind(links.byHash(sha256(secret))) : null;
    if (row === null) return ended(outgoing);
    const current = recordEnd(row);
    const state = stateOf(current, at());
    if (state !== OPEN) return ended(outgoing, current, state);
    // A personal link's browser holds the secret in a cookie that opens nothing, while it asks for
    // a code and types it in, unless it has opened the link before.
    const cookie = cookieFor(row, row.kind === PERSONAL ? codeCookieName : cookieName, secret);
    outgoing.writeHead(303, { ...SHARED, location: `${SHARE_PATH}/${row.id}/?post`, 'set-cookie': cookie });
    return outgoing.end();
  };

  // A personal link's page for a browser that holds its secret and has not opened it: one that asks
  // for a code to be mailed to the link's address, which it never shows, and one that takes the
  // code, which opens the link in that browser alone, by a cookie of its own, and records the
  // moment. Each code mailed in the last CODE_MINUTES opens, once, up to the last CODES_AT_ONCE,
  // which is as many as are mailed in that time; CODE_TRIES wrong tries in it, in any browser,
  // stop every try at the link until the first of them is CODE_MINUTES old.
  const answerCode = async (incoming, outgoing, row) => {
    const action = `${SHARE_PATH}/${row.id}/`;
    if (incoming.method !== 'POST') {
      incoming.resume();
      return page(outgoing, 200, SHARE_PAGES.personal, { action });
    }
    const body = await bodyOf(incoming, CODE_FORM_LIMIT);
    const form = new URLSearchParams(body === null ? '' : body.toString('utf8'));
    const windowStart = new Date(now().getTime() - CODE_MINUTES * MINUTE).toISOString();
    // `429` for a limit that stops what was asked, saying how long until `since`, a moment in the
    // window, has left it, and with it the limit.
    const stopped = (which, since) => {
      const seconds = Math.max(1, Math.ceil((new Date(since).getTime() + CODE_MINUTES * MINUTE - now().getTime()) / 1000));
      return page(outgoing, 429, which, { action, wait: Math.ceil(seconds / 60), headers: { 'retry-after': String(seconds) } });
    };
    if (form.has('code')) {
      const tries = links.triesSince(row.id, windowStart);
      if (tries.length >= CODE_TRIES) return stopped(SHARE_PAGES.tooManyTries, tries.at(-CODE_TRIES));
      const usable = links.codesSince(row.id, windowStart).slice(-CODES_AT_ONCE).filter((code) => code.used === 0);
      if (usable.length === 0) return page(outgoing, 200, SHARE_PAGES.codeSpent, { action });
      const typed = form.get('code').replace(/\s+/g, '');
      const hash = CODE.test(typed) ? sha256(`${row.id}:${typed}`) : null;
      const code = hash === null ? undefined : usable.find((one) => timingSafeEqual(hash, Buffer.from(one.code_hash)));
      if (code !== undefined) {
        links.codeUsed(code);
        const own = newSecret().toString('base64url');
        links.opened(row.id, sha256(own), at());
        outgoing.writeHead(303, { ...SHARED, location: `${SHARE_PATH}/${row.id}/?post`, 'set-cookie': [cookieFor(row, cookieName, own), cleared(row, codeCookieName)] });
        return outgoing.end();
      }
      links.triedWrong(row.id, at());
      const triedNow = [...tries, at()];
      if (triedNow.length >= CODE_TRIES) return stopped(SHARE_PAGES.tooManyTries, triedNow.at(-CODE_TRIES));
      return page(outgoing, 200, SHARE_PAGES.wrongCode, { action });
    }
    const asked = links.codesSince(row.id, windowStart);
    if (asked.length >= CODES_AT_ONCE) return stopped(SHARE_PAGES.tooManyCodes, asked.at(-CODES_AT_ONCE).asked_at);
    const code = String(newCode()).padStart(6, '0');
    // Recorded before its mail is sent, so that requests in parallel count it, and removed where
    // the mail fails, so that it counts against nothing.
    const recorded = links.codeAsked(row.id, sha256(`${row.id}:${code}`), at());
    try {
      if (!mails()) throw new Error('the site sends no mail');
      await mailTo(row.address, shareMail(SHARE_MAILS.code, pageLanguage(), { code, minutes: CODE_MINUTES }));
    } catch (error) {
      links.codeRemoved(recorded);
      warn(`A one-time code for a personal share link could not be mailed: ${error.message}`);
      return page(outgoing, 503, SHARE_PAGES.codeNotSent, { action });
    }
    return page(outgoing, 200, SHARE_PAGES.codeSent, { action });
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

  // Below a share's address: its build, to whoever holds the cookie of a link that is open, an open
  // link's secret or a browser's own where a personal link opened, checked against the store at
  // every request; and a personal link's page that asks for a code, to a browser that holds its
  // secret alone, which posts to the share's own address.
  const answerShared = async (incoming, outgoing, id, rest, searchParams) => {
    const row = ofAllowedKind(links.byId(id));
    const personal = row?.kind === PERSONAL;
    const methods = personal && rest === '/' ? ['GET', 'HEAD', 'POST'] : ['GET', 'HEAD'];
    if (!methods.includes(incoming.method)) return answerMethods(incoming, outgoing, methods);
    const given = cookieIn(incoming, cookieName);
    const holds = row !== null && (personal ? SECRET.test(given ?? '') && links.openedBy(sha256(given)) === row.id : isSecretOf(row, given));
    const asking = !holds && personal && isSecretOf(row, cookieIn(incoming, codeCookieName));
    if (!holds && !asking) {
      incoming.resume();
      return ended(outgoing);
    }
    const state = stateNow(row);
    if (state !== OPEN) {
      incoming.resume();
      return ended(outgoing, row, state);
    }
    if (asking) return answerCode(incoming, outgoing, row);
    incoming.resume();
    if (incoming.method === 'POST') {
      outgoing.writeHead(303, { ...SHARED, location: `${SHARE_PATH}/${id}/?post` });
      return outgoing.end();
    }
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
    // A document the post names, which may be large, is served as it is read, with a document's
    // own headers, its ETag among them, as the public site serves it (ADR 0051), under the share's
    // own: never kept, never indexed.
    const document = answer.status === 200 ? (built.documents ?? []).find(({ address }) => address === rest) : undefined;
    if (document) {
      let handle;
      try {
        handle = openSync(answer.file, 'r');
      } catch {
        return page(outgoing, 503, SHARE_PAGES.preparing, { refresh: LOOKS_AGAIN, headers: { 'retry-after': String(LOOKS_AGAIN) } });
      }
      const own = Object.fromEntries(documentHeaders(document.name).map(([name, value]) => [name.toLowerCase(), value]));
      outgoing.writeHead(200, { ...headers, ...own, etag: documentTag(document.hash), ...SHARED, 'content-length': fstatSync(handle).size });
      const stream = createReadStream(null, { fd: handle });
      if (incoming.method === 'HEAD') {
        stream.destroy();
        return outgoing.end();
      }
      stream.on('error', (error) => outgoing.destroy(error));
      return stream.pipe(outgoing);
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
      const api = pathname === SHARES_PATH || pathname.startsWith(`${SHARES_PATH}/`);
      // With no kind allowed, there are no share links: nothing answers but `404`, but the *Share
      // links* page's list, since a personal link's record outlives the setting.
      const siteList = pathname === SHARES_PATH && incoming.method === 'GET' && !searchParams.has('post');
      if (kinds.length === 0 && !siteList) {
        incoming.resume();
        if (api) return answerJson(outgoing, 404, {});
        outgoing.writeHead(404, { ...SHARED, 'content-type': 'text/plain; charset=utf-8' });
        return outgoing.end();
      }
      if (api) return answerShares(incoming, outgoing, pathname.slice(SHARES_PATH.length), searchParams);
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

    // The timed duty, at the start and each minute: an open link of a kind the server does not
    // allow ends, one that lasts past the server's ceiling is shortened to it, ending one older
    // than it, a link whose post the last public build made live ends, and the builder is told
    // which links are open, so that it removes the build of each that ended, before anything waits
    // for the source; then an open link that ended more than ENDED_KEPT_DAYS ago is forgotten, and
    // a personal one, with its record, the days an Admin set after it ended, under the server's
    // ceiling, and a code that no longer counts. Where the site settings cannot be read, the
    // figures last read hold; where none has been read since the start, no personal link is
    // forgotten, since a record an Admin keeps longer than the default is never deleted by a guess.
    async run() {
      for (const row of links.open(at())) {
        const ceiling = new Date(new Date(row.made_at).getTime() + ceilings.days * DAY).toISOString();
        if (!allowed(row.kind)) links.endAt(row.id, at());
        else if (ceiling < row.ends_at) links.endAt(row.id, ceiling);
      }
      for (const row of links.open(at())) recordEnd(row);
      writeOpenLinks();
      let figures;
      try {
        figures = figuresOf(await siteSettings());
      } catch (error) {
        warn(`The share links' site settings could not be read, so the figures last read hold: ${error.message}`);
        figures = lastFigures;
      }
      // A coming version's link whose file the last public build did not read: one saved a moment
      // ago, or one that has left the source, deleted by itself or with its post, which ends the
      // link. Where the source cannot be read, it stays open until the next look.
      for (const row of links.open(at())) {
        if (!ofVersion(row) || record()?.posts?.[row.path]) continue;
        try {
          if (await readWithin(row.path, 'a shared coming version') === null) links.endAt(row.id, at());
        } catch (error) {
          warn(`Whether a shared coming version still stands could not be read, so its link stays open for now: ${String(error.message).split(row.path).join('its file')}`);
        }
      }
      const daysAgo = (days) => new Date(now().getTime() - days * DAY).toISOString();
      // No moment is before '', so with no figures no personal link is forgotten.
      links.forgetEnded(daysAgo(ENDED_KEPT_DAYS), figures === null ? '' : daysAgo(figures.recordDays));
      links.forgetCodes(new Date(now().getTime() - CODE_MINUTES * MINUTE).toISOString(), at());
      writeOpenLinks();
    },

    // What the privacy texts say of personal links, which keep a record of who opened them, where
    // one can be made now, the server allowing them and the site sending mail, or a record of one
    // is still kept, whatever the server allows now: { days, recordDays }, the most days a personal
    // link still open lasts, the days an Admin set where no such link was made to last longer, and
    // the days a record is kept after its link ends, as the site settings give them now, under the
    // server's ceilings; else null. Throws where the site settings cannot be read.
    async privacyFigures() {
      if (!personalNow() && !links.keepsPersonal()) return null;
      const { days, recordDays } = figuresOf(await siteSettings());
      const lasting = links.open(at()).filter((row) => row.kind === PERSONAL)
        .map((row) => Math.ceil((new Date(row.ends_at).getTime() - new Date(row.made_at).getTime()) / DAY));
      return { days: Math.max(days, ...lasting), recordDays };
    },

    // A post purged (ADR 0078), or a coming version: its links deleted, and their builds with them,
    // and with a post the links of its coming versions, which name it.
    forgetPost(post) {
      links.forgetPost(post);
      writeOpenLinks();
    },
  };
}
