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
//              path given to a container or to a program other than Node, or the folder such a
//              program started in
//   x <path>   a program of the tree started, which records itself where it is Node, and which the
//              gate otherwise knows by what it reads, or cannot follow
//   b          a browser driven by Playwright, whose pages load the editor's bundle
//   c <text>   a container of the core's that recorded nothing, or whose record is gone, or a build of
//              one of its images: what runs there is what the core's images hold, all of it reached
//   u <text>   something started that this cannot follow, or does not understand: the file's reach is
//              then incomplete, and takes in everything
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

// The paths of the tree a text names, by `roots`, each up to a space, a quotation mark or a sign that
// ends a path in a command line, a mount or a list of files.
const treePathsIn = (text, roots) => roots.flatMap((root) => [...text.matchAll(new RegExp(`${escaped(root)}(?:/[^\\s'"\`;|&),:]*)?`, 'g'))].map(([path]) => treePathOf(path, roots)).filter(Boolean));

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
      for (const path of treePathsIn(text, roots)) lines.push(`t ${path}`);
      if (folder) lines.push(`t ${folder}`);
      if (!recorded && /(^|[\s;&|(/])(node|npm|npx)(\s|$)/.test(text)) lines.push(`u a shell started Node with no record of its reach: ${oneLine(text)}`);
      if (/(^|[\s;&|(/])docker(\s|$)/.test(text)) lines.push(`u a shell started docker, whose words are not read here: ${oneLine(text)}`);
    }
  } else if (NODE_PROGRAMS.has(name) || program === process.execPath || SCRIPT.test(String(program ?? ''))) {
    if (!recorded) lines.push(`u Node started with no record of its reach: ${oneLine([program, ...words].join(' '))}`);
  } else if (name === 'docker') lines.push(...dockerLines(words, env, { roots, cwd }));
  else {
    for (const word of words) if (isAbsolute(word) && at(word)) lines.push(`t ${at(word)}`);
    if (folder) lines.push(`t ${folder}`);
  }
  return lines;
}

// What a docker command reaches of the tree. What it does not understand reaches everything, `u`: a
// command, an option of a container's or an image it does not know, a build of an image that is none
// of the core's, a file it cannot read. A form it reads wrong would keep a pass it must not.

// One of the core's images, by its name.
const OWN_IMAGE = /(?:^|\/)konzilo-(?:web|builder|service|typesense|backup)(?::[\w.-]+)?(?:@sha256:[0-9a-f]{64})?$/;
// Another maker's image, by its digest, as versions.env pins it, whose raise runs every file: Node's,
// and those that hold no Node, and so run none of the core's code, whatever a volume holds.
const NODE_IMAGE = /(?:^|\/)node(?::[\w.-]+)?@sha256:[0-9a-f]{64}$/;
const NODELESS_IMAGE = /(?:^|\/)(?:caddy|forgejo|typesense|mailpit|cosign|syft|grype|registry)(?::[\w.-]+)?@sha256:[0-9a-f]{64}$/;

// The options of `docker run` and `docker create` that take a value, as a word of its own, and those
// that take none.
const RUN_VALUED = new Set(['--add-host', '--cap-add', '--cap-drop', '--cpus', '--dns', '--entrypoint', '--env', '-e', '--env-file', '--group-add', '--hostname', '-h', '--label', '-l', '--memory', '-m', '--mount', '--name', '--network', '--network-alias', '--pids-limit', '--platform', '--publish', '-p', '--pull', '--restart', '--security-opt', '--shm-size', '--stop-timeout', '--tmpfs', '--ulimit', '--user', '-u', '--userns', '--volume', '-v', '--volumes-from', '--workdir', '-w']);
const RUN_PLAIN = new Set(['--detach', '-d', '--init', '--interactive', '-i', '--privileged', '--publish-all', '-P', '--quiet', '-q', '--read-only', '--rm', '--tty', '-t', '-it', '-ti']);
const MOUNTS = new Set(['--mount', '--volume', '-v', '--volumes-from']);

// The paths of the tree that a call's words `args` give a container, by `roots`, from the folder
// `cwd`: each named in full, and each named from that folder, as a mount, a file of settings, or,
// with `copied`, what is copied. A volume by its name is no path.
function givenPaths(args, roots, cwd, { copied = false } = {}) {
  const paths = args.flatMap((arg) => treePathsIn(arg, roots));
  const from = (path) => (path ? treePathOf(resolve(cwd, path), roots) : null);
  for (let at = 0; at < args.length; at += 1) {
    const [name, ...rest] = args[at].split('=');
    const value = rest.length > 0 ? rest.join('=') : args[at + 1] ?? '';
    if (name === '--volume' || name === '-v') {
      const [source] = value.split(':');
      if (value.includes(':') && /^\.|\//.test(source)) paths.push(from(source));
    } else if (name === '--mount' && /(?:^|,)type=bind(?:,|$)/.test(value)) paths.push(from(/(?:^|,)(?:source|src)=([^,]*)/.exec(value)?.[1]));
    else if (name === '--env-file' || name === '--label-file') paths.push(from(value));
    else if (copied && !args[at].startsWith('-') && !/^[^./][^/]*:/.test(args[at])) paths.push(from(args[at]));
  }
  return [...new Set(paths.filter(Boolean))].map((path) => `t ${path}`);
}

// What a container started by itself reaches, `docker run` or `docker create` with `args`: one of the
// core's images, all they hold; another maker's that holds no Node, or Node's running what the call
// itself gives, beside no volume, nothing of the core; and each, what the call gives it of the tree.
function containerLines(verb, args, roots, cwd) {
  const unknown = (why) => [`u docker ${verb}, ${why}`];
  let image = null;
  let entrypoint = null;
  let mounted = false;
  const command = [];
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at];
    if (image !== null) command.push(arg);
    else if (!arg.startsWith('-')) image = arg;
    else {
      const [name, ...given] = arg.split('=');
      if (!RUN_VALUED.has(name) && !RUN_PLAIN.has(name)) return unknown(`whose option ${name} is not known here`);
      const value = given.length > 0 ? given.join('=') : RUN_VALUED.has(name) ? args[(at += 1)] : null;
      if (MOUNTS.has(name)) mounted = true;
      if (name === '--entrypoint') entrypoint = value;
    }
  }
  const named = givenPaths(args, roots, cwd);
  if (OWN_IMAGE.test(image ?? '')) return [`c docker ${verb} ${image}`, ...named];
  if (NODELESS_IMAGE.test(image ?? '')) return named;
  const inline = entrypoint === null && command[0] === 'node' && command.some((word) => ['--eval', '-e', '--version'].includes(word));
  if (NODE_IMAGE.test(image ?? '') && inline && !mounted) return named;
  return unknown(`${image}, whose Node records nothing`);
}

// What an image's build reaches: one of the core's, by its Dockerfile, with the tree as its context
// and nothing given beside it, what the core's images hold. Any other cannot be followed.
function buildLines(args, roots, cwd) {
  const given = args.findIndex((arg) => arg === '--file' || arg === '-f');
  const file = given === -1 ? args.find((arg) => arg.startsWith('--file='))?.slice('--file='.length) : args[given + 1];
  const at = (path) => treePathOf(resolve(cwd, path), roots);
  const own = file && /^compose\/[a-z]+\/Dockerfile$/.test(at(file) ?? '') && at(args.at(-1)) === '.' && !args.some((arg) => /^--(?:build-context|secret|ssh)/.test(arg));
  return [own ? `c docker build of ${at(file)}` : `u docker build of ${file ?? 'a Dockerfile'}, no image of the core's`];
}

// The core's own Compose files.
const CORE_COMPOSE = /^compose\/[^/]+\.ya?ml$/;
const unquoted = (value) => value.trim().replace(/^(['"])(.*)\1$/, '$2');

// What the Compose files and the settings of a site name of the tree, by `roots`, which its
// containers may be given: the files in its folder `folder` and in the folders `beside` it that a
// call starts from, and those `files` a call names, the environment `env` or the settings, each from
// those folders; by a path in full, or by a variable the environment or the settings give. The
// core's own Compose files are reached and not read, since what they name lies under compose/, where
// any change runs every file, but for the core itself, whose Node records itself.
export function siteLines({ folder, beside = [], files = [], env = {}, roots }) {
  if (treePathOf(resolve(folder), roots)) return [`u a site in the tree itself, ${folder}`];
  const lines = new Set();
  const folders = [...new Set([folder, ...beside].map((one) => resolve(one)))];
  const own = folders.flatMap((one) => {
    try {
      return fs.readdirSync(one).map((name) => join(one, name));
    } catch {
      // No such folder: Compose fails too.
      return [];
    }
  });
  const read = (path) => {
    try {
      return fs.readFileSync(path, 'utf8');
    } catch {
      lines.add(`u a site's file that could not be read, ${path}`);
      return '';
    }
  };
  // The files of the name `name` there are, or where the first would be.
  const found = (name) => {
    const all = folders.map((one) => resolve(one, name));
    const there = all.filter((path) => fs.existsSync(path));
    return there.length > 0 ? there : [all[0]];
  };
  const listed = (text, sign = ':') => String(text ?? '').split(sign).filter(Boolean);

  // What each name may stand for in a Compose file: the environment's value, and each settings file's.
  const values = Object.entries(env).filter(([, value]) => typeof value === 'string');
  const named = [...files, ...listed(env.COMPOSE_FILE)];
  const settings = [];
  for (const path of new Set([...own.filter((one) => one.endsWith('.env')), ...listed(env.COMPOSE_ENV_FILES, ',').flatMap(found)])) {
    const text = read(path);
    const inside = treePathOf(path, roots);
    if (inside) lines.add(`t ${inside}`);
    settings.push(text);
    for (const one of treePathsIn(text, roots)) if (one !== '.') lines.add(`t ${one}`);
    for (const [, name, value] of text.matchAll(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=(.*)$/gm)) {
      values.push([name, unquoted(value)]);
      if (name === 'COMPOSE_FILE') named.push(...listed(unquoted(value)));
    }
  }
  const inTree = values.filter(([, value]) => treePathsIn(value, roots).length > 0);
  if (inTree.some(([name]) => settings.some((text) => new RegExp(`\\$\\{?${escaped(name)}\\b`).test(text)))) lines.add(`u a site's setting made of another that names the tree, in ${folder}`);

  const composed = new Set([...own.filter((one) => /\.ya?ml$/.test(one)), ...named.flatMap(found)]);
  if (composed.size === 0) lines.add(`u a site with no Compose file, ${folder}`);
  for (const path of composed) {
    const inside = treePathOf(path, roots);
    if (inside) {
      lines.add(CORE_COMPOSE.test(inside) ? `t ${inside}` : `u a Compose file of the tree, ${inside}, whose paths are the tree's`);
      continue;
    }
    const text = read(path);
    if (/\b(?:include|extends)["']?\s*:/.test(text)) lines.add(`u a Compose file that takes in another, ${path}`);
    for (const one of treePathsIn(text, roots)) lines.add(`t ${one}`);
    for (const [name, value] of inTree) {
      if (new RegExp(`\\$\\{${escaped(name)}[^\\w}]`).test(text)) lines.add(`u a Compose file that gives ${name} another value where it has none, ${path}`);
      const put = text.replace(new RegExp(`\\$(?:\\{${escaped(name)}\\}|${escaped(name)}\\b)`, 'g'), () => value);
      if (put !== text) for (const one of treePathsIn(put, roots)) lines.add(`t ${one}`);
    }
  }
  return [...lines];
}

// The docker commands that start nothing of their own and give a container nothing of the tree, by
// their first word, with the second words that are such where not all are.
const HARMLESS = {
  attach: true, context: true, diff: true, events: true, exec: true, export: true, history: true, images: true, info: true, inspect: true, kill: true, login: true, logout: true, logs: true, network: true, pause: true, port: true, ps: true, pull: true, push: true, rename: true, restart: true, rm: true, rmi: true, search: true, start: true, stats: true, stop: true, tag: true, top: true, unpause: true, update: true, version: true, wait: true,
  buildx: ['imagetools', 'inspect', 'ls', 'version'],
  container: ['attach', 'diff', 'exec', 'export', 'inspect', 'kill', 'logs', 'ls', 'pause', 'port', 'ps', 'rename', 'restart', 'rm', 'start', 'stats', 'stop', 'top', 'unpause', 'update', 'wait'],
  image: ['history', 'inspect', 'ls', 'pull', 'push', 'rm', 'tag'],
  system: ['df', 'events', 'info'],
  volume: ['create', 'inspect', 'ls', 'remove', 'rm'],
  compose: ['attach', 'config', 'cp', 'create', 'down', 'events', 'exec', 'images', 'kill', 'logs', 'ls', 'pause', 'port', 'ps', 'pull', 'push', 'restart', 'rm', 'run', 'start', 'stats', 'stop', 'top', 'unpause', 'up', 'build', 'version', 'volumes', 'wait'],
};

// What a docker command reaches: a container started by itself, an image built, what is copied into a
// container, a site's containers started without the reach's own Compose file
// (acceptance/lib/reach.js), whose Node then records nothing, or a site's volumes removed before the
// harness has read what its containers keep there of their records, which says so by
// KONZILO_REACH_READ: brought down with them, its containers removed with theirs, or a volume
// removed by its name, as an import that keeps a volume does.
const VALUED = new Set(['-f', '--file', '-p', '--project-name', '--profile', '--env-file', '--progress', '--project-directory', '--ansi', '--parallel', '--context', '-c', '--host', '-H', '--log-level', '-l', '--config']);
export function dockerLines(args, env = process.env, { roots = [], cwd = process.cwd() } = {}) {
  const given = args.map(String);
  const words = [];
  const files = [];
  const settings = [];
  let project = null;
  let rest = 0;
  for (let at = 0; at < given.length && words.length < 2; at += 1) {
    const [name, ...own] = given[at].split('=');
    if (!name.startsWith('-')) words.push(given[at]);
    else if (VALUED.has(name)) {
      const value = own.length > 0 ? own.join('=') : given[(at += 1)] ?? '';
      if (name === '-f' || name === '--file') files.push(value);
      else if (name === '--env-file') settings.push(value);
      else if (name === '--project-directory') project = value;
    }
    rest = at + 1;
  }
  const [first, second] = words;
  if (first === undefined) return [];
  const after = (word) => given.slice(given.indexOf(word) + 1);
  const verb = ['builder', 'buildx', 'container', 'image'].includes(first) ? second : first;
  if (verb === 'build' && first !== 'container') return buildLines(after('build'), roots, cwd);
  if (['run', 'create'].includes(verb) && ['run', 'create', 'container'].includes(first)) return containerLines(verb, after(verb), roots, cwd);
  if (verb === 'cp' && ['cp', 'container'].includes(first)) return givenPaths(after('cp'), roots, cwd, { copied: true });
  const known = HARMLESS[first];
  if (!known || (Array.isArray(known) && second !== undefined && !known.includes(second))) return [`u docker ${oneLine(words.join(' '))}, a command not known here`];

  const named = String(env?.COMPOSE_FILE ?? '').includes('konzilo-reach');
  if (first === 'compose' && second === 'cp') return givenPaths(given.slice(rest), roots, cwd, { copied: true });
  if (first === 'compose' && ['up', 'run', 'create', 'build'].includes(second)) {
    const lines = givenPaths(given.slice(rest), roots, cwd);
    if (named && files.length === 0) return lines;
    // The site's folder is the one the call names, else the one it starts in; Compose takes a path
    // from the folder of the first file it is given too.
    const at = (path) => resolve(cwd, path);
    const outside = [cwd, ...files.slice(0, 1).map((file) => join(at(file), '..'))].filter((one) => !treePathOf(resolve(one), roots));
    const site = { folder: project === null ? cwd : at(project), beside: outside, files: files.map(at) };
    const more = settings.length > 0 ? { COMPOSE_ENV_FILES: [env?.COMPOSE_ENV_FILES, ...settings.map(at)].filter(Boolean).join(',') } : {};
    return [`c docker compose ${second} without the reach's own Compose file`, ...lines, ...siteLines({ ...site, env: { ...env, ...more }, roots })];
  }
  if (named && !env?.KONZILO_REACH_READ) {
    const volumes = given.some((arg) => ['-v', '--volumes', '--volumes=true'].includes(arg));
    if (first === 'compose' && ['down', 'rm'].includes(second) && volumes) {
      return [`c docker compose ${second} --volumes before what the site's containers keep of their records was read`];
    }
    if (first === 'volume' && ['rm', 'remove'].includes(second)) return ["c docker volume rm before what the site's containers keep of their records was read"];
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
