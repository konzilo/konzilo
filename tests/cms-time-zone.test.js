// The form's moments, a post's date and a trigger's: shown and taken in the browser's time zone,
// named under the control, written in UTC, with a warning where the browser's zone is not the
// site's (ADR 0071, ADR 0076).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { cmsConfig } from '../src/cms/config.js';
import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { notedMoments, shownMoment, takenMoment, zoneNote } from '../src/cms/time-zone.js';
import { siteDescription } from '../src/site-description.js';

const declared = JSON.parse(readFileSync(new URL('../site-template/files/site-description.json', import.meta.url), 'utf8'));
const place = { forgejo: 'http://localhost:4403', repository: 'lantern/source', clientId: 'the-client', site: 'http://localhost:4401' };
const dateOf = (config) => config.collections.find((one) => one.name === 'articles').fields.flatMap((one) => one.fields ?? [one]).find((one) => one.name === 'date');

test('takes a post\'s date in the browser\'s zone and writes it in UTC, never a local time without a zone', () => {
  const date = dateOf(cmsConfig(siteDescription(declared), place));
  assert.equal(date.widget, 'datetime');
  assert.equal(date.input_timezone, 'local');
  assert.equal(date.output_utc, true);
  assert.equal('picker_utc' in date, false);
});

test('hands the editor the site\'s time zone', () => {
  assert.equal(cmsConfig(siteDescription({ ...declared, timeZone: 'Europe/Stockholm' }), place).konzilo.timeZone, 'Europe/Stockholm');
  assert.equal(cmsConfig(siteDescription(declared), place).konzilo.timeZone, 'UTC');
});

test('names the browser\'s zone under each moment, and the site\'s beside it where it is another', () => {
  useInterfaceLanguage('en');
  assert.equal(zoneNote('Europe/Stockholm', 'Europe/Stockholm'), 'In your browser’s time zone, Europe/Stockholm.');
  assert.equal(zoneNote('Europe/Stockholm', 'Europe/London'), 'In your browser’s time zone, Europe/London, which is not the site’s, Europe/Stockholm.');
  assert.equal(zoneNote('europe/stockholm', 'Europe/Stockholm'), 'In your browser’s time zone, Europe/Stockholm.', 'the same zone, written otherwise');
  assert.equal(zoneNote('Europe/Kiev', 'Europe/Kyiv'), 'In your browser’s time zone, Europe/Kyiv.', 'the same zone, by another of its names');
  try {
    useInterfaceLanguage('sv');
    assert.equal(zoneNote('Europe/Stockholm', 'Europe/London'), 'I webbläsarens tidszon, Europe/London, som inte är webbplatsens, Europe/Stockholm.');
  } finally {
    useInterfaceLanguage('en');
  }
  const noted = notedMoments(cmsConfig(siteDescription(declared), place), 'In your browser’s time zone, Europe/London.');
  assert.equal(dateOf(noted).hint, 'In your browser’s time zone, Europe/London.');
});

test('takes a trigger\'s moment entered as 09:00 in Stockholm as 08:00 UTC in winter and 07:00 UTC in summer, and shows it back', () => {
  assert.equal(takenMoment('2026-01-15T09:00', 'Europe/Stockholm'), '2026-01-15T08:00:00Z');
  assert.equal(takenMoment('2026-07-15T09:00', 'Europe/Stockholm'), '2026-07-15T07:00:00Z');
  assert.equal(takenMoment('', 'Europe/Stockholm'), '');
  assert.equal(shownMoment('2026-01-15T08:00:00Z', 'Europe/Stockholm'), '2026-01-15T09:00');
  assert.equal(shownMoment('2026-07-15T07:00:00Z', 'Europe/Stockholm'), '2026-07-15T09:00');
  assert.equal(shownMoment(undefined, 'Europe/Stockholm'), '');
});

test('keeps a moment\'s seconds where it has any, as a control that steps by the second shows them', () => {
  assert.equal(shownMoment('2027-02-11T07:00:05Z', 'Europe/Stockholm'), '2027-02-11T08:00:05');
  assert.equal(shownMoment('2027-02-11T07:00:00Z', 'Europe/Stockholm'), '2027-02-11T08:00');
  assert.equal(takenMoment('2027-02-11T08:00:05', 'Europe/Stockholm'), '2027-02-11T07:00:05Z');
  assert.equal(takenMoment('no time', 'Europe/Stockholm'), '');
});

test('shows the site\'s time zone as the default of Matomo\'s empty time zone, and none on a site that declares none', () => {
  const timeZoneOf = (config) => {
    const [settings] = config.collections.find((one) => one.name === 'settings').files;
    return settings.fields.find((one) => one.name === 'tagManager').fields.find((one) => one.name === 'timeZone');
  };
  const zoned = timeZoneOf(cmsConfig(siteDescription({ ...declared, timeZone: 'Europe/Stockholm' }), place));
  assert.equal(zoned.widget, 'konzilo-setting');
  assert.equal(zoned.field.default, 'Europe/Stockholm');
  assert.equal(timeZoneOf(cmsConfig(siteDescription(declared), place)).widget, 'string');
});
