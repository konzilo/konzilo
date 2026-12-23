// The trial's steps as `konzilo update` runs them on the server (ADR 0013), each container standing in
// as a program of this machine's that writes what the real one would, with real Git: what each answer
// becomes, and what a signal, or a container that ends without an answer, leaves.

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { after, before, test } from 'node:test';

import { TrialFailure, UpdateRefusal } from '../src/update/refusals.js';
import { gitOf } from '../src/update/site-git.js';
import { stepTimes, trialOn } from '../src/update/trial.js';

const RESULT = { refused: null, what: null, worse: [], proven: { source: 'a', reason: null, posts: {} }, made: { fingerprint: {}, code: 'c' }, times: {} };
const line = (value) => `console.log(${JSON.stringify(JSON.stringify(value))});`;
const built = (more = {}) => `${line({ copied: true })}${line({ result: { ...RESULT, ...more } })}`;

let folder;
let commit;
before(() => {
  folder = mkdtempSync(join(tmpdir(), 'konzilo-trial-steps-'));
  const site = join(folder, 'site');
  mkdirSync(join(site, 'src'), { recursive: true });
  const git = (...args) => execFileSync('git', args, { cwd: site, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  git('init', '--quiet', '--initial-branch=main');
  writeFileSync(join(site, 'src/page.astro'), 'the new page');
  git('add', '--all');
  git('-c', 'user.name=Developer', '-c', 'user.email=developer@example.org', 'commit', '--quiet', '--message=Change the page');
  commit = git('rev-parse', 'HEAD');
  writeFileSync(join(site, 'src/page.astro'), 'the page the site runs');
});
after(() => rmSync(folder, { recursive: true, force: true }));

// The trial of a site whose containers do as `script` says, by service and first argument: a program
// for Node. `asked` holds each one started, and `swept` what was removed.
function trialWith(script = {}, { forgejo = 'forgejo:1', next = 'forgejo:1' } = {}) {
  const asked = [];
  const swept = [];
  const projectOn = (release, image) => ({
    project: () => ({ name: 'site', volumes: { 'trial-work': 'site_trial-work', 'site-work': 'site_site-work', 'backup-control': 'site_backup-control' }, images: { core: 'builder:1', forgejo: image } }),
    startService(service, command, options) {
      const words = [service, ...command.filter((one) => !one.startsWith('/') && one !== 'node')];
      asked.push({ release, words, options });
      const key = words.slice(0, 2).join(' ');
      assert.ok(key in script || service in script, `${key} is not asked for here`);
      return spawn(process.execPath, ['-e', script[key] ?? script[service]]);
    },
    start(options) {
      asked.push({ release, words: ['hold'], options });
      return spawn(process.execPath, ['-e', script.hold]);
    },
    sweep: (what) => swept.push(what.volumes.join(' ')),
  });
  const current = projectOn('now', forgejo);
  const trial = trialOn({ folder: join(folder, 'site'), current, projectAt: () => projectOn('next', next), git: gitOf(join(folder, 'site')) });
  return { trial, asked, swept };
}
const FILES = () => join(folder, 'update-trial-files');

test('builds with the site\'s files at the commit to be taken, in a folder of their own, which goes with the rest', async () => {
  const { trial, asked, swept } = trialWith({ 'trial build': built(), web: '' });
  let copied = 0;
  let seen = null;
  const result = await trial.whole(() => trial.build('next', { to: commit, onCopied: () => {
    copied += 1;
    seen = readFileSync(join(FILES(), 'src/page.astro'), 'utf8');
  } }));
  assert.deepEqual([result.proven, copied, seen], [RESULT.proven, 1, 'the new page']);
  assert.equal(asked[0].options.site, FILES());
  assert.equal(readFileSync(join(folder, 'site/src/page.astro'), 'utf8'), 'the page the site runs');
  assert.equal(existsSync(FILES()), false);
  assert.deepEqual(swept, ['trial-work trial-data']);
  // The rules are read by the new version's web server, from the trial's own volume.
  assert.deepEqual([asked[1].release, asked[1].words[0], asked[1].options.volumes], ['next', 'web', ['site_trial-work:/srv/trial:ro']]);
});

// The live builder takes the site's folder as it stands, what the repository does not hold among it,
// such as a data file the server's own program writes; the update leaves that in place.
test('lays what the folder holds beside its repository with the commit\'s files, but for what the live builder leaves out', () => {
  const site = join(folder, 'with-untracked');
  const to = join(folder, 'laid');
  const git = (...args) => execFileSync('git', args, { cwd: site, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const write = (path, text) => {
    mkdirSync(dirname(join(site, path)), { recursive: true });
    writeFileSync(join(site, path), text);
  };
  const save = () => {
    git('add', '.gitignore', 'src');
    git('-c', 'user.name=Developer', '-c', 'user.email=developer@example.org', 'commit', '--quiet', '--message=A change');
    return git('rev-parse', 'HEAD');
  };
  mkdirSync(site);
  git('init', '--quiet', '--initial-branch=main');
  write('.gitignore', '/data/\n');
  write('src/page.astro', 'the page the site runs');
  const from = save();
  // The commit to be taken holds a file where the folder has one of its own, a file where the folder has
  // a folder, and a link that leads out where it has another.
  write('src/taken.txt', 'the commit\'s');
  write('src/tools', 'a file');
  mkdirSync(join(folder, 'elsewhere'));
  symlinkSync(join(folder, 'elsewhere'), join(site, 'src/parts'));
  const next = save();
  git('checkout', '--quiet', from);
  write('src/taken.txt', 'the folder\'s');
  write('src/tools/one.js', 'not here');
  write('src/parts/one.js', 'not there');
  write('data/prices.csv', 'a file Git ignores');
  write('src/extra.json', 'a file Git does not know');
  write('src/dist/kept.js', 'below the top');
  symlinkSync('prices.csv', join(site, 'data/latest.csv'));
  write('vendor/theme/theme.css', 'a repository of its own');
  execFileSync('git', ['init', '--quiet'], { cwd: join(site, 'vendor/theme') });
  // What the live builder leaves out at the top, as its script and the program that calls it say.
  const root = new URL('../', import.meta.url);
  const leftOut = ['compose/builder/prepare-site.sh', 'src/site-code.js'].flatMap((path) => [...readFileSync(new URL(path, root), 'utf8').matchAll(/--exclude=\.\/([\w.-]+)[' ]/g)].map(([, name]) => name)).filter((name) => name !== '.git');
  assert.ok(leftOut.includes('server.env') && leftOut.includes('local-secrets') && leftOut.includes('content') && leftOut.length >= 8, leftOut.join());
  for (const name of leftOut) write(name.includes('env') ? name : `${name}/secret`, 'left out');

  gitOf(site).filesAt(next, to);
  const laid = Object.fromEntries(readdirSync(to, { recursive: true, withFileTypes: true }).filter((one) => !one.isDirectory() && !one.parentPath.includes('/.git')).map((one) => {
    const path = join(one.parentPath, one.name);
    return [relative(to, path), one.isSymbolicLink() ? `-> ${readlinkSync(path)}` : readFileSync(path, 'utf8')];
  }));
  assert.deepEqual(laid, {
    '.gitignore': '/data/\n',
    'data/latest.csv': '-> prices.csv',
    'data/prices.csv': 'a file Git ignores',
    'src/dist/kept.js': 'below the top',
    'src/extra.json': 'a file Git does not know',
    'src/page.astro': 'the page the site runs',
    'src/parts': `-> ${join(folder, 'elsewhere')}`,
    'src/taken.txt': 'the commit\'s',
    'src/tools': 'a file',
    'vendor/theme/theme.css': 'a repository of its own',
  });
  assert.deepEqual(readdirSync(join(folder, 'elsewhere')), [], 'nothing is written outside the folder');
});

test('fails with each thing that is worse, the rules the web server does not take among them, but not a source the version in use cannot load either', async () => {
  const worse = [{ source: 'weather', message: 'no such file' }, { source: 'events', message: 'no such file' }];
  const { trial } = trialWith({ 'trial build': built({ worse }), 'trial loads': line(['events']), web: 'console.error("INFO using config\\nError: adapting config using caddyfile: /srv/trial/public/current/web-rules.caddy:3: unrecognized directive: redirs"); process.exit(1);' });
  await assert.rejects(trial.build('next', { to: null }), (error) => {
    assert.ok(error instanceof TrialFailure);
    assert.equal(error.message, 'the module of the data source weather cannot be loaded: no such file; the web server does not take the rules the build wrote: /srv/site/current/web-rules.caddy:3: unrecognized directive: redirs');
    assert.deepEqual(error.worse.map((one) => Object.keys(one)[0]), ['source', 'rules']);
    return true;
  });
  const alike = trialWith({ 'trial build': built({ worse: worse.slice(1), made: null }), 'trial loads': line(['events']) });
  assert.equal((await alike.trial.build('next', { to: null })).made, null, 'and no rules to look at where nothing was built');
});

test('refuses, naming what stands in the way, where no trial could be made, and fails where the trial ended without an answer', async () => {
  const refusing = trialWith({ 'trial build': line({ result: { refused: 'the trial build takes 4.0 GB of the server\'s disk, and 3.2 GB is free', what: 'room' } }) });
  await assert.rejects(refusing.trial.build('next', { to: null }), (error) => error instanceof UpdateRefusal && error.what === 'room' && error.message.endsWith('3.2 GB is free, so nothing is updated'));
  const killed = trialWith({ 'trial build': 'process.exit(137)' });
  await assert.rejects(killed.trial.build('next', { to: null }), (error) => error instanceof TrialFailure && error.message === 'the trial build ended with 137, as where the memory it may take is not enough');
  const broken = trialWith({ 'trial build': 'console.error("konzilo-trial: TypeError: posts is not iterable"); process.exit(1)' });
  await assert.rejects(broken.trial.build('next', { to: null }), /^TrialFailure: the trial build ended with 1: konzilo-trial: TypeError: posts is not iterable$/);
});

test('says which data moves by its steps on a copy, Forgejo\'s where the release brings another alone, and removes the copy at once', async () => {
  const versions = (forgejo, service) => line({ live: { forgejo: { version: 305 }, service: 23 }, copy: { forgejo, service } });
  const same = trialWith({ 'trial-data copy': line({ service: false, failed: null }) });
  assert.deepEqual(await same.trial.moves('next'), []);
  assert.deepEqual(same.asked.map(({ words }) => words.join(' ')), ['trial-data copy']);
  assert.deepEqual(same.swept, ['trial-data']);
  const service = trialWith({ 'trial-data copy': line({ service: true, failed: null }), 'trial-data versions': versions(null, 24) });
  assert.deepEqual(await service.trial.moves('next'), ['service']);
  // Another Forgejo that takes no step moves nothing.
  const forgejo = (version) => trialWith({ 'trial-data copy': line({ service: false, failed: null }), 'trial-forgejo': '', 'trial-data versions': versions({ version }, null) }, { next: 'forgejo:2' });
  assert.deepEqual(await forgejo(305).trial.moves('next'), []);
  const moving = forgejo(306);
  assert.deepEqual(await moving.trial.moves('next'), ['forgejo']);
  assert.deepEqual(moving.asked.map(({ words }) => words.join(' ')), ['trial-data copy forgejo', 'trial-forgejo forgejo migrate', 'trial-data versions']);
  const failing = trialWith({ 'trial-data copy': line({ service: true, failed: 'no such table: submission' }) });
  await assert.rejects(failing.trial.moves('next'), (error) => error instanceof TrialFailure && error.worse[0].data === 'service' && /failed on a copy of it: no such table: submission$/.test(error.message));
  assert.deepEqual(failing.swept, ['trial-data']);
  const refusing = trialWith({ 'trial-data copy': line({ service: false, failed: null }), 'trial-forgejo': 'console.error("migration 306 failed"); process.exit(1)' }, { next: 'forgejo:2' });
  await assert.rejects(refusing.trial.moves('next'), (error) => error instanceof TrialFailure && error.worse[0].data === 'forgejo' && /migration 306 failed$/.test(error.message));
});

test('stops its containers at a signal, says that nothing is updated, and records nothing as failed', async () => {
  const { trial, swept } = trialWith({ 'trial build': `${line({ copied: true })}setInterval(() => {}, 1000);` });
  const listeners = process.listenerCount('SIGTERM');
  await assert.rejects(trial.whole(() => trial.build('next', { to: commit, onCopied: () => process.kill(process.pid, 'SIGTERM') })), (error) => error instanceof UpdateRefusal && error.message === 'the update was stopped by SIGTERM, so nothing is updated');
  assert.deepEqual(swept, ['trial-work trial-data']);
  assert.equal(existsSync(FILES()), false);
  assert.equal(process.listenerCount('SIGTERM'), listeners);
});

test('holds the saves until it is told to end, and refuses where they cannot be held', async () => {
  const { trial, asked } = trialWith({ hold: 'process.stdin.on("end", () => process.exit(0)); process.stdin.resume(); console.log("held");' });
  const hold = await trial.holdSaves();
  assert.deepEqual(asked[0].options.volumes, { 'site_backup-control': '/backup-control' });
  await hold.end();
  const { trial: broken } = trialWith({ hold: 'console.error("no space left on device"); process.exit(1)' });
  await assert.rejects(broken.holdSaves(), /^UpdateRefusal: the saves could not be held while the site's data moves, so nothing is updated: no space left on device$/);
});

test('adds up the seconds of each step', async () => {
  let at = 0;
  const times = stepTimes({ now: () => at });
  await times.of('data', async () => {
    at += 1500;
  });
  await assert.rejects(times.of('data', async () => {
    at += 500;
    throw new Error('failed');
  }));
  times.add('trial: copy', 4040);
  assert.equal(times.said(), 'data 2.0, trial: copy 4.0');
});
