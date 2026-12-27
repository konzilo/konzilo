// The nodes of a page's structured data that a type's mapped fields give (ADR 0089): a vacancy's
// JobPosting, which its page names as its main entity, with every property a field may give, its
// place an office as a Place with its name and postal address, a Place in the post's own fields
// or remote work; an office's LocalBusiness, on the vacancy's page and on its own; what is left out when a field is empty or a
// chosen office is not there; and the offices a page's lists show joining its graph once it is
// drawn, with the build log's line for an office no page's graph holds.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { describe, test } from 'node:test';
import { headTags } from '../src/astro/search-and-sharing.js';
import { headWrote, officesOnNoPage, PLACED_OFFICES, placedOffices, withListedOffices, withPageRecord, listedOffices } from '../src/astro/page-graph.js';
import { siteDescription } from '../src/site-description.js';

const ORIGIN = 'https://www.example.com';
const HOME = `${ORIGIN}/`;
const PUBLISHER = { '@id': `${HOME}#publisher` };

const officeFields = {
  image: {},
  name: { label: 'Name', type: 'string', control: 'text' },
  street: { label: 'Street', type: 'string', control: 'text' },
  postcode: { label: 'Postcode', type: 'string', control: 'text' },
  city: { label: 'City', type: 'string', control: 'text' },
  region: { label: 'Region', type: 'string', control: 'text' },
  country: { label: 'Country', type: 'string', control: 'country' },
  phone: { label: 'Telephone', type: 'string', control: 'text' },
  mail: { label: 'Email', type: 'string', control: 'text' },
};
const officeMapping = { name: 'name', address: { streetAddress: 'street', postalCode: 'postcode', addressLocality: 'city', addressRegion: 'region', addressCountry: 'country' }, telephone: 'phone', email: 'mail', image: 'image' };

const site = siteDescription({
  language: 'sv_SE',
  timeZone: 'Europe/Stockholm',
  images: { smallestWidth: 400, displayWidth: 1280 },
  types: {
    vacancy: {
      label: 'Vacancy', plural: 'Vacancies', collection: 'vacancies', address: '/jobs/{slug}/', elements: ['paragraph'], structuredDataTypes: ['JobPosting'],
      fields: {
        date: {},
        headline: {},
        lastDay: { label: 'Last day', type: 'date', control: 'date' },
        office: { label: 'Office', type: 'post', control: 'post', postTypes: ['office', 'branch'] },
        hall: { label: 'Hall', type: 'string', control: 'text' },
        city: { label: 'City', type: 'string', control: 'text' },
        country: { label: 'Country', type: 'string', control: 'country' },
        employment: { label: 'Employment', type: 'string', control: 'select', options: [{ value: 'full', schema: 'FULL_TIME' }, { value: 'part', schema: 'PART_TIME' }] },
        remote: { label: 'Remote', type: 'boolean', control: 'toggle' },
        countries: { label: 'Countries', type: 'string', control: 'text' },
        currency: { label: 'Currency', type: 'string', control: 'text' },
        lowest: { label: 'Lowest', type: 'integer', control: 'number' },
        highest: { label: 'Highest', type: 'integer', control: 'number' },
        per: { label: 'Per', type: 'string', control: 'select', options: [{ value: 'month', schema: 'MONTH' }, { value: 'hour', schema: 'HOUR' }] },
        reference: { label: 'Reference', type: 'string', control: 'text' },
        direct: { label: 'Apply here', type: 'boolean', control: 'toggle' },
      },
      structuredData: {
        validThrough: 'lastDay',
        employmentType: 'employment',
        jobLocation: { office: 'office', name: 'hall', address: { addressLocality: 'city', addressCountry: 'country' } },
        jobLocationType: 'remote',
        applicantLocationRequirements: 'countries',
        baseSalary: { currency: 'currency', minValue: 'lowest', maxValue: 'highest', unitText: 'per' },
        identifier: 'reference',
        directApply: 'direct',
      },
    },
    office: { label: 'Office', plural: 'Offices', collection: 'offices', elements: ['paragraph'], structuredDataTypes: ['LocalBusiness'], fields: officeFields, structuredData: officeMapping },
    branch: { label: 'Branch', plural: 'Branches', collection: 'branches', address: '/branches/{slug}/', elements: ['paragraph'], structuredDataTypes: ['LocalBusiness'], fields: { city: { label: 'City', type: 'string', control: 'text' } }, structuredData: { address: { addressLocality: 'city' } } },
    note: { label: 'Note', plural: 'Notes', collection: 'notes', address: '/notes/{slug}/', elements: ['paragraph'], structuredDataTypes: ['BlogPosting'], fields: { date: {} } },
    event: {
      label: 'Event', plural: 'Events', collection: 'events', address: '/events/{slug}/', elements: ['paragraph'], structuredDataTypes: ['Event'],
      fields: {
        image: {},
        starts: { label: 'Starts', type: 'moment', control: 'moment' },
        ends: { label: 'Ends', type: 'moment', control: 'moment' },
        state: { label: 'Status', type: 'string', control: 'select', options: [{ value: 'on', schema: 'EventScheduled' }, { value: 'off', schema: 'EventCancelled' }, { value: 'moved', schema: 'EventMovedOnline' }] },
        office: { label: 'Office', type: 'post', control: 'post', postTypes: ['office'], most: 1 },
        hall: { label: 'Hall', type: 'string', control: 'text' },
        street: { label: 'Street', type: 'string', control: 'text' },
        city: { label: 'City', type: 'string', control: 'text' },
        country: { label: 'Country', type: 'string', control: 'country' },
        stream: { label: 'Stream', type: 'string', control: 'text' },
        price: { label: 'Price', type: 'number', control: 'number' },
        currency: { label: 'Currency', type: 'string', control: 'text' },
        tickets: { label: 'Tickets', type: 'string', control: 'text' },
        sale: { label: 'Sale', type: 'string', control: 'select', options: [{ value: 'open', schema: 'InStock' }, { value: 'full', schema: 'SoldOut' }] },
        saleFrom: { label: 'Sale from', type: 'date', control: 'date' },
        speakers: { label: 'Speakers', type: 'post', control: 'post', postTypes: ['speaker'] },
      },
      structuredData: {
        startDate: 'starts',
        endDate: 'ends',
        eventStatus: 'state',
        location: { office: 'office', name: 'hall', address: { streetAddress: 'street', addressLocality: 'city', addressCountry: 'country' }, url: 'stream' },
        offers: { price: 'price', priceCurrency: 'currency', url: 'tickets', availability: 'sale', validFrom: 'saleFrom' },
        performer: 'speakers',
      },
    },
    speaker: { label: 'Speaker', plural: 'Speakers', collection: 'speakers', address: '/speakers/{slug}/', elements: ['paragraph'] },
    meetup: {
      label: 'Meetup', plural: 'Meetups', collection: 'meetups', address: '/meetups/{slug}/', elements: ['paragraph'], structuredDataTypes: ['Event'],
      fields: {
        starts: { label: 'Starts', type: 'moment', control: 'moment' },
        stream: { label: 'Stream', type: 'string', control: 'text' },
        price: { label: 'Price', type: 'number', control: 'number' },
        currency: { label: 'Currency', type: 'string', control: 'text' },
        saleAt: { label: 'On sale at', type: 'moment', control: 'moment' },
      },
      structuredData: { startDate: 'starts', location: { url: 'stream' }, offers: { price: 'price', priceCurrency: 'currency', validFrom: 'saleAt' } },
    },
  },
});

const stockholm = {
  id: 'stockholm',
  collection: 'offices',
  body: '',
  data: { title: 'Stockholm office', name: 'Konzilo Stockholm', street: 'Sveavägen 1', postcode: '111 57', city: 'Stockholm', region: 'Stockholms län', country: 'SE', phone: '+46 8 123 45', mail: 'stockholm@example.com', image: { src: 'office.jpg', alt: 'The office' } },
};
const malmo = { id: 'malmo', collection: 'offices', body: '', data: { title: 'Malmö', city: 'Malmö' } };
const lund = { id: 'lund', collection: 'branches', body: '', data: { title: 'Lund', city: 'Lund' } };
const ada = { id: 'ada', collection: 'speakers', body: '', data: { title: 'Ada Lind' } };
const ines = { id: 'ines', collection: 'speakers', body: '', data: { title: 'Ines Holm' } };
const entries = { 'offices/stockholm': stockholm, 'offices/malmo': malmo, 'branches/lund': lund, 'speakers/ada': ada, 'speakers/ines': ines };

const chosen = (entry, url = null) => ({ title: entry.data.title, url, file: `${entry.collection}/${entry.id}.md` });

const vacancy = (data = {}) => ({ id: 'engineer', collection: 'vacancies', body: 'We build.', data: { title: 'Engineer', headline: 'Come build with us', date: new Date('2026-12-01T08:00:00Z'), ...data } });

const settings = (publisher = { name: 'Konzilo AB' }) => ({ title: 'Konzilo', search: { separator: '–', publisher } });

// The graph of a post's page, as the head writes it.
async function graphOf(entry, path, { publisher } = {}) {
  const astro = {
    getImage: async ({ src }) => ({ src: `/_astro/${src}`, attributes: { width: 800, height: 600 } }),
    getEntries: async () => [],
    getEntry: async (collection, id) => entries[`${collection}/${id}`],
    bodyOf: async (one) => `<p>${one.body}</p><script>x()</script>`,
  };
  const tags = await headTags({ entry, path, settings: settings(publisher), site, origin: ORIGIN, locale: 'sv_SE', languageTag: 'sv-SE' }, astro);
  return { graph: JSON.parse(tags.at(-1).text)['@graph'], tags };
}

const node = (graph, type) => graph.find((one) => one['@type'] === type);

// An office as a place, as Google's guides ask of a job posting's and an event's place: a Place
// with the office's name and postal address, as its own node gives them.
const STOCKHOLM_PLACE = { '@type': 'Place', name: 'Konzilo Stockholm', address: { '@type': 'PostalAddress', streetAddress: 'Sveavägen 1', postalCode: '111 57', addressLocality: 'Stockholm', addressRegion: 'Stockholms län', addressCountry: 'SE' } };
const LUND_PLACE = { '@type': 'Place', name: 'Lund', address: { '@type': 'PostalAddress', addressLocality: 'Lund' } };

describe('a vacancy whose type offers JobPosting', () => {
  test('gives a JobPosting its page names as its main entity, at its office, with what the core fills and its fields give', async () => {
    const { graph, tags } = await graphOf(vacancy({ lastDay: new Date('2027-01-31T00:00:00Z'), employment: 'full', office: chosen(stockholm) }), '/jobs/engineer/');
    const page = node(graph, 'WebPage');
    assert.deepEqual(page.mainEntity, { '@id': `${ORIGIN}/jobs/engineer/#jobposting` });
    assert.deepEqual(node(graph, 'JobPosting'), {
      '@type': 'JobPosting',
      '@id': `${ORIGIN}/jobs/engineer/#jobposting`,
      title: 'Come build with us',
      description: '<p>We build.</p>',
      datePosted: '2026-12-01T08:00:00Z',
      validThrough: '2027-01-31T22:59:59Z',
      employmentType: 'FULL_TIME',
      hiringOrganization: PUBLISHER,
      jobLocation: STOCKHOLM_PLACE,
    });
    assert.deepEqual(node(graph, 'LocalBusiness'), {
      '@type': 'LocalBusiness',
      '@id': `${HOME}#office-stockholm`,
      name: 'Konzilo Stockholm',
      image: { '@type': 'ImageObject', url: `${ORIGIN}/_astro/office.jpg`, contentUrl: `${ORIGIN}/_astro/office.jpg`, width: 800, height: 600, caption: 'The office' },
      address: { '@type': 'PostalAddress', streetAddress: 'Sveavägen 1', postalCode: '111 57', addressLocality: 'Stockholm', addressRegion: 'Stockholms län', addressCountry: 'SE' },
      telephone: '+46 8 123 45',
      email: 'stockholm@example.com',
      parentOrganization: PUBLISHER,
    });
    assert.equal(tags.find((one) => one.attributes?.property === 'og:type').attributes.content, 'website');
  });

  test('gives each property a field may give, and every office chosen and a place in its own fields as its places', async () => {
    const { graph } = await graphOf(vacancy({ office: [chosen(stockholm), chosen(lund, '/branches/lund/')], hall: 'Hall A', city: 'Lund', country: 'SE', currency: 'SEK', lowest: 40000, highest: 50000, per: 'month', reference: 'J-12', direct: true, employment: 'part' }), '/jobs/engineer/');
    const posting = node(graph, 'JobPosting');
    assert.deepEqual(posting.jobLocation, [
      STOCKHOLM_PLACE,
      LUND_PLACE,
      { '@type': 'Place', name: 'Hall A', address: { '@type': 'PostalAddress', addressLocality: 'Lund', addressCountry: 'SE' } },
    ]);
    assert.deepEqual(posting.baseSalary, { '@type': 'MonetaryAmount', currency: 'SEK', value: { '@type': 'QuantitativeValue', minValue: 40000, maxValue: 50000, unitText: 'MONTH' } });
    assert.deepEqual(posting.identifier, { '@type': 'PropertyValue', name: 'Konzilo AB', value: 'J-12' });
    assert.equal(posting.directApply, true);
    assert.equal(posting.employmentType, 'PART_TIME');
    assert.equal(posting.validThrough, undefined, 'an empty optional field leaves its property out');
    assert.deepEqual(node(graph.filter((one) => one['@id'] === `${HOME}#office-lund`), 'LocalBusiness'), {
      '@type': 'LocalBusiness', '@id': `${HOME}#office-lund`, name: 'Lund', url: `${ORIGIN}/branches/lund/`, address: { '@type': 'PostalAddress', addressLocality: 'Lund' }, parentOrganization: PUBLISHER,
    }, 'an office with no field mapped to its name takes its title');
    assert.deepEqual(graph.filter((one) => one['@type'] === 'LocalBusiness').map((one) => one['@id']), [`${HOME}#office-stockholm`, `${HOME}#office-lund`], 'each office keeps its own node beside the job posting');
  });

  test('at an office and remote gives the office as a Place beside TELECOMMUTE, its own node on the page', async () => {
    const { graph } = await graphOf(vacancy({ office: chosen(malmo), remote: true, countries: 'Sweden' }), '/jobs/engineer/');
    const posting = node(graph, 'JobPosting');
    assert.deepEqual(posting.jobLocation, { '@type': 'Place', name: 'Malmö', address: { '@type': 'PostalAddress', addressLocality: 'Malmö' } });
    assert.equal(posting.jobLocationType, 'TELECOMMUTE');
    assert.equal(node(graph, 'LocalBusiness')['@id'], `${HOME}#office-malmo`);
  });

  test('a remote vacancy gives TELECOMMUTE with the countries it accepts applicants from', async () => {
    const { graph } = await graphOf(vacancy({ remote: true, countries: 'Sweden, Norway\nDenmark' }), '/jobs/engineer/');
    const posting = node(graph, 'JobPosting');
    assert.equal(posting.jobLocationType, 'TELECOMMUTE');
    assert.deepEqual(posting.applicantLocationRequirements, ['Sweden', 'Norway', 'Denmark'].map((name) => ({ '@type': 'Country', name })));
    assert.equal(posting.jobLocation, undefined);
    assert.equal(node(graph, 'LocalBusiness'), undefined);
  });

  test('one whose chosen office the build has not, deleted or a draft, has no JobPosting while it has no place, and gets it back with the office', async () => {
    // The intake leaves such a choice out of the content file, with the chosen post's warning.
    for (const data of [{}, { office: chosen({ id: 'gone', collection: 'offices', data: { title: 'Gone' } }) }]) {
      const { graph } = await graphOf(vacancy(data), '/jobs/engineer/');
      assert.equal(node(graph, 'JobPosting'), undefined);
      assert.equal(node(graph, 'WebPage').mainEntity, undefined);
    }
    assert.ok(node((await graphOf(vacancy({ office: chosen(malmo) }), '/jobs/engineer/')).graph, 'JobPosting'));
  });

  test('one past its last day builds as before, its validThrough in the past', async () => {
    const { graph } = await graphOf(vacancy({ lastDay: new Date('2020-06-30T00:00:00Z'), office: chosen(malmo) }), '/jobs/engineer/');
    assert.equal(node(graph, 'JobPosting').validThrough, '2020-06-30T21:59:59Z');
  });

  test('an office a Person publishes names no parent', async () => {
    const { graph } = await graphOf(vacancy({ office: chosen(malmo) }), '/jobs/engineer/', { publisher: { kind: 'Person', name: 'Ada' } });
    assert.equal(node(graph, 'LocalBusiness').parentOrganization, undefined);
    assert.deepEqual(node(graph, 'JobPosting').hiringOrganization, PUBLISHER, 'a Person still stands as the hiring organisation');
  });
});

const event = (data = {}) => ({ id: 'lanterns', collection: 'events', body: 'Lanterns by the water.', data: { title: 'Lantern night', seo: { description: 'An evening of lanterns.' }, starts: new Date('2027-02-05T17:30:00Z'), ...data } });
const EVENT = `${ORIGIN}/events/lanterns/#event`;
const SCHEMA = 'https://schema.org/';

describe('an event whose type offers Event', () => {
  test('in a hall and online gives an Event its page names as its main entity, with what the core fills and every property its fields give', async () => {
    const { graph, tags } = await graphOf(event({
      image: { src: 'lanterns.jpg', alt: 'Lanterns' },
      ends: new Date('2027-02-05T21:00:00Z'),
      state: 'on',
      hall: 'The Glasshouse',
      street: 'Strandvägen 3',
      city: 'Stockholm',
      country: 'SE',
      stream: 'https://stream.example.com/lanterns',
      price: 150,
      currency: 'SEK',
      tickets: 'https://tickets.example.com/lanterns',
      sale: 'open',
      saleFrom: new Date('2027-01-10T00:00:00Z'),
      speakers: [chosen(ada, '/speakers/ada/'), chosen(ines, '/speakers/ines/')],
    }), '/events/lanterns/');
    assert.deepEqual(node(graph, 'WebPage').mainEntity, { '@id': EVENT });
    assert.deepEqual(node(graph, 'Event'), {
      '@type': 'Event',
      '@id': EVENT,
      name: 'Lantern night',
      description: 'An evening of lanterns.',
      image: { '@id': `${ORIGIN}/events/lanterns/#primaryimage` },
      startDate: '2027-02-05T17:30:00Z',
      endDate: '2027-02-05T21:00:00Z',
      eventStatus: `${SCHEMA}EventScheduled`,
      eventAttendanceMode: `${SCHEMA}MixedEventAttendanceMode`,
      location: [
        { '@type': 'Place', name: 'The Glasshouse', address: { '@type': 'PostalAddress', streetAddress: 'Strandvägen 3', addressLocality: 'Stockholm', addressCountry: 'SE' } },
        { '@type': 'VirtualLocation', url: 'https://stream.example.com/lanterns' },
      ],
      organizer: PUBLISHER,
      offers: { '@type': 'Offer', price: 150, priceCurrency: 'SEK', url: 'https://tickets.example.com/lanterns', availability: `${SCHEMA}InStock`, validFrom: '2027-01-09T23:00:00Z' },
      performer: [{ '@type': 'Person', name: 'Ada Lind', url: `${ORIGIN}/speakers/ada/` }, { '@type': 'Person', name: 'Ines Holm', url: `${ORIGIN}/speakers/ines/` }],
    });
    assert.equal(node(graph, 'LocalBusiness'), undefined);
    assert.equal(tags.find((one) => one.attributes?.property === 'og:type').attributes.content, 'website');
  });

  test('in a hall alone is offline, its place a Place with its PostalAddress, its empty optional fields left out', async () => {
    const posted = node((await graphOf(event({ hall: 'The Glasshouse', city: 'Stockholm' }), '/events/lanterns/')).graph, 'Event');
    assert.deepEqual(posted, {
      '@type': 'Event',
      '@id': EVENT,
      name: 'Lantern night',
      description: 'An evening of lanterns.',
      startDate: '2027-02-05T17:30:00Z',
      eventAttendanceMode: `${SCHEMA}OfflineEventAttendanceMode`,
      location: { '@type': 'Place', name: 'The Glasshouse', address: { '@type': 'PostalAddress', addressLocality: 'Stockholm' } },
      organizer: PUBLISHER,
    });
  });

  test('online alone is online, its place a VirtualLocation', async () => {
    const posted = node((await graphOf(event({ stream: 'https://stream.example.com/lanterns' }), '/events/lanterns/')).graph, 'Event');
    assert.equal(posted.eventAttendanceMode, `${SCHEMA}OnlineEventAttendanceMode`);
    assert.deepEqual(posted.location, { '@type': 'VirtualLocation', url: 'https://stream.example.com/lanterns' });
  });

  test('at an office is offline, its place the office as a Place with its name and address, whose own node the page holds', async () => {
    const { graph } = await graphOf(event({ office: chosen(stockholm), speakers: [chosen(ada)] }), '/events/lanterns/');
    const posted = node(graph, 'Event');
    assert.equal(posted.eventAttendanceMode, `${SCHEMA}OfflineEventAttendanceMode`);
    assert.deepEqual(posted.location, STOCKHOLM_PLACE);
    assert.deepEqual(posted.performer, { '@type': 'Person', name: 'Ada Lind', url: `${ORIGIN}/speakers/ada/` }, 'one performer, by its title as it is now, and its page');
    assert.equal(node(graph, 'LocalBusiness')['@id'], `${HOME}#office-stockholm`);
  });

  test('moved online with its online address is online, that address its one place, and holds no office', async () => {
    const { graph } = await graphOf(event({ state: 'moved', office: chosen(stockholm), hall: 'The Glasshouse', city: 'Stockholm', stream: 'https://stream.example.com/lanterns' }), '/events/lanterns/');
    const posted = node(graph, 'Event');
    assert.equal(posted.eventStatus, `${SCHEMA}EventMovedOnline`);
    assert.equal(posted.eventAttendanceMode, `${SCHEMA}OnlineEventAttendanceMode`);
    assert.deepEqual(posted.location, { '@type': 'VirtualLocation', url: 'https://stream.example.com/lanterns' });
    assert.equal(node(graph, 'LocalBusiness'), undefined);
  });

  test('moved online without an online address keeps its places and the mode they give', async () => {
    const { graph } = await graphOf(event({ state: 'moved', office: chosen(stockholm) }), '/events/lanterns/');
    const posted = node(graph, 'Event');
    assert.equal(posted.eventStatus, `${SCHEMA}EventMovedOnline`);
    assert.equal(posted.eventAttendanceMode, `${SCHEMA}OfflineEventAttendanceMode`);
    assert.deepEqual(posted.location, STOCKHOLM_PLACE);
    assert.equal(node(graph, 'LocalBusiness')['@id'], `${HOME}#office-stockholm`);
  });

  test('at an office, in a hall and online is mixed, its places the office first, then the hall, then the online address', async () => {
    const { graph } = await graphOf(event({ office: chosen(stockholm), hall: 'The Glasshouse', city: 'Stockholm', stream: 'https://stream.example.com/lanterns' }), '/events/lanterns/');
    const posted = node(graph, 'Event');
    assert.equal(posted.eventAttendanceMode, `${SCHEMA}MixedEventAttendanceMode`);
    assert.deepEqual(posted.location, [
      STOCKHOLM_PLACE,
      { '@type': 'Place', name: 'The Glasshouse', address: { '@type': 'PostalAddress', addressLocality: 'Stockholm' } },
      { '@type': 'VirtualLocation', url: 'https://stream.example.com/lanterns' },
    ]);
    assert.equal(node(graph, 'LocalBusiness')['@id'], `${HOME}#office-stockholm`);
  });

  test('whose chosen office the build has not, deleted or a draft, has no Event while it has no place', async () => {
    for (const data of [{}, { office: chosen({ id: 'gone', collection: 'offices', data: { title: 'Gone' } }) }]) {
      const { graph } = await graphOf(event(data), '/events/lanterns/');
      assert.equal(node(graph, 'Event'), undefined);
      assert.equal(node(graph, 'WebPage').mainEntity, undefined);
    }
  });

  test('an offer with neither its price nor its currency, and a performer no longer there, are left out', async () => {
    const posted = node((await graphOf(event({ stream: 'https://stream.example.com/', price: 150, speakers: [chosen({ id: 'gone', collection: 'speakers', data: { title: 'Gone' } })] }), '/events/lanterns/')).graph, 'Event');
    assert.equal(posted.offers, undefined);
    assert.equal(posted.performer, undefined);
  });

  test('a free event\'s offer has its price 0', async () => {
    const posted = node((await graphOf(event({ stream: 'https://stream.example.com/', price: 0, currency: 'SEK' }), '/events/lanterns/')).graph, 'Event');
    assert.deepEqual(posted.offers, { '@type': 'Offer', price: 0, priceCurrency: 'SEK' });
  });

  test('an offer on sale from a moment gives that moment, not its day\'s first', async () => {
    const meetup = { id: 'lanterns', collection: 'meetups', body: '', data: { title: 'Lantern talk', starts: new Date('2027-02-05T17:30:00Z'), stream: 'https://stream.example.com/', price: 50, currency: 'SEK', saleAt: new Date('2027-01-10T08:15:00Z') } };
    const posted = node((await graphOf(meetup, '/meetups/lanterns/')).graph, 'Event');
    assert.deepEqual(posted.offers, { '@type': 'Offer', price: 50, priceCurrency: 'SEK', validFrom: '2027-01-10T08:15:00Z' });
  });
});

describe('an office', () => {
  test('of a type with an address is its own page\'s main entity', async () => {
    const { graph } = await graphOf(lund, '/branches/lund/');
    assert.deepEqual(node(graph, 'WebPage').mainEntity, { '@id': `${HOME}#office-lund` });
    assert.equal(node(graph, 'LocalBusiness').url, `${ORIGIN}/branches/lund/`);
  });

  test('stands on no article\'s page', async () => {
    const { graph } = await graphOf({ id: 'tide', collection: 'notes', body: 'The tide.', data: { title: 'Tide', date: new Date('2026-10-05T06:00:00Z') } }, '/notes/tide/');
    assert.equal(node(graph, 'LocalBusiness'), undefined);
    assert.equal(node(graph, 'WebPage').mainEntity, undefined);
  });

  test('a page\'s lists put the offices they show in its graph once it is drawn, each once, and the log names an office on no page', async () => {
    const officeType = site.types.office;
    const html = await withPageRecord(async (record) => {
      const { tags } = await graphOf({ id: 'tide', collection: 'notes', body: 'The tide.', data: { title: 'Tide', date: new Date('2026-10-05T06:00:00Z') } }, '/notes/tide/');
      listedOffices([{ entry: stockholm, type: officeType }, { entry: stockholm, type: officeType }]);
      return withListedOffices(`<html><head><script type="application/ld+json">${tags.at(-1).text}</script></head></html>`, record);
    });
    const graph = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)[1])['@graph'];
    assert.deepEqual(graph.filter((one) => one['@type'] === 'LocalBusiness').map((one) => one['@id']), [`${HOME}#office-stockholm`]);
    const folder = mkdtempSync(join(tmpdir(), `konzilo-offices-${process.pid}-`));
    try {
      mkdirSync(join(folder, 'offices'));
      writeFileSync(join(folder, 'offices/stockholm.md'), '---\ntitle: "Stockholm office"\n---\n');
      writeFileSync(join(folder, 'offices/malmo.md'), '---\ntitle: "Malmö"\n---\n');
      assert.deepEqual(officesOnNoPage(folder, [officeType], new Set(['offices/stockholm.md'])), ['the office ‘Malmö’ (offices/malmo.md) is published, but no page lists it, chooses it as a place or is its own page, so no page’s structured data holds it']);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  // A build may draw its pages in workers of their own (ADR 0005), each with its own copy of the
  // module: each worker writes what its pages' graphs held into the folder the build names, which
  // the build's own thread reads beside what it drew itself.
  test('counts an office a page drawn in a worker of the build\'s own placed, for the log of offices on no page', async () => {
    const folder = mkdtempSync(join(tmpdir(), `konzilo-placed-${process.pid}-`));
    const before = process.env[PLACED_OFFICES];
    process.env[PLACED_OFFICES] = folder;
    try {
      headWrote(() => ({}), [], ['offices/stockholm.md']);
      const module = new URL('../src/astro/page-graph.js', import.meta.url).href;
      const worker = new Worker(new URL(`data:text/javascript,${encodeURIComponent(`const { headWrote } = await import(${JSON.stringify(module)}); headWrote(() => ({}), [], ['offices/malmo.md', 'offices/malmo.md']);`)}`));
      await new Promise((done, failed) => worker.once('exit', done).once('error', failed));
      const placed = placedOffices();
      assert.ok(placed.has('offices/stockholm.md') && placed.has('offices/malmo.md'), [...placed].join(', '));
    } finally {
      if (before === undefined) delete process.env[PLACED_OFFICES];
      else process.env[PLACED_OFFICES] = before;
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test('a page\'s lists put the offices they show in the head\'s graph, past a site\'s own JSON-LD before it, which stays as it was', async () => {
    const own = '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Lantern"}</script>';
    const html = await withPageRecord(async (record) => {
      const { tags } = await graphOf({ id: 'tide', collection: 'notes', body: 'The tide.', data: { title: 'Tide', date: new Date('2026-10-05T06:00:00Z') } }, '/notes/tide/');
      listedOffices([{ entry: stockholm, type: site.types.office }]);
      return withListedOffices(`<html><head>${own}<script type="application/ld+json">${tags.at(-1).text}</script></head></html>`, record);
    });
    assert.ok(html.startsWith(`<html><head>${own}`));
    const graph = JSON.parse(/<\/script><script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)[1])['@graph'];
    assert.deepEqual(graph.filter((one) => one['@type'] === 'LocalBusiness').map((one) => one['@id']), [`${HOME}#office-stockholm`]);
  });
});
