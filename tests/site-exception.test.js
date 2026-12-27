// The site exception names what it is about (SITE-EXCEPTION.md, ADR 0058): the core's package by the
// name it has, and as Starting Material folders that are there and go out with that package. The default
// design is among them, and what is others' in it, its typefaces, has its own license beside it, which
// the exception leaves as it is.

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const core = fileURLToPath(new URL('../', import.meta.url));
const read = (path) => readFileSync(join(core, path), 'utf8');
const exception = read('SITE-EXCEPTION.md');
const manifest = JSON.parse(read('package.json'));
const paragraph = (words) => exception.split('\n').find((line) => line.startsWith(`**${words}`));

test('the core is the package by its name, and by no name it had', () => {
  assert.deepEqual([...new Set(paragraph('The Core').match(/`@[^`]+`/g))], [`\`${manifest.name}\``]);
  assert.doesNotMatch(exception, /@kntnt\//);
});

test('the Starting Material is folders that are there and go out with the package, the default design among them', () => {
  const folders = [...paragraph('The Starting Material').matchAll(/`([^`]+)\/`/g)].map(([, folder]) => folder);
  assert.deepEqual(folders, ['site-template/files', 'site-template/demo-content', 'src/design/default', 'src/design/default/typefaces']);
  for (const folder of folders) {
    assert.ok(existsSync(join(core, folder)), folder);
    assert.ok(manifest.files.some((one) => folder === one || folder.startsWith(`${one}/`)), `${folder} goes out with the package`);
  }
});

test('each typeface of the default design has the license the exception names beside it', () => {
  const folder = 'src/design/default/typefaces';
  const { typefaces } = JSON.parse(read('src/design/default/design.json')).assets;
  const licensed = typefaces.flatMap(({ upright, italic, license }) => [upright, italic, license].filter(Boolean));
  assert.deepEqual(readdirSync(join(core, folder)).sort(), [...new Set(licensed)].map((path) => path.slice('typefaces/'.length)).sort());
  for (const { license } of typefaces) {
    assert.equal(dirname(license), 'typefaces');
    assert.match(read(`src/design/default/${license}`), /SIL Open Font License, Version 1\.1/);
  }
  assert.match(exception, /typefaces[^\n]*SIL Open Font License 1\.1/);
});
