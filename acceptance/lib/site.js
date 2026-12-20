// A test's site, its people and their sessions, from one module (ADR 0104). The site is a site
// repository in Compose, as a developer makes it, on ports free just now and under a project name
// of its own, so that several runs can go at once; each test file's sites are its own. It removes
// only what it made, by name, and says what it could not (ADR 0002). Making one takes the
// machine's one turn first, where the run has none (scripts/turn.js, ADR 0014).
//
// A site runs under a profile: `ceilings`, the product's limits as it ships them, where neither its
// file nor its test names another, or `free`, the same with each processor's ceiling lifted by the
// harness's own override (acceptance/lib/profile-free.yaml). A file says its profile once, with
// runUnder(); a test, for a site of its own, with makeSite()'s `profile`.
//
// Each step of a site's start is timed, and noted in the run's report where the run has one
// (scripts/gate-report.js): its creation, its image build, Forgejo, the seed, search, the
// builder's install and first build, the whole start, each person's sign-in, and its removal.
// `site.steps` holds them.

import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { givenRun } from '../../scripts/gate-report.js';
import { siteCompose } from '../../src/site-compose.js';
import { removeByName } from '../../scripts/teardown.js';
import { takeTurn } from '../../scripts/turn.js';
import { candidateOf, takenFrom } from './candidate-images.js';
import { freshCode, openEditor, seeded, signIn as signInThrough, throughForgejo, usedCode } from './editor.js';
import { PROFILE, watchSite } from './failure-watch.js';
import { readReach, withReach } from './reach.js';
import { BUILDER_FILES, PROFILES, profileNamed, profiling, stepsOfStart } from './start-steps.js';
import { freePortNow, startOnFreePorts } from './taken-port.js';

export { freshCode, openEditor, PROFILES, seeded, throughForgejo, usedCode };

const core = fileURLToPath(new URL('../../', import.meta.url));
// The checkout, which a site of the suite runs as the release in use, its images built from it.
const CHECKOUT = core.replace(/\/$/, '');
// The pins Compose reads beside a site's settings, as Konzilo's command names them (src/site-compose.js).
const PINS = join(CHECKOUT, 'versions.env');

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

let fileProfile = PROFILE;

// The profile each site of this test file runs under where its test names none, said once, at
// the file's top. Each file runs in a process of its own, so it is the file's alone.
export function runUnder(profile) {
  fileProfile = profileNamed(profile);
}

// `step` of `site`, { step, ms, from, to, ... }, noted in the site's steps and in the run's report.
const note = (site, step) => {
  site.steps.push(step);
  givenRun()?.mark({ mark: 'step', project: site.project, profile: site.profile, ...step, from: new Date(step.from).toISOString(), to: new Date(step.to).toISOString() });
};

const timed = (site, name, work, more = {}) => {
  const from = Date.now();
  const result = work();
  note(site, { step: name, ms: Date.now() - from, from, to: Date.now(), ...more });
  return result;
};

// The steps of `site`, said in a line of its own, as a run's log keeps them.
const stepsSaid = (site) => `steps of ${site.project}, ${site.profile}: ${site.steps.map(({ step, login, taken, ms }) => `${step}${login ? ` ${login}` : ''}${taken ? `, taken from the ${taken}` : ''} ${(ms / 1000).toFixed(1)} s`).join(', ')}`;

// What Compose reads of `site`'s files, its services and how each is built, or null where it cannot.
const configOf = (site) => {
  try {
    return JSON.parse(site.compose('config', '--format', 'json'));
  } catch {
    return null;
  }
};

// The images of `site`, built by Compose from the site's own files, as its start would build them:
// the one place a site's images are made. Where the run names a candidate whose five images the
// site's files build alike, the site takes them under its own names in place of a build, and it
// builds its own where it cannot (candidate-images.js, ADR 0105).
export function buildImages(site, { candidate = candidateOf() } = {}) {
  const from = Date.now();
  const tag = (id, image) => spawnSync('docker', ['tag', id, image], { stdio: 'ignore' }).status === 0;
  const taken = candidate !== null && takenFrom(candidate, configOf(site), { tag });
  if (!taken) site.compose('build', '--quiet');
  note(site, { step: 'image build', ms: Date.now() - from, from, to: Date.now(), ...(taken ? { taken: 'candidate' } : {}) });
  site.built = true;
}

// The steps within the start that has just ended, as Docker and the builder's files tell them;
// none where they cannot be read, which fails nothing.
const readStart = (site) => {
  try {
    const ids = site.compose('ps', '--all', '--quiet').split('\n').filter(Boolean);
    if (ids.length === 0) return [];
    const containers = JSON.parse(execFileSync('docker', ['inspect', ...ids], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
    const builder = containers.find((one) => one.Config?.Labels?.['com.docker.compose.service'] === 'builder' && one.State?.Running);
    const files = builder ? JSON.parse(site.compose('exec', '-T', 'builder', 'node', '-e', BUILDER_FILES)) : {};
    return stepsOfStart({ containers, ...files });
  } catch {
    return [];
  }
};

// Konzilo's own command of this checkout, `konzilo <args>`, run in `cwd` as Konzilo's command on a
// developer's computer hands it on, with the checkout as the release in use (ADR 0011).
const konzilo = (args, cwd) => {
  const env = { ...process.env, KONZILO_CORE: CHECKOUT };
  for (const name of ['KONZILO_SITE_DIR', 'KONZILO_RELEASE']) delete env[name];
  return execFileSync(process.execPath, [join(core, 'bin/konzilo.js'), ...args], { cwd, env, stdio: 'pipe', encoding: 'utf8' });
};

// The folder of the site `name`, made by `konzilo new-site <name>` in `within`, as a developer
// makes one. `templates`: `own`, the built-in templates written out as the site's own and
// committed, as a developer does who changes them, which a test that changes the site's
// templates, its site description or its code needs; or `built-in`, none of its own, as
// `konzilo new-site` leaves it.
export function newSiteIn(within, name, { templates = 'own' } = {}) {
  if (!['own', 'built-in'].includes(templates)) throw new Error(`no templates ${JSON.stringify(templates)}: a site's are own or built-in`);
  konzilo(['new-site', name], within);
  const directory = join(within, name);
  if (templates === 'own') {
    konzilo(['eject'], directory);
    execFileSync('git', ['add', '--all'], { cwd: directory, stdio: 'pipe' });
    execFileSync('git', ['-c', 'user.name=Konzilo acceptance', '-c', 'user.email=acceptance@konzilo.invalid', 'commit', '--quiet', '--message', 'Write the built-in templates out as the site\'s own'], { cwd: directory, stdio: 'pipe' });
  }
  return directory;
}

// `name`: the site's, which names its Compose project and its images, one per site at once.
// `people`: the site's people, as its `.env` lists them in `KONZILO_PEOPLE`, else the one Admin.
// `localHost`: the local name the copy goes by, as its `.env` sets it in `KONZILO_LOCAL_HOST`,
// else none, and `localhost` (ADR 0002). `profile`: the one it runs under, else its file's.
// `templates`: its templates, as newSiteIn() takes them.
export async function makeSite({ name = `accept-${process.pid}`, people, localHost, profile, templates = 'own' } = {}) {
  await takeTurn();
  const from = Date.now();
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-acceptance-')));
  const directory = newSiteIn(folder, name, { templates });
  // A setting in the site's `.env`, as a developer writes one, which the next start takes.
  const set = (setting, value) => appendFileSync(join(directory, '.env'), `${setting}=${value}\n`);
  if (people) set('KONZILO_PEOPLE', people);
  if (localHost) set('KONZILO_LOCAL_HOST', localHost);
  const site = await siteIn({ folder, directory, name, localHost, profile });
  note(site, { step: 'creation', ms: Date.now() - from, from, to: Date.now() });
  return site;
}

// A site whose folder is there already, `directory`, in `folder`, which goes with it, such as a
// clone of a site repository, in a Compose project named `project`, else the site's own name,
// so that a second copy of one site runs beside the first. `images`: whether its images are its
// own, built at its first start and taken at its removal, which a second copy shares with the first.
// `profile`: the one it runs under, else its file's.
export async function siteIn({ folder, directory, name, project, localHost, images = true, profile = fileProfile }) {
  await takeTurn();
  profileNamed(profile);
  const set = (setting, value) => appendFileSync(join(directory, '.env'), `${setting}=${value}\n`);
  const host = localHost ?? 'localhost';
  const ports = { site: await freePort(), admin: await freePort(), git: await freePort(), preview: await freePort(), mail: await freePort(), dev: await freePort() };
  const env = {
    ...process.env,
    // As Konzilo's command names them for every Compose command of a site, whose folder holds no
    // Compose file of Konzilo's (src/site-compose.js): the checkout, as the release in use, and the
    // site's folder.
    KONZILO_CORE: CHECKOUT,
    KONZILO_SITE_DIR: directory,
    KONZILO_PORT_DEV: String(ports.dev),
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
  delete env.COMPOSE_FILE;
  delete env.COMPOSE_ENV_FILES;
  if (project) env.COMPOSE_PROJECT_NAME = project;
  // The site's settings, `.env`, and `server.env` where it has one, else those a test names, and the
  // pins after them, however a test sets them.
  let envFiles;
  Object.defineProperty(env, 'COMPOSE_ENV_FILES', {
    enumerable: true,
    configurable: true,
    get: () => {
      const given = envFiles ? envFiles.split(',').filter(Boolean) : ['.env', 'server.env'].filter((file) => existsSync(join(directory, file)));
      return [...given.filter((file) => file !== PINS), PINS].join(',');
    },
    set: (value) => {
      envFiles = value;
    },
  });
  // What the site's containers reach, where the gate records it (reach.js).
  withReach({ env, directory, folder });

  // The profile's Compose files, in the site's environment, set again before each of its commands.
  const profiled = profiling(env, {
    profile,
    directory,
    read: (file) => {
      try {
        return readFileSync(resolve(directory, file), 'utf8');
      } catch {
        return '';
      }
    },
    exists: (file) => existsSync(resolve(directory, file)),
  });

  const compose = (...args) => {
    profiled();
    const run = spawnSync('docker', siteCompose(directory, args), { cwd: directory, env, encoding: 'utf8' });
    if (run.status !== 0) throw new Error(`docker compose ${args.join(' ')}: ${run.status}\n${run.stdout}\n${run.stderr}`);
    return run.stdout;
  };

  const origin = {
    site: `http://${host}:${ports.site}`,
    admin: `http://${host}:${ports.admin}`,
    git: `http://${host}:${ports.git}`,
    preview: `http://${host}:${ports.preview}`,
    mail: `http://${host}:${ports.mail}`,
    dev: `http://${host}:${ports.dev}`,
  };
  const state = (file) => compose('run', '--rm', '--entrypoint', 'cat', 'code', `/state/${file}`).trim();
  // Gives the host `which` the port `port`, which the next start takes, and gives the port.
  const moveTo = (which, port) => {
    ports[which] = port;
    env[`KONZILO_PORT_${which.toUpperCase()}`] = String(port);
    origin[which] = `http://${host}:${port}`;
    return port;
  };

  let starts = 0;
  const site = {
    name,
    project: project ?? name,
    directory,
    env,
    origin,
    profile,
    steps: [],
    built: false,
    compose,
    // Starts the site and waits for it: its images built first with `--build`, or at its first
    // start where they are its own, and that first start timed step by step. A start that finds a
    // host's port taken meanwhile gives that host another and starts once more, saying so
    // (taken-port.js).
    up: (...args) => {
      try {
        if (args.includes('--build') || (images && !site.built)) buildImages(site);
        const from = Date.now();
        const said = startOnFreePorts({
          start: () => compose('up', '--wait', '--wait-timeout', '600', ...args.filter((arg) => arg !== '--build')),
          ports,
          choose: (which) => moveTo(which, freePortNow()),
          say: (words) => {
            process.stderr.write(`${site.project}: ${words}\n`);
            givenRun()?.mark({ mark: 'site', step: 'port taken', project: site.project, words });
          },
        });
        const to = Date.now();
        starts += 1;
        if (starts === 1) for (const one of readStart(site)) note(site, one);
        note(site, { step: starts === 1 ? 'start' : 'start again', ms: to - from, from, to });
        return said;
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
      moveTo(which, await freePort());
    },
    // What is left of the site, each as `<kind> <name>`, which it also says.
    remove() {
      // What a failure leaves of the site, before the site goes (failure-watch.js).
      watched.removing();
      // What its containers keep of their records, before they go (reach.js).
      readReach(env);
      // A site's images go by its name, and Docker's cache keeps what they are made of.
      const named = images ? [`konzilo-web:${name}`, `konzilo-builder:${name}`, `konzilo-service:${name}`, `konzilo-typesense:${name}`, `konzilo-backup:${name}`] : [];
      const left = timed(site, 'removal', () => removeByName({ project: { name: project ?? name, directory, env }, images: named, folders: [folder] }));
      process.stderr.write(`${stepsSaid(site)}\n`);
      return left;
    },
  };
  const watched = watchSite(site);
  return site;
}

// The key under which Sveltia keeps who is signed in, in the editor's local storage.
const USER = 'sveltia-cms.user';

// The sign-in Sveltia keeps in `page`'s local storage, as a later session of the same person's
// takes it, or null.
export const signInOf = (page) => page.evaluate((key) => localStorage.getItem(key), USER);

// Forgejo's sign-in from the editor in `session`, as a person goes through it, with both factors
// (acceptance/lib/editor.js): the seeded account's, or `person`'s, { login, password, code() },
// timed as a step of `site`.
export async function signIn(session, site, person = seeded(site)) {
  const from = Date.now();
  await signInThrough(session, site, person);
  if (site.steps) note(site, { step: 'sign-in', login: person.login, ms: Date.now() - from, from, to: Date.now() });
}

// `login`'s sign-in to the editor of `site`, one of the people the seed makes, as Sveltia keeps
// it: made once, through Forgejo with both factors, in Chromium, and kept for every later session
// of theirs, as a tab opened later finds it. `within`: how long the editor may take to show its
// collections once signed in.
export async function keptSignIn(site, login, { within = 60_000 } = {}) {
  site.signIns ??= new Map();
  if (!site.signIns.has(login)) {
    const session = await openEditor('chromium', site);
    try {
      await signIn(session, site, seeded(site, login));
      await session.page.getByText('Articles').first().waitFor({ timeout: within });
      site.signIns.set(login, await signInOf(session.page));
    } finally {
      await session.browser.close();
    }
  }
  return site.signIns.get(login);
}

// The editor of `site` in `page`, signed in as `login` by their kept sign-in, as a tab opened
// later finds it: loaded again with it, its collections shown within `within`.
export async function restoreSignIn(page, site, login, { within = 60_000 } = {}) {
  const user = await keptSignIn(site, login, { within });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [USER, user]);
  await page.reload();
  await page.getByText('Articles').first().waitFor({ timeout: within });
}

// A session of the editor of `site` in `engine`, signed in as `login` by their kept sign-in, as
// restoreSignIn() leaves it. `options`: openEditor()'s, and `within`.
export async function sessionAs(engine, site, login, { within, ...options } = {}) {
  await keptSignIn(site, login, { within });
  const session = await openEditor(engine, site, options);
  await restoreSignIn(session.page, site, login, { within });
  return session;
}
