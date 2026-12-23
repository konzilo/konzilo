// The live copy the acceptance suite runs against in place of a site of its own in Compose
// (acceptance/lib/live-copy.js, ADR 0014): the file KONZILO_LIVE_COPY names, what is refused in it,
// how a test says that it needs the machine, and which addresses a browser may open there.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { liveCopyOf, machineNeeded, opensOn } from '../acceptance/lib/live-copy.js';

const folder = mkdtempSync(join(tmpdir(), 'konzilo-live-copy-'));
after(() => rmSync(folder, { recursive: true, force: true }));

const COPY = {
  name: 'acme',
  origins: { site: 'https://acme.example', admin: 'https://cms.acme.example', git: 'https://git.cms.acme.example', preview: 'https://preview.cms.acme.example' },
  mailbox: 'http://127.0.0.1:40125',
  operator: ['ssh', 'root@192.0.2.7'],
  compose: 'cd /srv/konzilo/acme && konzilo compose',
  password: 'a-password-of-the-run',
};
let made = 0;
const named = (copy) => {
  const file = join(folder, `copy-${made += 1}.json`);
  writeFileSync(file, typeof copy === 'string' ? copy : JSON.stringify(copy));
  return { KONZILO_LIVE_COPY: file };
};

test('there is no live copy where the environment names none', () => {
  assert.equal(liveCopyOf({}), null);
  assert.equal(liveCopyOf({ KONZILO_LIVE_COPY: '' }), null);
});

test('the file the environment names gives the live copy', () => {
  const copy = liveCopyOf(named(COPY));
  assert.equal(copy.name, 'acme');
  assert.deepEqual(copy.origins, COPY.origins);
  assert.equal(copy.mailbox, 'http://127.0.0.1:40125');
});

for (const which of ['site', 'admin', 'git', 'preview']) {
  test(`a live copy whose ${which} host is not over https is refused, naming the host`, () => {
    const origins = { ...COPY.origins, [which]: COPY.origins[which].replace('https:', 'http:') };
    assert.throws(() => liveCopyOf(named({ ...COPY, origins })), new RegExp(`KONZILO_LIVE_COPY.*${which}.*https://.*http://`, 's'));
  });
  test(`a live copy without a ${which} host is refused, naming the host`, () => {
    const { [which]: left, ...origins } = COPY.origins;
    assert.throws(() => liveCopyOf(named({ ...COPY, origins })), new RegExp(`KONZILO_LIVE_COPY.*${which}.*https://`, 's'), left);
  });
}

test('an origin with more than a host is refused, since the suite adds its paths to it', () => {
  for (const site of ['https://acme.example/', 'https://acme.example/en', 'https://anna:secret@acme.example', 'acme.example']) {
    assert.throws(() => liveCopyOf(named({ ...COPY, origins: { ...COPY.origins, site } })), /KONZILO_LIVE_COPY.*site/s, site);
  }
});

test('a mailbox beyond this machine is refused, since what it holds would go over the network in the clear', () => {
  assert.throws(() => liveCopyOf(named({ ...COPY, mailbox: 'http://mail.acme.example' })), /KONZILO_LIVE_COPY.*mailbox/s);
  assert.throws(() => liveCopyOf(named({ ...COPY, mailbox: undefined })), /KONZILO_LIVE_COPY.*mailbox/s);
});

test('a file that says too little, or is none, is refused by its setting', () => {
  assert.throws(() => liveCopyOf({ KONZILO_LIVE_COPY: join(folder, 'none.json') }), /KONZILO_LIVE_COPY/);
  assert.throws(() => liveCopyOf(named('{')), /KONZILO_LIVE_COPY/);
  assert.throws(() => liveCopyOf(named({ ...COPY, name: '' })), /KONZILO_LIVE_COPY.*name/s);
  assert.throws(() => liveCopyOf(named({ ...COPY, operator: 'ssh root@192.0.2.7' })), /KONZILO_LIVE_COPY.*operator/s);
  assert.throws(() => liveCopyOf(named({ ...COPY, compose: undefined })), /KONZILO_LIVE_COPY.*compose/s);
  assert.throws(() => liveCopyOf(named({ ...COPY, password: undefined })), /KONZILO_LIVE_COPY.*password/s);
});

test('a test that needs the machine runs on this one, and is skipped on a live copy with its reason', () => {
  assert.equal(machineNeeded('it stops the web server', null), false);
  assert.equal(machineNeeded('it stops the web server', COPY), 'needs the machine: it stops the web server');
  assert.throws(() => machineNeeded('', null), /reason/);
});

test('a browser opens a live copy\'s own hosts over https alone', () => {
  const opens = opensOn({ live: true, origin: { ...COPY.origins, mail: COPY.mailbox } });
  assert.equal(opens(new URL('https://acme.example/en/about')), true);
  assert.equal(opens(new URL('https://git.cms.acme.example/user/login')), true);
  assert.equal(opens(new URL('blob:https://cms.acme.example/1')), true);
  assert.equal(opens(new URL('data:text/plain,a')), true);
  assert.equal(opens(new URL('http://acme.example/')), false, 'over http');
  assert.equal(opens(new URL('https://acme.example:8443/')), false, 'at another port');
  assert.equal(opens(new URL('https://www.example/')), false, 'another host');
  assert.equal(opens(new URL('http://localhost:4000/')), false, 'a local name');
  assert.equal(opens(new URL('http://127.0.0.1:40125/api')), false, 'the mailbox, which is the test\'s alone');
});

test('a browser opens a local copy\'s hosts at any local name, as it goes by any', () => {
  const opens = opensOn({ origin: { site: 'http://acme.localhost:4001' } });
  assert.equal(opens(new URL('http://acme.localhost:4001/')), true);
  assert.equal(opens(new URL('http://localhost:4002/')), true);
  assert.equal(opens(new URL('https://acme.example/')), false);
});
