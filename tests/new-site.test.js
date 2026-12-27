// What `konzilo new-site <name>` makes (ADR 0011): a site whose own files hold none of Konzilo, but
// the major of Konzilo they are made for, `engines.konzilo`, on Konzilo's built-in templates, as a
// Git repository of one commit. No core, no Astro, no `vendor/` and no Compose file: the release in
// use brings each, in Konzilo's images. The release in use is the one the launcher runs, which says
// it in KONZILO_RELEASE, or this checkout's version where it runs from one.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { holdsOwnTemplates, templateFiles } from '../src/built-in-templates.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const command = join(core, 'bin/konzilo.js');
const { version } = JSON.parse(readFileSync(join(core, 'package.json'), 'utf8'));
const environment = { ...process.env, GIT_AUTHOR_NAME: 'Site', GIT_AUTHOR_EMAIL: 'site@example.com' };
for (const name of ['KONZILO_RELEASE', 'KONZILO_CORE', 'KONZILO_SITE_DIR', 'KONZILO_SITE']) delete environment[name];

const run = (args, cwd, env = environment) => spawnSync(process.execPath, [command, ...args], { cwd, env, encoding: 'utf8' });
const git = (site, ...args) => spawnSync('git', ['-C', site, ...args], { encoding: 'utf8' }).stdout;
const filesIn = (folder) => readdirSync(folder, { recursive: true }).filter((path) => !path.startsWith('.git/') && path !== '.git' && statSync(join(folder, path)).isFile()).sort();

// The major of a version, as a site's files name it: below 1.0.0 the minor too.
const majorOf = (given) => (given.startsWith('0.') ? given.split('.').slice(0, 2).join('.') : given.split('.')[0]);

describe('konzilo new-site', () => {
  let folder;
  let site;

  before(() => {
    folder = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-new-site-${process.pid}-`)));
    site = join(folder, 'lantern');
  });

  after(() => rmSync(folder, { recursive: true, force: true }));

  test('refuses a name that is no hostname label, and makes nothing', () => {
    const made = run(['new-site', 'Not A Name'], folder);
    assert.equal(made.status, 2, made.stderr);
    assert.match(made.stderr, /^konzilo: the name must be lowercase letters, digits and inner hyphens, at most 63: Not A Name\n/);
    assert.deepEqual(readdirSync(folder), []);
  });

  test('refuses no name, or two, as a usage', () => {
    for (const args of [['new-site'], ['new-site', 'one', 'two']]) {
      const made = run(args, folder);
      assert.equal(made.status, 2, args.join(' '));
      assert.match(made.stderr, /Try 'konzilo new-site --help' for more information\.\n$/);
    }
    assert.deepEqual(readdirSync(folder), []);
  });

  test('makes a Git repository of one commit, which says what to do next', () => {
    const made = run(['new-site', 'lantern'], folder);
    assert.equal(made.status, 0, made.stderr);
    assert.match(made.stderr, /^konzilo: made the site lantern in .*\/lantern, for Konzilo \d+(\.\d+)?, on its built-in templates$/m);
    assert.match(made.stdout, /^ {2}cd lantern && konzilo up\b/m);
    assert.match(made.stdout, /^ {2}konzilo eject\b/m);
    // Each command's words start in one column, whatever the name's length.
    const next = made.stdout.split('\n').slice(made.stdout.split('\n').indexOf('Next:') + 1).filter(Boolean);
    assert.equal(next.length, 3, made.stdout);
    assert.equal(new Set(next.map((line) => /^ {2}\S.*?\S {2,}(?=\S)/.exec(line)[0].length)).size, 1, made.stdout);
    assert.equal(git(site, 'log', '--format=%s').trim(), 'Make the site lantern with konzilo new-site');
    assert.equal(git(site, 'status', '--porcelain'), '');
  });

  test('holds none of Konzilo: no core, no Astro, no vendor/, no Compose file, no templates', () => {
    assert.deepEqual(filesIn(site), ['.env', '.gitignore', 'README.md', 'local-secrets/account-password', 'local-secrets/instance-password', 'package.json']);
    assert.equal(existsSync(join(site, 'vendor')), false);
    assert.equal(holdsOwnTemplates(site), false);
    for (const file of templateFiles()) assert.equal(existsSync(join(site, file)), false, file);
    const manifest = JSON.parse(readFileSync(join(site, 'package.json'), 'utf8'));
    for (const list of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) assert.equal(manifest[list], undefined, list);
    assert.doesNotMatch(readFileSync(join(site, '.env'), 'utf8'), /KONZILO_CORE|vendor/);
    for (const file of filesIn(site)) assert.doesNotMatch(readFileSync(join(site, file), 'utf8'), /@[A-Z][A-Z0-9_]*@/, file);
  });

  test('names the major of the release in use, and runs its dev server and build through Konzilo\'s command', () => {
    const manifest = JSON.parse(readFileSync(join(site, 'package.json'), 'utf8'));
    assert.deepEqual(manifest, {
      name: 'lantern',
      private: true,
      type: 'module',
      scripts: { dev: 'konzilo dev', build: 'konzilo build' },
      engines: { konzilo: majorOf(version) },
    });
  });

  test('gives the site its own ports, the same every time, and a local mailbox', () => {
    const settings = readFileSync(join(site, '.env'), 'utf8');
    const port = (key) => Number(new RegExp(`^KONZILO_PORT_${key}=(\\d+)$`, 'm').exec(settings)[1]);
    assert.ok(port('SITE') >= 20000 && port('SITE') < 30000);
    assert.equal(port('ADMIN'), port('SITE') + 1);
    assert.equal(port('GIT'), port('SITE') + 2);
    assert.equal(port('PREVIEW'), port('SITE') + 3);
    assert.equal(port('MAIL'), port('SITE') + 4);
    assert.equal(port('DEV'), port('SITE') + 5, 'Astro\'s dev server, in the same row');
    assert.match(settings, /^KONZILO_SITE=lantern$/m);
    assert.match(settings, /^COMPOSE_PROFILES=local-mailbox$/m);
    assert.match(settings, /^KONZILO_FORGEJO_SMTP_ADDR=mailbox$/m);
    assert.doesNotMatch(settings, /^KONZILO_LOCAL_HOST=/m);
    assert.match(settings, /^#KONZILO_LOCAL_HOST=lantern\.localhost$/m);
  });

  test('keeps a local copy\'s settings and secrets in Git, and what a build and a server write out of it', () => {
    const tracked = git(site, 'ls-files').trim().split('\n');
    for (const file of ['.env', '.gitignore', 'local-secrets/account-password', 'package.json', 'README.md']) assert.ok(tracked.includes(file), file);
    const ignored = readFileSync(join(site, '.gitignore'), 'utf8');
    for (const line of ['/content/', '/node_modules/', '/dist/', '/server.env']) assert.match(ignored, new RegExp(`^${line.replace(/[/.]/g, '\\$&')}$`, 'm'), line);
  });

  test('refuses to make a site over a folder that is there, and leaves it', () => {
    const again = run(['new-site', 'lantern'], folder);
    assert.equal(again.status, 1);
    assert.match(again.stderr, /^konzilo: .*\/lantern is there already: a site is made in a folder of its own$/m);
    assert.equal(git(site, 'log', '--format=%s').trim(), 'Make the site lantern with konzilo new-site');
  });

  test('writes the built-in templates out by konzilo eject, in the site\'s folder, once', () => {
    const ejected = run(['eject'], site);
    assert.equal(ejected.status, 0, ejected.stderr);
    assert.match(ejected.stderr, /^konzilo: wrote the built-in templates of Konzilo \S+ as the site's own, \d+ files: the site runs on them from now on$/m);
    assert.deepEqual(ejected.stdout.trim().split('\n'), templateFiles());
    assert.equal(holdsOwnTemplates(site), true);
    const again = run(['eject'], site);
    assert.equal(again.status, 1);
    assert.match(again.stderr, /^konzilo: the site holds templates of its own already, by its astro\.config\.mjs/m);
    assert.equal(run(['eject', 'more'], site).status, 2);
  });

  test('names the major of the release the launcher runs, which it says in KONZILO_RELEASE', () => {
    const made = run(['new-site', 'beacon'], folder, { ...environment, KONZILO_RELEASE: '1.4.2' });
    assert.equal(made.status, 0, made.stderr);
    assert.equal(JSON.parse(readFileSync(join(folder, 'beacon/package.json'), 'utf8')).engines.konzilo, '1');
  });

  test('takes a major given, where it is the release\'s, and refuses another, making nothing', () => {
    const made = run(['new-site', '--major', '1', 'harbour'], folder, { ...environment, KONZILO_RELEASE: '1.4.2' });
    assert.equal(made.status, 0, made.stderr);
    const other = run(['new-site', '--major', '2', 'quay'], folder, { ...environment, KONZILO_RELEASE: '1.4.2' });
    assert.equal(other.status, 1);
    assert.match(other.stderr, /^konzilo: the release in use is Konzilo 1\.4\.2, of the major 1, not 2: run konzilo new-site through Konzilo's command, which takes the newest release of the major given$/m);
    assert.equal(existsSync(join(folder, 'quay')), false);
    const unread = run(['new-site', '--major', 'two', 'quay'], folder, { ...environment, KONZILO_RELEASE: '1.4.2' });
    assert.equal(unread.status, 2);
    assert.match(unread.stderr, /^konzilo: --major takes a major of Konzilo, such as "1", or below 1\.0\.0 the minor, such as "0\.43", and was given two$/m);
  });
});
