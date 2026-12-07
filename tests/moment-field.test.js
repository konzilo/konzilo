// A field of the type `moment`, which a site's developer declares on a type: a day and a time of
// day, taken in the editor's browser's zone, named under the control, written in UTC in the content
// file, as the post's own date is, while a field of the type `date` stays a day (ADR 0083).

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { cmsConfig } from '../src/cms/config.js';
import { notedMoments } from '../src/cms/time-zone.js';
import { siteDescription } from '../src/site-description.js';
import { run, sourcePost, written } from './lib/intake.js';

const site = {
  language: 'en_GB',
  timeZone: 'Europe/Stockholm',
  types: {
    event: {
      label: 'Event',
      plural: 'Events',
      collection: 'events',
      address: '/events/{slug}/',
      elements: ['paragraph'],
      fields: {
        date: {},
        starts: { label: 'Starts', type: 'moment', control: 'moment', required: true },
        ends: { label: 'Ends', type: 'moment', control: 'moment' },
      },
    },
  },
};

const event = (fields) => sourcePost({ title: 'Lantern night', slug: 'lantern-night', status: 'published', starts: '2026-11-05T17:30:00Z', ...fields }, 'Text.');
const fileOf = (result) => written(result)['events/lantern-night.md'];

describe('the site description', () => {
  test('takes a field of the type moment, shown by the control moment, on a type of the site\'s own and on a built-in type', () => {
    const read = siteDescription(site);
    const starts = read.types.event.fields.find((field) => field.name === 'starts');
    assert.equal(starts.type, 'moment');
    assert.equal(starts.control, 'moment');
    assert.equal(starts.required, true);
    assert.equal(starts.translated, false, 'a moment is the same in every language');
    const article = siteDescription({ language: 'en_GB', images: { smallestWidth: 400, displayWidth: 1280 }, types: { article: { collection: 'articles', address: '/{slug}/', elements: ['paragraph'], fields: { doorsOpen: { label: 'Doors open', type: 'moment', control: 'moment' } } } } });
    assert.equal(article.types.article.fields.find((field) => field.name === 'doorsOpen').type, 'moment');
  });

  test('refuses another control for it, and a site setting of the type', () => {
    assert.throws(() => siteDescription({ ...site, types: { event: { ...site.types.event, fields: { starts: { label: 'Starts', type: 'moment', control: 'date' } } } } }), /types\.event\.fields\.starts\.control: "date" cannot show a field of the type moment, which takes moment/);
    assert.throws(() => siteDescription({ ...site, settings: { launch: { label: 'Launch', type: 'moment', control: 'moment' } } }), /settings\.launch\.type: "moment" is not one of/);
  });
});

describe('the intake', () => {
  test('writes a moment to the second in UTC, unquoted, whatever zone the source gives it in', () => {
    const result = run({ 'events/aaaaaaaaaaaa.md': event({ starts: '2026-11-05T18:30:00+01:00', ends: '2026-11-05T21:00:00.000Z' }) }, site);
    assert.deepEqual(result.refusals, []);
    assert.match(fileOf(result), /\nstarts: 2026-11-05T17:30:00Z\nends: 2026-11-05T21:00:00Z\n/);
  });

  test('leaves an empty optional moment out, and refuses an empty required one, naming the field', () => {
    const bare = run({ 'events/aaaaaaaaaaaa.md': event({ ends: '' }) }, site);
    assert.deepEqual(bare.refusals, []);
    assert.doesNotMatch(fileOf(bare), /ends/);
    const empty = run({ 'events/aaaaaaaaaaaa.md': event({ starts: null }) }, site);
    assert.deepEqual(empty.refusals.map(({ name, field }) => [name, field?.name]), [['refusal.field-required', 'starts']]);
  });

  test('refuses what is no moment, naming the field and the value', () => {
    const { refusals } = run({ 'events/aaaaaaaaaaaa.md': event({ starts: 'tonight', ends: '2026-02-30T10:00:00Z' }) }, site);
    assert.deepEqual(refusals.map(({ field, reason }) => [field.name, reason]), [
      ['starts', 'the site cannot publish ‘tonight’ as a date and time'],
      ['ends', 'the site cannot publish ‘2026-02-30T10:00:00Z’ as a date and time'],
    ]);
  });
});

describe('the form', () => {
  const place = { forgejo: 'http://localhost:4403', repository: 'lantern/source', clientId: 'the-client', site: 'http://localhost:4401' };
  const fieldOf = (config, name) => config.collections.find((one) => one.name === 'events').fields.flatMap((one) => one.fields ?? [one.field ?? one]).find((one) => one.name === name);

  test('takes a moment in the browser\'s zone, writes it in UTC, and names the zone under it, as the post\'s own date', () => {
    const config = cmsConfig(siteDescription(site), place);
    // A required field stands in a group of one of the core's, whose menu keeps it at Restore Default.
    const standing = config.collections.find((one) => one.name === 'events').fields.find((one) => one.name === 'starts');
    assert.equal(standing.widget, 'konzilo-group');
    const starts = fieldOf(config, 'starts');
    assert.equal(starts.widget, 'datetime');
    assert.equal(starts.input_timezone, 'local');
    assert.equal(starts.output_utc, true);
    assert.equal(starts.required, true);
    assert.equal(starts.label, 'Starts');
    assert.equal('time_format' in starts, false, 'a moment has its time of day');
    const noted = notedMoments(config, 'In your browser’s time zone, Europe/London, which is not the site’s, Europe/Stockholm.');
    assert.equal(fieldOf(noted, 'starts').hint, 'In your browser’s time zone, Europe/London, which is not the site’s, Europe/Stockholm.');
    assert.equal(fieldOf(noted, 'ends').hint, 'In your browser’s time zone, Europe/London, which is not the site’s, Europe/Stockholm.');
  });
});
