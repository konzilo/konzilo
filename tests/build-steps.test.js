// A site's migration steps in a build (ADR 0091), with real Git repositories and the real intake
// command, and only Astro, Forgejo's save and who pushed what standing in: the steps a copy has not
// run yet run at the first build with the new code, over every current file, through the intake's
// checks, as one save by the migrator; a step that fails leaves the release and the source as they
// were, and says why; and a step run once is never run again.

import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { intakeCommand, siteBuild } from '../src/build/build.js';
import { buildControl } from '../src/build/record.js';
import { releases } from '../src/build/release.js';
import { contentRepository, sourceRepository } from '../src/build/repositories.js';
import { contentSteps, forgejoStepSave, intakeCheck } from '../src/build/steps.js';
import { stepRunner } from '../src/migrations/steps.js';
import { siteDescription } from '../src/site-description.js';
import { ENDS_WITHIN } from './lib/astro.js';
import { sourcePost } from './lib/intake.js';

const run = promisify(execFile);
const core = fileURLToPath(new URL('../', import.meta.url));
const BUILT_IN = join(core, 'site-template/files/site-description.json');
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
// The same site in two languages, each language's posts in a folder of its own.
const inTwo = {
  languages: ['en_GB', 'sv_SE'],
  types: { story: { ...description.types.story, address: { en_GB: '/{slug}/', sv_SE: '/sv/{slug}/' } } },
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
    folder = mkdtempSync(join(tmpdir(), `konzilo-build-steps-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  // A site whose source holds `files`, pushed by an Admin, and whose code holds `steps`, by name.
  const newSite = (files, steps = {}, declared = description, designSteps = undefined, builtIn = false) => {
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
    writeFileSync(join(siteFolder, 'site-description.json'), JSON.stringify(declared));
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
    let beforeSave = null;
    const save = async ({ files, message }) => {
      if (beforeSave) {
        const once = beforeSave;
        beforeSave = null;
        once();
      }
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
    const site = siteDescription(declared);
    const warned = [];
    const migrate = contentSteps({ runner: stepRunner({ siteFolder }), site: () => site, check: intakeCheck({ source, content, roles, intake, folder: join(root, 'check') }), save, designSteps, builtIn, warn: (line) => warned.push(line) });
    const build = () => siteBuild({ site: 'a-site', origin: 'http://localhost:1', code: 'the code', source, content, roles, control, live, astro, intake, steps: migrate, warn: () => {} })();
    const shown = (ref, path) => git(remote.source, 'show', `${ref}:${path}`);
    const remove = (who, path) => {
      git(writing, 'pull', '--quiet', 'origin', 'main');
      git(writing, 'rm', '--quiet', path);
      git(writing, '-c', 'user.name=Someone', '-c', 'user.email=someone@example.com', 'commit', '--quiet', '--message=A deletion');
      git(writing, 'push', '--quiet', 'origin', 'main');
      pushers[git(writing, 'rev-parse', 'HEAD').trim()] = who;
    };
    return { build, control, live, commit, code, saves, warned, shown, siteFolder, remove, conflictOnce: () => {
      conflicts += 1;
    }, beforeSave: (act) => {
      beforeSave = act;
    }, head: () => git(remote.source, 'rev-parse', 'main').trim(), published: (path) => execFileSync('cat', [join(siteFolder, 'content', path)], { encoding: 'utf8' }) };
  };

  test('runs a step at the first build with it, over every current post, as one save by the migrator, and leaves the history as it was', async () => {
    const site = newSite({
      'stories/aaaaaaaaaaaa.md': story('quay', { place: 'Gothenburg, Sweden' }),
      'stories/bbbbbbbbbbbb.md': story('draft', { status: 'draft', place: 'Oslo, Norway' }),
      'stories/cccccccccccc.md': story('later', { status: 'scheduled', date: '2030-01-01T08:00:00Z', place: 'Turku, Finland' }),
    }, { '0001-split-place.js': SPLIT });
    const before = site.head();
    site.control.building(true);
    const record = await site.build();
    assert.deepEqual(site.control.coming(), [site.head()], 'the build says that it has read what the steps saved');
    site.control.building(false);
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

  test('a step runs over every language\'s posts, each in its own language\'s folder', async () => {
    const site = newSite({
      'stories/en-GB/aaaaaaaaaaaa.md': story('quay', { place: 'Gothenburg, Sweden' }),
      'stories/sv-SE/aaaaaaaaaaaa.md': story('kajen', { place: 'Göteborg, Sverige' }),
    }, { '0001-split-place.js': SPLIT }, inTwo);
    const record = await site.build();
    assert.equal(record.reason, null);
    assert.deepEqual(site.saves[0].paths.sort(), ['migrations.json', 'stories/en-GB/aaaaaaaaaaaa.md', 'stories/sv-SE/aaaaaaaaaaaa.md']);
    assert.match(site.shown('main', 'stories/en-GB/aaaaaaaaaaaa.md'), /^city: Gothenburg$/m);
    assert.match(site.shown('main', 'stories/sv-SE/aaaaaaaaaaaa.md'), /^city: Göteborg$/m);
    assert.match(site.shown('main', 'stories/sv-SE/aaaaaaaaaaaa.md'), /^country: Sverige$/m);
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

  test('a file deleted between the checkout and the steps\' save runs the steps again over the source as it then stands', async () => {
    const site = newSite({
      'stories/aaaaaaaaaaaa.md': story('quay', { place: 'Gothenburg, Sweden' }),
      'stories/bbbbbbbbbbbb.md': story('gone', { place: 'Oslo, Norway' }),
    }, { '0001-split-place.js': SPLIT });
    site.beforeSave(() => site.remove('admin', 'stories/bbbbbbbbbbbb.md'));
    const record = await site.build();
    assert.equal(record.reason, null);
    assert.equal(site.saves.length, 1);
    assert.deepEqual(site.saves[0].paths.sort(), ['migrations.json', 'stories/aaaaaaaaaaaa.md']);
  });

  test('a link in the steps\' folder fails the build, naming it, and saves nothing', async () => {
    const site = newSite({ 'stories/aaaaaaaaaaaa.md': story('quay', { place: 'Gothenburg, Sweden' }) }, { '0001-split-place.js': SPLIT });
    symlinkSync('/etc/hosts', join(site.siteFolder, 'migrations', 'hosts.txt'));
    const head = site.head();
    const record = await site.build();
    assert.equal(record.reason.name, 'failure.migration-steps');
    assert.match(record.reason.values.detail, /migrations\/hosts\.txt is a link/);
    assert.equal(site.head(), head);
  });

  // A site's design (ADR 0100) is brought forward in the same save, before the site's own steps, which
  // are never given it.
  describe('the core\'s step for a design', () => {
    const INK = { release: '0.45', forward: ({ values: { '--kz-page-ink-light': ink, ...values }, ...rest }) => ({ ...rest, values: { ...values, ...(ink === undefined ? {} : { '--kz-page-text-light': ink }) } }) };
    const design = (values) => `${JSON.stringify({ konzilo: '0.44', values }, null, 2)}\n`;

    test('brings the design a site keeps forward at the first build, saved by the migrator, and never again', async () => {
      const site = newSite({ 'stories/aaaaaaaaaaaa.md': story('quay', { place: 'Gothenburg, Sweden' }), 'design/design.json': design({ '--kz-page-ink-light': '#222222' }) }, { '0001-split-place.js': SPLIT }, description, [INK]);
      const record = await site.build();
      assert.deepEqual([record.reason, record.refusals], [null, []]);
      assert.equal(site.saves.length, 1);
      assert.deepEqual(site.saves[0].paths.sort(), ['design/design.json', 'migrations.json', 'stories/aaaaaaaaaaaa.md']);
      assert.match(site.saves[0].message, /the core's migration step design-0\.45 and migration step 0001-split-place/);
      assert.deepEqual(JSON.parse(site.shown('main', 'design/design.json')).values, { '--kz-page-text-light': '#222222' });
      assert.deepEqual(JSON.parse(site.published('design/design.json')).values, { '--kz-page-text-light': '#222222' });
      await site.build();
      assert.equal(site.saves.length, 1);
    });

    test('that leaves a design with a fault fails the build, naming the step, and saves nothing', async () => {
      const site = newSite({ 'stories/aaaaaaaaaaaa.md': story('quay'), 'design/design.json': design({}) }, {}, description, [{ release: '0.45', forward: (given) => ({ ...given, values: { '--kz-page-text-light': 'red; blue' } }) }]);
      const head = site.head();
      const record = await site.build();
      assert.equal(record.reason?.name, 'failure.migration-refused');
      assert.equal(record.reason.values.step, 'design-0.45');
      assert.equal(record.reason.values.file, 'design/design.json');
      assert.equal(site.head(), head);
    });
  });

  // The core's own step for a site on the built-in templates (src/migrations/core-lists.js), whose site
  // description is Konzilo's: its lists take the names Konzilo has for its presentations.
  describe('the core\'s step for the post lists of a site on the built-in templates', () => {
    const builtIn = JSON.parse(readFileSync(BUILT_IN, 'utf8'));
    const LIST = '::post-list{type="article" presentation="list" date="true"}';
    const files = {
      'pages/aaaaaaaaaaaa.md': story('news', { date: '2026-10-01T08:00:00Z' }, LIST),
      'pages/bbbbbbbbbbbb.md': story('waiting', { status: 'draft' }, '::post-list{type="article" presentation="cards" columns="2"}'),
      'pages/cccccccccccc.md': story('later', { status: 'scheduled', date: '2030-01-01T08:00:00Z' }, LIST),
      'pages/dddddddddddd.md': story('about', { date: '2026-10-01T08:00:00Z' }),
      'pages-coming/eeeeeeeeeeee.md': story('about', { versionOf: 'dddddddddddd', status: 'scheduled', moment: '2030-01-01T08:00:00Z' }, LIST),
    };

    test('names them at the first build, in what is published, waits and is written, saved by the migrator, and never again', async () => {
      const site = newSite(files, {}, builtIn, undefined, true);
      const record = await site.build();
      assert.deepEqual([record.reason, record.refusals], [null, []]);
      assert.equal(site.saves.length, 1);
      assert.match(site.saves[0].message, /the core's migration step post-lists$/);
      assert.deepEqual(site.saves[0].paths.sort(), ['pages-coming/eeeeeeeeeeee.md', 'pages/aaaaaaaaaaaa.md', 'pages/bbbbbbbbbbbb.md', 'pages/cccccccccccc.md']);
      for (const path of ['pages/aaaaaaaaaaaa.md', 'pages/cccccccccccc.md', 'pages-coming/eeeeeeeeeeee.md']) assert.match(site.shown('main', path), /^::post-list\{type="article" presentation="rows"\}$/m, path);
      assert.match(site.shown('main', 'pages/bbbbbbbbbbbb.md'), /^::post-list\{type="article" presentation="cards"\}$/m);
      assert.match(site.published('pages/news.md'), /presentation="rows"/);
      await site.build();
      assert.equal(site.saves.length, 1);
    });

    test('stops no build for a post it leaves refused, which alone is refused, and takes along those beside it', async () => {
      const faulty = story('faulty', { date: '2026-10-01T08:00:00Z' }, `${LIST}\n\n::post-list{type="nothing"}`);
      const site = newSite({ 'pages/aaaaaaaaaaaa.md': files['pages/aaaaaaaaaaaa.md'], 'pages/ffffffffffff.md': faulty }, {}, builtIn, undefined, true);
      const refused = (record) => Object.entries(record.posts).filter(([, one]) => one.refusals?.length > 0).map(([path]) => path);
      const record = await site.build();
      assert.equal(record.reason, null);
      assert.deepEqual(refused(record), ['pages/ffffffffffff.md']);
      assert.deepEqual(site.saves.map(({ paths }) => paths), [['pages/aaaaaaaaaaaa.md']]);
      assert.equal(site.shown('main', 'pages/ffffffffffff.md'), faulty);
      assert.match(site.published('pages/news.md'), /presentation="rows"/);
      // Refused before the next build's step, which so has nothing to answer for, the post takes the names too.
      const next = await site.build();
      assert.deepEqual([next.reason, refused(next)], [null, ['pages/ffffffffffff.md']]);
      assert.match(site.shown('main', 'pages/ffffffffffff.md'), /presentation="rows"\}\n\n::post-list\{type="nothing"\}/);
      await site.build();
      assert.equal(site.saves.length, 2);
    });

    test('goes on beside a file another of the core\'s steps fails on, which is named by its path', async () => {
      const design = `${JSON.stringify({ konzilo: '0.44', values: {} })}\n`;
      const fails = [{ release: '0.45', forward: () => { throw new Error('no such value'); } }];
      const site = newSite({ 'pages/aaaaaaaaaaaa.md': files['pages/aaaaaaaaaaaa.md'], 'design/design.json': design }, {}, builtIn, fails, true);
      const record = await site.build();
      assert.equal(record.reason, null);
      assert.deepEqual(site.saves.map(({ paths }) => paths), [['pages/aaaaaaaaaaaa.md']]);
      const said = 'design/design.json: the upgrade’s step ‘design’ failed on this file, so it was left as it was: no such value';
      assert.equal(site.saves[0].message.split('\n').at(-1), said);
      assert.deepEqual(site.warned, [said]);
      await site.build();
      assert.deepEqual([site.saves.length, site.warned], [1, [said, said]]);
    });

    test('leaves the lists of a site with a description of its own as they are', async () => {
      const own = { ...builtIn, presentations: { list: { label: 'List', options: { date: { label: 'Date', type: 'boolean', control: 'toggle' } } } } };
      const site = newSite({ 'pages/aaaaaaaaaaaa.md': files['pages/aaaaaaaaaaaa.md'] }, {}, own);
      const record = await site.build();
      assert.deepEqual([record.reason, record.refusals, site.saves], [null, [], []]);
      assert.match(site.published('pages/news.md'), /presentation="list" date="true"/);
    });
  });

  // The core's own step (src/migrations/core-steps.js): the publisher's country, once a text in each
  // language, becomes its two-letter code, one in every language, at the first build with the core
  // that holds it, in the migrator's save, whether or not the site has steps of its own; what no name
  // gives is left empty and named in the save's message, and the intake warns of a postal address
  // without its country at every build until one is chosen.
  describe('the core\'s step for the publisher\'s country', () => {
    const settings = (country) => `${JSON.stringify({ title: 'The Lantern', search: { publisher: { name: 'The Lantern AB', locality: 'Gothenburg', country } } }, null, 2)}\n`;
    const country = (site) => JSON.parse(site.shown('main', 'settings.json')).search.publisher.country;

    test('turns a name into its code at the first build, saved by the migrator, and never again', async () => {
      const site = newSite({ 'stories/aaaaaaaaaaaa.md': story('quay'), 'settings.json': settings('Sweden') });
      const record = await site.build();
      assert.equal(record.reason, null);
      assert.equal(site.saves.length, 1);
      assert.deepEqual(site.saves[0].paths, ['settings.json'], 'the record of the site\'s steps is the site\'s own');
      assert.match(site.saves[0].message, /publisher-country/);
      assert.equal(country(site), 'SE');
      assert.equal(JSON.parse(site.shown('main', 'settings.json')).search.publisher.locality, 'Gothenburg', 'and the rest as it was');
      assert.match(site.published('settings.json'), /"country": "SE"/);
      assert.deepEqual(record.warnings, []);
      await site.build();
      assert.equal(site.saves.length, 1, 'a code is left as it is');
    });

    test('turns each language\'s name into the one code they give, stored once, beside the site\'s own steps in one save', async () => {
      const site = newSite({ 'stories/en-GB/aaaaaaaaaaaa.md': story('quay', { place: 'Gothenburg, Sweden' }), 'settings.json': settings({ en_GB: 'Sweden', sv_SE: ' sverige ' }) }, { '0001-split-place.js': SPLIT }, inTwo);
      const record = await site.build();
      assert.equal(record.reason, null);
      assert.equal(site.saves.length, 1);
      assert.deepEqual(site.saves[0].paths.sort(), ['migrations.json', 'settings.json', 'stories/en-GB/aaaaaaaaaaaa.md']);
      assert.match(site.saves[0].message, /publisher-country/);
      assert.match(site.saves[0].message, /0001-split-place/);
      assert.equal(country(site), 'SE');
    });

    for (const [what, given, values] of [
      ['a name that gives no code', 'Lantern Bay', 'Lantern Bay'],
      ['two languages that give different codes', { en_GB: 'Norway', sv_SE: 'Sverige' }, 'Norway’ and ‘Sverige'],
    ]) {
      test(`leaves the country empty for ${what}, naming it in the save's message, and warns at every build until a country is chosen`, async () => {
        const site = newSite({ 'stories/en-GB/aaaaaaaaaaaa.md': story('quay'), 'settings.json': settings(given) }, {}, inTwo);
        const record = await site.build();
        assert.equal(record.reason, null);
        assert.equal(site.saves.length, 1);
        assert.equal(country(site), undefined);
        assert.equal(JSON.parse(site.shown('main', 'settings.json')).search.publisher.name, 'The Lantern AB');
        assert.match(site.saves[0].message, new RegExp(values));
        const warned = (one) => one.warnings.filter(({ setting }) => setting === 'search.publisher.country').map(({ file, name }) => [file, name]);
        assert.deepEqual(warned(record), [['settings.json', 'warning.publisher-country-missing']], 'once, as the intake warns at every build');
        assert.deepEqual(warned(await site.build()), [['settings.json', 'warning.publisher-country-missing']], 'and at the next');
        assert.equal(site.saves.length, 1);
      });
    }
  });
});

describe('the steps\' failures as a build names them', () => {
  let folder;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-steps-named-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  const failed = (told) => contentSteps({
    runner: { steps: () => [{ number: 1, name: '0001-a', file: '/x/0001-a.mjs' }], forward: async () => ({ failed: told }) },
    site: () => ({}),
    check: async () => [],
    save: async () => ({ saved: true }),
  })({ folder, versions: {}, previous: null });

  test('a step is named with the file it failed on, or its own file', async () => {
    const { failure } = await failed({ step: '0001-a', file: 'migrations/0001-a.mjs', message: 'Unexpected end of input' });
    assert.equal(failure.name, 'failure.migration-step');
    assert.deepEqual(failure.values, { step: '0001-a', file: 'migrations/0001-a.mjs', message: 'Unexpected end of input' });
  });

  test('steps whose process ended before it named one are named as the steps, with why', async () => {
    const { failure } = await failed({ step: null, file: 'migrations', message: 'the steps\' process ended without an answer' });
    assert.equal(failure.name, 'failure.migration-steps');
    assert.deepEqual(failure.values, { detail: 'the steps\' process ended without an answer' });
    assert.doesNotMatch(failure.reason, /null/);
  });
});

describe('the migrator\'s save through Forgejo', () => {
  // A Forgejo that answers each save with the next of `statuses`, and keeps what it was sent.
  const forgejoOf = async (statuses) => {
    const asked = [];
    const server = createServer((incoming, outgoing) => {
      let body = '';
      incoming.on('data', (chunk) => {
        body += chunk;
      });
      incoming.on('end', () => {
        asked.push({ method: incoming.method, url: incoming.url, authorization: incoming.headers.authorization, body: JSON.parse(body) });
        outgoing.writeHead(statuses.shift() ?? 201, { 'content-type': 'application/json' });
        outgoing.end('{}');
      });
    });
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    return { asked, address: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((go) => server.close(go)) };
  };
  const files = [{ path: 'stories/aaaaaaaaaaaa.md', text: 'Brought forward.', sha: 'abc' }, { path: 'migrations.json', text: '{"step":1}\n', sha: null }];

  test('saves every file in one commit, each against the version the steps read, with the migrator\'s credential', async () => {
    const forgejo = await forgejoOf([201]);
    try {
      const answer = await forgejoStepSave({ forgejo: forgejo.address, repository: 'org/source', token: 'migrator-token', pause: async () => {} })({ files, message: 'Bring the content forward by migration step 0001-a' });
      assert.deepEqual(answer, { saved: true });
      assert.equal(forgejo.asked.length, 1);
      const [{ method, url, authorization, body }] = forgejo.asked;
      assert.deepEqual([method, url, authorization], ['POST', '/api/v1/repos/org/source/contents', 'token migrator-token']);
      assert.equal(body.branch, 'main');
      assert.equal(body.message, 'Bring the content forward by migration step 0001-a');
      assert.deepEqual(body.files, [
        { operation: 'update', path: 'stories/aaaaaaaaaaaa.md', sha: 'abc', content: Buffer.from('Brought forward.').toString('base64') },
        { operation: 'create', path: 'migrations.json', content: Buffer.from('{"step":1}\n').toString('base64') },
      ]);
    } finally {
      await forgejo.close();
    }
  });

  test('a version out of date, a file made since and a file deleted since are another save that came first', async () => {
    for (const status of [404, 409, 422]) {
      const forgejo = await forgejoOf([status]);
      try {
        assert.deepEqual(await forgejoStepSave({ forgejo: forgejo.address, repository: 'org/source', token: 't', pause: async () => {} })({ files, message: 'm' }), { conflict: true }, String(status));
      } finally {
        await forgejo.close();
      }
    }
  });

  test('a save Forgejo could not take just now is made again, and one it never takes says so', async () => {
    const again = await forgejoOf([503, 201]);
    try {
      assert.deepEqual(await forgejoStepSave({ forgejo: again.address, repository: 'org/source', token: 't', pause: async () => {} })({ files, message: 'm' }), { saved: true });
      assert.equal(again.asked.length, 2);
    } finally {
      await again.close();
    }
    const never = await forgejoOf([500, 500, 500, 500]);
    try {
      await assert.rejects(forgejoStepSave({ forgejo: never.address, repository: 'org/source', token: 't', pause: async () => {} })({ files, message: 'm' }), /Forgejo answered 500 to the migrator's save of stories\/aaaaaaaaaaaa\.md, migrations\.json/);
    } finally {
      await never.close();
    }
  });
});
