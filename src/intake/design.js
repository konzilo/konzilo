// The site's design (ADR 0100) on its way from the source repository to the content folder, where the
// site's code reads it (siteDesign() of src/design). A design is taken whole or not at all: with a
// fault, or changed by someone who may not, it is refused as an Admin's file is, and the last one the
// site was drawn in stays.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import { DESIGN_FILE, DESIGN_FOLDER, DESIGN_PATH, savedMark, storedFiles, versionOf } from '../design/files.js';
import { readerApart } from '../design/read-apart.js';
import { savedBy } from '../design/whose.js';
import { MOST_UNPACKED } from '../design/zip.js';
import { savedFile, walk } from './content-folder.js';
import { sha256 } from './source.js';
import { named, say } from './words.js';

// The most the design's folder comes to, in bytes, above which none of it is read: twice what a design is
// taken in with, since a few files may lie there beside it.
const MOST_IN_FOLDER = 2 * MOST_UNPACKED;

/**
 * The design a checkout of the source repository holds, checked, as intake() takes it.
 * It is looked through in a process of its own, as an import is, since whoever may push can put a file
 * there that takes minutes to look through, or all the memory there is.
 * @param {string} checkout Its folder.
 * @param {{ within?: number, memory?: number }} [limits] What looking through it may take, as readerApart()
 *   has them.
 * @returns {Promise<{ hashes: Map<string, string>, files: Map<string, Buffer>, refusals: { name: string, values: object }[], markOf: (by: string) => string | null } | null>}
 *   The hash of the design's file and of each file it names, as the source holds them; the files the
 *   content folder is to hold, brought forward to the release that runs; and why it is refused, which
 *   leaves `files` empty; and its mark as saved by an account (savedMark()). null where the source
 *   holds no design.
 */
export async function designIn(checkout, limits = {}) {
  const folder = join(checkout, DESIGN_FOLDER);
  if (!existsSync(join(folder, DESIGN_FILE))) return null;
  const held = new Map(walk(folder).map((path) => [relative(folder, path).split(sep).join('/'), savedFile(checkout, relative(checkout, path))]));
  const sizes = new Map([...held].map(([path, file]) => [path, statSync(file).size]));
  if ([...sizes.values()].reduce((sum, size) => sum + size, 0) > MOST_IN_FOLDER) {
    const hash = sizes.get(DESIGN_FILE) > MOST_IN_FOLDER ? '' : sha256(readFileSync(held.get(DESIGN_FILE)));
    return { hashes: new Map([[DESIGN_PATH, hash]]), markOf: () => null, files: new Map(), refusals: [{ name: 'refusal.design-folder-large', values: { folder: DESIGN_FOLDER, most: MOST_IN_FOLDER / 1_000_000 } }] };
  }
  const beside = new Map([...held].map(([path, file]) => [path, readFileSync(file)]));
  const file = beside.get(DESIGN_FILE);
  beside.delete(DESIGN_FILE);
  const { design, files, refusals } = await readerApart({ ...limits, gives: false }).checkedDesign(file, beside);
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
