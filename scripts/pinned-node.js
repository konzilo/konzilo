// The Node the core's tests run on: the one versions.env pins, NODE_RELEASE, whichever Node
// started the command, since the Node on a computer's PATH may be an updater's, such as
// Homebrew's, which replaces it while a run goes on, and then everything the run starts fails
// (ADR 0012). Each command calls onPinnedNode() in one line, before anything else: `npm test`,
// `npm run gate`, `npm run acceptance`, `npm run repeat`, `npm run raise`, `npm run server`,
// `npm run browsers` and scripts/images.js.
//
// It takes the first of these: the Node on the PATH, where it is the pin's version and no
// updater's; one a version manager has installed; and the one in Konzilo's own folder, outside
// any clone, ~/.konzilo/node/ unless KONZILO_NODE_FOLDER names another, into which it fetches the
// pin once from Node's makers where there is none, for macOS and Linux on arm64 and x64, checked
// against the SHA-256 versions.env holds before anything of it runs. Where it cannot be fetched,
// as without a network, the run goes on with the Node that started it. KONZILO_NODE names another
// Node, by its path or by a name on the PATH, for whoever wants to try the tests on one.
//
// The command then hands over to that Node, which runs it from its start, in the same process, and
// puts it first on its own PATH, npm beside it, so that everything it starts takes the same.
// KONZILO_RUN_NODE tells that to the commands it starts, which look for none and fetch none, so
// that no run changes its Node under way. Nothing else of the computer changes: not its PATH, its
// version manager or its own Node.

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { constants, homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { isatty } from 'node:tty';
import { fileURLToPath } from 'node:url';

import { alive } from './alive.js';
import { pinsNow } from './pins.js';

// Where Node's makers keep its releases.
export const MAKERS = 'https://nodejs.org/dist';
// How a run's Node was chosen, its `chosen`, each with the words a person reads of it.
const CHOSEN = {
  setting: 'named by KONZILO_NODE',
  path: 'on the PATH',
  manager: "a version manager's",
  own: "in Konzilo's own folder",
  fetched: "in Konzilo's own folder, fetched now",
  started: 'which started it',
};
export const chosenSaid = ({ chosen }) => CHOSEN[chosen];
const HELD = 'KONZILO_RUN_NODE';
// How many times a fetch that the network cuts short is made, and how long one may stand still.
const TRIES = 3;
const STILL_MS = 30_000;
// The signals that end a run.
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

// Folders an unattended updater replaces a program in, by name.
const UPDATERS = [[/\/Cellar\/|\/homebrew\/|\/\.?linuxbrew\//i, 'Homebrew']];

// The updater that may replace the program at `path`, its real one, while a run goes on, or null.
export const updaterOf = (path) => UPDATERS.find(([folder]) => folder.test(path ?? ''))?.[1] ?? null;

// The Node of the pin `pin` installed apart from any updater, by the version managers' own
// folders under `home`: nvm, fnm, Volta, asdf and mise.
export function stableNodes(pin, { home = homedir(), exists = existsSync } = {}) {
  if (!pin) return [];
  return [
    `${home}/.nvm/versions/node/v${pin}/bin/node`,
    `${home}/.local/share/fnm/node-versions/v${pin}/installation/bin/node`,
    `${home}/.volta/tools/image/node/${pin}/bin/node`,
    `${home}/.asdf/installs/nodejs/${pin}/bin/node`,
    `${home}/.local/share/mise/installs/node/${pin}/bin/node`,
  ].filter((path) => exists(path));
}

// The folder of Konzilo's own Nodes, each in a folder named by its version and its system.
export const nodesFolder = ({ env = process.env, home = homedir() } = {}) => env.KONZILO_NODE_FOLDER || join(home, '.konzilo/node');
const ownNode = (folder, pin) => join(folder, `v${pin}-${process.platform}-${process.arch}`, 'bin/node');

// The SHA-256 `pins` hold of the pinned release's archive for a system, or null where they hold
// none of that release: each names the release it is of, `<release>-<SHA-256>`.
export function sumOf(pins, { platform = process.platform, arch = process.arch } = {}) {
  const [release, sum] = (pins[`NODE_${platform}_${arch}_SHA256`.toUpperCase()] ?? '').split('-');
  return sum && release === pins.NODE_RELEASE ? sum : null;
}

// What the Node `program` says it is, by running it: { path, version }, its program by its real
// path, also where `program` is a version manager's stand-in for it, or null where it does not run.
function answerOf(program, env) {
  if (!program) return null;
  const { NODE_OPTIONS, ...plain } = env;
  const { status, stdout } = spawnSync(program, ['-p', 'JSON.stringify([process.version, process.execPath])'], { env: plain, encoding: 'utf8', timeout: 15_000 });
  if (status !== 0) return null;
  try {
    const [version, path] = JSON.parse(stdout);
    return { path, version };
  } catch {
    return null;
  }
}

// The program a shell with `env` finds by `name`, a path or a name on the PATH, or null.
const programOf = (name, env) => {
  const { status, stdout } = spawnSync('/bin/sh', ['-c', 'command -v -- "$0"', name], { env, encoding: 'utf8' });
  return status === 0 ? stdout.trim() : null;
};

// The Node a run takes of those installed: { path, version, chosen }, `chosen` as CHOSEN names it,
// or null where none is the pin's. An error where KONZILO_NODE names no Node.
export function installedNode({ pin, env = process.env, home = homedir() }) {
  if (env.KONZILO_NODE) {
    const named = answerOf(programOf(env.KONZILO_NODE, env), env);
    if (!named) throw new Error(`KONZILO_NODE names ${env.KONZILO_NODE}, which is no Node that runs`);
    return { ...named, chosen: 'setting' };
  }
  const isPin = (node) => node?.version === `v${pin}`;
  const onPath = answerOf(programOf('node', env), env);
  if (isPin(onPath) && !updaterOf(onPath.path)) return { ...onPath, chosen: 'path' };
  for (const [programs, chosen] of [[stableNodes(pin, { home }), 'manager'], [[ownNode(nodesFolder({ env, home }), pin)], 'own']]) {
    const node = programs.filter((path) => existsSync(path)).map((path) => answerOf(path, env)).find(isPin);
    if (node) return { ...node, chosen };
  }
  return null;
}

// The Node this run took as it started, in this command or in the one that started it, as
// KONZILO_RUN_NODE tells it, or null before it has taken one.
export function runNode(env = process.env) {
  try {
    return JSON.parse(env[HELD] ?? 'null');
  } catch {
    return null;
  }
}

// Fetches `url` into `file` and gives its SHA-256. An error says with `cut` that the answer had
// begun, and so that the fetch was cut short.
async function download(url, file) {
  const still = new AbortController();
  const timer = setTimeout(() => still.abort(new Error(`nothing came for ${STILL_MS / 1000} s`)), STILL_MS);
  const hash = createHash('sha256');
  const out = openSync(file, 'w');
  let cut = false;
  try {
    const answer = await fetch(url, { signal: still.signal });
    if (!answer.ok) throw new Error(`the answer was ${answer.status}`);
    cut = true;
    for await (const chunk of answer.body) {
      timer.refresh();
      hash.update(chunk);
      writeFileSync(out, chunk);
    }
    return hash.digest('hex');
  } catch (error) {
    throw Object.assign(new Error(error.cause?.code ?? error.cause?.message ?? error.message), { cut });
  } finally {
    clearTimeout(timer);
    closeSync(out);
  }
}

// Fetches the Node of `pin` for this computer from its makers into `folder`, checks its archive
// against `sum`, its SHA-256, before anything of it is unpacked, and gives its program. It is made
// in a folder of the fetch's own and put in its place, whole, by one rename, so that two fetches at
// once disturb neither, the later taking the earlier's, and one cut short leaves nothing that
// passes for a Node; what a killed one left goes at the next. An error with `refused` says that
// the checksum was another.
export async function fetchNode({ pin, sum, folder, from = MAKERS }) {
  const name = `node-v${pin}-${process.platform}-${process.arch}`;
  const program = ownNode(folder, pin);
  const place = dirname(dirname(program));
  mkdirSync(folder, { recursive: true });
  for (const left of readdirSync(folder)) {
    const pid = /^fetching-(\d+)-/.exec(left)?.[1];
    if (pid && !alive(Number(pid))) rmSync(join(folder, left), { recursive: true, force: true });
  }
  const work = mkdtempSync(join(folder, `fetching-${process.pid}-`));
  const remove = () => rmSync(work, { recursive: true, force: true });
  const signals = SIGNALS.map((signal) => [signal, () => {
    remove();
    process.exit(128 + constants.signals[signal]);
  }]);
  for (const [signal, stopped] of signals) process.on(signal, stopped);
  try {
    const archive = join(work, `${name}.tar.gz`);
    let got = null;
    for (let at = 1; got === null; at += 1) {
      try {
        got = await download(`${from}/v${pin}/${name}.tar.gz`, archive);
      } catch (error) {
        if (!error.cut || at === TRIES) throw error;
      }
    }
    if (got !== sum) throw Object.assign(new Error(`the archive of Node ${pin} for ${process.platform}-${process.arch} has the SHA-256 ${got}, where versions.env holds ${sum}, so nothing of it is run or kept`), { refused: true });
    const unpacked = spawnSync('tar', ['-xzf', archive, '-C', work], { encoding: 'utf8' });
    // A signal that came while tar held this process is answered here.
    await new Promise((go) => setImmediate(go));
    if (unpacked.status !== 0) throw new Error(`tar could not unpack it: ${(unpacked.error?.message ?? unpacked.stderr).trim()}`);
    try {
      renameSync(join(work, name), place);
    } catch (error) {
      if (!existsSync(place)) throw error;
      // One is there already: another run's, just as whole, or one that no longer runs, which goes.
      if (!answerOf(program, process.env)) {
        renameSync(place, join(work, 'broken'));
        renameSync(join(work, name), place);
      }
    }
    return program;
  } finally {
    for (const [signal, stopped] of signals) process.off(signal, stopped);
    remove();
  }
}

// The Node a run takes as it starts: one installed, else one fetched `from` Node's makers, or, where
// it cannot be, the one that started the command, with why.
async function installedOrFetched({ pins, from }) {
  const pin = pins.NODE_RELEASE;
  const installed = installedNode({ pin });
  if (installed) return installed;
  const started = { path: process.execPath, version: process.version, chosen: 'started' };
  const sum = sumOf(pins);
  if (!sum) return { ...started, why: `versions.env holds no checksum of its archive for ${process.platform}-${process.arch}` };
  const folder = nodesFolder();
  // Written at once, past this process's own stream, which a hand-over would leave half way.
  writeSync(1, `node: fetching v${pin}, which versions.env pins, once, from ${from} into ${folder}\n`);
  try {
    const fetched = answerOf(await fetchNode({ pin, sum, folder, from }), process.env);
    return fetched ? { ...fetched, chosen: 'fetched' } : { ...started, why: 'the one fetched does not run here' };
  } catch (error) {
    if (error.refused) throw error;
    return { ...started, why: `one could not be fetched (${error.message})` };
  }
}

// What a run says of its Node, in one line, `pin` being the version looked for.
export function lineOf({ path, version, chosen, why }, pin) {
  const updater = updaterOf(path);
  const said = chosenSaid({ chosen });
  if (why) return `node: this run is on ${version} at ${path}, ${said}, since no Node of the pin, ${pin}, is installed apart from an updater, and ${why}${updater ? `; ${updater} may replace it while the run goes on` : ''}`;
  return `node: this run is on ${version}${version === `v${pin}` ? ', the pin,' : ', not the pin,'} ${said}: ${path}`;
}

// Puts `node` in the environment of this process, for everything it starts: first on the PATH,
// where the `node` there is another, with the npm beside it; in the names npm gives its own to a
// script's; and as the run's.
function setRunNode(node) {
  const { env } = process;
  const first = programOf('node', env);
  if (!node.why && (!first || realpathSync(first) !== node.path)) env.PATH = [dirname(node.path), env.PATH].filter(Boolean).join(delimiter);
  if (env.NODE && env.NODE === env.npm_node_execpath) env.NODE = node.path;
  if (env.npm_node_execpath) env.npm_node_execpath = node.path;
  const npm = join(dirname(node.path), 'npm');
  if (env.npm_execpath && existsSync(npm)) env.npm_execpath = realpathSync(npm);
  env[HELD] = JSON.stringify(node);
}

// Runs `program` with `args` in this process's stead: a signal to this one goes on to it, and its
// end is this one's, 127 where it does not start. At a terminal, Ctrl-C reaches it by itself.
function inStead(program, args) {
  const child = spawn(program, args, { stdio: 'inherit' });
  const atTerminal = [0, 1, 2].some((stream) => isatty(stream));
  for (const signal of SIGNALS) process.on(signal, () => (signal !== 'SIGINT' || !atTerminal) && child.kill(signal));
  child.on('error', (error) => {
    console.error(`node: ${error.message}`);
    process.exit(127);
  });
  child.on('exit', (status, signal) => process.exit(status ?? 128 + constants.signals[signal]));
  return new Promise(() => {});
}

// Has the Node at `path` run this command from its start, in this process where the Node that
// started it can (Node 22.15 and later), else in one of its own.
function handOver(path) {
  const args = [...process.execArgv, ...process.argv.slice(1)];
  if (process.execve) process.execve(path, [path, ...args], process.env);
  return inStead(path, args);
}

// Has the command that calls it, before anything else it does, run on the Node the tests run on,
// with everything it starts, and says which that is in the run's first line. It gives that Node,
// { path, version, chosen, why }, `why` where it is not the one looked for. It ends the command where
// KONZILO_NODE names no Node or scripts/versions refuses versions.env, 2, and where the archive
// fetched is not the one pinned, 1. `from` and `pins` are Node's makers and versions.env, unless a
// test gives its own.
export async function onPinnedNode({ from = MAKERS, pins } = {}) {
  let held = runNode();
  if (!held) {
    try {
      const known = pins ?? pinsNow();
      if (!known.NODE_RELEASE) throw new Error('versions.env pins no NODE_RELEASE');
      held = { ...await installedOrFetched({ pins: known, from }), pin: known.NODE_RELEASE, said: false };
    } catch (error) {
      console.error(`node: ${error.message}`);
      process.exit(error.refused ? 1 : 2);
    }
    setRunNode(held);
  }
  // A run that went on with an updater's Node may find it gone, and then goes on as it can.
  if (held.path !== process.execPath && existsSync(held.path)) await handOver(held.path);
  if (!held.said) {
    console.log(lineOf(held, held.pin));
    held.said = true;
    process.env[HELD] = JSON.stringify(held);
  }
  const { path, version, chosen, why } = held;
  return { path, version, chosen, ...(why ? { why } : {}) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [program, ...args] = process.argv.slice(2);
  if (!program) {
    console.error('usage: node scripts/pinned-node.js <command> [<argument>…]');
    process.exit(2);
  }
  await onPinnedNode();
  await inStead(program, args);
}
