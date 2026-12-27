// The twin of a release's package under its former name (scripts/package-twin.js, ADR 0011): of a
// package `npm pack` made, the same files with the same bytes, but for the name in its manifest; the
// same bytes each time; and none from 1.0.0 on.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { gzipSync } from 'node:zlib';

import { makeTwin } from '../scripts/package-twin.js';
import { tar } from './lib/tar.js';

let folder;
before(() => {
  folder = mkdtempSync(join(tmpdir(), `konzilo-package-twin-${process.pid}-`));
});
after(() => rmSync(folder, { recursive: true, force: true }));

// Files enough, one with a path longer than a tar's header holds, that names the package in its text.
const LONG = `src/${'a-long-folder-name/'.repeat(7)}file.js`;
const FILES = { 'bin/konzilo.js': '#!/usr/bin/env node\n', 'README.md': '"name": "@konzilo/core"\n', [LONG]: 'export {};\n' };

// The package of `version` as `npm pack` makes it, in a folder of its own.
function packed(name, version) {
  const at = join(folder, name);
  const manifest = { name: '@konzilo/core', version, description: 'Names itself, "name": "@konzilo/core", twice', bin: { konzilo: 'bin/konzilo.js' } };
  for (const [path, body] of Object.entries({ 'package.json': `${JSON.stringify(manifest, null, 2)}\n`, ...FILES })) {
    mkdirSync(dirname(join(at, 'package', path)), { recursive: true });
    writeFileSync(join(at, 'package', path), body, { mode: path.startsWith('bin/') ? 0o755 : 0o644 });
  }
  execFileSync('npm', ['pack', '--pack-destination', at], { cwd: join(at, 'package'), stdio: 'ignore' });
  return { file: join(at, `konzilo-core-${version}.tgz`), manifest };
}

// Every file in the tar `file`, by its path: { text, mode }.
function unpacked(file) {
  const at = mkdtempSync(join(folder, 'unpacked-'));
  execFileSync('tar', ['-x', '-z', '-f', file, '-C', at]);
  return Object.fromEntries(readdirSync(at, { recursive: true }).map(String).sort().filter((path) => statSync(join(at, path)).isFile()).map((path) => [path, { text: readFileSync(join(at, path), 'utf8'), mode: statSync(join(at, path)).mode }]));
}

test('is the package beside it, under the former name in its manifest and its file\'s, every other byte the same', () => {
  const { file, manifest } = packed('below', '0.45.0');
  const twin = makeTwin(file);
  assert.equal(twin, join(dirname(file), 'kntnt-konzilo-0.45.0.tgz'));
  const [own, other] = [unpacked(file), unpacked(twin)];
  assert.equal(Object.keys(own).length, 4);
  assert.deepEqual(JSON.parse(other['package/package.json'].text), { ...manifest, name: '@kntnt/konzilo' });
  assert.equal(other['package/package.json'].text.replace('"name": "@kntnt/konzilo"', '"name": "@konzilo/core"'), own['package/package.json'].text);
  const rest = ({ 'package/package.json': { mode }, ...files }) => ({ ...files, mode });
  assert.deepEqual(rest(other), rest(own));
});

test('is the same bytes each time it is made', () => {
  const { file } = packed('again', '0.45.1');
  const first = readFileSync(makeTwin(file));
  assert.deepEqual(readFileSync(makeTwin(file)), first);
  assert.deepEqual([...first.subarray(4, 10)], [0, 0, 0, 0, first[8], 255], 'with no moment and no system in it');
});

test('is none from 1.0.0 on', () => {
  const { file } = packed('from-one', '1.0.0');
  assert.equal(makeTwin(file), null);
  assert.deepEqual(readdirSync(dirname(file)).filter((name) => name.endsWith('.tgz')), [basename(file)]);
});

test('is refused of what is not the package', () => {
  const file = join(folder, 'other.tgz');
  writeFileSync(file, gzipSync(tar([{ name: 'package/package.json', body: '{"name":"another","version":"0.1.0"}' }])));
  assert.throws(() => makeTwin(file), /other\.tgz is no package of @konzilo\/core/);
  writeFileSync(file, gzipSync(tar([{ name: 'package/index.js', body: '' }])));
  assert.throws(() => makeTwin(file), /other\.tgz is no package of @konzilo\/core/);
});
