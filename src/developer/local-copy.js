// A site's local copy, as a developer runs it (ADR 0011): Compose on the site, from its folder,
// with the release's Compose file and the site's settings (src/site-compose.js), since the site's
// files hold no Compose file. `konzilo up` is `docker compose up --wait`, which returns once the
// copy's hosts answer, and then says the copy's addresses, as its settings and the shell give them.
// Every command refuses a folder that is no site's, and a site that lists the core or Astro, before
// Compose runs. Those that make the site's pages name what of Konzilo's the site's own styles, and the
// packages it depends on, call by a former name, which stops none of them.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseEnv } from 'node:util';

import { Refusal } from '../archive/refusal.js';
import { formerPackages } from '../former-packages.js';
import { formerStyles } from '../former-styles.js';
import { pinsOf, siteCompose, siteComposeEnvironment } from '../site-compose.js';
import { packagesRefusal, siteRefusal } from '../site-packages.js';
import { passwordsMissing } from './local-passwords.js';
import { composeTooOld, hasOverlay, letContainersRead, passwordElsewhere } from './person-overlay.js';
import { thisPerson, userOn } from './person.js';

// What a site's local copy will not do, said in plain words.
export class LocalCopyRefusal extends Refusal {}

// The commands that run the site's own code, which imports the core by its package's name; one that
// does not, such as `down`, goes on while a developer changes the imports.
const RUNS_CODE = ['up', 'dev', 'build', 'run'];
// Those of them that make the site's pages, which a former name in its own styles changes the look of.
const MAKES_PAGES = ['up', 'dev', 'build'];

// What the site at `site`, whose pages are made, is told that stops nothing, as lines: the former names
// in its own styles, and the packages made for the core by its former name.
export const formerNamesTold = (site) => [...formerStyles(site), ...formerPackages(site)];

// Whether the folder `site` is one Konzilo's command takes for a site's (src/launcher/site.js).
function isSites(site) {
  if (existsSync(join(site, 'site-description.json'))) return true;
  try {
    return JSON.parse(readFileSync(join(site, 'package.json'), 'utf8'))?.engines?.konzilo !== undefined;
  } catch {
    return false;
  }
}

// The site at `site`, checked before anything runs on it: a site's folder, holding its
// package.json and `.env`, that lists neither the core nor Astro and, where its code is run, imports
// the core by its package's name. `command` names what was run. One refused as its pages were to be made
// is told of the former names that stop nothing too, first, so that its developer reads all there is to
// change at once.
export function checkedSite(site, command) {
  const [manifest, settings] = ['package.json', '.env'].map((name) => existsSync(join(site, name)));
  if (manifest && !settings && isSites(site)) throw new LocalCopyRefusal(`${site} holds no .env, the settings of the site's local copy: run konzilo new-site <the site's name> in another folder, and copy .env and local-secrets/ from the site it makes`);
  if (!manifest || !settings) throw new LocalCopyRefusal(`${site} holds no site: run konzilo ${command} in a site's folder, which holds its package.json and .env`);
  const refused = RUNS_CODE.includes(command) ? siteRefusal(site) : packagesRefusal(readFileSync(join(site, 'package.json'), 'utf8'));
  if (refused) throw new LocalCopyRefusal([...(MAKES_PAGES.includes(command) ? formerNamesTold(site) : []), refused].join('\n'));
  return site;
}

// The settings Compose reads for the site, as `env` has it run: each env file, a later one going
// before an earlier one, but the release's pins, and the shell going before them all.
export function settingsOf(site, env) {
  const settings = {};
  for (const file of env.COMPOSE_ENV_FILES.split(',').filter((one) => one !== pinsOf(env))) {
    const path = file.startsWith('/') ? file : join(site, file);
    if (existsSync(path)) Object.assign(settings, parseEnv(readFileSync(path, 'utf8')));
  }
  for (const [name, value] of Object.entries(env)) if (name.startsWith('KONZILO_') || name.startsWith('COMPOSE_')) settings[name] = value;
  return settings;
}

// Those settings of the site at `site`, by the shell's environment `env`: the same for every person.
const settingsIn = (site, env) => settingsOf(site, siteComposeEnvironment({ site, env, user: null }));

// The copy's addresses, as lines to show, from its settings `settings`.
export function addressesOf(settings) {
  const host = settings.KONZILO_LOCAL_HOST || 'localhost';
  const at = (port) => `http://${host}:${port}`;
  const people = (settings.KONZILO_PEOPLE ?? '').split(',').map((one) => one.trim()).filter(Boolean);
  const who = people.length > 0
    ? `, as anyone KONZILO_PEOPLE lists; konzilo code <name> gives each one's code`
    : settings.KONZILO_ACCOUNT ? `, as ${settings.KONZILO_ACCOUNT}; konzilo code gives the code` : '; konzilo code gives the code';
  const mailbox = settings.KONZILO_PORT_MAIL && (settings.COMPOSE_PROFILES ?? '').split(',').includes('local-mailbox');
  return [
    `The site:      ${at(settings.KONZILO_PORT_SITE)}`,
    `The editor:    ${at(settings.KONZILO_PORT_ADMIN)}${who}`,
    ...(mailbox ? [`The mailbox:   ${at(settings.KONZILO_PORT_MAIL)}, every mail the copy sends`] : []),
  ];
}

// Why nothing runs where the computer has no Docker.
export const noDocker = () => new LocalCopyRefusal('Docker is not installed here, or not on the PATH, and runs the local copy: Konzilo\'s script for a computer says how to install it');

// The Compose project of the site at `site`, in the environment `env`.
export function projectOf(site, env) {
  const { COMPOSE_PROJECT_NAME: project, KONZILO_SITE: name } = settingsIn(site, env);
  return project || name;
}

// Compose's command `args` on the site at `site`, in the environment `env`, its streams this
// process's, for `person`, or for their `user` in a container, as userOn() gives it: its exit status.
export function composeOn(site, args, env, { person = thisPerson(), user = userOn({ site, env, person }) } = {}) {
  if (user) letContainersRead(env);
  const done = spawnSync('docker', siteCompose(site, args), { cwd: site, env: siteComposeEnvironment({ site, env, user }), stdio: 'inherit' });
  if (done.error?.code === 'ENOENT') throw noDocker();
  if (done.error) throw done.error;
  return done.status ?? 1;
}

// `konzilo up [<Compose's options>]`: starts the copy and waits for it, then says its addresses, for
// `person`, last, below what is called by a former name that stops nothing. Where the services read a
// copy of the person's files, it refuses, with nothing started, a Compose too old for that and a
// password the copy would not take, and for everyone a copy that lacks a password's file. Gives the
// exit status.
export function up(site, args, { env, log, say, person = thisPerson() }) {
  const user = userOn({ site: checkedSite(site, 'up'), env, person });
  const settings = settingsIn(site, env);
  const secrets = resolve(site, settings.KONZILO_SECRETS || 'local-secrets');
  const refused = (user && (composeTooOld(env) ?? passwordElsewhere({ site, env, secrets }))) ?? passwordsMissing({ site, env, secrets });
  if (refused) throw new LocalCopyRefusal(refused);
  const status = composeOn(site, ['up', '--wait', ...args], env, { user });
  if (status !== 0) {
    formerPackages(site).forEach(log);
    log(`the local copy did not come up: docker compose up --wait exited ${status}; konzilo compose logs <service> says why`);
    return status;
  }
  formerNamesTold(site).forEach(log);
  say(`${addressesOf(settings).join('\n')}\n`);
  return 0;
}

// `konzilo compose <args>`: Compose's command `args` on the copy, as given. Many need none of the
// passwords, as `logs` and `stop`, so that a missing one refuses none of them; where Compose fails,
// `log(line)` says what is missing, below what Compose says. Gives the exit status.
export function compose(site, args, { env, log }) {
  const status = composeOn(checkedSite(site, 'compose'), args, env);
  const missing = status === 0 ? null : passwordsMissing({ site, env });
  if (missing) missing.split('\n').forEach(log);
  return status;
}

// The developer's own commands that run on the site at `site` just now, each { container, command },
// `command` as it was asked for, such as `konzilo dev` (one-off.js, bin/konzilo-develop.js).
function developing(site, env) {
  const labels = [`project=${projectOf(site, env)}`, 'service=develop'].flatMap((label) => ['--filter', `label=com.docker.compose.${label}`]);
  const listed = spawnSync('docker', ['ps', '--no-trunc', ...labels, '--format', '{{.Names}}\t{{.Command}}'], { env, encoding: 'utf8' }).stdout ?? '';
  return listed.split('\n').filter(Boolean).map((line) => {
    const [container, command] = line.split('\t');
    return { container, command: `konzilo ${/konzilo-develop\.js (.*?)"?$/.exec(command)?.[1] ?? 'develop'}` };
  });
}

// `konzilo down [<Compose's options>]`: stops the copy and keeps what is saved in it. Every profile is
// on, not the settings' own alone, since Compose leaves the network and the volume of a service
// whose profile is off, as a developer's `develop` is. A developer's command that still runs on the
// site, as `konzilo dev` in another terminal, goes on, as Compose has it unless asked otherwise,
// and `log(line)` says so, or that it ended, for `person`. The volumes of a person's own files are
// the project's whoever stops it, as user 1000 who shares the site's folder and one Docker with them.
// Gives the exit status.
export function down(site, args, { env, log, person = thisPerson() }) {
  const before = developing(checkedSite(site, 'down'), env);
  const user = userOn({ site, env, person }) ?? (person.platform === 'linux' && hasOverlay(projectOf(site, env), env) ? { uid: person.uid, gid: person.gid } : null);
  const status = composeOn(site, ['--profile', '*', 'down', ...args], env, { user });
  const still = before.length > 0 ? developing(site, env).map(({ container }) => container) : [];
  for (const { container, command } of before) {
    log(still.includes(container)
      ? `${command} still runs, in the container ${container}: it goes on, and what it uses stays. End it, and run ${['konzilo down', ...args].join(' ')} again`
      : `${command}, in the container ${container}, ended with it`);
  }
  return status;
}
