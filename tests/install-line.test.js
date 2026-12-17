// The line that installs a site on a server (compose/konzilo-install.sh, ADR 0002): its flags, one
// for each question, and the server.env they give; a run with no terminal refused, naming each flag
// that is missing; the backup's level, the smallest where no flag names one, and asked among the
// three and one's own times and counts where it may ask; and what it holds that the repository holds
// too. The line's work on a server is proved by the server test (server/site.test.js).

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const core = fileURLToPath(new URL('../', import.meta.url));
const LINE = join(core, 'compose/konzilo-install.sh');

// Runs `commands` in bash with the line's functions, given `args` as its flags, `input` on its
// standard input, and asking where `ask` says so: { status, out, err }.
function line(args, commands, { input = '', ask = false } = {}) {
  const done = spawnSync('bash', ['-c', `source "$0"; read_flags "$@"; ${commands}`, LINE, ...args], {
    input,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, KONZILO_INSTALL_SOURCED: '1', ...(ask ? { KONZILO_INSTALL_ASK: '1' } : {}) },
  });
  return { status: done.status, out: done.stdout, err: done.stderr };
}

const FLAGS = [
  '--repository', 'git@github.com:acme/site.git',
  '--public-host', 'example.org',
  '--admin-host', 'cms.example.org',
  '--certificate-email', 'web@example.org',
  '--smtp', 'smtp.example.net:587',
  '--mail-from', 'konzilo@example.org',
  '--first-admin-username', 'anna',
  '--first-admin-name', 'Anna Andersson',
  '--first-admin-email', 'anna@example.org',
  '--backup', 's3:s3.eu-central-1.amazonaws.com/acme-backups/site',
];

const settings = (text) => Object.fromEntries(text.split('\n').filter((one) => /^[A-Z]/.test(one)).map((one) => [one.slice(0, one.indexOf('=')), one.slice(one.indexOf('=') + 1)]));

test('writes server.env from the flags alone, with no terminal', () => {
  const { status, out, err } = line(FLAGS, 'gather; settings_text');
  assert.equal(status, 0, err);
  assert.deepEqual(settings(out), {
    COMPOSE_FILE: 'compose.yaml:vendor/konzilo/compose/server.yaml',
    COMPOSE_PROFILES: '',
    KONZILO_PORT_MAIL: '',
    KONZILO_SECRETS: '/srv/konzilo/secrets',
    KONZILO_PUBLIC_HOST: 'example.org',
    KONZILO_ADMIN_HOST: 'cms.example.org',
    KONZILO_CERTIFICATE_EMAIL: 'web@example.org',
    KONZILO_FORGEJO_MAIL: 'true',
    KONZILO_FORGEJO_MAIL_FROM: 'konzilo@example.org',
    KONZILO_FORGEJO_SMTP_ADDR: 'smtp.example.net',
    KONZILO_FORGEJO_SMTP_PORT: '587',
    KONZILO_FIRST_ADMIN_USERNAME: 'anna',
    KONZILO_FIRST_ADMIN_NAME: 'Anna Andersson',
    KONZILO_FIRST_ADMIN_EMAIL: 'anna@example.org',
    KONZILO_BACKUP_1: 's3:s3.eu-central-1.amazonaws.com/acme-backups/site',
    KONZILO_BACKUP_1_LEVEL: 'basic',
    KONZILO_BACKUP_KEY_FILE: '/srv/konzilo/secrets/backup-key',
  });
});

test('names each setting a flag gives that is not asked for by default, and any other setting', () => {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-install-'));
  try {
    for (const file of ['password', 'access', 'ssh-key', 'known-hosts', 'roots.pem']) writeFileSync(join(folder, file), 'x\n');
    const { status, out, err } = line([...FLAGS.slice(0, -2), '--backup', 'sftp:backup@backup.example.net:/srv/backups/site', '--backup-level', 'extended',
      '--smtp-user', 'konzilo@example.org', '--smtp-password-file', join(folder, 'password'), '--smtp-protocol', 'smtp+starttls',
      '--backup-ssh-key', join(folder, 'ssh-key'), '--backup-known-hosts', join(folder, 'known-hosts'),
      '--certificate-ca=https://acme-staging-v02.api.letsencrypt.org/directory', '--certificate-roots', join(folder, 'roots.pem'),
      '--setting', 'KONZILO_REDIRECT_HOSTS=', '--setting', 'KONZILO_SHARE_LINKS=personal', '--setting', 'COMPOSE_FILE=compose.yaml:vendor/konzilo/compose/server.yaml:more.yaml'], 'gather; settings_text');
    assert.equal(status, 0, err);
    assert.equal(out.match(/^COMPOSE_FILE=/gm).length, 1, 'a setting given takes the place of the line the answers give');
    const given = settings(out);
    assert.equal(given.COMPOSE_FILE, 'compose.yaml:vendor/konzilo/compose/server.yaml:more.yaml');
    assert.deepEqual([given.KONZILO_FORGEJO_SMTP_USER, given.KONZILO_FORGEJO_SMTP_PASSWORD_FILE, given.KONZILO_FORGEJO_MAIL_PROTOCOL], ['konzilo@example.org', '/srv/konzilo/secrets/forgejo-smtp-password', 'smtp+starttls']);
    assert.deepEqual([given.KONZILO_BACKUP_1, given.KONZILO_BACKUP_1_LEVEL, given.KONZILO_BACKUP_SSH_KEY_FILE, given.KONZILO_BACKUP_KNOWN_HOSTS_FILE], ['sftp:backup@backup.example.net:/srv/backups/site', 'extended', '/srv/konzilo/secrets/backup-ssh-key', '/srv/konzilo/secrets/backup-known-hosts']);
    assert.equal(given.KONZILO_BACKUP_1_ACCESS_FILE, undefined);
    assert.deepEqual([given.KONZILO_CERTIFICATE_CA, given.KONZILO_CERTIFICATE_ROOTS_FILE], ['https://acme-staging-v02.api.letsencrypt.org/directory', '/srv/konzilo/certificate-roots.pem']);
    assert.deepEqual([given.KONZILO_REDIRECT_HOSTS, given.KONZILO_SHARE_LINKS], ['', 'personal']);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('gives the smallest level where no flag names one, each of the three where one does, and none with no destination', () => {
  const level = (args) => settings(line(args, 'gather; settings_text').out).KONZILO_BACKUP_1_LEVEL;
  assert.equal(level(FLAGS), 'basic');
  for (const one of ['basic', 'standard', 'extended']) assert.equal(level([...FLAGS, '--backup-level', one]), one);
  const none = settings(line([...FLAGS.slice(0, -2), '--backup', 'none'], 'gather; settings_text').out);
  assert.deepEqual(Object.keys(none).filter((key) => key.startsWith('KONZILO_BACKUP')), []);
});

test('takes no level of one\'s own as a flag, and says where it is set', () => {
  const custom = line([...FLAGS, '--backup-level', 'custom'], 'gather');
  assert.equal(custom.status, 2);
  assert.match(custom.err, /--backup-level takes basic, standard or extended; one's own times and counts are set in server\.env afterwards, as KONZILO_BACKUP_TIMES and KONZILO_BACKUP_KEEP/);
  assert.match(line([...FLAGS, '--backup-level', 'hourly'], 'gather').err, /--backup-level takes basic, standard or extended, not hourly/);
});

test('refuses a run with no terminal that lacks an answer, naming each missing flag, before it changes anything', () => {
  const { status, err } = line(['--repository', 'git@github.com:acme/site.git', '--public-host', 'example.org'], 'gather; echo went on');
  assert.equal(status, 2);
  assert.equal(err.trim(), 'konzilo-install: with no terminal, every answer is a flag, and these are missing: --admin-host --certificate-email --smtp --mail-from --first-admin-username --first-admin-name --first-admin-email --backup');
});

test('refuses an answer the site would refuse, naming its flag', () => {
  const refused = (args) => line(args, 'gather').err.trim();
  const without = (flag) => FLAGS.filter((one, at) => one !== flag && FLAGS[at - 1] !== flag);
  assert.match(refused([...without('--public-host'), '--public-host', 'Example Org']), /--public-host is a name, such as example\.org, not Example Org$/);
  assert.match(refused([...without('--admin-host'), '--admin-host', 'example.org']), /--admin-host is another name than the public host's$/);
  assert.match(refused([...without('--first-admin-email'), '--first-admin-email', 'anna']), /--first-admin-email is an e-mail address, not anna$/);
  assert.match(refused([...without('--backup'), '--backup', 'ftp://backup.example.net/site']), /--backup is a restic repository/);
  assert.match(refused([...FLAGS, '--backup-key', '/no/such/key']), /--backup-key names a file that is not there: \/no\/such\/key$/);
  assert.match(refused([...FLAGS, '--colour']), /unknown option '--colour'/);
  assert.match(refused([...FLAGS, '--setting', 'lower=case']), /--setting takes KEY=value: lower=case$/);
});

test('asked, offers the three levels and one\'s own times and counts', () => {
  const answers = (level, ...more) => [
    'git@github.com:acme/site.git', 'example.org', '', 'web@example.org', 'smtp.example.net:587', '', '', 'anna', 'Anna Andersson', 'anna@example.org',
    'sftp:backup@backup.example.net:/srv/backups/site', level, ...more, '',
  ].join('\n');
  const asked = line([], 'gather; settings_text', { ask: true, input: answers('4', '02:30 *:15', 'hourly=24 daily=7') });
  assert.equal(asked.status, 0, asked.err);
  assert.match(asked.err, /1 {2}basic {6}each night at 03:00, keeping 7 daily\n {2}2 {2}standard {3}each night at 03:00, keeping 14 daily and 4 weekly\n {2}3 {2}extended {3}each hour on the hour, keeping 48 hourly, 30 daily, 8 weekly and 6 monthly\n {2}4 {2}custom {5}your own times and counts/);
  const given = settings(asked.out);
  assert.deepEqual([given.KONZILO_ADMIN_HOST, given.KONZILO_FORGEJO_MAIL_FROM], ['cms.example.org', 'konzilo@example.org']);
  assert.deepEqual([given.KONZILO_BACKUP_1_LEVEL, given.KONZILO_BACKUP_TIMES, given.KONZILO_BACKUP_KEEP], ['custom', '02:30 *:15', 'hourly=24 daily=7']);
  assert.equal(settings(line([], 'gather; settings_text', { ask: true, input: answers('') }).out).KONZILO_BACKUP_1_LEVEL, 'basic');
  assert.equal(settings(line([], 'gather; settings_text', { ask: true, input: answers('3') }).out).KONZILO_BACKUP_1_LEVEL, 'extended');
  // A time or a count it cannot take is asked again.
  const again = line([], 'gather; settings_text', { ask: true, input: answers('custom', '25:00', '03:00', 'daily=0', 'daily=7') });
  assert.deepEqual([settings(again.out).KONZILO_BACKUP_TIMES, settings(again.out).KONZILO_BACKUP_KEEP], ['03:00', 'daily=7']);
  assert.match(again.err, /each time is HH:MM or \*:MM/);
});

test('says the server\'s addresses for the DNS records, of IPv4 alone where it has no IPv6', () => {
  const route = 'ip() { if [ "$1" = -4 ]; then echo "192.0.2.1 via 172.31.1.1 dev eth0 src 198.51.100.7 uid 0"; else echo "RTNETLINK answers: Network is unreachable" >&2; return 2; fi; }';
  const { status, out, err } = line([], `${route}; addresses; echo went on`);
  assert.equal(status, 0, err);
  assert.equal(out, 'A 198.51.100.7\nwent on\n');
});

test('takes a package held at its version as installed, which a second run leaves alone', () => {
  const query = (status) => `dpkg-query() { printf '%s' '${status}'; }`;
  assert.equal(line([], `${query('hold ok installed 5:29.10.2-1~ubuntu.26.04~resolute')}; installed docker-ce 5:29.10.2-1~ubuntu.26.04~resolute && echo yes`).out, 'yes\n');
  assert.equal(line([], `${query('install ok installed 2.4.3-1')}; installed containerd.io && echo yes`).out, 'yes\n');
  assert.equal(line([], `${query('deinstall ok config-files 2.4.3-1')}; installed containerd.io || echo no`).out, 'no\n');
});

// A restore that fails leaves the site stopped, and where the purges made since the backup could
// not all be made again, half made, holding what they took (ADR 0099): the line starts no site a
// restore it began did not finish, and a run with --restore restores it again over what it left.
test('restores the site where --restore asks and the project holds nothing, and starts none a restore it began left unfinished', () => {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-install-restore-'));
  const mark = join(folder, 'restore-unfinished');
  // Docker, which knows the project's Forgejo volume where `HELD` is set, and the command, which
  // fails where `FAILS` is.
  const stubs = `restore_mark=${mark}; cd() { :; }; sed() { echo site; }; docker() { [ -n "\${HELD:-}" ]; }; as_owner() { echo "ran $*"; [ -z "\${FAILS:-}" ]; }`;
  const restoring = (args, before = '') => line(args, `${stubs}; ${before} restore_site; echo "changed=$changed"; [ -f ${mark} ] && echo marked || true`);
  try {
    assert.equal(restoring([]).out, 'changed=0\n');
    assert.equal(restoring(['--restore'], 'HELD=1;').out, 'changed=0\n', 'a project that holds data is left as it is');
    const failed = restoring(['--restore'], 'FAILS=1;');
    assert.equal(failed.status, 1);
    assert.equal(failed.out, 'ran /usr/local/bin/konzilo restore\n');
    assert.match(failed.err, /the restore failed, as said above, so the site is not started; once that is put right, run the line again with --restore\n$/);
    // Forgejo's volume is there now, which the restore made.
    const without = restoring([], 'HELD=1;');
    assert.equal(without.status, 1);
    assert.equal(without.out, '');
    assert.match(without.err, /a restore begun here did not finish, so the site is not started/);
    assert.equal(restoring(['--restore'], 'HELD=1;').out, 'ran /usr/local/bin/konzilo restore --replace\nchanged=1\n');
    assert.equal(restoring(['--restore']).out, 'ran /usr/local/bin/konzilo restore\nchanged=1\n');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('holds the core\'s maintainers\' public key, as compose/ does, and reads its pins of Docker from the release the site pins', () => {
  const { out } = line([], 'printf "%s\\n" "$IMAGE_SIGNING_KEY"');
  assert.equal(out, readFileSync(join(core, 'compose/image-signing-key.pub'), 'utf8'));
  const text = readFileSync(LINE, 'utf8');
  const versions = readFileSync(join(core, 'versions.env'), 'utf8');
  for (const [, pin] of text.matchAll(/\$\(pin ([A-Z_]+)\)/g)) assert.match(versions, new RegExp(`^${pin}=`, 'm'), pin);
  assert.match(text, /\$\(pin DOCKER\)/);
  assert.equal(spawnSync('bash', ['-n', LINE]).status, 0);
});
