// The site that starts after `konzilo import` or `konzilo restore` is the one that was brought in,
// whatever it is named (ADR 0006, ADR 0099): on a server, where a site's folder that holds nothing
// but what `konzilo new-site` made takes the archive's files, the Compose project they name is the
// one filled, and what the folder's project held is gone; the site's backups go on in its own
// series; what breaks midway is brought right by the command it names; and nothing of another
// project is touched. The commands are Konzilo's own, with Docker stood in for by a program that
// keeps several projects (tests/lib/projects-docker.mjs), one of them, `beside`, no command's to touch.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { dockerOf } from '../src/archive/compose-project.js';
import { LaterRelease, OtherMajor } from '../src/archive/import.js';
import { writeArchive } from '../src/archive/index.js';
import { RestoreRefusal, restoreSite, snapshotsOf } from '../src/archive/restore.js';
import { coreVersion } from '../src/archive/version.js';
import { majorOf } from '../src/launcher/pick.js';
import { flockIn } from './lib/flock.js';

const KONZILO = fileURLToPath(new URL('../bin/konzilo.js', import.meta.url));
const DOCKER = fileURLToPath(new URL('./lib/projects-docker.mjs', import.meta.url));
const work = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-archive-moved-')));
after(() => rmSync(work, { recursive: true, force: true }));
let made = 0;

const git = (at, ...args) => {
  const { status, stdout, stderr } = spawnSync('git', ['-c', 'user.name=Developer', '-c', 'user.email=developer@example.org', ...args], { cwd: at, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
  assert.equal(status, 0, stderr);
  return stdout.trim();
};

// The folder of the site `name` in `at`, one commit of `message`, with `files` beside its own.
function siteIn(at, name, { message = `Make the site ${name} with konzilo new-site`, files = {} } = {}) {
  mkdirSync(at, { recursive: true });
  git(at, 'init', '--quiet', '--initial-branch=main');
  const own = { '.env': `KONZILO_SITE=${name}\n`, '.gitignore': '/server.env\n', 'package.json': `${JSON.stringify({ name, engines: { konzilo: majorOf(coreVersion()) } })}\n`, ...files };
  for (const [file, text] of Object.entries(own)) writeFileSync(join(at, file), text);
  git(at, 'add', '--all');
  git(at, 'commit', '--quiet', `--message=${message}`);
  return at;
}

// A whole archive of the site acme, made at the commit of its folder `at`, whose service holds
// `service`: { file, commit }.
async function archiveOfAcme(at, { service = 'acme\'s own' } = {}) {
  const parts = join(work, `parts-${(made += 1)}`);
  mkdirSync(parts);
  const database = new DatabaseSync(join(parts, 'forgejo.db'));
  database.exec(`CREATE TABLE user (name TEXT, lower_name TEXT, type INTEGER);
    CREATE TABLE repository (owner_name TEXT, lower_name TEXT, default_branch TEXT);
    INSERT INTO user VALUES ('acme', 'acme', 1), ('anna', 'anna', 0);
    INSERT INTO repository VALUES ('acme', 'source', 'main')`);
  database.close();
  git(at, 'bundle', 'create', '--quiet', join(parts, 'site.bundle'), '--all');
  const file = join(work, `acme-${made}.konzilo`);
  await writeArchive(file, {
    kind: 'whole', holds: ['site'], visitorsLeftOnServer: false, site: 'acme', core: coreVersion(), forgejo: '17.0.2', hosts: ['acme.example'], instruction: '# Acme\n',
    parts: [
      { path: 'site.bundle', file: join(parts, 'site.bundle') },
      { path: 'forgejo/forgejo.db', file: join(parts, 'forgejo.db') },
      { path: 'service/service.sqlite', bytes: Buffer.from(service) },
      { path: 'state/instance-token', bytes: Buffer.from('acme\'s token') },
    ],
  });
  return { file, commit: git(at, 'rev-parse', 'HEAD') };
}

const OF_BESIDE = ['beside_forgejo-data', 'beside_service-data'];

// A machine with Docker stood in for, that runs the site `beside` from a folder of its own, and whose
// folder `site` is a server's, as the install line leaves it with no repository named:
// { site, at, env, konzilo(...args), volumes(), service(project), starts(), fails(words) }, `at` the
// stand-in's folder, `service` what the service's volume of a project holds, `starts` the project a
// start in the folder opens, and `fails` has Docker fail a command that holds the words, or none.
function machine({ name = 'site', site = undefined } = {}) {
  const root = join(work, `machine-${(made += 1)}`);
  const at = join(root, 'docker');
  const bin = flockIn(join(root, 'bin'));
  mkdirSync(join(at, 'volumes'), { recursive: true });
  writeFileSync(join(at, 'password'), 'instance password\n');
  writeFileSync(join(at, 'backups.json'), JSON.stringify({ snapshots: [], purges: {} }));
  writeFileSync(join(bin, 'docker'), `#!/bin/sh\nexec '${process.execPath}' '${DOCKER}' "$@"\n`);
  chmodSync(join(bin, 'docker'), 0o755);
  const folder = site ?? siteIn(join(root, 'site'), name);
  writeFileSync(join(folder, 'server.env'), 'KONZILO_PUBLIC_HOST=example.org\n');
  mkdirSync(join(root, 'beside'));
  for (const volume of OF_BESIDE) {
    mkdirSync(join(at, 'volumes', volume));
    writeFileSync(join(at, 'volumes', volume, 'kept'), 'beside\'s own');
  }
  writeFileSync(join(at, 'docker.json'), JSON.stringify({ containers: [{ project: 'beside', service: 'web', folder: join(root, 'beside'), running: true }], networks: ['bridge', 'beside_default'] }));
  const env = { PATH: `${bin}:${process.env.PATH}`, HOME: root, GIT_CONFIG_NOSYSTEM: '1', STAND_IN: at };
  const docker = () => JSON.parse(readFileSync(join(at, 'docker.json'), 'utf8'));
  return {
    site: folder,
    at,
    env,
    docker,
    konzilo: (...args) => spawnSync(process.execPath, [KONZILO, ...args], { cwd: folder, env, encoding: 'utf8' }),
    compose: (...args) => spawnSync(join(bin, 'docker'), ['compose', '--project-directory', folder, ...args], { cwd: folder, env: { ...env, COMPOSE_ENV_FILES: '.env,server.env' }, encoding: 'utf8' }),
    volumes: () => readdirSync(join(at, 'volumes')).filter((volume) => !OF_BESIDE.includes(volume)).sort(),
    service: (project) => readFileSync(join(at, 'volumes', `${project}_service-data/service.sqlite`), 'utf8'),
    starts() {
      return JSON.parse(this.compose('config', '--format', 'json').stdout).name;
    },
    fails(words) {
      if (words) writeFileSync(join(at, 'fails'), words);
      else rmSync(join(at, 'fails'));
    },
    // That `beside` is as it was, its volumes, what they hold, its container and its network.
    besideAsItWas() {
      for (const volume of OF_BESIDE) assert.deepEqual([readdirSync(join(at, 'volumes', volume)), readFileSync(join(at, 'volumes', volume, 'kept'), 'utf8')], [['kept'], 'beside\'s own'], volume);
      const { containers, networks } = docker();
      assert.deepEqual(containers.filter(({ project }) => project === 'beside'), [{ project: 'beside', service: 'web', folder: join(root, 'beside'), running: true }]);
      assert.ok(networks.includes('beside_default'));
      const asked = existsSync(join(at, 'log')) ? readFileSync(join(at, 'log'), 'utf8') : '';
      assert.doesNotMatch(asked, /beside/, 'no command names it');
    },
  };
}

// The organisation that owns the repositories in the Forgejo of `project`, on `on`, a machine.
function organisationIn(on, project) {
  const database = new DatabaseSync(join(on.at, 'volumes', `${project}_forgejo-data/data/gitea.db`), { readOnly: true });
  try {
    return database.prepare('SELECT name FROM user WHERE type = 1').all().map(({ name }) => name);
  } finally {
    database.close();
  }
}

// That the site a start opens in the folder of `on` is acme, whole, and `site` is nowhere.
function opensAcme(on, service = 'acme\'s own') {
  assert.equal(on.starts(), 'acme');
  assert.equal(on.service('acme'), service);
  assert.deepEqual(organisationIn(on, 'acme'), ['acme']);
  assert.deepEqual(on.volumes().filter((volume) => !volume.startsWith('acme_')), [], 'nothing of the project the folder named before');
  assert.deepEqual(on.docker().containers.filter(({ project }) => project === 'site'), []);
  assert.deepEqual(on.docker().networks.filter((network) => network.startsWith('site_')), []);
  on.besideAsItWas();
}

const acme = siteIn(join(work, 'acme'), 'acme', { message: 'The developer\'s own' });

test('fills the project a start then opens, the archive\'s, in a server\'s folder of another name', async () => {
  const on = machine();
  const { file, commit } = await archiveOfAcme(acme);
  const { status, stderr } = on.konzilo('import', file);
  assert.equal(status, 0, stderr);
  assert.equal(git(on.site, 'rev-parse', 'HEAD'), commit);
  opensAcme(on);
});

// Runs the commands a message gives, each on a line of its own that begins with two spaces, as they
// are typed in the folder of `on`, but the start, which the stand-in has none of: those run.
function runsWhatIsSaid(on, stderr) {
  const said = stderr.split('\n').filter((line) => line.startsWith('  konzilo ')).map((line) => line.trim());
  assert.equal(said.at(-1), 'konzilo start', stderr);
  for (const command of said.slice(0, -1)) {
    const done = on.konzilo(...command.split(' ').slice(1));
    assert.equal(done.status, 0, `${command}: ${done.stderr}`);
  }
  return said.slice(0, -1);
}

test('takes a site that runs under the folder\'s name away with --replace, and nothing of it is left, nor anything of another project\'s touched', async () => {
  const on = machine();
  on.compose('up');
  assert.deepEqual(on.docker().containers.filter(({ project }) => project === 'site').length, 3);
  const { file } = await archiveOfAcme(acme);
  const refused = on.konzilo('import', file);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /this site's Compose project, site, holds data already, in site_forgejo-data, .*\. Give --replace to stop it and replace its data with the archive's/);
  assert.equal(on.starts(), 'site');
  assert.ok(on.docker().containers.filter(({ project }) => project === 'site').every(({ running }) => running), 'it runs on');
  const { status, stderr } = on.konzilo('import', '--replace', file);
  assert.equal(status, 0, stderr);
  assert.match(stderr, /^konzilo: stopping site and removing its data, since the site goes by the archive's name from here, acme$/m);
  opensAcme(on);
});

test('refuses data that is there already under the archive\'s name, changing nothing, and replaces it with --replace', async () => {
  const on = machine();
  const { file } = await archiveOfAcme(acme);
  // As a folder made anew leaves it, the volumes of the one before it still there.
  mkdirSync(join(on.at, 'volumes/acme_service-data'));
  writeFileSync(join(on.at, 'volumes/acme_service-data/service.sqlite'), 'an earlier acme');
  mkdirSync(join(on.at, 'volumes/acme_caddy-data'));
  writeFileSync(join(on.at, 'volumes/acme_caddy-data/certificate'), 'an earlier acme\'s');
  const head = git(on.site, 'rev-parse', 'HEAD');
  const refused = on.konzilo('import', file);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /^konzilo: the archive's site goes by the name acme, and a Compose project of that name holds data here already, in acme_service-data, acme_caddy-data, so nothing is changed\. Give --replace to replace its data with the archive's$/m);
  assert.deepEqual([git(on.site, 'rev-parse', 'HEAD'), on.service('acme'), existsSync(join(on.site, '..', 'restore-unfinished'))], [head, 'an earlier acme', false]);
  const { status, stderr } = on.konzilo('import', '--replace', file);
  assert.equal(status, 0, stderr);
  assert.ok(!on.volumes().includes('acme_caddy-data'), 'every volume the project had');
  opensAcme(on);
});

test('leaves a site of the archive\'s name that another folder here runs alone, with --replace too', async () => {
  const on = machine();
  const { file } = await archiveOfAcme(acme);
  const other = join(on.at, '..', 'other');
  mkdirSync(other);
  const keep = JSON.parse(readFileSync(join(on.at, 'docker.json'), 'utf8'));
  keep.containers.push({ project: 'acme', service: 'web', folder: other, running: true });
  writeFileSync(join(on.at, 'docker.json'), JSON.stringify(keep));
  mkdirSync(join(on.at, 'volumes/acme_service-data'));
  writeFileSync(join(on.at, 'volumes/acme_service-data/service.sqlite'), 'the other folder\'s');
  const refused = on.konzilo('import', '--replace', file);
  assert.equal(refused.status, 1);
  assert.ok(refused.stderr.includes(`konzilo: the archive's site goes by the name acme, and so does the site in ${other}, which --replace does not replace from here, so nothing is changed. Run konzilo import in that folder, or, where that site is no longer to be, take it away first by docker compose --project-name acme down --volumes, which removes its data\n`), refused.stderr);
  assert.deepEqual([on.service('acme'), on.docker(), on.starts()], ['the other folder\'s', keep, 'site']);
  // One whose folder is gone is what was left behind.
  rmSync(other, { recursive: true });
  assert.equal(on.konzilo('import', '--replace', file).status, 0);
  opensAcme(on);
});

// ADR 0006: a site renamed on the move takes its new name.
test('fills the folder\'s own project where its own files give the site a new name, and touches no project of the old one', async () => {
  const { file } = await archiveOfAcme(acme);
  const renamed = join(work, 'harbour');
  git(work, 'clone', '--quiet', acme, renamed);
  writeFileSync(join(renamed, '.env'), 'KONZILO_SITE=harbour\n');
  git(renamed, 'commit', '--quiet', '--all', '--message=Rename the site');
  const on = machine({ site: renamed });
  mkdirSync(join(on.at, 'volumes/acme_service-data'));
  writeFileSync(join(on.at, 'volumes/acme_service-data/service.sqlite'), 'the old name\'s');
  const { status, stderr } = on.konzilo('import', '--replace', file);
  assert.equal(status, 0, stderr);
  assert.deepEqual([on.starts(), on.service('harbour'), organisationIn(on, 'harbour'), on.service('acme')], ['harbour', 'acme\'s own', ['harbour'], 'the old name\'s']);
  on.besideAsItWas();
});

test('goes by the server\'s own settings, which Compose reads after the archive\'s, where they name the site or its project', async () => {
  const { file } = await archiveOfAcme(acme);
  const named = machine();
  writeFileSync(join(named.site, 'server.env'), 'KONZILO_PUBLIC_HOST=example.org\nKONZILO_SITE=quay\n');
  const byName = named.konzilo('import', file);
  assert.equal(byName.status, 0, byName.stderr);
  assert.deepEqual([named.starts(), named.service('quay'), organisationIn(named, 'quay')], ['quay', 'acme\'s own', ['quay']]);
  const projected = machine();
  writeFileSync(join(projected.site, 'server.env'), 'KONZILO_PUBLIC_HOST=example.org\nCOMPOSE_PROJECT_NAME=live\n');
  projected.compose('up');
  const byProject = projected.konzilo('import', '--replace', file);
  assert.equal(byProject.status, 0, byProject.stderr);
  assert.deepEqual([projected.starts(), projected.service('live'), organisationIn(projected, 'live')], ['live', 'acme\'s own', ['acme']]);
  assert.deepEqual(projected.volumes().filter((volume) => !volume.startsWith('live_')), []);
});

test('says what to run where the import breaks, whichever step it breaks in, and that brings the site in whole', async () => {
  const { file } = await archiveOfAcme(acme);
  for (const [words, step, held] of [
    ['down --volumes', /the import broke while stopping site and removing its data/, 'site'],
    ['acme_forgejo-data:/var/lib/gitea', /the import broke while making Forgejo's data/, 'acme'],
    ['acme_state:/state', /the import broke while putting the seed's state back/, 'acme'],
  ]) {
    const on = machine();
    on.compose('up');
    on.fails(words);
    const broke = on.konzilo('import', '--replace', file);
    assert.equal(broke.status, 1, words);
    assert.match(broke.stderr, step);
    assert.equal(on.starts(), held, words);
    const start = on.konzilo('start');
    assert.match(start.stderr, /an import begun on this server did not finish, so the site is not started/, words);
    on.fails(null);
    assert.deepEqual(runsWhatIsSaid(on, broke.stderr), [`konzilo import --replace ${file}`]);
    assert.equal(existsSync(join(on.site, '..', 'restore-unfinished')), false);
    opensAcme(on);
  }
});

// The backups a destination holds on `on`, a machine: `snapshots`, each { id, time, site, file }, and
// the record of `purges`, by each site's name.
const holdsBackups = (on, snapshots, purges = {}) => writeFileSync(join(on.at, 'backups.json'), JSON.stringify({ snapshots, purges }));
const snapshotOf = (site, file, day, id = `${day}`.repeat(32)) => ({ id, time: `2026-12-${day}T03:00:01Z`, site, file });
const aPurge = (id, done) => ({ id, at: done, done, by: { login: 'anna', name: 'Anna' }, request: { path: `articles/${id}.md` } });

// A restore in the folder of `on`, a machine, as Konzilo's command runs one on a server once it has
// checked the images: what it gave, with `lines`, what it logged, and `marked`, whether it left the
// site marked as half made.
async function restores(on, given = {}) {
  const lines = [];
  let marked = false;
  try {
    const restored = await restoreSite({ folder: on.site, docker: dockerOf({ folder: on.site, env: on.env }), server: true, log: (line) => lines.push(line), changing: () => (marked = true), unchanged: () => (marked = false), ...given });
    return { ...restored, lines };
  } catch (error) {
    throw Object.assign(error, { lines, marked });
  }
}
const purgedIn = (on) => (existsSync(join(on.at, 'purged.json')) ? JSON.parse(readFileSync(join(on.at, 'purged.json'), 'utf8')) : null);

test('restores a backup by the name its site goes by into the project a start then opens, in a new server\'s folder of another name', async () => {
  const on = machine();
  const { file, commit } = await archiveOfAcme(acme);
  holdsBackups(on, [snapshotOf('acme', file, 16), snapshotOf('acme', file, 17)], { acme: [aPurge('p-1', '2026-12-17T10:00:00Z')], site: [aPurge('p-9', '2026-12-17T10:00:00Z')] });
  const { snapshot, lines } = await restores(on);
  assert.equal(snapshot.id, '17'.repeat(32));
  assert.ok(lines.some((line) => /^reading the snapshot 17171717 of destination 1, .*, taken 2026-12-17T03:00:01Z, of the site acme$/.test(line)), lines.join('\n'));
  assert.equal(git(on.site, 'rev-parse', 'HEAD'), commit);
  assert.deepEqual(purgedIn(on), { project: 'acme', ids: ['p-1'] }, 'the purges of its own record, made again in it');
  opensAcme(on);
});

test('restores it with --replace over a site that runs under the folder\'s name, whose own purges are none of its', async () => {
  const on = machine();
  on.compose('up');
  writeFileSync(join(on.at, 'volumes/site_purges-made/unsent.json'), JSON.stringify([aPurge('p-8', '2026-12-17T11:00:00Z')]));
  const { file } = await archiveOfAcme(acme);
  holdsBackups(on, [snapshotOf('site', 'none', 17), snapshotOf('acme', file, 16)]);
  await assert.rejects(restores(on, { snapshot: '1616' }), (error) => error instanceof RestoreRefusal && /this site's Compose project, site, holds data already/.test(error.message));
  await restores(on, { snapshot: '1616', replace: true });
  assert.equal(purgedIn(on), null);
  opensAcme(on);
});

test('refuses a restore over data that is there already under the backup\'s name, the folder\'s project as it was, and replaces it with --replace, making again the purges it had not sent', async () => {
  const on = machine();
  const { file } = await archiveOfAcme(acme);
  holdsBackups(on, [snapshotOf('acme', file, 17)]);
  for (const name of ['service-data', 'purges-made']) mkdirSync(join(on.at, `volumes/acme_${name}`));
  writeFileSync(join(on.at, 'volumes/acme_service-data/service.sqlite'), 'an earlier acme');
  writeFileSync(join(on.at, 'volumes/acme_purges-made/unsent.json'), JSON.stringify([aPurge('p-7', '2026-12-17T12:00:00Z')]));
  await assert.rejects(restores(on), (error) => {
    assert.ok(error instanceof RestoreRefusal, error.stack);
    assert.equal(error.message, 'the backup\'s site goes by the name acme, and a Compose project of that name holds data here already, in acme_service-data, acme_purges-made, so nothing is changed. Give --replace to replace its data with the backup\'s');
    assert.equal(error.marked, false);
    return true;
  });
  assert.deepEqual([on.volumes(), on.service('acme'), on.starts()], [['acme_purges-made', 'acme_service-data'], 'an earlier acme', 'site']);
  await restores(on, { replace: true });
  assert.deepEqual(purgedIn(on), { project: 'acme', ids: ['p-7'] });
  assert.ok(existsSync(join(on.at, 'volumes/acme_purges-made/unsent.json')), 'left where it is, for the backup to send');
  opensAcme(on);
});

test('asks which site to bring back where the destination holds several sites\' backups and the folder holds none of them yet, and lists each by its site', async () => {
  const on = machine();
  const { file } = await archiveOfAcme(acme);
  holdsBackups(on, [snapshotOf('site', 'none', 15), snapshotOf('acme', file, 16), snapshotOf('acme', file, 17)]);
  await assert.rejects(restores(on), (error) => {
    assert.ok(error instanceof RestoreRefusal, error.stack);
    assert.equal(error.message, 'destination 1, sftp:backup@example.net:/site, holds backups of several sites, and this folder holds none of them yet: site (newest 15151515, taken 2026-12-15T03:00:01Z) and acme (newest 17171717, taken 2026-12-17T03:00:01Z). Give the one to bring back, such as konzilo restore 17171717');
    assert.equal(error.marked, false);
    return true;
  });
  assert.deepEqual(on.volumes(), [], 'as it was, so that the restore it names needs no --replace');
  const { snapshots } = await snapshotsOf({ folder: on.site, docker: dockerOf({ folder: on.site, env: on.env }) });
  assert.deepEqual(snapshots.map(({ short, site }) => [short, site]), [['15151515', 'site'], ['16161616', 'acme'], ['17171717', 'acme']]);
  for (const name of on.volumes()) rmSync(join(on.at, 'volumes', name), { recursive: true });
  await restores(on, { snapshot: '17171717' });
  opensAcme(on);
});

test('takes the newest backup of the folder\'s own site where it has any, whatever others the destination holds', async () => {
  const on = machine({ site: siteIn(join(work, 'own-acme'), 'acme', { message: 'The developer\'s own, too' }) });
  const { file } = await archiveOfAcme(on.site);
  holdsBackups(on, [snapshotOf('acme', file, 16), snapshotOf('site', 'none', 17)]);
  const { snapshot } = await restores(on);
  assert.equal(snapshot.site, 'acme');
  assert.deepEqual([on.starts(), on.service('acme')], ['acme', 'acme\'s own']);
});

test('restores a site renamed since its backup under its new name, with the purges noted under either', async () => {
  const { file } = await archiveOfAcme(acme);
  const renamed = join(work, 'lantern');
  git(work, 'clone', '--quiet', acme, renamed);
  writeFileSync(join(renamed, '.env'), 'KONZILO_SITE=lantern\n');
  git(renamed, 'commit', '--quiet', '--all', '--message=Rename the site');
  const on = machine({ site: renamed });
  holdsBackups(on, [snapshotOf('acme', file, 16)], { acme: [aPurge('p-1', '2026-12-16T10:00:00Z')], lantern: [aPurge('p-2', '2026-12-17T10:00:00Z')] });
  await restores(on);
  assert.deepEqual([on.starts(), on.service('lantern'), organisationIn(on, 'lantern')], ['lantern', 'acme\'s own', ['lantern']]);
  assert.deepEqual(purgedIn(on), { project: 'lantern', ids: ['p-1', 'p-2'] });
  assert.deepEqual(on.volumes().filter((volume) => !volume.startsWith('lantern_')), []);
});

test('brings a site in whole by the same restore again, whichever step it broke in', async () => {
  const { file } = await archiveOfAcme(acme);
  for (const words of ['down --volumes', 'acme_forgejo-data:/var/lib/gitea', 'acme_state:/state', 'konzilo-purge.js']) {
    const on = machine();
    holdsBackups(on, [snapshotOf('acme', file, 17)], { acme: [aPurge('p-1', '2026-12-17T10:00:00Z')] });
    on.fails(words);
    await assert.rejects(restores(on), (error) => error instanceof RestoreRefusal && error.marked && /The site is left stopped/.test(error.message), words);
    assert.deepEqual(on.docker().containers.filter(({ project, running }) => running && project !== 'beside'), [], words);
    on.fails(null);
    // As the mark has it, which a start gives (src/update/hand-over.js, handedArgs()).
    await restores(on, { replace: true });
    assert.deepEqual(purgedIn(on), { project: 'acme', ids: ['p-1'] });
    opensAcme(on);
  }
});

test('hands a restore on with nothing left of what it made, so that the release that takes it asks of the data there itself', async () => {
  const { file } = await archiveOfAcme(siteIn(join(work, 'newer'), 'acme', { message: 'The developer\'s own', files: { 'package.json': '{"engines":{"konzilo":"99"}}\n' } }));
  const on = machine();
  holdsBackups(on, [snapshotOf('acme', file, 17)]);
  await assert.rejects(restores(on, { files: { releaseOf: async () => '99.0.1' } }), (error) => error instanceof OtherMajor && error.version === '99.0.1' && error.marked === false);
  assert.deepEqual([on.volumes(), on.starts()], [[], 'site']);
  const later = { importArchive: async () => {
    throw new LaterRelease({ version: '99.0.1', why: 'the backup was made by Konzilo 99.0.1' });
  } };
  await assert.rejects(restores(on, later), (error) => error instanceof LaterRelease && error.marked === false);
  assert.deepEqual(on.volumes(), []);
});

test('restores under the name, or into the project, the server\'s own settings give, and takes no other site\'s purges for its own there', async () => {
  const { file } = await archiveOfAcme(acme);
  const named = machine();
  writeFileSync(join(named.site, 'server.env'), 'KONZILO_PUBLIC_HOST=example.org\nKONZILO_SITE=quay\n');
  // A project of the backup's name is none of what this one fills.
  mkdirSync(join(named.at, 'volumes/acme_service-data'));
  writeFileSync(join(named.at, 'volumes/acme_service-data/service.sqlite'), 'another\'s');
  holdsBackups(named, [snapshotOf('acme', file, 17)]);
  await restores(named);
  assert.deepEqual([named.starts(), named.service('quay'), organisationIn(named, 'quay'), named.service('acme')], ['quay', 'acme\'s own', ['quay'], 'another\'s']);

  const projected = machine();
  writeFileSync(join(projected.site, 'server.env'), 'KONZILO_PUBLIC_HOST=example.org\nCOMPOSE_PROJECT_NAME=live\n');
  projected.compose('up');
  writeFileSync(join(projected.at, 'volumes/live_purges-made/unsent.json'), JSON.stringify([aPurge('p-8', '2026-12-17T11:00:00Z')]));
  holdsBackups(projected, [snapshotOf('acme', file, 17)]);
  await restores(projected, { snapshot: '1717', replace: true });
  assert.deepEqual([projected.starts(), projected.service('live'), organisationIn(projected, 'live'), purgedIn(projected)], ['live', 'acme\'s own', ['acme'], null]);
  assert.equal(existsSync(join(projected.at, 'volumes/live_purges-made/unsent.json')), false);
});
