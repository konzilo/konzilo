// A backup destination rclone reaches (ADR 0099), in every form rclone takes a remote in: one named
// in the access file, one made on the fly in the destination itself, either with its settings
// changed there, and one that wraps another. A remote of FTP without TLS is refused, wherever its
// FTP and its TLS are set, and one over TLS taken.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { asVariables, plainFtp, unreadSettings } from '../src/backup/rclone.js';

const refused = (repository, variables = {}) => plainFtp(repository, variables);

test('refuses a remote named in the access file that is FTP without TLS, and takes one over TLS', () => {
  assert.match(refused('rclone:files:site', { RCLONE_CONFIG_FILES_TYPE: 'ftp' }).says, /the remote files is FTP without TLS/);
  assert.equal(refused('rclone:files:site', { RCLONE_CONFIG_FILES_TYPE: 'ftp' }).from, 'access');
  assert.equal(refused('rclone:files:site', { RCLONE_CONFIG_FILES_TYPE: 'ftp', RCLONE_CONFIG_FILES_EXPLICIT_TLS: 'true' }), null);
  assert.equal(refused('rclone:files:site', { RCLONE_CONFIG_FILES_TYPE: 'FTP', RCLONE_CONFIG_FILES_TLS: '1' }), null);
  assert.equal(refused('rclone:files:site', { RCLONE_CONFIG_FILES_TYPE: 'ftp', RCLONE_FTP_EXPLICIT_TLS: 'true' }), null, 'TLS set for every FTP remote');
  assert.equal(refused('rclone:drive:site', { RCLONE_CONFIG_DRIVE_TYPE: 'drive' }), null);
  assert.equal(refused('s3:s3.example.com/a'), null);
});

test('refuses a remote made on the fly in the destination itself, and one whose TLS the destination turns off', () => {
  assert.equal(refused('rclone::ftp,host=ftp.example.org,user=acme:site').from, 'repository');
  assert.match(refused('rclone::ftp:site', { RCLONE_FTP_HOST: 'ftp.example.org' }).says, /FTP without TLS/);
  assert.equal(refused('rclone::ftp,host=ftp.example.org,explicit_tls:site'), null, 'a flag given bare is true');
  assert.equal(refused('rclone::ftp,host="ftp.example.org:21",tls=true:site'), null, 'a value in quotes');
  assert.equal(refused('rclone::ftp,host=ftp.example.org,explicit-tls=true:site'), null);
  assert.ok(refused('rclone:files,explicit_tls=false:site', { RCLONE_CONFIG_FILES_TYPE: 'ftp', RCLONE_CONFIG_FILES_EXPLICIT_TLS: 'true' }), 'the destination\'s own setting goes first');
  assert.ok(refused('rclone::ftp,host=ftp.example.org,tls=false:site', { RCLONE_FTP_TLS: 'true' }));
  assert.equal(refused('rclone::sftp,host=sftp.example.org:site'), null);
});

test('refuses a remote that wraps one of FTP without TLS, however deep', () => {
  assert.ok(refused('rclone:safe:site', { RCLONE_CONFIG_SAFE_TYPE: 'crypt', RCLONE_CONFIG_SAFE_REMOTE: 'files:backups', RCLONE_CONFIG_FILES_TYPE: 'ftp' }));
  assert.ok(refused('rclone:safe:site', { RCLONE_CONFIG_SAFE_TYPE: 'alias', RCLONE_CONFIG_SAFE_REMOTE: ':ftp,host=ftp.example.org:backups' }));
  assert.ok(refused('rclone:all:site', { RCLONE_CONFIG_ALL_TYPE: 'union', RCLONE_CONFIG_ALL_UPSTREAMS: 'drive:a files:b:ro', RCLONE_CONFIG_DRIVE_TYPE: 'drive', RCLONE_CONFIG_FILES_TYPE: 'ftp' }));
  assert.ok(refused('rclone:both:site', { RCLONE_CONFIG_BOTH_TYPE: 'combine', RCLONE_CONFIG_BOTH_UPSTREAMS: 'one=drive:a two=files:b', RCLONE_CONFIG_DRIVE_TYPE: 'drive', RCLONE_CONFIG_FILES_TYPE: 'ftp' }));
  assert.equal(refused('rclone:safe:site', { RCLONE_CONFIG_SAFE_TYPE: 'crypt', RCLONE_CONFIG_SAFE_REMOTE: 'files:backups', RCLONE_CONFIG_FILES_TYPE: 'ftp', RCLONE_CONFIG_FILES_TLS: 'true' }), null);
  assert.equal(refused('rclone:loop:site', { RCLONE_CONFIG_LOOP_TYPE: 'alias', RCLONE_CONFIG_LOOP_REMOTE: 'loop:x' }), null, 'a remote that leads to itself reaches nothing');
});

test('says what to give, by where the remote is made: its own setting by its name, or explicit_tls in the destination that makes it', () => {
  assert.match(refused('rclone:files:site', { RCLONE_CONFIG_FILES_TYPE: 'ftp' }).says, /set RCLONE_CONFIG_FILES_EXPLICIT_TLS=true in the access file/);
  const onTheFly = refused('rclone::ftp,host=ftp.example.org:site').says;
  assert.match(onTheFly, /^the remote made in the destination, :ftp, is FTP without TLS/);
  assert.match(onTheFly, /add ,explicit_tls to it there, such as rclone::ftp,host=ftp\.example\.org,explicit_tls:<path>, or set RCLONE_FTP_EXPLICIT_TLS=true in the access file/);
  assert.doesNotMatch(onTheFly, /<REMOTE>/, 'no name of a remote that has none');
  assert.match(refused('rclone:safe:site', { RCLONE_CONFIG_SAFE_TYPE: 'alias', RCLONE_CONFIG_SAFE_REMOTE: ':ftp,host=ftp.example.org:backups' }).says, /^the remote made in the access file, :ftp, is FTP without TLS[^]*add ,explicit_tls to it there/);
  assert.match(refused('rclone:files,explicit_tls=false:site', { RCLONE_CONFIG_FILES_TYPE: 'ftp' }).says, /set explicit_tls to true where the destination turns it off, rclone:files,explicit_tls=true:<path>/);
});

// restic hands rclone the remote as an argument, which every list of processes shows, so what the
// destination sets of it, a password among it, goes in the environment, as rclone takes it too.
test('has a destination\'s own settings of its remote in the environment, and none in what restic is given', () => {
  assert.deepEqual(asVariables('rclone::sftp,host=sftp.example.org,user=acme,pass="a,b:c":backups/site', { RCLONE_SFTP_PORT: '2222' }), {
    repository: 'rclone:konzilodestination:backups/site',
    variables: { RCLONE_SFTP_PORT: '2222', RCLONE_CONFIG_KONZILODESTINATION_TYPE: 'sftp', RCLONE_CONFIG_KONZILODESTINATION_HOST: 'sftp.example.org', RCLONE_CONFIG_KONZILODESTINATION_USER: 'acme', RCLONE_CONFIG_KONZILODESTINATION_PASS: 'a,b:c' },
  });
  assert.deepEqual(asVariables('rclone:my_files,explicit_tls,pass=x:site', { RCLONE_CONFIG_MY_FILES_TYPE: 'ftp', RCLONE_CONFIG_MY_FILES_PASS: 'y' }), {
    repository: 'rclone:my_files:site',
    variables: { RCLONE_CONFIG_MY_FILES_TYPE: 'ftp', RCLONE_CONFIG_MY_FILES_EXPLICIT_TLS: 'true', RCLONE_CONFIG_MY_FILES_PASS: 'x' },
  }, 'before what the access file says');
});

// rclone 1.76.1 takes a remote's name in a variable in capitals and otherwise as it stands, and what
// is made on the fly as the backend it is made of, whatever `type` is set beside it.
test('names a remote\'s variables as rclone reads them, and has one made on the fly be of its own backend', () => {
  assert.deepEqual(asVariables('rclone:my-files,pass=x:site').variables, { 'RCLONE_CONFIG_MY-FILES_PASS': 'x' });
  assert.equal(asVariables('rclone::sftp,type=ftp,pass=x:site').variables.RCLONE_CONFIG_KONZILODESTINATION_TYPE, 'sftp');
});

// rclone's own settings, for the one remote or for all it does: rclone 1.76.1 takes them from the
// environment as it does the remote's, the point in the name kept.
test('has what a destination sets of rclone itself in the environment too, a proxy\'s password among it', () => {
  assert.deepEqual(asVariables('rclone::webdav,url="https://dav.example.org",pass=a-secret,override.http_proxy="http://acme:another@proxy.example.org:3128",global.user_agent=acme:site'), {
    repository: 'rclone:konzilodestination:site',
    variables: {
      RCLONE_CONFIG_KONZILODESTINATION_TYPE: 'webdav',
      RCLONE_CONFIG_KONZILODESTINATION_URL: 'https://dav.example.org',
      RCLONE_CONFIG_KONZILODESTINATION_PASS: 'a-secret',
      'RCLONE_CONFIG_KONZILODESTINATION_OVERRIDE.HTTP_PROXY': 'http://acme:another@proxy.example.org:3128',
      'RCLONE_CONFIG_KONZILODESTINATION_GLOBAL.USER_AGENT': 'acme',
    },
  });
  assert.equal(asVariables('rclone:files,override.bwlimit=1M,pass=x:site').repository, 'rclone:files:site');
});

// As a cloud storage's token, which is JSON, is written in a destination: rclone 1.76.1 reads a quote
// doubled within quotes of its own kind as one, and any other character there as itself.
test('reads a quote within a quoted setting as rclone does, a token among them, and FTP without TLS behind one', () => {
  for (const token of ['"{""access_token"":""a:b,c""}"', '\'{"access_token":"a:b,c"}\'']) {
    assert.deepEqual(asVariables(`rclone::drive,token=${token},scope=drive:site`, {}), {
      repository: 'rclone:konzilodestination:site',
      variables: { RCLONE_CONFIG_KONZILODESTINATION_TYPE: 'drive', RCLONE_CONFIG_KONZILODESTINATION_TOKEN: '{"access_token":"a:b,c"}', RCLONE_CONFIG_KONZILODESTINATION_SCOPE: 'drive' },
    });
  }
  assert.equal(asVariables('rclone::sftp,user=\'o\'\'brien\',pass="":site').variables.RCLONE_CONFIG_KONZILODESTINATION_USER, 'o\'brien');
  assert.equal(asVariables('rclone::sftp,pass="""a""""b""":site').variables.RCLONE_CONFIG_KONZILODESTINATION_PASS, '"a""b"', 'one it begins and ends with too');
  assert.match(refused('rclone::ftp,host=ftp.example.org,user="a""b":backups').says, /FTP without TLS/);
});

test('leaves a destination that sets nothing of a remote as it is', () => {
  for (const repository of ['rclone:drive:site', 'rclone::sftp:site', 's3:s3.example.com/a', '/destination/site']) {
    assert.deepEqual(asVariables(repository, { A: 'b' }), { repository, variables: { A: 'b' } }, repository);
  }
});

// What rclone 1.76.1 refuses to read, or, the last, takes for a folder's path, a password in it shown
// in its arguments at each try.
const UNREAD = ['rclone::sftp,pass="a"b:site', 'rclone::sftp,pass="a', 'rclone::sftp,pass=a', 'rclone::sftp,host=x, pass=a:site', 'rclone:files,påss=a:site', 'rclone:files,pass=a/b', 'rclone::drive,token={"access_token":"a"}:site', 'rclone: :sftp,pass=a:site'];

test('tells a destination whose settings rclone cannot read from one it can', () => {
  for (const repository of UNREAD) assert.ok(unreadSettings(repository), repository);
  for (const repository of ['rclone:drive:site', 'rclone::sftp,pass="a,b":site', 'rclone::sftp,override.user_agent=x,auth:site', 'rclone:/disk/a,b', 'rclone:disk/a,b=c', 's3:s3.example.com/a,b', 'rclone:drive:a,b="c']) {
    assert.ok(!unreadSettings(repository), repository);
  }
});
