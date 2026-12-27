// The site's design (ADR 0100) on its way from the source repository to the content folder, where the
// site's code reads it (siteDesign() of src/design). A design is taken whole or not at all: with a
// fault, or changed by someone who may not, it is refused as an Admin's file is, and the last one the
// site was drawn in stays.

import { existsSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import { DESIGN_FILE, DESIGN_FOLDER, DESIGN_PATH, savedMark, storedFiles, versionOf } from '../design/files.js';
import { checkedDesign } from '../design/read.js';
import { savedBy } from '../design/whose.js';
import { walk } from './content-folder.js';
import { sha256 } from './source.js';
import { named, say } from './words.js';

/**
 * The design a checkout of the source repository holds, checked, as intake() takes it.
 * @param {string} checkout Its folder.
 * @returns {Promise<{ hashes: Map<string, string>, files: Map<string, Buffer>, refusals: { name: string, values: object }[], markOf: (by: string) => string | null } | null>}
 *   The hash of the design's file and of each file it names, as the source holds them; the files the
 *   content folder is to hold, brought forward to the release that runs; and why it is refused, which
 *   leaves `files` empty; and its mark as saved by an account (savedMark()). null where the source
 *   holds no design.
 */
export async function designIn(checkout) {
  const folder = join(checkout, DESIGN_FOLDER);
  if (!existsSync(join(folder, DESIGN_FILE))) return null;
  const beside = new Map(walk(folder).map((path) => [relative(folder, path).split(sep).join('/'), readFileSync(path)]));
  const file = beside.get(DESIGN_FILE);
  beside.delete(DESIGN_FILE);
  const { design, files, refusals } = await checkedDesign(file, beside);
  const hashes = new Map([[DESIGN_PATH, sha256(file)], ...[...files ?? []].map(([path, bytes]) => [`${DESIGN_FOLDER}/${path}`, sha256(bytes)])]);
  const markOf = (by) => savedMark(by, file.toString('utf8'), new Map([...beside].map(([path, bytes]) => [path, versionOf(bytes)])));
  return { hashes, markOf, ...(refusals ? { files: new Map(), refusals } : { files: storedFiles(design, files), refusals: [] }) };
}

/**
 * Puts the design in the run's content files, or refuses it and leaves the one there. `problem(path,
 * hash)` gives why a change to the source file at `path`, which now has `hash`, is not one the site
 * takes, as a refusal's details, or null.
 * @returns {{ keep: string[], ledger: { files: string[], hashes: Record<string, string>, taken: string[] } }}
 *   The content files that stay though the run writes none of them, and what the ledger remembers: the
 *   content files the design is, the hash of each source file it was last accepted from, and the mark of
 *   each design taken, Konzilo's default design too where an Admin went back to it, the one the site is
 *   drawn in last (savedMark()), by which one that was taken still counts as the site's once whoever
 *   saved it is an Admin no more (src/design/store.js).
 */
export function designFiles(run, files, problem) {
  const given = run.design;
  const before = run.ledger.design;
  const kept = { keep: before.files, ledger: before };
  // One who said it is known goes before one still waited for, which says nothing yet.
  const paths = given === null ? [DESIGN_PATH] : [...given.hashes.keys()];
  const problems = paths.map((path) => [path, problem(path, given?.hashes.get(path))]).filter(([, found]) => found !== null);
  const [path, held] = problems.find(([, { unconfirmed }]) => !unconfirmed) ?? problems[0] ?? [];
  if (held !== undefined) {
    run.refusals.push(named({ file: path, ...held }));
    return kept;
  }
  // Whose it is, as the store tells it too (src/design/whose.js).
  const same = paths.length === Math.max(1, Object.keys(before.hashes).length) && paths.every((one) => given?.hashes.get(one) === before.hashes[one]);
  const by = savedBy(paths.map((one) => run.changes?.[one]), same);
  const mark = by === null ? null : given === null ? savedMark(by, null, new Map()) : given.markOf(by);
  const taken = mark === null ? before.taken : [...before.taken.filter((one) => one !== mark), mark];
  if (given === null) return { keep: [], ledger: { files: [], hashes: {}, taken } };
  if (given.refusals.length > 0) {
    for (const { name, values } of given.refusals) run.refusals.push(named({ file: DESIGN_PATH, reason: say(name, values) }));
    return kept;
  }
  for (const [at, bytes] of given.files) files.set(at, bytes);
  return { keep: [], ledger: { files: [...given.files.keys()].sort(), hashes: Object.fromEntries([...given.hashes].sort(([a], [b]) => (a < b ? -1 : 1))), taken } };
}
