// A site taken from a computer to a server under two names (ADR 0006), as the guide's part on moving
// a site has it: a local copy that goes by its own name, and the server's folder, which `konzilo
// new-site` made under another, as the line that installs a site makes one with no repository. The
// copy is exported scrubbed; on the server, where a site runs under the folder's name already, the
// archive is refused without `--replace`, and with it too while another folder's site goes by the
// archive's name, running or down, until its data is taken away by the command the refusal gives.
// Taken then, the site a start opens is the one brought in, by its own name, with its people and its
// posts, nothing left of the one that ran there; it is backed up under that name, and a restore onto
// another new server, whose folder goes by the other name again, brings it back, its backups going on
// in the same series. A project of someone else's stands beside throughout, and is not touched.
//
// Both servers are this machine, as in own-server.test.js: names under `.localhost` with
// certificates of the web server's own CA, its ports on free ones of the loopback, and a stand-in
// SMTP server. On a server `konzilo restore` checks the signatures of a release's images first, which
// a checkout has none of, so the restore is made here by the function the command runs.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { dockerOf } from '../src/archive/compose-project.js';
import { restoreSite, snapshotsOf } from '../src/archive/restore.js';
import { ask as askAt, standInMail } from './lib/own-server.js';
import { readReachAround } from './lib/reach.js';
import { buildImages, freePort, makeSite, newSiteIn, siteIn } from './lib/site.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const ask = (options) => askAt({ address: '127.0.0.1', ...options });

describe('a site taken from a computer to a server under another name', () => {
  // The site's own name, the one each server's folder goes by, and the project beside them.
  const name = `accept-moved-${process.pid}`;
  const landed = `accept-landed-${process.pid}`;
  const beside = `accept-beside-${process.pid}`;
  const destination = `${name}-destination`;
  const names = { site: `${name}.localhost`, admin: `cms.${name}.localhost`, git: `git.cms.${name}.localhost` };
  const WORDS = 'Written on the computer, before the site moved.';
  let work;
  let ports;
  let copy;
  // What the copy was, and the archive made of it.
  let people;
  let post;
  let archive;
  // Each server, { landing, site }: its folder's own project, and the site's once it is brought in.
  const servers = [];
  let besideWas;

  const volumesOf = (project) => docker('volume', 'ls', '--quiet', '--filter', `label=com.docker.compose.project=${project}`).split('\n').filter(Boolean).sort();
  const containersOf = (project) => docker('ps', '--all', '--quiet', '--filter', `label=com.docker.compose.project=${project}`).split('\n').filter(Boolean);
  const networksOf = (project) => docker('network', 'ls', '--quiet', '--filter', `label=com.docker.compose.project=${project}`).split('\n').filter(Boolean);
  // What is left of the projects by which a destination is read for a site that holds nothing yet.
  const leftOfReading = () => ['volume', 'network'].flatMap((kind) => docker(kind, 'ls', '--format', '{{.Name}}').split('\n').filter((one) => one.startsWith(`${landed}-reads-`)));
  const stateOfBeside = () => ({
    containers: containersOf(beside).map((id) => docker('inspect', '--format', '{{.Id}} {{.State.StartedAt}} {{.State.Running}}', id)),
    volumes: volumesOf(beside).map((volume) => docker('volume', 'inspect', '--format', '{{.Name}} {{.CreatedAt}}', volume)),
    networks: networksOf(beside),
  });

  // Forgejo's API, of the copy, or of a server's site over HTTPS with its certificate checked.
  const localApi = async (path, init = {}) => {
    const answer = await fetch(`${copy.origin.git}/api/v1${path}`, { ...init, headers: { authorization: `token ${copy.state('instance-token')}`, 'content-type': 'application/json' } });
    assert.ok(answer.ok, `${path}: ${answer.status}`);
    return answer.json();
  };
  const apiOf = (site) => {
    const ca = site.compose('exec', '-T', 'web', 'cat', '/data/caddy/pki/authorities/local/root.crt');
    const token = site.state('instance-token');
    return async (path) => {
      const answer = await ask({ port: ports.https, name: names.git, path: `/api/v1${path}`, ca, headers: { authorization: `token ${token}` } });
      assert.equal(answer.status, 200, `${path}: ${answer.body}`);
      return JSON.parse(answer.body);
    };
  };
  const peopleOf = async (api) => {
    const teams = await api(`/orgs/${name}/teams`);
    return Object.fromEntries(await Promise.all(teams.map(async (team) => [team.name, (await api(`/teams/${team.id}/members`)).map(({ login }) => login).sort()])));
  };

  // A new server, its site's folder as the line leaves it, with the server's settings beside it.
  async function newServer() {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-acceptance-')));
    const directory = newSiteIn(folder, landed, { templates: 'built-in' });
    // The secrets are the server's own, outside the site's folder, the same on both, as a restore's
    // are to be.
    const secrets = join(work, 'server-secrets');
    if (!existsSync(secrets)) cpSync(join(directory, 'local-secrets'), secrets, { recursive: true });
    writeFileSync(join(directory, 'server.env'), `${Object.entries({
      COMPOSE_FILE: `${join(core, 'compose/compose.yaml')}:${join(core, 'compose/server.yaml')}:own-server.yaml`,
      COMPOSE_PROFILES: '',
      KONZILO_PORT_MAIL: '',
      KONZILO_SECRETS: secrets,
      KONZILO_PUBLIC_HOST: names.site,
      KONZILO_ADMIN_HOST: names.admin,
      KONZILO_CERTIFICATE_EMAIL: 'web@example.org',
      KONZILO_FORGEJO_MAIL: 'true',
      KONZILO_FORGEJO_MAIL_PROTOCOL: 'smtp',
      KONZILO_FORGEJO_MAIL_FROM: 'konzilo@example.org',
      KONZILO_FORGEJO_SMTP_ADDR: 'stand-in-mail',
      KONZILO_FORGEJO_SMTP_PORT: '1025',
      KONZILO_FIRST_ADMIN_USERNAME: 'adam',
      KONZILO_FIRST_ADMIN_NAME: 'Adam Admin',
      KONZILO_FIRST_ADMIN_EMAIL: 'adam@example.org',
      KONZILO_BACKUP_1: '/destination/restic',
      KONZILO_BACKUP_KEY_FILE: join(work, 'backup-key'),
    }).map(([setting, value]) => `${setting}=${value}`).join('\n')}\n`);
    writeFileSync(join(directory, 'own-server.yaml'), [
      'services:',
      '  web:',
      '    ports: !override',
      `      - "127.0.0.1:${ports.http}:80"`,
      `      - "127.0.0.1:${ports.https}:443"`,
      // What fetches the source's pictures from Forgejo, by its public address, trusts the web server's
      // own CA, as it does a public one on a server.
      ...['builder', 'preview'].flatMap((service) => [
        `  ${service}:`,
        '    environment:',
        '      KONZILO_CERTIFICATE_ROOTS: /web-data/caddy/pki/authorities/local/root.crt',
        '    volumes:',
        '      - { type: volume, source: caddy-data, target: /web-data, read_only: true, volume: { nocopy: true } }',
      ]),
      '  backup:',
      '    volumes:',
      '      - destination:/destination',
      ...standInMail(),
      'volumes:',
      '  destination:',
      '    external: true',
      `    name: ${destination}`,
      '',
    ].join('\n'));
    const at = { folder, directory };
    const server = { landing: await siteIn({ ...at, name: landed }), site: await siteIn({ ...at, name }) };
    for (const site of Object.values(server)) {
      site.env.COMPOSE_ENV_FILES = '.env,server.env';
      delete site.env.KONZILO_PORT_MAIL;
    }
    servers.push(server);
    return server;
  }
  // The environment of a command typed in a server's folder, which names nothing of Compose's.
  const typed = ({ landing }) => {
    const environment = { ...landing.env };
    delete environment.COMPOSE_ENV_FILES;
    delete environment.COMPOSE_FILE;
    return environment;
  };
  const konzilo = (server, ...args) => spawnSync(process.execPath, [join(core, 'bin/konzilo.js'), ...args], { cwd: server.landing.directory, env: typed(server), encoding: 'utf8', maxBuffer: 1 << 26 });

  // The server's site is the one that was brought there, whole.
  async function isTheSite({ site, landing }) {
    assert.equal(JSON.parse(site.compose('config', '--format', 'json')).name, name, 'the project a start opens');
    assert.deepEqual([containersOf(landed), volumesOf(landed), networksOf(landed)], [[], [], []], 'nothing of the project of the folder\'s name');
    const api = apiOf(site);
    assert.deepEqual(await peopleOf(api), people);
    const { content } = await api(`/repos/${name}/source/contents/${post}`);
    assert.ok(Buffer.from(content, 'base64').toString().includes(WORDS));
    // Built there of its own source, its pictures among it, and not only as it was when it was brought.
    assert.doesNotMatch(site.compose('logs', '--no-color', 'builder', 'preview'), /could not read the source|smudge/);
    const { stdout: pages } = spawnSync('docker', ['run', '--rm', '--network', 'none', '--volume', `${name}_site-public:/public:ro`, `konzilo-builder:${name}`, 'sh', '-c', `grep -rl '${WORDS}' /public/current/ | wc -l`], { encoding: 'utf8' });
    assert.ok(Number(pages) > 0, `the words written last are in the release: ${pages}`);
    assert.equal(existsSync(join(landing.directory, '..', 'restore-unfinished')), false);
    assert.deepEqual(stateOfBeside(), besideWas, 'the project beside it');
  }
  const backsUp = (site) => {
    const done = JSON.parse(site.compose('exec', '-T', 'backup', 'node', '/konzilo/bin/konzilo-backup.js', 'now').trim().split('\n').at(-1));
    assert.equal(done.destinations[0].failing, null, JSON.stringify(done));
    return done.destinations[0].last.snapshot;
  };

  before(async () => {
    work = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-moved-')));
    copy = await makeSite({ name, templates: 'built-in' });
    copy.up();
    ports = { http: await freePort(), https: await freePort() };
    writeFileSync(join(work, 'backup-key'), 'the backup\'s own key, kept apart\n');
    docker('volume', 'create', destination);
    // Another site's project, or whatever else runs on the server.
    const other = join(work, 'beside');
    mkdirSync(other);
    writeFileSync(join(other, 'compose.yaml'), ['services:', ...standInMail(), '    volumes: ["kept:/kept"]', 'volumes:', '  kept:', ''].join('\n'));
    docker('compose', '--project-name', beside, '--project-directory', other, 'up', '--detach', '--wait');
    besideWas = stateOfBeside();
    assert.deepEqual([besideWas.containers.length, besideWas.volumes.length], [1, 1]);
  }, { timeout: 1_200_000 });

  after(() => {
    for (const { site, landing } of servers) {
      site.remove();
      landing.remove();
    }
    copy?.remove();
    spawnSync('docker', ['compose', '--project-name', beside, 'down', '--volumes', '--timeout', '2'], { stdio: 'ignore' });
    spawnSync('docker', ['volume', 'rm', destination]);
    rmSync(work, { recursive: true, force: true });
  });

  test('leaves the computer in a scrubbed archive', async () => {
    [{ path: post }] = (await localApi(`/repos/${name}/source/contents/articles`)).filter((file) => file.name.endsWith('.md'));
    const { content, sha } = await localApi(`/repos/${name}/source/contents/${post}`);
    const text = `${Buffer.from(content, 'base64').toString().trimEnd()}\n\n${WORDS}\n`;
    await localApi(`/repos/${name}/source/contents`, { method: 'POST', body: JSON.stringify({ branch: 'main', message: 'A line of its own', files: [{ operation: 'update', path: post, sha, content: Buffer.from(text).toString('base64') }] }) });
    people = await peopleOf(localApi);
    assert.ok(people.admins.length > 0);
    const made = spawnSync(process.execPath, [join(core, 'bin/konzilo.js'), 'export', '--scrubbed', '--unlocked', work], { cwd: copy.directory, env: copy.env, encoding: 'utf8' });
    assert.equal(made.status, 0, made.stderr);
    archive = join(work, readdirSync(work).find((file) => file.endsWith('.konzilo')));
  }, { timeout: 600_000 });

  test('is the site a start opens there, in place of the one that ran under the folder\'s name', async () => {
    const server = await newServer();
    // What runs there meanwhile: Forgejo, with what it waits for, holds data and a network as a site does.
    buildImages(server.landing);
    server.landing.compose('up', '--detach', '--wait', 'forgejo');
    docker('run', '--rm', '--user', '0', '--entrypoint', 'chown', '--volume', `${destination}:/d`, `konzilo-builder:${landed}`, '1000:1000', '/d');
    assert.ok(volumesOf(landed).includes(`${landed}_forgejo-data`));

    // A site of that name in another folder of the machine, as the copy is here, is not the server's to
    // replace, whether it runs or is down, and stands as it did.
    const copys = volumesOf(name);
    const refuses = (said, ...args) => {
      const refused = konzilo(server, 'import', ...args, archive);
      assert.equal(refused.status, 1, refused.stderr);
      assert.ok(refused.stderr.includes(said), refused.stderr);
      assert.equal(server.landing.compose('ps', '--services', '--status', 'running').includes('forgejo'), true, 'what the folder names runs on');
    };
    refuses(`the archive's site goes by the name ${name}, and so does the site in ${copy.directory}, which --replace does not replace from here, so nothing is changed.`, '--replace');
    assert.ok(copy.compose('ps', '--services', '--status', 'running').split('\n').includes('forgejo'), 'the copy runs on');
    copy.compose('down');
    const takenAway = ['docker', 'compose', '--project-name', name, 'down', '--volumes'];
    refuses(`Nothing here tells whose it is, so --replace does not replace it, and nothing is changed. Where it is no longer to be, take it away first by ${takenAway.join(' ')}, and import again`, '--replace');
    assert.deepEqual(volumesOf(name), copys);
    // The computer is gone, which was never the server: by the command it gives, as it is typed there.
    execFileSync(takenAway[0], takenAway.slice(1), { cwd: server.landing.directory, env: typed(server), stdio: 'ignore' });
    assert.deepEqual(volumesOf(name), []);
    refuses(`this site's Compose project, ${landed}, holds data already, in ${landed}_`);

    const imported = readReachAround(server.landing.env, () => konzilo(server, 'import', '--replace', archive));
    assert.equal(imported.status, 0, imported.stderr);
    assert.match(imported.stderr, new RegExp(`stopping ${landed} and removing its data, since the site goes by the archive's name from here, ${name}`));
    assert.match(imported.stderr, /Start it with: konzilo start$/m);
    server.site.up();
    await isTheSite(server);
  }, { timeout: 1_200_000 });

  test('is brought back from its backup onto a new server whose folder goes by another name, and its backups go on in their own series', async () => {
    const first = backsUp(servers[0].site);
    // The server is lost, with all it held.
    servers[0].site.remove();
    servers[0].landing.remove();

    const server = await newServer();
    const at = { folder: server.landing.directory, docker: dockerOf({ folder: server.landing.directory, env: typed(server) }) };
    const { snapshots } = await snapshotsOf(at);
    assert.deepEqual(snapshots.map(({ id, site }) => [id, site]), [[first, name]]);
    assert.deepEqual([volumesOf(landed), networksOf(landed), leftOfReading()], [[], [], []], 'the list leaves nothing');
    const lines = [];
    // As the command runs it, once the images' signatures are checked.
    const restored = await restoreSite({ ...at, server: true, log: (line) => lines.push(line) });
    assert.equal(restored.snapshot.id, first);
    assert.ok(lines.some((line) => line.endsWith(`, of the site ${name}`)), lines.join('\n'));
    assert.deepEqual(leftOfReading(), [], 'nor does the restore');
    server.site.up();
    await isTheSite(server);

    const second = backsUp(server.site);
    assert.deepEqual((await snapshotsOf(at)).snapshots.map(({ id, site }) => [id, site]), [[first, name], [second, name]]);
  }, { timeout: 1_200_000 });
});
