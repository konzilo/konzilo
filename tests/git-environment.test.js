// What Git is run with where a program reaches the site's Forgejo (src/forgejo.js): a credential in
// its environment alone, never on disk, and, on a server whose CA is not one the container's system
// trusts, such as Let's Encrypt's staging CA, that CA's roots, so that an LFS answer, which names
// Forgejo's public address, is followed over HTTPS with its certificate checked (ADR 0014).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { gitEnvironment } from '../src/forgejo.js';

const ACCESS = { user: 'builder', token: 'secret-token', home: '/work/home' };

test('hands Git the credential as a header of its own environment, and nothing of the program\'s', () => {
  const environment = gitEnvironment(ACCESS, {});
  assert.equal(environment.HOME, '/work/home');
  assert.equal(environment.GIT_TERMINAL_PROMPT, '0');
  assert.equal(environment.GIT_CONFIG_KEY_0, 'http.extraHeader');
  assert.equal(environment.GIT_CONFIG_VALUE_0, `Authorization: Basic ${Buffer.from('builder:secret-token').toString('base64')}`);
  assert.equal(environment.GIT_SSL_CAINFO, undefined, 'the system\'s roots alone');
});

test('has Git trust the CA\'s roots the server names, where it names any', () => {
  assert.equal(gitEnvironment(ACCESS, { KONZILO_CERTIFICATE_ROOTS: '/certificate-roots.pem' }).GIT_SSL_CAINFO, '/certificate-roots.pem');
  assert.equal(gitEnvironment(ACCESS, { KONZILO_CERTIFICATE_ROOTS: '' }).GIT_SSL_CAINFO, undefined);
});
