// The releases a web server serves from one folder: each a complete set of pages with the web
// server's rules beside them, the redirects the service reads, and the consent revision it reads
// where the build wrote one, and `current`, a link that moves to a new one all at once, so that a
// visitor gets one release or the other and never a mix. Only the one before stays with it, since
// a request may still be reading it.
//
// The web server takes a release's rules a second or two after `current` has moved, as it looks
// for a change of them (ADR 0051), so its rules do not reach the pages through `current`: they
// name, first, a link below `by-rules/` by the rules' own hash, which leads to the newest release
// with those rules. Rules that change lead to the new pages only once the web server takes them,
// and until then the rules before lead to the pages before; rules that stay the same are the same
// file, which the web server does not reload, and lead to the new pages as the link moves. A
// visitor never gets one release's rules with another's pages.

import { createHash } from 'node:crypto';
import { constants, copyFileSync, cpSync, existsSync, linkSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';

import { ALTERNATE_MARKS } from './web-server.js';

const RELEASES = 'releases';
const CURRENT = 'current';
const KEPT = 2;
// A release's pages, which the web server serves.
export const RELEASE_PAGES = 'pages';
const RULES = 'web-rules.caddy';
// The links by which a release's rules name its pages, each by the rules' hash, leading to the
// newest release with those rules. The web server imports a release's rules with the folder it
// sees this one as, its first argument.
const BY_RULES = 'by-rules';
const rulesKey = (rules) => createHash('sha256').update(rules).digest('hex').slice(0, 16);
const rulesFile = (rules) => `root * {args[0]}/${BY_RULES}/${rulesKey(rules)}/${RELEASE_PAGES}\n${rules}`;
// The release's redirects as the build wrote them, beside its pages, which the log of addresses
// not found reads (ADR 0040).
export const RELEASE_REDIRECTS = '_redirects';
// What a build writes for the web server, and no address of a visitor's.
export const FOR_THE_WEB_SERVER = ['_headers', '_redirects', '_markdown', '_documents'];
// The documents a release holds, each its address and its hash, beside its pages, where the next
// release reads which of its documents it may link rather than copy.
const RELEASE_DOCUMENTS = 'documents.json';
// What a public build writes for the service among its pages, its consent revision with what its
// pages showed (ADR 0049), and the file the release holds it in beside its pages, where the service
// reads it.
export const BUILT_CONSENT_REVISION = '_consent.json';
export const RELEASE_CONSENT_REVISION = 'consent.json';

// When the release `name` was made, in ms, as its name begins: a build's by when the build began,
// to the millisecond (build.js), an import's by when its archive was made, to the second
// (archive/import.js), each in UTC in ISO 8601's basic form; or null for a name that says neither.
export function releaseMade(name) {
  const [, day, time, fraction = ''] = /^(\d{8})T(\d{6})(\.\d{3})?Z-/.exec(name ?? '') ?? [];
  if (!day) return null;
  const made = Date.parse(`${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}T${time.slice(0, 2)}:${time.slice(2, 4)}:${time.slice(4)}${fraction}Z`);
  return Number.isNaN(made) ? null : made;
}

export function releases(folder) {
  const below = join(folder, RELEASES);
  const current = () => {
    try {
      return basename(readlinkSync(join(folder, CURRENT)));
    } catch {
      return null;
    }
  };
  return {
    current,

    // Copies `built` in as the release `name`, with these rules and the build's redirects beside
    // its pages and the marks of its Markdown alternates among them, `marks`, each an empty file
    // at its path from the pages' root (web-server.js), in place of any the build wrote there, and
    // makes it what visitors get. The web server looks for a change of its rules by itself, and
    // for a mark at each request. `alone`: no release from before stays, as after a purge, which
    // one may hold what it took (ADR 0078). `documents`: the documents among its pages, each {
    // address, hash }, as releaseDocuments() reads them (web-server.js); one with the hash it had
    // in the release before is a hard link to that one's file, so that a large report costs one
    // copy whichever release holds it, and the rest are copied.
    publish(built, name, rules = '', marks = [], { alone = false, documents = [] } = {}) {
      mkdirSync(below, { recursive: true });
      const making = join(below, `.${name}`);
      rmSync(making, { recursive: true, force: true });
      const before = current() === null ? new Map() : heldDocuments(join(below, current()));
      const linked = new Map();
      for (const { address, hash } of documents) {
        const from = join(below, current() ?? '', RELEASE_PAGES, address);
        if (before.get(address) === hash && statSync(from, { throwIfNoEntry: false })?.size === statSync(join(built, address), { throwIfNoEntry: false })?.size) linked.set(join(built, address), from);
      }
      cpSync(built, join(making, RELEASE_PAGES), { recursive: true, filter: (path) => !linked.has(path) });
      for (const [path, from] of linked) {
        const to = join(making, RELEASE_PAGES, relative(built, path));
        mkdirSync(dirname(to), { recursive: true });
        try {
          linkSync(from, to);
        } catch {
          // Another file system, where a link cannot reach: a copy, as clonable as it can be.
          copyFileSync(path, to, constants.COPYFILE_FICLONE);
        }
      }
      if (documents.length > 0) writeFileSync(join(making, RELEASE_DOCUMENTS), `${JSON.stringify(Object.fromEntries(documents.map(({ address, hash }) => [address, hash])))}\n`);
      writeFileSync(join(making, RELEASE_REDIRECTS), existsSync(join(built, RELEASE_REDIRECTS)) ? readFileSync(join(built, RELEASE_REDIRECTS)) : '');
      for (const file of FOR_THE_WEB_SERVER) rmSync(join(making, RELEASE_PAGES, file), { force: true });
      if (existsSync(join(making, RELEASE_PAGES, BUILT_CONSENT_REVISION))) renameSync(join(making, RELEASE_PAGES, BUILT_CONSENT_REVISION), join(making, RELEASE_CONSENT_REVISION));
      rmSync(join(making, RELEASE_PAGES, ALTERNATE_MARKS), { recursive: true, force: true });
      for (const mark of marks) {
        mkdirSync(dirname(join(making, RELEASE_PAGES, mark)), { recursive: true });
        writeFileSync(join(making, RELEASE_PAGES, mark), '');
      }
      writeFileSync(join(making, RULES), rulesFile(rules));
      renameSync(making, join(below, name));
      mkdirSync(join(folder, BY_RULES), { recursive: true });
      moveLink(join(folder, BY_RULES, rulesKey(rules)), join('..', RELEASES, name));
      moveLink(join(folder, CURRENT), join(RELEASES, name));
      this.tidy(alone ? 1 : KEPT);
    },

    // Removes what no longer serves: older releases, one that a stop left half made, the links
    // of rules to releases gone, and whatever else lies in the folder, which only this code
    // writes in.
    tidy(kept = KEPT) {
      for (const name of readdirSync(folder)) {
        if (name !== RELEASES && name !== CURRENT && name !== BY_RULES) rmSync(join(folder, name), { recursive: true, force: true });
      }
      if (!existsSync(below)) return;
      const here = current();
      const names = readdirSync(below).filter((name) => lstatSync(join(below, name)).isDirectory());
      const staying = new Set(names.filter((name) => !name.startsWith('.')).sort().slice(-kept));
      if (here) staying.add(here);
      for (const name of names) if (!staying.has(name)) rmSync(join(below, name), { recursive: true, force: true });
      const links = join(folder, BY_RULES);
      for (const key of existsSync(links) ? readdirSync(links) : []) {
        let to = null;
        try {
          to = basename(readlinkSync(join(links, key)));
        } catch {
          // No link: nothing this code wrote.
        }
        if (key.startsWith('.') || to === null || !staying.has(to)) rmSync(join(links, key), { recursive: true, force: true });
      }
    },
  };
}

// Makes `path` a link to `to` all at once: a new link beside it, renamed over it.
function moveLink(path, to) {
  const making = join(dirname(path), `.${basename(path)}`);
  rmSync(making, { force: true });
  symlinkSync(to, making);
  renameSync(making, path);
}

// The documents the release in `folder` holds, by their addresses, each its hash, or none where it
// says nothing of them.
function heldDocuments(folder) {
  try {
    const held = JSON.parse(readFileSync(join(folder, RELEASE_DOCUMENTS), 'utf8'));
    return new Map(Object.entries(held).filter(([, hash]) => typeof hash === 'string'));
  } catch {
    return new Map();
  }
}
