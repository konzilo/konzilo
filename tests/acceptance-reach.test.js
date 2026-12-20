// What a test's site is given where the gate records what an acceptance file's run reaches
// (acceptance/lib/reach.js, ADR 0103): every service of an image the core builds loads the recorder
// first, by a Compose file of the harness's own, which the site's `COMPOSE_FILE` names after the
// site's own files, those a test names itself included, whenever it names them.

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { namingReach, reachOverride } from '../acceptance/lib/reach.js';
import { FREE, profiling } from '../acceptance/lib/start-steps.js';

test("the core's own services, and those that run its images, load the recorder, each writing in a folder of its own, and the sources' container is left as it is", () => {
  const config = { services: {
    builder: { build: { context: '/clone' }, image: 'konzilo-builder:x', environment: { NODE_OPTIONS: '--max-old-space-size=512' } },
    forgejo: { image: 'forgejo' },
    editors: { build: { context: '/clone' }, image: 'konzilo-service:x' },
    preview: { build: { context: '/clone' }, image: 'konzilo-builder:x', volumes: [{ type: 'bind', source: '/clone', target: '/clone', read_only: true }] },
    settings: { image: 'konzilo-builder:x' },
    sources: { build: { context: '/clone' }, image: 'konzilo-builder:x' },
  } };
  const { services, untouched } = reachOverride(config, { root: '/clone', folder: '/records' });
  assert.deepEqual(Object.keys(services).sort(), ['builder', 'editors', 'preview', 'settings']);
  assert.equal(services.builder.environment.NODE_OPTIONS, '--max-old-space-size=512 --import=file:///konzilo-reach/reach-recorder.mjs');
  assert.equal(services.editors.environment.KONZILO_REACH_ROOTS, '/konzilo:/clone');
  // No two containers share a folder to write in.
  assert.deepEqual(services.editors.volumes, ['/clone/scripts/reach-recorder.js:/konzilo-reach/reach-recorder.mjs:ro', '/records/editors:/konzilo-reach/out']);
  assert.deepEqual(services.settings.volumes, ['/clone/scripts/reach-recorder.js:/konzilo-reach/reach-recorder.mjs:ro', '/records/settings:/konzilo-reach/out']);
  // A service that holds the core at its own path loads the recorder from there.
  assert.equal(services.preview.environment.NODE_OPTIONS, '--import=file:///clone/scripts/reach-recorder.js');
  assert.deepEqual(services.preview.volumes, ['/records/preview:/konzilo-reach/out']);
  // The container that runs a site's own modules, which a test holds to its mounts and to no way
  // to the others, records nothing, and the run's reach says so.
  assert.deepEqual(untouched, ['sources']);
});

test("the site's COMPOSE_FILE names the reach's file last, after the site's own, an override written later, and files a test names", () => {
  const directory = mkdtempSync(join(tmpdir(), 'konzilo-acceptance-reach-'));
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
    env.COMPOSE_FILE = `${directory}/compose.yaml:/lib/profile-free.yaml`;
    assert.equal(env.COMPOSE_FILE, `${directory}/compose.yaml:/lib/profile-free.yaml:${file}`);
    assert.equal({ ...env }.COMPOSE_FILE, env.COMPOSE_FILE);
    env.COMPOSE_FILE = `compose.yaml:${file}`;
    assert.equal(env.COMPOSE_FILE, `compose.yaml:${file}`, 'named once');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("COMPOSE_FILE named only in an env file COMPOSE_ENV_FILES names keeps its files, the last file's word winning, before the reach's", () => {
  const directory = mkdtempSync(join(tmpdir(), 'konzilo-acceptance-reach-'));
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

test("a site's profile and the reach's file keep each other's Compose files, and both the files Compose finds as each command runs, an override written later among them", () => {
  const directory = mkdtempSync(join(tmpdir(), 'konzilo-acceptance-reach-'));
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
    // Under the ceilings, as siteIn makes them: the reach's file first, then the profile's, set
    // again before each command, which leaves Compose to find the site's files.
    const ceilings = namingReach({ PATH: '/bin' }, { directory, file });
    const again = profiling(ceilings, { profile: 'ceilings', directory, read, exists });
    again();
    assert.equal(ceilings.COMPOSE_FILE, `compose.yaml:${file}`);
    writeFileSync(join(directory, 'compose.override.yaml'), 'services: {}\n');
    again();
    assert.equal(ceilings.COMPOSE_FILE, `compose.yaml:compose.override.yaml:${file}`, 'an override written after the site is made');
    ceilings.COMPOSE_ENV_FILES = '.env,server.env';
    again();
    assert.equal(ceilings.COMPOSE_FILE, `compose.yaml:/core/compose/server.yaml:own-server.yaml:${file}`, "a server's settings named after the site is made");
    ceilings.COMPOSE_FILE = 'compose.yaml:compose.backup.yaml';
    again();
    assert.equal(ceilings.COMPOSE_FILE, `compose.yaml:compose.backup.yaml:${file}`, "a test's own");

    // Free of the ceilings: the override after the site's files, and the reach's file last.
    rmSync(join(directory, 'compose.override.yaml'));
    const free = namingReach({ PATH: '/bin' }, { directory, file });
    const freed = profiling(free, { profile: 'free', directory, read, exists });
    assert.equal(free.COMPOSE_FILE, `${directory}/compose.yaml:${FREE}:${file}`);
    freed();
    assert.equal(free.COMPOSE_FILE, `${directory}/compose.yaml:${FREE}:${file}`);
    writeFileSync(join(directory, 'compose.override.yaml'), 'services: {}\n');
    freed();
    assert.equal(free.COMPOSE_FILE, `${directory}/compose.yaml:${directory}/compose.override.yaml:${FREE}:${file}`, 'an override written after the site is made');
    free.COMPOSE_ENV_FILES = '.env,server.env';
    freed();
    assert.equal(free.COMPOSE_FILE, `compose.yaml:/core/compose/server.yaml:own-server.yaml:${FREE}:${file}`, "a server's settings named after the site is made");
    free.COMPOSE_FILE = 'compose.yaml:compose.backup.yaml';
    freed();
    assert.equal(free.COMPOSE_FILE, `compose.yaml:compose.backup.yaml:${FREE}:${file}`, "a test's own");
    freed();
    assert.equal(free.COMPOSE_FILE, `compose.yaml:compose.backup.yaml:${FREE}:${file}`);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("the reach's file is told the site's files each time they are read, so that it follows an overlay named later", () => {
  const directory = mkdtempSync(join(tmpdir(), 'konzilo-acceptance-reach-'));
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
