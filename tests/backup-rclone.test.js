// A backup destination rclone reaches (ADR 0099), in every form rclone takes a remote in: one named
// in the access file, one made on the fly in the destination itself, either with its settings
// changed there, and one that wraps another. A remote of FTP without TLS is refused, wherever its
// FTP and its TLS are set, and one over TLS taken.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { plainFtp } from '../src/backup/rclone.js';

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
