// Konzilo's built-in templates (ADR 0011): a site's folder with no templates of its own runs the
// site template's, from the release in use, and `konzilo eject` writes them into the folder as the
// site's own, which it runs from then on. Only the site template's files are written, its Starting
// Material (SITE-EXCEPTION.md, 2.1), never a file of the core, and every post keeps its standing:
// each that is valid on the built-in templates is valid on the files written, and a draft keeps
// the same refusals.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { BUILT_IN_TEMPLATES, ejectTemplates, holdsOwnTemplates, siteDescriptionFileOf, templateFiles, templatesOf } from '../src/built-in-templates.js';
import { demoSource } from '../src/demo-source.js';
import { intake } from '../src/intake/index.js';
import { readSiteDescription } from '../src/site-description.js';
import { namedImages, sourcePost } from './lib/intake.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const template = join(core, 'site-template/files');
const NOW = new Date('2026-11-03T12:00:00Z');

// Every file below `folder`, by its path from there, but for a repository's own at its top, which Git's
// maintenance changes in the background after a commit.
const filesIn = (folder) => readdirSync(folder, { withFileTypes: true })
  .filter((entry) => entry.name !== '.git')
  .flatMap((entry) => (entry.isDirectory() ? readdirSync(join(folder, entry.name), { recursive: true }).map((path) => join(entry.name, path)) : [entry.name]))
  .filter((path) => statSync(join(folder, path)).isFile())
  .sort();

// A site's folder as `konzilo new-site` leaves it: its own files, and no templates.
function siteFolder() {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-built-in-${process.pid}-`));
  writeFileSync(join(folder, 'package.json'), '{\n  "name": "lantern",\n  "private": true,\n  "engines": { "konzilo": "0.42" }\n}\n');
  writeFileSync(join(folder, '.env'), 'KONZILO_SITE=lantern\n');
  mkdirSync(join(folder, 'local-secrets'));
  writeFileSync(join(folder, 'local-secrets/account-password'), 'known\n');
  return folder;
}

describe('a site\'s folder', () => {
  let folder;
  before(() => {
    folder = siteFolder();
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  test('with no Astro configuration holds no templates of its own, and runs the built-in ones', () => {
    assert.equal(holdsOwnTemplates(folder), false);
    assert.equal(templatesOf(folder), BUILT_IN_TEMPLATES);
    assert.equal(siteDescriptionFileOf(folder), join(template, 'site-description.json'));
  });

  test('with one, by any name Astro reads it under, holds templates of its own', () => {
    for (const name of ['astro.config.mjs', 'astro.config.js', 'astro.config.ts', 'astro.config.mts']) {
      const own = mkdtempSync(join(tmpdir(), `konzilo-own-${process.pid}-`));
      try {
        writeFileSync(join(own, name), 'export default {};\n');
        assert.equal(holdsOwnTemplates(own), true, name);
        assert.equal(templatesOf(own), own, name);
        assert.equal(siteDescriptionFileOf(own), join(own, 'site-description.json'), name);
      } finally {
        rmSync(own, { recursive: true, force: true });
      }
    }
  });
});

describe('the built-in templates', () => {
  test('are the site template\'s files but what a site\'s folder holds of its own', () => {
    assert.equal(BUILT_IN_TEMPLATES, template);
    const files = templateFiles();
    assert.ok(files.includes('astro.config.mjs'));
    assert.ok(files.includes('site-description.json'));
    assert.ok(files.includes('src/layouts/Site.astro'));
    for (const own of ['package.json', '.env', 'gitignore', 'README.md', 'local-secrets/account-password', 'local-secrets/instance-password']) assert.equal(files.includes(own), false, own);
    assert.deepEqual(files, filesIn(template).filter((path) => !['package.json', '.env', 'gitignore', 'README.md'].includes(path) && !path.startsWith('local-secrets/')));
  });

  test('hold no placeholder, since a site runs them as they are', () => {
    for (const file of templateFiles()) assert.doesNotMatch(readFileSync(join(template, file), 'utf8'), /@[A-Z][A-Z0-9_]*@/, file);
  });
});

describe('konzilo eject', () => {
  let folder;
  let written;
  before(() => {
    folder = siteFolder();
    written = ejectTemplates(folder);
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  test('writes the built-in templates\' files into the site\'s folder, as they are, and says which', () => {
    assert.deepEqual(written, templateFiles());
    for (const file of templateFiles()) assert.deepEqual(readFileSync(join(folder, file)), readFileSync(join(template, file)), file);
    assert.equal(holdsOwnTemplates(folder), true);
    assert.equal(templatesOf(folder), folder);
  });

  test('changes none of the site\'s own files', () => {
    assert.equal(readFileSync(join(folder, 'package.json'), 'utf8'), '{\n  "name": "lantern",\n  "private": true,\n  "engines": { "konzilo": "0.42" }\n}\n');
    assert.equal(readFileSync(join(folder, '.env'), 'utf8'), 'KONZILO_SITE=lantern\n');
    assert.deepEqual(filesIn(folder), [...templateFiles(), '.env', 'local-secrets/account-password', 'package.json'].sort());
  });

  // What is written is Starting Material alone (SITE-EXCEPTION.md, 2.1): what the templates import
  // of the core's package stays in Konzilo's images, and no file of the core is copied.
  test('writes nothing copied from the core, but what the site template holds', () => {
    const coreFiles = new Map();
    for (const part of ['src', 'bin', 'compose']) {
      for (const file of filesIn(join(core, part))) coreFiles.set(readFileSync(join(core, part, file)).toString('base64'), `${part}/${file}`);
    }
    for (const file of written) {
      assert.ok(filesIn(template).includes(file), `${file} is the site template's`);
      assert.equal(coreFiles.get(readFileSync(join(folder, file)).toString('base64')), undefined, `${file} is a file of the core's`);
    }
  });

  test('refuses where the folder holds templates of its own, and writes nothing', () => {
    const before = filesIn(folder).map((file) => [file, readFileSync(join(folder, file), 'utf8')]);
    assert.throws(() => ejectTemplates(folder), { name: 'TemplatesRefusal', message: /^the site holds templates of its own already, by its astro\.config\.mjs: eject writes the built-in templates only into a site that runs them$/ });
    assert.deepEqual(filesIn(folder).map((file) => [file, readFileSync(join(folder, file), 'utf8')]), before);
  });

  test('refuses where a file it would write is there, naming it, and writes nothing', () => {
    const other = siteFolder();
    try {
      mkdirSync(join(other, 'src/components'), { recursive: true });
      writeFileSync(join(other, 'src/components/SearchPage.astro'), '<p>Mine</p>\n');
      writeFileSync(join(other, 'site-description.json'), '{}\n');
      assert.throws(() => ejectTemplates(other), { name: 'TemplatesRefusal', message: 'the site\'s folder holds site-description.json and src/components/SearchPage.astro, which eject would write over: move them away first' });
      assert.deepEqual(filesIn(other), ['.env', 'local-secrets/account-password', 'package.json', 'site-description.json', 'src/components/SearchPage.astro']);
      assert.equal(readFileSync(join(other, 'src/components/SearchPage.astro'), 'utf8'), '<p>Mine</p>\n');
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });

  // On a server the site's folder is a Git repository, which `konzilo update` pulls, so the files
  // written are committed there, where they then stay the site's (ADR 0013).
  test('commits the files it writes in the site\'s repository on a server, and on a developer\'s computer leaves that to them', () => {
    const git = (cwd, ...args) => spawnSync('git', ['-c', 'user.name=Site', '-c', 'user.email=site@example.com', ...args], { cwd, encoding: 'utf8' });
    for (const server of [true, false]) {
      const repository = siteFolder();
      try {
        if (server) writeFileSync(join(repository, 'server.env'), 'KONZILO_PUBLIC_HOST=www.example.com\n');
        writeFileSync(join(repository, '.gitignore'), '/server.env\n');
        git(repository, 'init', '--quiet', '--initial-branch=main');
        git(repository, 'add', '--all');
        git(repository, 'commit', '--quiet', '--message=Create the site');
        ejectTemplates(repository, { git: { name: 'Site', email: 'site@example.com' } });
        const log = git(repository, 'log', '--format=%s').stdout.trim().split('\n');
        const status = git(repository, 'status', '--porcelain').stdout;
        if (server) {
          assert.deepEqual(log, ['Write the built-in templates out as the site\'s own', 'Create the site']);
          assert.equal(status, '');
          assert.deepEqual(git(repository, 'show', '--name-only', '--format=', 'HEAD').stdout.trim().split('\n').sort(), [...templateFiles()].sort());
        } else {
          assert.deepEqual(log, ['Create the site']);
          assert.match(status, /^\?\? astro\.config\.mjs$/m);
        }
      } finally {
        rmSync(repository, { recursive: true, force: true });
      }
    }
  });

  // A commit that fails, here by a hook of the site's repository, leaves the site as it was.
  test('refuses on a server where Git cannot commit what it wrote, saying why, and leaves the site as it was', () => {
    const repository = siteFolder();
    const git = (...args) => spawnSync('git', ['-c', 'user.name=Site', '-c', 'user.email=site@example.com', ...args], { cwd: repository, encoding: 'utf8' });
    try {
      writeFileSync(join(repository, 'server.env'), 'KONZILO_PUBLIC_HOST=www.example.com\n');
      writeFileSync(join(repository, '.gitignore'), '/server.env\n');
      git('init', '--quiet', '--initial-branch=main');
      git('add', '--all');
      git('commit', '--quiet', '--message=Create the site');
      writeFileSync(join(repository, '.git/hooks/pre-commit'), '#!/bin/sh\necho "the site\'s hook refuses" >&2\nexit 1\n', { mode: 0o755 });
      const before = filesIn(repository);
      assert.throws(() => ejectTemplates(repository, { git: { name: 'Site', email: 'site@example.com' } }), { name: 'TemplatesRefusal', message: "Git could not commit the built-in templates in the site's repository, so eject wrote nothing: the site's hook refuses" });
      assert.deepEqual(filesIn(repository), before);
      assert.equal(git('status', '--porcelain').stdout, '');
      assert.deepEqual(git('log', '--format=%s').stdout.trim().split('\n'), ['Create the site']);
    } finally {
      rmSync(repository, { recursive: true, force: true });
    }
  });
});

// The proof that content keeps its standing: the intake, run on the built-in templates' demo
// content and on a draft saved with refusals, finds the same of every post with the site
// description the built-in templates run on and with the one written out.
describe('a site\'s content, after its templates are written out', () => {
  let folder;
  let running;
  before(() => {
    folder = siteFolder();
    ejectTemplates(folder);
    running = siteFolder();
  });
  after(() => {
    rmSync(folder, { recursive: true, force: true });
    rmSync(running, { recursive: true, force: true });
  });

  // A draft is checked where the live preview shows it, as the editor's form checks it as it is saved.
  const runOn = (description, files) => {
    const result = intake({ files, site: description, now: NOW, images: namedImages(), preview: files.map(({ path }) => path) });
    return {
      posts: result.posts.map(({ path, state, status, address }) => ({ path, state, status, address })),
      refusals: result.refusals.map((refusal) => JSON.stringify(refusal)).sort(),
      files: result.files.map(({ path, contents }) => [path, String(contents)]).sort(([a], [b]) => (a < b ? -1 : 1)),
    };
  };
  const builtIn = () => readSiteDescription(siteDescriptionFileOf(running));
  const ejected = () => readSiteDescription(siteDescriptionFileOf(folder));

  test('keeps every valid post of the built-in templates\' demo content valid, written alike', () => {
    const demo = (description) => demoSource(description, join(core, 'site-template/demo-content'), { now: NOW }).map(({ path, content }) => ({ path, contents: content }));
    const before = runOn(builtIn(), demo(builtIn()));
    const after = runOn(ejected(), demo(ejected()));
    assert.ok(before.posts.filter(({ state }) => state === 'live').length >= 10, 'the demo content publishes its posts');
    assert.deepEqual(before.refusals, [], 'every post of the demo content is valid');
    assert.deepEqual(after, before);
  });

  test('keeps a draft saved with refusals refused alike', () => {
    const draft = [{
      path: 'articles/half-written.md',
      contents: sourcePost({ title: 'Half written', status: 'draft', author: 'nobody-known' }, '![](../media/not-there.jpg)\n\n<script>alert(1)</script>'),
    }];
    const before = runOn(builtIn(), draft);
    assert.notDeepEqual(before.refusals, [], 'the draft is saved with refusals');
    assert.deepEqual(runOn(ejected(), draft), before);
  });
});

test('the core\'s package carries the built-in templates, so that the release\'s command writes them out', () => {
  const { files } = JSON.parse(readFileSync(join(core, 'package.json'), 'utf8'));
  assert.ok(files.includes('site-template/files'), files.join(', '));
  assert.ok(relative(core, BUILT_IN_TEMPLATES).startsWith('site-template/files'));
});
