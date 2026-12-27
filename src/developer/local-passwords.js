// What of a local copy's known passwords is missing, and where it is had (ADR 0011). They lie in the
// site's folder, `local-secrets/`, unless KONZILO_SECRETS names another folder, and Compose, which
// mounts each file into the services that take it, says of a missing one its path alone.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { siteCompose, siteComposeEnvironment } from '../site-compose.js';

// The files the release's Compose file takes from that folder, which `konzilo new-site` writes.
export const KNOWN_PASSWORDS = Object.freeze(['instance-password', 'account-password']);

// The project of the site at `site` as Compose resolves it from the shell's environment `env`, the
// overlay for a person's own user left out, with Compose's `options`; or null where Compose cannot
// read it, which is Compose's to tell of.
export function composedProject(site, env, options = []) {
  const done = spawnSync('docker', siteCompose(site, [...options, 'config', '--format', 'json']), { cwd: site, env: siteComposeEnvironment({ site, env, user: null }), encoding: 'utf8', maxBuffer: 1 << 28 });
  return done.status === 0 ? JSON.parse(done.stdout) : null;
}

// Whether the release's Compose files are the only ones the site at `site` is run by.
export const releaseAlone = (site, env) => siteComposeEnvironment({ site, env, user: null }).COMPOSE_FILE.split(':').length === 1;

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
// site's settings, and the site has no Compose files of its own, which may take more. A server's
// secrets are its own.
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
    ...missing.filter(({ file }) => !known.includes(file)).map(({ name, file }) => `the site's Compose files take the secret ${name} from ${file}, which is not there: write it in that file, and run konzilo up again`),
  ];
  return lines.length > 0 ? lines.join('\n') : null;
}
