// The imports of the core's package by its former name, `@kntnt/konzilo`, in a site's own files (ADR
// 0011). The package is `@konzilo/core`, and its former name resolves nowhere in a site's code, so a
// site whose templates or other code import it by that name would fail in a build with what a bundler
// says of a package that is not there. It is told instead which import to change, before anything of it
// runs (site-packages.js).

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { FORMER, PACKAGE } from './launcher/release-package.js';
import { ANYWHERE, AT_TOP, CONTENT } from './site-left-out.js';

// The files a site's code may import a package in.
const CODE = /\.(?:astro|[cm]?[jt]sx?|vue|svelte|mdx|css|scss)$/;
// An import of the package or of a part of it: a statement, `import()`, `require()`, `resolve()` and CSS's
// `@import`, in no comment on the line.
const IMPORT = new RegExp(`^(?!\\s*(?://|\\*|/\\*)).*?\\b(?:from|import|require|resolve)\\s*\\(?\\s*(["'])(${FORMER}(?:/[^"']*)?)\\1`);

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// The files of the site's code in `folder`, by their paths there. A folder this account may not read,
// or that goes meanwhile, holds none of it.
function codeIn(folder, below = '') {
  let entries;
  try {
    entries = readdirSync(join(folder, below), { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.filter(({ name }) => !ANYWHERE.includes(name) && (below !== '' || ![...AT_TOP, ...CONTENT].includes(name)))
    .flatMap((entry) => {
      const path = below === '' ? entry.name : `${below}/${entry.name}`;
      return entry.isDirectory() ? codeIn(folder, path) : entry.isFile() && CODE.test(entry.name) ? [path] : [];
    });
}

// Each import of the core's package by its former name in the files of the site in `folder`, in their
// order: { file, line, former, now }, `now` the import to write in place of `former`.
export const formerImports = (folder) => codeIn(folder).sort(byText).flatMap((file) => readFileSync(join(folder, file), 'utf8').split('\n').flatMap((text, at) => {
  const former = IMPORT.exec(text)?.[2];
  return former ? [{ file, line: at + 1, former, now: `${PACKAGE}${former.slice(FORMER.length)}` }] : [];
}));

// The refusal of the site in `folder` whose own files import the package by its former name, a line for
// each import, as GNU writes a diagnostic of a file's line, and a last one that says by itself what to
// change, in the classes too, since an update that tries the release tells its owner that one alone
// (trial/verdict.js); or null where none does.
export function formerNameRefusal(folder) {
  const imports = formerImports(folder);
  if (imports.length === 0) return null;
  const files = [...new Set(imports.map(({ file }) => file))];
  const where = files.length === 1 ? files[0] : `${files.length} files, ${files[0]} the first`;
  return [
    ...imports.map(({ file, line, former, now }) => `${file}:${line}: import ${JSON.stringify(now)} in place of ${JSON.stringify(former)}`),
    `In the site's own files, import ${PACKAGE} in place of ${FORMER}, in ${where}, and begin Konzilo's CSS classes and custom properties with kz-, never konzilo- or kn-, as docs/site-design.md in Konzilo's repository lists them.`,
  ].join('\n');
}
