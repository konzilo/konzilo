// A site's backup destinations (ADR 0099), as the server's settings name them: what the settings'
// checker refuses, naming the setting, and what the backup's program takes.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { backupDestinations, backupRefusals, saidWithout, shownOf } from '../src/backup/destinations.js';
import { LEVELS } from '../src/backup/levels.js';

const KEY = { KONZILO_BACKUP_KEY_FILE: '/run/secrets/backup-key' };
const settingsOf = (environment) => backupRefusals(environment).map(({ setting }) => setting);

test('takes a site with no destination, which the backup warns of rather than refuses', () => {
  assert.deepEqual(backupDestinations({}), { destinations: [], refusals: [] });
  assert.deepEqual(backupRefusals({ KONZILO_BACKUP_1: '  ', KONZILO_BACKUP_1_LEVEL: 'basic' }), []);
});

test('takes a destination of restic\'s own or one rclone reaches, each with its level, basic where it names none', () => {
  const { destinations, refusals } = backupDestinations({
    ...KEY,
    KONZILO_BACKUP_1: 's3:https://s3.eu-central-1.amazonaws.com/acme-backups/site',
    KONZILO_BACKUP_1_LEVEL: 'extended',
    KONZILO_BACKUP_1_ACCESS_FILE: '/run/secrets/backup-1-access',
    KONZILO_BACKUP_2: 'rclone:drive:konzilo/acme',
    KONZILO_BACKUP_3: 'rest:https://backup.example.org/acme/',
    KONZILO_BACKUP_3_LEVEL: '',
  });
  assert.deepEqual(refusals, []);
  assert.deepEqual(destinations.map(({ number, kind, levelName, level, access }) => ({ number, kind, levelName, level, access })), [
    { number: 1, kind: 's3', levelName: 'extended', level: LEVELS.extended, access: '/run/secrets/backup-1-access' },
    { number: 2, kind: 'rclone', levelName: 'basic', level: LEVELS.basic, access: null },
    { number: 3, kind: 'rest', levelName: 'basic', level: LEVELS.basic, access: null },
  ]);
  for (const repository of ['sftp:backup@example.org:/srv/backups/acme', 'azure:acme:/site', 'gs:acme-backups:/site', 'swift:acme:/site', 's3:s3.example.com/bucket', '/srv/backups/acme']) {
    const environment = { ...KEY, KONZILO_BACKUP_1: repository, KONZILO_BACKUP_SSH_KEY_FILE: '/run/secrets/backup-ssh-key', KONZILO_BACKUP_KNOWN_HOSTS_FILE: '/run/secrets/backup-known-hosts' };
    assert.deepEqual(backupRefusals(environment), [], repository);
  }
});

test('refuses a destination without the backup\'s key, naming the setting that gives it', () => {
  const [refusal] = backupRefusals({ KONZILO_BACKUP_1: 's3:s3.example.com/bucket' });
  assert.equal(refusal.setting, 'KONZILO_BACKUP_KEY_FILE');
  assert.match(refusal.says, /key is missing/);
  assert.match(refusal.says, /restore/);
});

test('refuses a level it does not know, naming the destination\'s level, and gives the levels', () => {
  const refusals = backupRefusals({ ...KEY, KONZILO_BACKUP_2: 's3:s3.example.com/bucket', KONZILO_BACKUP_2_LEVEL: 'weekly' });
  assert.deepEqual(refusals.map(({ setting }) => setting), ['KONZILO_BACKUP_2_LEVEL']);
  assert.equal(refusals[0].says, '"weekly" is no backup level: give basic, standard, extended or custom');
  assert.deepEqual(backupDestinations({ ...KEY, KONZILO_BACKUP_2: 's3:s3.example.com/bucket', KONZILO_BACKUP_2_LEVEL: 'weekly' }).destinations, []);
});

test('takes the custom level\'s times and counts from the settings, and refuses it without them', () => {
  const custom = { ...KEY, KONZILO_BACKUP_1: 's3:s3.example.com/bucket', KONZILO_BACKUP_1_LEVEL: 'custom' };
  assert.deepEqual(settingsOf(custom), ['KONZILO_BACKUP_TIMES', 'KONZILO_BACKUP_KEEP']);
  assert.deepEqual(settingsOf({ ...custom, KONZILO_BACKUP_TIMES: 'nightly', KONZILO_BACKUP_KEEP: 'daily=7' }), ['KONZILO_BACKUP_TIMES']);
  const { destinations, refusals } = backupDestinations({ ...custom, KONZILO_BACKUP_TIMES: '02:30 14:30', KONZILO_BACKUP_KEEP: 'daily=10 monthly=3' });
  assert.deepEqual(refusals, []);
  assert.deepEqual(destinations[0].level, { times: ['02:30', '14:30'], keep: { daily: 10, monthly: 3 } });
  assert.deepEqual(settingsOf({ ...KEY, KONZILO_BACKUP_1: 's3:s3.example.com/bucket', KONZILO_BACKUP_TIMES: 'nightly' }), [], 'times no destination takes');
});

test('refuses what is no destination, one reached over plain HTTP, and a password in a setting', () => {
  for (const repository of ['ftp://example.org/backups', 'example.org:/backups', 'b2:bucket:/site', 'backups', 'file:/srv']) {
    const [refusal] = backupRefusals({ ...KEY, KONZILO_BACKUP_1: repository });
    assert.equal(refusal?.setting, 'KONZILO_BACKUP_1', repository);
    assert.match(refusal.says, /is no destination restic writes: give a restic repository, such as/);
  }
  assert.match(backupRefusals({ ...KEY, KONZILO_BACKUP_1: 'rest:http://backup.example.org/' })[0].says, /plain HTTP/);
  assert.match(backupRefusals({ ...KEY, KONZILO_BACKUP_1: 's3:http://s3.example.com/bucket' })[0].says, /plain HTTP/);
  const [secret] = backupRefusals({ ...KEY, KONZILO_BACKUP_3: 'rest:https://anna:s3cret@backup.example.org/' });
  assert.equal(secret.setting, 'KONZILO_BACKUP_3');
  assert.match(secret.says, /RESTIC_REST_PASSWORD/);
  assert.doesNotMatch(secret.says, /s3cret/);
});

test('refuses an SFTP destination without the backup\'s SSH key, or without the server\'s known host key', () => {
  const sftp = { ...KEY, KONZILO_BACKUP_1: 'sftp:backup@example.org:/srv/backups/acme' };
  assert.deepEqual(settingsOf(sftp), ['KONZILO_BACKUP_SSH_KEY_FILE', 'KONZILO_BACKUP_KNOWN_HOSTS_FILE']);
  assert.deepEqual(settingsOf({ ...sftp, KONZILO_BACKUP_SSH_KEY_FILE: '/k' }), ['KONZILO_BACKUP_KNOWN_HOSTS_FILE']);
});

test('shows a destination with no password written into it, whatever form it is written in', () => {
  for (const [repository, shown] of Object.entries({
    '/srv/a:b@c,d': '/srv/a:b@c,d',
    'rclone:files:site': 'rclone:files:site',
    'rclone::sftp,host=sftp.example.org,pass="a:b,c":/site': 'rclone::sftp:/site',
    'rclone:files,pass=a-secret:site': 'rclone:files:site',
    'rclone::sftp,pass="a-secret': 'rclone::sftp,…',
    'rclone:files:anna:a-secret@example.org/site': 'rclone:files:…',
    'rclone::drive,token={"access_token":"a-secret"}:site': 'rclone::drive:…',
    'rclone: :sftp,pass=a-secret:site': 'rclone: :…',
    'rest:https://example.org:8000/site': 'rest:https://example.org:8000/site',
    'rest:https://a-token@example.org:8000/site': 'rest:https://…@example.org:8000/site',
    'rest:https://example.org/site?password=a-secret': 'rest:https://example.org/site?…',
    'rest:https://anna:80/secret@example.org/site': 'rest:https://…@example.org/site',
    'rest:anna:a-secret@example.org/site': 'rest:…@example.org/site',
    's3:https://anna:a-secret@example.org/bucket': 's3:https://…@example.org/bucket',
    's3:anna:a-secret@example.org/bucket': 's3:…@example.org/bucket',
    's3:example.org:9000/bucket/a': 's3:example.org:9000/bucket/a',
    'sftp://anna@example.org:2222//srv': 'sftp://anna@example.org:2222//srv',
    'sftp://anna:a-secret@example.org:2222//srv': 'sftp://…@example.org:2222//srv',
    'sftp:anna@example.org:/srv': 'sftp:anna@example.org:/srv',
    'sftp:anna:a/secret@example.org:/srv': 'sftp:…@example.org:/srv',
    'sftp:anna:a-secret@example.org': 'sftp:…@example.org',
    'sftp:anna@example.net:a-secret@example.org:/srv': 'sftp:…@example.org:/srv',
    'swift:anna:a-secret@container:/x': 'swift:…@container:/x',
    'gs:bucket:/a': 'gs:bucket:/a',
    'rest:https://anna:a#secret@example.org/x': 'rest:https://…',
    'rest:https://example.org/x?a=a@secret': 'rest:https://…',
    ':sftp,pass=a@secret:site': '…',
    'ftp://anna:a#secret@example.org/x': 'ftp://…@example.org/x',
    'anna:a-secret@example.org:/x': '…@example.org:/x',
    'rclon::sftp,pass=a-secret:x': 'rclon::sftp,…',
  })) {
    assert.equal(shownOf(repository), shown, repository);
    assert.equal(shownOf(shown), shown, `${shown}, shown again`);
  }
});

// restic names the destination whole where it cannot open it, and rclone the remote and its path.
test('takes what is not shown of a destination out of what restic said', () => {
  for (const [repository, said, without] of [
    ['sftp://anna:a-secret@example.org//srv', 'Fatal: unable to open repository at sftp://anna:a-secret@example.org//srv: unexpected EOF', 'Fatal: unable to open repository at sftp://…@example.org//srv: unexpected EOF'],
    ['rest:https://a-token@example.org/x', 'Head "https://a-token@example.org/x/config" or "https://a-token:***@example.org/x/config": no such host', 'Head "https://…@example.org/x/config" or "https://…@example.org/x/config": no such host'],
    ['s3:https://example.org/bucket?token=a-secret', 'unable to open repository at s3:https://example.org/bucket?token=a-secret: no', 'unable to open repository at s3:https://example.org/bucket?…: no'],
    ['rclone:konzilodestination:anna:a"b@example.org', 'Failed to create file system for "konzilodestination:anna:a\\"b@example.org": no', 'Failed to create file system for "konzilodestination:…": no'],
    ['rest:https://backup@example.org/x', 'the backup failed', 'the backup failed'],
    ['s3:example.org/bucket', 'unable to open repository at s3:example.org/bucket: no', 'unable to open repository at s3:example.org/bucket: no'],
  ]) assert.equal(saidWithout(repository, said), without, repository);
});

test('refuses a REST server named without https://, in capitals too, and one with a query, which restic reaches no server by, but takes one by a socket', () => {
  for (const repository of ['rest:anna:xyzzy@example.org/x', 'rest:example.org/x', 'rest://example.org/x', 'rest:ftp://example.org/x', 'rest:https://example.org/x?a=xyzzy', 'rest:https://example.org/x#xyzzy']) {
    const [refusal] = backupRefusals({ ...KEY, KONZILO_BACKUP_1: repository });
    assert.equal(refusal?.setting, 'KONZILO_BACKUP_1', repository);
    assert.match(refusal.says, /names no address restic reaches: give it as rest:https:\/\/backup\.example\.org\/site$/);
    assert.doesNotMatch(refusal.says, /xyzzy/);
  }
  for (const repository of ['rest:HTTP://example.org/x', 'rest:Http://example.org/x']) assert.match(backupRefusals({ ...KEY, KONZILO_BACKUP_1: repository })[0]?.says ?? '', /plain HTTP/, repository);
  assert.deepEqual(backupRefusals({ ...KEY, KONZILO_BACKUP_1: 'rest:http+unix:///run/rest.sock:/site/' }), []);
});

test('repeats no password in what it refuses of a destination', () => {
  for (const repository of ['ftp://anna:xyzzy@example.org/x', 'rclon::sftp,pass=xyzzy:x', 'rest:https://anna:a#xyzzy@example.org/x', 's3:http://anna:xyzzy@example.org/x', 'rest:https://anna:xyzzy@example.org/x']) {
    const [{ setting, says }] = backupRefusals({ ...KEY, KONZILO_BACKUP_1: repository });
    assert.equal(setting, 'KONZILO_BACKUP_1');
    assert.doesNotMatch(says, /xyzzy/, repository);
  }
});

test('refuses a destination whose settings rclone cannot read, saying where to give them and not what they are', () => {
  const { destinations, refusals } = backupDestinations({ ...KEY, KONZILO_BACKUP_1: 'rclone::sftp,host=sftp.example.org,pass="a-secret:site' });
  assert.deepEqual(destinations, []);
  assert.deepEqual(refusals.map(({ setting }) => setting), ['KONZILO_BACKUP_1']);
  assert.match(refusals[0].says, /rclone cannot read .* access file.*RCLONE_CONFIG_FILES_TYPE=sftp.*rclone:files:<path>/);
  assert.doesNotMatch(refusals[0].says, /a-secret/);
});

test('refuses an access file that points rclone at a file of its own settings, which nothing checks, naming the access file', () => {
  const { destinations, refusals } = backupDestinations({ ...KEY, KONZILO_BACKUP_1: 'rclone:files:site', KONZILO_BACKUP_1_ACCESS_FILE: '/run/secrets/backup-1-access' }, { readAccess: () => 'RCLONE_CONFIG=/site/rclone.conf\n' });
  assert.deepEqual(destinations, []);
  assert.equal(refusals[0].setting, 'KONZILO_BACKUP_1_ACCESS_FILE');
  assert.match(refusals[0].says, /RCLONE_CONFIG/);
  assert.match(refusals[0].says, /RCLONE_CONFIG_<REMOTE>_<OPTION>|RCLONE_CONFIG_FILES_TYPE/);
});
