// A site's migration steps in a build (ADR 0091), with real Git repositories and the real intake
// command, and only Astro, Forgejo's save and who pushed what standing in: the steps a copy has not
// run yet run at the first build with the new code, over every current file, through the intake's
// checks, as one save by the migrator; a step that fails leaves the release and the source as they
// were, and says why; and a step run once is never run again.

import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { intakeCommand, siteBuild } from '../src/build/build.js';
import { buildControl } from '../src/build/record.js';
import { releases } from '../src/build/release.js';
import { contentRepository, sourceRepository } from '../src/build/repositories.js';
import { contentSteps, intakeCheck } from '../src/build/steps.js';
import { stepRunner } from '../src/migrations/steps.js';
import { siteDescription } from '../src/site-description.js';
import { ENDS_WITHIN } from './lib/astro.js';
import { sourcePost } from './lib/intake.js';

const run = promisify(execFile);
const core = fileURLToPath(new URL('../', import.meta.url));
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };
const description = {
  language: 'en_GB',
  types: {
    story: {
      label: 'Story',
      plural: 'Stories',
      collection: 'stories',
      address: '/{slug}/',
      elements: ['paragraph'],
      fields: { city: { label: 'City', type: 'string', control: 'text' }, country: { label: 'Country', type: 'string', control: 'text' } },
    },
  },
};
const noLfs = async (program, args, options) => (args[0] === 'lfs' ? { stdout: '' } : run(program, args, options));
const story = (slug, fields = {}, body = 'Text.') => sourcePost({ title: slug, slug, status: 'published', ...fields }, body);

const SPLIT = `export const posts = {
  story: ({ data, body }) => {
    if (typeof data.place !== 'string') return { data, body };
    const { place, ...rest } = data;
    const [city, country] = place.split(', ');
    return { data: { ...rest, city, country }, body };
  },
};`;

describe('a build with migration steps', () => {
  let folder;
  let count = 0;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), 'konzilo-build-steps-'));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  // A site whose source holds `files`, pushed by an Admin, and whose code holds `steps`, by name.
  const newSite = (files, steps = {}) => {
    const root = join(folder, `site-${(count += 1)}`);
    mkdirSync(root);
    const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: ENV });
    const bare = (name) => {
      const path = join(root, `${name}.git`);
      mkdirSync(path);
      git(path, 'init', '--quiet', '--bare', '--initial-branch=main');
      return path;
    };
    const remote = { source: bare('source'), content: bare('content') };
    const writing = join(root, 'writing');
    mkdirSync(writing);
    git(writing, 'init', '--quiet', '--initial-branch=main');
    git(writing, 'remote', 'add', 'origin', remote.source);
    // Who pushed each commit, as Forgejo's feed tells it.
    const pushers = {};
    const commit = (who, changes, message = 'A save') => {
      try {
        git(writing, 'pull', '--quiet', 'origin', 'main');
      } catch {
        // Nothing is pushed yet.
      }
      for (const [path, contents] of Object.entries(changes)) {
        mkdirSync(dirname(join(writing, path)), { recursive: true });
        writeFileSync(join(writing, path), contents);
      }
      git(writing, 'add', '--all');
      git(writing, '-c', 'user.name=Someone', '-c', 'user.email=someone@example.com', 'commit', '--quiet', `--message=${message}`);
      git(writing, 'push', '--quiet', 'origin', 'main');
      const sha = git(writing, 'rev-parse', 'HEAD').trim();
      pushers[sha] = who;
      return sha;
    };
    commit('admin', files);

    const siteFolder = join(root, 'site');
    mkdirSync(join(siteFolder, 'migrations'), { recursive: true });
    writeFileSync(join(siteFolder, 'site-description.json'), JSON.stringify(description));
    const code = (given) => {
      rmSync(join(siteFolder, 'migrations'), { recursive: true, force: true });
      mkdirSync(join(siteFolder, 'migrations'));
      for (const [name, text] of Object.entries(given)) writeFileSync(join(siteFolder, 'migrations', name), text);
    };
    code(steps);

    const access = { user: 'builder', token: 'a-token', home: root };
    const source = sourceRepository({ remote: `file://${remote.source}`, folder: join(root, 'source'), access, command: noLfs });
    const content = contentRepository({ remote: `file://${remote.content}`, folder: join(siteFolder, 'content'), access, command: noLfs });
    const control = buildControl(join(root, 'control'));
    const live = releases(join(root, 'public'));
    mkdirSync(join(root, 'public'));
    let built = 0;
    const astro = async () => {
      built += 1;
      const into = join(root, 'dist');
      rmSync(into, { recursive: true, force: true });
      mkdirSync(into);
      writeFileSync(join(into, 'index.html'), `built ${built}`);
      return into;
    };
    const rolesFolder = join(root, 'roles');
    mkdirSync(rolesFolder);
    const roles = {
      read: async () => {
        writeFileSync(join(rolesFolder, 'admins.json'), '["admin"]');
        writeFileSync(join(rolesFolder, 'reviewers.json'), '[]');
        writeFileSync(join(rolesFolder, 'pushers.json'), JSON.stringify(pushers));
        return { admins: join(rolesFolder, 'admins.json'), reviewers: join(rolesFolder, 'reviewers.json'), pushers: join(rolesFolder, 'pushers.json') };
      },
    };
    const intake = intakeCommand({ program: join(core, 'bin/konzilo-intake.js'), siteFolder, contentFolder: content.folder, environment: { PATH: process.env.PATH, HOME: root }, limit: ENDS_WITHIN });
    // Forgejo's save of many files in one commit, each against the version it was read at, refused
    // where the branch holds another, as its contents API refuses one.
    const saves = [];
    let conflicts = 0;
    const save = async ({ files, message }) => {
      git(writing, 'pull', '--quiet', 'origin', 'main');
      if (conflicts > 0) {
        conflicts -= 1;
        return { conflict: true };
      }
      for (const { path, sha } of files) {
        const held = (() => {
          try {
            return git(writing, 'rev-parse', `HEAD:${path}`).trim();
          } catch {
            return null;
          }
        })();
        if (held !== sha) return { conflict: true };
      }
      const made = commit('migrator', Object.fromEntries(files.map(({ path, text }) => [path, text])), message);
      saves.push({ sha: made, message, paths: files.map(({ path }) => path) });
      return { saved: true };
    };
    const site = siteDescription(description);
    const migrate = contentSteps({ runner: stepRunner({ siteFolder }), site: () => site, check: intakeCheck({ source, content, roles, intake, folder: join(root, 'check') }), save });
    const build = () => siteBuild({ site: 'a-site', origin: 'http://localhost:1', code: 'the code', source, content, roles, control, live, astro, intake, steps: migrate, warn: () => {} })();
    const shown = (ref, path) => git(remote.source, 'show', `${ref}:${path}`);
    return { build, control, live, commit, code, saves, shown, conflictOnce: () => {
      conflicts += 1;
    }, head: () => git(remote.source, 'rev-parse', 'main').trim(), published: (path) => execFileSync('cat', [join(siteFolder, 'content', path)], { encoding: 'utf8' }) };
  };

  test('runs a step at the first build with it, over every current post, as one save by the migrator, and leaves the history as it was', async () => {
    const site = newSite({
      'stories/aaaaaaaaaaaa.md': story('quay', { place: 'Gothenburg, Sweden' }),
      'stories/bbbbbbbbbbbb.md': story('draft', { status: 'draft', place: 'Oslo, Norway' }),
      'stories/cccccccccccc.md': story('later', { status: 'scheduled', date: '2030-01-01T08:00:00Z', place: 'Turku, Finland' }),
    }, { '0001-split-place.js': SPLIT });
    const before = site.head();
    const record = await site.build();
    assert.equal(record.reason, null);
    assert.equal(site.saves.length, 1);
    assert.match(site.saves[0].message, /0001-split-place/);
    assert.deepEqual(site.saves[0].paths.sort(), ['migrations.json', 'stories/aaaaaaaaaaaa.md', 'stories/bbbbbbbbbbbb.md', 'stories/cccccccccccc.md']);
    for (const [path, city] of [['stories/aaaaaaaaaaaa.md', 'Gothenburg'], ['stories/bbbbbbbbbbbb.md', 'Oslo'], ['stories/cccccccccccc.md', 'Turku']]) {
      assert.match(site.shown('main', path), new RegExp(`^city: ${city}$`, 'm'));
      assert.doesNotMatch(site.shown('main', path), /place:/);
      assert.match(site.shown(before, path), /place:/, 'the revision before the step is as it was');
    }
    assert.equal(site.shown('main', 'migrations.json'), '{\n  "step": 1\n}\n');
    assert.equal(record.source, site.head(), 'the build publishes what the steps saved');
    assert.match(site.published('stories/quay.md'), /city: "?Gothenburg/);

    await site.build();
    assert.equal(site.saves.length, 1, 'a step already run is not run again');
  });

  test('a copy whose source records a step reached runs only the steps after it, as after an archive\'s import', async () => {
    const site = newSite({ 'stories/aaaaaaaaaaaa.md': story('quay', { place: 'Gothenburg, Sweden' }), 'migrations.json': '{"step":1}\n' }, {
      '0001-split-place.js': SPLIT,
      '0002-upper.js': 'export const posts = { story: (post) => ({ ...post, data: { ...post.data, title: post.data.title.toUpperCase() } }) };',
    });
    await site.build();
    assert.match(site.saves[0].message, /0002-upper/);
    assert.doesNotMatch(site.saves[0].message, /0001-split-place/);
    assert.match(site.shown('main', 'stories/aaaaaaaaaaaa.md'), /place:/);
    assert.match(site.shown('main', 'stories/aaaaaaaaaaaa.md'), /title: "?QUAY"?/);
  });

  test('a step that throws leaves the release and the source as they were, says which step, file and why, and a save made meanwhile goes out once the step is put right', async () => {
    const site = newSite({ 'stories/aaaaaaaaaaaa.md': story('quay', { place: 'Gothenburg, Sweden' }) });
    const first = await site.build();
    assert.equal(first.reason, null);
    const release = site.live.current();
    site.code({ '0001-split-place.js': 'export const posts = { story: () => { throw new Error(\'no place to split\'); } };' });
    const head = site.head();
    const failed = await site.build();
    assert.equal(failed.outcome, 'failed');
    assert.equal(failed.reason.name, 'failure.migration-step');
    assert.deepEqual(failed.reason.values, { step: '0001-split-place', file: 'stories/aaaaaaaaaaaa.md', message: 'no place to split' });
    assert.match(failed.reason.reason, /0001-split-place.*stories\/aaaaaaaaaaaa\.md.*no place to split/);
    assert.equal(site.live.current(), release);
    assert.equal(site.head(), head);
    assert.equal(site.saves.length, 0);

    site.commit('admin', { 'stories/dddddddddddd.md': story('meanwhile', { place: 'Bergen, Norway' }) });
    assert.equal((await site.build()).reason.name, 'failure.migration-step');
    site.code({ '0001-split-place.js': SPLIT });
    const fixed = await site.build();
    assert.equal(fixed.reason, null);
    assert.notEqual(site.live.current(), release);
    assert.match(site.published('stories/meanwhile.md'), /city: "?Bergen/);
  });

  test('a step whose file the intake refuses leaves the source as it was, naming the step, the file and the refusal', async () => {
    const site = newSite({ 'stories/aaaaaaaaaaaa.md': story('quay') }, { '0001-bad-status.js': 'export const posts = { story: (post) => ({ ...post, data: { ...post.data, status: \'gone\' } }) };' });
    const head = site.head();
    const record = await site.build();
    assert.equal(record.reason.name, 'failure.migration-refused');
    assert.equal(record.reason.values.step, '0001-bad-status');
    assert.equal(record.reason.values.file, 'stories/aaaaaaaaaaaa.md');
    assert.equal(typeof record.reason.values.reason.name, 'string');
    assert.equal(site.head(), head);
  });

  test('a copy whose content is past every step the code has waits, since going back is a new step', async () => {
    const site = newSite({ 'stories/aaaaaaaaaaaa.md': story('quay'), 'migrations.json': '{"step":3}\n' }, { '0001-split-place.js': SPLIT });
    const record = await site.build();
    assert.equal(record.reason.name, 'failure.migration-ahead');
    assert.deepEqual(record.reason.values, { reached: 3, highest: 1 });
  });

  test('a save that another came before runs the steps again over the source as it then stands', async () => {
    const site = newSite({ 'stories/aaaaaaaaaaaa.md': story('quay', { place: 'Gothenburg, Sweden' }) }, { '0001-split-place.js': SPLIT });
    site.conflictOnce();
    const record = await site.build();
    assert.equal(record.reason, null);
    assert.equal(site.saves.length, 1);
    assert.match(site.shown('main', 'stories/aaaaaaaaaaaa.md'), /^city: Gothenburg$/m);
  });
});
