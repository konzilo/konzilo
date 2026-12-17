// The images' size budgets (ADR 0005, compose/budgets.json): each image a site on a server runs,
// the core's five, built as a release builds them, for the platform the budgets are set for, linux/amd64,
// taking the distribution's updates as they are today, and Forgejo's at the digest versions.env pins.
// An image's size is the bytes of its layers as a registry holds them, compressed, which a server
// downloads, as its manifest gives them; it is read from the image as `docker save` writes it, so
// that no registry is needed and a machine of another platform reads it as one of this one does.
// The gate fails on an image over its budget, or with none, naming it. The images built go by this
// run's tag, and are removed by it; Forgejo's, which others use too, stays.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { brokenImageBudgets, readBudgets } from '../scripts/budgets.js';
import { imagesOf, pins } from '../scripts/images.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const { images: budgets } = readBudgets();
const TAG = `image-sizes-${process.pid}`;
const built = [];

const docker = (args) => {
  const done = spawnSync('docker', args, { cwd: core, encoding: 'utf8', maxBuffer: 1 << 28 });
  assert.equal(done.status, 0, `docker ${args.slice(0, 3).join(' ')}: ${done.stderr}`);
  return done.stdout;
};

// The size of `reference` for the budgets' platform: the sum of its layers' sizes, compressed, as
// the manifest `docker save` writes for that platform gives them.
const sizeOf = (reference) => {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-image-size-'));
  try {
    const archive = join(folder, 'image.tar');
    docker(['save', '--platform', budgets.platform, '--output', archive, reference]);
    const read = (path) => {
      const done = spawnSync('tar', ['-x', '-O', '-f', archive, path], { encoding: 'utf8', maxBuffer: 1 << 24 });
      assert.equal(done.status, 0, `${reference}: no ${path} in what docker save wrote`);
      return JSON.parse(done.stdout);
    };
    const [os, architecture] = budgets.platform.split('/');
    // An index leads to the platform's manifest, as the archive's own index.json does.
    let found = read('index.json');
    while (Array.isArray(found.manifests)) {
      const [one] = found.manifests.filter(({ platform }) => !platform || (platform.os === os && platform.architecture === architecture));
      assert.ok(one, `${reference}: no manifest for ${budgets.platform}`);
      found = read(`blobs/${one.digest.replace(':', '/')}`);
    }
    assert.ok(Array.isArray(found.layers), `${reference}: a manifest without layers`);
    return found.layers.reduce((sum, { size }) => sum + size, 0);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};

after(() => {
  if (built.length > 0) spawnSync('docker', ['image', 'rm', ...built], { stdio: 'ignore' });
});

test('holds each image a site on a server runs to its size budget, for linux/amd64', () => {
  const pinned = pins();
  const day = new Date().toISOString().slice(0, 10);
  const sizes = {};
  for (const image of imagesOf(readFileSync(join(core, 'compose/compose.yaml'), 'utf8'), pinned)) {
    const tag = `${image.name}:${TAG}`;
    docker(['build', '--quiet', '--platform', budgets.platform, '--file', image.dockerfile, ...Object.entries({ ...image.args, UPDATED: day }).flatMap(([key, value]) => ['--build-arg', `${key}=${value}`]), '--tag', tag, '.']);
    built.push(tag);
    sizes[image.name] = sizeOf(tag);
  }
  const forgejo = `data.forgejo.org/forgejo/forgejo:${pinned.FORGEJO}-rootless@sha256:${pinned.FORGEJO_DIGEST}`;
  docker(['pull', '--quiet', '--platform', budgets.platform, forgejo]);
  sizes.forgejo = sizeOf(forgejo);
  console.log(Object.entries(sizes).map(([name, bytes]) => `${name}: ${(bytes / 1e6).toFixed(1)} MB, its budget ${budgets.megabytes[name] ?? 'none'} MB`).join('\n'));
  assert.deepEqual(brokenImageBudgets(sizes, budgets), []);
  assert.deepEqual(Object.keys(budgets.megabytes).filter((name) => !Object.hasOwn(sizes, name)), [], 'a budget for an image no site runs');
});
