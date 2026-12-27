// What of a change has effect (scripts/gate-effect.js): a program told by its parsed code, settings
// by their parsed data, and everything else by its text.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { effectOf, parsersAt } from '../scripts/gate-effect.js';

const core = fileURLToPath(new URL('../', import.meta.url));

const without = (path, before, after) => {
  const { effect, why } = effectOf(path, before, after);
  assert.equal(effect, false, `${path}: ${why}`);
  return why;
};
const withEffect = (path, before, after) => {
  const { effect, why } = effectOf(path, before, after);
  assert.equal(effect, true, `${path}: ${why}`);
  return why;
};

const MODULE = `#!/usr/bin/env node
// What it does.

import { join } from 'node:path';

/* Where it lies. */
export const at = (name) => join('/srv//a', \`\${name}//b\`, String(/\\/\\/x/g)); // its path
`;

test('a change to comments, blank lines or layout alone has no effect on a program, whichever path it has', () => {
  const after = MODULE.replace('// What it does.', '// What it does, said\n// in two lines.').replace('/* Where it lies. */\n', '').replace(' // its path', '');
  for (const path of ['src/developer/person.js', 'scripts/gate.js', 'acceptance/lib/site.js', 'compose/seed/seed.js', 'acceptance/lib/feed-stand-in.mjs']) {
    assert.match(without(path, MODULE, after), /comments/);
  }
  without('src/a.js', 'const a = { b: 1 };\n', 'const a = {\n  b: 1\n};\n');
  // Its layout is its spaces and line breaks, and no sign.
  withEffect('src/a.js', 'const a = { b: 1 };\n', 'const a = {\n  b: 1,\n};\n');
});

test('a change of one character of code beside a comment has effect', () => {
  assert.match(withEffect('src/a.js', '// one\nexport const a = 1;\n', '// two\nexport const a = 2;\n'), /code/);
  withEffect('src/a.js', 'f(a);\n', 'f(a)();\n');
  withEffect('src/a.js', 'const a = 0x10;\n', 'const a = 16;\n');
  withEffect('src/a.js', 'const a = 1n;\n', 'const a = 2n;\n');
  // A comment that ends a line ends a statement.
  withEffect('src/a.js', 'const f = () => { return /* a */ 1; };\n', 'const f = () => { return /* a\n */ 1; };\n');
});

test('what only looks like a comment is code', () => {
  withEffect('src/a.js', "const a = 'https://a';\n", "const a = 'https://b';\n");
  withEffect('src/a.js', 'const a = `// ${b} /* c */`;\n', 'const a = `// ${b} /* d */`;\n');
  withEffect('src/a.js', 'const a = /\\/\\/a/;\n', 'const a = /\\/\\/b/;\n');
});

test('a program that does not parse, before or after, has effect', () => {
  assert.match(withEffect('src/a.js', '// a\nconst a = ;\n', '// b\nconst a = ;\n'), /parse/);
  withEffect('src/a.js', '// a\nlet a = 1;\n', '// b\nlet a = 1; let a = 1;\n');
  withEffect('src/a.js', '// a\nlet a = 1;\n', '// b\nlet a = 1; }\n');
});

test('a comment that a tool acts on is code, and so is where it stands', () => {
  withEffect('bin/a.js', '#!/usr/bin/env node\nf();\n', '#!/usr/bin/env -S node --test\nf();\n');
  withEffect('bin/a.js', '#!/usr/bin/env node\nf();\n', 'f();\n');
  // A system takes the first line as it is written: with a carriage return, it looks for `node\r`.
  withEffect('bin/a.js', '#!/usr/bin/env node\nf();\n', '#!/usr/bin/env node\r\nf();\n');
  withEffect('bin/a.js', '#!/usr/bin/env node\nf();\n', '#!/usr/bin/env node \nf();\n');
  for (const [one, other] of [
    ['import(/* @vite-ignore */ a);\n', 'import(a);\n'],
    ['const a = /* @__PURE__ */ f();\n', 'const a = f();\n'],
    ['const a = /* #__PURE__ */ f();\n', 'const a = /* pure */ f();\n'],
    ['f();\n//# sourceMappingURL=a.js.map\n', 'f();\n//# sourceMappingURL=b.js.map\n'],
    ['/*! The license. */\nf();\n', '/*! Another license. */\nf();\n'],
    ['/**\n * @license MIT\n */\nf();\n', '/**\n * MIT\n */\nf();\n'],
    ['const a = /* @__PURE__ */ f(); const b = f();\n', 'const a = f(); const b = /* @__PURE__ */ f();\n'],
  ]) {
    assert.match(withEffect('src/a.js', one, other), /tool/, one);
    withEffect('src/a.js', other, one);
  }
  // The same such comment, beside another that changed.
  without('src/a.js', '// one\nconst a = /* @__PURE__ */ f();\n', '// two\n// three\nconst a = /* @__PURE__ */ f();\n');
  without('bin/a.js', '#!/usr/bin/env node\n// one\nf();\n', '#!/usr/bin/env node\n// two\nf();\n');
});

test('a parenthesis more or less outside a comment has effect, since a function takes its name by it', () => {
  withEffect('src/a.js', '(a) = () => {};\n', 'a = () => {};\n');
  withEffect('src/a.js', '(a) ??= () => {};\n', 'a ??= () => {};\n');
  withEffect('src/a.js', '({ b: (a) = () => {} } = {});\n', '({ b: a = () => {} } = {});\n');
  without('src/a.js', '// f(a)\nf(a);\n', '// f(a) and (b)\nf(a);\n');
});

test("a comment that changes which modules the service's image is told to hold is code", () => {
  // compose/service/files.js reads the names of modules by a pattern, comments among it.
  withEffect('src/a.js', 'f();\n', "f(); // as import('./b.js') does\n");
  withEffect('src/a.js', "import {\n  a, // its name\n} from './b.js';\n", "import {\n  a, // the site's name\n} from './b.js';\n");
});

test("a site's own files, which are read and changed by their text, have effect where their code is laid out anew", () => {
  const config = "// What the site is.\nexport default { directives: { form: './Form.astro' } };\n";
  without('site-template/files/astro.config.mjs', config, config.replace('What the site is.', 'What this site is,\n// and more.'));
  withEffect('site-template/files/astro.config.mjs', config, config.replace('{ form:', '{\n  form:'));
});

test('settings whose data are the same have no effect, and any other change of them has', () => {
  const compose = 'services:\n  # The web server.\n  web:\n    image: "caddy"\n    ports: !override\n      - "22:22" # for all\n    user: 017\n    init: yes\n';
  assert.match(without('compose/compose.yaml', compose, compose.replace('  # The web server.\n', '').replace(' # for all', '').replace('user: 017', 'user:   017')), /comments/);
  for (const [from, to] of [['"22:22"', '"22:23"'], ['"22:22"', '22:22'], ['!override', '!reset'], [' !override', ''], ['017', '17'], ['yes', '"yes"'], ['# The', 'The']]) {
    assert.notEqual(compose.replace(from, to), compose, from);
    withEffect('compose/compose.yaml', compose, compose.replace(from, to));
  }
  // Quoted or not, since Compose's reader takes for a number what this one takes for a text.
  for (const [from, to] of [['a: "0X1F"\n', 'a: 0X1F\n'], ['a: "0B1"\n', 'a: 0B1\n'], ['a: "caddy"\n', 'a: caddy\n'], ["a: ['0B1']\n", 'a: [0B1]\n'], ['"0B1": a\n', '0B1: a\n']]) withEffect('compose/compose.yaml', from, to);
  without('compose/compose.yaml', 'a: "caddy"\n', "a: 'caddy'\n");
  withEffect('.github/workflows/linux.yml', 'a: 1\nb: 2\n', 'b: 2\na: 1\n');
  assert.match(withEffect('a.yml', '# a\na: 1\na: 2\n', '# b\na: 1\na: 2\n'), /parse/);
  // A sign in a value is no comment.
  withEffect('a.yml', 'a: |\n  # one\n', 'a: |\n  # two\n');

  without('src/format/rules.json', '{"a":[1,"b"],"c":null}\n', '{\n  "a": [1, "b"],\n  "c": null\n}\n');
  for (const other of ['{"a":[1,"b"],"c":0}', '{"a":["1","b"],"c":null}', '{"c":null,"a":[1,"b"]}', '{"a":[1.0,"b"],"c":null}', '{"a":[1,"b"],"c":null,}']) withEffect('src/format/rules.json', '{"a":[1,"b"],"c":null}', other);
});

test('any other file is told by its text, and so is one added or removed', () => {
  for (const path of ['src/astro/Article.astro', 'src/a.html', 'src/a.css', 'compose/web/Dockerfile', 'compose/web/Caddyfile', 'versions.env', 'compose/konzilo-install.sh', 'scripts/versions', 'docs/a.md']) {
    withEffect(path, '# a\n', '# b\n');
    without(path, '# a\n', '# a\n');
  }
  withEffect('src/a.js', null, '// a\n');
  withEffect('src/a.js', '// a\n', null);
});

test('where no parser is installed, every change of a program or of settings in YAML has effect', () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-gate-effect-${process.pid}-`));
  try {
    const parsers = parsersAt(folder);
    assert.match(effectOf('src/a.js', '// a\nf();\n', '// b\nf();\n', { parsers }).why, /parse/);
    assert.equal(effectOf('src/a.js', '// a\nf();\n', '// b\nf();\n', { parsers }).effect, true);
    assert.equal(effectOf('a.yml', '# a\na: 1\n', '# b\na: 1\n', { parsers }).effect, true);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("each program of the core parses, so that none is told by its text alone", () => {
  const { program } = parsersAt(core);
  const unread = execFileSync('git', ['ls-files', '--', 'acceptance', 'bin', 'compose', 'scripts', 'server', 'site-template', 'src'], { cwd: core, encoding: 'utf8' }).split('\n').filter((path) => /\.m?js$/.test(path)).filter((path) => {
    try {
      program(path, readFileSync(join(core, path), 'utf8'));
      return false;
    } catch {
      return true;
    }
  });
  assert.deepEqual(unread, []);
});
