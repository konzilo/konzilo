// The service's image holds Node and the service's code alone (ADR 0005): the files the service's
// program loads, at any depth, and the packages they import with what those depend on, chosen by
// compose/service/files.js from a checkout with its dependencies installed, as the image's build
// runs it. The gate builds the image and reads what it holds (acceptance/images.test.js).

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { serviceFiles } from '../compose/service/files.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const files = serviceFiles(root, ['bin/konzilo-service.js']);
const packages = new Set(files.filter((file) => file.startsWith('node_modules/')).map((file) => {
  const parts = file.split('/');
  return parts[1].startsWith('@') ? `${parts[1]}/${parts[2]}` : parts[1];
}));

test('holds the service\'s program and the core\'s manifest, which makes its files modules', () => {
  assert.ok(files.includes('bin/konzilo-service.js'));
  assert.ok(files.includes('package.json'));
  assert.ok(files.includes('src/service/visitors.js'));
  assert.ok(files.includes('src/service/editors.js'));
});

// A file a module names by `new URL(…, import.meta.url)` is loaded at run time, as the child that
// runs a migration step is, and the first file every Node a program starts loads.
test('holds what a module names by its own address, as a migration step\'s child and the first file each Node loads', () => {
  assert.ok(files.includes('src/migrations/child.js'));
  assert.ok(files.includes('src/node-exit.js'));
  assert.ok(files.includes('src/sources/child.js'));
  for (const file of ['src/apart/child.js', 'src/apart/watch.js', 'src/design/read.js', 'src/service/small-picture.js']) assert.ok(files.includes(file), `${file}, for the process a design is read or a small picture made in`);
});

// A folder a module names by its own address, as the design's store does the default design's, whose
// files a design is given back with (ADR 0100), is there whole.
test('holds each file of a folder a module names by its own address, as the default design\'s', () => {
  for (const file of ['design.json', 'logo.svg', 'logo-dark.svg']) assert.ok(files.includes(`src/design/default/${file}`), file);
  assert.ok(files.some((file) => /^src\/design\/default\/typefaces\/.+\.woff2$/.test(file)), 'its typefaces');
});

test('holds the packages the service imports, with what they depend on, sharp for the small pictures among them', () => {
  for (const name of ['yaml', 'parse5', 'satteri', 'sax', 'temml', 'sharp']) assert.ok(packages.has(name), name);
  // The check of an SVG, which a design's logo is held to before it is saved (ADR 0100).
  assert.ok(packages.has('svgo'));
  // parse5's own dependency, which it names in its manifest.
  assert.ok(packages.has('entities'));
  assert.ok(files.includes('node_modules/yaml/package.json'));
});

test('holds nothing the service does not load: no other program, no build, no package it never imports', () => {
  for (const program of ['bin/konzilo-builder.js', 'bin/konzilo-preview.js', 'bin/konzilo-purge.js', 'bin/konzilo.js']) assert.ok(!files.includes(program), program);
  for (const name of ['lightningcss', 'age-encryption', 'astro']) assert.ok(!packages.has(name), name);
  assert.ok(!files.some((file) => file.startsWith('src/cms/')), 'none of the editor\'s');
  assert.ok(!files.some((file) => file.startsWith('compose/')));
  // Of the site template, the built-in templates' site description alone, which a site with no
  // templates of its own runs on (ADR 0011).
  assert.deepEqual(files.filter((file) => file.startsWith('site-template/')), ['site-template/files/site-description.json']);
});

test('is said by the command the image\'s build runs, one path to a line', () => {
  const said = spawnSync(process.execPath, ['compose/service/files.js', 'bin/konzilo-service.js'], { cwd: root, encoding: 'utf8' });
  assert.equal(said.status, 0, said.stderr);
  assert.deepEqual(said.stdout.trim().split('\n'), files);
});
