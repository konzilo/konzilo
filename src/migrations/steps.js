// A site's migration steps (ADR 0091): the modules of its own in `migrations/` of its repository,
// each named by its number, that bring its content from the shape the code before it read to the
// shape the code with it reads. A step exports a function for each kind of file it changes, which is
// given one current file at a time and gives back its new content: `posts` and `terms` by type and
// taxonomy, `datasets` by dataset, and `menus` and `settings` themselves. Steps run in their
// numbers' order, each only over a file not yet brought past it, and only forward.
//
// They run in a process of their own (child.js), under Node's permission model, which reads the
// steps' folder and nothing else, writes nothing, reaches no network and starts no other process:
// a step is given what it changes, and the program that runs it keeps every credential.

import { spawn } from 'node:child_process';
import { readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { isObject } from '../checks.js';
import { placeOf, textOf, valueOf } from './files.js';

// The folder of a site's repository the steps are in, and the file of the source repository that
// records the step its content has been brought to.
export const STEPS_FOLDER = 'migrations';
export const STEPS_RECORD = 'migrations.json';

// A step's file: its number, at least 1, a hyphen and words in lowercase, as `0003-split-name.js`.
// A file that starts otherwise is a helper of the steps, or a test of them, and no step.
const STEP_FILE = /^(\d+)-([a-z0-9]+(?:-[a-z0-9]+)*)\.m?js$/;
const NUMBERED = /^\d/;
const TESTS = /\.test\.m?js$/;

const CHILD = realpathSync(fileURLToPath(new URL('./child.js', import.meta.url)));
// How long the steps may take over the files they are given, unless the caller says otherwise.
const RUN_TIME = 120_000;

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
// StepsRefused for a file that starts with a digit and is no step's name, and for two of one number.
export function stepsIn(siteFolder) {
  const folder = join(siteFolder, STEPS_FOLDER);
  let names;
  try {
    names = readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isFile()).map(({ name }) => name);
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
// milliseconds. Gives { steps(), highest(), forward(files, site) }: `steps` as stepsIn() reads them
// now; `highest` the number of the last, 0 where there is none; and `forward` each of `files`, each
// { path, text, from }, `from` the step it has been brought to, through every step after it, as
// `site` (as checked) places it, giving { changed }, each file a step changed, { at, path, text,
// by }, `at` its place in `files` and `by` the names of the steps that changed it, in the order
// given; or { failed: { step, file,
// message } }, the step that threw or gave back what no file of its kind holds, the file it was
// given, and why, in which case nothing is changed. A file no step is given, or that cannot be
// read, is left as it is.
export function stepRunner({ siteFolder, limit = RUN_TIME }) {
  return {
    steps: () => stepsIn(siteFolder),
    highest: () => stepsIn(siteFolder).at(-1)?.number ?? 0,
    async forward(files, site) {
      const steps = stepsIn(siteFolder);
      const highest = steps.at(-1)?.number ?? 0;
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
      const told = await inChild(realpathSync(join(siteFolder, STEPS_FOLDER)), steps, items.map(({ path, from, place, value }) => ({ path, from, ...place, value })), limit);
      if (told.failed) return { failed: told.failed };
      return {
        changed: told.changed.map(({ at, value, by }) => {
          const { given, path, text, place } = items[at];
          return { at: given, path, text: textOf(place.kind, value, text), by };
        }),
      };
    },
  };
}

// The steps run over `items` in a process of their own, which reads `folder` alone: what it told,
// { changed } or { failed }.
function inChild(folder, steps, items, limit) {
  return new Promise((done) => {
    const child = spawn(process.execPath, ['--permission', `--allow-fs-read=${CHILD}`, `--allow-fs-read=${folder}/`, CHILD], {
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      env: { PATH: process.env.PATH ?? '' },
    });
    let running = null;
    let told = null;
    let said = '';
    child.stderr.on('data', (chunk) => {
      said = `${said}${chunk}`.slice(-4000);
    });
    const timer = setTimeout(() => {
      told = { failed: { step: running?.step ?? null, file: running?.file ?? null, message: `the steps took longer than ${Math.round(limit / 1000)} seconds` } };
      child.kill('SIGKILL');
    }, limit);
    child.on('message', (message) => {
      if (message?.running) running = message.running;
      else if (told === null) told = message;
    });
    child.on('error', (error) => {
      told ??= { failed: { step: running?.step ?? null, file: running?.file ?? null, message: error.message } };
    });
    child.on('exit', () => {
      clearTimeout(timer);
      done(told ?? { failed: { step: running?.step ?? null, file: running?.file ?? null, message: `the steps' process ended without an answer${said.trim() ? `: ${said.trim().split('\n').at(-1)}` : ''}` } });
    });
    child.send({ steps: steps.map(({ number, name, file }) => ({ number, name, file })), items });
  });
}
