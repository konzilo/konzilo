// The line that installs a site on a server (compose/konzilo-install.sh, ADR 0002): its options,
// one for each question, and the server.env they give; a run with no terminal refused, naming each
// option that is missing; the backup's level, the smallest where no option names one, and asked
// among the three and one's own times and counts where it may ask; and what it holds that the
// repository holds too. The line's work on a server is proved by the server test (server/site.test.js).

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { written } from '../scripts/install-script.js';
import { siteHoldOf } from '../src/update/site-hold.js';
import { bySsh, holdsCredentials } from '../src/update/site-git.js';
import { UNITS as TIMER_UNITS } from '../src/update/timer-units.js';
import { shellWords } from '../acceptance/lib/own-server.js';
import { flockIn } from './lib/flock.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const LINE = join(core, 'compose/konzilo-install.sh');

// Runs `commands` in bash with the line's functions, given `args` as its options, `input` on its
// standard input, asking where `ask` says so, and with the server's folders below `root` where it
// is given: { status, out, err }.
function line(args, commands, { input = '', ask = false, root, env = {} } = {}) {
  const done = spawnSync('bash', ['-c', `source "$0"; read_options "$@"; ${commands}`, LINE, ...args], {
    input,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, KONZILO_INSTALL_SOURCED: '1', ...(ask ? { KONZILO_INSTALL_ASK: '1' } : {}), ...(root ? { KONZILO_INSTALL_ROOT: root } : {}), ...env },
  });
  return { status: done.status, out: done.stdout, err: done.stderr };
}

// A folder of the test's own, which goes after `use`.
function inFolder(use) {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-install-'));
  try {
    return use(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

// An SSH public key, as a known_hosts line or authorized_keys takes it, made in `folder`.
function publicKey(folder, name) {
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', name, '-f', join(folder, name)]);
  return readFileSync(join(folder, `${name}.pub`), 'utf8').trim().split(' ').slice(0, 2).join(' ');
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
    COMPOSE_PROFILES: '',
    KONZILO_PORT_MAIL: '',
    KONZILO_SECRETS: '/srv/konzilo/secrets',
    KONZILO_PUBLIC_HOST: 'example.org',
    KONZILO_ADMIN_HOST: 'cms.example.org',
    KONZILO_CERTIFICATE_EMAIL: 'web@example.org',
    KONZILO_AUTO_UPDATE: 'take',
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
      '--setting', 'KONZILO_REDIRECT_HOSTS=', '--setting', 'KONZILO_SHARE_LINKS=personal', '--setting', 'COMPOSE_PROFILES=sources', '--setting', 'COMPOSE_FILE=/srv/konzilo/more.yaml'], 'gather; settings_text');
    assert.equal(status, 0, err);
    assert.equal(out.match(/^COMPOSE_PROFILES=/gm).length, 1, 'a setting given takes the place of the line the answers give');
    const given = settings(out);
    assert.deepEqual([given.COMPOSE_PROFILES, given.COMPOSE_FILE], ['sources', '/srv/konzilo/more.yaml']);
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

test('refuses a run with no terminal that lacks an answer, naming each missing option, before it changes anything', () => {
  const { status, err } = line(['--repository', 'git@github.com:acme/site.git', '--public-host', 'example.org'], 'gather; echo went on');
  assert.equal(status, 2);
  assert.equal(err.trim(), 'konzilo-install: with no terminal, every answer is an option, and these are missing: --admin-host --certificate-email --smtp --mail-from --first-admin-username --first-admin-name --first-admin-email --backup');
  // The repository is none where none is given, and asked at a terminal, an empty answer none.
  const none = line(FLAGS.slice(2), 'gather; printf "[%s]\\n" "$repository"');
  assert.equal(none.status, 0, none.err);
  assert.equal(none.out, '[]\n');
  const asked = line(FLAGS.slice(2), 'gather; printf "[%s]\\n" "$repository"', { ask: true, input: '\n' });
  assert.equal(asked.out, '[]\n', asked.err);
  // And `none`, given or answered, as the question offers it, and as --backup none is taken.
  assert.equal(line(['--repository', 'none', ...FLAGS.slice(2)], 'gather; printf "[%s]\\n" "$repository"').out, '[]\n');
  assert.equal(line(FLAGS.slice(2), 'gather; printf "[%s]\\n" "$repository"', { ask: true, input: 'none\n' }).out, '[]\n');
});

test('refuses an answer the site would refuse, naming its flag', () => {
  const refused = (args) => line(args, 'gather').err.trim();
  const without = (flag) => FLAGS.filter((one, at) => one !== flag && FLAGS[at - 1] !== flag);
  assert.match(refused([...without('--public-host'), '--public-host', 'Example Org']), /--public-host is a name, such as example\.org, not Example Org$/);
  assert.match(refused([...without('--admin-host'), '--admin-host', 'example.org']), /--admin-host is another name than the public host's$/);
  assert.match(refused([...without('--first-admin-email'), '--first-admin-email', 'anna']), /--first-admin-email is an e-mail address, not anna$/);
  assert.match(refused([...without('--backup'), '--backup', 'ftp://backup.example.net/site']), /--backup is a restic repository/);
  assert.match(refused([...FLAGS, '--backup-key', '/no/such/key']), /--backup-key names a file that is not there: \/no\/such\/key$/);
  assert.match(refused([...FLAGS, '--colour']), /^konzilo-install: unknown option '--colour'\nTry 'bash konzilo-install\.sh --help' for more information\.$/);
  assert.equal(line([...FLAGS, '--colour']).status, 2);
  assert.match(refused([...FLAGS, '--restore=yes']), /--restore takes no value/);
  assert.match(refused([...FLAGS, '--setting', 'lower=case']), /--setting takes KEY=value: lower=case$/);
  // A repository's address with a password in it, or over HTTP or HTTPS a name, which Git would keep where
  // other accounts read it, never shown.
  for (const address of ['https://owner:s3cret@git.example.org/site.git', 'https://owner@git.example.org/site.git', 'http://owner@git.example.org/site.git', 'ssh://git:s3cret@git.example.org/site.git']) {
    const said = refused(['--repository', address, ...FLAGS.slice(2)]);
    assert.match(said, /--repository holds a password, or over HTTP or HTTPS a name, which Git would keep in the site's folder, where other accounts on the server read it: give the address without it, and let the server in by a deploy key over SSH, or by a credential helper$/);
    assert.doesNotMatch(said, /s3cret/);
  }
  for (const address of ['git@github.com:acme/site.git', 'ssh://git@git.example.org/acme/site.git', 'https://git.example.org/site.git']) assert.equal(line(['--repository', address, ...FLAGS.slice(2)], 'gather').status, 0, address);
});

test('reaches by SSH the same repositories as konzilo update does, by the same rule', () => {
  for (const address of ['git@github.com:acme/site.git', 'ssh://git@git.example.org/acme/site.git', 'git.example.org:site.git', 'https://git.example.org/site.git', 'http://git.example.org/site.git', 'file:///srv/site.git', 'git://git.example.org/site.git', '/srv/site.git']) {
    const { out } = line([], `if by_ssh '${address}'; then echo ssh; else echo other; fi`);
    assert.equal(out.trim(), bySsh(address) ? 'ssh' : 'other', address);
  }
});

test('refuses the same repositories\' addresses as konzilo update does for what they hold, by the same rule', () => {
  for (const address of ['https://owner:s3cret@git.example.org/site.git', 'https://t0ken@git.example.org/site.git', 'HTTPS://owner@git.example.org/site.git', 'http://owner@git.example.org/site.git', 'http://:s3cret@git.example.org/site.git', 'ssh://git:s3cret@git.example.org/site.git', 'git://owner:s3cret@git.example.org/site.git', 'https://git.example.org/@acme/site.git', 'https://git.example.org:8443/site.git', 'ssh://git@git.example.org:2222/acme/site.git', 'git@github.com:acme/site.git', 'file:///srv/site.git', '/srv/a:b@c/site.git', '']) {
    const { out } = line([], `if holds_credentials '${address}'; then echo held; else echo none; fi`);
    assert.equal(out.trim(), holdsCredentials(address) ? 'held' : 'none', address);
  }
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
// not all be made again, half made, holding what they took (ADR 0099): `konzilo restore` marks it
// until it has finished, and the line starts no site while the mark is there, says what to do, and
// with --restore restores it again over what was left.
test('restores the site where --restore asks and the project holds nothing, and starts none a restore left unfinished', () => inFolder((root) => {
  const mark = join(root, 'srv/konzilo/restore-unfinished');
  mkdirSync(join(root, 'srv/konzilo'), { recursive: true });
  // Docker, which knows the project's Forgejo volume where `HELD` is set, and the command, which
  // fails where `FAILS` is, leaving its mark, as `konzilo restore` does, and else removes it.
  const stubs = `settings_read=KONZILO_SITE=site; cd() { :; }; docker() { [ -n "\${HELD:-}" ]; }; as_owner() { echo "ran $*"; if [ -n "\${FAILS:-}" ]; then : >"${mark}"; return 1; fi; rm -f "${mark}"; }`;
  const restoring = (args, before = '') => line(args, `${stubs}; ${before} restore_site; echo "changed=$changed"`, { root });
  const command = join(root, 'usr/local/bin/konzilo');
  assert.equal(restoring([]).out, 'changed=0\n');
  const held = restoring(['--restore'], 'HELD=1;');
  assert.equal(held.out, 'changed=0\n', 'a project that holds data is left as it is');
  assert.equal(held.err, `konzilo-install: the site's Forgejo volume, site_forgejo-data, is there already, so --restore brings nothing back, and the site starts with what it holds. To bring it back from its newest backup over that, which removes what the site holds first, run: sudo -u konzilo -i sh -c 'cd site && konzilo restore --replace'\n`);
  const failed = restoring(['--restore'], 'FAILS=1;');
  assert.equal(failed.status, 1);
  assert.equal(failed.out, `ran ${command} restore\n`);
  assert.match(failed.err, /the restore failed, as said above, so the site is not started; once that is put right, run the line again with --restore\n$/);
  // Forgejo's volume is there now, which the restore made.
  const without = restoring([], 'HELD=1;');
  assert.equal(without.status, 1);
  assert.equal(without.out, '');
  assert.equal(without.err, `konzilo-install: a restore begun on this server did not finish, so the site is not started, since it may hold what a purge made since the backup took. Run the line again with --restore, which restores it again over what that one left; or, where the site was brought back otherwise since, such as by hand, remove ${mark} and run the line again\n`);
  assert.equal(restoring(['--restore'], 'HELD=1;').out, `ran ${command} restore --replace\nchanged=1\n`);
  // An import's names the import, by its own arguments.
  writeFileSync(mark, '2026-12-17T12:00:00Z\nkonzilo import --replace /srv/konzilo/site.konzilo\n');
  const importing = restoring([], 'HELD=1;');
  assert.equal(importing.status, 1);
  assert.equal(importing.err, 'konzilo-install: an import begun on this server did not finish, so the site is not started, since it holds neither what it held nor the archive\'s site whole. To import it again, over what that one left, run this, and then the line again: sudo -u konzilo -i sh -c \'cd site && konzilo import --replace /srv/konzilo/site.konzilo\'\n');
  // So does that of a restore of another backup than the newest at the first destination, which
  // --restore brings back.
  writeFileSync(mark, '2026-12-17T12:00:00Z\nkonzilo restore --replace --destination 2 a1b2c3d4\n');
  assert.equal(restoring([], 'HELD=1;').err, `konzilo-install: a restore begun on this server did not finish, so the site is not started, since it may hold what a purge made since the backup took. To restore it again, over what that one left, run this, and then the line again: sudo -u konzilo -i sh -c 'cd site && konzilo restore --replace --destination 2 a1b2c3d4'. Where the site was brought back otherwise since, such as by hand, remove ${mark} and run the line again\n`);
  writeFileSync(mark, '2026-12-17T12:00:00Z\nkonzilo restore --replace\n');
  assert.equal(restoring([], 'HELD=1;').err, without.err);
  rmSync(mark);
  assert.equal(existsSync(mark), false);
  assert.equal(restoring(['--restore']).out, `ran ${command} restore\nchanged=1\n`);
}));

// The builder runs on, though Docker never starts it again by itself, so that one a restart of the
// server left stopped is no site that runs.
test('takes a site for one that runs only where each program that runs on does, the builder too, and each that runs once is done', () => {
  const config = ['name: site', 'services:', '  builder:', '    healthcheck:', '      test:', '        - CMD', '    restart: "no"', '  seed:', '    restart: "no"', '  web:', '    healthcheck:', '      test:', '        - CMD', '    restart: unless-stopped', 'volumes:', '  state:', '    name: site_state', ''].join('\n');
  const runs = (...containers) => line([], `site_compose() { case "$*" in 'config --services') printf 'web\\nseed\\nbuilder\\n' ;; config) printf '%s' ${shellWords([config])} ;; ps*) printf '%s\\n' ${shellWords(containers)} ;; esac; }; if site_runs; then echo runs; else echo down; fi`).out;
  assert.equal(runs('builder running 0 healthy', 'seed exited 0 ', 'web running 0 healthy'), 'runs\n');
  assert.equal(runs('builder exited 0 ', 'seed exited 0 ', 'web running 0 healthy'), 'down\n', 'a builder that ended with 0');
  assert.equal(runs('builder running 0 healthy', 'seed exited 1 ', 'web running 0 healthy'), 'down\n');
  assert.equal(runs('builder running 0 starting', 'seed exited 0 ', 'web running 0 healthy'), 'down\n');
  assert.equal(runs('seed exited 0 ', 'web running 0 healthy'), 'down\n');
});

// An update that was stopped half way leaves its mark: `konzilo start` finishes it where its new
// version came up, and else brings the previous version back. A site that runs is one people may
// have saved on since, so the line leaves that to a person's own word, and says so.
test('starts a site an update left unfinished by konzilo start, but leaves alone one that runs, saying what is left', () => inFolder((root) => {
  const mark = join(root, 'srv/konzilo/update-unfinished');
  const restoreMark = join(root, 'srv/konzilo/restore-unfinished');
  mkdirSync(join(root, 'srv/konzilo'), { recursive: true });
  const starting = ({ runs = true, starts = true } = {}) => line([], `settings_read=KONZILO_SITE=site; cd() { :; }; docker() { :; }; site_runs() { ${runs ? ':' : 'false'}; }; as_owner() { case "$*" in *' start --help') echo 'konzilo start [--key <file>] [--replace]' ;; *) echo "ran $*"; ${starts ? ':' : 'false'} ;; esac; }; restore_site; start_site; echo "changed=$changed"`, { root });
  const command = join(root, 'usr/local/bin/konzilo');
  assert.equal(starting().out, 'changed=0\n');
  writeFileSync(mark, `${JSON.stringify({ version: '0.42.1' })}\n`);
  const running = starting();
  assert.equal(running.out, 'changed=0\n');
  assert.match(running.err, /^konzilo-install: an update begun on this server did not finish, and the site runs, so it is left as it is\. To finish the update where the new version came up, or else bring the previous version back, or be told why not where that would lose what was saved since, run: sudo -u konzilo -i sh -c 'cd site && konzilo start'$/m);
  assert.equal(starting({ runs: false }).out, `ran ${command} start\nchanged=1\n`);
  // What it refused with names its commands as the site's own account runs them, and root reads it.
  assert.match(starting({ runs: false, starts: false }).err, /^konzilo-install: the site did not start, as said above; once it is fixed, run the line again\. Each konzilo command given above runs as konzilo, such as: sudo -u konzilo -i sh -c 'cd site && konzilo start'$/m);
  // Stopped as it took its backup in again, the site is half replaced, whatever runs.
  writeFileSync(mark, `${JSON.stringify({ backIn: { moved: ['service'], done: false } })}\n`);
  const marked = starting();
  assert.equal(marked.out, `ran ${command} start\nchanged=1\n`);
  assert.match(marked.err, /^konzilo-install: an update begun on this server did not finish: finishing it where the new version came up, or else bringing the previous version back, by konzilo start, once its images' signatures are checked$/m);
  // A restore of the update's own, which it left as it took its backup in again, is taken again by
  // konzilo start; any other refuses the start.
  writeFileSync(restoreMark, '');
  assert.equal(starting().out, `ran ${command} start\nchanged=1\n`);
  writeFileSync(mark, `${JSON.stringify({ backIn: { moved: ['service'], done: true } })}\n`);
  assert.equal(starting().status, 1);
  assert.match(starting().err, /a restore begun on this server did not finish, so the site is not started/);
}));

// An earlier release's `konzilo start` finishes no update and asks nothing: it takes the backup in
// over whatever was saved since. Nothing the line says or does may lead there unsaid.
test('starts no site an update left unfinished by a release that would lose what was saved unasked, but says so, and how it is kept, in commands that release takes', () => inFolder((root) => {
  const mark = join(root, 'srv/konzilo/update-unfinished');
  mkdirSync(join(root, 'srv/konzilo'), { recursive: true });
  const state = { at: '2026-12-21T18:13:40Z', from: 'a'.repeat(40), to: 'b'.repeat(40), inUse: '0.42.0', version: '0.43.0', data: { forgejo: { version: 305 }, service: 23 } };
  const starting = ({ runs = true, inUse = '0.42.0' } = {}) => line([], `cd() { :; }; docker() { :; }; site_runs() { ${runs ? ':' : 'false'}; }; as_owner() { case "$*" in *' start --help') echo 'konzilo start [--key <file>]' ;; *' --version') echo ${inUse} ;; *) echo "ran $*" ;; esac; }; site_release; start_site; echo "changed=$changed"`, { root });
  const command = join(root, 'usr/local/bin/konzilo');
  const typed = (rest, before = '') => `  sudo -u konzilo -i sh -c 'cd site && ${before}konzilo ${rest}'`;
  const file = join(root, 'srv/konzilo/kept-20261221T181340Z.konzilo');
  const way = [
    'Konzilo 0.42.0, which the site goes back to, finishes no update and asks nothing: its konzilo start brings the version before back, and where the new version has moved the site\'s data forward, puts the backup taken before the update, at 2026-12-21T18:13:40Z, in place of everything saved on the site after it.',
    'To keep what was saved, run in turn:',
    typed(`export --whole --unlocked ${file}`, 'umask 077 && '),
    typed('start'),
    `${typed('update')}  # with the options the update was given, such as --major <major>; where it does not come up, again once a later release is out`,
    `${typed(`import --replace ${file}`)}  # once that update has come up, and not before: Konzilo 0.42.0 takes the file, but cannot read data that has moved`,
    typed('start'),
    `The import takes the place of what is saved on the site meanwhile. Then remove ${file}, which holds every secret of the site.`,
    'To let go of what was saved, run konzilo start alone, the second of these.',
  ].join('\n');
  writeFileSync(mark, `${JSON.stringify(state)}\n`);
  const running = starting();
  assert.equal(running.out, 'changed=0\n');
  assert.ok(running.err.endsWith(`konzilo-install: an update begun on this server did not finish, and the site runs, so it is left as it is. ${way}\n`), running.err);
  // One that does not run, as after a restart of the server, is not started unasked either.
  const down = starting({ runs: false });
  assert.deepEqual([down.status, down.out], [1, '']);
  assert.ok(down.err.endsWith(`konzilo-install: an update begun on this server did not finish, and the site does not run, but is not started, since that may lose what was saved on it since. ${way}\nThen run the line again\n`), down.err);
  // Where the update had passed, or its backup was being taken in again on a site that does not run
  // since, konzilo start loses nothing that is not lost.
  assert.equal(starting({ runs: false, inUse: '0.43.0' }).out, `ran ${command} start\nchanged=1\n`);
  writeFileSync(mark, `${JSON.stringify({ ...state, backIn: { moved: ['service'], done: false } })}\n`);
  assert.equal(starting({ runs: false }).out, `ran ${command} start\nchanged=1\n`);
  assert.equal(starting().out, 'changed=0\n');
}));

test('holds the core\'s maintainers\' public key, as compose/ does, once, and carries the launcher and its release\'s pins as scripts/install-script.js writes them', () => {
  const { out } = line([], 'printf "%s\\n" "$IMAGE_SIGNING_KEY"');
  const key = readFileSync(join(core, 'compose/image-signing-key.pub'), 'utf8');
  assert.equal(out, key);
  const text = readFileSync(LINE, 'utf8');
  assert.equal(text.split(key.trim().split('\n')[1]).length, 2, 'the key\'s text once, which a test may put another in place of');
  assert.equal(text, written(text), 'run node scripts/install-script.js');
  const pins = line([], 'printf "%s\\n" "$DOCKER" "$DOCKER_COMPOSE" "$NODE_RELEASE" "$NODE_DIGEST"').out.trim().split('\n');
  const versions = (name) => execFileSync('sh', [join(core, 'scripts/versions'), name], { encoding: 'utf8' }).trim();
  assert.deepEqual(pins, ['DOCKER', 'DOCKER_COMPOSE', 'NODE_RELEASE', 'NODE_DIGEST'].map(versions));
  assert.doesNotMatch(text, /vendor\//, 'a site\'s files hold none of Konzilo');
  assert.equal(spawnSync('bash', ['-n', LINE]).status, 0);
});

// The options the help lists, each as the parser takes it.
const listed = (help) => [...help.matchAll(/^ {2}(?:-h, )?(--[a-z-]+)/gm)].map(([, option]) => option);

test('prints its help on standard output, from a Usage line, with every option it takes and nothing a server does not hold, and exits 0', () => {
  for (const asked of ['--help', '-h']) {
    const { status, out, err } = line([asked], 'echo never');
    assert.equal(status, 0, err);
    assert.equal(err, '');
    assert.match(out, /^Usage: sudo bash konzilo-install\.sh \[OPTION\]\.\.\.\n/);
    assert.doesNotMatch(out, /ADR|docs\/|README|never/);
    for (const text of out.split('\n')) assert.ok(text.length <= 80, text);
  }
  const help = line(['--help'], '').out;
  const options = listed(help);
  assert.deepEqual(options.slice(0, 3), ['--repository', '--public-host', '--admin-host']);
  assert.ok(options.includes('--restore') && options.includes('--setting') && options.includes('--help'));
  // Each option the help lists is one the parser takes, and none it does not list.
  for (const option of options.filter((one) => one !== '--help')) {
    assert.doesNotMatch(line([`${option}=x`], 'true').err, /unknown option/, option);
  }
  assert.match(help, /^ {2}--smtp <host>\[:<port>\] {2,}/m);
  // Its own help last, apart from the options a server needs, as GNU lists --help.
  assert.match(help, /\n\n {2}-h, --help {2,}print this help and exit\n\nOnce server\.env is written/);
  assert.doesNotMatch(help.slice(help.indexOf('Where they are needed:'), help.indexOf('-h, --help')), /\n\n[\s\S]*\n\n/, 'nothing else between');
});

// Once server.env is written, a run asks for none of its answers again; the SMTP server's password,
// which server.env names and no run kept, is the one thing it asks again.
test('says in its help and in the guide alike what a run asks once server.env is written', () => {
  const { out } = line(['--help'], '');
  const help = out.replace(/\s+/g, ' ');
  const guide = readFileSync(join(core, 'compose/README.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(help, /Once server\.env is written, its settings stand, and no run asks for them again: a second run changes nothing, and one that stopped goes on, run again, where it stopped, asking for one thing alone, the SMTP server's password, where it stopped before it kept it\./);
  assert.match(guide, /Once `server\.env` is written, its settings stand, as Compose reads them, and no run asks for them again: a second run changes nothing, and one that stopped, such as at a repository that did not yet let the key in, goes on, run again, where it stopped, asking for one thing alone, Forgejo's SMTP password, where it stopped before it kept it, since a password typed is kept nowhere else meanwhile\./);
  assert.doesNotMatch(`${help} ${guide}`, /asks nothing once/);
});

test('is listed in the guide by the options its help lists, the SMTP server in the same form', () => {
  const guide = readFileSync(join(core, 'compose/README.md'), 'utf8');
  const section = guide.slice(guide.indexOf('### Installing a site by one line'), guide.indexOf('### Updating a site on a server'));
  const named = new Set([...section.matchAll(/`(--[a-z-]+)/g)].map(([, option]) => option));
  assert.deepEqual([...named].sort(), listed(line(['--help'], '').out).filter((option) => option !== '--help').sort());
  assert.match(section, /`bash konzilo-install\.sh --help` lists them/);
  assert.match(section, /`--smtp <host>\[:<port>\]`/);
});

test('writes a file whole or not at all, and stops where a step of writing it fails', () => inFolder((root) => {
  const failing = line([], `holds() { return 1; }; install() { return 1; }; if write_file "${root}/x" 0600 a:b <<<"x"; then echo changed; else echo as it was; fi`);
  assert.equal(failing.status, 1);
  assert.equal(failing.out, '');
  assert.match(failing.err, /^konzilo-install: cannot write .*\/x$/m);
  assert.equal(existsSync(join(root, 'x')), false);
  // A step of making server.env that fails writes none of it, which a later run would not look at.
  const unwritten = line(FLAGS, `gather; containers_user() { fail "no range of users for Docker's user namespaces in /etc/subuid"; }; write_file() { cat >/dev/null; echo wrote; }; server_settings; echo went on`, { root });
  assert.equal(unwritten.status, 1);
  assert.equal(unwritten.out, '');
  assert.match(unwritten.err, /no range of users/);
}));

test('leaves no file of the password it was given at a terminal', () => {
  const { status, out, err } = line([], 'ask_secret_file smtp_password_file "Its password"; printf "%s\\n" "$smtp_password_file" "$(cat "$smtp_password_file")"', { ask: true, input: 'secret-1\n' });
  assert.equal(status, 0, err);
  const [file, said] = out.trim().split('\n');
  assert.equal(said, 'secret-1');
  assert.equal(existsSync(file), false, `${file} is left`);
});

// The line's server, below `root`: what stands in for the commands it changes the server by.
const SERVER = [
  'install() { local last=${!#}; if [[ " $* " == *" -d "* ]]; then mkdir -p "$last"; else cp "${@: -2:1}" "$last"; fi; }',
  'holds() { return 1; }',
  'chown() { :; }',
  'containers_user() { echo 101000; }',
  'addresses() { echo "A 198.51.100.7"; }',
  'read_settings() { settings_read=$\'KONZILO_PUBLIC_HOST=example.org\\nKONZILO_ADMIN_HOST=cms.example.org\\nKONZILO_BACKUP_1=sftp:site-backup@backup.example.net:/srv/backups/site\\nKONZILO_FIRST_ADMIN_USERNAME=anna\\nKONZILO_SITE=site\'; }',
].join('\n');

// A password typed at a terminal lives in a file of the run's own until the secrets are made: where
// a run stopped between writing server.env, which names it, and making them, the next finds it
// missing, and asks for it again, or names the option that gives it.
test('asks again for Forgejo\'s SMTP password where server.env names it and no run kept it', () => inFolder((root) => {
  const secret = join(root, 'srv/konzilo/secrets/forgejo-smtp-password');
  const settings = `read_settings() { settings_read="KONZILO_PUBLIC_HOST=example.org"$'\\n'"KONZILO_FORGEJO_SMTP_PASSWORD_FILE=${secret}"; }`;
  const making = (args, options) => line(args, `${SERVER}; ${settings}; read_settings; secrets; echo made`, { root, ...options });
  const unasked = making([]);
  assert.equal(unasked.status, 1);
  assert.equal(unasked.out, '');
  assert.equal(unasked.err, `konzilo-install: server.env names Forgejo's SMTP password in ${secret}, which no run has kept: give it by --smtp-password-file <file>, or run the line at a terminal, which asks for it\n`);
  assert.equal(existsSync(secret), false);
  // At a terminal, it asks with no offer of none, which it refuses, and names no option.
  const empty = making([], { ask: true, input: '\n' });
  assert.equal(empty.status, 1);
  assert.equal(empty.err, `\nkonzilo-install: no password was typed for the SMTP server, which server.env names in ${secret} and no run has kept: run the line again, and type it\n`);
  const asked = making([], { ask: true, input: 'secret-2\n' });
  assert.equal(asked.status, 0, asked.err);
  assert.equal(readFileSync(secret, 'utf8'), 'secret-2\n');
  rmSync(secret);
  writeFileSync(join(root, 'password'), 'secret-3\n');
  assert.equal(making(['--smtp-password-file', join(root, 'password')]).status, 0);
  assert.equal(readFileSync(secret, 'utf8'), 'secret-3\n');
  // Kept, it is asked no more.
  assert.equal(making([], { ask: true, input: '' }).out, 'made\n');
}));

test('shows the backup\'s key and the public half of its SSH key once, by the next run where a run stopped before it showed them', () => inFolder((root) => {
  const keyscan = `ssh-keyscan() { echo "backup.example.net ${publicKey(root, 'host')}"; }`;
  const stopped = line([], `${SERVER}; ${keyscan}; read_settings; secrets; exit 3`, { root });
  assert.equal(stopped.status, 3, stopped.err);
  assert.doesNotMatch(stopped.out, /shown this once/);
  const key = readFileSync(join(root, 'srv/konzilo/secrets/backup-key'), 'utf8').trim();
  const next = line([], `${SERVER}; ${keyscan}; read_settings; secrets; tell`, { root });
  assert.equal(next.status, 0, next.err);
  assert.ok(next.out.includes(`shown this once:\n\n  ${key}\n`), next.out);
  assert.ok(next.out.includes(`Let the backup in at the SFTP server backup.example.net, as site-backup, by adding this key to that account's ~/.ssh/authorized_keys:\n\n  ssh-ed25519 `), next.out);
  assert.match(next.out, /^ {2}example\.org\. +A +198\.51\.100\.7$/m);
  const again = line([], `${SERVER}; ${keyscan}; read_settings; secrets; tell`, { root });
  assert.equal(again.status, 0, again.err);
  assert.doesNotMatch(again.out, /shown this once|Let the backup in/);
}));

// A restore on a new server reads an SFTP destination by an SSH key the line made, which the SFTP
// server has not let in yet: the line shows its public half before the restore, and stops there.
test('shows the public half of the SSH key it made before a restore signs in by it, and stops until it is let in', () => inFolder((root) => {
  const key = join(root, 'the-backup-key');
  writeFileSync(key, 'the backup\'s key\n');
  const stubs = `${SERVER}; ssh-keyscan() { echo "backup.example.net ${publicKey(root, 'host')}"; }; cd() { :; }; docker() { return 1; }; as_owner() { echo "ran $*"; }`;
  const restoring = () => line(['--restore', '--backup-key', key], `${stubs}; read_settings; secrets; restore_site; echo restored`, { root });
  const first = restoring();
  assert.equal(first.status, 1);
  const made = readFileSync(join(root, 'srv/konzilo/secrets/backup-ssh-key.pub'), 'utf8').trim();
  assert.ok(first.out.includes(`Let the backup in at the SFTP server backup.example.net, as site-backup, by adding this key to that account's ~/.ssh/authorized_keys:\n\n  ${made}\n`), first.out);
  assert.doesNotMatch(first.out, /^ran /m, 'no restore before the key is let in');
  assert.match(first.err, /konzilo-install: the restore signs in to the SFTP server by the key above, which it does not let in yet: let it in, and run the line again with --restore\n$/);
  const next = restoring();
  assert.equal(next.status, 0, next.err);
  assert.match(next.out, /^ran \S+\/usr\/local\/bin\/konzilo restore\nrestored\n$/);
  assert.equal(readFileSync(join(root, 'srv/konzilo/secrets/backup-ssh-key.pub'), 'utf8').trim(), made, 'the same key');
}));

test('refuses a restore without the backup\'s key, which a key made anew could not read, before it changes anything', () => inFolder((root) => {
  const refused = line(['--restore'], 'restore_key; echo went on', { root });
  assert.equal(refused.status, 2);
  assert.equal(refused.out, '');
  assert.match(refused.err, /^konzilo-install: --restore reads the backup by the backup's key of the server whose backup it is: give it as --backup-key <file>\n/);
  mkdirSync(join(root, 'srv/konzilo/secrets'), { recursive: true });
  writeFileSync(join(root, 'srv/konzilo/secrets/backup-key'), 'kept by a run before\n');
  assert.equal(line(['--restore'], 'restore_key; echo went on', { root }).out, 'went on\n');
  assert.equal(line([], 'restore_key; echo went on', { root }).out, 'went on\n');
}));

// A restore reads the backup by the files it is given, so one a run before was given, which may be
// the wrong one, gives way to one that differs from it; any other run keeps what the server has,
// and refuses a file that differs, rather than leave it unused.
test('takes a backup\'s file given to a restore in place of a kept one that differs, saying so, and refuses one that differs in any other run, before it changes anything', () => inFolder((root) => {
  const secrets = join(root, 'srv/konzilo/secrets');
  const host = publicKey(root, 'host');
  const files = Object.fromEntries(['wrong-key', 'right-key', 'ssh-key', 'known-hosts'].map((name) => [name, join(root, name)]));
  writeFileSync(files['wrong-key'], 'the wrong key\n');
  writeFileSync(files['right-key'], 'the right key\n');
  writeFileSync(files['known-hosts'], `backup.example.net ${publicKey(root, 'other-host')}\n`);
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'own', '-f', files['ssh-key']]);
  const run = (args) => line(args, `${SERVER}; ssh-keyscan() { echo "backup.example.net ${host}"; }; kept_files; read_settings; secrets; echo kept`, { root });
  const first = run(['--restore', '--backup-key', files['wrong-key']]);
  assert.equal(first.status, 0, first.err);
  assert.equal(readFileSync(join(secrets, 'backup-key'), 'utf8'), 'the wrong key\n');
  assert.ok(existsSync(join(secrets, 'backup-ssh-key.pub')), 'the SSH key it made');

  const again = run(['--restore', '--backup-key', files['right-key'], '--backup-ssh-key', files['ssh-key'], '--backup-known-hosts', files['known-hosts']]);
  assert.equal(again.status, 0, again.err);
  for (const [name, from] of [['backup-key', 'right-key'], ['backup-ssh-key', 'ssh-key'], ['backup-known-hosts', 'known-hosts']]) {
    assert.equal(readFileSync(join(secrets, name), 'utf8'), readFileSync(files[from], 'utf8'), name);
    assert.ok(again.err.includes(`konzilo-install: putting ${files[from]} in place of ${join(secrets, name)}, which differs from it, since a restore reads the backup by what it is given\n`), again.err);
  }
  assert.equal(existsSync(join(secrets, 'backup-ssh-key.pub')), false, 'no public half of a key it no longer holds');
  const same = run(['--restore', '--backup-key', files['right-key']]);
  assert.equal(same.status, 0, same.err);
  assert.doesNotMatch(same.err, /in place of/);

  const refused = line(['--backup-key', files['wrong-key']], 'kept_files; echo went on', { root });
  assert.equal(refused.status, 2);
  assert.equal(refused.out, '');
  assert.match(refused.err, new RegExp(`^konzilo-install: --backup-key names ${files['wrong-key']}, which differs from ${join(secrets, 'backup-key')}, the one this server keeps: a run without --restore keeps what the server has, so leave --backup-key out, or put the new one in that file's place by hand\n`));
  assert.equal(readFileSync(join(secrets, 'backup-key'), 'utf8'), 'the right key\n');
  assert.equal(line(['--backup-key', files['right-key'], '--backup-known-hosts', files['known-hosts']], 'kept_files; echo went on', { root }).out, 'went on\n', 'the same files');
  assert.match(line(['--backup-ssh-key', join(root, 'none')], 'kept_files', { root }).err, /^konzilo-install: --backup-ssh-key names a file that is not there: /);
}));

test('marks a key to be shown before it makes it, so that no key it made goes unshown', () => inFolder((root) => {
  const unmarked = line([], `${SERVER}; unshown() { fail "cannot mark the $1 to be shown"; }; read_settings; secrets`, { root });
  assert.equal(unmarked.status, 1);
  assert.match(unmarked.err, /cannot mark the backup-key to be shown/);
  assert.equal(existsSync(join(root, 'srv/konzilo/secrets/backup-key')), false, 'no key it could not mark');
  // The backup's key given, the SSH key is the one it makes.
  writeFileSync(join(root, 'given'), 'given\n');
  const given = line(['--backup-key', join(root, 'given')], `${SERVER}; unshown() { fail "cannot mark the $1 to be shown"; }; read_settings; secrets`, { root });
  assert.equal(given.status, 1);
  assert.match(given.err, /cannot mark the backup-ssh-key to be shown/);
  assert.equal(existsSync(join(root, 'srv/konzilo/secrets/backup-ssh-key')), false, 'no SSH key it could not mark');
}));

test('trusts the SFTP server\'s host key only once it has read one, and shows its fingerprint', () => inFolder((root) => {
  const silent = line([], `${SERVER}; ssh-keyscan() { return 1; }; read_settings; secrets`, { root });
  assert.equal(silent.status, 1);
  assert.match(silent.err, /backup\.example\.net answers with no SSH host key, which the backup checks it by/);
  assert.equal(existsSync(join(root, 'srv/konzilo/secrets/backup-known-hosts')), false);
  const host = publicKey(root, 'host');
  const fingerprint = execFileSync('ssh-keygen', ['-l', '-f', join(root, 'host.pub')], { encoding: 'utf8' }).split(' ')[1];
  const read = line([], `${SERVER}; ssh-keyscan() { echo "backup.example.net ${host}"; }; read_settings; secrets`, { root });
  assert.equal(read.status, 0, read.err);
  // In the form the site repository's server's is shown in.
  assert.ok(read.err.includes(`the SFTP server backup.example.net has the key below, the only key the backup now trusts for it; check it against what its provider says:\n  ${fingerprint} (ED25519)\n`), read.err);
}));

test('shows the fingerprint of the site repository\'s host key that the clone took, as it shows the SFTP server\'s', () => inFolder((root) => {
  const known = join(root, 'known_hosts');
  writeFileSync(known, `example.net ${publicKey(root, 'old')}\n`);
  const taken = publicKey(root, 'github');
  const fingerprint = execFileSync('ssh-keygen', ['-l', '-f', join(root, 'github.pub')], { encoding: 'utf8' }).split(' ')[1];
  const shown = line(['--repository', 'git@github.com:acme/site.git'], `before=$(host_keys "${known}"); echo "github.com ${taken}" >>"${known}"; accepted_keys "${known}" "$before"`);
  assert.equal(shown.status, 0, shown.err);
  assert.equal(shown.err, `konzilo-install: the site repository's server github.com has the key below, the only key konzilo now trusts for it; check it against what its provider says:\n  ${fingerprint} (ED25519)\n`);
  assert.equal(line([], `accepted_keys "${known}" "$(host_keys "${known}")"`).err, '', 'nothing where the clone took none');
}));

test('trusts Docker\'s packages by a file that holds Docker\'s key alone, and fetches it again where it holds another', () => inFolder((root) => {
  const docker = ['pub:-:4096:1:8D81803C0EBFCD88:1487788586:::-:::scESA::::::23::0:', 'fpr:::::::::9DC858229FC7DD38854AE2D88D81803C0EBFCD88:', 'sub:-:4096:1:7EA0A9C3F273FCD8:1487792064::::::s::::::23:', 'fpr:::::::::D3306A018370199E527AE7997EA0A9C3F273FCD8:'];
  const other = ['pub:-:4096:1:0123456789ABCDEF:1487788586:::-:::scESA::::::23::0:', 'fpr:::::::::00000000000000000000000000000123456789AB:'];
  // gpg lists the keys of the file it is given, by its contents: `docker`, `other` or both.
  const gpg = `gpg() { case "$(cat "\${@: -1}")" in docker) printf '%s\\n' ${docker.map((one) => `'${one}'`).join(' ')} ;; other) printf '%s\\n' ${other.map((one) => `'${one}'`).join(' ')} ;; both) printf '%s\\n' ${[...docker, ...other].map((one) => `'${one}'`).join(' ')} ;; *) return 2 ;; esac; }`;
  const only = (contents) => line([], `${gpg}; printf '%s' '${contents}' >"${root}/key"; only_docker_key "${root}/key" && echo yes || echo no`).out.trim();
  assert.deepEqual(['docker', 'both', 'other', 'nothing'].map(only), ['yes', 'no', 'no', 'no']);
  const keyring = join(root, 'etc/apt/keyrings/docker.asc');
  mkdirSync(join(root, 'etc/apt/keyrings'), { recursive: true });
  const fetched = (served) => line([], `${gpg}; holds() { return 0; }; install() { cp "\${@: -2:1}" "\${@: -1}"; }; curl() { printf '%s' '${served}' >"\${@: -1}"; echo fetched >&2; }; docker_key; echo "changed=$changed"`, { root });
  writeFileSync(keyring, 'both');
  const again = fetched('docker');
  assert.equal(again.status, 0, again.err);
  assert.match(again.err, /holds another key than Docker's, 9DC858229FC7DD38854AE2D88D81803C0EBFCD88, or more; fetching Docker's again\nfetched/);
  assert.equal(readFileSync(keyring, 'utf8'), 'docker');
  assert.equal(again.out.trim(), 'changed=1');
  const kept = fetched('docker');
  assert.equal(kept.err, '', 'a file of Docker\'s key alone is kept, unfetched');
  writeFileSync(keyring, 'other');
  const refused = fetched('both');
  assert.equal(refused.status, 1);
  assert.match(refused.err, /the key at download\.docker\.com is not Docker's alone/);
  assert.equal(readFileSync(keyring, 'utf8'), 'other', 'and nothing written');
}));

// sshd as `sshd -T` shows its configuration, `lines`; ss, as `ss -H -t -l -n -p` lists what listens,
// `listening`; and systemd, with ssh.socket active where `socket` gives what it listens on.
const sshd = (lines, { listening = [], socket } = {}) => [
  `sshd() { printf '%s\\n' ${lines.map((one) => `'${one}'`).join(' ')}; }`,
  `ss() { printf '%s\\n' ${listening.map((one) => `'${one}'`).join(' ')}; }`,
  socket
    ? `systemctl() { case "$*" in 'is-active --quiet ssh.socket') return 0 ;; 'show --property=Listen --value ssh.socket') printf '%s\\n' ${socket.map((one) => `'${one}'`).join(' ')} ;; *) return 1 ;; esac; }`
    : 'systemctl() { return 3; }',
].join('; ');

test('lets in SSH at every port sshd listens on, by its configuration, ssh.socket and what listens now, and refuses where it cannot tell', () => {
  const ports = (...args) => line([], `${sshd(...args)}; ssh_ports`);
  assert.equal(ports(['port 22', 'addressfamily any', 'listenaddress [::]:22', 'listenaddress 0.0.0.0:22']).out, '22\n');
  assert.equal(ports(['port 2222', 'port 22', 'addressfamily any']).out, '22,2222\n');
  // A ListenAddress with a port of its own, which no `port` line shows.
  assert.equal(ports(['port 22', 'listenaddress 0.0.0.0:2222', 'listenaddress [::]:22']).out, '22,2222\n');
  // Ubuntu's ssh.socket, which systemd listens on for sshd, with a ListenStream of its own.
  assert.equal(ports(['port 22', 'listenaddress [::]:22'], { socket: ['[::]:22 (Stream)', '0.0.0.0:2200 (Stream)', '/run/sshd.sock (Stream)'] }).out, '22,2200\n');
  // sshd still on the port its configuration has moved from, until it starts again.
  const listening = ['LISTEN 0 128 0.0.0.0:22 0.0.0.0:* users:(("sshd",pid=812,fd=3))', 'LISTEN 0 4096 127.0.0.53%lo:53 0.0.0.0:* users:(("systemd-resolve",pid=500,fd=15))', 'LISTEN 0 128 [::]:22 [::]:* users:(("sshd",pid=812,fd=4))', 'LISTEN 0 511 *:8080 *:* users:(("node",pid=900,fd=20))'];
  assert.equal(ports(['port 2222', 'listenaddress 0.0.0.0:2222'], { listening }).out, '22,2222\n');
  // Where sshd cannot read its configuration, no guess: the line stops, the firewall as it was.
  const unread = line([], `${sshd([])}; sshd() { echo '/etc/ssh/sshd_config line 3: Bad configuration option: Prot' >&2; return 255; }; write_file() { echo wrote; }; firewall; echo went on`);
  assert.equal(unread.status, 1);
  assert.equal(unread.out, '');
  assert.equal(unread.err, 'konzilo-install: cannot tell which ports sshd listens on, since sshd -T, which reads its configuration, failed: /etc/ssh/sshd_config line 3: Bad configuration option: Prot. The firewall is left as it was; once sshd -T reads it, run the line again\n');
  const unlisted = line([], `${sshd(['port 22'])}; ss() { echo 'Cannot open netlink socket: Permission denied' >&2; return 1; }; ssh_ports; echo went on`);
  assert.equal(unlisted.status, 1);
  assert.match(unlisted.err, /cannot tell which ports sshd listens on, since ss, which lists what listens, failed: Cannot open netlink socket: Permission denied\. The firewall is left as it was/);
});

test('lets in SSH at the ports it is given, with 80 and 443', () => inFolder((root) => {
  writeFileSync(join(root, 'firewall'), line([], 'firewall_script 22,2222').out);
  mkdirSync(join(root, 'bin'));
  for (const tables of ['iptables', 'ip6tables']) {
    writeFileSync(join(root, 'bin', tables), `#!/bin/sh\nprintf '%s\\n' "${tables} $*" >>"${root}/rules"\n`);
    chmodSync(join(root, 'bin', tables), 0o755);
  }
  execFileSync('sh', [join(root, 'firewall')], { env: { PATH: `${join(root, 'bin')}:${process.env.PATH}` } });
  const rules = readFileSync(join(root, 'rules'), 'utf8');
  for (const tables of ['iptables', 'ip6tables']) assert.ok(rules.includes(`${tables} -w -A KONZILO-INPUT -p tcp -m multiport --dports 22,2222,80,443 -j RETURN`), rules);
}));

test('gives the account that owns the site a name in Git, which its commits on the server are by, where it has none', () => inFolder((root) => {
  const home = join(root, 'srv/konzilo');
  mkdirSync(home, { recursive: true });
  const made = line([], `id() { return 0; }; folder() { mkdir -p "$1"; }; chown() { :; }; hostname() { echo site-1; }; as_owner() { HOME="${home}" "$@"; }; owner_account; owner_account; git config --file "${home}/.gitconfig" --get-all user.name; git config --file "${home}/.gitconfig" user.email`, { root });
  assert.equal(made.status, 0, made.err);
  assert.equal(made.out, 'konzilo\nkonzilo@site-1\n', 'once, at a second run too');
  assert.equal(existsSync(join(home, '.profile')), false, 'Compose\'s settings are Konzilo\'s command\'s to name');
}));

test('reads the settings by Konzilo\'s command in the site\'s folder, as the account that owns it, the server\'s after the site\'s', () => inFolder((root) => {
  mkdirSync(join(root, 'srv/konzilo/site'), { recursive: true });
  const read = line([], 'as_owner() { printf "%s|%s\\n" "$PWD" "$*"; }; read_settings; printf "%s\\n" "$settings_read"', { root });
  assert.equal(read.status, 0, read.err);
  assert.equal(read.out, `${join(root, 'srv/konzilo/site')}|${join(root, 'usr/local/bin/konzilo')} compose config --environment\n`);
}));

test('makes a site of the server\'s own where no repository is named, by konzilo new-site, at the release address given, and clones one where it is', () => inFolder((root) => {
  mkdirSync(join(root, 'srv/konzilo'), { recursive: true });
  const stubs = `as_owner() { printf "%s|%s\\n" "$PWD" "$*"; }; site_repository() { echo cloned; }`;
  const made = line(['--setting', 'KONZILO_RELEASE_ADDRESS=https://releases.example.org/konzilo'], `${stubs}; site_folder; echo "changed=$changed"`, { root });
  assert.equal(made.status, 0, made.err);
  assert.equal(made.out, `${join(root, 'srv/konzilo')}|env KONZILO_RELEASE_ADDRESS=https://releases.example.org/konzilo ${join(root, 'usr/local/bin/konzilo')} new-site site\nchanged=1\n`);
  assert.match(made.err, /making the site in .*\/srv\/konzilo\/site, a Git repository of the server's own, on Konzilo's built-in templates/);
  assert.equal(line([], `${stubs}; site_folder`, { root }).out, `${join(root, 'srv/konzilo')}|${join(root, 'usr/local/bin/konzilo')} new-site site\n`, 'the default address where none is given');
  assert.equal(line(['--repository', 'https://git.example.org/site.git'], `${stubs}; site_folder`, { root }).out, 'cloned\n');
  // A folder made before stands.
  mkdirSync(join(root, 'srv/konzilo/site/.git'), { recursive: true });
  assert.equal(line([], `${stubs}; site_folder; echo "changed=$changed"`, { root }).out, 'changed=0\n');
  const failed = line([], 'as_owner() { return 1; }; rm -rf "$SITE_FOLDER"; site_folder; echo went on', { root });
  assert.equal(failed.status, 1);
  assert.match(failed.err, /cannot make the site in .*\/srv\/konzilo\/site, as said above$/m);
}));

test('takes the release the site runs before anything starts, refusing files that name no major, or one with no release', () => inFolder((root) => {
  mkdirSync(join(root, 'srv/konzilo/site'), { recursive: true });
  const taken = line([], 'as_owner() { printf "%s|%s\\n" "$PWD" "$*" >&2; echo 0.43.1; }; site_release; echo went on', { root });
  assert.equal(taken.status, 0, taken.err);
  assert.equal(taken.out, 'went on\n');
  assert.equal(taken.err, `${join(root, 'srv/konzilo/site')}|${join(root, 'usr/local/bin/konzilo')} --version\nkonzilo-install: the site runs Konzilo 0.43.1\n`);
  const refused = line([], 'as_owner() { echo "konzilo: the site\'s package.json names no major of Konzilo" >&2; return 1; }; site_release; echo went on', { root });
  assert.equal(refused.status, 1);
  assert.equal(refused.out, '');
  assert.match(refused.err, /names no major of Konzilo\nkonzilo-install: the site in .*\/srv\/konzilo\/site runs no release of Konzilo, as said above, so nothing is started; run the line again once the release address lists a release of the major its files name\n$/);
  // A site repository's files, which its developer puts right there: its branch taken again, and
  // the release taken once they name a major that has one.
  const fixing = (fixed) => `as_owner() { case "$*" in *' remote') echo origin ;; *' pull '*) echo "$*" >&2; ${fixed ? 'touch "$SITE_FOLDER/fixed"' : ':'} ;; *--version) if [ -f "$SITE_FOLDER/fixed" ]; then echo 0.43.2; else echo "konzilo: names no major of Konzilo" >&2; return 1; fi ;; esac; }; site_release; echo went on`;
  const pulled = line([], fixing(true), { root });
  assert.equal(pulled.status, 0, pulled.err);
  assert.match(pulled.err, /names no major of Konzilo\nkonzilo-install: taking the site repository's branch again, since the site runs no release yet\ngit -C .*\/srv\/konzilo\/site pull --ff-only --quiet\nkonzilo-install: the site runs Konzilo 0\.43\.2\n$/);
  rmSync(join(root, 'srv/konzilo/site/fixed'), { force: true });
  const still = line([], fixing(false), { root });
  assert.equal(still.status, 1);
  assert.match(still.err, /konzilo-install: the site in .*\/srv\/konzilo\/site runs no release of Konzilo, as said above, so nothing is started; once the site repository's files name a major of Konzilo that has a release, run the line again, which takes the repository's branch again\n$/);
}));

test('installs Konzilo\'s command as the launcher it carries, on Node from the image its release pins, with the core\'s maintainers\' key beside it, saying it runs on a server', () => inFolder((root) => {
  // Docker, which hands out Node, this machine's, as a script that runs it, saying what it was asked.
  mkdirSync(join(root, 'bin'));
  writeFileSync(join(root, 'bin/docker'), [
    '#!/bin/bash',
    `printf '%s\\n' "$*" >>"${root}/docker"`,
    `case $1 in cp) printf '#!/bin/sh\\nexec ${process.execPath} "$@"\\n' >"$3"; chmod +x "$3" ;; esac`,
  ].join('\n'));
  chmodSync(join(root, 'bin/docker'), 0o755);
  const stubs = 'install() { local last=${!#}; if [[ " $* " == *" -d "* ]]; then mkdir -p "$last"; else mkdir -p "${last%/*}"; cp "${@: -2:1}" "$last"; fi; }; holds() { [ -e "$1" ]; }';
  const env = { PATH: `${join(root, 'bin')}:${process.env.PATH}` };
  const made = line([], `${stubs}; konzilo_command`, { root, env });
  assert.equal(made.status, 0, made.err);
  const asked = readFileSync(join(root, 'docker'), 'utf8');
  const image = `node:${line([], 'echo "$NODE_RELEASE-bookworm-slim@sha256:$NODE_DIGEST"').out.trim()}`;
  assert.match(asked, new RegExp(`^create --quiet --name konzilo-install-node-\\d+ ${image.replaceAll('.', '\\.')}$`, 'm'));
  const launcher = join(root, 'usr/local/lib/konzilo/launcher');
  assert.equal(readFileSync(join(launcher, 'main.js'), 'utf8'), readFileSync(join(core, 'src/launcher/main.js'), 'utf8'));
  assert.equal(readFileSync(join(launcher, 'image-signing-key.pub'), 'utf8'), readFileSync(join(core, 'compose/image-signing-key.pub'), 'utf8'));
  assert.equal(readFileSync(join(root, 'etc/konzilo/image-signing-key.pub'), 'utf8'), readFileSync(join(core, 'compose/image-signing-key.pub'), 'utf8'));
  const command = readFileSync(join(root, 'usr/local/bin/konzilo'), 'utf8');
  assert.match(command, /^#!\/bin\/sh\n/);
  assert.match(command, new RegExp(`\\nKONZILO_ON_SERVER=1 exec '${root}/usr/local/lib/konzilo/node/[^/]+/node' '${launcher}/main\\.js' "\\$@"\\n$`));
  // It runs the launcher, which, outside a site's folder and with a silent address and no release
  // kept, says so.
  chmodSync(join(root, 'usr/local/bin/konzilo'), 0o755);
  const ran = spawnSync(join(root, 'usr/local/bin/konzilo'), ['--version'], { cwd: root, encoding: 'utf8', env: { ...env, HOME: root, KONZILO_RELEASE_ADDRESS: 'http://127.0.0.1:9/' } });
  assert.equal(ran.status, 1, `${ran.stdout}${ran.stderr}`);
  assert.match(ran.stderr, /^konzilo: the release address http:\/\/127\.0\.0\.1:9\/ did not answer/);
  // A second run takes Node from the image no more.
  rmSync(join(root, 'docker'));
  assert.equal(line([], `${stubs}; konzilo_command; echo "changed=$changed"`, { root, env }).out, 'changed=0\n');
  assert.equal(existsSync(join(root, 'docker')), false);
}));

// The packages of the lock `lock` that `npm ci --omit=dev --omit=peer` installs and whose install
// scripts it would run, which the konzilo command, with --ignore-scripts, never runs.
const scripted = (lock) => Object.entries(lock.packages ?? {})
  .filter(([path, one]) => path !== '' && one.hasInstallScript && !one.dev && !one.peer)
  .map(([path]) => path.replace(/^(?:.*\/)?node_modules\//, ''));

test('takes no release whose lock holds a production dependency with an install script, which the konzilo command would install unrun', () => {
  const standIn = { packages: { '': { name: '@kntnt/konzilo' }, 'node_modules/fsevents': { dev: true, optional: true, hasInstallScript: true }, 'node_modules/sharp': { hasInstallScript: true }, 'node_modules/a/node_modules/esbuild': { optional: true, hasInstallScript: true }, 'node_modules/yaml': {} } };
  assert.deepEqual(scripted(standIn), ['sharp', 'esbuild']);
  const lock = JSON.parse(readFileSync(join(core, 'package-lock.json'), 'utf8'));
  assert.deepEqual(scripted(lock), [], 'each of these runs a script as npm installs it, which the konzilo command on a server never runs (compose/konzilo-install.sh, konzilo_command): find a version without one, or a way to do without the script, before a release carries it');
});

test('is given in the guide with the release it is of and its SHA-256, which the guide holds, from the first release that carries it', () => {
  const { version } = JSON.parse(readFileSync(join(core, 'package.json'), 'utf8'));
  const guide = readFileSync(join(core, 'compose/README.md'), 'utf8');
  const [, release, sum] = /releases\/download\/(v[^/]+)\/konzilo-install\.sh &&\n {2}echo '([^']+) {2}konzilo-install\.sh' \| sha256sum -c - && sudo bash konzilo-install\.sh/.exec(guide) ?? assert.fail('no line in the guide');
  const [major, minor] = version.split('.').map(Number);
  if (major === 0 && minor < 41) {
    assert.deepEqual([release, sum], ['vX.Y.Z', '<its SHA-256>'], 'no release before 0.41.0 carries the line');
  } else {
    assert.equal(release, `v${version}`, 'docs/agents/release.md, step 3, writes the release and the sum');
    assert.match(sum, /^[0-9a-f]{64}$/);
  }
});

// The update timer (ADR 0013): its units, and what starts and stops it after the mode in server.env,
// as the release the site runs says it, `help` what that says of the subcommand, or `fails` what it
// says as it fails. systemd is a stand-in that says what it is asked, and has the units `enabled`
// names enabled.
const TIMER_HELP = 'Usage, in a site\'s folder:\n  konzilo auto-update [take|tell|off]\n  konzilo auto-update run';
const timerSet = (root, { help = TIMER_HELP, fails = null, enabled = '' } = {}) => line([], `write_file() { mkdir -p "$(dirname "$1")"; cat >"$1.now"; if cmp -s "$1.now" "$1"; then rm "$1.now"; return 1; fi; mv "$1.now" "$1"; chmod "$2" "$1"; changed=1; }; cd() { :; }; as_owner() { printf '%b\\n' '${(fails ?? help).replaceAll("'", "'\\''")}'${fails ? ' >&2; return 1' : ''}; }; systemctl() { if [ "$1" = is-enabled ]; then [[ ' ${enabled} ' == *" $3 "* ]]; else echo "systemctl $*"; fi; }; in_use=7.4.2; update_timer; echo "changed=$changed"`, { root });
const unitOf = (root, name) => Object.fromEntries(readFileSync(join(root, 'etc/systemd/system', name), 'utf8').split('\n').filter((one) => /^[A-Z]\w*=/.test(one)).map((one) => [one.slice(0, one.indexOf('=')), one.slice(one.indexOf('=') + 1)]));

test('sets up the update timer: every five minutes, at a second of the server\'s own, as the account that owns the site, in the site\'s folder', () => inFolder((root) => {
  const first = timerSet(root);
  assert.equal(first.status, 0, first.err);
  assert.equal(first.out, 'systemctl daemon-reload\nsystemctl enable --quiet --now konzilo-auto-update-mode.path\nsystemctl start konzilo-auto-update-mode.service\nchanged=1\n');
  const timer = unitOf(root, 'konzilo-auto-update.timer');
  assert.deepEqual([timer.OnCalendar, timer.RandomizedDelaySec, timer.FixedRandomDelay, timer.AccuracySec, timer.WantedBy], ['*:0/5', '5min', 'yes', '1s', 'timers.target']);
  const service = unitOf(root, 'konzilo-auto-update.service');
  assert.deepEqual([service.Type, service.User, service.WorkingDirectory, service.ExecStart, service.TimeoutStartSec], ['oneshot', 'konzilo', join(root, 'srv/konzilo/site'), `${join(root, 'usr/local/bin/konzilo')} auto-update run`, 'infinity']);
  // A folder in the server's memory for the notes of a disk that is full, kept from tick to tick, and
  // no tick after the server's start before its clock has been set.
  assert.deepEqual([service.RuntimeDirectory, service.RuntimeDirectoryPreserve, service.RuntimeDirectoryMode], ['konzilo-auto-update', 'yes', '0700']);
  assert.match(service.After, / time-sync\.target$/);
  assert.deepEqual([unitOf(root, 'konzilo-auto-update-mode.path').PathChanged, unitOf(root, 'konzilo-auto-update-mode.service').ExecStart], [join(root, 'srv/konzilo/site/server.env'), join(root, 'usr/local/sbin/konzilo-auto-update-mode')]);
  // Run again, it changes nothing, and leaves the mode to server.env.
  assert.equal(timerSet(root, { enabled: 'konzilo-auto-update-mode.path' }).out, 'systemctl start konzilo-auto-update-mode.service\nchanged=0\n');
}));

// No update renews the units, so that a release tells by their form whether the server has them as it
// wants them (src/update/timer-units.js), and mails the Admins where it has not.
test('says the form of the update timer\'s units in them, which is raised with every change of them', () => inFolder((root) => {
  timerSet(root);
  const files = ['etc/systemd/system/konzilo-auto-update.timer', 'etc/systemd/system/konzilo-auto-update.service', 'etc/systemd/system/konzilo-auto-update-mode.service', 'etc/systemd/system/konzilo-auto-update-mode.path', 'usr/local/sbin/konzilo-auto-update-mode'];
  assert.equal(unitOf(root, 'konzilo-auto-update.service').Environment, `KONZILO_TIMER_UNITS=${TIMER_UNITS}`);
  const sum = createHash('sha256').update(files.map((file) => readFileSync(join(root, file), 'utf8').replaceAll(root, '')).join('\0')).digest('hex').slice(0, 16);
  assert.deepEqual({ form: TIMER_UNITS, sum }, { form: 1, sum: 'a550acf095804ff6' }, 'the units have changed: raise UNITS in src/update/timer-units.js and KONZILO_TIMER_UNITS in compose/konzilo-install.sh where a server that has the units as they were is to run the line again, and write their sum here');
}));

test('says at its end that the server updates itself, and how that is changed, only where its timer takes updates', () => inFolder((root) => {
  timerSet(root);
  const said = (mode) => line([], `settings_read='KONZILO_PUBLIC_HOST=example.org\nKONZILO_ADMIN_HOST=cms.example.org\n${mode}'; addresses() { :; }; tell`, { root }).out;
  assert.match(said(''), /installs new versions of Konzilo by itself, and tells the Admins by mail\. To be told only, or to switch that off, run:\n.*konzilo auto-update tell'\n.*konzilo auto-update off'\n$/);
  assert.match(said('KONZILO_AUTO_UPDATE=off'), /\nUpdate the site with: .*konzilo update'\n$/);
}));

test('sets no update timer up where the release the site runs has none, and says what to do', () => inFolder((root) => {
  const { out, err } = timerSet(root, { help: 'Usage, in a site\'s folder:\n  konzilo update [--key <file>]' });
  assert.equal(out, 'changed=0\n');
  assert.match(err, /^konzilo-install: Konzilo 7\.4\.2, which the site runs, has no update timer.*konzilo update'.*run the line again/);
  assert.equal(existsSync(join(root, 'etc/systemd/system')), false);
}));

test('says why the release the site runs does not answer for the update timer, and leaves the timer as it is', () => inFolder((root) => {
  const { out, err } = timerSet(root, { fails: 'konzilo: /srv/konzilo/.local/share/konzilo takes no file: ENOSPC: no space left on device' });
  assert.equal(out, 'changed=0\n');
  assert.match(err, /^konzilo-install: the update timer is left as it is, since Konzilo 7\.4\.2 does not say whether it has one: konzilo: .*ENOSPC.*run the line again/);
  assert.equal(existsSync(join(root, 'etc/systemd/system')), false);
}));

test('starts and stops the update timer after the mode in server.env, once more where that changed meanwhile, and leaves it as it is where the mode cannot be read', () => inFolder((root) => {
  timerSet(root);
  const site = join(root, 'srv/konzilo/site');
  const bin = join(root, 'bin');
  mkdirSync(site, { recursive: true });
  mkdirSync(bin);
  writeFileSync(join(site, 'server.env'), 'off\n');
  const program = (name, text) => writeFileSync(join(bin, name), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
  program('systemctl', 'echo "$*"');
  // The mode is the file's one line, which the first look finds changed under it where `then` says so.
  program('runuser', `cat server.env\nif [ -n "$THEN" ] && [ ! -e '${root}/changed' ]; then touch '${root}/changed'; echo "$THEN" >server.env.new; mv server.env.new server.env; fi\ngrep -q '^[a-z]*$' server.env`);
  const run = (env = {}) => spawnSync('bash', [join(root, 'usr/local/sbin/konzilo-auto-update-mode')], { encoding: 'utf8', env: { PATH: `${bin}:${process.env.PATH}`, ...env } });
  assert.equal(run().stdout, 'disable --quiet --now konzilo-auto-update.timer\n');
  assert.equal(run({ THEN: 'tell' }).stdout, 'disable --quiet --now konzilo-auto-update.timer\nenable --quiet --now konzilo-auto-update.timer\n');
  assert.equal(run().stdout, 'enable --quiet --now konzilo-auto-update.timer\n');
  writeFileSync(join(site, 'server.env'), 'WRONG\n');
  const wrong = run();
  assert.deepEqual([wrong.status, wrong.stdout], [1, '']);
}));

// One command at a time changes a server's site (src/update/site-hold.js), the line among them: it
// holds the site as Konzilo's commands do, from before it changes anything, by the same file.
const owner = 'as_owner() { "$@"; }; id() { return 0; }';
test('holds the site while it runs, and refuses, changing nothing, while a command that changes the site does', () => inFolder((root) => {
  mkdirSync(join(root, 'srv/konzilo/site'), { recursive: true });
  const file = siteHoldOf(join(root, 'srv/konzilo/site'));
  const env = { PATH: `${flockIn(join(root, 'bin'))}:${process.env.PATH}` };
  // A second run while the first goes on, and a command that asks for the site as Konzilo's do.
  const both = line([], `${owner}; hold_site; hold_site; echo "held=$KONZILO_HOLDS_SITE"; exec 8<"$SITE_HOLD"; flock -n 8 || echo refused; KONZILO_INSTALL_SOURCED=1 bash -c 'source "$0"; ${owner}; hold_site; echo changed' "$0"`, { root, env });
  assert.equal(both.out, 'held=9\nrefused\n');
  const [command, since] = readFileSync(file, 'utf8').split('\n');
  assert.equal(command, 'the install line');
  assert.match(since, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assert.equal(both.err, `konzilo-install: the install line, begun at ${since}, still runs on this site, so the line changes nothing meanwhile: run it again once that has ended\n`);
  assert.equal(both.status, 1);
  // Words older than the holder, whose process has ended, are not shown as its own, while what a
  // command that was stopped started is said to be that.
  const refused = (words) => line([], `${owner}; exec 8<>"$SITE_HOLD"; flock -n 8; printf '%s' '${words}' >"$SITE_HOLD"; KONZILO_INSTALL_SOURCED=1 bash -c 'source "$0"; ${owner}; hold_site' "$0"`, { root, env }).err;
  assert.equal(refused(''), 'konzilo-install: another command still runs on this site, so the line changes nothing meanwhile: run it again once that has ended\n');
  assert.equal(refused('konzilo update\n2026-12-17T12:00:00Z\n99999999\n'), 'konzilo-install: konzilo update, begun at 2026-12-17T12:00:00Z, was stopped, but what it started still runs on this site, so the line changes nothing meanwhile: run it again once that has ended\n');
  // Its words left there hold nothing, once it has ended.
  assert.equal(line([], `${owner}; hold_site; echo goes on`, { root, env }).out, 'goes on\n');
}));

test('holds the site before it asks or changes anything, and on a new server as soon as it has the account that owns it', () => inFolder((root) => {
  const steps = ['check_system', 'restore_key', 'kept_files', 'gather', 'system_packages', 'owner_account', 'docker_engine', 'firewall', 'konzilo_command', 'site_folder', 'server_settings', 'site_release', 'read_settings', 'secrets', 'restore_site', 'start_site', 'update_timer', 'tell'];
  const ran = (there) => line([], `for one in ${steps.join(' ')}; do eval "$one() { echo $one; }"; done; as_owner() { :; }; id() { ${there ? ':' : 'false'}; }; take_hold() { echo hold; }; main`, { root }).out.split('\n').filter(Boolean);
  mkdirSync(join(root, 'srv/konzilo'), { recursive: true });
  assert.deepEqual(ran(true), ['check_system', 'hold', ...steps.slice(1)]);
  assert.deepEqual(ran(false), [...steps.slice(0, 6), 'hold', ...steps.slice(6)]);
}));
