// The event fixture's static build (tests/lib/event-site.js, ADR 0089), in a zone far from the
// site's: an event's page holds its Event, named as the page's main entity, in a hall a Place with
// its PostalAddress and offline, online a VirtualLocation, at an office a Place with the office's
// name and postal address, beside the office's own node; its start and end in UTC; and none where its chosen office was left out. Its page
// shows its start by longMoment() in the site's zone, whatever zone the build runs in.

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { ORIGIN } from './lib/astro.js';
import { buildEventSite } from './lib/event-site.js';

const HOME = `${ORIGIN}/`;
const SCHEMA = 'https://schema.org/';
const node = (graph, type) => graph.find((one) => one['@type'] === type);

describe('the event fixture, built in Los Angeles', () => {
  let built;
  before(() => {
    built = buildEventSite({ processZone: 'America/Los_Angeles' });
  });
  after(() => built?.remove());

  test('builds', () => {
    assert.equal(built.result.status, 0, built.result.stderr + built.result.stdout);
  });

  test('an event in a hall gives its Event, offline, with every property its fields give, in UTC', () => {
    const graph = built.graph('events/lanterns');
    const url = `${ORIGIN}/events/lanterns/`;
    assert.deepEqual(node(graph, 'WebPage').mainEntity, { '@id': `${url}#event` });
    assert.deepEqual(node(graph, 'Event'), {
      '@type': 'Event',
      '@id': `${url}#event`,
      name: 'Lantern night',
      description: 'Lanterns by the water.',
      startDate: '2027-02-05T17:30:00Z',
      endDate: '2027-02-05T21:00:00Z',
      eventStatus: `${SCHEMA}EventScheduled`,
      eventAttendanceMode: `${SCHEMA}OfflineEventAttendanceMode`,
      location: { '@type': 'Place', name: 'The Glasshouse', address: { '@type': 'PostalAddress', streetAddress: 'Strandvägen 3', postalCode: '114 56', addressLocality: 'Stockholm', addressCountry: 'SE' } },
      organizer: { '@id': `${HOME}#publisher` },
      offers: { '@type': 'Offer', price: 150, priceCurrency: 'SEK', url: 'https://tickets.example.com/lanterns', availability: `${SCHEMA}InStock` },
      performer: [{ '@type': 'Person', name: 'Ada Lind', url: `${ORIGIN}/speakers/ada/` }, { '@type': 'Person', name: 'Ines Holm', url: `${ORIGIN}/speakers/ines/` }],
    });
    assert.equal(node(graph, 'LocalBusiness'), undefined);
  });

  test('an event online gives a VirtualLocation, online', () => {
    const event = node(built.graph('events/webinar'), 'Event');
    assert.deepEqual(event.location, { '@type': 'VirtualLocation', url: 'https://stream.example.com/tides' });
    assert.equal(event.eventAttendanceMode, `${SCHEMA}OnlineEventAttendanceMode`);
    assert.equal(event.eventStatus, `${SCHEMA}EventMovedOnline`);
    assert.equal(event.startDate, '2027-06-10T11:00:00Z');
  });

  test('an event at an office gives the office as a Place with its name and address, offline, and the page holds the office\'s own node', () => {
    const graph = built.graph('events/open-house');
    const event = node(graph, 'Event');
    assert.deepEqual(event.location, { '@type': 'Place', name: 'Stockholm', address: { '@type': 'PostalAddress', streetAddress: 'Sveavägen 1', addressLocality: 'Stockholm' } });
    assert.equal(event.eventAttendanceMode, `${SCHEMA}OfflineEventAttendanceMode`);
    assert.deepEqual(node(graph, 'LocalBusiness'), { '@type': 'LocalBusiness', '@id': `${HOME}#office-stockholm`, name: 'Stockholm', address: { '@type': 'PostalAddress', streetAddress: 'Sveavägen 1', addressLocality: 'Stockholm' }, parentOrganization: { '@id': `${HOME}#publisher` } });
  });

  test('an event whose chosen office the intake left out holds no Event', () => {
    const graph = built.graph('events/moved');
    assert.equal(node(graph, 'Event'), undefined);
    assert.equal(node(graph, 'WebPage').mainEntity, undefined);
  });

  test('an event\'s page shows its start by longMoment() in the site\'s zone, not the build\'s', () => {
    const shown = (path) => /<time class="starts" datetime="([^"]+)">([^<]+)<\/time>/.exec(built.html(path)).slice(1);
    assert.deepEqual(shown('events/lanterns'), ['2027-02-05T17:30:00.000Z', '5 February 2027 at 18:30']);
    assert.deepEqual(shown('events/webinar'), ['2027-06-10T11:00:00.000Z', '10 June 2027 at 13:00']);
    assert.deepEqual(shown('events/open-house'), ['2027-03-01T08:00:00.000Z', '1 March 2027 at 09:00']);
  });
});
