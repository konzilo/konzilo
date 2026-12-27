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
const COMMENT = String.raw`/\*[^*]*\*+(?:[^/*][^*]*\*+)*/`;
// What may stand between an import's keyword and the name: white space, line breaks and comments.
const GAP = String.raw`(?:\s|${COMMENT}|//[^\n]*\n)*`;
const NAME = String.raw`(?<former>${FORMER}(?:/[^"'\x60\s)]*)?)`;
// An import of the package or of a part of it: a statement, `import()`, `require()`, `resolve()` and CSS's
// `@import`, with `url()` too, wherever in the file it stands and over as many lines as it is written.
// A comment, a string and a regular expression are read past whole, as an import within one is none; so is
// a template string but for the code in it (importsIn()). An address's `//` begins no comment, an
// apostrophe within a word no string, and a `/` after a value no regular expression.
const READ = new RegExp([
  COMMENT,
  String.raw`<!--[\s\S]*?-->`,
  String.raw`(?<!:)//[^\n]*`,
  String.raw`(?:(?<!\w)|(?<=\b(?:from|import)))(?<text>["'])(?:\\.|(?!\k<text>)[^\\\n])*\k<text>`,
  String.raw`(?<=(?:^|[=(,:;!&|?{[]|\breturn)[ \t]*)/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+/`,
  String.raw`\bimport\s+url\(\s*(?<around>["']?)${NAME}\k<around>\s*\)`,
  String.raw`\b(?:from|import|require|resolve)${GAP}(?:\(${GAP})?(?<quote>["'\x60])${NAME}\k<quote>`,
  '[\x60{}]',
].join('|'), 'dgm');
// A template string's own text, on its line, up to its end or to the code that `${` begins.
const TEMPLATE = /(?:\\.|[^\x60\\$\n]+|\$(?!\{))*(?<ends>\x60|\$\{)?/y;

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// The files of the site's code in `folder`, by their paths there, in the order of their names. A folder
// this account may not read, or that goes meanwhile, holds none of it.
export const codeIn = (folder) => codeBelow(folder, '').sort(byText);
function codeBelow(folder, below) {
  let entries;
  try {
    entries = readdirSync(join(folder, below), { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.filter(({ name }) => !ANYWHERE.includes(name) && (below !== '' || ![...AT_TOP, ...CONTENT].includes(name)))
    .flatMap((entry) => {
      const path = below === '' ? entry.name : `${below}/${entry.name}`;
      return entry.isDirectory() ? codeBelow(folder, path) : entry.isFile() && CODE.test(entry.name) ? [path] : [];
    });
}

// The imports of the package by its former name in `text`, each with the line its name stands on.
function importsIn(text) {
  const found = [];
  let line = 1;
  let read = 0;
  // The template strings whose code is being read, each by how many braces are open in it.
  const open = [];
  // Reads past a template string's text from where the reader stands. One that does not end on its line is
  // read as code, since a lone ` in a text of the site's begins none.
  const pastText = () => {
    TEMPLATE.lastIndex = READ.lastIndex;
    const { ends } = TEMPLATE.exec(text).groups;
    if (ends !== undefined) READ.lastIndex = TEMPLATE.lastIndex;
    if (ends === '${') open.push(0);
  };
  READ.lastIndex = 0;
  for (let match = READ.exec(text); match !== null; match = READ.exec(text)) {
    const { 0: mark, groups, indices } = match;
    if (mark === '`') pastText();
    else if (mark === '{' && open.length > 0) open[open.length - 1] += 1;
    else if (mark === '}' && open.length > 0 && (open[open.length - 1] -= 1) < 0) {
      open.pop();
      pastText();
    }
    if (groups.former === undefined) continue;
    const [at] = indices.groups.former;
    line += text.slice(read, at).split('\n').length - 1;
    read = at;
    found.push({ line, former: groups.former });
  }
  return found;
}

// Each import of the core's package by its former name in the files of the site in `folder`, in their
// order: { file, line, former, now }, `now` the import to write in place of `former`.
export const formerImports = (folder) => codeIn(folder).flatMap((file) => importsIn(readFileSync(join(folder, file), 'utf8'))
  .map(({ line, former }) => ({ file, line, former, now: `${PACKAGE}${former.slice(FORMER.length)}` })));

// What the site in `folder` whose own files import the package by its former name is told:
// { lines, closing }, a line for each import, as GNU writes a diagnostic of a file's line, and a last one
// that says by itself what to change, in the classes too; or null where none does.
export function formerNames(folder) {
  const imports = formerImports(folder);
  if (imports.length === 0) return null;
  const files = [...new Set(imports.map(({ file }) => file))];
  const where = files.length === 1 ? files[0] : `${files.length} files, ${files[0]} the first`;
  return {
    lines: imports.map(({ file, line, former, now }) => `${file}:${line}: import ${JSON.stringify(now)} in place of ${JSON.stringify(former)}`),
    closing: `In the site's own files, import ${PACKAGE} in place of ${FORMER}, in ${where}, and begin Konzilo's CSS classes and custom properties with kz-, never konzilo- or kn-, as docs/site-design.md in Konzilo's repository lists them.`,
  };
}
