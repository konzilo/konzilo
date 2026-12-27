// An update's trial build (ADR 0013), with real Git repositories, the real build and the real
// intake, and only Astro standing in: a copy of the live site built by the new version beside it, and
// the pages the new version's first build then takes over.

import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { siteBuild } from '../src/build/build.js';
import { ASTRO_CACHE, provenPages } from '../src/build/proven.js';
import { buildControl } from '../src/build/record.js';
import { releases } from '../src/build/release.js';
import { contentRepository, sourceRepository } from '../src/build/repositories.js';
import { codeOf, siteCommands } from '../src/build/site-commands.js';
import { contentSteps } from '../src/build/steps.js';
import { stepRunner } from '../src/migrations/steps.js';
import { readSiteDescription } from '../src/site-description.js';
import { NotTried, trialBuild } from '../src/trial/build.js';
import { handOver } from '../src/trial/hand-over.js';
import { lostOn } from '../src/trial/lost.js';
import { whileBuildsHeld } from '../src/trial/copy.js';
import { worseSaid } from '../src/trial/verdict.js';
import { ENDS_WITHIN } from './lib/astro.js';
import { sourcePost } from './lib/intake.js';

const run = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };
// Git LFS is the builder's, and no file here needs it.
const noLfs = async (program, args, options) => (args[0] === 'lfs' ? { stdout: '' } : run(program, args, options));
const description = (elements = ['paragraph']) => ({
  language: 'en_GB',
  types: { story: { label: 'Article', plural: 'Articles', collection: 'articles', address: '/{slug}/', elements, fields: {} } },
});
const post = (slug, body = 'Text.') => sourcePost({ title: slug, slug, status: 'published' }, body);
const env = { PATH: process.env.PATH, KONZILO_SITE: 'a-site', KONZILO_ORIGIN: 'https://example.org', KONZILO_ADMIN_ORIGIN: 'https://admin.example.org' };

let folder;
let count = 0;
before(() => {
  folder = mkdtempSync(join(tmpdir(), `konzilo-trial-build-${process.pid}-`));
});
after(() => rmSync(folder, { recursive: true, force: true }));

// Astro standing in, over the site's code in `site`: a page for each published article, at its
// address, and a start page, with the image versions its cache keeps; `without` leaves pages out,
// `files` adds others, by their paths, and `fails` breaks it.
const astroIn = (site, seen, { without = [], redirects = '', files = {}, fails = null } = {}) => async () => {
  seen.astro += 1;
  if (fails) throw new Error(fails);
  const built = join(site, 'dist');
  rmSync(built, { recursive: true, force: true });
  mkdirSync(built);
  writeFileSync(join(built, 'index.html'), 'start');
  writeFileSync(join(built, '_redirects'), redirects);
  for (const name of readdirSync(join(site, 'content/articles')).map((file) => basename(file, '.md'))) {
    if (without.includes(name)) continue;
    mkdirSync(join(built, name));
    writeFileSync(join(built, name, 'index.html'), readFileSync(join(site, 'content/articles', `${name}.md`)));
  }
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(built, path)), { recursive: true });
    writeFileSync(join(built, path), contents);
  }
  mkdirSync(join(site, ASTRO_CACHE), { recursive: true });
  writeFileSync(join(site, ASTRO_CACHE, `made-${seen.astro}`), 'an image version');
  return built;
};

// A live site with `files` in its source, built once: its folders as the live builder has them, the
// site's folder beside them, and `build(more)`, one more build of it by the builder. `astro`: what
// Astro standing in makes of it.
async function liveSite(files, { described = description(), astro = {} } = {}) {
  const at = join(folder, `site-${(count += 1)}`);
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: ENV });
  for (const name of ['source', 'content']) {
    mkdirSync(join(at, `${name}.git`), { recursive: true });
    git(join(at, `${name}.git`), 'init', '--quiet', '--bare', '--initial-branch=main');
  }
  const writing = join(at, 'writing');
  mkdirSync(writing);
  git(writing, 'init', '--quiet', '--initial-branch=main');
  git(writing, 'remote', 'add', 'origin', join(at, 'source.git'));
  // Saves files, each with its contents, or null for one taken away.
  const save = (changes) => {
    for (const [path, contents] of Object.entries(changes)) {
      if (contents === null) rmSync(join(writing, path));
      else {
        mkdirSync(dirname(join(writing, path)), { recursive: true });
        writeFileSync(join(writing, path), contents);
      }
    }
    git(writing, 'add', '--all');
    git(writing, '-c', 'user.name=Someone', '-c', 'user.email=someone@example.com', 'commit', '--quiet', '--message=A save');
    git(writing, 'push', '--quiet', 'origin', 'main');
  };
  save(files);
  // The site's folder, and the core it runs.
  const site = join(at, 'site');
  const core = join(at, 'core');
  for (const one of [site, core]) mkdirSync(one);
  writeFileSync(join(site, 'site-description.json'), JSON.stringify(described));
  writeFileSync(join(core, 'package.json'), '{ "version": "1.0.0" }');
  const live = { work: join(at, 'live/work'), control: join(at, 'live/control'), public: join(at, 'live/public') };
  for (const one of [join(live.work, 'site'), join(live.work, 'roles'), live.control, live.public]) mkdirSync(one, { recursive: true });
  await cp(site, join(live.work, 'site'), { recursive: true });
  for (const [name, text] of [['admins', '[]'], ['reviewers', '[]'], ['pushers', '{}'], ['unconfirmed', '[]']]) writeFileSync(join(live.work, 'roles', `${name}.json`), text);
  const role = (name) => join(live.work, 'roles', `${name}.json`);
  const seen = { astro: 0, warned: [] };
  const access = { user: '', token: '', home: at };
  const control = buildControl(live.control);
  const build = (more = {}) => {
    const code = codeOf(site, core);
    const proven = provenPages({ work: live.work, siteFolder: join(live.work, 'site'), code });
    return siteBuild({
      site: 'a-site',
      origin: env.KONZILO_ORIGIN,
      code,
      source: sourceRepository({ remote: `file://${at}/source.git`, folder: join(live.work, 'source'), access, command: noLfs }),
      content: contentRepository({ remote: `file://${at}/content.git`, folder: join(live.work, 'site/content'), access, command: noLfs }),
      roles: { read: async () => ({ admins: role('admins'), reviewers: role('reviewers'), pushers: role('pushers'), unconfirmed: role('unconfirmed') }) },
      control,
      live: releases(live.public),
      intake: siteCommands({ work: live.work, limit: ENDS_WITHIN, env, program: join(root, 'bin/konzilo-intake.js') }).intake,
      astro: astroIn(join(live.work, 'site'), seen, astro),
      handed: proven,
      warn: (words) => seen.warned.push(words),
      ...more,
    })();
  };
  await build();
  return { at, site, core, live, seen, save, build, control, logged: () => readFileSync(join(live.control, 'build-log.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)) };
}

// The trial of `it`, whose site's folder may have changed since, with Astro standing in as `astro`
// says, and `reads` changing what the new version's intake reports: its result, with `seen` what it
// ran, and `said` the verdict in words.
async function trialOf(it, { astro = {}, reads = () => {}, ...more } = {}) {
  const work = join(it.at, `trial-${(count += 1)}`);
  const seen = { astro: 0, warned: [] };
  const siteFolder = join(work, 'site');
  const { intake } = siteCommands({ work, limit: ENDS_WITHIN, env, program: join(root, 'bin/konzilo-intake.js') });
  const result = await trialBuild({
    work,
    site: it.site,
    live: it.live,
    env,
    limit: ENDS_WITHIN,
    core: it.core,
    commands: {
      intake: async (...given) => {
        const ran = await intake(...given);
        reads(ran.report);
        return ran;
      },
      astro: astroIn(siteFolder, seen, astro),
    },
    prepare: async () => cp(join(it.site, 'site-description.json'), join(siteFolder, 'site-description.json')),
    configure: async () => {},
    describe: () => readSiteDescription(join(siteFolder, 'site-description.json')),
    sources: async () => [],
    gitCommand: noLfs,
    log: (words) => seen.warned.push(words),
    ...more,
  });
  return { ...result, work, seen, said: result.worse.map(worseSaid) };
}

const LIVE = { 'articles/aaaaaaaaaaaa.md': post('first'), 'articles/bbbbbbbbbbbb.md': post('second') };

test('builds a copy of the live site by the new version, passes one that is no worse, and leaves the live site as it was', async () => {
  const it = await liveSite(LIVE);
  const before = { record: readFileSync(join(it.live.control, 'published.json'), 'utf8'), release: releases(it.live.public).current(), log: it.logged().length };
  let let_go = false;
  const trial = await trialOf(it, { onCopied: () => {
    let_go = !it.control.buildsHeld();
  } });
  assert.deepEqual(trial.said, []);
  assert.equal(trial.seen.astro, 1);
  assert.deepEqual(Object.keys(trial.proven.posts).sort(), ['articles/aaaaaaaaaaaa.md', 'articles/bbbbbbbbbbbb.md']);
  assert.ok(let_go, 'the live site\'s builds go on once the copy is taken');
  assert.deepEqual({ record: readFileSync(join(it.live.control, 'published.json'), 'utf8'), release: releases(it.live.public).current(), log: it.logged().length }, before);
  assert.deepEqual(Object.keys(trial.times), ['copy', 'prepare', 'configure', 'build', 'sources']);
});

test('fails a version under which a published post is refused, naming the post and why, and passes it where the live site refuses it alike', async () => {
  const it = await liveSite({ ...LIVE, 'articles/cccccccccccc.md': post('third', '## A heading\n\nText.') }, { described: description(['paragraph', 'heading']) });
  assert.equal(it.control.record().posts['articles/cccccccccccc.md'].state, 'live');
  writeFileSync(join(it.site, 'site-description.json'), JSON.stringify(description(['paragraph'])));
  const trial = await trialOf(it);
  assert.equal(trial.said.length, 1, trial.said.join('\n'));
  assert.match(trial.said[0], /^articles\/cccccccccccc\.md, which the live site shows, is refused: /);
  assert.equal(trial.worse[0].post.title, 'third');
  const alike = await liveSite({ ...LIVE, 'articles/cccccccccccc.md': post('third', '## A heading\n\nText.') });
  assert.equal(alike.control.record().posts['articles/cccccccccccc.md'].state, 'refused');
  assert.deepEqual((await trialOf(alike)).said, []);
});

// A version whose own site description names a list otherwise, on a site that runs its templates.
test('passes a version that names a site\'s lists by the core\'s step where the site runs the built-in templates, and fails it where the lists are the site\'s own', async () => {
  const own = description(['paragraph', 'post-list']);
  const it = await liveSite({ ...LIVE, 'articles/cccccccccccc.md': post('third', '::post-list{type="story" presentation="list" date="true"}') }, { described: { ...own, presentations: { list: { label: 'List', options: { date: { label: 'Date', type: 'boolean', control: 'toggle' } } } } } });
  assert.equal(it.control.record().posts['articles/cccccccccccc.md'].state, 'live');
  writeFileSync(join(it.site, 'site-description.json'), JSON.stringify(own));
  const trial = await trialOf(it);
  assert.deepEqual(trial.said, []);
  assert.match(readFileSync(join(trial.work, 'site/content/articles/third.md'), 'utf8'), /^::post-list\{type="story" presentation="rows"\}$/m);
  writeFileSync(join(it.site, 'astro.config.mjs'), 'export default {};\n');
  assert.match((await trialOf(it)).said.join('\n'), /^articles\/cccccccccccc\.md, which the live site shows, is refused: .*the site has no presentation ‘list’/);
});

// What such a rule comes to, no build says and no comparison of the pages' addresses shows.
test('tells whoever updates the site of each former class and custom property in its own files, and of each package made for the core by its former name, and holds none of it against the version', async () => {
  const it = await liveSite(LIVE);
  const told = [];
  assert.deepEqual((await trialOf(it, { tell: (line) => told.push(line) })).said, []);
  assert.deepEqual(told, []);
  mkdirSync(join(it.site, 'src'), { recursive: true });
  writeFileSync(join(it.site, 'src/own.css'), '.konzilo-form { color: var(--kz-text); }\n');
  assert.deepEqual((await trialOf(it, { tell: (line) => told.push(line) })).said, []);
  assert.equal(told[0], 'src/own.css:1: warning: the class konzilo-form is kz-form now');
  assert.equal(told.length, 2, told.join('\n'));
  writeFileSync(join(it.site, 'package-lock.json'), '{ "packages": { "node_modules/acme-cards": { "version": "1.2.0", "peerDependencies": { "@kntnt/konzilo": ">=0.41" } } } }\n');
  assert.deepEqual((await trialOf(it, { tell: (line) => told.push(line) })).said, []);
  assert.match(told.at(-1), /^package-lock\.json:1: warning: the package acme-cards 1\.2\.0 is made for @kntnt\/konzilo, /);
});

test('fails a version that loses an address, but where its redirects lead on from it', async () => {
  const it = await liveSite(LIVE);
  assert.deepEqual((await trialOf(it, { astro: { without: ['second'] } })).said, ['/second/, which the live site answers, has no page, and nothing leads on from it']);
  assert.deepEqual((await trialOf(it, { astro: { without: ['second'], redirects: '/second/ /first/ 301\n' } })).said, []);
  assert.deepEqual((await trialOf(it, { astro: { without: ['second'], redirects: '/second/ 410\n' } })).said, []);
});

test('fails a version that loses a feed, a page\'s Markdown or a redirect, and passes one that names the build\'s own files otherwise', async () => {
  const made = { redirects: '/old/ /first/ 301\n/p?id=12 /first/ 301\n', files: { 'feed/index.rss': 'a feed', 'first.md': 'Text.', '_astro/card.aaaaaaaa.css': 'a' } };
  const it = await liveSite(LIVE, { astro: made });
  const files = { ...made.files, '_astro/card.bbbbbbbb.css': 'b' };
  delete files['_astro/card.aaaaaaaa.css'];
  assert.deepEqual((await trialOf(it, { astro: { ...made, files } })).said, []);
  assert.deepEqual((await trialOf(it)).said, ['4 addresses the live site answers have no page, and nothing leads on from them: /feed/, /first.md, /old/ and /p?id=12']);
});

// The live site's builds fail, and the new version is what mends them.
const breaks = (words) => async () => {
  throw new Error(words);
};

test('passes a version that builds a site whose own builds fail, though its editor has since taken a post away', async () => {
  for (const [name, more] of [['failure.not-built', { astro: breaks('Card.astro: Expected ">"') }], ['failure.check-broke', { intake: breaks('the check broke') }]]) {
    const it = await liveSite(LIVE);
    it.save({ 'articles/bbbbbbbbbbbb.md': null, 'articles/dddddddddddd.md': post('fourth') });
    assert.equal((await it.build(more)).reason.name, name);
    const trial = await trialOf(it);
    assert.deepEqual(trial.said, [], name);
    assert.deepEqual(Object.keys(trial.proven.posts).sort(), ['articles/aaaaaaaaaaaa.md', 'articles/dddddddddddd.md']);
    // One it loses though nobody has touched it is still told of.
    assert.deepEqual((await trialOf(it, { astro: { without: ['first'] } })).said, ['/first/, which the live site answers, has no page, and nothing leads on from it'], name);
  }
});

test('fails a version that reads a post nobody has touched as none to show, though the site\'s own builds fail', async () => {
  const it = await liveSite(LIVE);
  it.save({ 'articles/bbbbbbbbbbbb.md': post('second', 'Another text.') });
  await it.build({ intake: breaks('the check broke') });
  const reads = ({ posts }) => {
    for (const one of posts) Object.assign(one, { state: 'off', shown: false });
  };
  assert.deepEqual((await trialOf(it, { reads })).said, ['articles/aaaaaaaaaaaa.md, which the live site shows, is no longer there']);
});

// Has the last save of `it` be an Admin's, as the role check learned it, without which the site takes no
// change of its settings.
function byAdmin(it) {
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: join(it.at, 'writing'), encoding: 'utf8', env: ENV }).trim();
  writeFileSync(join(it.live.work, 'roles/admins.json'), '["admin"]');
  writeFileSync(join(it.live.work, 'roles/pushers.json'), JSON.stringify({ [commit]: 'admin' }));
}

test('fails a version that alone refuses the settings an Admin saved, and passes it where the live site refuses them too', async () => {
  const it = await liveSite(LIVE);
  const reads = ({ refusals }) => refusals.push({ file: 'settings.json', setting: 'colours', reason: 'the setting is not one the site has', message: 'settings.json: refused' });
  it.save({ 'settings.json': '{}' });
  await it.build();
  assert.deepEqual(it.control.record().refusals.map(({ file }) => file), ['settings.json']);
  assert.deepEqual((await trialOf(it, { reads })).said, []);
  byAdmin(it);
  await it.build();
  assert.deepEqual(it.control.record().refusals, []);
  assert.deepEqual((await trialOf(it, { reads })).said, ['settings.json, which the live site takes, is refused: the setting is not one the site has']);
});

test('passes a version where a post has since become the page for addresses not found', async () => {
  const it = await liveSite(LIVE);
  it.save({ 'settings.json': JSON.stringify({ notFound: { page: 'bbbbbbbbbbbb' } }) });
  byAdmin(it);
  await it.build({ astro: breaks('Card.astro: Expected ">"') });
  const trial = await trialOf(it);
  assert.equal(existsSync(join(trial.work, 'site/content/not-found.md')), true);
  assert.deepEqual(trial.said, []);
});

test('fails a version whose design does not build, with the build\'s own reason, and makes nothing to take over', async () => {
  const it = await liveSite(LIVE);
  const trial = await trialOf(it, { astro: { fails: 'Card.astro: Expected ">" but found "class"' } });
  assert.equal(trial.worse.length, 1);
  assert.equal(trial.worse[0].reason.name, 'failure.not-built');
  assert.match(trial.said[0], /Card\.astro: Expected ">" but found "class"/);
  assert.equal(trial.made, null);
});

test('fails a version whose code cannot be prepared or whose editor cannot be configured, saying which, but tries none where the packages could not be fetched', async () => {
  const it = await liveSite(LIVE);
  const thrown = (error) => async () => {
    throw error;
  };
  assert.deepEqual((await trialOf(it, { prepare: thrown(new Error('the site lists astro among its packages')) })).said, ['the site\'s code could not be prepared: the site lists astro among its packages']);
  assert.deepEqual((await trialOf(it, { configure: thrown(Object.assign(new Error('Command failed'), { stderr: 'site-description.json: types.story has no label\n' })) })).said, ['the editor could not be configured from the site\'s description: site-description.json: types.story has no label']);
  await assert.rejects(trialOf(it, { prepare: thrown(new NotTried('npm error code ENOTFOUND')) }), NotTried);
  assert.equal(it.control.buildsHeld(), false);
});

test('hands its pages to the new version\'s first build, which takes them where nothing has been saved since, and builds by itself where something has', async () => {
  const it = await liveSite(LIVE);
  // The new version: other code, which a build would build the site anew for.
  writeFileSync(join(it.core, 'package.json'), '{ "version": "1.0.1" }');
  const trial = await trialOf(it);
  await handOver({ work: trial.work, to: it.live.work, control: it.live.control, made: trial.made, since: 0 });
  assert.equal(it.seen.astro, 1);
  const record = await it.build();
  assert.equal(it.seen.astro, 1, 'Astro did not run again');
  assert.equal(it.logged().at(-1).trial, 'taken');
  assert.deepEqual(record.release.fingerprint, trial.made.fingerprint);
  assert.equal(readFileSync(join(it.live.public, 'current/pages/first/index.html'), 'utf8').includes('Text.'), true);
  assert.equal(existsSync(join(it.live.work, 'trial')), false, 'they go once a build has been made');

  writeFileSync(join(it.core, 'package.json'), '{ "version": "1.0.2" }');
  const next = await trialOf(it);
  await handOver({ work: next.work, to: it.live.work, control: it.live.control, made: next.made, since: 0 });
  it.save({ 'articles/dddddddddddd.md': post('fourth') });
  await it.build();
  assert.equal(it.seen.astro, 2);
  assert.equal(it.logged().at(-1).trial, 'content');
  assert.ok(existsSync(join(it.live.public, 'current/pages/fourth/index.html')));
  assert.equal(existsSync(join(it.live.work, 'trial')), false);
  await it.build();
  assert.equal('trial' in it.logged().at(-1), false, 'nothing is said of pages where none are handed over');
});

test('says why it took no pages handed over, by what they were made of otherwise, or that the release in use is what they would make', async () => {
  const it = await liveSite(LIVE);
  const over = async () => {
    const trial = await trialOf(it);
    await handOver({ work: trial.work, to: it.live.work, control: it.live.control, made: trial.made, since: 0 });
  };
  await over();
  await it.build();
  assert.equal(it.logged().at(-1).trial, 'unneeded');
  assert.equal(it.seen.astro, 1);

  writeFileSync(join(it.core, 'package.json'), '{ "version": "1.0.1" }');
  await over();
  writeFileSync(join(it.core, 'package.json'), '{ "version": "1.0.2" }');
  await it.build({ launched: true });
  assert.equal(it.logged().at(-1).trial, 'code', 'the first of what differs');
  assert.equal(it.seen.astro, 2);
  assert.match(it.seen.warned.at(-1), /^The pages the update's trial made were not taken over, .*: the code, the launch$/);

  await over();
  writeFileSync(join(it.live.work, 'trial/made.json'), '{');
  it.save({ 'articles/dddddddddddd.md': post('fourth') });
  await it.build();
  assert.equal(it.logged().at(-1).trial, 'broken');
});

test('hands over what the trial added to Astro\'s cache alone, which the builder puts in its own', async () => {
  const it = await liveSite(LIVE);
  writeFileSync(join(it.core, 'package.json'), '{ "version": "1.0.1" }');
  const trial = await trialOf(it, { astro: {} });
  writeFileSync(join(trial.work, 'site', ASTRO_CACHE, 'new'), 'a new image version');
  await handOver({ work: trial.work, to: it.live.work, control: it.live.control, made: trial.made, since: statSync(join(trial.work, 'site', ASTRO_CACHE, 'new')).mtimeMs });
  assert.deepEqual(readdirSync(join(it.live.work, 'trial/cache')), ['new']);
  const proven = provenPages({ work: it.live.work, siteFolder: join(it.live.work, 'site'), code: codeOf(it.site, it.core) });
  await proven.warm();
  assert.equal(readFileSync(join(it.live.work, 'site', ASTRO_CACHE, 'new'), 'utf8'), 'a new image version');
  // None by a builder of other code, as where the update was brought back.
  const other = provenPages({ work: it.live.work, siteFolder: join(it.at, 'elsewhere'), code: 'other' });
  await other.warm();
  assert.equal(existsSync(join(it.at, 'elsewhere')), false);
});

// The live site's builds go on while the trial builds, and a purge with them.
test('hands nothing over where a purge has come since the copy, nor leaves what an update before it handed over', async () => {
  const it = await liveSite(LIVE);
  it.control.notePurged('2026-12-01T08:00:00.000Z');
  const handed = async (trial) => {
    await handOver({ work: trial.work, to: it.live.work, control: it.live.control, made: trial.made, since: 0 });
    return readdirSync(it.live.work).filter((name) => name.startsWith('trial'));
  };
  const trial = await trialOf(it);
  assert.deepEqual(await handed(trial), ['trial'], 'a purge before the copy is in it');
  // One under way, whose hold of the builds says nothing, unlike a backup's.
  it.control.holdBuilds();
  assert.deepEqual(await handed(trial), []);
  it.control.releaseBuilds();
  it.control.holdBuilds('{"backup":{"by":"backup"}}');
  assert.deepEqual(await handed(trial), ['trial']);
  it.control.releaseBuilds();
  it.control.notePurged('2026-12-23T08:00:00.000Z');
  assert.deepEqual(await handed(trial), []);
  // One the next copy has taken in is in what that trial hands over.
  assert.deepEqual(await handed(await trialOf(it)), ['trial']);
});

test('lets a purge take the pages handed over away unseen', async () => {
  const it = await liveSite(LIVE);
  writeFileSync(join(it.core, 'package.json'), '{ "version": "1.0.1" }');
  const trial = await trialOf(it);
  await handOver({ work: trial.work, to: it.live.work, control: it.live.control, made: trial.made, since: 0 });
  await it.build({ purges: { take: async () => true, done: () => {} } });
  assert.equal(it.seen.astro, 2);
  assert.equal(existsSync(join(it.live.work, 'trial')), false);
});

// Neither what a hand-over that broke wrote nor what one that was killed left may keep the text a purge
// took, and a build of the live site's that ends while the pages are handed over, which lets go of
// what was, may leave no part of them for the new version to take for the whole.
test('leaves nothing of a hand-over that breaks, or was killed, nor hands over what a build let go of meanwhile', async () => {
  const it = await liveSite(LIVE);
  writeFileSync(join(it.core, 'package.json'), '{ "version": "1.0.1" }');
  const trial = await trialOf(it);
  const left = () => readdirSync(it.live.work).filter((name) => name.startsWith('trial'));
  const over = (made = trial.made) => handOver({ work: trial.work, to: it.live.work, control: it.live.control, made, since: 0 });
  await assert.rejects(over({ toJSON: () => assert.fail('the disk is full') }), /the disk is full/);
  assert.deepEqual(left(), []);

  mkdirSync(join(it.live.work, 'trial.new/pages/first'), { recursive: true });
  writeFileSync(join(it.live.work, 'trial.new/pages/first/index.html'), 'what a purge takes');
  const proven = provenPages({ work: it.live.work, siteFolder: join(it.live.work, 'site'), code: codeOf(it.site, it.core) });
  proven.forget();
  assert.deepEqual(left(), []);

  await over({ toJSON: () => {
    proven.forget();
    return trial.made;
  } }).catch(() => {});
  assert.deepEqual(left(), []);
  // As a file of the cache makes the folders it lies in anew.
  await over({ toJSON: () => {
    proven.forget();
    mkdirSync(join(it.live.work, 'trial.new/pages'), { recursive: true });
    return trial.made;
  } });
  assert.deepEqual(left(), []);
  await over();
  assert.deepEqual(left(), ['trial']);
});

// The first build saves what the new version's migration steps changed on top of the source the trial
// read, as the trial wrote it into its copy.
test('finds what the first build lost though the migration steps have saved, and tells a save of someone\'s from theirs', async () => {
  const it = await liveSite(LIVE);
  const steps = { '0001-text.mjs': 'export const posts = { story: ({ data, body }) => ({ data, body: body.replace("Text.", "Another text.") }) };' };
  for (const site of [it.site, join(it.live.work, 'site')]) {
    mkdirSync(join(site, 'migrations'));
    for (const [name, text] of Object.entries(steps)) writeFileSync(join(site, 'migrations', name), text);
  }
  const trial = await trialOf(it, { prepare: async (work) => {
    for (const name of ['site-description.json', 'migrations']) await cp(join(it.site, name), join(work, 'site', name), { recursive: true });
  } });
  assert.deepEqual(trial.said, []);
  assert.deepEqual(Object.keys(trial.proven.steps).sort(), [...Object.keys(LIVE), 'migrations.json']);

  // The live site's first build by the new version.
  const firstBuild = async () => it.build({
    steps: contentSteps({
      runner: stepRunner({ siteFolder: join(it.live.work, 'site'), limit: ENDS_WITHIN }),
      site: () => readSiteDescription(join(it.live.work, 'site/site-description.json')),
      check: async () => [],
      save: async ({ files }) => {
        it.save(Object.fromEntries(files.map(({ path, text }) => [path, text])));
        return { saved: true };
      },
    }),
  });
  const record = await firstBuild();
  assert.notEqual(record.source, trial.proven.source);
  assert.deepEqual(record.posts['articles/aaaaaaaaaaaa.md'].version, trial.proven.posts['articles/aaaaaaaaaaaa.md']);
  assert.deepEqual(await lostOn(it.live, trial.proven), []);
  const { 'articles/aaaaaaaaaaaa.md': gone, ...rest } = record.posts;
  it.control.writeRecord({ ...record, posts: rest });
  assert.deepEqual(await lostOn(it.live, trial.proven), ['articles/aaaaaaaaaaaa.md is no longer there']);

  // Someone takes the post away.
  it.save({ 'articles/aaaaaaaaaaaa.md': null });
  await firstBuild();
  assert.deepEqual(await lostOn(it.live, trial.proven), []);
  // A source whose history is not there says nothing of what was saved.
  it.control.writeRecord({ ...record, source: 'f'.repeat(40), posts: rest });
  assert.deepEqual(await lostOn(it.live, trial.proven), []);
});

test('compares a site that has had no build with nothing', async () => {
  const at = join(folder, `site-${(count += 1)}`);
  const live = { work: join(at, 'work'), control: join(at, 'control'), public: join(at, 'public') };
  for (const one of Object.values(live)) mkdirSync(one, { recursive: true });
  const result = await trialOf({ at, site: at, core: at, live });
  assert.deepEqual([result.skipped, result.worse, result.made], [true, [], null]);
});

test('holds the live site\'s builds only while it copies, waits for a purge that holds them, and takes over a mark whose holder is gone', async () => {
  const control = join(folder, `control-${(count += 1)}`);
  const marks = buildControl(control);
  marks.holdBuilds();
  let looks = 0;
  const sleep = async () => {
    looks += 1;
    if (looks === 2) marks.releaseBuilds();
  };
  assert.equal(await whileBuildsHeld(control, async () => marks.buildsHeld(), { sleep }), true);
  assert.equal(looks, 2);
  assert.equal(marks.buildsHeld(), false);
  await assert.rejects(whileBuildsHeld(control, async () => {
    throw new Error('no space left on device');
  }), /no space left/);
  assert.equal(marks.buildsHeld(), false, 'let go where the copy fails');
  marks.holdBuilds(JSON.stringify({ backup: { by: 'update', id: 'gone', at: new Date(Date.now() - 600_000).toISOString() } }));
  assert.equal(await whileBuildsHeld(control, async () => 'copied', { sleep: async () => {} }), 'copied');
  // One that never lets go is waited for no longer than the bound.
  marks.holdBuilds();
  let at = Date.now();
  await assert.rejects(whileBuildsHeld(control, async () => {}, { now: () => at, sleep: async () => {
    at += 600_000;
  } }), /a purge has held the live site's builds for longer than an update waits/);
});
