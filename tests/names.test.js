// Every class, custom property, layer and animation the core writes begins with `kz-` (ADR 0100), on the
// public site, in the live preview and on every page of the editor's, so that a site's own never meets
// one. What else begins with `konzilo-`, such as a data attribute or an ID, is told apart by where it
// stands, so that no list of names is kept here (tests/lib/names.js).

import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { copyDemoContent } from '../src/demo-content.js';
import { astroEnvironment, nodeSync } from './lib/astro.js';
import { foreignInCode, foreignInCss, foreignInHtml } from './lib/names.js';

const core = fileURLToPath(new URL('../', import.meta.url));
// The folders whose files write what a page shows, or style it.
const FOLDERS = ['src/astro', 'src/cms', 'src/consent', 'src/design', 'src/preview', 'site-template/files'].filter((folder) => existsSync(join(core, folder)));
// What does so beside them: the changes to the editor's library, what gives the editor's body field the
// site's styles, and Forgejo's page, whose link back to the editor is the core's.
const BESIDE = ['src/cms/patches.json', 'src/field-body-styles.js', 'compose/forgejo/templates/custom/footer.tmpl'];
const filesOf = (pattern) => FOLDERS.flatMap((folder) => readdirSync(join(core, folder), { recursive: true }).map(String).filter((file) => pattern.test(file)).map((file) => join(folder, file)));
const foundIn = (files, read) => Object.fromEntries(files.map((file) => [file, read(readFileSync(join(core, file), 'utf8'))]).filter(([, names]) => names.length > 0));

describe('the core\'s names begin with kz-', () => {
  test('in every stylesheet', () => {
    const files = filesOf(/\.css$/);
    assert.ok(files.length > 30, `${files.length} stylesheets read`);
    assert.deepEqual(foundIn(files, foreignInCss), {});
  });

  test('in every component and script that writes a page', () => {
    const files = [...filesOf(/\.(?:astro|js|mjs)$/), ...BESIDE];
    assert.ok(files.length > 200, `${files.length} files read`);
    assert.deepEqual(foundIn(files, foreignInCode), {});
  });

  test('on every page of the built-in templates\' demo content, built, and in every stylesheet and script a page takes', () => {
    const site = mkdtempSync(join(tmpdir(), `konzilo-names-${process.pid}-`));
    try {
      cpSync(join(core, 'site-template/files'), site, { recursive: true });
      mkdirSync(join(site, 'node_modules/@konzilo'), { recursive: true });
      for (const name of readdirSync(join(core, 'node_modules'))) if (!name.startsWith('.')) symlinkSync(join(core, 'node_modules', name), join(site, 'node_modules', name));
      symlinkSync(core, join(site, 'node_modules/@konzilo/core'));
      copyDemoContent(site, join(site, 'content'));
      const built = nodeSync([join(core, 'node_modules/astro/bin/astro.mjs'), 'build'], { cwd: site, encoding: 'utf8', env: astroEnvironment });
      assert.equal(built.status, 0, built.stderr + built.stdout);
      const files = readdirSync(join(site, 'dist'), { recursive: true }).map(String);
      const read = (pattern, reader) => files.filter((file) => pattern.test(file)).map((file) => [file, reader(readFileSync(join(site, 'dist', file), 'utf8'))]);
      const pages = read(/\.html$/, foreignInHtml);
      assert.ok(pages.length > 10, `${pages.length} pages built`);
      const found = [...pages, ...read(/\.css$/, foreignInCss), ...read(/\.js$/, foreignInCode)];
      assert.deepEqual(Object.fromEntries(found.filter(([, names]) => names.length > 0)), {});
    } finally {
      rmSync(site, { recursive: true, force: true });
    }
  });
});

describe('a name that does not begin with kz-', () => {
  test('is found in a stylesheet as a class, a custom property, a layer and an animation, and nowhere else', () => {
    const css = `/* .konzilo-comment */ @layer kn-base, kz-core; .konzilo-table, a.kn-x:hover { color: var(--konzilo-tone); --kn-size: 1px; background: url(/a.konzilo-file) }
      [data-konzilo-main], [data-field-type='konzilo-body'], #konzilo-lift, konzilo-marks { animation: x } @keyframes konzilo-turn { to { rotate: 1turn } } .kz-table { --kz-tone: red }`;
    assert.deepEqual(foreignInCss(css), ['--kn-size', '--konzilo-tone', 'kn-base', 'kn-x', 'konzilo-table', 'konzilo-turn']);
  });

  test('is found in a page as a class and in its own styles, within a template too', () => {
    const html = '<style>.konzilo-one{}</style><p id="konzilo-id" class="lead konzilo-two kz-two" data-konzilo-main style="--kn-three: 1"></p><template><b class="kn-four"></b></template><konzilo-marks></konzilo-marks>';
    assert.deepEqual(foreignInHtml(html), ['--kn-three', 'kn-four', 'konzilo-one', 'konzilo-two']);
  });

  test('is found in code by each way it writes a class', () => {
    const code = [
      "h('p', { id: 'konzilo-id', className: 'konzilo-a kz-a' });",
      "made('span', 'konzilo-b', row);",
      "frame.classList.toggle('konzilo-c', on);",
      "root.querySelector('.konzilo-d, [data-konzilo-main]');",
      '`<p class="konzilo-e" data-konzilo-x>`',
      '<div class={`kz-f konzilo-g-${kind}`}>',
      "new CustomEvent('konzilo-event');",
      "'var(--konzilo-h)'",
    ].join('\n');
    assert.deepEqual(foreignInCode(code), ['--konzilo-h', 'konzilo-a', 'konzilo-b', 'konzilo-c', 'konzilo-d', 'konzilo-e', 'konzilo-g-${kind}']);
  });
});
