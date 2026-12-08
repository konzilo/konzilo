// A site's migration steps (ADR 0091): the modules of its own in `migrations/` of its repository,
// each named by its number, that bring its content from the shape the code before it read to the
// shape the code with it reads. A step exports a function for each kind of file it changes, which
// is given one current file at a time and gives back its new content: `posts` and `terms` by type
// and taxonomy, `datasets` by dataset, and `menus` and `settings` themselves. Steps run in their
// numbers' order, each only over a file not yet brought past it, and only forward.
//
// They run in a process of their own (child.js), under Node's permission model, over a copy of the
// steps' folder made for the run in a private folder of its own, which holds its regular files and
// folders alone, never a link: the process reads that copy and nothing else, writes nothing,
// reaches no network and starts no other process. A step is given what it changes, and the program
// that runs it keeps every credential. At most two such processes run at once in a program, each
// with a limit on its memory.

import { spawn } from 'node:child_process';
import { closeSync, constants, fstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { isObject } from '../checks.js';
import { placeOf, textOf, valueOf } from './files.js';
import { STEPS_RECORD } from './record.js';

// The folder of a site's repository the steps are in, and the file of the source repository that
// records the step its content has been brought to (record.js).
export const STEPS_FOLDER = 'migrations';
export { STEPS_RECORD };

// A step's file: its number, at least 1, a hyphen and words in lowercase, as `0003-split-name.js`.
// A file that starts otherwise is a helper of the steps, or a test of them, and no step.
const STEP_FILE = /^(\d+)-([a-z0-9]+(?:-[a-z0-9]+)*)\.m?js$/;
const NUMBERED = /^\d/;
const TESTS = /\.test\.m?js$/;

const CHILD = realpathSync(fileURLToPath(new URL('./child.js', import.meta.url)));
// What every Node the builder starts loads first (src/build/command.js), so that it can end.
const FIRST = realpathSync(fileURLToPath(new URL('../node-exit.js', import.meta.url)));
// How long the steps may take over the files they are given, unless the caller says otherwise.
const RUN_TIME = 120_000;
// How much memory, in MB, the steps' process may hold, unless the caller says otherwise.
const MEMORY = 512;
// How many runs of the steps a program has at once; any more wait their turn.
const AT_ONCE = 2;

// What refuses a site's steps, or the record of the step its content has reached, as they are: its
// message says what to put right.
export class StepsRefused extends Error {
  constructor(message) {
    super(message);
    this.name = 'StepsRefused';
  }
}

// The steps in `siteFolder`'s `migrations/`, in their numbers' order, each { number, name, file },
// `name` its file's name without its extension; none where there is no such folder. Throws
// StepsRefused for a file that starts with a digit and is no step's name, for two of one number,
// and for a link named as a step.
export function stepsIn(siteFolder) {
  const folder = join(siteFolder, STEPS_FOLDER);
  let names;
  try {
    const entries = readdirSync(folder, { withFileTypes: true });
    const linked = entries.find((entry) => entry.isSymbolicLink() && NUMBERED.test(entry.name));
    if (linked) throw refusedEntry(`${STEPS_FOLDER}/${linked.name}`, 'a link');
    names = entries.filter((entry) => entry.isFile()).map(({ name }) => name);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const steps = [];
  for (const name of names.filter((one) => NUMBERED.test(one) && !TESTS.test(one)).sort()) {
    const found = STEP_FILE.exec(name);
    if (!found || Number(found[1]) < 1) throw new StepsRefused(`${STEPS_FOLDER}/${name} is no step's name: a step is named by its number from 1, a hyphen and words in lowercase, as 0001-rename-summary.js`);
    const number = Number(found[1]);
    const same = steps.find((one) => one.number === number);
    if (same) throw new StepsRefused(`${STEPS_FOLDER}/${same.file.split('/').at(-1)} and ${name} have one number, ${number}: give each step a number of its own`);
    steps.push({ number, name: name.replace(/\.m?js$/, ''), file: join(realpathSync(folder), name) });
  }
  return steps.sort((a, b) => a.number - b.number);
}

// The number of the last of `steps`, as stepsIn() gives them, 0 where there is none.
export const lastStep = (steps) => steps.at(-1)?.number ?? 0;

// The step a source's record says its content has been brought to, from the record's text, or 0
// where there is none. Throws StepsRefused for a record that says no such step.
export function reachedIn(text) {
  if (text === null || text === undefined) return 0;
  let record;
  try {
    record = JSON.parse(text);
  } catch (error) {
    throw new StepsRefused(`${STEPS_RECORD} is no JSON: ${error.message}`);
  }
  if (!isObject(record) || !Number.isSafeInteger(record.step) || record.step < 0) throw new StepsRefused(`${STEPS_RECORD} names no step: it is { "step": <number> }`);
  return record.step;
}

// The record of the step `step`, as the source holds it.
export const recordText = (step) => `${JSON.stringify({ step }, null, 2)}\n`;

// `siteFolder`: the site's code. `limit`: how long the steps may take over one call, in
// milliseconds. `memory`: how much memory, in MB, their process may hold. Gives { steps(),
// highest(), forward(files, site) }: `steps` as stepsIn() reads them now; `highest` the number of
// the last, 0 where there is none; and `forward` each of `files`, each { path, text, from }, `from`
// the step it has been brought to, through every step after it, as `site` (as checked) places it.
// `forward` gives { changed }, each file a step changed, { at, path, text, by }, `at` its place in
// `files` and `by` the names of the steps that changed it, in the order given; or { failed: { step,
// file, message } }, the step that threw, gave back what no file of its kind holds or used more
// memory than it may, the file it was given, or the step's own file where it was given none, and
// why, in which case nothing is changed; `step` is null where the steps' process ended before it
// named one. A file no step is given, or that cannot be read, is left as it is. It throws
// StepsRefused where the steps' folder holds a link, or anything else that is neither a file nor a
// folder.
export function stepRunner({ siteFolder, limit = RUN_TIME, memory = MEMORY }) {
  return {
    steps: () => stepsIn(siteFolder),
    highest: () => lastStep(stepsIn(siteFolder)),
    async forward(files, site) {
      const steps = stepsIn(siteFolder);
      const highest = lastStep(steps);
      const items = [];
      for (const [given, { path, text, from }] of files.entries()) {
        if (from >= highest || typeof text !== 'string') continue;
        const place = placeOf(path, site);
        if (place === null) continue;
        const value = valueOf(place.kind, text);
        if (value === undefined) continue;
        items.push({ given, path, text, from, place, value });
      }
      if (items.length === 0) return { changed: [] };
      await turn();
      let copy = null;
      try {
        copy = copied(join(siteFolder, STEPS_FOLDER));
        const named = steps.map(({ number, name, file }) => ({ number, name, file: join(copy, basename(file)), shown: `${STEPS_FOLDER}/${basename(file)}` }));
        const told = await inChild(copy, named, items.map(({ path, from, place, value }) => ({ path, from, ...place, value })), { limit, memory });
        if (told.failed) return { failed: told.failed };
        return {
          changed: told.changed.map(({ at, value, by }) => {
            const { given, path, text, place } = items[at];
            return { at: given, path, text: textOf(place.kind, value, text), by };
          }),
        };
      } finally {
        if (copy !== null) rmSync(copy, { recursive: true, force: true });
        done();
      }
    },
  };
}

// The runs of the steps under way in this program, and those waiting their turn.
const runs = { running: 0, waiting: [] };
const turn = async () => {
  if (runs.running < AT_ONCE) {
    runs.running += 1;
    return;
  }
  await new Promise((go) => runs.waiting.push(go));
};
// A run that ends hands its turn to the first that waits.
const done = () => {
  const next = runs.waiting.shift();
  if (next) next();
  else runs.running -= 1;
};
// How many runs of the steps are under way in this program, and how many wait.
export const stepRuns = () => ({ running: runs.running, waiting: runs.waiting.length });

// The steps' folder, `folder`, copied into a private folder made for the run: its regular files
// and its folders, each file read without following a link. Gives the copy's real path. Throws
// StepsRefused, naming the entry, for a link, a device or anything else that is neither, so that a
// step reads nothing outside its folder, whatever the folder holds.
function copied(folder) {
  const copy = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-steps-')));
  try {
    copyInto(folder, copy, STEPS_FOLDER);
    return copy;
  } catch (error) {
    rmSync(copy, { recursive: true, force: true });
    throw error;
  }
}

function refusedEntry(shown, what) {
  return new StepsRefused(`${shown} is ${what}: the steps' folder holds files and folders alone, since a step reads nothing outside it`);
}

function copyInto(from, into, shown) {
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const here = `${shown}/${entry.name}`;
    if (entry.isSymbolicLink()) throw refusedEntry(here, 'a link');
    if (entry.isDirectory()) {
      mkdirSync(join(into, entry.name), { mode: 0o700 });
      copyInto(join(from, entry.name), join(into, entry.name), here);
      continue;
    }
    if (!entry.isFile()) throw refusedEntry(here, 'neither a file nor a folder');
    let handle;
    try {
      handle = openSync(join(from, entry.name), constants.O_RDONLY | constants.O_NOFOLLOW);
    } catch (error) {
      if (error.code === 'ELOOP') throw refusedEntry(here, 'a link');
      throw error;
    }
    try {
      if (!fstatSync(handle).isFile()) throw refusedEntry(here, 'neither a file nor a folder');
      writeFileSync(join(into, entry.name), readFileSync(handle), { mode: 0o600 });
    } finally {
      closeSync(handle);
    }
  }
}

// What Node writes when a process has used more memory than it may.
const OUT_OF_MEMORY = /heap out of memory|Reached heap limit/i;

// The steps, each { number, name, file, shown }, `file` in the copy `folder` and `shown` as the
// site's repository names it, run over `items` in a process of their own, which reads `folder`
// alone: what it told, { changed } or { failed }, the failed step's own file where it was given
// none.
function inChild(folder, steps, items, { limit, memory }) {
  const shownOf = (name) => steps.find((one) => one.name === name)?.shown ?? STEPS_FOLDER;
  const failed = (step, file, message) => ({ failed: { step: step ?? null, file: file ?? shownOf(step), message } });
  return new Promise((finish) => {
    const child = spawn(process.execPath, [
      '--permission',
      `--allow-fs-read=${FIRST}`,
      `--allow-fs-read=${CHILD}`,
      `--allow-fs-read=${folder}/`,
      `--max-old-space-size=${memory}`,
      `--import=${pathToFileURL(FIRST).href}`,
      CHILD,
    ], {
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      env: { PATH: process.env.PATH ?? '' },
    });
    let running = null;
    let told = null;
    let said = '';
    let outOfMemory = false;
    child.stderr.on('data', (chunk) => {
      said = `${said}${chunk}`;
      outOfMemory ||= OUT_OF_MEMORY.test(said);
      said = said.slice(-4000);
    });
    const timer = setTimeout(() => {
      told ??= failed(running?.step, running?.file, `the steps took longer than ${Math.round(limit / 1000)} seconds`);
      child.kill('SIGKILL');
    }, limit);
    child.on('message', (message) => {
      if (message?.running) running = message.running;
      else if (message?.failed) told ??= failed(message.failed.step, message.failed.file, message.failed.message);
      else told ??= message;
    });
    child.on('error', (error) => {
      told ??= failed(running?.step, running?.file, error.message);
    });
    child.on('exit', () => {
      clearTimeout(timer);
      if (told === null && outOfMemory) told = failed(running?.step, running?.file, `the step used more than the ${memory} MB of memory a step may`);
      const last = said.trim().split('\n').at(-1);
      finish(told ?? failed(running?.step, running?.file, `the steps' process ended without an answer${last ? `: ${last}` : ''}`));
    });
    child.send({ steps: steps.map(({ number, name, file }) => ({ number, name, file })), items });
  });
}
