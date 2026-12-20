// What a test's site is given where the gate records what an acceptance file's run reaches
// (acceptance/lib/reach.js, ADR 0103): every service of an image the core builds loads the recorder
// first, by a Compose file of the harness's own, which the site's `COMPOSE_FILE` names after the
// site's own files, those a test names itself included, whenever it names them.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { namingReach, reachOverride } from '../acceptance/lib/reach.js';

test("the core's own services load the recorder, read-only, beside the folder they write in, and no other service is touched", () => {
  const config = { services: { builder: { build: { context: '/clone' }, environment: { NODE_OPTIONS: '--max-old-space-size=512' } }, forgejo: { image: 'forgejo' }, editors: { build: { context: '/clone' } } } };
  const { services } = reachOverride(config, { root: '/clone', folder: '/records' });
  assert.deepEqual(Object.keys(services).sort(), ['builder', 'editors']);
  assert.equal(services.builder.environment.NODE_OPTIONS, '--max-old-space-size=512 --import=file:///konzilo-reach/reach-recorder.mjs');
  assert.equal(services.editors.environment.KONZILO_REACH_ROOTS, '/konzilo:/clone');
  assert.deepEqual(services.editors.volumes, ['/clone/scripts/reach-recorder.js:/konzilo-reach/reach-recorder.mjs:ro', '/records:/konzilo-reach/out']);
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
