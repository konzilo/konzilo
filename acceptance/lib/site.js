// A site repository in Compose, as a developer makes it, on ports free just now and
// under a project name of its own, so that several runs can go at once. It removes
// only what it made, by name, and says what it could not (ADR 0002). Making one takes
// the machine's one turn first, where the run has none (scripts/turn.js, ADR 0014).

import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { removeByName } from '../../scripts/teardown.js';
import { takeTurn } from '../../scripts/turn.js';
import { watchSite } from './failure-watch.js';
import { withReach } from './reach.js';

const core = fileURLToPath(new URL('../../', import.meta.url));

// A port of the loopback that is free just now.
export const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
  probe.on('error', reject);
});

// The roles that run from the service's image, which holds Node and the service's code alone, and no
// `cat` (ADR 0005).
const SERVICE_IMAGE = new Set(['editors', 'visitors']);

// The text of the file at `path` in the container of `service` of `site`, as `makeSite` gives it:
// read by Node in a role of the service's image, by `cat` in any other.
export const fileIn = (site, service, path) => (SERVICE_IMAGE.has(service)
  ? site.compose('exec', '-T', service, 'node', '-e', 'process.stdout.write(require("node:fs").readFileSync(process.argv[1], "utf8"))', path)
  : site.compose('exec', '-T', service, 'cat', path));

// `name`: the site's, which names its Compose project and its images, one per site at once.
// `people`: the site's people, as its `.env` lists them in `KONZILO_PEOPLE`, else the one Admin.
// `localHost`: the local name the copy goes by, as its `.env` sets it in `KONZILO_LOCAL_HOST`,
// else none, and `localhost` (ADR 0002).
export async function makeSite({ name = `accept-${process.pid}`, people, localHost } = {}) {
  await takeTurn();
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-acceptance-')));
  execFileSync(join(core, 'bin/new-site'), [name], { cwd: folder, stdio: 'pipe' });
  const directory = join(folder, name);
  // A setting in the site's `.env`, as a developer writes one, which the next start takes.
  const set = (setting, value) => appendFileSync(join(directory, '.env'), `${setting}=${value}\n`);
  if (people) set('KONZILO_PEOPLE', people);
  if (localHost) set('KONZILO_LOCAL_HOST', localHost);
  return siteIn({ folder, directory, name, localHost });
}

// A site whose folder is there already, `directory`, in `folder`, which goes with it, such as a
// clone of a site repository, in a Compose project named `project`, else the site's own name,
// so that a second copy of one site runs beside the first. `images`: whether its removal takes
// the site's images, which a second copy shares with the first.
export async function siteIn({ folder, directory, name, project, localHost, images = true }) {
  await takeTurn();
  const set = (setting, value) => appendFileSync(join(directory, '.env'), `${setting}=${value}\n`);
  const host = localHost ?? 'localhost';
  const ports = { site: await freePort(), admin: await freePort(), git: await freePort(), preview: await freePort(), mail: await freePort() };
  const env = {
    ...process.env,
    KONZILO_PORT_SITE: String(ports.site),
    KONZILO_PORT_ADMIN: String(ports.admin),
    KONZILO_PORT_GIT: String(ports.git),
    KONZILO_PORT_PREVIEW: String(ports.preview),
    // The local mailbox's page, where the site's `.env` has a mailbox, as new-site writes it.
    ...(/^KONZILO_PORT_MAIL=/m.test(readFileSync(join(directory, '.env'), 'utf8')) ? { KONZILO_PORT_MAIL: String(ports.mail) } : {}),
    // A test's copy asks no video's service anything, so that nothing reaches the network (ADR 0090).
    KONZILO_VIDEO_SERVICES: 'off',
  };
  // The shell's would go before the site's own.
  delete env.KONZILO_PEOPLE;
  delete env.KONZILO_ACCOUNT;
  delete env.KONZILO_LOCAL_HOST;
  delete env.COMPOSE_PROJECT_NAME;
  if (project) env.COMPOSE_PROJECT_NAME = project;
  // What the site's containers reach, where the gate records it (reach.js).
  withReach({ env, directory, folder });

  const compose = (...args) => {
    const run = spawnSync('docker', ['compose', ...args], { cwd: directory, env, encoding: 'utf8' });
    if (run.status !== 0) throw new Error(`docker compose ${args.join(' ')}: ${run.status}\n${run.stdout}\n${run.stderr}`);
    return run.stdout;
  };

  const origin = {
    site: `http://${host}:${ports.site}`,
    admin: `http://${host}:${ports.admin}`,
    git: `http://${host}:${ports.git}`,
    preview: `http://${host}:${ports.preview}`,
    mail: `http://${host}:${ports.mail}`,
  };
  const state = (file) => compose('run', '--rm', '--entrypoint', 'cat', 'code', `/state/${file}`).trim();

  const site = {
    name,
    project: project ?? name,
    directory,
    env,
    origin,
    compose,
    up: (...args) => {
      try {
        return compose('up', '--wait', '--wait-timeout', '600', ...args);
      } catch (error) {
        watched.failed(error);
        throw error;
      }
    },
    // A person's current code, by `konzilo-code <login>`, or the account's without a login.
    code: (login) => compose('run', '--rm', 'code', ...(login ? [login] : [])).trim().split('\n').at(-1),
    state,
    set,
    // Gives a host, `site`, `admin`, `git`, `preview` or `mail`, a port of its own, free just now, which
    // the next start takes, as a developer's copy does whose port was taken.
    async move(which) {
      ports[which] = await freePort();
      env[`KONZILO_PORT_${which.toUpperCase()}`] = String(ports[which]);
      origin[which] = `http://${host}:${ports[which]}`;
    },
    // What is left of the site, each as `<kind> <name>`, which it also says.
    remove() {
      // What a failure leaves of the site, before the site goes (failure-watch.js).
      watched.removing();
      // A site's images go by its name, and Docker's cache keeps what they are made of.
      const named = images ? [`konzilo-web:${name}`, `konzilo-builder:${name}`, `konzilo-service:${name}`, `konzilo-typesense:${name}`, `konzilo-backup:${name}`] : [];
      return removeByName({ project: { name: project ?? name, directory, env }, images: named, folders: [folder] });
    },
  };
  const watched = watchSite(site);
  return site;
}
