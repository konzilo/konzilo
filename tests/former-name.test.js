// What a site is told whose own files import the core's package by its former name
// (src/former-name.js, ADR 0011): each file and line, with the import to write there, and that
// Konzilo's classes begin otherwise too; and that a site which imports it by its name, or by none, is
// told nothing.

import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { formerImports } from '../src/former-name.js';
import { siteRefusal } from '../src/site-packages.js';
import { worseSaid } from '../src/trial/verdict.js';

let site;
beforeEach(() => {
  site = mkdtempSync(join(tmpdir(), `konzilo-former-name-${process.pid}-`));
});
afterEach(() => rmSync(site, { recursive: true, force: true }));

// Writes the site's files, { path: text }, beside a package.json that lists nothing of Konzilo's.
const holds = (files) => {
  for (const [path, text] of Object.entries({ 'package.json': '{ "engines": { "konzilo": "0.45" } }', ...files })) {
    mkdirSync(dirname(join(site, path)), { recursive: true });
    writeFileSync(join(site, path), text);
  }
};

test('each import of the package by its former name is refused, by its file and its line, with the import to write there', () => {
  holds({
    'astro.config.mjs': "import { defineConfig } from 'astro/config';\nimport konzilo from '@kntnt/konzilo/astro';\n",
    'src/pages/results.astro': '---\nimport {\n  dataset,\n  datasetRows,\n} from "@kntnt/konzilo/astro";\nconst { Card } = await import(\'@kntnt/konzilo/astro/Card.astro\');\n---\n',
    'src/sources/rows.js': "const core = require('@kntnt/konzilo');\n",
  });
  assert.equal(siteRefusal(site), [
    'astro.config.mjs:2: import "@konzilo/core/astro" in place of "@kntnt/konzilo/astro"',
    'src/pages/results.astro:5: import "@konzilo/core/astro" in place of "@kntnt/konzilo/astro"',
    'src/pages/results.astro:6: import "@konzilo/core/astro/Card.astro" in place of "@kntnt/konzilo/astro/Card.astro"',
    'src/sources/rows.js:1: import "@konzilo/core" in place of "@kntnt/konzilo"',
    'In the site\'s own files, import @konzilo/core in place of @kntnt/konzilo, in 3 files, astro.config.mjs the first, and begin Konzilo\'s CSS classes and custom properties with kz-, never konzilo- or kn-, as docs/site-design.md in Konzilo\'s repository lists them.',
  ].join('\n'));
});

// A server's owner is told by the update that tries the release, which has room for one line of 300
// characters, the last (src/trial/verdict.js).
test('its last line tells an owner by itself what to change, and where to begin', () => {
  holds({ 'src/one.js': "import '@kntnt/konzilo/astro';\n" });
  const said = worseSaid({ reason: { name: null, reason: 'the site\'s code could not be prepared' }, detail: siteRefusal(site) });
  assert.equal(said, 'the site\'s code could not be prepared: In the site\'s own files, import @konzilo/core in place of @kntnt/konzilo, in src/one.js, and begin Konzilo\'s CSS classes and custom properties with kz-, never konzilo- or kn-, as docs/site-design.md in Konzilo\'s repository lists them.');
});

// Each form an import may be written in, and the line its name stands on.
for (const [what, file, text, ...lines] of [
  ['over several lines', 'src/one.js', "import { a }\n  from\n  '@kntnt/konzilo/a';\n", 3],
  ['with the name below its call', 'src/one.js', "const b = await import(\n  '@kntnt/konzilo/b'\n);\n", 2],
  ['that is the second on its line', 'src/one.js', "import c from '@kntnt/konzilo/c'; import d from '@kntnt/konzilo/d';\n", 1, 1],
  ['after a comment on its line', 'src/one.js', "/* The core's. */ import g from '@kntnt/konzilo/g';\n", 1],
  ['of a stylesheet by url()', 'src/one.css', "@import url('@kntnt/konzilo/h.css');\n@import url( @kntnt/konzilo/i.css ) layer(base);\n", 1, 2],
  ['with a comment before the name', 'src/one.js', "const j = await import(/* @vite-ignore */ '@kntnt/konzilo/j');\n", 1],
  ['below a pattern of files and an address, which begin no comment', 'src/one.js', "const all = import.meta.glob('./posts/*.md');\nconst k = ['https://example.org/', require('@kntnt/konzilo/k')];\n/** Every post. */\n", 2],
  ['with no space before the name', 'src/one.js', "import m from'./';import n from'@kntnt/konzilo/n';\n", 1],
  ['after a regular expression that holds a quote', 'src/one.js', "const r = /['\"]/; import a from '@kntnt/konzilo/a';\nconst s = text.split(/[/'`]\\/`/u); import b from '@kntnt/konzilo/b';\nconst half = one / two; import c from '@kntnt/konzilo/c';\n", 1, 2, 3],
  ['within a template string', 'src/one.js', "const a = `<b>${(await import('@kntnt/konzilo/a')).title}</b>`;\nconst b = `${{ a: `${require('@kntnt/konzilo/b')}` }}`; import c from '@kntnt/konzilo/c';\n", 1, 2, 2],
  ['beside an apostrophe in the text', 'src/one.astro', "<p>Don't</p>{(await import('@kntnt/konzilo/l')).title}<p>It's</p>\n", 1],
]) {
  test(`an import ${what} is found, by the line of its name`, () => {
    holds({ [file]: text });
    assert.deepEqual(formerImports(site).map(({ line }) => line), lines);
    assert.ok(formerImports(site).every(({ former, now }) => /^@kntnt\/konzilo\/[a-n](?:\.css)?$/.test(former) && now === former.replace('@kntnt/konzilo', '@konzilo/core')));
  });
}

test('a site that imports the package by its name, or says its former one where nothing is imported, is told nothing', () => {
  holds({
    'astro.config.mjs': "// import konzilo from '@kntnt/konzilo/astro';\nimport konzilo from '@konzilo/core/astro';\n",
    'src/pages/about.astro': "<p>The package '@kntnt/konzilo'</p>\n",
    'src/pages/before.astro': "---\n/*\nimport konzilo from '@kntnt/konzilo/astro';\n*/\nconst one = 1; // import konzilo from '@kntnt/konzilo/astro';\n---\n<!-- <script>\nimport '@kntnt/konzilo/astro';\n</script> -->\n",
    'src/pages/said.astro': "<p>{\"Write import konzilo from '@kntnt/konzilo/astro'.\"}</p>\n",
    'src/template.js': "const one = `import '@kntnt/konzilo/astro';`;\nconst two = `${one} import '@kntnt/konzilo/astro';`;\nconst three = /import '@kntnt\\/konzilo'/;\n",
    'src/design.js': "import design from '@kntnt/konzilo-design';\n",
    'README.md': "import x from '@kntnt/konzilo';\n",
  });
  assert.equal(siteRefusal(site), null);
});

test('what is no code of the site\'s own is read past', () => {
  const text = "import '@kntnt/konzilo/astro';\n";
  holds({ 'node_modules/one/index.js': text, 'packages/own/node_modules/one/index.js': text, 'dist/index.js': text, 'content/one.js': text, 'demo-content/one.js': text, 'local-secrets/one.js': text });
  mkdirSync(join(site, 'closed'));
  chmodSync(join(site, 'closed'), 0o000);
  try {
    assert.equal(siteRefusal(site), null);
  } finally {
    chmodSync(join(site, 'closed'), 0o755);
  }
});

test('a site that lists the package by its former name too is told to remove it, beside each import', () => {
  holds({ 'package.json': '{\n  "dependencies": {\n    "@kntnt/konzilo": "0.41.0"\n  }\n}\n', 'src/one.js': "import '@kntnt/konzilo/astro';\n" });
  const [listed, imported] = siteRefusal(site).split('\n');
  assert.equal(listed, 'package.json:3: "@kntnt/konzilo" comes from Konzilo\'s images, as "astro" does, never from a site\'s own packages: remove "@kntnt/konzilo": "0.41.0" from "dependencies"');
  assert.equal(imported, 'src/one.js:1: import "@konzilo/core/astro" in place of "@kntnt/konzilo/astro"');
});

test('each import is given by where it stands, for whoever writes it anew', () => {
  holds({ 'src/one.js': "\nimport '@kntnt/konzilo/astro';\n" });
  assert.deepEqual(formerImports(site), [{ file: 'src/one.js', line: 2, former: '@kntnt/konzilo/astro', now: '@konzilo/core/astro' }]);
});
