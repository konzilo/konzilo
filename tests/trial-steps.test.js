// The trial's steps as `konzilo update` runs them on the server (ADR 0013), each container standing in
// as a program of this machine's that writes what the real one would, with real Git: what each answer
// becomes, and what a signal, or a container that ends without an answer, leaves.

import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { after, before, test } from 'node:test';

import { TrialFailure, UpdateRefusal } from '../src/update/refusals.js';
import { ANYWHERE, AT_TOP, CONTENT } from '../src/site-left-out.js';
import { gitOf } from '../src/update/site-git.js';
import { stepTimes, trialOn } from '../src/update/trial.js';

const RESULT = { refused: null, what: null, worse: [], proven: { source: 'a', reason: null, posts: {} }, made: { fingerprint: {}, code: 'c' }, times: {} };
const line = (value) => `console.log(${JSON.stringify(JSON.stringify(value))});`;
const built = (more = {}) => `${line({ copied: true })}${line({ result: { ...RESULT, ...more } })}`;

let folder;
let commit;
before(() => {
  folder = mkdtempSync(join(tmpdir(), `konzilo-trial-steps-${process.pid}-`));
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
// for Node, `now` before them for the release in use's alone. `asked` holds each one started, and
// `swept` what was removed.
function trialWith(script = {}, { forgejo = 'forgejo:1', next = 'forgejo:1', sweeps = () => {}, git = {} } = {}) {
  const asked = [];
  const swept = [];
  const own = gitOf(join(folder, 'site'));
  const projectOn = (release, image) => ({
    // The volumes as Compose gives them, without those no service that runs uses, the trial's own.
    project: () => ({ name: 'site', volumes: { 'site-work': 'site_site-work', 'backup-control': 'site_backup-control', 'build-control': 'site_build-control', 'forgejo-data': 'site_forgejo-data' }, images: { core: 'builder:1', forgejo: image }, builder: { limit: '20m', memory: '6442450944' } }),
    startService(service, command, options) {
      const words = [service, ...command.filter((one) => !one.startsWith('/') && one !== 'node')];
      asked.push({ release, words, options });
      const key = words.slice(0, 2).join(' ');
      assert.ok(key in script || service in script, `${key} is not asked for here`);
      return spawn(process.execPath, ['-e', script[`${release} ${key}`] ?? script[key] ?? script[service]]);
    },
    start(options) {
      const [word, ...rest] = options.command.filter((one) => !one.startsWith('/') && one !== 'node');
      asked.push({ release, words: [word, ...rest], options });
      return spawn(process.execPath, ['-e', script[word]]);
    },
    sweep: (what) => {
      swept.push(what.volumes.join(' '));
      sweeps();
    },
  });
  const current = projectOn('now', forgejo);
  const trial = trialOn({ folder: join(folder, 'site'), current, projectAt: () => projectOn('next', next), git: { ...own, ...git } });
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

test('says what the trial waits for before it takes its copy', async () => {
  const words = 'waiting for the export that runs to end, for 30 minutes at the most';
  const { trial } = trialWith({ 'trial build': `${line({ waits: words })}${built()}`, web: '' });
  const said = [];
  await trial.build('next', { to: null, log: (one) => said.push(one) });
  assert.deepEqual(said, [words]);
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
  // What the live builder leaves out at the top, and in any folder, a repository of its own among them.
  for (const name of [...ANYWHERE, ...AT_TOP, ...CONTENT].filter((one) => one !== '.git')) write(name.includes('env') ? name : `${name}/secret`, 'left out');
  for (const name of ANYWHERE) for (const at of ['workspaces/mark', 'vendor/theme']) write(`${at}/${name}/tint/index.js`, 'left out');
  symlinkSync('../mark/node_modules', join(site, 'workspaces/node_modules'));
  write('workspaces/mark/index.js', 'a workspace');
  const before = gitOf(site).laidSize();
  write('workspaces/mark/node_modules/tint/large.bin', 'x'.repeat(100_000));
  assert.equal(gitOf(site).laidSize(), before, 'nor is it counted into the room');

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
    'workspaces/mark/index.js': 'a workspace',
  });
  assert.deepEqual(readdirSync(join(folder, 'elsewhere')), [], 'nothing is written outside the folder');
});

test('fails with each thing that is worse, the rules the web server does not take among them, but not a source the version in use cannot load either', async () => {
  const worse = [{ source: 'weather', message: 'no such file' }, { source: 'events', message: 'no such file' }];
  const { trial, asked } = trialWith({ 'trial build': built({ worse }), 'trial loads': line(['events']), web: 'console.error("INFO using config\\nError: adapting config using caddyfile: /srv/trial/public/current/web-rules.caddy:3: unrecognized directive: redirs"); process.exit(1);' });
  await assert.rejects(trial.build('next', { to: null }), (error) => {
    assert.ok(error instanceof TrialFailure);
    assert.equal(error.message, 'the module of the data source weather cannot be loaded: no such file; the web server does not take the rules the build wrote: /srv/site/current/web-rules.caddy:3: unrecognized directive: redirs');
    assert.deepEqual(error.worse.map((one) => Object.keys(one)[0]), ['source', 'rules']);
    return true;
  });
  // Where the build wrote none there is nothing to read, which passes nothing.
  assert.match(asked.at(-1).options.volumes[0], /^site_trial-work:/);
  const checking = asked.at(-1).words.at(-1);
  const read = spawnSync('sh', ['-c', checking], { encoding: 'utf8' });
  assert.equal(read.status, 1);
  assert.match(read.stderr, /^Error: the build wrote no rules$/m);
  const alike = trialWith({ 'trial build': built({ worse: worse.slice(1), made: null }), 'trial loads': line(['events']) });
  assert.equal((await alike.trial.build('next', { to: null })).made, null, 'and no rules to look at where nothing was built');
});

test('refuses, naming what stands in the way, where no trial could be made, and fails where the trial ended without an answer', async () => {
  const refusing = trialWith({ 'trial build': line({ result: { refused: 'the trial build takes 4.0 GB of the server\'s disk, and 3.2 GB is free', what: 'room' } }) });
  await assert.rejects(refusing.trial.build('next', { to: null }), (error) => error instanceof UpdateRefusal && error.what === 'room' && error.message.endsWith('3.2 GB is free, so nothing is updated'));
  // The new version's own program, once it had its copy, says what it broke on.
  const broken = trialWith({ 'trial build': `${line({ copied: true })}console.error("konzilo-trial: TypeError: posts is not iterable\\n    at build (file:///konzilo/src/trial/build.js:90:3)"); process.exit(1)` });
  await assert.rejects(broken.trial.build('next', { to: null }), /^TrialFailure: the trial build ended with 1: TypeError: posts is not iterable$/);
});

// A release that is not at fault is tried again, which costs minutes, where one passed over for good
// costs a security fix.
test('refuses, recording nothing, where the server ended the trial or never began it, or it is not clear what did', async () => {
  const refusals = async (script, words, what = 'trial', options = {}) => {
    const { trial } = trialWith(script, options);
    const work = 'trial build' in script ? trial.build('next', { to: null }) : trial.moves('next');
    await assert.rejects(work, (error) => {
      assert.ok(error instanceof UpdateRefusal, error.stack);
      assert.match(error.message, words);
      assert.match(error.message, /, so nothing is updated$/);
      assert.equal(error.what, what);
      return true;
    });
  };
  const ending = (words, status) => `console.error(${JSON.stringify(words)}); process.exit(${status});`;
  const copied = line({ copied: true });
  const daemon = 'Error response from daemon: all predefined address pools have been fully subnetted';
  await refusals({ 'trial build': ending(daemon, 1) }, /^the trial build could not be made: Error response from daemon: all predefined/);
  await refusals({ 'trial build': `${copied}${ending('error during connect: EOF', 1)}` }, /^the trial build could not be made: error during connect: EOF/);
  await refusals({ 'trial build': `${copied}process.exit(137)` }, /^the trial build was ended by the server \(137\), as where the memory it may take is not enough/);
  await refusals({ 'trial build': `${copied}process.exit(3)` }, /^the trial build ended with 3 and said nothing/);
  await refusals({ 'trial build': ending('konzilo-trial: Error: EACCES: permission denied', 1) }, /^the trial build could not be made: Error: EACCES/, 'trial');
  await refusals({ 'trial build': `${copied}${ending('konzilo-trial: Error: ENOSPC: no space left on device, write', 1)}` }, /^the server's disk filled as the new version was tried/, 'room');
  // The data's steps likewise.
  await refusals({ 'trial-data copy': ending(daemon, 1) }, /^the trial of the data's steps, on a copy, could not be made: Error response/);
  await refusals({ 'trial-data copy': line({ service: true, failed: 'database or disk is full' }) }, /^the server's disk filled/, 'room');
  const other = { next: 'forgejo:2' };
  await refusals({ 'trial-data copy': line({ service: false, failed: null }), 'trial-forgejo': ending(daemon, 125) }, /^the trial of the data's steps, on a copy, could not be made: Error response/, 'trial', other);
  await refusals({ 'trial-data copy': line({ service: false, failed: null }), 'trial-forgejo': 'process.exit(137)' }, /was ended by the server \(137\)/, 'trial', other);
  // And a check of the rules that Docker never ran says nothing of them.
  await refusals({ 'trial build': built(), web: ending(daemon, 125) }, /^the check of the web server's rules could not be made: Error response/);
});

test('keeps what failed where what it left cannot be removed, which the next command does', async () => {
  const left = new Error('docker volume rm failed (1): volume is in use');
  const said = [];
  const { trial } = trialWith({ 'trial-data copy': line({ service: true, failed: 'no such table: submission' }), 'trial lost': line(['articles/one.md is no longer there']) }, { sweeps: () => {
    throw left;
  } });
  await assert.rejects(trial.whole(() => trial.moves('next'), (words) => said.push(words)), TrialFailure);
  assert.ok(said.length > 0 && said.every((words) => /could not be removed, which the next konzilo update or konzilo start does: volume is in use$/.test(words)), said.join('\n'));
  assert.deepEqual(await trial.lost('next', {}, () => {}), ['articles/one.md is no longer there']);
});

test('builds within the time and the memory the site gives its builder, and looks at the room for the backup beside it', async () => {
  const { trial, asked } = trialWith({ 'trial room': line({ refused: null, beside: 5000 }), 'trial build': built(), web: '' });
  assert.equal(await trial.room(), null);
  assert.deepEqual(await trialWith({ 'trial room': line({ refused: 'too little memory', what: 'memory' }) }).trial.room(), { refused: 'too little memory', what: 'memory' });
  assert.deepEqual([asked[0].release, asked[0].words, asked[0].options.volumes], ['now', ['trial', 'room', 'first', '4096'], ['site_forgejo-data:/live/forgejo:ro']]);
  await trial.build('next', { to: null });
  assert.deepEqual(asked[1].words, ['trial', 'build', '5000'], 'the copy of Forgejo\'s data stays out of reach of the site\'s own code');
  assert.equal(asked[1].options.volumes, undefined);
  for (const { options } of asked.slice(0, 2)) assert.deepEqual([options.settings, options.environment], [{ KONZILO_TRIAL_MEMORY: '6442450944' }, { KONZILO_COMMAND_TIME_LIMIT: '20m' }]);
  const without = trialWith({ 'trial room': line({ refused: null }) });
  await without.trial.room();
  await without.trial.room({ held: true });
  assert.deepEqual(without.asked.map(({ words }) => words), [['trial', 'room', 'first', '4096'], ['trial', 'room', '4096']], 'and the images counted only where they are yet to be fetched');
});

// A large file someone left in the folder, such as an export, is taken as the live builder takes it.
test('counts the site\'s files into the room, those it is to lay beside the folder twice, and refuses where they cannot be laid', async () => {
  const { trial, asked } = trialWith({ 'trial room': line({ refused: null }) });
  await trial.room({ laid: true });
  await trial.room();
  assert.deepEqual(asked.map(({ words }) => words), [['trial', 'room', 'first', '8192'], ['trial', 'room', 'first', '4096']], 'the one file, by the disk\'s blocks');
  const refused = async (git, what, words) => {
    const { trial: one, asked: none } = trialWith({}, { git });
    await assert.rejects(one.whole(() => one.build('next', { to: commit }), assert.fail), (error) => {
      assert.ok(error instanceof UpdateRefusal, error.stack);
      assert.equal(error.what, what);
      assert.match(error.message, words);
      return true;
    });
    assert.deepEqual(none, []);
    assert.equal(existsSync(FILES()), false);
  };
  const failing = (message) => ({ filesAt: () => {
    mkdirSync(FILES());
    throw new Error(message);
  } });
  await refused(failing('ENOSPC: no space left on device, copyfile'), 'room', /^the server's disk filled as the new version was tried: ENOSPC/);
  await refused(failing('git read-tree failed (128): fatal: unable to read tree'), 'trial', /^the site's files to be tried could not be laid beside its folder: fatal: unable to read tree, so nothing is updated$/);
});

// A template may make a page by the clock, such as one a month, which the live site shows until it is
// next built anew. No version has lost such a page, and one passed over for it would stay so.
test('holds no address against a new version that the version in use no longer makes either, asked by a build of its own', async () => {
  const lacking = (...addresses) => built({ worse: [{ addresses }] });
  const asWords = ({ release, words }) => [release, words[0], words[0] === 'trial' ? words[1] : ''].join(' ').trim();
  const byClock = trialWith({ 'trial build': lacking('/calendar/january/'), web: '', 'now trial build': built(), 'trial lacking': line(['/calendar/january/']) });
  const said = [];
  let copied = 0;
  const result = await byClock.trial.build('next', { to: commit, onCopied: () => { copied += 1; }, log: (words) => said.push(words) });
  assert.deepEqual([result.worse, result.proven, result.made, copied], [[], RESULT.proven, null, 1], 'with that build in its place, it has no pages to hand over');
  assert.deepEqual(byClock.asked.map(asWords), ['next trial build', 'next web', 'now trial build', 'now trial lacking']);
  assert.equal(byClock.asked[2].options.site, undefined, 'the site\'s files as they are');
  assert.deepEqual(byClock.swept, ['trial-work'], 'the room the new version\'s build took is given back first');
  assert.match(said.join('\n'), /the version in use builds a copy of the site too/);

  const lost = trialWith({ 'trial build': lacking('/calendar/january/', '/news/feed.xml'), web: '', 'now trial build': built(), 'trial lacking': line(['/calendar/january/']) });
  await assert.rejects(lost.trial.build('next', { to: null }), (error) => {
    assert.ok(error instanceof TrialFailure, error.stack);
    assert.deepEqual(error.worse, [{ addresses: ['/news/feed.xml'] }]);
    return true;
  });
});

// A template that fails once the month has turned makes pages by the clock too, and the new version may
// be what mends it: no build of the version in use says which addresses are still the site's.
test('lets the addresses go where the version in use makes no site to compare them with', async () => {
  const addresses = ['/calendar/december/'];
  const entry = { addresses, ofContent: [] };
  const unbuilt = { reason: { name: 'failure.not-built', reason: 'the site could not be built' } };
  // As it fails now though the live site's last build went well, as that build failed too, and as its own
  // program breaks.
  for (const now of [built({ worse: [unbuilt], made: null }), built({ made: null }), `${line({ copied: true })}console.error('konzilo-trial: Error: no lantern'); process.exit(1)`]) {
    const mending = trialWith({ 'trial build': built({ worse: [entry] }), web: '', 'now trial build': now });
    const said = [];
    const result = await mending.trial.build('next', { to: null, log: (words) => said.push(words) });
    assert.deepEqual([result.worse, result.proven, result.made], [[], RESULT.proven, null]);
    assert.match(said.at(-1), /^the version in use makes no site, so there is nothing to compare the address with, and it is not held against the new version: \/calendar\/december\/$/);
    // A post's own page, and what else the content gives, are never let go.
    const losing = trialWith({ 'trial build': built({ worse: [{ addresses: ['/articles/one/', ...addresses], ofContent: ['/articles/one/'] }] }), web: '', 'now trial build': now });
    await assert.rejects(losing.trial.build('next', { to: null }), (error) => {
      assert.ok(error instanceof TrialFailure, error.stack);
      assert.deepEqual(error.worse, [{ addresses: ['/articles/one/'] }]);
      return true;
    });
    // An entry that does not say which they are, as another release may give it, falls on the careful
    // side: every address counts, and the new version is not let through.
    const unsaid = trialWith({ 'trial build': built({ worse: [{ addresses }] }), web: '', 'now trial build': now });
    await assert.rejects(unsaid.trial.build('next', { to: null }), (error) => error instanceof TrialFailure && error.worse[0].addresses.length === 1);
  }
});

test('asks the version in use of the addresses only where nothing else is worse, and holds all else against the new version whatever that one makes', async () => {
  const addresses = ['/news/feed.xml'];
  const post = { file: 'articles/one.md', title: 'One', address: '/articles/one/' };
  for (const [more, made] of [
    [{ reason: { name: 'failure.not-built', reason: 'the site could not be built' } }, null],
    [{ post, missing: true, refusals: [] }, RESULT.made],
    [{ file: 'settings.json', refusals: [{ file: 'settings.json', reason: 'the setting is not one the site has' }] }, RESULT.made],
  ]) {
    const { trial, asked } = trialWith({ 'trial build': built({ worse: [{ addresses }, more], made }), web: '' });
    await assert.rejects(trial.build('next', { to: null }), (error) => {
      assert.ok(error instanceof TrialFailure, error.stack);
      assert.deepEqual(error.worse, [{ addresses }, more]);
      return true;
    });
    assert.deepEqual(asked.filter(({ release }) => release === 'now'), []);
  }
  // A build of the version in use that the server ended says nothing, so the new version is tried again.
  const ended = trialWith({ 'trial build': built({ worse: [{ addresses }] }), web: '', 'now trial build': 'process.exit(137)' });
  await assert.rejects(ended.trial.build('next', { to: null }), (error) => error instanceof UpdateRefusal && error.what === 'trial');
});

test('ends at once, by its error, where what is done beside it fails, as the backup', async () => {
  const { trial } = trialWith({ 'trial build': `${line({ copied: true })}process.stdin.resume(); setInterval(() => {}, 1000);` });
  const failed = new UpdateRefusal('no backup destination took the backup, so nothing is updated', { what: 'backup' });
  await assert.rejects(trial.whole(() => trial.build('next', { to: null, onCopied: () => Promise.reject(failed) }), assert.fail), failed);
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

test('holds the saves until it is told to end, asking whether they were held all the while, and refuses where they cannot be held', async () => {
  const holder = (answers, more = '') => `const answers = ${JSON.stringify(answers)}; process.stdin.on("end", () => process.exit(0)); process.stdin.on("data", (lines) => { for (const one of String(lines).trim().split("\\n")) console.log(answers.shift()); }); console.log("held"); ${more}`;
  const { trial, asked } = trialWith({ hold: holder(['whole', 'whole', 'broken']) });
  const hold = await trial.holdSaves();
  assert.deepEqual(asked[0].options.volumes, { 'site_backup-control': '/backup-control', 'site_build-control': '/live/control:ro' });
  assert.deepEqual(await Promise.all([hold.broken(), hold.broken()]), [false, false]);
  assert.equal(await hold.broken(), true);
  await hold.end();
  assert.equal(await hold.broken(), true, 'and as it ended');
  // One that is gone before it was told to end, though this process was kept from hearing of it.
  const killed = await trialWith({ hold: holder([], 'setTimeout(() => process.exit(137), 50);') }).trial.holdSaves();
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  assert.equal(await killed.broken(), true);
  await killed.end();
  const silent = await trialWith({ hold: 'process.stdin.on("end", () => process.exit(0)); process.stdin.resume(); console.log("held");' }).trial.holdSaves({ within: 100 });
  assert.equal(await silent.broken(), true, 'nor one that does not answer');
  await silent.end();
  const { trial: broken } = trialWith({ hold: 'console.error("no space left on device"); process.exit(1)' });
  await assert.rejects(broken.holdSaves(), (error) => error instanceof UpdateRefusal && error.what === 'room' && error.message === 'what people save could not be held while the site\'s data moves, so nothing is updated: no space left on device', 'a full disk by its own name');
});

test('says what it waits for before it holds the saves, and is stopped by a signal as it waits', async () => {
  const waits = 'console.log("waits for the build that runs");';
  const said = [];
  const hold = await trialWith({ hold: `process.stdin.on("end", () => process.exit(0)); process.stdin.resume(); ${waits} console.log("held");` }).trial.holdSaves({ within: 100, log: (words) => said.push(words) });
  assert.deepEqual(said, ['waits for the build that runs']);
  await hold.end();
  const { trial } = trialWith({ hold: `${waits} setTimeout(() => process.kill(process.ppid, 'SIGTERM'), 50); setInterval(() => {}, 1000);` });
  await assert.rejects(trial.holdSaves({ log: () => {} }), (error) => error instanceof UpdateRefusal && error.message === 'the update was stopped by SIGTERM, so nothing is updated');
});

test('claims the builds, saying what it waits for until nothing holds them, until it is told to end', async () => {
  const { trial, asked } = trialWith({ claim: `${line({ waits: 'waiting for the purge that runs to end, for 30 minutes at the most' })}${line({ taken: true })}process.stdin.on("end", () => process.exit(0)); process.stdin.resume();` });
  const said = [];
  const listeners = process.listenerCount('SIGTERM');
  const claim = await trial.claim((words) => said.push(words));
  assert.deepEqual(said, ['waiting for the purge that runs to end, for 30 minutes at the most']);
  assert.deepEqual([asked[0].release, asked[0].options.name, asked[0].options.volumes], ['now', 'site-update-claim', { 'site_build-control': '/live/control' }]);
  assert.equal(process.listenerCount('SIGTERM'), listeners);
  await claim.end();
  await claim.end();
});

test('refuses the update for now where the builds are held for as long as it waits, where they cannot be claimed, and where a signal stops it as it waits', async () => {
  const refused = async (script, matching, what) => {
    await assert.rejects(trialWith({ claim: script }).trial.claim(() => {}), (error) => {
      assert.ok(error instanceof UpdateRefusal, error.stack);
      assert.match(error.message, matching);
      assert.equal(error.what, what);
      return true;
    });
  };
  await refused(line({ refused: 'the purge that runs has held the site\'s builds back for 30 minutes' }), /^the purge that runs has held the site's builds back for 30 minutes, .*so nothing is updated$/, 'builds');
  await refused('console.error("docker: Error response from daemon: no such image"); process.exit(125)', /no such image, so nothing is updated$/, 'trial');
  await refused('console.error("konzilo-trial: Error: ENOSPC: no space left on device, open"); process.exit(1)', /disk filled/, 'room');
  const listeners = process.listenerCount('SIGTERM');
  await refused(`${line({ waits: 'waiting' })}setTimeout(() => process.kill(process.ppid, 'SIGTERM'), 50); setInterval(() => {}, 1000);`, /^the update was stopped by SIGTERM, so nothing is updated$/, null);
  assert.equal(process.listenerCount('SIGTERM'), listeners);
});

test('claims the builds for an update that was stopped, and goes on where they are still held once it has waited for as long as it is told, or where they cannot be claimed', async () => {
  const claimed = async (script, how = { atMost: 0 }) => {
    const { trial, asked } = trialWith({ claim: script });
    const said = [];
    const claim = await trial.claim((words) => said.push(words), how);
    await claim.end();
    return { said, words: asked[0].words };
  };
  assert.deepEqual(await claimed(`${line({ taken: true, despite: 'the purge that runs still holds the site\'s builds back' })}process.stdin.on("end", () => process.exit(0)); process.stdin.resume();`), {
    said: ['the purge that runs still holds the site\'s builds back, which the site\'s first build waits for'],
    words: ['claim', '0'],
  });
  // Where the purge's program does not run, which a purge is not waited for then.
  assert.deepEqual((await claimed(`${line({ taken: true })}process.stdin.on("end", () => process.exit(0)); process.stdin.resume();`, { atMost: 1000, purges: false })).words, ['claim', '1000', 'past-purge']);
  const { said } = await claimed('console.error("docker: Error response from daemon: no such image"); process.exit(125)');
  assert.equal(said.length, 1);
  assert.match(said[0], /^the site's builds could not be claimed, so a purge may begin before the site's first build: .*no such image/);
  await assert.rejects(trialWith({ claim: `${line({ waits: 'waiting' })}setTimeout(() => process.kill(process.ppid, 'SIGTERM'), 50); setInterval(() => {}, 1000);` }).trial.claim(() => {}, { atMost: 1000 }), /^UpdateRefusal: the update was stopped by SIGTERM|stopped by SIGTERM/);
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
