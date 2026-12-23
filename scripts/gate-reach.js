// What each acceptance file reaches of the core, so that a gate runs again only the files a change
// can reach (ADR 0103): measured at each run of the file, by scripts/reach-recorder.js in every
// Node of the run, on this machine and in the containers of its sites, and kept beside the gate
// record; then compared, at the next gate, with what changed from the commit the file passed on.
//
// What no measure reaches runs every file: the Compose files, a Dockerfile, the Caddyfile, the pins
// in versions.env, the lock and the dependencies, the harness's shared code, the gate itself and
// this selection's own code. A file whose run started what the record cannot follow has no reach,
// and keeps a pass only as the gate keeps one without it (scripts/gate-passes.js). A change to
// comments or layout alone is no change, whatever it is in (scripts/gate-effect.js).
//
// What the functions above `// I/O` do depends on their arguments alone.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { basename, dirname, join, posix } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';

import { effectOf, readsByMeaning } from './gate-effect.js';

// What no measure reaches, and so runs every file when it changes: `version` says that a change to
// package.json or the lock is to the core's version alone, which the record reaches as a file, and
// `gate` that the path is the gate's own code (gateCode()), which decides what every file runs on.
export function unmeasured(path, { version = false, gate = false } = {}) {
  if (gate) return true;
  if ((path === 'package.json' || path === 'package-lock.json') && version) return false;
  if (path === 'package.json' || path === 'package-lock.json' || path === 'versions.env' || path === 'scripts/versions') return true;
  if (path.startsWith('compose/')) return path !== 'compose/README.md' && path !== 'compose/accepted-vulnerabilities.json';
  if (path.startsWith('acceptance/lib/') || path.startsWith('tests/lib/')) return true;
  if (/(^|\/)(Dockerfile|\.dockerignore|compose\.ya?ml)$/.test(path) || path === '.gitattributes') return true;
  return false;
}

// The modules a module's text imports by a relative path, statically or by a literal dynamic
// import, in the order it names them. A word in a comment that reads as one counts too, which runs
// more, never less.
export function importsOf(text) {
  return [...new Set([...String(text ?? '').matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)['"](\.\.?\/[^'"]+)['"]/g)].map(([, specifier]) => specifier))];
}

// The gate's own code: every module of the tree that scripts/gate.js imports, and they import, and
// the recorder every run loads, by `read(path)`, a path's text or null, sorted. Taken from the
// imports, so that a module the gate gains is its code at once.
const GATE_ROOTS = ['scripts/gate.js', 'scripts/reach-recorder.js'];
export function gateCode(read) {
  const found = new Set();
  const waiting = [...GATE_ROOTS];
  while (waiting.length > 0) {
    const path = waiting.pop();
    if (found.has(path)) continue;
    found.add(path);
    const text = read(path);
    if (text === null || text === undefined) continue;
    for (const specifier of importsOf(text)) {
      const next = posix.normalize(posix.join(posix.dirname(path), specifier));
      if (!next.startsWith('../') && !found.has(next)) waiting.push(next);
    }
  }
  return [...found].sort();
}

// Programs of the tree other than Node, by what they read of it: `trees` throughout, `files` each.
// A program of the tree that is neither Node nor here, nor under what no measure reaches, cannot
// be followed.
export const PROGRAMS = {
  'scripts/versions': { trees: [], files: ['versions.env'] },
};

// The sources of the editor's bundle, which a site's web server serves to the browsers of a run:
// what the web image's Dockerfile copies into its stage `editor`, which builds it, but the
// manifests its dependencies are installed by; or null where that cannot be told.
export const editorSources = (dockerfile) => copiedBy(dockerfile, 'editor')?.filter((source) => !['package.json', 'package-lock.json'].includes(source)) ?? null;

// The instructions of a Dockerfile that copy nothing of the tree, a RUN's mount apart.
const COPIES_NOTHING = new Set(['ARG', 'CMD', 'ENTRYPOINT', 'ENV', 'EXPOSE', 'HEALTHCHECK', 'LABEL', 'RUN', 'SHELL', 'STOPSIGNAL', 'USER', 'VOLUME', 'WORKDIR']);

// What a Dockerfile copies of the tree, in its stage `stage` alone where one is named, or null where
// it has anything this does not read: an instruction not known here, a COPY on more than one line, of
// a list, a pattern, a variable or a text of its own, or with an option but these, or a RUN that
// mounts anything but a cache, a secret or a space of its own.
function copiedBy(dockerfile, stage = null) {
  const text = String(dockerfile ?? '');
  if (/^#\s*escape\s*=/im.test(text)) return null;
  const sources = [];
  const stages = new Set();
  let within = stage === null;
  let lines = [];
  for (const line of text.split('\n')) {
    if (/^\s*(?:#|$)/.test(line)) continue;
    lines.push(line.trim());
    if (/\\\s*$/.test(line)) continue;
    const [name, ...words] = lines.join('\n').split(/\s+/);
    const continued = lines.length > 1;
    lines = [];
    const instruction = name.toUpperCase();
    if (instruction === 'FROM') {
      const as = words.findIndex((word) => word.toUpperCase() === 'AS');
      const called = as === -1 ? null : words[as + 1];
      if (called) stages.add(called);
      if (stage !== null) within = called === stage;
    } else if (instruction === 'COPY') {
      const options = words.filter((word) => word.startsWith('--'));
      const paths = words.filter((word) => !word.startsWith('--'));
      if (continued || options.some((option) => !/^--(?:from|chown|chmod|link)(?:=|$)/.test(option))) return null;
      const from = options.find((option) => option.startsWith('--from='))?.slice('--from='.length);
      if (from !== undefined) {
        if (!stages.has(from)) return null;
        continue;
      }
      if (paths.length < 2 || paths.some((path) => /[[\]*?$<"'\\]/.test(path))) return null;
      if (within) sources.push(...paths.slice(0, -1).map((source) => source.replace(/^\.\//, '').replace(/\/+$/, '') || '.'));
    } else if (!COPIES_NOTHING.has(instruction)) return null;
    else if (instruction === 'RUN' && (words.some((word) => /^--mount=/.test(word) && !/^--mount=(?:.*,)?type=(?:cache|secret|tmpfs|ssh)(?:,|$)/.test(word)) || /<<-?\s*["']?[A-Za-z_]/.test(words.join(' ')))) return null;
  }
  return lines.length > 0 ? null : [...new Set(sources)].sort();
}

const sorted = (set) => [...set].sort();

// The reach a run's records give, from their lines: { files, lists, trees, unmeasured }, each a
// sorted list of paths of the tree, `unmeasured` what the records could not follow, which leaves
// the run with no reach. `editor` is the editor's sources, which a run that drove a browser and
// started a site in containers reaches, the site's web server serving its bundle, or null where
// they could not be read; `processes` how
// many processes wrote a record, and `containers` how many of them ran in a site's containers.
// `images` is what the core's images hold, all of it reached by a run with a container of theirs that
// recorded nothing, which `unrecorded` names, or null where it could not be read.
export function reachFrom(lines, { editor = [], images = [], processes = 1, containers = 0 } = {}) {
  const files = new Set();
  const lists = new Set();
  const trees = new Set();
  const left = new Set();
  const unrecorded = new Set();
  if (processes === 0) left.add('no process of the run wrote a record of its reach');
  for (const line of lines) {
    const kind = line[0];
    const path = line.slice(2);
    if (kind === 'f') files.add(path);
    else if (kind === 'd') lists.add(path);
    else if (kind === 't') trees.add(path);
    else if (kind === 'u') left.add(path);
    else if (kind === 'c') unrecorded.add(path);
    else if (kind === 'b' && containers > 0) {
      if (editor === null) left.add("the editor's sources, which the web image's Dockerfile names, could not be read, and a browser loaded its bundle");
      for (const source of editor ?? []) trees.add(source);
    }
    else if (kind === 'x') {
      files.add(path);
      const program = PROGRAMS[path];
      if (program) {
        for (const tree of program.trees) trees.add(tree);
        for (const file of program.files) files.add(file);
      } else if (!/\.[cm]?js$/.test(path) && !unmeasured(path)) left.add(`a program of the tree that is not Node, and whose reads are not known: ${path}`);
    }
  }
  if (unrecorded.size > 0) {
    if (images === null) left.add("what the core's images hold could not be read, and a container of theirs recorded nothing");
    for (const source of images ?? []) trees.add(source);
  }
  return { files: sorted(files), lists: sorted(lists), trees: sorted(trees), unmeasured: sorted(left), unrecorded: sorted(unrecorded) };
}

const ancestors = (path) => {
  const parts = path.split('/');
  return parts.slice(0, -1).map((_, at) => parts.slice(0, at + 1).join('/'));
};

// What of `changes`, as [{ status, path, version, gate, effect }] from the commit a file passed on,
// the file's `reach` takes: { always, reached }, `always` the changes no measure reaches, `reached`
// the paths its run reached. A change with no effect is taken by none. A path changed is reached
// where the run reached it, or a folder throughout that holds it; a path added or removed also where
// the run listed or looked at a folder that holds it.
export function reachedBy(reach, changes) {
  const files = new Set(reach.files);
  const lists = new Set(reach.lists);
  const trees = new Set(reach.trees);
  const always = [];
  const reached = [];
  for (const { status, path, version = false, gate = false, effect = true } of changes) {
    if (!effect) continue;
    if (unmeasured(path, { version, gate })) {
      always.push(path);
      continue;
    }
    const above = ancestors(path);
    const throughout = trees.has('.') || trees.has(path) || above.some((folder) => trees.has(folder));
    const added = status === 'A' || status === 'D';
    if (files.has(path) || throughout || (added && above.some((folder) => lists.has(folder) || files.has(folder)))) reached.push(path);
  }
  return { always, reached };
}

// I/O

// What the core's images hold of the tree in `clone`, by their Dockerfiles, the manifests among it,
// since the core reads its version there, or null where there is none, or one that cannot be told.
export function imageSources(clone) {
  try {
    const each = readdirSync(join(clone, 'compose'), { withFileTypes: true }).filter((one) => one.isDirectory())
      .map(({ name }) => join(clone, 'compose', name, 'Dockerfile')).filter((file) => existsSync(file)).map((file) => copiedBy(readFileSync(file, 'utf8')));
    const sources = [...new Set(each.flat())].sort();
    return sources.length > 0 && !each.includes(null) ? sources : null;
  } catch {
    return null;
  }
}

// The environment that has every Node of an acceptance file's run, from the gate's `clone`, record
// what it reaches of the core in `folder`.
export const reachEnv = ({ folder, clone, env = process.env }) => ({
  KONZILO_REACH: folder,
  KONZILO_REACH_ROOTS: clone,
  NODE_OPTIONS: [env.NODE_OPTIONS, `--import=${pathToFileURL(join(clone, 'scripts/reach-recorder.js')).href}`].filter(Boolean).join(' '),
});

// The lines of every record a run wrote in `folder`, how many processes wrote one, and how many of
// them ran elsewhere than this machine, in a site's containers, each its own host.
export function recordsIn(folder) {
  let names = [];
  try {
    // The records of this machine's processes, and those of each container, in its service's folder.
    const entries = readdirSync(folder, { withFileTypes: true });
    names = entries.filter((one) => one.isFile() && one.name.endsWith('.reach')).map(({ name }) => name);
    for (const one of entries.filter((entry) => entry.isDirectory())) names.push(...readdirSync(join(folder, one.name)).filter((name) => name.endsWith('.reach')).map((name) => join(one.name, name)));
  } catch {
    return { lines: [], processes: 0, containers: 0 };
  }
  const lines = [];
  for (const name of names) {
    try {
      for (const line of readFileSync(join(folder, name), 'utf8').split('\n')) if (line && !line.startsWith('#')) lines.push(line);
    } catch {
      lines.push(`u a record of the run could not be read: ${name}`);
    }
  }
  return { lines, processes: names.length, containers: names.filter((name) => !basename(name).startsWith(`${hostname()}-`)).length };
}

// The reaches kept beside the gate record, each by the hash of what it holds, so that the record
// names a reach in a few bytes: `save(reach)` gives its hash, `load(hash)` the reach, or null.
export const reachStore = (folder) => ({
  folder,
  save(reach) {
    const text = JSON.stringify({ files: reach.files, lists: reach.lists, trees: reach.trees });
    const hash = createHash('sha256').update(text).digest('hex').slice(0, 20);
    const path = join(folder, `${hash}.json.gz`);
    if (!existsSync(path)) {
      mkdirSync(folder, { recursive: true });
      writeFileSync(path, gzipSync(text));
    }
    return hash;
  },
  load(hash) {
    try {
      return JSON.parse(gunzipSync(readFileSync(join(folder, `${hash}.json.gz`))).toString('utf8'));
    } catch {
      return null;
    }
  },
});

export const storePath = (recordFile) => join(dirname(recordFile), 'gate-reach');

// What an acceptance file's run reached, read from `folder` and the gate's `clone`, kept in
// `store`, the folder then removed: { reach, unmeasured, unrecorded, ms }, `reach` the hash, or null
// where the records could not follow the run.
export function collectReach({ folder, clone, store }) {
  const began = Date.now();
  const { lines, processes, containers } = recordsIn(folder);
  let dockerfile = '';
  try {
    dockerfile = readFileSync(join(clone, 'compose/web/Dockerfile'), 'utf8');
  } catch {
    lines.push("u the web image's Dockerfile, which names the editor's sources, could not be read");
  }
  const reach = reachFrom(lines, { editor: editorSources(dockerfile), images: imageSources(clone), processes, containers });
  rmSync(folder, { recursive: true, force: true });
  const hash = reach.unmeasured.length === 0 ? store.save(reach) : null;
  return { reach: hash, unmeasured: reach.unmeasured.slice(0, 5), unrecorded: reach.unrecorded.slice(0, 5), ms: Date.now() - began };
}

const git = (args, cwd) => {
  const run = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return run.status === 0 ? run.stdout : null;
};

// Whether package.json or the lock, `path`, differs between `from` and `to` in the core's version
// alone, as a release's commit changes it.
export function versionOnly(before, after, path) {
  try {
    const strip = (text) => {
      const manifest = JSON.parse(text);
      delete manifest.version;
      if (path === 'package-lock.json' && manifest.packages?.['']) delete manifest.packages[''].version;
      return JSON.stringify(manifest);
    };
    return strip(before) === strip(after);
  } catch {
    return false;
  }
}

// The texts of git's `objects` in the repository at `cwd`, by their hashes, each null where it is
// not UTF-8 throughout, or cannot be read.
function textsOf(objects, cwd) {
  const texts = new Map();
  if (objects.length === 0) return texts;
  const { status, stdout } = spawnSync('git', ['cat-file', '--batch'], { cwd, input: `${objects.join('\n')}\n`, maxBuffer: 256 * 1024 * 1024 });
  if (status !== 0) return texts;
  let at = 0;
  for (const object of objects) {
    const end = stdout.indexOf('\n', at);
    const size = / blob (\d+)$/.exec(stdout.toString('latin1', at, end))?.[1];
    at = end + 1;
    if (size === undefined) continue;
    try {
      texts.set(object, new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(stdout.subarray(at, at + Number(size))));
    } catch {
      texts.set(object, null);
    }
    at += Number(size) + 1;
  }
  return texts;
}

// What changed from the commit `from` to `to` in the repository at `cwd`: [{ status, path,
// version, gate, effect }], or null where git cannot tell, as where `from` is no longer there.
// `effect` is false where comments or layout alone changed, by `parsers`, those installed beside
// this file unless others are given (scripts/gate-effect.js); a file whose mode changed has effect.
export function changesBetween(cwd, from, to, { parsers } = {}) {
  const listed = git(['diff', '--raw', '--no-renames', '--no-abbrev', '-z', from, to], cwd);
  if (listed === null) return null;
  // Each change as git gives it: `:<mode> <mode> <object> <object> <status>`, then its path.
  const words = listed.split('\0').filter((word) => word !== '');
  const entries = [];
  for (let at = 0; at + 1 < words.length; at += 2) {
    const [was, is, before, after, status] = words[at].slice(1).split(' ');
    entries.push({ status: status[0], path: words[at + 1], before, after, read: status[0] === 'M' && was === is && readsByMeaning(words[at + 1]) });
  }
  const texts = textsOf([...new Set(entries.filter(({ read }) => read).flatMap(({ before, after }) => [before, after]))], cwd);
  // The gate's code on either side: a module it gained or lost is its code too.
  const code = new Set(['from', 'to'].flatMap((side) => gateCode((path) => git(['show', `${side === 'from' ? from : to}:${path}`], cwd))));
  const changes = [];
  for (const { status, path, before: was, after: is, read } of entries) {
    let version = false;
    if (status === 'M' && (path === 'package.json' || path === 'package-lock.json')) {
      const before = git(['show', `${from}:${path}`], cwd);
      const after = git(['show', `${to}:${path}`], cwd);
      version = before !== null && after !== null && versionOnly(before, after, path);
    }
    const effect = !read || !texts.get(was) || !texts.get(is) || effectOf(path, texts.get(was), texts.get(is), { parsers }).effect;
    changes.push({ status, path, version, gate: code.has(path), effect });
  }
  return changes;
}

// What the selection needs of the tree and of the record's reaches: what changed from each commit a
// pass was earned on to `head`, told with `parsers`, and each reach a pass has, by its hash.
export function reachInputs({ history, files, cwd, head, store, parsers }) {
  const changes = {};
  const reaches = {};
  for (const file of files) {
    const pass = history.files[file]?.pass;
    if (!pass) continue;
    if (!(pass.commit in changes)) changes[pass.commit] = changesBetween(cwd, pass.commit, head, { parsers });
    if (pass.reach && !(pass.reach in reaches)) reaches[pass.reach] = store.load(pass.reach);
  }
  return { changes, reaches };
}
