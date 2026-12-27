// Matomo's own tracker, which puts a visit's time of day before consent in a time zone: the one an
// Admin gives in the Tag manager settings, else the one the site declares, and UTC with a warning
// where neither is given (ADR 0050).

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { pageTracker } from '../src/astro/tag-manager.js';

const TRACKER = { manager: 'Matomo', address: 'https://matomo.example.com/', site: 3 };
const DEPARTURE = { departure: 'statisticsWithoutStorageBeforeConsent', reason: 'We count every visit.', privacySignals: 'stop' };

// The tracker a launched build gives, the Tag manager settings `given`, on a site in `siteTimeZone`,
// with what it warns.
function tracked(given, siteTimeZone) {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-tracker-${process.pid}-`));
  try {
    writeFileSync(join(folder, 'settings.json'), JSON.stringify({ tagManager: { ...TRACKER, ...given } }));
    writeFileSync(join(folder, 'consent.json'), JSON.stringify({ services: [{ id: 'matomo' }], departures: [DEPARTURE] }));
    const warnings = [];
    const environment = { KONZILO_LAUNCHED: '1', KONZILO_ORIGIN: 'https://www.example.com' };
    const tracker = pageTracker({ command: 'build', base: '/', environment, folder, siteTimeZone, warn: (message) => warnings.push(message) });
    return { timeZone: tracker.timeZone, warnings };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

test('takes the site\'s time zone where the Tag manager settings give none, and the Admin\'s where they give one', () => {
  assert.deepEqual(tracked({}, 'Europe/Stockholm'), { timeZone: 'Europe/Stockholm', warnings: [] });
  assert.deepEqual(tracked({ timeZone: 'Europe/Paris' }, 'Europe/Stockholm'), { timeZone: 'Europe/Paris', warnings: [] });
  assert.deepEqual(tracked({ timeZone: '' }, 'Europe/Stockholm'), { timeZone: 'Europe/Stockholm', warnings: [] });
});

test('warns only where neither the settings nor the site give a time zone, and counts in UTC then', () => {
  const { timeZone, warnings } = tracked({}, 'UTC');
  assert.equal(timeZone, null);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /without a time zone for Matomo, so such a visit has its time of day in UTC/);
  const unknown = tracked({ timeZone: 'Europe/Stockholmm' }, 'Europe/Stockholm');
  assert.equal(unknown.timeZone, 'Europe/Stockholm');
  assert.match(unknown.warnings[0], /Europe\/Stockholmm, which this build does not know, so a visit counted before consent has its time of day in Europe\/Stockholm/);
});
