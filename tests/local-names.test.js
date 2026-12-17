// The names a local copy may go by (ADR 0002, ADR 0041): `localhost`, the loopback's two
// addresses and a name of any depth under `.localhost`, each over `http`, which no browser lets
// leave the machine, and which the build takes as a local copy's origin.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { origin } from '../src/astro/public-site.js';
import { isLocalCopy, policySource } from '../src/local-names.js';

const built = (value) => origin({ KONZILO_ORIGIN: value });

test('builds a local copy for any local name, with a port or without, as for a public host', () => {
  for (const value of [
    'http://localhost:8080',
    'http://localhost',
    'http://127.0.0.1:8080',
    'http://[::1]:8080',
    'http://acme.localhost:8080',
    'http://a.acme.localhost:8080',
    'https://www.example.com',
  ]) {
    assert.equal(built(value), value, value);
  }
});

test('refuses any other host over http, and a local name written otherwise than as its origin, naming the local names', () => {
  for (const value of [
    'http://example.com:8080',
    'http://192.168.1.2:8080',
    'http://localhost.example.com:8080',
    'http://ACME.localhost:8080',
    'http://acme.localhost:8080/path',
    'http://.localhost:8080',
    'http://127.1:8080',
  ]) {
    assert.throws(() => built(value), (error) => {
      assert.match(error.message, /KONZILO_ORIGIN must be the origin of the public host/, value);
      assert.match(error.message, /http:\/\/ and localhost, 127\.0\.0\.1, \[::1\] or a name under \.localhost/, value);
      assert.ok(error.message.includes(JSON.stringify(value)), value);
      return true;
    });
  }
});

// No browser takes an IPv6 address in a Content Security Policy, and each drops it, so that a policy
// that names a local copy at [::1] would let nothing of it in (Chromium, Firefox and WebKit,
// 2026-12-02): such a copy's hosts are named by the scheme `http:`, which lets in every web host.
// Any other origin on an IPv6 address is named as it is, which a browser drops, so that the policy
// lets nothing of it in rather than every host.
test('names an origin in a policy as it is, and a local copy\'s at [::1] alone by its scheme', () => {
  assert.equal(policySource('http://localhost:4402'), 'http://localhost:4402');
  assert.equal(policySource('http://acme.localhost:4402'), 'http://acme.localhost:4402');
  assert.equal(policySource('http://127.0.0.1:4402'), 'http://127.0.0.1:4402');
  assert.equal(policySource('https://www.example.com'), 'https://www.example.com');
  assert.equal(policySource('http://[::1]:4402'), 'http:');
  assert.equal(policySource('http://[::1]'), 'http:');
  for (const value of ['https://[2001:db8::1]', 'https://[2001:db8::1]:8443', 'http://[2001:db8::1]:4402', 'https://[::1]:4402']) {
    assert.equal(policySource(value), value, value);
  }
});

// What a local copy alone has, demo content and the people a setting lists, the seed gives a copy
// whose every host is a local name over http, and never a server, whose hosts are its names over
// https (ADR 0002).
test('tells a local copy from a server by its hosts\' origins', () => {
  assert.equal(isLocalCopy(['http://localhost:20002', 'http://localhost:20004', 'http://localhost:20003']), true);
  assert.equal(isLocalCopy(['http://acme.localhost:20002', 'http://[::1]:20004']), true);
  assert.equal(isLocalCopy(['https://cms.example.org', 'https://preview.cms.example.org', 'https://git.cms.example.org']), false);
  assert.equal(isLocalCopy(['https://cms.acme.localhost', 'https://preview.cms.acme.localhost']), false, 'a server\'s names over https, under localhost too');
  assert.equal(isLocalCopy(['http://localhost:20002', 'https://git.example.org']), false);
  assert.equal(isLocalCopy([undefined, 'http://localhost:20004']), false);
  assert.equal(isLocalCopy([]), false);
});
