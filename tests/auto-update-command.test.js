// `konzilo auto-update` on a server (ADR 0013), as its own program runs it, against stand-ins for
// Docker and systemd: it says and sets the timer's mode, runs a tick, never beside another command
// that changes the site, and asks the release address without a word of the site. What a tick does is
// tests/update-timer.test.js's.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { recordUse } from '../src/launcher/store.js';
import { autoUpdate, noTimerSaid } from '../src/update/timer-mode.js';
import { UNITS } from '../src/update/timer-units.js';
import { flockIn } from './lib/flock.js';

const CHECKOUT = fileURLToPath(new URL('../', import.meta.url));
const IN_USE = '7.4.2';
let folder;
let listing;
// Each request the release address has got, whole but for its connection.
const requests = [];
let published = [];
before(async () => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-auto-update-${process.pid}-`)));
  listing = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      requests.push({ method: request.method, url: request.url, headers: request.headers, body });
      response.setHeader('content-type', 'application/json');
      const files = (version) => [`konzilo-core-${version}.tgz`, `konzilo-compose-${version}.tgz`].flatMap((name) => [name, `${name}.sigstore.json`]);
      response.end(JSON.stringify(published.map((version) => ({ tag_name: `v${version}`, name: `v${version}`, draft: false, prerelease: false, assets: files(version).map((name) => ({ name, browser_download_url: `http://${request.headers.host}/${name}` })) }))));
    });
  });
  await new Promise((done) => listing.listen(0, '127.0.0.1', done));
});
after(async () => {
  listing.closeAllConnections();
  await new Promise((done) => listing.close(done));
  rmSync(folder, { recursive: true, force: true });
});

// A server's site that runs IN_USE, `settings` the lines of its server.env, and in `bin` a stand-in
// for Docker, which reads the settings, says that the site runs and who its Admins are, and waits,
// once asked for them, while the file `wait` is there; and one for systemctl, whose timer is as the
// file `timer` says, `enabled` or `disabled`, and which knows none where that file is not there; its
// service's environment is the file `units`'. The backup's state is the file `backup`, where it is there.
let made = 0;
function serverSite(settings = '') {
  made += 1;
  const at = join(folder, `server-${made}`);
  const site = join(at, 'site');
  const store = join(at, 'store');
  const bin = flockIn(join(at, 'bin'));
  mkdirSync(site, { recursive: true });
  writeFileSync(join(site, 'package.json'), JSON.stringify({ name: 'acme', engines: { konzilo: '7' } }));
  writeFileSync(join(site, '.env'), 'KONZILO_SITE=acme\n');
  writeFileSync(join(site, '.gitignore'), '/server.env\n');
  writeFileSync(join(site, 'server.env'), `KONZILO_PUBLIC_HOST=www.acme.example\nKONZILO_FORGEJO_MAIL=true\nKONZILO_FORGEJO_SMTP_ADDR=smtp.acme.example\nKONZILO_FORGEJO_MAIL_FROM=konzilo@acme.example\n${settings}`, { mode: 0o600 });
  const git = (...args) => assert.equal(spawnSync('git', ['-C', site, '-c', 'user.name=Acme', '-c', 'user.email=acme@example.org', ...args]).status, 0);
  git('init', '--quiet');
  git('add', '.');
  git('commit', '--quiet', '-m', 'The site');
  recordUse(store, site, IN_USE);
  writeFileSync(join(bin, 'docker'), `#!/bin/sh
case " $* " in
  *" config --format json "*) echo '{"name":"acme"}' ;;
  *" config --environment "*) cat '${site}/server.env' ;;
  *" exec -T backup "*" /backup-control/state.json "*) cat '${bin}/backup' ;;
  *" ps "*) echo '{"Service":"web","State":"running"}' ;;
  *" run "*konzilo-tell-admins.js*) cat >>'${bin}/told'; touch '${bin}/asked'; while [ -e '${bin}/wait' ]; do sleep 0.05; done; echo '{"addresses":["anna@acme.example"],"asked":true,"refused":[],"later":[]}' ;;
  *) ;;
esac
`, { mode: 0o755 });
  writeFileSync(join(bin, 'systemctl'), `#!/bin/sh
[ "$1" = show ] && exec cat '${bin}/units'
[ "$1" = is-enabled ] && [ -e '${bin}/timer' ] || { echo not-found; exit 4; }
cat '${bin}/timer'
grep -q enabled '${bin}/timer'
`, { mode: 0o755 });
  writeFileSync(join(bin, 'timer'), 'enabled\n');
  writeFileSync(join(bin, 'units'), `KONZILO_TIMER_UNITS=${UNITS}\n`);
  const run = (...args) => new Promise((done, fail) => {
    const child = spawn(process.execPath, [join(CHECKOUT, 'bin/konzilo.js'), ...args], { cwd: site, env: {
      PATH: `${bin}:${process.env.PATH}`, HOME: bin, GIT_CONFIG_NOSYSTEM: '1', KONZILO_ON_SERVER: '1', KONZILO_STORE: store, KONZILO_RELEASE: IN_USE, KONZILO_CORE: CHECKOUT, KONZILO_RELEASE_ADDRESS: `http://127.0.0.1:${listing.address().port}/releases`, ...run.env,
    }, stdio: ['ignore', 'pipe', 'pipe'] });
    const said = { stdout: '', stderr: '' };
    for (const stream of ['stdout', 'stderr']) child[stream].on('data', (chunk) => (said[stream] += chunk));
    child.on('error', fail);
    child.on('close', (status) => done({ status, ...said }));
  });
  run.env = {};
  return { site, bin, run, env: () => readFileSync(join(site, 'server.env'), 'utf8') };
}

const until = async (there) => {
  for (const by = Date.now() + 20_000; !there();) {
    assert.ok(Date.now() < by, 'what the test waits for never came');
    await new Promise((go) => setTimeout(go, 10));
  }
};

test('says the mode the timer is in, alone on the standard output, and what it means', async () => {
  const none = await serverSite().run('auto-update');
  assert.deepEqual([none.status, none.stdout], [0, 'take\n']);
  assert.match(none.stderr, /^konzilo: the update timer takes a later patch at once, and a new minor between 03:00 and 05:00, .*and tells the site's Admins by mail\n$/);
  const tell = await serverSite('KONZILO_AUTO_UPDATE=tell\nKONZILO_AUTO_UPDATE_WINDOW=22:00-01:30\n').run('auto-update');
  assert.equal(tell.stdout, 'tell\n');
  assert.match(tell.stderr, /tells the site's Admins by mail of each new version, and takes none/);
  const wrong = await serverSite('KONZILO_AUTO_UPDATE=on\n').run('auto-update');
  assert.deepEqual([wrong.status, wrong.stdout], [1, '']);
  assert.match(wrong.stderr, /^konzilo: KONZILO_AUTO_UPDATE in server\.env is "on"/);
});

test('sets the mode in server.env, and says once the server\'s timer follows it', async () => {
  const { bin, run, env } = serverSite('KONZILO_AUTO_UPDATE=take\n');
  const before = env();
  setTimeout(() => writeFileSync(join(bin, 'timer'), 'disabled\n'), 700);
  const off = await run('auto-update', 'off');
  assert.deepEqual([off.status, off.stdout], [0, '']);
  assert.match(off.stderr, /^konzilo: the update timer is off: .*konzilo update/);
  assert.doesNotMatch(off.stderr, /does not follow/);
  assert.equal(env(), before.replace('KONZILO_AUTO_UPDATE=take', 'KONZILO_AUTO_UPDATE=off'));
});

test('says what to do where the server has no timer, or it does not follow', async () => {
  const older = serverSite();
  rmSync(join(older.bin, 'timer'));
  const none = await older.run('auto-update', 'take');
  assert.equal(none.status, 0);
  assert.match(none.stderr, /^konzilo: this server has no update timer, which takes Konzilo's new versions by itself: run the install line again, which sets one up and leaves the site as it is$/m);
  // As by a unit that failed: said, with the command that shows why, once it has had its time.
  const stuck = serverSite();
  const said = [];
  const { PATH } = process.env;
  process.env.PATH = `${stuck.bin}:${PATH}`;
  try {
    await assert.rejects(autoUpdate({ mode: 'off' }, { folder: stuck.site, log: (line) => said.push(line), say: () => {}, within: 300 }), /server\.env now has KONZILO_AUTO_UPDATE=off, but the server's timer does not follow it yet.*systemctl status konzilo-auto-update-mode/s);
  } finally {
    process.env.PATH = PATH;
  }
  assert.match(stuck.env(), /^KONZILO_AUTO_UPDATE=off$/m);
});

// A server set up before the timer updates its site only as a person asks, who is told of it here. A
// start ends by the same line, which only a release's own images let it come to.
test('ends an update with what to do where the server has no timer, and with nothing where it has one or has it off, or where the install line is what runs', async () => {
  published = [IN_USE];
  const { site, bin, run } = serverSite();
  const having = await run('update');
  assert.deepEqual([having.status, having.stdout], [0, 'up to date\n'], having.stderr);
  assert.doesNotMatch(having.stderr, /update timer/);
  rmSync(join(bin, 'timer'));
  const without = await run('update');
  assert.deepEqual([without.status, without.stdout], [0, 'up to date\n']);
  assert.equal(without.stderr, `${having.stderr}konzilo: this server has no update timer, which takes Konzilo's new versions by itself: run the install line again, which sets one up and leaves the site as it is\n`);
  // The line sets the timer up itself, once the site it starts has started.
  run.env = { KONZILO_HOLDS_SITE: '9' };
  assert.equal((await run('update')).stderr, having.stderr);
  run.env = {};
  writeFileSync(join(site, 'server.env'), 'KONZILO_AUTO_UPDATE=off\n', { flag: 'a' });
  assert.equal((await run('update')).stderr, having.stderr);
  // Nor on a local copy, or on a machine that has no systemd.
  assert.equal(noTimerSaid(tmpdir(), { env: {} }), null);
  const settings = readFileSync(join(site, 'server.env'), 'utf8').replace('KONZILO_AUTO_UPDATE=off\n', '');
  writeFileSync(join(site, 'server.env'), settings);
  rmSync(join(bin, 'systemctl'));
  if (spawnSync('systemctl', ['--version']).error) assert.equal((await run('update')).stderr, having.stderr);
});

// No update renews what the install line left on the server.
test('says that the install line is to be run again where the timer\'s units, or the Node Konzilo\'s command starts on, are older than the release wants', async () => {
  const { bin, run } = serverSite();
  run.env = { KONZILO_LAUNCHER_NODE: process.versions.node };
  assert.doesNotMatch((await run('auto-update')).stderr, /install line/);
  run.env = { KONZILO_LAUNCHER_NODE: '22.1.0' };
  const node = (await run('auto-update')).stderr;
  assert.ok(node.includes(`konzilo: Konzilo's command starts on Node 22.1.0, and Konzilo ${IN_USE} runs on ${process.versions.node}: run the install line again on the server`), node);
  run.env = {};
  writeFileSync(join(bin, 'units'), 'KONZILO_TIMER_UNITS=0\n');
  assert.match((await run('auto-update')).stderr, /^konzilo: the update timer's units are older than Konzilo 7\.4\.2 wants them: run the install line again on the server/m);
});

test('refuses what it does not know, outside a server too, and another account than the site\'s', async () => {
  const { site, run, env } = serverSite();
  const before = env();
  for (const args of [['on'], ['take', 'tell'], ['--off']]) {
    const refused = await run('auto-update', ...args);
    assert.equal(refused.status, 2, refused.stderr);
    assert.match(refused.stderr, /Try 'konzilo auto-update --help'/);
  }
  run.env = { NODE_OPTIONS: '--import=data:text/javascript,process.getuid=()=>4242' };
  const other = await run('auto-update', 'off');
  assert.deepEqual([other.status, other.stderr], [1, `konzilo: konzilo auto-update runs as the account that owns the site's folder, ${userInfo().username}, so nothing is changed: run it so:\n  sudo -u ${userInfo().username} -i sh -c 'cd ${site} && konzilo auto-update off'\n`]);
  assert.equal(env(), before);
  run.env = {};
  rmSync(join(site, 'server.env'));
  const nowhere = await run('auto-update');
  assert.equal(nowhere.status, 1);
  assert.match(nowhere.stderr, /this folder holds no server\.env: konzilo auto-update runs on a server/);
});

test('asks the release address for its list with nothing of the site in the request', async () => {
  published = [IN_USE];
  requests.length = 0;
  const { run } = serverSite();
  const { status, stderr } = await run('auto-update', 'run');
  assert.deepEqual([status, stderr], [0, '']);
  assert.equal(requests.length, 1);
  const [{ method, url, headers, body }] = requests;
  assert.deepEqual([method, url, body], ['GET', '/releases', '']);
  const { host, connection, ...own } = headers;
  assert.ok(host.startsWith('127.0.0.1') && connection);
  assert.deepEqual(Object.keys(own).sort(), ['accept', 'accept-encoding', 'accept-language', 'sec-fetch-mode', 'user-agent']);
  assert.equal(own['user-agent'], 'konzilo');
  assert.doesNotMatch(JSON.stringify(own), new RegExp(`acme|${IN_USE.replaceAll('.', '\\.')}|${userInfo().username}`));
});

test('never runs beside another command that changes the site: the timer goes away, and a person is told that it runs', async () => {
  published = ['8.0.0', IN_USE];
  const { site, bin, run } = serverSite();
  writeFileSync(join(bin, 'wait'), '');
  const ticking = run('auto-update', 'run');
  await until(() => existsSync(join(bin, 'asked')));
  const [, since] = readFileSync(join(site, '..', 'site-hold'), 'utf8').split('\n');
  for (const command of ['update', 'start']) {
    const refused = await run(command);
    assert.deepEqual([refused.status, refused.stderr], [1, `konzilo: konzilo auto-update run, begun at ${since}, still runs on this site, so konzilo ${command} changes nothing meanwhile: run it again once that has ended\n`]);
  }
  // The mode is set all the same, without waiting for an update under way.
  assert.equal((await run('auto-update', 'tell')).status, 0);
  // And another tick, as where a person runs one by hand.
  rmSync(join(site, '..', 'update-timer.json'), { force: true });
  const second = await run('auto-update', 'run');
  assert.equal(second.status, 0);
  assert.match(second.stderr, /^konzilo: konzilo auto-update run, begun at .* still runs on this site/m);
  rmSync(join(bin, 'wait'));
  const { status, stderr } = await ticking;
  assert.equal(status, 0, stderr);
  assert.match(readFileSync(join(bin, 'told'), 'utf8'), /www\.acme\.example: Konzilo 8 is out/);
});

test('leaves a release for a later tick while the backup\'s own state says that one is under way, and holds nothing back without it', async () => {
  published = ['7.4.3', IN_USE];
  const { bin, run } = serverSite();
  const backup = (trying) => writeFileSync(join(bin, 'backup'), JSON.stringify({ destinations: [{ number: 1, trying }], refused: [] }));
  backup(new Date(Date.now() - 60_000).toISOString());
  const waits = await run('auto-update', 'run');
  assert.equal(waits.status, 0);
  assert.match(waits.stderr, /^konzilo: Konzilo 7\.4\.3 is out, and waits for the backup that has been under way since .*\n$/);
  assert.deepEqual(await run('auto-update', 'run'), { status: 0, stdout: '', stderr: '' }, 'said once');
  // It is then tried, which these stand-ins let come no further.
  rmSync(join(bin, 'backup'));
  assert.match((await run('auto-update', 'run')).stderr, /Konzilo 7\.4\.3 is out: updating the site from Konzilo 7\.4\.2/);
});
