// Launch (ADR 0050): the builder hands each build KONZILO_LAUNCHED where the server's settings say the
// site is launched, beside KONZILO_ORIGIN, so that a release built for the launched domain loads
// the tag manager the site settings choose, and no other release does. A real build with the
// setting loads it in tag-manager-client.test.js; the server test proves the whole on a server.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { isLaunched, launchedOf, pageTagManager } from '../src/astro/tag-manager.js';
import { siteCommands } from '../src/build/site-commands.js';

const MATOMO = { manager: 'Matomo Tag Manager', address: 'https://matomo.example.com/', container: 'aBcD1234' };

// The tag manager a page of a public build loads, whose environment the builder's `environment`
// gives it.
function loaded(environment) {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-launch-${process.pid}-`));
  try {
    writeFileSync(join(folder, 'settings.json'), JSON.stringify({ tagManager: MATOMO }));
    writeFileSync(join(folder, 'consent.json'), JSON.stringify({ services: [{ id: 'matomo' }], departures: [] }));
    const build = { PATH: '/usr/bin', KONZILO_ORIGIN: 'https://example.org', ...launchedOf(environment) };
    return pageTagManager({ command: 'build', base: '/', environment: build, folder });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

test('hands a build the launch where the server says the site is launched, and the tag manager loads', () => {
  assert.deepEqual(launchedOf({ KONZILO_LAUNCHED: '1' }), { KONZILO_LAUNCHED: '1' });
  assert.equal(isLaunched({ KONZILO_LAUNCHED: '1' }), true);
  assert.equal(loaded({ KONZILO_LAUNCHED: '1' })?.service, 'matomo');
});

test('hands a build no launch where the server says none, and no tag manager loads', () => {
  for (const environment of [{}, { KONZILO_LAUNCHED: '' }, { KONZILO_LAUNCHED: '0' }]) {
    assert.deepEqual(launchedOf(environment), {}, JSON.stringify(environment));
    assert.equal(isLaunched(environment), false, JSON.stringify(environment));
    assert.equal(loaded(environment), null, JSON.stringify(environment));
  }
});

test('hands each build its launch beside its origin, in the builder and in a trial build alike', () => {
  const env = { PATH: '/usr/bin', KONZILO_ORIGIN: 'https://example.org', KONZILO_ADMIN_ORIGIN: 'https://admin.example.org' };
  const environmentOf = (more) => siteCommands({ work: '/work', limit: 1000, env: { ...env, ...more } }).environment;
  assert.equal(environmentOf({ KONZILO_LAUNCHED: '1' }).KONZILO_LAUNCHED, '1');
  assert.equal(environmentOf({ KONZILO_LAUNCHED: '1' }).KONZILO_ORIGIN, 'https://example.org');
  assert.equal('KONZILO_LAUNCHED' in environmentOf({ KONZILO_LAUNCHED: '' }), false);
  // Nothing else of the program's own environment reaches the site's build.
  assert.equal('KONZILO_OTHER' in environmentOf({ KONZILO_OTHER: '1' }), false);
});
