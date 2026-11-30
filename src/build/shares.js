// Share links' builds (ADR 0032): the builder builds each open link the service names, one at a
// time and after any public build that waits (requests.js), from the post's latest saved version,
// as the last public build read it, into a volume of their own, `share-releases`, which the service
// serves from, read-only. A save of the post builds its link again; a link that has ended has its
// build removed; and a start with new code removes every share's build, so that the next is made
// from the new code. A build that fails stops nothing else, and is tried again at the post's next
// save, or at the builder's next start; the builder says which failed beside the builds, which the
// post's form marks. Nothing here writes the post to the log. What a share's build is made in,
// which holds the post's text, goes once the build is done or has failed, and once a link ends;
// and after a purge every share's build goes with it, so that none holds what the purge took
// (ADR 0078).
//
// The folder holds each build in `builds/`, by its link's ID and when it was made, and a link by
// the link's ID that moves to a new one all at once, so that the service reads one build or the
// other and never a mix: its pages, and `built.json`, { path, version, code, address, headers,
// documents }, the post's source file and the version it was built from, the code it was built by,
// the address of the post's page below the share's own, the headers its pages are served with, and
// the documents the post names, which its pages hold, each { address, name, hash }.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { postOf, SHARE_BUILT, SHARE_FAILED, SHARE_ID as ID, SHARE_PAGES_FOLDER, shareBuiltIn } from '../share-builds.js';

// The file in the folder the builder and the service share, which the service writes.
export const SHARE_REQUESTS = 'shares.json';
const BUILDS = 'builds';

// `requests`: the file the service names the open links in, each { id, path }. `folder`: the
// share-releases volume. `code`: what names the site's code as it stands. `record()`: the last
// public build's record, whose posts give each source file's version. `make({ id, path })`: builds
// the share, and gives { pages, headers, address, documents }, the folder of its pages, the headers
// they are served with, as [name, value], the address of the post's page, or null, and the
// documents its pages hold, each { address, name, hash }; or throws. `work`:
// the folders a share's build is made in (shareWorkFolders()).
export function shareBuilds({ requests, folder, code, record, make, work = [], now = () => new Date(), warn = console.error }) {
  const below = join(folder, BUILDS);
  // Each link whose build failed, by its ID, with the version it failed at, which the service
  // reads in SHARE_FAILED.
  const failed = new Map();
  const writeFailed = () => {
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, `.${SHARE_FAILED}`), `${JSON.stringify(Object.fromEntries(failed))}\n`);
    renameSync(join(folder, `.${SHARE_FAILED}`), join(folder, SHARE_FAILED));
  };

  const asked = () => {
    try {
      const listed = JSON.parse(readFileSync(requests, 'utf8'));
      return Array.isArray(listed) ? listed.filter((one) => ID.test(one?.id ?? '') && typeof one.path === 'string') : [];
    } catch {
      return [];
    }
  };
  const builtOf = (id) => shareBuiltIn(folder, id);
  // The build a link leads to, by its folder's name, or null.
  const linked = (id) => {
    try {
      return basename(readlinkSync(join(folder, id)));
    } catch {
      return null;
    }
  };
  const remove = (id) => {
    rmSync(join(folder, id), { force: true });
  };
  const clearWork = () => {
    for (const one of work) rmSync(one, { recursive: true, force: true });
  };
  // Whatever lies in the folder that no link leads to: a build replaced, or one a stop left half
  // made.
  const tidy = () => {
    if (!existsSync(below)) return;
    const kept = new Set(readdirSync(folder).filter((name) => ID.test(name)).map(linked).filter(Boolean));
    for (const name of readdirSync(below)) if (!kept.has(name)) rmSync(join(below, name), { recursive: true, force: true });
  };

  return {
    // At the builder's start: every build of other code removed, and what a build stopped halfway
    // was made in.
    start() {
      clearWork();
      if (!existsSync(folder)) return;
      writeFailed();
      for (const name of readdirSync(folder)) {
        if (ID.test(name) && builtOf(name)?.code !== code) remove(name);
      }
      tidy();
    },

    // The share whose build is due, { id, path, version }, or null; and every build of a link that
    // is no longer open removed.
    due() {
      const open = asked();
      if (existsSync(folder)) {
        const ids = new Set(open.map(({ id }) => id));
        const ended = readdirSync(folder).filter((name) => ID.test(name) && !ids.has(name));
        for (const id of ended) remove(id);
        if (ended.length > 0) {
          tidy();
          clearWork();
        }
        const gone = [...failed.keys()].filter((id) => !ids.has(id));
        for (const id of gone) failed.delete(id);
        if (gone.length > 0) writeFailed();
      }
      const posts = record()?.posts ?? {};
      for (const { id, path } of open) {
        const version = posts[path]?.version;
        if (typeof version !== 'string') continue;
        if (failed.get(id) === version) continue;
        const built = builtOf(id);
        if (built?.version === version && built.code === code && built.path === path) continue;
        return { id, path, version };
      }
      return null;
    },

    // Builds the share, and puts it in place.
    async build({ id, path, version }) {
      try {
        const { pages, headers, address, documents = [] } = await make({ id, path });
        const name = `${id}-${now().toISOString().replace(/[-:.]/g, '')}`;
        const making = join(below, `.${name}`);
        mkdirSync(below, { recursive: true });
        rmSync(making, { recursive: true, force: true });
        cpSync(pages, join(making, SHARE_PAGES_FOLDER), { recursive: true });
        writeFileSync(join(making, SHARE_BUILT), `${JSON.stringify({ path, version, code, address, headers, documents })}\n`);
        renameSync(making, join(below, name));
        const link = join(folder, `.${id}`);
        rmSync(link, { force: true });
        symlinkSync(join(BUILDS, name), link);
        renameSync(link, join(folder, id));
        if (failed.delete(id)) writeFailed();
        tidy();
      } catch (error) {
        failed.set(id, version);
        writeFailed();
        // Why, with neither the post's source file nor its ID, so that the log names no post.
        const { post } = postOf(path);
        const why = String(error.message ?? error).split(path).join('the post').split(post).join('the post').split('\n')[0].slice(0, 300);
        warn(`A share link's build failed, and is tried again at its post's next save: ${why}`);
      } finally {
        clearWork();
      }
    },

    // After a purge (ADR 0078): every share's build removed, and what they were made in, so that
    // each is made anew from the repositories as the purge left them.
    forget() {
      if (existsSync(folder)) {
        for (const name of readdirSync(folder)) if (ID.test(name)) remove(name);
        tidy();
      }
      failed.clear();
      if (existsSync(folder)) writeFailed();
      clearWork();
    },
  };
}

