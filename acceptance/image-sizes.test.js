// The images' size budgets (ADR 0005, compose/budgets.json): each image a site on a server runs,
// the core's five, built as a release builds them, for the platform the budgets are set for, linux/amd64,
// taking the distribution's updates as they are today, and Forgejo's at the reference the core's
// Compose file names. An image's size is the bytes of its layers as a registry holds them,
// compressed, which a server downloads, as its manifest there gives them: each of the core's is
// pushed by Docker's builder into a registry of the test's own, as a release pushes it into its
// own, and Forgejo's read from its makers' registry, so that the size is the one a server meets,
// however this machine's Docker stores its images. The gate fails on an image over its budget, or
// with none, naming it. The registry, and the copies of the images Docker keeps here, go at the end.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { brokenImageBudgets, imageReport, readBudgets } from '../scripts/budgets.js';
import { imagesOf, localRegistry, pins, serviceImageOf } from '../scripts/images.js';
import { takeTurn } from '../scripts/turn.js';

const core = fileURLToPath(new URL('../', import.meta.url));

// The machine's one turn, before anything starts, where the run has none (scripts/turn.js).
await takeTurn();

const { images: budgets } = readBudgets();
const TAG = `image-sizes-${process.pid}`;
const pushed = [];
let stage;

const docker = (args) => {
  const done = spawnSync('docker', args, { cwd: core, encoding: 'utf8', maxBuffer: 1 << 28 });
  assert.equal(done.status, 0, `docker ${args.slice(0, 3).join(' ')}: ${done.stderr}`);
  return done.stdout;
};

// The size of `reference` for the budgets' platform: the sum of its layers' sizes, compressed, as
// the manifest its registry holds for that platform gives them, an index leading to it.
const sizeOf = (reference) => {
  const [os, architecture] = budgets.platform.split('/');
  const repository = reference.replace(/[:@][^/]*$/, '');
  let found = JSON.parse(docker(['buildx', 'imagetools', 'inspect', '--raw', reference]));
  while (Array.isArray(found.manifests)) {
    const [one] = found.manifests.filter(({ platform }) => platform?.os === os && platform?.architecture === architecture);
    assert.ok(one, `${reference}: no manifest for ${budgets.platform}`);
    found = JSON.parse(docker(['buildx', 'imagetools', 'inspect', '--raw', `${repository}@${one.digest}`]));
  }
  assert.ok(Array.isArray(found.layers), `${reference}: a manifest without layers`);
  return found.layers.reduce((sum, { size }) => sum + size, 0);
};

after(() => {
  if (pushed.length > 0) spawnSync('docker', ['image', 'rm', ...pushed], { stdio: 'ignore' });
  stage?.remove();
});

test('holds each image a site on a server runs to its size budget, for linux/amd64', async () => {
  const pinned = pins();
  const compose = readFileSync(join(core, 'compose/compose.yaml'), 'utf8');
  const day = new Date().toISOString().slice(0, 10);
  stage = await localRegistry(`konzilo-${TAG}`);
  const sizes = {};
  for (const image of imagesOf(compose, pinned)) {
    const reference = `${stage.registry}/${image.name}:${TAG}`;
    docker(['buildx', 'build', '--quiet', '--platform', budgets.platform, '--provenance=false', '--sbom=false', '--file', image.dockerfile,
      ...Object.entries({ ...image.args, UPDATED: day }).flatMap(([key, value]) => ['--build-arg', `${key}=${value}`]), '--tag', reference, '--push', '.']);
    pushed.push(reference);
    sizes[image.name] = sizeOf(reference);
  }
  sizes.forgejo = sizeOf(serviceImageOf(compose, 'forgejo', pinned));
  console.log(imageReport(sizes, budgets).join('\n'));
  assert.deepEqual(brokenImageBudgets(sizes, budgets), []);
  assert.deepEqual(Object.keys(budgets.megabytes).filter((name) => !Object.hasOwn(sizes, name)), [], 'a budget for an image no site runs');
});
