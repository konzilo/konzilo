// What the server test's stand-ins of later releases change of this checkout's code, so that an
// update to one is seen to do what a release with that change would (ADR 0013), with no images of
// its own to build: the changed file lies in the release's own files, signed with them, and its
// Compose file mounts it in place of the image's in each service that runs it.
//
//   the number          the release's own, as every release has one, by which its code is other than
//                       the one's before it, so that a site is built anew for it
//   the data's step     one step more in the service's data, which each program that opens the data
//                       has: the update proves it on a copy, and holds the saves for the backup
//   the refused post    an intake that refuses the post titled REFUSED, which the live site shows,
//                       so that the trial build fails by it

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const REFUSED = 'Refused by the release after';

const once = (text, from, to, what) => {
  if (text.split(from).length !== 2) throw new Error(`${what} is not where a stand-in changes it`);
  return text.replace(from, () => to);
};

// The builder, and the trial of an update.
const BUILDS = /^( +)- (?:site-work|trial-work):\/work$/gm;

const NUMBER = {
  path: 'package.json',
  beside: BUILDS,
  change: (text, version) => `${JSON.stringify({ ...JSON.parse(text), version }, null, 2)}\n`,
};
const DATA_STEP = {
  path: 'src/service/store.js',
  // Each service that mounts the service's data.
  beside: /^( +)- service-data:\/service-data$/gm,
  change: (text) => once(text, '\n];\n', '\n  `CREATE TABLE stand_in (at TEXT) STRICT;`,\n];\n', 'the end of the service\'s steps'),
};
const REFUSED_POST = {
  path: 'src/intake/post-file.js',
  beside: BUILDS,
  change: (text) => once(text, '\n  return { lines, problems, warnings };\n', `\n  if (post.fields.title === ${JSON.stringify(REFUSED)}) problems.push({ field: 'title', reason: say('refusal.other-shape') });\n  return { lines, problems, warnings };\n`, 'the end of a post\'s fields'),
};

// What the stand-in of each role changes.
export const CHANGES = Object.freeze({ patch: [NUMBER], minor: [NUMBER], major: [NUMBER, DATA_STEP], after: [NUMBER, DATA_STEP, REFUSED_POST], worse: [NUMBER, REFUSED_POST] });

// The files `changes` give the release `version` made of the checkout `core`, each { path, body }, by
// its path in the release's files; and its Compose file `text` with each mounted where its code runs.
export const changedFiles = (core, changes, version) => changes.map(({ path, change }) => ({ path: `changed/${path}`, body: change(readFileSync(join(core, path), 'utf8'), version) }));
export function mountChanged(text, changes) {
  return changes.reduce((made, { path, beside }) => {
    if (!made.match(beside)) throw new Error(`the Compose file has no service that runs ${path}`);
    return made.replace(beside, (line, indent) => `${line}\n${indent}- \${KONZILO_CORE}/changed/${path}:/konzilo/${path}:ro`);
  }, text);
}
