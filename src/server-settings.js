// A server's settings (ADR 0002): what `server.env` names beside the site repository's `.env`, as
// the server overlay, compose/server.yaml, hands them to the checker that runs before anything else
// of the server starts, bin/konzilo-server-settings.js. A server it refuses does not start, and
// each refusal names its setting and says what to give, so that whoever runs the server knows what
// to change. The site's names are the public host, the names that lead to it, and the admin host,
// with Forgejo at `git.` and the live preview at `preview.` below it.

import { lstatSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { checkColleague } from './accounts/colleague.js';
import { FIRST_ADMIN_SETTINGS } from './accounts/first-admin.js';
import { BACKUP_SECRET_FILES, BACKUP_SETTINGS, backupRefusals } from './backup/destinations.js';
import { isLocalName } from './local-names.js';
import { isCoreAccount } from './people.js';
import { isEmailAddress } from './service/email-address.js';

// The settings the checker reads, in the order it says its refusals.
export const SERVER_SETTINGS = Object.freeze([
  'KONZILO_PUBLIC_HOST',
  'KONZILO_REDIRECT_HOSTS',
  'KONZILO_ADMIN_HOST',
  'KONZILO_CERTIFICATE_EMAIL',
  'KONZILO_CERTIFICATE_CA',
  'KONZILO_LAUNCHED',
  'KONZILO_FORGEJO_MAIL',
  'KONZILO_FORGEJO_SMTP_ADDR',
  'KONZILO_FORGEJO_SMTP_PASSWORD_FILE',
  ...Object.values(FIRST_ADMIN_SETTINGS),
  'KONZILO_PORT_MAIL',
  'KONZILO_SECRETS',
  // The backup's destinations, each with its level, and its key (ADR 0099).
  ...BACKUP_SETTINGS,
]);

// A host's name as a certificate names it: labels of lowercase letters, digits and inner hyphens,
// each at most 63, apart by dots, at most 253 in all, the last no number, so that an IP address is
// none. An internationalised name is written as its ASCII form, `xn--`.
const LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const HOST_NAME = new RegExp(`^(?=.{1,253}$)(?:${LABEL}\\.)*${LABEL}$`);
export const isHostName = (value) => typeof value === 'string' && HOST_NAME.test(value) && !/^[0-9]+$/.test(value.slice(value.lastIndexOf('.') + 1));

const text = (value) => (typeof value === 'string' ? value.trim() : '');
const namesIn = (value) => text(value).split(/\s+/).filter(Boolean);

// The site's names from `environment`: { site, redirects, admin, git, preview }, as given, whether
// they are names or not.
export function serverNames(environment) {
  const admin = text(environment.KONZILO_ADMIN_HOST);
  return {
    site: text(environment.KONZILO_PUBLIC_HOST),
    redirects: namesIn(environment.KONZILO_REDIRECT_HOSTS),
    admin,
    git: `git.${admin}`,
    preview: `preview.${admin}`,
  };
}

// What a host's setting, holding `value`, is refused for, or null: `what` the host in words, and
// `example` a name it might have.
const notName = (value, what, example) => {
  if (value === '') return `${what} is missing: give its name, such as ${example}`;
  if (isHostName(value)) return null;
  return `${JSON.stringify(value)} is no name: give ${what}'s name alone, in lowercase, such as ${example}, with no scheme, port or path`;
};

// Why a folder or file of secrets is kept outside the site repository.
const READ_THERE = 'since every program that reads the site\'s folder, a data source among them, reads what lies there';

// The settings of `places`, { setting: path }, whose folder or file is `root` or lies within it,
// found by its device and inode, as a mount of it shows them whatever path it was mounted by, so
// that neither a path nor a link stands in the way: a folder or file within `root` is the same
// as one below it there. A link is not followed, since a container that mounts `root` follows it
// to a path of its own, and what cannot be read is passed over, as no program reads it there
// either. The checker is given the site's folder and the others mounted read-only.
export function settingsWithin(root, places) {
  const wanted = new Map();
  for (const [setting, path] of Object.entries(places)) {
    if (!path) continue;
    let found;
    try {
      found = statSync(path, { bigint: true });
    } catch {
      continue;
    }
    const key = `${found.dev}:${found.ino}`;
    wanted.set(key, [...(wanted.get(key) ?? []), setting]);
  }
  const within = [];
  const waiting = wanted.size > 0 ? [root] : [];
  while (waiting.length > 0 && wanted.size > 0) {
    const path = waiting.pop();
    let found;
    try {
      found = lstatSync(path, { bigint: true });
    } catch {
      continue;
    }
    const key = `${found.dev}:${found.ino}`;
    if (wanted.has(key)) {
      within.push(...wanted.get(key));
      wanted.delete(key);
    }
    if (!found.isDirectory()) continue;
    try {
      for (const name of readdirSync(path)) waiting.push(join(path, name));
    } catch {
      // A folder that cannot be read.
    }
  }
  return within;
}

// Each refusal of `environment`'s settings, { setting, says }, in the order of SERVER_SETTINGS, or
// none where the server may start. `within`: the settings whose folder or file lies within the
// site's folder, as settingsWithin() finds them. `readAccess(path)`: the text of a backup
// destination's access file, which the checker is given mounted, as backup/destinations.js reads it.
export function serverSettingsRefusals(environment, { within = [], readAccess = null } = {}) {
  const refusals = [];
  const refuse = (setting, says) => refusals.push({ setting, says });
  const names = serverNames(environment);

  const site = notName(names.site, 'the public host', 'example.org');
  if (site) refuse('KONZILO_PUBLIC_HOST', site);
  const strange = names.redirects.filter((name) => !isHostName(name));
  if (strange.length > 0) refuse('KONZILO_REDIRECT_HOSTS', `${strange.map((name) => JSON.stringify(name)).join(', ')} ${strange.length === 1 ? 'is no name' : 'are no names'}: give each name that leads to the public host alone, in lowercase, apart by spaces, such as www.example.org`);
  const admin = notName(names.admin, 'the admin host', 'cms.example.org');
  if (admin) refuse('KONZILO_ADMIN_HOST', admin);

  // Every name the site answers for is one host's alone. The names checked, each by the setting it
  // comes from; a name that is no name has been refused already.
  if (!site && strange.length === 0 && !admin) {
    const owned = new Map([[names.git, 'Forgejo\'s, from KONZILO_ADMIN_HOST'], [names.preview, 'the live preview\'s, from KONZILO_ADMIN_HOST']]);
    const claim = (setting, name, whose) => {
      if (!owned.has(name)) return void owned.set(name, whose);
      refuse(setting, `${name} is ${owned.get(name)} already: each of the site's names leads to one host alone`);
    };
    claim('KONZILO_PUBLIC_HOST', names.site, 'the public host\'s, KONZILO_PUBLIC_HOST');
    const www = `www.${names.site}`;
    if (names.site.startsWith('www.') && names.redirects.includes(`www.${names.site}`)) {
      refuse('KONZILO_REDIRECT_HOSTS', `${www} leads nowhere a visitor types: where the public host is ${names.site}, name the bare domain, KONZILO_REDIRECT_HOSTS=${names.site.slice(4)}, or none, KONZILO_REDIRECT_HOSTS=`);
    } else {
      const twice = names.redirects.find((name, at) => names.redirects.indexOf(name) !== at);
      if (twice) refuse('KONZILO_REDIRECT_HOSTS', `${twice} is named twice`);
      else for (const name of names.redirects) claim('KONZILO_REDIRECT_HOSTS', name, name === names.site ? 'the public host itself' : 'one that leads to the public host, KONZILO_REDIRECT_HOSTS');
    }
    if (owned.has(names.admin)) refuse('KONZILO_ADMIN_HOST', `${names.admin} is ${owned.get(names.admin)}: the editor needs a name of its own, such as cms.example.org, or one on a domain of its own, which is safer`);
  }

  if (!isEmailAddress(text(environment.KONZILO_CERTIFICATE_EMAIL))) {
    refuse('KONZILO_CERTIFICATE_EMAIL', `${text(environment.KONZILO_CERTIFICATE_EMAIL) === '' ? 'an address for the certificates is missing' : `${JSON.stringify(text(environment.KONZILO_CERTIFICATE_EMAIL))} is no e-mail address`}: give the address the CA may write to about them, such as web@example.org`);
  }
  const ca = text(environment.KONZILO_CERTIFICATE_CA);
  if (!URL.canParse(ca) || new URL(ca).protocol !== 'https:' || new URL(ca).hostname === '') {
    refuse('KONZILO_CERTIFICATE_CA', `${ca === '' ? 'the CA is missing' : `${JSON.stringify(ca)} is no https:// address`}: give the address of the CA's ACME directory, Let's Encrypt's https://acme-v02.api.letsencrypt.org/directory unless another is set`);
  }

  const launched = text(environment.KONZILO_LAUNCHED);
  if (launched !== '' && launched !== '1') refuse('KONZILO_LAUNCHED', `${JSON.stringify(launched)} says nothing: set 1 once the site is launched, and leave it empty before`);
  else if (launched === '1' && !site && isLocalName(names.site)) refuse('KONZILO_LAUNCHED', `${names.site} is no public host to launch a site on: a name under localhost never leaves the machine`);

  if (text(environment.KONZILO_FORGEJO_MAIL) !== 'true') {
    refuse('KONZILO_FORGEJO_MAIL', 'a server sends Forgejo\'s mail, by which the first Admin, every colleague and a lost password get in: set KONZILO_FORGEJO_MAIL=true, with the SMTP server it sends through');
  } else if (text(environment.KONZILO_FORGEJO_SMTP_ADDR) === '') {
    refuse('KONZILO_FORGEJO_SMTP_ADDR', 'Forgejo\'s mail goes through no SMTP server: give its name, such as smtp.example.com, with its port, protocol, user and password as the server needs');
  }
  if (within.includes('KONZILO_FORGEJO_SMTP_PASSWORD_FILE')) {
    refuse('KONZILO_FORGEJO_SMTP_PASSWORD_FILE', `the file lies within the site's folder: keep it with the server's own secrets, outside the site repository, such as /srv/konzilo/secrets/forgejo-smtp-password, ${READ_THERE}`);
  }

  // The first Admin, as the Users page would add them.
  const { problems = {} } = checkColleague({
    ...Object.fromEntries(Object.entries(FIRST_ADMIN_SETTINGS).map(([field, setting]) => [field, environment[setting]])),
    role: 'admin',
  });
  const username = text(environment[FIRST_ADMIN_SETTINGS.login]);
  if (problems.login) refuse(FIRST_ADMIN_SETTINGS.login, `${problems.login === 'missing' ? 'the first Admin\'s username is missing' : `${JSON.stringify(username)} is no username`}: letters, digits and single dots, dashes or underscores between them, at most 40`);
  else if (isCoreAccount(username)) refuse(FIRST_ADMIN_SETTINGS.login, `${username} is an account Konzilo makes itself: give the person's own username`);
  if (problems.name) refuse(FIRST_ADMIN_SETTINGS.name, problems.name === 'missing' ? 'the first Admin\'s full name is missing' : 'the first Admin\'s full name is longer than 100 characters, or holds a control character');
  if (problems.email) refuse(FIRST_ADMIN_SETTINGS.email, `${problems.email === 'missing' ? 'the first Admin\'s e-mail address is missing' : `${JSON.stringify(text(environment[FIRST_ADMIN_SETTINGS.email]))} is no e-mail address`}: Forgejo mails the link to choose a password there`);

  if (text(environment.KONZILO_PORT_MAIL) !== '') {
    refuse('KONZILO_PORT_MAIL', 'a server runs no local mailbox: set KONZILO_PORT_MAIL= and COMPOSE_PROFILES= in server.env, and name the SMTP server Forgejo sends its mail through');
  }
  // The server's own secrets, outside the site repository, whose folder every program that reads
  // the site's folder reads, a data source's module among them, and whose `local-secrets/` holds a
  // local copy's known passwords, which Compose takes where none is set (ADR 0087), by the site's
  // folder's path, which Konzilo's command names (ADR 0011).
  const secrets = text(environment.KONZILO_SECRETS);
  const local = secrets === '' || secrets === './local-secrets' || (secrets.endsWith('/local-secrets') && within.includes('KONZILO_SECRETS'));
  const notSet = local ? 'the folder of the server\'s own secrets is not set, and the site repository\'s local-secrets/ holds a local copy\'s known passwords' : null;
  if (notSet || !secrets.startsWith('/') || within.includes('KONZILO_SECRETS')) {
    const wrong = notSet ?? (secrets.startsWith('/') ? 'the folder lies within the site\'s folder' : `${JSON.stringify(secrets)} is no absolute path`);
    refuse('KONZILO_SECRETS', `${wrong}: give the folder of the server's own secrets, outside the site repository, by its absolute path, such as /srv/konzilo/secrets, ${READ_THERE}`);
  }
  // A backup destination without the backup's key, one it cannot write, or one whose level it does
  // not know, refused before the server starts rather than found at the first backup's time
  // (ADR 0099). No destination at all is no refusal, but a warning at every start.
  for (const { setting, says } of backupRefusals(environment, { readAccess })) refuse(setting, says);
  for (const setting of BACKUP_SECRET_FILES.filter((one) => within.includes(one))) {
    refuse(setting, `the file lies within the site's folder: keep it with the server's own secrets, outside the site repository, such as /srv/konzilo/secrets/${setting.slice('KONZILO_'.length, -'_FILE'.length).toLowerCase().replaceAll('_', '-')}, ${READ_THERE}`);
  }

  const order = (setting) => SERVER_SETTINGS.indexOf(setting);
  return refusals.sort((one, other) => order(one.setting) - order(other.setting));
}
