// The folders and ports another arrangement provides where the core's code fixes them
// (src/arrangement-fixed.js, ADR 0002): the Compose guide names each, with who writes and who reads
// it, so that one added to the code cannot go unsaid, as the settings beside them cannot.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

import { ARRANGEMENT } from '../src/arrangement.js';
import { FIXED_FOLDERS, FIXED_PORTS } from '../src/arrangement-fixed.js';

const read = (path) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8');

const HEADING = '\n## What another arrangement sets\n';
const section = () => {
  const readme = read('compose/README.md');
  const start = readme.indexOf(HEADING);
  assert.ok(start >= 0, 'a section What another arrangement sets');
  const end = readme.indexOf('\n## ', start + 1);
  return readme.slice(start, end < 0 ? undefined : end);
};

// The programs a cell names, each by its name in compose.yaml, in a code span: a word in lower case,
// which no folder, setting or option is.
const programsIn = (cell) => [...cell.matchAll(/`([a-z][a-z-]*)`/g)].map(([, name]) => name).sort();

// Each line of a table in the section whose first cell matches `first`, by that cell, its cells after.
const linesOf = (text, first) => new Map([...text.matchAll(new RegExp(`^\\| ${first} \\| (.*) \\|$`, 'gm'))].map(([, key, rest]) => [key, rest.split(' | ')]));

// What `lines` lacks of `listed`, and what it has that `listed` lacks, each named.
const sameKeys = (lines, listed, what) => {
  const lacking = listed.filter((key) => !lines.has(String(key)));
  const unlisted = [...lines.keys()].filter((key) => !listed.map(String).includes(key));
  assert.deepEqual(
    [...lacking.map((key) => `the section has no line for the ${what} ${key}`), ...unlisted.map((key) => `the section has a line for the ${what} ${key}, which src/arrangement-fixed.js lacks`)],
    [],
  );
};

test('names in the guide each fixed folder another arrangement provides, with who writes and who reads it', () => {
  const lines = linesOf(section(), '`(/[^`]+)`');
  sameKeys(lines, FIXED_FOLDERS.map(({ folder }) => folder), 'folder');
  for (const { folder, writes, reads } of FIXED_FOLDERS) {
    const [writtenBy, readBy] = lines.get(folder);
    assert.deepEqual(programsIn(writtenBy), [...writes].sort(), `who writes ${folder}`);
    assert.deepEqual(programsIn(readBy), [...reads].sort(), `who reads ${folder}`);
  }
});

test('names in the guide each fixed port a program listens on, with the program and where it listens', () => {
  const lines = linesOf(section(), '(\\d+)');
  sameKeys(lines, FIXED_PORTS.map(({ port }) => port), 'port');
  for (const { port, program, loopback } of FIXED_PORTS) {
    const [by, on] = lines.get(String(port));
    assert.deepEqual(programsIn(by), [program], `who listens on ${port}`);
    assert.match(on, loopback ? /^The loopback alone\b/ : /^Every address\b/, `where ${port} listens`);
  }
});

// compose.yaml, which every site runs, its anchors merged; the server overlay adds no folder that
// the site's programs share, only the check of its own settings and the files it names.
const services = () => parse(read('compose/compose.yaml'), { merge: true }).services;

// The services that run the core's code, from its images; Typesense's runs the vendor's program.
const runsTheCore = (service) => /^konzilo-(web|builder|service|backup):/.test(service.image ?? '');

// Each mount of a service: what it mounts, where, and whether read-only.
const mountsOf = (service) => (service.volumes ?? []).map((volume) => {
  if (typeof volume === 'object') return { source: volume.source, target: volume.target, readOnly: volume.read_only === true };
  const [, source, target, mode] = /^(.*):(\/[^:]*|\$\{KONZILO_CORE\})(?::(ro|rw))?$/.exec(volume);
  return { source, target, readOnly: mode === 'ro' };
});

// Where `program` takes a fixed folder: at its own path, or as `at` says, a setting's folder by the
// setting's default, which is where Compose puts it.
const pathOf = (entry, program) => {
  const at = entry.at?.[program];
  return at === undefined ? entry.folder : ARRANGEMENT[at] ?? at;
};

// A program's own folder, which a setting names, and the core's checkout, which the builder, the
// preview and `sources` read at the checkout's own path where a site pins the core by it.
const FOLDER_SETTINGS = Object.entries(ARRANGEMENT).filter(([name]) => name.startsWith('KONZILO_FOLDER_')).map(([, folder]) => folder);
const CHECKOUT = '${KONZILO_CORE}';

test('lists each folder compose.yaml mounts in a program of the core\'s, but a program\'s own, as written or only read', () => {
  const problems = [];
  const own = new Map();
  for (const [name, service] of Object.entries(services()).filter(([, one]) => runsTheCore(one))) {
    for (const { source, target, readOnly } of mountsOf(service)) {
      const entry = FIXED_FOLDERS.find((one) => pathOf(one, name) === target);
      if (entry === undefined) {
        if (target === CHECKOUT) continue;
        if (FOLDER_SETTINGS.includes(target)) own.set(source, [...(own.get(source) ?? []), name]);
        else problems.push(`${name} mounts ${target}, which src/arrangement-fixed.js lacks`);
      } else if (!(readOnly ? entry.reads : entry.writes).includes(name)) {
        problems.push(`${name} mounts ${target} ${readOnly ? 'read-only' : 'to write'}, which src/arrangement-fixed.js does not say of ${entry.folder}`);
      }
    }
  }
  for (const [source, names] of own) if (names.length > 1) problems.push(`${names.join(' and ')} share ${source} at a setting's folder, which is each program's own`);
  assert.deepEqual(problems, []);
});

test('mounts each fixed folder in the programs the list names, as one volume for all of them', () => {
  const problems = [];
  const all = services();
  const folderOf = new Map();
  for (const entry of FIXED_FOLDERS) {
    const sources = new Set();
    for (const name of [...entry.writes, ...entry.reads]) {
      const service = all[name];
      if (service === undefined) {
        problems.push(`${entry.folder} names ${name}, which compose.yaml runs no service as`);
      } else if (entry.folder === '/run/secrets') {
        // Compose mounts a service's secrets there.
        if (!(service.secrets?.length > 0)) problems.push(`${name} has no secret in /run/secrets`);
      } else {
        const mount = mountsOf(service).find(({ target }) => target === pathOf(entry, name));
        if (mount === undefined) problems.push(`${name} mounts nothing at ${pathOf(entry, name)}, which src/arrangement-fixed.js gives ${entry.folder}`);
        else if (mount.readOnly !== entry.reads.includes(name)) problems.push(`${name} mounts ${pathOf(entry, name)} ${mount.readOnly ? 'read-only' : 'to write'}, which src/arrangement-fixed.js does not say`);
        else sources.add(mount.source);
      }
    }
    if (sources.size > 1) problems.push(`${entry.folder} is ${[...sources].join(' and ')}, which are not one`);
    for (const source of sources) {
      if (folderOf.has(source)) problems.push(`${source} is both ${folderOf.get(source)} and ${entry.folder}`);
      folderOf.set(source, entry.folder);
    }
  }
  assert.deepEqual(problems, []);
});

// Every JavaScript file of the core's programs, below bin/ and src/.
const codeFiles = (folder) => readdirSync(fileURLToPath(new URL(`../${folder}`, import.meta.url)), { recursive: true }).filter((path) => path.endsWith('.js')).map((path) => `${folder}/${path}`);

// A port is fixed in the code as a constant named for it, such as `const PORT = 4100`, and in the
// Caddyfile as a site of the web server's own, such as `http://127.0.0.1:2081`, on the loopback, or
// `http://:2082`, on every address.
test('lists each port the code listens on, and none it does not', () => {
  const inCode = new Map();
  for (const path of [...codeFiles('bin'), ...codeFiles('src')]) {
    for (const [, port] of read(path).matchAll(/\b(?:[A-Z]+_)*PORT = (\d+);/g)) inCode.set(Number(port), path);
  }
  for (const [, port] of read('compose/web/Caddyfile').matchAll(/^\s*http:\/\/(?:127\.0\.0\.1)?:(\d+) \{$/gm)) inCode.set(Number(port), 'compose/web/Caddyfile');
  const listed = FIXED_PORTS.map(({ port }) => port);
  assert.deepEqual(
    [
      ...[...inCode].filter(([port]) => !listed.includes(port)).map(([port, path]) => `${path} listens on ${port}, which src/arrangement-fixed.js lacks`),
      ...listed.filter((port) => !inCode.has(port)).map((port) => `src/arrangement-fixed.js lists ${port}, on which no code listens`),
      ...FIXED_PORTS.filter(({ port, program }) => (inCode.get(port) === 'compose/web/Caddyfile') !== (program === 'web')).map(({ port }) => `${port} is the web server's, its Caddyfile's, and no other's`),
    ],
    [],
  );
});

// The guide names what Compose mounts each folder from, the volume where it is one, so that the
// folder leads to what that volume holds.
test('names in the guide the volume Compose mounts each fixed folder from', () => {
  const lines = linesOf(section(), '`(/[^`]+)`');
  const all = services();
  const problems = [];
  for (const entry of FIXED_FOLDERS) {
    const sources = [...entry.writes, ...entry.reads].map((name) => mountsOf(all[name] ?? {}).find(({ target }) => target === pathOf(entry, name))?.source);
    const volume = sources.find((source) => /^[a-z-]+$/.test(source ?? ''));
    const said = /^`([a-z-]+)`$/.exec(lines.get(entry.folder)?.[3] ?? '')?.[1];
    if (said !== volume) problems.push(`${entry.folder} is mounted from ${volume ?? 'no volume'}, and the guide says ${said ?? 'no volume'}`);
  }
  assert.deepEqual(problems, []);
});
