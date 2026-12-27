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
import { Refusal } from '../src/archive/refusal.js';
import { RestoreRefusal, restoreSite, snapshotsOf } from '../src/archive/restore.js';
import { coreVersion } from '../src/archive/version.js';
import { majorOf } from '../src/launcher/pick.js';
import { recordUse, storeOf } from '../src/launcher/store.js';
import { purgeControl } from '../src/purge/control.js';
import { serverOf } from '../src/update/update.js';
import { flockIn } from './lib/flock.js';

const KONZILO = fileURLToPath(new URL('../bin/konzilo.js', import.meta.url));
const DOCKER = fileURLToPath(new URL('./lib/projects-docker.mjs', import.meta.url));
const UNLOGGED = fileURLToPath(new URL('../src/archive/unlogged.yaml', import.meta.url));
const work = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-archive-moved-${process.pid}-`)));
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

// A whole archive of the site acme, or `site`, made at the commit of its folder `at`, whose service
// holds `service`, as it answered on `hosts`: { file, commit }.
async function archiveOfAcme(at, { service = 'acme\'s own', site = 'acme', hosts = ['example.org', 'cms.example.org'] } = {}) {
  const parts = join(work, `parts-${(made += 1)}`);
  mkdirSync(parts);
  const database = new DatabaseSync(join(parts, 'forgejo.db'));
  database.exec(`CREATE TABLE user (name TEXT, lower_name TEXT, type INTEGER, passwd TEXT, passwd_hash_algo TEXT, salt TEXT, must_change_password INTEGER);
    CREATE TABLE repository (owner_name TEXT, lower_name TEXT, default_branch TEXT);
    INSERT INTO user (name, lower_name, type) VALUES ('acme', 'acme', 1), ('anna', 'anna', 0);
    INSERT INTO repository VALUES ('acme', 'source', 'main')`);
  database.close();
  git(at, 'bundle', 'create', '--quiet', join(parts, 'site.bundle'), '--all');
  const file = join(work, `acme-${made}.konzilo`);
  await writeArchive(file, {
    kind: 'whole', holds: ['site'], visitorsLeftOnServer: false, site, core: coreVersion(), forgejo: '17.0.2', hosts, instruction: '# Acme\n',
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
  const said = stderr.split('\n').filter((line) => /^  (?:konzilo|docker) /.test(line)).map((line) => line.trim());
  assert.equal(said.at(-1), existsSync(join(on.site, 'server.env')) ? 'konzilo start' : 'konzilo up', stderr);
  for (const command of said.slice(0, -1)) {
    const [program, ...args] = command.split(' ');
    const done = program === 'konzilo' ? konziloIn(on, on.site, ...args) : spawnSync(program, args, { cwd: on.site, env: on.env, encoding: 'utf8' });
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

// Data in the volume `volume` of the machine `on`, as a site leaves it: `said`, in the file its service keeps.
function holdsData(on, volume, said, file = 'service.sqlite') {
  mkdirSync(join(on.at, 'volumes', volume), { recursive: true });
  writeFileSync(join(on.at, 'volumes', volume, file), said);
}

// A container of the project `project` on `on`, made from the folder `folder`.
function containerFrom(on, project, folder) {
  const docker = on.docker();
  docker.containers.push({ project, service: 'web', folder, running: true });
  writeFileSync(join(on.at, 'docker.json'), JSON.stringify(docker));
}

// All an import or a restore may not change where it refuses.
const standing = (on) => JSON.stringify({ volumes: on.volumes().map((volume) => [volume, readdirSync(join(on.at, 'volumes', volume))]), docker: on.docker(), head: git(on.site, 'rev-parse', 'HEAD'), starts: on.starts(), marked: existsSync(join(on.site, '..', 'restore-unfinished')) });
const TAKEN_AWAY = (project) => `docker compose --project-name ${project} down --volumes`;

test('refuses data there under the archive\'s name that nothing tells whose it is, with --replace too, saying so and how to take it away', async () => {
  const { file } = await archiveOfAcme(acme);
  for (const runs of [false, true]) {
    const on = machine();
    if (runs) on.compose('up');
    holdsData(on, 'acme_service-data', 'a site\'s that is down');
    holdsData(on, 'acme_caddy-data', 'its certificate', 'certificate');
    const was = standing(on);
    for (const args of [[file], ['--replace', file]]) {
      const refused = on.konzilo('import', ...args);
      assert.equal(refused.status, 1, refused.stderr);
      assert.ok(refused.stderr.includes(`konzilo: the archive's site goes by the name acme, and a Compose project of that name holds data here already, in acme_service-data, acme_caddy-data. Nothing here tells whose it is, so --replace does not replace it, and nothing is changed. Where it is no longer to be, take it away first by ${TAKEN_AWAY('acme')}, and import again\n`), refused.stderr);
      assert.deepEqual([standing(on), on.service('acme')], [was, 'a site\'s that is down']);
    }
    // As that command does.
    for (const volume of ['acme_service-data', 'acme_caddy-data']) rmSync(join(on.at, 'volumes', volume), { recursive: true });
    const { status, stderr } = on.konzilo('import', '--replace', file);
    assert.equal(status, 0, stderr);
    opensAcme(on);
  }
});

// Each way another folder's site of the name `name` may stand on `on`, its folder `at`, that the site's
// folder is not to touch, and how the refusal tells of it.
const ANOTHERS = {
  'runs from a folder that is there': (on, name, at) => {
    mkdirSync(at, { recursive: true });
    containerFrom(on, name, at);
    return `and so does the site in ${at}, which`;
  },
  'runs from a folder this account cannot look into': (on, name, at) => {
    mkdirSync(at, { recursive: true });
    containerFrom(on, name, at);
    chmodSync(join(at, '..'), 0o000);
    return `and so does the site in ${at}, a folder this account cannot look into, which`;
  },
  'is down, its folder one Konzilo has run in': (on, name, at) => {
    siteIn(at, name);
    recordUse(storeOf(on.env), at, coreVersion());
    return `and so does the site in ${at}, which`;
  },
  'may be down in a folder Konzilo has run in, behind one this account can no longer look into': (on, name, at) => {
    siteIn(at, name);
    recordUse(storeOf(on.env), at, coreVersion());
    chmodSync(join(at, '..'), 0o000);
    return `and so may the site in ${at}, a folder this account cannot look into, which`;
  },
  'may be down in a folder Konzilo has run in that this account can no longer look into': (on, name, at) => {
    siteIn(at, name);
    recordUse(storeOf(on.env), at, coreVersion());
    chmodSync(at, 0o000);
    return `and so may the site in ${at}, a folder this account cannot look into, which`;
  },
};

test('leaves another folder\'s site of the archive\'s name, or of the folder\'s own, alone with --replace too, whether it runs, is down or cannot be looked into', { skip: process.getuid() === 0 && 'root looks into every folder' }, async () => {
  const { file } = await archiveOfAcme(acme);
  for (const [stands, sets] of Object.entries(ANOTHERS)) {
    for (const [name, goes] of [['acme', 'the archive\'s site goes by the name acme'], ['site', 'this folder\'s site goes by the name site']]) {
      const on = machine();
      const another = join(on.at, '..', 'another');
      const said = sets(on, name, join(another, 'folder'));
      try {
        holdsData(on, `${name}_service-data`, 'the other folder\'s');
        holdsBackups(on, [snapshotOf('acme', file, 17)]);
        const was = standing(on);
        const imported = on.konzilo('import', '--replace', file);
        assert.equal(imported.status, 1, `${name} ${stands}`);
        // Under the folder's own name, nothing but a container tells which of the two it is of.
        const words = (command) => ` ${said} --replace does not replace from here, so nothing is changed. ${name === 'site' && !stands.startsWith('runs')
          ? `The data of the one or the other is in site_service-data. Where it is this folder's own, run konzilo compose down and then konzilo start here first, and ${command} again. Where it is no longer to be, take it away first by ${TAKEN_AWAY(name)}, which removes it`
          : `Its data is in ${name}_service-data. Run konzilo ${command} in that folder, or, where that site is no longer to be, take it away first by ${TAKEN_AWAY(name)}, which removes its data`}`;
        assert.ok(imported.stderr.includes(`konzilo: ${goes},${words('import')}\n`), `${name} ${stands}: ${imported.stderr}`);
        await assert.rejects(restores(on, { replace: true, snapshot: '1717' }), (error) => error instanceof RestoreRefusal && error.message === `${goes.replace('archive', 'backup')},${words('restore')}` && !error.marked, `${name} ${stands}`);
        assert.deepEqual([standing(on), on.service(name)], [was, 'the other folder\'s'], `${name} ${stands}`);
      } finally {
        chmodSync(another, 0o755);
        chmodSync(join(another, 'folder'), 0o755);
      }
    }
  }
});

test('names the data of both projects before --replace takes it away, that of a folder which is gone among it', async () => {
  const on = machine();
  const { file } = await archiveOfAcme(acme);
  const gone = join(on.at, '..', 'gone');
  containerFrom(on, 'acme', gone);
  holdsData(on, 'acme_service-data', 'an earlier acme');
  on.compose('up');
  const was = standing(on);
  const refused = on.konzilo('import', file);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, new RegExp(`^konzilo: the archive's site goes by the name acme, and a Compose project of that name holds data here already, in acme_service-data, left by the folder ${gone}, which is no longer there, and so does this folder's, site, in site_forgejo-data, .*, so nothing is changed\\. Give --replace to take both away and have the archive's site in their place$`, 'm'));
  assert.equal(standing(on), was);
  assert.equal(on.konzilo('import', '--replace', file).status, 0);
  opensAcme(on);
});

test('replaces the folder\'s own site with --replace where its containers are made from the folder, whatever other folder names the project too', async () => {
  const on = machine();
  const { file } = await archiveOfAcme(acme);
  const other = siteIn(join(on.at, '..', 'another'), 'site');
  recordUse(storeOf(on.env), other, coreVersion());
  on.compose('up');
  const { status, stderr } = on.konzilo('import', '--replace', file);
  assert.equal(status, 0, stderr);
  opensAcme(on);
});

// A computer, whose account has run Konzilo in the folders `one` and `two`, both of a site named acme,
// `one` a clone of it, and `two` another, or, where `other`, a site of its own: { on, one, two, file },
// `file` an archive of acme.
async function twoFolders({ other = false } = {}) {
  const at = join(work, `two-${(made += 1)}`);
  const [one, two] = [join(at, 'one'), join(at, 'two')];
  mkdirSync(at);
  git(at, 'clone', '--quiet', acme, one);
  if (other) siteIn(two, 'acme', { files: { 'README.md': 'Another site, of the same name\n' } });
  else git(at, 'clone', '--quiet', acme, two);
  const on = machine({ site: one });
  rmSync(join(one, 'server.env'));
  for (const folder of [one, two]) recordUse(storeOf(on.env), folder, coreVersion());
  return { on, one, two, ...await archiveOfAcme(acme) };
}
const konziloIn = (on, folder, ...args) => spawnSync(process.execPath, [KONZILO, ...args], { cwd: folder, env: on.env, encoding: 'utf8' });
const composeIn = (on, folder, ...args) => assert.equal(spawnSync('docker', ['compose', '--project-directory', folder, ...args], { cwd: folder, env: { ...on.env, COMPOSE_ENV_FILES: '.env' }, encoding: 'utf8' }).status, 0);
const containers = (on, ...these) => writeFileSync(join(on.at, 'docker.json'), JSON.stringify({ ...on.docker(), containers: [...on.docker().containers.filter(({ project }) => project !== 'acme'), ...these.map((one) => ({ project: 'acme', running: true, ...one }))] }));
// That an import with --replace in `folder` takes the site in, whole.
function takesIn(on, folder, file) {
  const { status, stderr } = konziloIn(on, folder, 'import', '--replace', file);
  assert.equal(status, 0, stderr);
  opensAcme(on);
}

test('replaces a computer\'s local copy with --replace from either clone or worktree of the site, which share it, whether it is down, both have started it or an import broke', async () => {
  const { on, one, two, file } = await twoFolders();
  const worktree = join(one, '..', 'worktree');
  git(one, 'worktree', 'add', '--quiet', '--detach', worktree);
  recordUse(storeOf(on.env), worktree, coreVersion());
  for (const folder of [one, two, worktree]) {
    // Down, what it holds kept.
    composeIn(on, folder, 'up');
    composeIn(on, folder, 'down');
    holdsData(on, 'acme_service-data', 'saved here before');
    const refused = konziloIn(on, folder, 'import', file);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /^konzilo: this site's Compose project, acme, holds data already, in acme_forgejo-data, .*\. Give --replace to stop it and replace its data with the archive's, or import into a project of its own$/m);
    assert.equal(on.service('acme'), 'saved here before');
    takesIn(on, folder, file);
    // Compose leaves a container the other folder made as it is where nothing of it differs.
    containers(on, { service: 'forgejo', folder: one }, { service: 'web', folder: two }, { service: 'purge', folder: worktree });
    takesIn(on, folder, file);
    // An import into a project that holds nothing breaks, and the command it names is run.
    composeIn(on, folder, 'down', '--volumes');
    on.fails('acme_state:/state');
    const broke = konziloIn(on, folder, 'import', file);
    assert.equal(broke.status, 1);
    assert.match(broke.stderr, /the import broke while putting the seed's state back/);
    on.fails(null);
    assert.deepEqual(runsWhatIsSaid({ ...on, site: folder }, broke.stderr), [`konzilo import --replace ${file}`]);
    opensAcme(on);
  }
});

test('refuses the local copy another clone of the site has started, naming that clone, where the import works, as it does here once it is down, and counts no container `konzilo dev` made', async () => {
  const { on, one, two, file } = await twoFolders();
  composeIn(on, one, 'up');
  containers(on, { service: 'forgejo', folder: one }, { service: 'develop', folder: two, oneoff: true });
  const refused = konziloIn(on, two, 'import', '--replace', file);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, new RegExp(`^konzilo: this folder's site goes by the name acme, and so does the site in ${one}, whose containers Docker has and which --replace does not replace from here, so nothing is changed\\. Its data is in acme_forgejo-data, .*\\. Run konzilo import in that folder, or run konzilo down there and import again here$`, 'm'));
  takesIn(on, one, file);
  containers(on, { service: 'forgejo', folder: one }, { service: 'develop', folder: two, oneoff: true });
  composeIn(on, one, 'down');
  takesIn(on, two, file);
});

test('names a way that works where a site of its own in another folder goes by the same name, and nothing tells whose the data is', async () => {
  for (const stands of ['down', 'both']) {
    const { on, one, two, file } = await twoFolders({ other: true });
    composeIn(on, one, 'up');
    holdsData(on, 'acme_service-data', 'this folder\'s own');
    if (stands === 'down') composeIn(on, one, 'down');
    else containers(on, { service: 'forgejo', folder: one }, { service: 'web', folder: two });
    const refused = konziloIn(on, one, 'import', '--replace', file);
    assert.equal(refused.status, 1, stands);
    assert.ok(refused.stderr.includes(`konzilo: this folder's site goes by the name acme, and so does the site in ${two}, which --replace does not replace from here, so nothing is changed. The data of the one or the other is in acme_`), refused.stderr);
    assert.ok(refused.stderr.includes(`. Where it is this folder's own, run konzilo down and then konzilo up here first, and import again. Where it is no longer to be, take it away first by ${TAKEN_AWAY('acme')}, which removes it\n`), refused.stderr);
    assert.equal(on.service('acme'), 'this folder\'s own');
    // As it says, in the one folder and then in the other.
    for (const folder of [one, two]) {
      composeIn(on, folder, 'down');
      composeIn(on, folder, 'up');
      const { status, stderr } = konziloIn(on, folder, 'import', '--replace', ...(folder === one ? [file] : [(await archiveOfAcme(two)).file]));
      assert.equal(status, 0, stderr);
    }
  }
});

// As an agency starts a site from a base of its own, whose name neither was given another of.
test('takes a site started from a clone of another for a site of its own, by the repository it names, or no longer names, and its local copy for none of this folder\'s', async () => {
  for (const [stands, sets] of Object.entries({
    'names a repository of its own': (at) => git(at, 'remote', 'set-url', 'origin', 'git@git.example:agency/quay.git'),
    'names none any longer': (at) => git(at, 'remote', 'remove', 'origin'),
  })) {
    const { on, one, two, file } = await twoFolders();
    git(one, 'remote', 'set-url', 'origin', 'git@git.example:agency/harbour.git');
    sets(two);
    composeIn(on, one, 'up');
    composeIn(on, one, 'down');
    holdsData(on, 'acme_service-data', 'the harbour\'s');
    const refused = konziloIn(on, two, 'import', '--replace', file);
    assert.equal(refused.status, 1, stands);
    assert.ok(refused.stderr.includes(`konzilo: this folder's site goes by the name acme, and so does the site in ${one}, which --replace does not replace from here, so nothing is changed. The data of the one or the other is in acme_`), refused.stderr);
    assert.equal(on.service('acme'), 'the harbour\'s', stands);
    // As it says, in the folder whose the data is.
    composeIn(on, one, 'down');
    composeIn(on, one, 'up');
    takesIn(on, one, file);
  }
});

test('says to take what a broken import left away before the same import again, where another folder\'s site of the name would else have it refused', async () => {
  const { on, one, file } = await twoFolders({ other: true });
  on.fails('acme_state:/state');
  const broke = konziloIn(on, one, 'import', file);
  assert.equal(broke.status, 1);
  on.fails(null);
  assert.deepEqual(runsWhatIsSaid(on, broke.stderr), [TAKEN_AWAY('acme'), `konzilo import --replace ${file}`]);
  opensAcme(on);
});

test('knows on a server by its mark that what a broken import left is this folder\'s own, whatever other folder\'s site goes by the name', async () => {
  const { file } = await archiveOfAcme(acme);
  const on = machine();
  const other = siteIn(join(on.at, '..', 'another'), 'acme');
  recordUse(storeOf(on.env), other, coreVersion());
  on.fails('acme_state:/state');
  const broke = on.konzilo('import', file);
  assert.equal(broke.status, 1);
  on.fails(null);
  assert.deepEqual(runsWhatIsSaid(on, broke.stderr), [`konzilo import --replace ${file}`]);
  opensAcme(on);
});

test('says that data under the archive\'s name is of a site this very folder held, where its containers tell', async () => {
  const on = machine();
  const { file } = await archiveOfAcme(acme);
  containerFrom(on, 'acme', on.site);
  holdsData(on, 'acme_service-data', 'this folder\'s, as acme');
  const refused = on.konzilo('import', '--replace', file);
  assert.equal(refused.status, 1);
  assert.ok(refused.stderr.includes(`konzilo: the archive's site goes by the name acme, and a Compose project of that name holds data here already, in acme_service-data. Its containers were made from this folder, whose site goes by another name now, so --replace does not replace it, and nothing is changed. Where it is no longer to be, take it away first by ${TAKEN_AWAY('acme')}, and import again\n`), refused.stderr);
  assert.equal(on.service('acme'), 'this folder\'s, as acme');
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
// checked the images: what it gave, with `lines`, what it logged, and, where it fails, `marked`, the
// snapshot that a mark of a site half made says to restore again, or false where it leaves none.
async function restores(on, given = {}) {
  const lines = [];
  let chosen;
  let marked = false;
  try {
    const restored = await restoreSite({ folder: on.site, docker: dockerOf({ folder: on.site, env: on.env }), server: true, log: (line) => lines.push(line), chosen: (one) => (chosen = one), changing: () => (marked = chosen.short), ...given });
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

// The purge an Admin has asked for is made once the site is up, over the histories the backup brings back.
test('keeps a purge that is asked for and not made where a backup takes the place of the site\'s data, as it was asked for, and nothing of how far it had come', async () => {
  const on = machine({ name: 'acme' });
  on.compose('up');
  const { file } = await archiveOfAcme(acme);
  holdsBackups(on, [snapshotOf('acme', file, 17)]);
  const asked = { id: 'p-9', path: 'articles/aaaaaaaaaaaa.md', collection: 'articles', kind: 'post', by: { login: 'anna', name: 'Anna' }, at: '2026-12-17T12:30:00Z' };
  const control = purgeControl(join(on.at, 'volumes/acme_purge-control'));
  const standsAsked = () => assert.deepEqual([control.purgeRequest(), control.purgeTakenUp('p-9'), control.progress(), control.purgeState()], [asked, false, null, null]);
  control.askPurge(asked);
  control.takeUpPurge();
  control.writePurgeState({ id: 'p-9', state: 'running' });
  control.writeProgress({ id: 'p-9', request: asked, steps: ['planned', 'source'], planned: {} });
  const { lines } = await restores(on, { snapshot: '1717', replace: true });
  standsAsked();
  assert.ok(lines.includes('keeping the purge of articles/aaaaaaaaaaaa.md, which Anna asked for, to be made once the site has been built'), lines.join('\n'));
  // One that breaks midway, and is run again.
  on.fails('/service-data');
  await assert.rejects(restores(on, { snapshot: '1717', replace: true }));
  on.fails(null);
  await restores(on, { snapshot: '1717', replace: true });
  standsAsked();
  opensAcme(on);
});

test('keeps it where an update that did not come up takes its backup in again, a snapshot or an archive', async () => {
  const { file } = await archiveOfAcme(acme);
  for (const backup of [{ destination: 1, snapshot: '1717171717171717' }, { file }]) {
    const on = machine({ name: 'acme' });
    on.compose('up');
    holdsBackups(on, [{ ...snapshotOf('acme', file, 17), id: '1717171717171717' }]);
    const control = purgeControl(join(on.at, 'volumes/acme_purge-control'));
    control.askPurge({ id: 'p-9', passage: 'Ebba Svensson', by: { login: 'anna', name: 'Anna' }, at: '2026-12-17T12:30:00Z' });
    const lines = [];
    await serverOf({ folder: on.site, env: on.env, docker: dockerOf({ folder: on.site, env: on.env }) }).restore(backup, (line) => lines.push(line));
    assert.equal(control.purgeRequest()?.id, 'p-9', JSON.stringify(backup));
    assert.ok(lines.includes('keeping the purge of a passage, which Anna asked for, to be made once the site has been built'), lines.join('\n'));
    opensAcme(on);
  }
});

test('goes on with a restore where the purge that is asked for cannot be kept, saying so, and leaves nothing of it', async () => {
  const on = machine({ name: 'acme' });
  on.compose('up');
  const { file } = await archiveOfAcme(acme);
  holdsBackups(on, [snapshotOf('acme', file, 17)]);
  const control = purgeControl(join(on.at, 'volumes/acme_purge-control'));
  control.writeProgress({ id: 'p-9', request: { id: 'p-9', path: 'articles/aaaaaaaaaaaa.md' }, steps: ['source'], planned: {} });
  on.fails('asked-purge');
  const { lines } = await restores(on, { snapshot: '1717', replace: true });
  assert.ok(lines.some((line) => /^a purge that an Admin has asked for and that was not made could not be kept, so ask for it again: /.test(line)), lines.join('\n'));
  assert.equal(control.progress(), null);
  opensAcme(on);
});

test('keeps no purge where the backup is another site\'s, or an archive takes the place of the site', async () => {
  const { file } = await archiveOfAcme(acme);
  const on = machine();
  on.compose('up');
  purgeControl(join(on.at, 'volumes/site_purge-control')).askPurge({ id: 'p-9', path: 'articles/aaaaaaaaaaaa.md' });
  holdsBackups(on, [snapshotOf('acme', file, 17)]);
  await restores(on, { snapshot: '1717', replace: true });
  assert.equal(purgeControl(join(on.at, 'volumes/acme_purge-control')).purgeRequest(), null);
  const imported = machine({ name: 'acme' });
  imported.compose('up');
  purgeControl(join(imported.at, 'volumes/acme_purge-control')).askPurge({ id: 'p-9', path: 'articles/aaaaaaaaaaaa.md' });
  imported.konzilo('import', '--replace', file);
  assert.equal(purgeControl(join(imported.at, 'volumes/acme_purge-control')).purgeRequest(), null);
});

// What such a container says, an archive or what a purge took, Docker writes into its log, unless it
// has none (src/archive/unlogged.yaml).
test('gives no log to any container whose answer a restore reads, before it has taken the archive\'s files and after, whatever log they give it', async () => {
  const on = machine({ name: 'acme' });
  on.compose('up');
  const { file } = await archiveOfAcme(siteIn(join(work, 'logged'), 'acme', { message: 'The developer\'s own', files: { 'compose.override.yaml': 'services:\n  purge: { logging: { driver: local } }\n' } }));
  holdsBackups(on, [snapshotOf('acme', file, 17)], { acme: [aPurge('p-1', '2026-12-17T10:00:00Z')] });
  await restores(on, { snapshot: '1717', replace: true });
  const asked = readFileSync(join(on.at, 'log'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)).filter(({ args }) => args[0] === 'run' && args.some((one) => one.startsWith('/konzilo/bin/')));
  const word = ({ args }) => args[args.findIndex((one) => one.startsWith('/konzilo/bin/')) + 1];
  assert.deepEqual([...new Set(asked.map(word))].sort(), ['again', 'dump', 'purges', 'snapshots', 'unsent']);
  assert.deepEqual(asked.filter(({ files }) => files.at(-1) !== UNLOGGED).map(word), []);
  assert.ok(asked.find((one) => word(one) === 'again').files.includes(join(on.site, 'compose.override.yaml')), 'the archive\'s own Compose file, taken with the rest, is read by then');
});

test('refuses a restore over data a folder that is gone left under the backup\'s name, and replaces it with --replace and the snapshot\'s ID, making again the purges it had not sent', async () => {
  const on = machine();
  const { file } = await archiveOfAcme(acme);
  holdsBackups(on, [snapshotOf('acme', file, 17)]);
  const gone = join(on.at, '..', 'gone');
  containerFrom(on, 'acme', gone);
  holdsData(on, 'acme_service-data', 'an earlier acme');
  holdsData(on, 'acme_purges-made', JSON.stringify([aPurge('p-7', '2026-12-17T12:00:00Z')]), 'unsent.json');
  const was = standing(on);
  for (const given of [{}, { snapshot: '1717' }, { replace: true }]) {
    await assert.rejects(restores(on, given), (error) => {
      assert.ok(error instanceof RestoreRefusal, error.stack);
      assert.equal(error.message, `the backup's site goes by the name acme, and a Compose project of that name holds data here already, in acme_service-data, acme_purges-made, left by the folder ${gone}, which is no longer there, so nothing is changed. Give --replace and the snapshot to have the backup's site in its place: konzilo restore --replace 17171717`);
      assert.equal(error.marked, false);
      return true;
    });
    assert.equal(standing(on), was);
  }
  await restores(on, { replace: true, snapshot: '17171717' });
  assert.deepEqual(purgedIn(on), { project: 'acme', ids: ['p-7'] });
  assert.ok(existsSync(join(on.at, 'volumes/acme_purges-made/unsent.json')), 'left where it is, for the backup to send');
  opensAcme(on);
});

test('takes no other site\'s backup in place of a site that holds data here unless its ID is given, and says what there is', async () => {
  const { file } = await archiveOfAcme(acme);
  for (const [snapshots, says] of [
    [[snapshotOf('acme', file, 16), snapshotOf('acme', file, 17)], 'holds the backups of one other site alone, and none of this folder\'s, site, whose data is here: acme (newest 17171717, taken 2026-12-17T03:00:01Z)'],
    [[snapshotOf('quay', 'none', 16), snapshotOf('acme', file, 17)], 'holds backups of several sites, and this folder\'s, site, is none of them: quay (newest 16161616, taken 2026-12-16T03:00:01Z) and acme (newest 17171717, taken 2026-12-17T03:00:01Z)'],
  ]) {
    const on = machine();
    on.compose('up');
    holdsData(on, 'site_service-data', 'never backed up');
    holdsBackups(on, snapshots);
    const was = standing(on);
    await assert.rejects(restores(on, { replace: true }), (error) => {
      assert.ok(error instanceof RestoreRefusal, error.stack);
      assert.equal(error.message, `destination 1, sftp:backup@example.net:/site, ${says}. Give the one to bring back, such as konzilo restore --replace 17171717, which removes this folder's site and its data`);
      assert.equal(error.marked, false);
      return true;
    });
    assert.deepEqual([standing(on), on.service('site')], [was, 'never backed up']);
    await restores(on, { replace: true, snapshot: '17171717' });
    opensAcme(on);
  }
});

test('takes no newest backup in place of a site that holds data here where it was made of one that answered on none of this server\'s hosts, though both go by one name, unless its ID is given', async () => {
  const theirs = siteIn(join(work, `of-another-server-${(made += 1)}`), 'site', { files: { 'README.md': 'Another server\'s, which no repository was named for either\n' } });
  const { file } = await archiveOfAcme(theirs, { service: 'the other server\'s', site: 'site', hosts: ['other.example', 'cms.other.example'] });
  const on = machine();
  on.compose('up');
  holdsData(on, 'site_service-data', 'this server\'s own, never backed up');
  holdsBackups(on, [snapshotOf('site', file, 16), snapshotOf('site', file, 17)]);
  const was = standing(on);
  await assert.rejects(restores(on, { replace: true }), (error) => {
    assert.ok(error instanceof Refusal, error.stack);
assert.equal(error.message, 'destination 1, sftp:backup@example.net:/site, holds 17171717 as the newest backup of a site named site, made as it answered on other.example and cms.other.example, while the site here, whose data --replace removes, answers on example.org, cms.example.org, git.cms.example.org and preview.cms.example.org. It may be another server\'s of the same name, so nothing is changed. Where it is the one to bring back, give its ID: konzilo restore --replace 17171717');
    assert.equal(error.marked, false);
    return true;
  });
  assert.deepEqual([standing(on), on.service('site')], [was, 'this server\'s own, never backed up']);
  await restores(on, { replace: true, snapshot: '17171717' });
  assert.equal(on.service('site'), 'the other server\'s');
  // A server that holds no site yet takes it by itself, whatever its hosts.
  const fresh = machine();
  holdsBackups(fresh, [snapshotOf('site', file, 17)]);
  await restores(fresh);
  assert.equal(fresh.service('site'), 'the other server\'s');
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
  assert.deepEqual(on.volumes(), [], 'nor does the list leave any');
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

// What a restore reads of the destination it reads in a project of its own, so that the site's holds
// nothing it did not hold, whatever comes of the restore, and nothing of that project is left.
test('leaves nothing where the destination cannot be read or the restore is refused, so that the same command works once that is put right', async () => {
  const on = machine();
  const { file } = await archiveOfAcme(acme);
  holdsBackups(on, [snapshotOf('acme', file, 17)]);
  const was = standing(on);
  for (const words of ['konzilo-backup.js snapshots', 'konzilo-backup.js purges', 'konzilo-backup.js dump']) {
    on.fails(words);
    await assert.rejects(restores(on), (error) => error.marked === false && /no space left on device/.test(error.message), words);
    on.fails(null);
    assert.equal(standing(on), was, words);
  }
  await restores(on);
  opensAcme(on);
});

test('lists the backups of a server that holds no site yet leaving no volume or network, and touches nothing an import fills meanwhile', async () => {
  const on = machine({ site: siteIn(join(work, 'listed'), 'acme', { message: 'The developer\'s own' }) });
  const { file } = await archiveOfAcme(on.site);
  holdsBackups(on, [snapshotOf('acme', file, 17)]);
  const was = standing(on);
  const docker = () => dockerOf({ folder: on.site, env: on.env });
  assert.equal((await snapshotsOf({ folder: on.site, docker: docker() })).snapshots.length, 1);
  assert.equal(standing(on), was);
  // The destination answers slowly.
  writeFileSync(join(on.at, 'meanwhile'), JSON.stringify({ words: 'konzilo-backup.js snapshots', command: process.execPath, args: [KONZILO, 'import', file], options: { cwd: on.site, env: on.env } }));
  assert.equal((await snapshotsOf({ folder: on.site, docker: docker() })).snapshots.length, 1);
  assert.equal(existsSync(join(on.at, 'meanwhile')), false);
  opensAcme(on);
  assert.deepEqual(on.docker().networks, ['bridge', 'beside_default']);
});

test('gives the list where what it was read by cannot be taken away, saying how to', async () => {
  const on = machine();
  holdsBackups(on, [snapshotOf('acme', 'none', 17)]);
  on.fails('down --volumes');
  const lines = [];
  const { snapshots } = await snapshotsOf({ folder: on.site, docker: dockerOf({ folder: on.site, env: on.env }), log: (line) => lines.push(line) });
  assert.equal(snapshots.length, 1);
  const [project] = on.docker().networks.filter((network) => !['bridge', 'beside_default'].includes(network)).map((network) => network.replace(/_default$/, ''));
  assert.notEqual(project, 'site');
  assert.deepEqual(lines, [`what the backup was read by could not be taken away: docker compose down failed (1): no space left on device; it holds nothing of the site, and goes by: ${TAKEN_AWAY(project)}`]);
});

test('restores a site renamed since its backup under its new name, with the purges noted under either', async () => {
  const { file } = await archiveOfAcme(acme);
  const renamed = join(work, 'lantern');
  git(work, 'clone', '--quiet', acme, renamed);
  writeFileSync(join(renamed, '.env'), 'KONZILO_SITE=lantern\n');
  git(renamed, 'commit', '--quiet', '--all', '--message=Rename the site');
  const on = machine({ site: renamed });
  holdsBackups(on, [snapshotOf('acme', file, 16)], { acme: [aPurge('p-1', '2026-12-16T10:00:00Z')], lantern: [aPurge('p-2', '2026-12-17T10:00:00Z')] });
  // Half made, it holds data under its new name, of which there is no backup: the mark names the snapshot.
  on.fails('lantern_forgejo-data:/var/lib/gitea');
  const broke = await restores(on).then(() => assert.fail('it broke'), (error) => error);
  assert.equal(broke.marked, '16161616', broke.stack);
  on.fails(null);
  await restores(on, { replace: true, snapshot: broke.marked });
  assert.deepEqual([on.starts(), on.service('lantern'), organisationIn(on, 'lantern')], ['lantern', 'acme\'s own', ['lantern']]);
  assert.deepEqual(purgedIn(on), { project: 'lantern', ids: ['p-1', 'p-2'] });
  assert.deepEqual(on.volumes().filter((volume) => !volume.startsWith('lantern_')), []);
});

test('brings a site in whole by the same restore again, whichever step it broke in', async () => {
  const { file } = await archiveOfAcme(acme);
  for (const words of ['acme_forgejo-data:/var/lib/gitea', 'acme_state:/state', 'konzilo-purge.js']) {
    const on = machine();
    holdsBackups(on, [snapshotOf('acme', file, 17)], { acme: [aPurge('p-1', '2026-12-17T10:00:00Z')] });
    on.fails(words);
    await assert.rejects(restores(on), (error) => error instanceof RestoreRefusal && error.marked === '17171717' && /The site is left stopped/.test(error.message), words);
    assert.deepEqual(on.docker().containers.filter(({ project, running }) => running && project !== 'beside'), [], words);
    on.fails(null);
    // As the mark has it, which a start gives.
    await restores(on, { replace: true, snapshot: '17171717' });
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
