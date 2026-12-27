// Which folders of a site are its npm workspaces, what there is made rather than written, and which
// changes to them make a developer's copy again.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';

import { remakesOf } from '../src/developer/remakes.js';
import { ignoredIn, workspacesOf } from '../src/site-workspaces.js';

const roots = [];
after(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

// A site's folder that holds `files`, each path to its text, and how to write one there.
function siteOf(files) {
  const site = mkdtempSync(join(tmpdir(), `konzilo-site-workspaces-${process.pid}-`));
  roots.push(site);
  const write = (path, text = '{}') => {
    mkdirSync(dirname(join(site, path)), { recursive: true });
    writeFileSync(join(site, path), text);
  };
  for (const [path, text] of Object.entries(files)) write(path, text);
  return { site, write };
}

test('finds the workspaces a package.json names, as npm does', () => {
  const { site } = siteOf(Object.fromEntries(['package.json', 'packages/a/package.json', 'packages/b/package.json', 'packages/a/node_modules/x/package.json', 'packages/none/readme.md', 'tools/deep/c/package.json'].map((path) => [path, '{}'])));
  const found = (workspaces) => workspacesOf(site, { workspaces });
  assert.deepEqual(found(['packages/*']), ['packages/a', 'packages/b']);
  assert.deepEqual(found({ packages: ['./packages/b/'] }), ['packages/b']);
  assert.deepEqual(found(['tools/**', 'packages/*', '!packages/b']), ['packages/a', 'tools/deep/c']);
  assert.deepEqual(found(['packages/*', '!packages/*', 'packages/a']), ['packages/a']);
  assert.deepEqual(found(['gone/*', '.', '']), []);
  for (const none of [undefined, null, 'packages/*', {}]) assert.deepEqual(found(none), []);
  assert.deepEqual(workspacesOf(site, {}), []);
});

test('tells what the site\'s .gitignore files name in its workspaces, whatever repository the folder is in', () => {
  const { site } = siteOf({ '.gitignore': '*.log\n', 'packages/a/.gitignore': '/lib/\n', 'packages/a/lib/x.js': '', 'packages/a/src/lib/x.js': '', 'packages/a/a.log': '', 'elsewhere/b.log': '' });
  assert.deepEqual([...ignoredIn(site, ['packages/a'])].sort(), ['packages/a/a.log', 'packages/a/lib']);
});

test('makes a developer\'s copy again for the package.json of a workspace, one that is new or gone too, and for no other change to one', () => {
  const { site, write } = siteOf({ 'package.json': '{"workspaces":["packages/*"]}', 'packages/a/package.json': '{}', 'src/data/package.json': '{}' });
  const remakes = remakesOf(site);
  assert.deepEqual(remakes(['content/posts/a.md', 'packages/a/src/index.js', 'src/data/package.json']), []);
  assert.deepEqual(remakes(['packages/a/package.json', 'packages/a/src/index.js']), ['packages/a/package.json']);
  write('packages/b/package.json');
  assert.deepEqual(remakes(['packages/b/package.json']), ['packages/b/package.json']);
  rmSync(join(site, 'packages/a'), { recursive: true });
  assert.deepEqual(remakes(['packages/a/package.json']), ['packages/a/package.json']);
  write('package.json', 'half wri');
  assert.deepEqual(remakes(['package.json', 'package-lock.json', 'src/x.js']), ['package.json', 'package-lock.json']);
});
