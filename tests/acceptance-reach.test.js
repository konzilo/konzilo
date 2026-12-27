// What a test's site is given where the gate records what an acceptance file's run reaches
// (acceptance/lib/reach.js, ADR 0103): every service of an image the core builds loads the recorder
// first, by a Compose file of the harness's own, which the site's `COMPOSE_FILE` names after the
// site's own files, those a test names itself included, whenever it names them.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

import { givenOf, keptRecords, namingReach, reachOverride } from '../acceptance/lib/reach.js';
import { namingFiles } from '../acceptance/lib/start-steps.js';
import { historyOf, outcomeOf, selectFiles, summaryOf } from '../scripts/gate-passes.js';
import { collectReach, reachFrom, reachStore, recordsIn } from '../scripts/gate-reach.js';

test("the core's own services, and those that run its images, load the recorder, each writing in a folder of its own", () => {
  const config = { services: {
    builder: { build: { context: '/clone' }, image: 'konzilo-builder:x', environment: { NODE_OPTIONS: '--max-old-space-size=512' } },
    forgejo: { image: 'forgejo' },
    editors: { build: { context: '/clone' }, image: 'konzilo-service:x' },
    preview: { build: { context: '/clone' }, image: 'konzilo-builder:x', volumes: [{ type: 'bind', source: '/clone', target: '/clone', read_only: true }] },
    settings: { image: 'konzilo-builder:x' },
  } };
  const { services } = reachOverride(config, { root: '/clone', folder: '/records' });
  assert.deepEqual(Object.keys(services).sort(), ['builder', 'editors', 'preview', 'settings']);
  assert.equal(services.builder.environment.NODE_OPTIONS, '--max-old-space-size=512 --import=file:///konzilo-reach/reach-recorder.mjs');
  assert.equal(services.editors.environment.KONZILO_REACH_ROOTS, '/konzilo:/clone');
  // No two containers share a folder to write in.
  assert.deepEqual(services.editors.volumes, ['/clone/scripts/reach-recorder.js:/konzilo-reach/reach-recorder.mjs:ro', '/records/editors:/konzilo-reach/out']);
  assert.deepEqual(services.settings.volumes, ['/clone/scripts/reach-recorder.js:/konzilo-reach/reach-recorder.mjs:ro', '/records/settings:/konzilo-reach/out']);
  // A service that holds the core at its own path loads the recorder from there.
  assert.equal(services.preview.environment.NODE_OPTIONS, '--import=file:///clone/scripts/reach-recorder.js');
  assert.deepEqual(services.preview.volumes, ['/records/preview:/konzilo-reach/out']);
});

test("what a site's services are given of the core, by a mount, a secret or a build, is reached throughout, but the core at its own path, whose Node records itself", () => {
  const bind = (source, target) => ({ type: 'bind', source, target });
  const of = (service, more = {}) => givenOf({ services: { a: service }, ...more }, { root: '/clone' });
  assert.deepEqual(of({ volumes: [bind('/clone/tests/fixtures', '/f'), bind('/sites/x', '/site'), { type: 'volume', source: 'v', target: '/v' }, bind('/clone', '/clone')] }), ['t tests/fixtures']);
  assert.deepEqual(of({ volumes: [bind('/clone', '/core')] }), ['t .']);
  assert.deepEqual(of({}, { secrets: { s: { file: '/clone/tests/secret' }, o: { file: '/sites/x/s' }, e: { external: true } }, configs: { c: { file: '/clone/docs/a' } } }), ['t docs/a', 't tests/secret']);
  assert.deepEqual(of({ build: { context: '/clone', dockerfile: 'compose/web/Dockerfile' } }), []);
  for (const build of [{ context: '/clone', dockerfile: 'server/browsers/Dockerfile' }, { context: '/clone/tests' }, { context: '/sites/x', dockerfile: '/clone/compose/web/Dockerfile' }]) assert.match(of({ build })[0], /^u the image of a/, JSON.stringify(build));
  assert.deepEqual(of({ build: { context: '/sites/x' } }), []);
  assert.deepEqual(givenOf(null, { root: '/clone' }), []);
});

// The data sources' container as Compose reads it from the site's files: a work folder and a
// hand-in of its own, the site's folder, and the core at its own path, read-only.
const SOURCES = {
  build: { context: '/clone' },
  image: 'konzilo-builder:x',
  environment: { KONZILO_SOURCE_PRIVATE_HOSTS: '' },
  volumes: [
    { type: 'volume', source: 'sources-work', target: '/work' },
    { type: 'volume', source: 'sources-control', target: '/sources-control' },
    { type: 'bind', source: '/sites/x', target: '/site', read_only: true },
    { type: 'bind', source: '/clone', target: '/clone', read_only: true },
  ],
};
const sourcesSite = (sources = SOURCES) => ({ name: 'x', services: { sources }, volumes: { 'sources-work': { name: 'x_sources-work' }, 'sources-control': { name: 'x_sources-control' } } });

test("the sources' container records in its own work folder, its mounts, network and user as the product makes them, and keeps its records there", () => {
  const { services, kept, untouched } = reachOverride(sourcesSite(), { root: '/clone', folder: '/records' });
  // Its environment alone: the recorder from the core it holds, and a folder in its own volume.
  assert.deepEqual(services.sources, { environment: { NODE_OPTIONS: '--import=file:///clone/scripts/reach-recorder.js', KONZILO_REACH: '/work/konzilo-reach', KONZILO_REACH_ROOTS: '/konzilo:/clone' } });
  assert.deepEqual(kept, [{ project: 'x', service: 'sources', folder: '/work/konzilo-reach', volume: 'x_sources-work' }]);
  assert.deepEqual(untouched, []);
});

// The data sources' service as Compose reads it from the core's Compose file, for a site at
// /sites/x of the core at /clone: its variables given, and its mounts in Compose's long form.
const composedSources = () => {
  const text = readFileSync(new URL('../compose/compose.yaml', import.meta.url), 'utf8').replaceAll('${KONZILO_CORE}', '/clone').replaceAll('${KONZILO_SITE_DIR:-.}', '/sites/x');
  const { services, volumes } = parse(text, { merge: true });
  const mounts = services.sources.volumes.map((mount) => {
    const [source, target, mode] = mount.split(':');
    return source.startsWith('/') ? { type: 'bind', source, target, read_only: mode === 'ro' } : { type: 'volume', source, target };
  });
  return { name: 'x', services: { sources: { ...services.sources, volumes: mounts } }, volumes: Object.fromEntries(Object.keys(volumes).map((key) => [key, { name: `x_${key}` }])) };
};

test("the core's Compose file gives the sources' container what its record needs: the core at its own path, and a work folder in a volume of its own", () => {
  const { kept, untouched } = reachOverride(composedSources(), { root: '/clone', folder: '/records' });
  assert.deepEqual(untouched, [], "sources no longer holds the core at its own path or its work volume: its reach needs the recorder from elsewhere, such as its image (ADR 0103), or every file that starts a site runs at every gate");
  assert.deepEqual(kept, [{ project: 'x', service: 'sources', folder: '/work/konzilo-reach', volume: 'x_sources-work' }]);
});

test("a sources' container that holds neither the core at its own path nor a work folder of its own is left as it is, and the run's reach says so", () => {
  for (const volumes of [SOURCES.volumes.slice(0, 3), SOURCES.volumes.slice(1)]) {
    const { services, kept, untouched } = reachOverride(sourcesSite({ ...SOURCES, volumes }), { root: '/clone', folder: '/records' });
    assert.equal(services.sources, undefined);
    assert.deepEqual(kept, []);
    assert.deepEqual(untouched, ['sources']);
  }
});

// Docker as the harness asks it of the site in `directory`: the data sources' containers, by
// `containers`, the volumes there are, by `volumes`, and what `docker cp` copies out of one, by
// `records`, each a record's name and its text, or the error it gives. Each call is kept in `calls`.
const dockerOf = ({ containers = ['c0ffee'], volumes = ['x_sources-work'], records = { 'c0ffee-7-a1.reach': '# ["node","/konzilo/bin/konzilo-sources.js"]\nf bin/konzilo-sources.js\nf src/sources/run.js\n' } } = {}) => {
  const calls = [];
  const docker = (args, options = {}) => {
    calls.push({ args, cwd: options.cwd });
    if (args[0] === 'compose' && args.includes('ps')) return { status: 0, stdout: containers.map((id) => `${id}\n`).join(''), stderr: '' };
    if (args[0] === 'volume') return volumes.includes(args.at(-1)) ? { status: 0, stdout: '[]', stderr: '' } : { status: 1, stdout: '', stderr: `Error response from daemon: get ${args.at(-1)}: no such volume` };
    if (args[0] === 'cp') {
      if (typeof records === 'string') return { status: 1, stdout: '', stderr: records };
      for (const [name, text] of Object.entries(records)) writeFileSync(join(args[2], name), text);
      return { status: 0, stdout: '', stderr: '' };
    }
    return { status: 1, stdout: '', stderr: `unexpected: docker ${args.join(' ')}` };
  };
  return { docker, calls };
};
const SOURCES_KEPT = { project: 'x', service: 'sources', folder: '/work/konzilo-reach', volume: 'x_sources-work' };

test("what the sources' container keeps is read out of it, running or stopped, into the run's folder, and the run's reach is all its image holds until it is", () => {
  const reach = mkdtempSync(join(tmpdir(), `konzilo-acceptance-reach-${process.pid}-`));
  try {
    // The test's own process, on this machine.
    writeFileSync(join(reach, `${hostname()}-1-a.reach`), '# ["node","acceptance/sources.test.js"]\nf acceptance/sources.test.js\n');
    const env = { PATH: '/bin' };
    const { docker, calls } = dockerOf();
    const kept = keptRecords({ reach, directory: '/sites/x', env, docker });
    kept.keep([SOURCES_KEPT]);
    assert.deepEqual(reachFrom(recordsIn(reach).lines).unrecorded, ["the records the container sources of x keeps were not read before the site went"]);
    kept.read();
    assert.deepEqual(calls.map(({ args }) => args.join(' ')), ['compose --project-directory /sites/x ps --all --quiet sources', `cp c0ffee:/work/konzilo-reach/. ${join(reach, 'sources')}`]);
    assert.equal(calls[0].cwd, '/sites/x');
    // The site's removal, which takes its volumes, may follow (scripts/reach-recorder.js).
    assert.equal(env.KONZILO_REACH_READ, '1');
    const records = recordsIn(reach);
    assert.equal(records.containers, 1);
    assert.deepEqual(reachFrom(records.lines, records), { files: ['acceptance/sources.test.js', 'bin/konzilo-sources.js', 'src/sources/run.js'], lists: [], trees: [], unmeasured: [], unrecorded: [] });
  } finally {
    rmSync(reach, { recursive: true, force: true });
  }
});

test("what the sources' container keeps and cannot be read leaves the run to reach all its image holds, saying why; one that never ran keeps nothing", () => {
  const unrecordedWith = (given) => {
    const reach = mkdtempSync(join(tmpdir(), `konzilo-acceptance-reach-${process.pid}-`));
    try {
      const kept = keptRecords({ reach, directory: '/sites/x', env: {}, docker: dockerOf(given).docker });
      kept.keep([SOURCES_KEPT]);
      kept.read();
      return reachFrom(recordsIn(reach).lines).unrecorded;
    } finally {
      rmSync(reach, { recursive: true, force: true });
    }
  };
  assert.deepEqual(unrecordedWith({ records: 'Error response from daemon: Could not find the file /work/konzilo-reach in container c0ffee' }), ['the records the container sources of x keeps could not be read: Error response from daemon: Could not find the file /work/konzilo-reach in container c0ffee']);
  // Read once: a second removal, the site gone, takes nothing back.
  const reach = mkdtempSync(join(tmpdir(), `konzilo-acceptance-reach-${process.pid}-`));
  try {
    const { docker, calls } = dockerOf({ records: 'Error response from daemon: No such container: c0ffee' });
    const kept = keptRecords({ reach, directory: '/sites/x', env: {}, docker });
    kept.keep([SOURCES_KEPT]);
    kept.read();
    kept.read();
    assert.equal(calls.length, 2);
    assert.equal(reachFrom(recordsIn(reach).lines).unrecorded.length, 1);
  } finally {
    rmSync(reach, { recursive: true, force: true });
  }
  assert.deepEqual(unrecordedWith({ containers: [] }), ['the records the container sources of x keeps could not be read: its container is gone, and its volume x_sources-work is not']);
  // No container made and no volume: the site never started it, and nothing ran there.
  assert.deepEqual(unrecordedWith({ containers: [], volumes: [] }), []);
});

// A removal of the site's volumes while the site stays, as a restore makes it: what the sources'
// container keeps is read out of it first, the container stopped so that it records nothing the
// read misses, and what the container the site starts afterwards keeps is read again as the site
// goes. Docker here answers as dockerOf() does, each copy writing the records of the container
// it copies from, `copies` in turn: a record's name and text, or the error it gives.
const removalDocker = ({ copies, stops = true } = {}) => {
  const { docker: plain, calls } = dockerOf();
  const docker = (args, options = {}) => {
    if (args.includes('stop')) {
      calls.push({ args, cwd: options.cwd });
      return stops ? { status: 0, stdout: '', stderr: '' } : { status: 1, stdout: '', stderr: 'Error response from daemon: cannot stop container' };
    }
    if (args[0] === 'cp') {
      calls.push({ args, cwd: options.cwd });
      const copy = copies.shift();
      if (typeof copy === 'string') return { status: 1, stdout: '', stderr: copy };
      writeFileSync(join(args[2], copy[0]), copy[1]);
      return { status: 0, stdout: '', stderr: '' };
    }
    return plain(args, options);
  };
  return { docker, calls };
};

test("what the sources' container keeps is read before a removal of its volume, the container stopped first, and read again from the one the site starts after", () => {
  const reach = mkdtempSync(join(tmpdir(), `konzilo-acceptance-reach-${process.pid}-`));
  try {
    const env = {};
    const { docker, calls } = removalDocker({ copies: [['c0ffee-7-a1.reach', '# ["node","/konzilo/bin/konzilo-sources.js"]\nf src/sources/run.js\n'], ['beef-9-b2.reach', '# ["node","/konzilo/bin/konzilo-sources.js"]\nf src/sources/fetch.js\n']] });
    const kept = keptRecords({ reach, directory: '/sites/x', env, docker });
    kept.keep([SOURCES_KEPT]);
    const during = kept.around(() => ({ read: env.KONZILO_REACH_READ, unrecorded: reachFrom(recordsIn(reach).lines).unrecorded }));
    assert.deepEqual(during, { read: '1', unrecorded: [] }, 'the removal comes once the records are read');
    assert.deepEqual(calls.map(({ args }) => args.join(' ')), ['compose --project-directory /sites/x stop sources', 'compose --project-directory /sites/x ps --all --quiet sources', `cp c0ffee:/work/konzilo-reach/. ${join(reach, 'sources')}`]);
    assert.equal(env.KONZILO_REACH_READ, undefined, 'and a later removal is the recorder\'s to mark again');
    assert.deepEqual(reachFrom(recordsIn(reach).lines).unrecorded, ['the records the container sources of x keeps were not read before the site went']);
    // The site goes, with what the container it started afterwards keeps.
    kept.read();
    assert.equal(calls.length, 5);
    const records = recordsIn(reach);
    assert.deepEqual(reachFrom(records.lines, records), { files: ['src/sources/fetch.js', 'src/sources/run.js'], lists: [], trees: [], unmeasured: [], unrecorded: [] });
  } finally {
    rmSync(reach, { recursive: true, force: true });
  }
});

test("a read before a removal that fails, or a container that cannot be stopped, leaves the run to reach all its image holds, however the site's last read goes", () => {
  const unrecordedWith = (given) => {
    const reach = mkdtempSync(join(tmpdir(), `konzilo-acceptance-reach-${process.pid}-`));
    try {
      const env = {};
      const { docker, calls } = removalDocker(given);
      const kept = keptRecords({ reach, directory: '/sites/x', env, docker });
      kept.keep([SOURCES_KEPT]);
      const read = kept.around(() => env.KONZILO_REACH_READ);
      kept.read();
      return { read, copies: calls.filter(({ args }) => args[0] === 'cp').length, unrecorded: reachFrom(recordsIn(reach).lines).unrecorded };
    } finally {
      rmSync(reach, { recursive: true, force: true });
    }
  };
  const record = ['beef-9-b2.reach', '# ["node","/konzilo/bin/konzilo-sources.js"]\nf src/sources/fetch.js\n'];
  assert.deepEqual(unrecordedWith({ copies: ['Error response from daemon: Could not find the file /work/konzilo-reach in container c0ffee', record] }), { read: '1', copies: 2, unrecorded: ['the records the container sources of x keeps could not be read: Error response from daemon: Could not find the file /work/konzilo-reach in container c0ffee'] });
  // Not read before, so that the removal is marked by the recorder's own line.
  assert.deepEqual(unrecordedWith({ copies: [record], stops: false }), { read: undefined, copies: 1, unrecorded: [] });
});

// A file that starts a site, as a gate records its run: the test's own process on this machine,
// the builder in its container, writing in a folder of the run's, and the data sources' container,
// whose records are read out of it as the site goes.
test("a file that starts a site keeps its pass across a change to a module none of its run reached, and runs at a change to one the sources' container loaded", () => {
  const FILE = 'acceptance/live-link.test.js';
  const clone = fileURLToPath(new URL('../', import.meta.url));
  const work = mkdtempSync(join(tmpdir(), `konzilo-acceptance-reach-${process.pid}-`));
  const folder = join(work, 'reach');
  const store = reachStore(join(work, 'gate-reach'));
  try {
    mkdirSync(join(folder, 'builder'), { recursive: true });
    writeFileSync(join(folder, `${hostname()}-1-a.reach`), `# ["node","${FILE}"]\nf ${FILE}\nf acceptance/lib/site.js\nx bin/konzilo.js\n`);
    writeFileSync(join(folder, 'builder', 'b0b0-7-a.reach'), '# ["node","/konzilo/bin/konzilo-builder.js"]\nf bin/konzilo-builder.js\nf src/astro/tables.js\n');
    const env = {};
    const kept = keptRecords({ reach: folder, directory: '/sites/x', env, docker: dockerOf().docker });
    kept.keep([SOURCES_KEPT]);
    kept.read();
    const { reach, unmeasured, unrecorded } = collectReach({ folder, clone, store });
    assert.deepEqual([unmeasured, unrecorded], [[], []]);
    assert.ok(reach, 'a complete reach');

    const parts = { shared: 'tree-1', resolved: 'r', images: 'images-1', packages: 'p', node: 'n', docker: 'd', browsers: 'b', system: 's' };
    const first = [
      { kind: 'gate', gate: 'g1', at: '2026-12-20T08:00:00Z', commit: 'aaaaaaaa1111', mode: 'gate', identity: parts, own: { [FILE]: 'f-1' } },
      { kind: 'file', gate: 'g1', at: '2026-12-20T08:02:00Z', file: FILE, result: 'passed', ms: 120_000, tests: { tests: 3, passed: 3, failed: 0, cancelled: 0, skipped: 0 }, reach, unmeasured, reachMs: 400 },
      { kind: 'end', gate: 'g1', at: '2026-12-20T08:03:00Z', outcome: 'passed' },
    ];
    // A change to the product changes the tree and the images' digests, which the reach stands in for.
    const current = { parts: { ...parts, shared: 'tree-2', images: 'images-2' }, own: { [FILE]: 'f-1' } };
    const select = (path) => selectFiles({ files: [FILE], history: historyOf(first), current, line: 'passed', changes: { aaaaaaaa1111: [{ status: 'M', path, version: false }] }, reaches: { [reach]: store.load(reach) } });

    const [ran] = select('src/sources/run.js');
    assert.deepEqual([ran.run, ran.why], [true, 'reached: src/sources/run.js']);
    const [keptPass] = select('src/datasets/table.js');
    assert.deepEqual([keptPass.run, keptPass.why, keptPass.from.gate], [false, 'nothing it reached has changed', 'g1']);

    // The gate that keeps it says so, as the gate writes its record from the selection.
    const second = [
      { kind: 'gate', gate: 'g2', at: '2026-12-20T09:00:00Z', commit: 'bbbbbbbb2222', mode: 'gate', identity: current.parts, own: current.own },
      { kind: 'select', gate: 'g2', at: '2026-12-20T09:00:01Z', identity: current.parts, own: current.own, selected: [keptPass] },
      { kind: 'file', gate: 'g2', at: '2026-12-20T09:00:02Z', file: FILE, result: 'kept', from: keptPass.from },
      { kind: 'end', gate: 'g2', at: '2026-12-20T09:01:00Z', outcome: 'passed' },
    ];
    const history = historyOf([...first, ...second]);
    const lines = summaryOf({ history, id: 'g2', outcome: outcomeOf(history, 'g2'), ms: 60_000 });
    assert.ok(lines.some((line) => line.startsWith(`  ${FILE}: kept from g1`)), lines.join('\n'));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("the site's COMPOSE_FILE names the reach's file last, after the site's own, an override written later, and files a test names", () => {
  const directory = mkdtempSync(join(tmpdir(), `konzilo-acceptance-reach-${process.pid}-`));
  try {
    writeFileSync(join(directory, 'compose.yaml'), 'services: {}\n');
    const file = join(directory, 'konzilo-reach.json');
    const env = namingReach({ PATH: '/bin' }, { directory, file });
    assert.equal(env.COMPOSE_FILE, `compose.yaml:${file}`);
    writeFileSync(join(directory, 'compose.override.yaml'), 'services: {}\n');
    assert.equal(env.COMPOSE_FILE, `compose.yaml:compose.override.yaml:${file}`);
    // Every way a test or the harness names files of its own keeps the reach's after them.
    Object.assign(env, { COMPOSE_FILE: 'compose.yaml:compose.backup.yaml' });
    assert.equal(env.COMPOSE_FILE, `compose.yaml:compose.backup.yaml:${file}`);
    env.COMPOSE_FILE = `${directory}/compose.yaml:/lib/own.yaml`;
    assert.equal(env.COMPOSE_FILE, `${directory}/compose.yaml:/lib/own.yaml:${file}`);
    assert.equal({ ...env }.COMPOSE_FILE, env.COMPOSE_FILE);
    env.COMPOSE_FILE = `compose.yaml:${file}`;
    assert.equal(env.COMPOSE_FILE, `compose.yaml:${file}`, 'named once');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("COMPOSE_FILE named only in an env file COMPOSE_ENV_FILES names keeps its files, the last file's word winning, before the reach's", () => {
  const directory = mkdtempSync(join(tmpdir(), `konzilo-acceptance-reach-${process.pid}-`));
  try {
    writeFileSync(join(directory, 'compose.yaml'), 'services: {}\n');
    writeFileSync(join(directory, '.env'), 'KONZILO_SITE=x\nCOMPOSE_FILE=compose.yaml:first.yaml\n');
    writeFileSync(join(directory, 'server.env'), "COMPOSE_PROFILES=\nCOMPOSE_FILE='compose.yaml:/core/compose/server.yaml:own-server.yaml'\n");
    const file = join(directory, 'konzilo-reach.json');
    const env = namingReach({ PATH: '/bin' }, { directory, file });
    // With no COMPOSE_ENV_FILES, Compose reads the folder's .env.
    assert.equal(env.COMPOSE_FILE, `compose.yaml:first.yaml:${file}`);
    env.COMPOSE_ENV_FILES = '.env,server.env';
    assert.equal(env.COMPOSE_FILE, `compose.yaml:/core/compose/server.yaml:own-server.yaml:${file}`);
    // A copy of the environment, as a test hands a command, keeps them.
    assert.equal({ ...env }.COMPOSE_FILE, `compose.yaml:/core/compose/server.yaml:own-server.yaml:${file}`);
    // The shell's own goes before any env file's, as in Compose.
    env.COMPOSE_FILE = 'compose.yaml';
    assert.equal(env.COMPOSE_FILE, `compose.yaml:${file}`);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("the site's Compose files, set again before each command, keep the reach's file last, and what Compose finds as each command runs, an override written later among it", () => {
  const directory = mkdtempSync(join(tmpdir(), `konzilo-acceptance-reach-${process.pid}-`));
  const read = (file) => {
    try {
      return readFileSync(join(directory, file), 'utf8');
    } catch {
      return '';
    }
  };
  const exists = (file) => existsSync(join(directory, file));
  try {
    writeFileSync(join(directory, 'compose.yaml'), 'services: {}\n');
    writeFileSync(join(directory, 'server.env'), 'COMPOSE_FILE=compose.yaml:/core/compose/server.yaml:own-server.yaml\n');
    const file = join(directory, 'konzilo-reach.json');
    // As siteIn makes them: the reach's file first, then the site's, set again before each command,
    // which leaves the reach's to find the site's files.
    const env = namingReach({ PATH: '/bin' }, { directory, file });
    const again = namingFiles(env, { directory, read, exists });
    again();
    assert.equal(env.COMPOSE_FILE, `compose.yaml:${file}`);
    writeFileSync(join(directory, 'compose.override.yaml'), 'services: {}\n');
    again();
    assert.equal(env.COMPOSE_FILE, `compose.yaml:compose.override.yaml:${file}`, 'an override written after the site is made');
    env.COMPOSE_ENV_FILES = '.env,server.env';
    again();
    assert.equal(env.COMPOSE_FILE, `compose.yaml:/core/compose/server.yaml:own-server.yaml:${file}`, "a server's settings named after the site is made");
    env.COMPOSE_FILE = 'compose.yaml:compose.backup.yaml';
    again();
    assert.equal(env.COMPOSE_FILE, `compose.yaml:compose.backup.yaml:${file}`, "a test's own");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("the reach's file is told the site's files each time they are read, so that it follows an overlay named later", () => {
  const directory = mkdtempSync(join(tmpdir(), `konzilo-acceptance-reach-${process.pid}-`));
  try {
    writeFileSync(join(directory, 'compose.yaml'), 'services: {}\n');
    writeFileSync(join(directory, 'server.env'), 'COMPOSE_FILE=compose.yaml:/core/compose/server.yaml\n');
    const told = [];
    const env = namingReach({ PATH: '/bin' }, { directory, file: '/x/konzilo-reach.json', made: (files) => told.push(files.join(':')) });
    void env.COMPOSE_FILE;
    env.COMPOSE_ENV_FILES = '.env,server.env';
    void env.COMPOSE_FILE;
    assert.deepEqual(told, ['compose.yaml', 'compose.yaml:/core/compose/server.yaml']);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
