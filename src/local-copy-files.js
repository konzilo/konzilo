// What a site's folder lacks of the files its local copy is run by, which `konzilo new-site` writes, and
// where each is had (ADR 0011): its settings, `.env`, and its known passwords, in `local-secrets/`
// unless KONZILO_SECRETS names another folder. Without the settings Compose says that a port is empty,
// and of a password's file, which it mounts into the services that take it, its path alone. A server's
// settings and secrets are its own, and nothing is said of them here.

import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { isSite } from './launcher/site.js';
import { composedProject, releaseAlone } from './site-compose.js';

// The files the release's Compose file takes from that folder, which `konzilo new-site` writes.
export const KNOWN_PASSWORDS = Object.freeze(['instance-password', 'account-password']);

// What is said of `folder`, where `konzilo <command>` was run and is no site's folder.
export const noSite = (folder, command) => `${folder} holds no site: run konzilo ${command} in a site's folder, which holds its package.json and .env`;

// What is said of the site's folder `folder` that holds no settings, a server's neither; else null, also
// of a folder that is no site's.
export function settingsMissing(folder) {
  if (['.env', 'server.env'].some((name) => existsSync(join(folder, name))) || !isSite(folder)) return null;
  return `${folder} holds no .env, the settings of the site's local copy: run konzilo new-site <the site's name> in another folder, and copy .env and local-secrets/ from the site it makes`;
}

// Why `konzilo <command>`, which reaches the site's Compose project from the folder it is run in, does
// not run in `folder`, or null. Where the shell's environment `env` names files of settings of its own,
// Compose reads those, and says what they lack.
export const whyNotHere = (folder, command, env) => (env.COMPOSE_ENV_FILES || ['.env', 'server.env'].some((name) => existsSync(join(folder, name))) ? null : settingsMissing(folder) ?? noSite(folder, command));

// What is said of the files `missing` of the known passwords in `folder`, for the site at `site`.
function knownMissing(site, folder, missing) {
  const names = missing.map((file) => basename(file));
  const [holder, lacks, copied] = !existsSync(folder)
    ? [dirname(folder), `${basename(folder)}/, the known passwords`, 'local-secrets/ from the site it makes']
    : names.length > 1
      ? [folder, `${names.join(' and no ')}, the known passwords`, 'both from local-secrets/ in the site it makes']
      : [folder, `${names[0]}, a known password`, `local-secrets/${names[0]} from the site it makes`];
  const to = folder === join(site, 'local-secrets') ? '' : ` to ${folder}`;
  return `${holder} holds no ${lacks} of the site's local copy: run konzilo new-site <the site's name> in another folder, and copy ${copied}${to}`;
}

// What the local copy of the site at `site` lacks of the files its services take as secrets, in the
// shell's environment `env`, as lines that say how to get each, or null. Compose, which knows where
// each file is, is asked, but where the known passwords are all in `secrets`, their folder by the
// site's settings, and the site has no Compose files of its own, which may take more.
export function passwordsMissing({ site, env, secrets = null }) {
  if (existsSync(join(site, 'server.env'))) return null;
  if (secrets && releaseAlone(site, env) && KNOWN_PASSWORDS.every((name) => existsSync(join(secrets, name)))) return null;
  const project = composedProject(site, env);
  const taken = new Set(Object.values(project?.services ?? {}).flatMap((service) => (service.secrets ?? []).map(({ source }) => source)));
  const missing = [...taken].map((name) => ({ name, file: project.secrets?.[name]?.file })).filter(({ file }) => file && !existsSync(file));
  const known = missing.filter(({ name, file }) => KNOWN_PASSWORDS.includes(name) && basename(file) === name).map(({ file }) => file);
  const folders = [...new Set(known.map((file) => dirname(file)))];
  const lines = [
    ...folders.map((folder) => knownMissing(site, folder, known.filter((file) => dirname(file) === folder))),
    ...missing.filter(({ file }) => !known.includes(file)).map(({ name, file }) => `the site's Compose files take the secret ${name} from ${file}, which is not there: write it in that file, and run the command again`),
  ];
  return lines.length > 0 ? lines.join('\n') : null;
}
