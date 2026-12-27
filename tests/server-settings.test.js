// A server's settings (ADR 0002): what `server.env` names, as Compose hands it to the checker that
// runs before anything else of the server starts. A server it refuses does not start, and each
// refusal names its setting, so that whoever runs it knows what to change.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { serverNames, serverSettingsRefusals, settingsWithin } from '../src/server-settings.js';

// A server whose every setting is in order, as Compose hands them on: its redirect name by the
// default, `www.` and the public host, and Forgejo's mail through an SMTP server of its own.
const IN_ORDER = Object.freeze({
  KONZILO_PUBLIC_HOST: 'example.org',
  KONZILO_REDIRECT_HOSTS: 'www.example.org',
  KONZILO_ADMIN_HOST: 'cms.example.org',
  KONZILO_CERTIFICATE_EMAIL: 'web@example.org',
  KONZILO_CERTIFICATE_CA: 'https://acme-v02.api.letsencrypt.org/directory',
  KONZILO_LAUNCHED: '',
  KONZILO_FORGEJO_MAIL: 'true',
  KONZILO_FORGEJO_SMTP_ADDR: 'smtp.example.net',
  KONZILO_FIRST_ADMIN_USERNAME: 'anna',
  KONZILO_FIRST_ADMIN_NAME: 'Anna Andersson',
  KONZILO_FIRST_ADMIN_EMAIL: 'anna@example.org',
  KONZILO_PORT_MAIL: '',
  KONZILO_SECRETS: '/srv/konzilo/secrets',
});

const refused = (changed) => serverSettingsRefusals({ ...IN_ORDER, ...changed });
const settingsOf = (changed) => refused(changed).map(({ setting }) => setting);

test('takes a server whose settings are in order', () => {
  assert.deepEqual(serverSettingsRefusals(IN_ORDER), []);
  assert.deepEqual(refused({ KONZILO_LAUNCHED: '1' }), []);
  assert.deepEqual(refused({ KONZILO_REDIRECT_HOSTS: '' }), [], 'a server whose public host no other name leads to');
  assert.deepEqual(refused({ KONZILO_PUBLIC_HOST: 'www.example.org', KONZILO_REDIRECT_HOSTS: 'example.org' }), [], 'www the public host, the bare domain leading to it');
  assert.deepEqual(refused({ KONZILO_REDIRECT_HOSTS: 'www.example.org example.com www.example.com' }), [], 'several names leading to it');
  assert.deepEqual(refused({ KONZILO_ADMIN_HOST: 'example-cms.net' }), [], 'the editor on a domain of its own');
  assert.deepEqual(refused({ KONZILO_CERTIFICATE_CA: 'https://acme-staging-v02.api.letsencrypt.org/directory' }), []);
});

test('refuses a server without Forgejo\'s mail, since every way in is by mail', () => {
  assert.deepEqual(settingsOf({ KONZILO_FORGEJO_MAIL: 'false' }), ['KONZILO_FORGEJO_MAIL']);
  assert.deepEqual(settingsOf({ KONZILO_FORGEJO_MAIL: '' }), ['KONZILO_FORGEJO_MAIL']);
  assert.deepEqual(settingsOf({ KONZILO_FORGEJO_SMTP_ADDR: '' }), ['KONZILO_FORGEJO_SMTP_ADDR']);
  const [{ says }] = refused({ KONZILO_FORGEJO_MAIL: 'false' });
  assert.match(says, /mail/);
});

test('refuses a host that is no name, naming the setting it is in', () => {
  for (const [setting, value] of [
    ['KONZILO_PUBLIC_HOST', ''],
    ['KONZILO_PUBLIC_HOST', 'https://example.org'],
    ['KONZILO_PUBLIC_HOST', 'example.org/'],
    ['KONZILO_PUBLIC_HOST', 'example.org:443'],
    ['KONZILO_PUBLIC_HOST', '192.0.2.10'],
    ['KONZILO_PUBLIC_HOST', '[2001:db8::1]'],
    ['KONZILO_PUBLIC_HOST', 'Example.org'],
    ['KONZILO_PUBLIC_HOST', '-example.org'],
    ['KONZILO_PUBLIC_HOST', 'exa_mple.org'],
    ['KONZILO_PUBLIC_HOST', `${'a'.repeat(64)}.org`],
    ['KONZILO_PUBLIC_HOST', 'example..org'],
    ['KONZILO_PUBLIC_HOST', '*.example.org'],
    ['KONZILO_ADMIN_HOST', ''],
    ['KONZILO_ADMIN_HOST', 'cms example.org'],
    ['KONZILO_REDIRECT_HOSTS', 'www.example.org http://example.com'],
  ]) {
    assert.deepEqual(settingsOf({ [setting]: value }), [setting], `${setting}=${value}`);
  }
  const [{ says }] = refused({ KONZILO_PUBLIC_HOST: 'https://example.org' });
  assert.match(says, /https:\/\/example\.org/, 'says what it was given');
});

test('refuses an admin host that is the public host\'s name, or any two of the site\'s names that are one', () => {
  assert.deepEqual(settingsOf({ KONZILO_ADMIN_HOST: 'example.org' }), ['KONZILO_ADMIN_HOST']);
  assert.deepEqual(settingsOf({ KONZILO_ADMIN_HOST: 'www.example.org' }), ['KONZILO_ADMIN_HOST'], 'a name that leads to the public host');
  assert.deepEqual(settingsOf({ KONZILO_REDIRECT_HOSTS: 'example.org' }), ['KONZILO_REDIRECT_HOSTS'], 'the public host leading to itself');
  assert.deepEqual(settingsOf({ KONZILO_REDIRECT_HOSTS: 'git.cms.example.org' }), ['KONZILO_REDIRECT_HOSTS'], 'Forgejo\'s name');
  assert.deepEqual(settingsOf({ KONZILO_PUBLIC_HOST: 'preview.cms.example.org', KONZILO_REDIRECT_HOSTS: '' }), ['KONZILO_PUBLIC_HOST'], 'the live preview\'s name');
  assert.deepEqual(settingsOf({ KONZILO_REDIRECT_HOSTS: 'www.example.org www.example.org' }), ['KONZILO_REDIRECT_HOSTS'], 'a name twice');
  // The case of a public host at www left with the default, which would lead www.www. to it.
  const [www] = refused({ KONZILO_PUBLIC_HOST: 'www.example.org', KONZILO_REDIRECT_HOSTS: 'www.www.example.org' });
  assert.equal(www.setting, 'KONZILO_REDIRECT_HOSTS');
  assert.match(www.says, /KONZILO_REDIRECT_HOSTS=example\.org/);
});

test('refuses a CA that is no https:// address', () => {
  for (const value of ['', 'http://acme.example.org/directory', 'acme-v02.api.letsencrypt.org/directory', 'letsencrypt', 'https://']) {
    assert.deepEqual(settingsOf({ KONZILO_CERTIFICATE_CA: value }), ['KONZILO_CERTIFICATE_CA'], value);
  }
});

test('refuses a server without an address for its certificates', () => {
  assert.deepEqual(settingsOf({ KONZILO_CERTIFICATE_EMAIL: '' }), ['KONZILO_CERTIFICATE_EMAIL']);
  assert.deepEqual(settingsOf({ KONZILO_CERTIFICATE_EMAIL: 'web' }), ['KONZILO_CERTIFICATE_EMAIL']);
});

test('refuses a launched site on a public host under localhost, and a launch that is no 1', () => {
  for (const host of ['localhost', 'acme.localhost']) {
    assert.deepEqual(settingsOf({ KONZILO_PUBLIC_HOST: host, KONZILO_REDIRECT_HOSTS: '', KONZILO_ADMIN_HOST: 'cms.acme.localhost', KONZILO_LAUNCHED: '1' }), ['KONZILO_LAUNCHED'], host);
    assert.deepEqual(settingsOf({ KONZILO_PUBLIC_HOST: host, KONZILO_REDIRECT_HOSTS: '', KONZILO_ADMIN_HOST: 'cms.acme.localhost' }), [], `${host} before its launch`);
  }
  assert.deepEqual(settingsOf({ KONZILO_LAUNCHED: 'true' }), ['KONZILO_LAUNCHED']);
  assert.deepEqual(settingsOf({ KONZILO_LAUNCHED: '0' }), ['KONZILO_LAUNCHED']);
});

test('refuses a server without its first Admin, as the Users page refuses a colleague', () => {
  assert.deepEqual(settingsOf({ KONZILO_FIRST_ADMIN_USERNAME: '' }), ['KONZILO_FIRST_ADMIN_USERNAME']);
  assert.deepEqual(settingsOf({ KONZILO_FIRST_ADMIN_USERNAME: 'anna andersson' }), ['KONZILO_FIRST_ADMIN_USERNAME']);
  assert.deepEqual(settingsOf({ KONZILO_FIRST_ADMIN_NAME: '' }), ['KONZILO_FIRST_ADMIN_NAME']);
  assert.deepEqual(settingsOf({ KONZILO_FIRST_ADMIN_EMAIL: 'anna' }), ['KONZILO_FIRST_ADMIN_EMAIL']);
  assert.deepEqual(settingsOf({ KONZILO_FIRST_ADMIN_USERNAME: 'konzilo' }), ['KONZILO_FIRST_ADMIN_USERNAME'], 'an account Konzilo makes itself');
});

test('refuses a local copy\'s mailbox on a server, which runs none', () => {
  assert.deepEqual(settingsOf({ KONZILO_PORT_MAIL: '20005' }), ['KONZILO_PORT_MAIL']);
});

// Every program that reads the site's folder reads what lies there, a data source's module among
// them, and the site repository's `local-secrets/` holds a local copy's known passwords (ADR 0087).
test('refuses a server whose secrets are not outside the site repository, by an absolute path', () => {
  for (const value of ['./local-secrets', '', 'secrets', '../secrets', '~/secrets']) {
    assert.deepEqual(settingsOf({ KONZILO_SECRETS: value }), ['KONZILO_SECRETS'], JSON.stringify(value));
  }
  const [{ says }] = refused({ KONZILO_SECRETS: './local-secrets' });
  assert.match(says, /local-secrets\/ holds a local copy's known passwords/);
  assert.match(says, /outside the site repository, by its absolute path, such as \/srv\/konzilo\/secrets/);
  assert.deepEqual(refused({ KONZILO_SECRETS: '/home/site/secrets' }), []);
});

// Where the server's secrets, or the file of Forgejo's SMTP password, lie within the site's folder,
// as the checker finds them among what it is given mounted (settingsWithin()), by an absolute path
// or not.
test('refuses a server whose secrets, or Forgejo\'s SMTP password, lie within the site\'s folder', () => {
  const within = (settings, changed = {}) => serverSettingsRefusals({ ...IN_ORDER, KONZILO_FORGEJO_SMTP_PASSWORD_FILE: '/srv/site/smtp-password', ...changed }, { within: settings });
  assert.deepEqual(within(['KONZILO_SECRETS']).map(({ setting }) => setting), ['KONZILO_SECRETS']);
  assert.match(within(['KONZILO_SECRETS'])[0].says, /lies within the site's folder/);
  assert.match(within(['KONZILO_SECRETS'])[0].says, /outside the site repository, by its absolute path, such as \/srv\/konzilo\/secrets/);
  assert.deepEqual(within(['KONZILO_FORGEJO_SMTP_PASSWORD_FILE']).map(({ setting }) => setting), ['KONZILO_FORGEJO_SMTP_PASSWORD_FILE']);
  assert.match(within(['KONZILO_FORGEJO_SMTP_PASSWORD_FILE'])[0].says, /lies within the site's folder/);
  assert.deepEqual(within(['KONZILO_SECRETS'], { KONZILO_SECRETS: './local-secrets' }).length, 1, 'one refusal of a setting');
  // Compose's own default, where server.env names none: the site's local-secrets/, by its path.
  assert.match(within(['KONZILO_SECRETS'], { KONZILO_SECRETS: '/srv/konzilo/site/local-secrets' })[0].says, /^the folder of the server's own secrets is not set, and the site repository's local-secrets\/ holds a local copy's known passwords: /);
  assert.deepEqual(within([]), []);
});

// What the checker is given mounted: the site's folder, and the server's secrets and the file of
// Forgejo's SMTP password, each by a path of its own, which say nothing of where they lie, so that
// each is found by its device and inode, whatever path or link leads there.
test('finds the settings whose folder or file lies within the site\'s folder, by device and inode', () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-within-${process.pid}-`));
  try {
    const site = join(folder, 'site');
    mkdirSync(join(site, 'kept', 'secrets'), { recursive: true });
    writeFileSync(join(site, 'kept', 'smtp-password'), 'secret\n');
    mkdirSync(join(folder, 'secrets'));
    writeFileSync(join(folder, 'smtp-password'), 'secret\n');
    // A link in the site's folder to what lies outside leads nowhere in a container.
    symlinkSync(join(folder, 'secrets'), join(site, 'secrets'));
    assert.deepEqual(settingsWithin(site, { KONZILO_SECRETS: join(folder, 'secrets'), KONZILO_FORGEJO_SMTP_PASSWORD_FILE: join(folder, 'smtp-password') }), []);
    assert.deepEqual(settingsWithin(site, { KONZILO_SECRETS: join(site, 'kept', 'secrets'), KONZILO_FORGEJO_SMTP_PASSWORD_FILE: join(site, 'kept', 'smtp-password') }).sort(), ['KONZILO_FORGEJO_SMTP_PASSWORD_FILE', 'KONZILO_SECRETS']);
    assert.deepEqual(settingsWithin(site, { KONZILO_SECRETS: site }), ['KONZILO_SECRETS'], 'the site\'s folder itself');
    linkSync(join(folder, 'smtp-password'), join(site, 'kept', 'linked'));
    assert.deepEqual(settingsWithin(site, { KONZILO_FORGEJO_SMTP_PASSWORD_FILE: join(folder, 'smtp-password') }), ['KONZILO_FORGEJO_SMTP_PASSWORD_FILE'], 'a hard link within it');
    assert.deepEqual(settingsWithin(site, { KONZILO_SECRETS: join(folder, 'missing'), KONZILO_FORGEJO_SMTP_PASSWORD_FILE: null }), [], 'nothing where nothing is mounted');
    assert.deepEqual(settingsWithin(join(folder, 'no-site'), { KONZILO_SECRETS: join(folder, 'secrets') }), []);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('says every refusal at once, in the order of the settings', () => {
  assert.deepEqual(settingsOf({ KONZILO_PUBLIC_HOST: '', KONZILO_REDIRECT_HOSTS: '', KONZILO_FORGEJO_MAIL: 'false', KONZILO_CERTIFICATE_CA: 'http://x' }), ['KONZILO_PUBLIC_HOST', 'KONZILO_CERTIFICATE_CA', 'KONZILO_FORGEJO_MAIL']);
});

test('gives the site\'s names: the public host, those that lead to it, and the admin host\'s three', () => {
  assert.deepEqual(serverNames(IN_ORDER), {
    site: 'example.org',
    redirects: ['www.example.org'],
    admin: 'cms.example.org',
    git: 'git.cms.example.org',
    preview: 'preview.cms.example.org',
  });
  assert.deepEqual(serverNames({ ...IN_ORDER, KONZILO_REDIRECT_HOSTS: '  ' }).redirects, []);
});

// The program the server overlay runs first, which says each refusal on a line of its own,
// starting with the setting, and stops the start.
test('the checker\'s program says each refusal, naming the setting, and fails', () => {
  const program = fileURLToPath(new URL('../bin/konzilo-server-settings.js', import.meta.url));
  const run = (environment) => spawnSync(process.execPath, [program], { env: { PATH: process.env.PATH, ...environment }, encoding: 'utf8' });
  const good = run(IN_ORDER);
  assert.equal(good.status, 0, good.stderr);
  const bad = run({ ...IN_ORDER, KONZILO_ADMIN_HOST: 'example.org', KONZILO_FORGEJO_MAIL: 'false' });
  assert.equal(bad.status, 1);
  const lines = bad.stderr.trim().split('\n');
  assert.equal(lines.length, 3, bad.stderr);
  assert.match(lines[0], /does not start/);
  assert.match(lines[1], /^KONZILO_ADMIN_HOST: /);
  assert.match(lines[2], /^KONZILO_FORGEJO_MAIL: /);
});

test('refuses a backup destination without the backup\'s key, and a level it does not know, naming the setting, and takes a server with none', () => {
  assert.deepEqual(refused({ KONZILO_BACKUP_1: '' }), [], 'no destination, of which the backup warns');
  assert.deepEqual(settingsOf({ KONZILO_BACKUP_1: 's3:s3.example.com/acme' }), ['KONZILO_BACKUP_KEY_FILE']);
  assert.deepEqual(settingsOf({ KONZILO_BACKUP_1: 's3:s3.example.com/acme', KONZILO_BACKUP_KEY_FILE: 'set', KONZILO_BACKUP_1_LEVEL: 'hourly' }), ['KONZILO_BACKUP_1_LEVEL']);
  assert.deepEqual(settingsOf({ KONZILO_BACKUP_1: 's3:s3.example.com/acme', KONZILO_BACKUP_KEY_FILE: 'set', KONZILO_BACKUP_1_LEVEL: 'standard' }), []);
  assert.deepEqual(settingsOf({ KONZILO_PORT_MAIL: '8025', KONZILO_BACKUP_1: 's3:s3.example.com/acme' }), ['KONZILO_PORT_MAIL', 'KONZILO_BACKUP_KEY_FILE'], 'in the order of the settings');
});

// The backup's own secrets (ADR 0099), as the checker is given them mounted: a key, a destination's
// access or the SSH key within the site's folder is refused as the server's secrets are there.
test('refuses a backup key, a destination\'s access file or the backup\'s SSH key within the site\'s folder, naming the setting', () => {
  const backup = { KONZILO_BACKUP_1: 'sftp:b@example.org:/a', KONZILO_BACKUP_KEY_FILE: '/backup/key', KONZILO_BACKUP_1_ACCESS_FILE: '/backup/1-access', KONZILO_BACKUP_SSH_KEY_FILE: '/backup/ssh-key', KONZILO_BACKUP_KNOWN_HOSTS_FILE: 'given' };
  const refusals = serverSettingsRefusals({ ...IN_ORDER, ...backup }, { within: ['KONZILO_BACKUP_KEY_FILE', 'KONZILO_BACKUP_1_ACCESS_FILE', 'KONZILO_BACKUP_SSH_KEY_FILE'], readAccess: () => '' });
  assert.deepEqual(refusals.map(({ setting }) => setting), ['KONZILO_BACKUP_1_ACCESS_FILE', 'KONZILO_BACKUP_KEY_FILE', 'KONZILO_BACKUP_SSH_KEY_FILE']);
  for (const { says } of refusals) assert.match(says, /lies within the site's folder: keep it with the server's own secrets, outside the site repository/);
  assert.deepEqual(serverSettingsRefusals({ ...IN_ORDER, ...backup }, { readAccess: () => '' }), []);
});

// rclone's FTP without TLS, however the destination and its access file set it (ADR 0099), refused
// before the server starts, naming the setting that sets it.
test('refuses a destination of FTP without TLS, from its access file or from the destination itself', () => {
  const ftp = { KONZILO_BACKUP_KEY_FILE: '/backup/key', KONZILO_BACKUP_1_ACCESS_FILE: '/backup/1-access' };
  const access = (text) => (path) => (path === '/backup/1-access' ? text : assert.fail(path));
  assert.deepEqual(serverSettingsRefusals({ ...IN_ORDER, ...ftp, KONZILO_BACKUP_1: 'rclone:files:site' }, { readAccess: access('RCLONE_CONFIG_FILES_TYPE=ftp\n') }).map(({ setting }) => setting), ['KONZILO_BACKUP_1_ACCESS_FILE']);
  assert.deepEqual(serverSettingsRefusals({ ...IN_ORDER, ...ftp, KONZILO_BACKUP_1: 'rclone::ftp,host=ftp.example.org:site' }, { readAccess: access('') }).map(({ setting }) => setting), ['KONZILO_BACKUP_1']);
  assert.deepEqual(serverSettingsRefusals({ ...IN_ORDER, ...ftp, KONZILO_BACKUP_1: 'rclone:files:site' }, { readAccess: access('RCLONE_CONFIG_FILES_TYPE=ftp\nRCLONE_CONFIG_FILES_EXPLICIT_TLS=true\n') }), []);
});
