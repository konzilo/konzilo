// Launch (ADR 0050): the builder hands each build KONZILO_LAUNCHED where the server's settings say the
// site is launched, beside KONZILO_ORIGIN, so that a release built for the launched domain loads
// the tag manager the site settings choose, and no other release does. A real build with the
// setting loads it in tag-manager-client.test.js; the server test proves the whole on a server.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { isLaunched, launchedOf, pageTagManager } from '../src/astro/tag-manager.js';

const MATOMO = { manager: 'Matomo Tag Manager', address: 'https://matomo.example.com/', container: 'aBcD1234' };

// The tag manager a page of a public build loads, whose environment the builder's `environment`
// gives it.
function loaded(environment) {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-launch-'));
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

test('the builder hands each build its launch beside its origin', () => {
  const builder = readFileSync(new URL('../bin/konzilo-builder.js', import.meta.url), 'utf8');
  // Its origin and its launch, beside what the builder gives every build of its own: the thread
  // pool and the page workers its processors allow (src/processors.js), the launch last.
  const [line] = builder.match(/^const environment = \{.*\};$/m) ?? [''];
  assert.match(line, /^const environment = \{ PATH: process\.env\.PATH, HOME, ASTRO_TELEMETRY_DISABLED: '1', KONZILO_ORIGIN: origin, /);
  assert.match(line, /, \.\.\.launchedOf\(process\.env\) \};$/);
});
