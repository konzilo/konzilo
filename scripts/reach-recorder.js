// What a Node process of a gate's acceptance run reaches of the core (ADR 0103): loaded first by
// every Node the run starts, the test's own and each it starts in turn, on this machine and in the
// containers of the run's sites, through NODE_OPTIONS' --import. Where KONZILO_REACH names a folder,
// it writes there, in a file of the process's own, each path of the core's tree the process loads
// as a module, reads, opens, looks at or lists, and each program it starts that the record must
// know of, as it happens, so that a process killed half way leaves what it reached up to then.
// Where KONZILO_REACH is not set, it does nothing.
//
// KONZILO_REACH_ROOTS names the folders the core is in, `:` apart, such as the gate's clone and,
// in a container, /konzilo, where the core's images keep its files; a site's installed copy of the
// core, under node_modules/@kntnt/konzilo/, is the core too. What lies under node_modules/ there is
// no part of the tree: the lock pins it, and a change to the lock runs every file.
//
// Each line of the file is a kind and a path of the tree, relative to its root:
//
//   f <path>   a file or folder reached: loaded, read, opened, looked at, or looked for and missed
//   d <path>   a folder listed
//   t <path>   everything under the path reached: a folder copied, watched or listed throughout, a
//              path given to a program other than Node, or the folder such a program started in
//   x <path>   a program of the tree started, which records itself where it is Node, and which the
//              gate otherwise knows by what it reads, or cannot follow
//   b          a browser driven by Playwright, whose pages load the editor's bundle
//   u <text>   something started that this cannot follow: the file's reach is then incomplete
//
// This file takes nothing but Node's own modules, since a container mounts it alone.

import childProcess from 'node:child_process';
import fs from 'node:fs';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import { hostname } from 'node:os';
import { basename, isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const COPY = `${sep}node_modules${sep}@kntnt${sep}konzilo${sep}`;

// The path of the tree that `path`, absolute, names, or null where it is none: under one of
// `roots`, or under a site's installed copy of the core, and not under node_modules there.
export function treePathOf(path, roots) {
  if (typeof path !== 'string' || !isAbsolute(path)) return null;
  let rest = null;
  const copy = path.lastIndexOf(COPY);
  if (copy !== -1) rest = path.slice(copy + COPY.length);
  else {
    for (const root of roots) {
      if (path === root) return '.';
      if (path.startsWith(`${root}${sep}`)) {
        rest = path.slice(root.length + 1);
        break;
      }
    }
  }
  if (rest === null) return null;
  const parts = rest.split(sep).filter((part) => part !== '' && part !== '.');
  if (parts.length === 0) return '.';
  if (parts.includes('node_modules') || parts.includes('..')) return null;
  return parts.join('/');
}

// The roots KONZILO_REACH_ROOTS names, each an absolute path with no trailing separator.
export const rootsOf = (text = '') => text.split(':').filter((one) => isAbsolute(one)).map((one) => resolve(one));

const NODE_PROGRAMS = new Set(['node', 'nodejs', 'npm', 'npx']);
const isNode = (program) => NODE_PROGRAMS.has(basename(String(program ?? ''))) || program === process.execPath;

// The mark of a process the record was carried into, which takes the record's variables out of its
// environment again.
const CARRIED = 'KONZILO_REACH_CARRIED';

// NODE_OPTIONS without the record's own import.
export const withoutRecorder = (options = '') => String(options ?? '').split(/\s+/).filter((word) => word && !/^--import=\S*reach-recorder/.test(word)).join(' ');

// Node's permission model, which lets a process read only what `--allow-fs-read` names.
const PERMISSION = /^--(?:experimental-)?permission$/;

// What a Node started under the permission model reaches of the tree, by `roots`: its script, as a
// file, and each path it may read, a folder throughout. It may load nothing else.
export function permittedLines({ args = [], cwd = process.cwd() }, roots) {
  const lines = [];
  const at = (value) => treePathOf(resolve(cwd, value), roots);
  let script = null;
  for (const [index, arg] of args.entries()) {
    const read = /^--allow-fs-read=(.+)$/.exec(arg)?.[1];
    if (read) {
      for (const path of read.split(',')) {
        const tree = at(path.replace(/\*$/, ''));
        if (tree) lines.push(`${path.endsWith('/') || path.endsWith('*') ? 't' : 'f'} ${tree.replace(/\/$/, '')}`);
      }
    } else if (!arg.startsWith('-') && !/^--/.test(args[index - 1] ?? '') ) {
      script ??= arg;
    }
  }
  if (script && at(script)) lines.push(`f ${at(script)}`);
  return [...new Set(lines)];
}
const SHELLS = new Set(['sh', 'bash', 'dash', 'zsh']);
const SCRIPT = /\.[cm]?js$/;
const oneLine = (text) => text.replace(/\s+/g, ' ').slice(0, 200);
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// What a program started as `program` with `args`, in `cwd` with `env`, reaches and whether it can
// be followed, as lines of the record, by `roots`. Node records itself, where its environment
// lets it; a shell running a script of the tree is known by the script; any other program reaches
// what it is given of the tree and, where the call names it, `named`, the folder it starts in,
// throughout. One that runs where its parent runs reaches only what it is given: a test runs in
// the clone's root, which would make a `ps` reach the whole tree.
export function spawnedLines({ program, args = [], cwd = process.cwd(), env = process.env, shell = false, named = true }, roots) {
  const lines = [];
  const at = (value) => (typeof value === 'string' && value !== '' ? treePathOf(resolve(cwd, value), roots) : null);
  const name = basename(String(program ?? ''));
  const recorded = String(env?.NODE_OPTIONS ?? '').includes('reach-recorder') && Boolean(env?.KONZILO_REACH);
  const words = args.map(String);
  // A program named by a path, as the system finds it; a bare name is found on the PATH.
  const inTree = String(program ?? '').includes('/') ? at(program) : null;
  if (inTree) lines.push(`x ${inTree}`);
  const folder = named ? treePathOf(resolve(cwd), roots) : null;
  if (shell || SHELLS.has(name)) {
    const script = shell ? null : words.find((word) => !word.startsWith('-'));
    if (script && !words.includes('-c') && at(script)) lines.push(`x ${at(script)}`);
    else {
      // A command line, which reaches what it names of the tree and the folder it starts in.
      const text = shell ? [program, ...words].join(' ') : words.join(' ');
      for (const root of roots) for (const [path] of text.matchAll(new RegExp(`${escaped(root)}(?:/[^\\s'"\`;|&)]*)?`, 'g'))) if (at(path)) lines.push(`t ${at(path)}`);
      if (folder) lines.push(`t ${folder}`);
      if (!recorded && /(^|[\s;&|(/])(node|npm|npx)(\s|$)/.test(text)) lines.push(`u a shell started Node with no record of its reach: ${oneLine(text)}`);
    }
  } else if (NODE_PROGRAMS.has(name) || program === process.execPath || SCRIPT.test(String(program ?? ''))) {
    if (!recorded) lines.push(`u Node started with no record of its reach: ${oneLine([program, ...words].join(' '))}`);
  } else if (name === 'docker') lines.push(...dockerLines(words, env));
  else {
    for (const word of words) if (isAbsolute(word) && at(word)) lines.push(`t ${at(word)}`);
    if (folder) lines.push(`t ${folder}`);
  }
  return lines;
}

// What a docker command starts that this cannot follow: a container started by itself, an image
// built, a site's containers started without the reach's own Compose file
// (acceptance/lib/reach.js), whose Node then records nothing, or a site's volumes removed before the
// harness has read what its containers keep there of their records, which says so by
// KONZILO_REACH_READ: brought down with them, its containers removed with theirs, or a volume
// removed by its name, as an import that keeps a volume does.
const VALUED = new Set(['-f', '--file', '-p', '--project-name', '--profile', '--env-file', '--progress', '--project-directory', '--ansi', '--parallel', '--context', '-c', '--host', '-H', '--log-level', '-l', '--config']);
export function dockerLines(args, env = process.env) {
  const words = [];
  let files = false;
  for (let at = 0; at < args.length && words.length < 2; at += 1) {
    const arg = String(args[at]);
    if (VALUED.has(arg)) {
      if (arg === '-f' || arg === '--file') files = true;
      at += 1;
    } else if (arg.startsWith('--file=')) files = true;
    else if (!arg.startsWith('-')) words.push(arg);
  }
  const [first, second] = words;
  if (['run', 'create', 'build', 'buildx'].includes(first) || (['container', 'image'].includes(first) && ['run', 'create', 'build'].includes(second))) {
    return [`u docker ${words.join(' ')}, whose Node records nothing`];
  }
  const named = String(env?.COMPOSE_FILE ?? '').includes('konzilo-reach');
  if (first === 'compose' && ['up', 'run', 'create'].includes(second) && (files || !named)) {
    return [`u docker compose ${second} without the reach's own Compose file, whose Node records nothing`];
  }
  if (named && !env?.KONZILO_REACH_READ) {
    const volumes = args.some((arg) => ['-v', '--volumes', '--volumes=true'].includes(String(arg)));
    if (first === 'compose' && ['down', 'rm'].includes(second) && volumes) {
      return [`u docker compose ${second} --volumes before what the site's containers keep of their records was read`];
    }
    if (first === 'volume' && ['rm', 'remove'].includes(second)) return ["u docker volume rm before what the site's containers keep of their records was read"];
  }
  return [];
}

// The path a call of the file system is given, as an absolute path, or null.
const pathOf = (value) => {
  try {
    if (typeof value === 'string') return resolve(value);
    if (value instanceof URL) return value.protocol === 'file:' ? fileURLToPath(value) : null;
    if (Buffer.isBuffer(value)) return resolve(value.toString());
  } catch {
    return null;
  }
  return null;
};

// npm installing a site's dependencies copies the core into it, where the copy records what reads
// it; npm itself reads every file it copies, which no run depends on. So does the builder's record
// of what a site's dependencies were installed from, which tells only whether they have changed,
// and what links the image's core and Astro into a site's copy, which reads only the commands their
// package.json names, as the lock holds them too.
const PREPARING = new Set(['compose/builder/installed-from.js', 'compose/builder/image-packages.js']);
export const copying = (argv, cwd, roots) => {
  const script = String(argv[1] ?? '');
  if (/(?:^|[/\\])(?:npm-cli|npx-cli)\.js$|[/\\]bin[/\\]np[mx]$/.test(script)) return !treePathOf(resolve(cwd), roots);
  return PREPARING.has(treePathOf(resolve(script), roots));
};

// A package.json or a lock read by a dependency's own code, such as a resolver, is read for what
// a module resolves to, which only a change to its dependencies changes, and that runs every file;
// read by the core's own code, it is reached as a file, its version among it.
const MANIFEST = new Set(['package.json', 'package-lock.json']);

// Code of the core that reads the core only to hash it, by the script that runs it and the
// function's frame: the name for the site's code as it stands, the builder's and a trial build's
// (src/build/site-commands.js), which tells one build from the next in a run, and says nothing of
// what the run's outcome rests on.
const FINGERPRINTS = { 'bin/konzilo-builder.js': /^at codeOf \(/, 'bin/konzilo-trial.js': /^at codeOf \(/ };

function start(folder) {
  const roots = rootsOf(process.env.KONZILO_REACH_ROOTS);
  const append = fs.appendFileSync;
  const file = join(folder, `${hostname()}-${process.pid}-${process.hrtime.bigint().toString(36)}.reach`);
  const seen = new Set();
  let writable = true;
  // The record names its process first, and is written once the process reaches anything: a
  // health check that reaches nothing of the tree leaves none.
  const header = `# ${oneLine(JSON.stringify(process.argv.slice(0, 4)))}`;
  const write = (line) => {
    if (seen.has(line) || !writable) return;
    const first = seen.size === 0;
    seen.add(line);
    try {
      // The folder is made by the gate, or the harness, before the run, and kept until its records
      // are read; one in a container's own work folder, by the container's first record.
      if (first) fs.mkdirSync(folder, { recursive: true });
      append(file, `${first ? `${header}\n` : ''}${line}\n`);
    } catch {
      // A process that cannot write leaves its record short, which nothing tells.
      writable = false;
    }
  };
  if (copying(process.argv, process.cwd(), roots)) return;
  const here = fileURLToPath(import.meta.url);

  // The record's own variables. A process the record was carried into, its parent having given it
  // an environment of its own, takes them out of its environment, so that its code sees the
  // environment its parent gave it, and carries them into each child itself.
  const own = {
    KONZILO_REACH: process.env.KONZILO_REACH,
    KONZILO_REACH_ROOTS: process.env.KONZILO_REACH_ROOTS ?? '',
    [CARRIED]: '1',
  };
  const token = `--import=${import.meta.url}`;
  if (process.env[CARRIED]) {
    for (const name of Object.keys(own)) delete process.env[name];
    const left = withoutRecorder(process.env.NODE_OPTIONS);
    if (left) process.env.NODE_OPTIONS = left;
    else delete process.env.NODE_OPTIONS;
  }
  const fingerprint = process.argv[1] ? FINGERPRINTS[treePathOf(resolve(process.argv[1]), roots)] : undefined;

  // The frames of the call being recorded, enough to pass this file's own and a walk's, whatever a
  // library has set.
  const frames = () => {
    const limit = Error.stackTraceLimit;
    Error.stackTraceLimit = 60;
    const stack = new Error().stack ?? '';
    Error.stackTraceLimit = limit;
    return stack.split('\n').slice(1).map((frame) => frame.trim());
  };
  // Whether the core's own code, and not a dependency's, made the call that reads a manifest.
  const byCore = () => {
    for (const frame of frames()) {
      const match = /((?:file:\/\/)?\/[^():]+):\d+:\d+\)?$/.exec(frame.trim());
      if (!match) continue;
      const path = match[1].startsWith('file://') ? fileURLToPath(match[1]) : match[1];
      if (path !== here) return treePathOf(path, roots) !== null;
    }
    return false;
  };
  const reached = (kind, value) => {
    const path = pathOf(value);
    const tree = path && treePathOf(path, roots);
    if (!tree || seen.has(`${kind} ${tree}`)) return;
    if (MANIFEST.has(tree) && !byCore()) return;
    if (fingerprint && frames().some((frame) => fingerprint.test(frame))) return;
    write(`${kind} ${tree}`);
  };

  // What the process loads before these hooks: what NODE_OPTIONS and its flags import first.
  for (const option of `${process.env.NODE_OPTIONS ?? ''} ${process.execArgv.join(' ')}`.split(/\s+/)) {
    const value = /^--(?:import|require|loader|experimental-loader)=(.+)$/.exec(option)?.[1];
    if (value) reached('f', value.startsWith('file:') ? new URL(value) : value);
  }

  let browsers = false;
  registerHooks({
    resolve(specifier, context, next) {
      const result = next(specifier, context);
      // A manifest imported is reached where the core's own code imports it.
      const tree = result?.url?.startsWith('file:') ? treePathOf(fileURLToPath(result.url), roots) : null;
      if (tree && MANIFEST.has(tree) && context.parentURL?.startsWith('file:') && treePathOf(fileURLToPath(context.parentURL), roots)) write(`f ${tree}`);
      return result;
    },
    load(url, context, next) {
      if (url.startsWith('file:')) {
        const path = fileURLToPath(url);
        const tree = treePathOf(path, roots);
        if (tree && !MANIFEST.has(tree)) write(`f ${tree}`);
        else if (!browsers && /[/\\]node_modules[/\\]playwright(?:-core)?[/\\]/.test(path)) {
          browsers = true;
          write('b');
        }
      }
      return next(url, context);
    },
  });

  // The calls of the file system, each by the path it is given first.
  const wrap = (target, name, kind, of = (args) => args[0]) => {
    const call = target?.[name];
    if (typeof call !== 'function') return;
    const wrapped = function reaching(...args) {
      try {
        reached(typeof kind === 'function' ? kind(args) : kind, of(args));
      } catch {
        // What it reaches is recorded where it can be; the call goes on as asked.
      }
      return Reflect.apply(call, this, args);
    };
    Object.defineProperties(wrapped, Object.getOwnPropertyDescriptors(call));
    target[name] = wrapped;
  };
  const listing = (args) => (args[1] && typeof args[1] === 'object' && args[1].recursive ? 't' : 'd');
  const globbed = (args) => (args[1] && typeof args[1] === 'object' && args[1].cwd) || process.cwd();
  for (const name of ['readFileSync', 'readFile', 'openSync', 'open', 'statSync', 'stat', 'lstatSync', 'lstat', 'existsSync', 'exists', 'accessSync', 'access', 'createReadStream', 'readlinkSync', 'readlink', 'copyFileSync', 'copyFile', 'openAsBlob', 'realpathSync', 'realpath']) wrap(fs, name, 'f');
  wrap(fs.realpathSync, 'native', 'f');
  wrap(fs.realpath, 'native', 'f');
  for (const name of ['readdirSync', 'readdir', 'opendirSync', 'opendir']) wrap(fs, name, listing);
  for (const name of ['cpSync', 'cp', 'watch', 'watchFile']) wrap(fs, name, 't');
  for (const name of ['globSync', 'glob']) wrap(fs, name, 't', globbed);
  for (const name of ['readFile', 'open', 'stat', 'lstat', 'access', 'readlink', 'copyFile', 'realpath']) wrap(fs.promises, name, 'f');
  for (const name of ['readdir', 'opendir']) wrap(fs.promises, name, listing);
  for (const name of ['cp', 'watch']) wrap(fs.promises, name, 't');
  wrap(fs.promises, 'glob', 't', globbed);

  // The programs the process starts. One started with an environment made without the record,
  // as a builder starts its steps with only what each needs, is given the record's variables,
  // marked as carried, so that it takes them out again and what it starts records itself as well;
  // so is one started where this process's own were taken out. One under Node's permission model
  // is given none: it may load only what it is allowed to read, and its script and those are
  // recorded for it here.
  const carried = (env) => {
    const given = String(env.NODE_OPTIONS ?? '');
    if (given.includes('reach-recorder') && env.KONZILO_REACH) return env;
    return { ...env, ...own, NODE_OPTIONS: `${withoutRecorder(given)} ${token}`.trim() };
  };
  const bare = (env) => {
    const left = { ...env };
    for (const name of Object.keys(own)) delete left[name];
    const options = withoutRecorder(left.NODE_OPTIONS);
    if (options) left.NODE_OPTIONS = options;
    else delete left.NODE_OPTIONS;
    return left;
  };
  // The arguments of a call with its options' environment carried, or bared for a child under the
  // permission model, its options put in where it gave none.
  const carry = (args, at, permitted) => {
    const options = args[at];
    const given = options && typeof options === 'object' && !Array.isArray(options) ? options : null;
    const env = (permitted ? bare : carried)(given?.env ?? process.env);
    if (given?.env === env || (!given && env === process.env)) return args;
    const copy = [...args];
    if (given) copy[at] = { ...given, env };
    else copy.splice(at, options === undefined ? 1 : 0, { env });
    return copy;
  };
  const optionsAt = { file: (args) => (Array.isArray(args[1]) ? 2 : 1), line: () => 1, fork: (args) => (Array.isArray(args[1]) ? 2 : 1) };
  const objectAt = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
  const shapes = {
    file: (args) => {
      const options = objectAt(Array.isArray(args[1]) ? args[2] : args[1]);
      return { program: args[0], args: Array.isArray(args[1]) ? args[1] : [], cwd: options.cwd ? String(options.cwd) : process.cwd(), named: Boolean(options.cwd), env: options.env ?? process.env, shell: Boolean(options.shell) };
    },
    line: (args) => {
      const options = objectAt(args[1]);
      return { program: '/bin/sh', args: [String(args[0])], cwd: options.cwd ? String(options.cwd) : process.cwd(), named: Boolean(options.cwd), env: options.env ?? process.env, shell: true };
    },
    fork: (args) => {
      const options = objectAt(Array.isArray(args[1]) ? args[2] : args[1]);
      return { program: process.execPath, args: [args[0], ...(Array.isArray(args[1]) ? args[1] : [])], cwd: options.cwd ? String(options.cwd) : process.cwd(), named: Boolean(options.cwd), env: options.env ?? process.env };
    },
  };
  for (const [name, shape] of [['spawn', 'file'], ['spawnSync', 'file'], ['execFile', 'file'], ['execFileSync', 'file'], ['exec', 'line'], ['execSync', 'line'], ['fork', 'fork']]) {
    const call = childProcess[name];
    const wrapped = function starting(...given) {
      let args = given;
      try {
        const shaped = shapes[shape](given);
        const permitted = shape !== 'line' && isNode(shaped.program) && shaped.args.some((arg) => PERMISSION.test(arg));
        args = carry(given, optionsAt[shape](given), permitted);
        if (permitted) for (const line of permittedLines(shaped, roots)) write(line);
        else for (const line of spawnedLines(shapes[shape](args), roots)) write(line);
      } catch {
        // As above.
      }
      return Reflect.apply(call, this, args);
    };
    Object.defineProperties(wrapped, Object.getOwnPropertyDescriptors(call));
    childProcess[name] = wrapped;
  }
  syncBuiltinESMExports();
  if (process.argv[1]) reached('f', process.argv[1]);
}

if (process.env.KONZILO_REACH) start(process.env.KONZILO_REACH);
