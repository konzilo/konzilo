// A type of the site's own that offers a job posting, an event or an office, its fields mapped to
// the structured data type's properties under `structuredData` (ADR 0089): the mapping read, a
// field mapped to a required property made required, a select's option naming its schema.org value,
// and what the checker refuses, naming the type and the property; and what refuses a post's save
// beyond each field's own check.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { INTERFACE_LANGUAGES, labelIn, text } from '../src/catalogues.js';
import { structuredDataTypeText } from '../src/format/built-in-types.js';
import { requiredGroups, structuredDataProblems } from '../src/format/mapped-types.js';
import { messageIn } from '../src/refusals.js';
import { siteDescription } from '../src/site-description.js';
import { run, sourcePost, written } from './lib/intake.js';

const site = (types, extra = {}) => ({ language: 'en_GB', images: { smallestWidth: 400, displayWidth: 1280 }, types, ...extra });

const office = (extra = {}) => ({
  label: 'Office', plural: 'Offices', collection: 'offices', elements: ['paragraph'], structuredDataTypes: ['LocalBusiness'],
  fields: { city: { label: 'City', type: 'string', control: 'text' }, street: { label: 'Street', type: 'string', control: 'text' }, phone: { label: 'Telephone', type: 'string', control: 'text' }, image: {} },
  structuredData: { address: { streetAddress: 'street', addressLocality: 'city' }, telephone: 'phone', image: 'image' },
  ...extra,
});

const employment = { label: 'Employment', type: 'string', control: 'select', options: [{ value: 'full', label: { en_GB: 'Full time' }, schema: 'FULL_TIME' }, { value: 'part', schema: 'PART_TIME' }] };

const vacancy = (extra = {}) => ({
  label: 'Vacancy', plural: 'Vacancies', collection: 'vacancies', address: '/jobs/{slug}/', elements: ['paragraph'], structuredDataTypes: ['JobPosting'],
  fields: {
    date: {},
    lastDay: { label: 'Last day', type: 'date', control: 'date' },
    office: { label: 'Office', type: 'post', control: 'post', postTypes: ['office'], most: 1 },
    employment,
    remote: { label: 'Remote', type: 'boolean', control: 'toggle' },
    countries: { label: 'Countries', type: 'string', control: 'text' },
    reference: { label: 'Reference', type: 'string', control: 'text' },
  },
  structuredData: { validThrough: 'lastDay', employmentType: 'employment', jobLocation: { office: 'office' }, identifier: 'reference' },
  ...extra,
});

function refused(declared, message) {
  assert.throws(() => siteDescription(declared), (error) => error.message.includes(message), `${message}\n${(() => {
    try {
      siteDescription(declared);
      return 'read without a problem';
    } catch (error) {
      return error.message;
    }
  })()}`);
}

describe('a type that offers a job posting, an event or an office', () => {
  test('reads its mapping, each property with the field that gives it, and makes a field that alone gives a required property required', () => {
    const read = siteDescription(site({ vacancy: vacancy(), office: office() }));
    assert.deepEqual(read.types.vacancy.structuredDataTypes, ['JobPosting']);
    assert.deepEqual(read.types.vacancy.structuredData, { schema: 'JobPosting', properties: { validThrough: 'lastDay', employmentType: 'employment', jobLocation: { office: 'office' }, identifier: 'reference' } });
    const field = (type, name) => read.types[type].fields.find((one) => one.name === name);
    assert.equal(field('vacancy', 'office').required, true, 'the place');
    assert.equal(field('vacancy', 'lastDay').required, false, 'an optional property');
    assert.equal(field('office', 'city').required, true, 'an office\'s address\'s place');
    assert.equal(field('office', 'street').required, false);
    assert.deepEqual(field('vacancy', 'employment').optionSchemas, { full: 'FULL_TIME', part: 'PART_TIME' });
    assert.deepEqual(field('vacancy', 'employment').optionLabels.part, 'part', 'an option that names its schema.org value may leave out its label');
    assert.equal(read.types.office.address, null, 'an office may be of a type without an address');
  });

  test('gives every other type no mapping, and every built-in type the structured data types it had', () => {
    const read = siteDescription(site({ page: { collection: 'pages', address: '/{slug}/', elements: ['paragraph'] }, note: { label: 'Note', plural: 'Notes', collection: 'notes', address: '/notes/{slug}/', elements: ['paragraph'] } }));
    assert.equal(read.types.page.structuredData, null);
    assert.equal(read.types.note.structuredData, null);
    assert.deepEqual(read.types.page.structuredDataTypes, ['WebPage', 'AboutPage', 'ContactPage', 'CollectionPage', 'Article', 'BlogPosting', 'NewsArticle']);
    assert.deepEqual(read.types.note.structuredDataTypes, read.types.page.structuredDataTypes);
  });

  test('a job posting that maps remote work requires its place or that it is remote, and neither field alone', () => {
    const read = siteDescription(site({ vacancy: vacancy({ structuredData: { jobLocation: { office: 'office' }, jobLocationType: 'remote', applicantLocationRequirements: 'countries' } }), office: office() }));
    const field = (name) => read.types.vacancy.fields.find((one) => one.name === name);
    assert.equal(field('office').required, false);
    assert.equal(field('remote').required, false);
    assert.deepEqual(requiredGroups(read.types.vacancy.structuredData), [['office', 'remote']]);
  });

  test('a place written in the post\'s own fields is given by its address\'s place', () => {
    const fields = { ...vacancy().fields, city: { label: 'City', type: 'string', control: 'text' }, hall: { label: 'Hall', type: 'string', control: 'text' } };
    const read = siteDescription(site({ vacancy: vacancy({ fields, structuredData: { jobLocation: { name: 'hall', address: { addressLocality: 'city' } } } }), office: office() }));
    assert.equal(read.types.vacancy.fields.find((one) => one.name === 'city').required, true);
    assert.equal(read.types.vacancy.fields.find((one) => one.name === 'hall').required, false);
  });
});

test('an event\'s start of the type moment is required, and its place is an office, a place in its own fields or an online address, one of them', () => {
  const event = {
    label: 'Event', plural: 'Events', collection: 'events', address: '/events/{slug}/', elements: ['paragraph'], structuredDataTypes: ['Event'],
    fields: { starts: { label: 'Starts', type: 'moment', control: 'moment' }, ends: { label: 'Ends', type: 'moment', control: 'moment' }, office: { label: 'Office', type: 'post', control: 'post', postTypes: ['office'], most: 1 }, city: { label: 'City', type: 'string', control: 'text' }, stream: { label: 'Stream', type: 'string', control: 'text' } },
    structuredData: { startDate: 'starts', endDate: 'ends', location: { office: 'office', address: { addressLocality: 'city' }, url: 'stream' } },
  };
  const read = siteDescription(site({ event, office: office() }));
  const field = (name) => read.types.event.fields.find((one) => one.name === name);
  assert.equal(field('starts').required, true);
  assert.equal(field('ends').required, false);
  assert.deepEqual(['office', 'city', 'stream'].map((name) => field(name).required), [false, false, false]);
  assert.deepEqual(requiredGroups(read.types.event.structuredData), [['starts'], ['office', 'city', 'stream']]);
  assert.deepEqual(structuredDataProblems(read.types.event.structuredData, { starts: '2027-03-01T09:00:00Z' }), [{ fields: ['office', 'city', 'stream'], kind: 'one-of' }]);
});

describe('the checker refuses, naming the type and the property', () => {
  test('a type offering JobPosting with no field mapped to a place', () => {
    refused(site({ vacancy: vacancy({ structuredData: { validThrough: 'lastDay' } }), office: office() }), 'types.vacancy.structuredData: maps no field to jobLocation, which search engines require of a JobPosting');
    refused(site({ vacancy: vacancy({ structuredData: undefined }), office: office() }), 'types.vacancy.structuredData: maps no field to jobLocation');
    refused(site({ vacancy: vacancy({ structuredData: { jobLocation: { name: 'reference' } } }), office: office() }), 'types.vacancy.structuredData.jobLocation: maps neither an office, an address\'s place, one of which makes the place');
  });

  test('a mapping to a property the type has not got, or to a part a property has not got', () => {
    refused(site({ vacancy: vacancy({ structuredData: { jobLocation: { office: 'office' }, startDate: 'lastDay' } }), office: office() }), 'types.vacancy.structuredData.startDate: a JobPosting has no property startDate that a field gives; it takes validThrough, employmentType, jobLocation, jobLocationType, applicantLocationRequirements, baseSalary, identifier and directApply');
    refused(site({ vacancy: vacancy({ structuredData: { jobLocation: { office: 'office', url: 'reference' } } }), office: office() }), 'types.vacancy.structuredData.jobLocation.url: has no part url that a field gives; it takes office, name and address');
    refused(site({ vacancy: vacancy(), office: office({ structuredData: { address: { addressLocality: 'city', floor: 'street' } } }) }), 'types.office.structuredData.address.floor: has no part floor');
  });

  test('a type listing JobPosting beside another structured data type', () => {
    refused(site({ vacancy: vacancy({ structuredDataTypes: ['JobPosting', 'WebPage'] }), office: office() }), 'types.vacancy.structuredDataTypes: offers JobPosting beside other structured data types; a type that offers JobPosting, Event or LocalBusiness offers it alone');
    refused(site({ vacancy: vacancy({ structuredDataTypes: ['WebPage', 'LocalBusiness'] }), office: office() }), 'types.vacancy.structuredDataTypes: offers LocalBusiness beside other structured data types');
  });

  test('a type without an address offering Event or JobPosting', () => {
    const event = { label: 'Event', plural: 'Events', collection: 'events', elements: ['paragraph'], structuredDataTypes: ['Event'], fields: { url: { label: 'Address', type: 'string', control: 'text' } }, structuredData: { location: { url: 'url' } } };
    refused(site({ event }), 'types.event.structuredDataTypes: an Event is read on a page of its own, and event has no address');
    refused(site({ vacancy: vacancy({ address: undefined }), office: office() }), 'types.vacancy.structuredDataTypes: a JobPosting is read on a page of its own, and vacancy has no address');
  });

  test('an event\'s start mapped to a field that holds no moment', () => {
    const event = { label: 'Event', plural: 'Events', collection: 'events', address: '/events/{slug}/', elements: ['paragraph'], structuredDataTypes: ['Event'], fields: { day: { label: 'Day', type: 'date', control: 'date' }, url: { label: 'Address', type: 'string', control: 'text' } }, structuredData: { startDate: 'day', location: { url: 'url' } } };
    refused(site({ event }), 'types.event.structuredData.startDate: the field day must be of the type moment');
    refused(site({ event: { ...event, structuredData: { location: { url: 'url' } } } }), 'types.event.structuredData: maps no field to startDate, which search engines require of an Event');
  });

  test('a built-in type cannot offer the three, nor map its fields', () => {
    const page = (extra) => ({ page: { collection: 'pages', address: '/{slug}/', elements: ['paragraph'], ...extra } });
    refused(site(page({ structuredDataTypes: ['JobPosting'] })), 'types.page.structuredDataTypes: the built-in page offers the core\'s structured data types; leave it out');
    refused(site(page({ structuredData: { jobLocation: 'x' } })), 'types.page.structuredData: the built-in page offers the core\'s structured data types, none of which maps fields; leave it out');
  });

  test('a mapping on a type that offers none of the three', () => {
    refused(site({ note: { label: 'Note', plural: 'Notes', collection: 'notes', address: '/notes/{slug}/', elements: ['paragraph'], structuredData: { name: 'x' } } }), 'types.note.structuredData: maps fields to properties, and note offers none of JobPosting, Event and LocalBusiness, whose properties a field gives');
  });

  test('a field that is not the type\'s, or not of the kind its property takes', () => {
    refused(site({ vacancy: vacancy({ structuredData: { jobLocation: { office: 'office' }, validThrough: 'deadline' } }), office: office() }), 'types.vacancy.structuredData.validThrough: "deadline" is not a field of vacancy; name the field that gives it');
    refused(site({ vacancy: vacancy({ structuredData: { jobLocation: { office: 'office' }, validThrough: 'reference' } }), office: office() }), 'types.vacancy.structuredData.validThrough: the field reference must be a date or a moment');
    refused(site({ vacancy: vacancy({ structuredData: { jobLocation: { office: 'office' }, directApply: 'reference' } }), office: office() }), 'types.vacancy.structuredData.directApply: the field reference must be a yes or no');
    refused(site({ vacancy: vacancy({ structuredData: { jobLocation: { office: 'reference' } } }), office: office() }), 'types.vacancy.structuredData.jobLocation.office: the field reference must be a choice of posts among types that offer LocalBusiness alone');
    const page = { collection: 'pages', address: '/{slug}/', elements: ['paragraph'] };
    const fields = { ...vacancy().fields, office: { label: 'Office', type: 'post', control: 'post', postTypes: ['office', 'page'], most: 1 } };
    refused(site({ vacancy: vacancy({ fields }), office: office(), page }), 'types.vacancy.structuredData.jobLocation.office: the field office must be a choice of posts among types that offer LocalBusiness alone');
  });

  // A postal address's country is a country's two-letter code, as search engines read it: a field
  // shown as a country, or a select whose every option's value is a code.
  test('an address\'s country mapped to a free text, or to a select of an option that is no code, naming the type, the property and the field', () => {
    const country = (field) => office({ fields: { ...office().fields, country: field }, structuredData: { ...office().structuredData, address: { addressLocality: 'city', addressCountry: 'country' } } });
    refused(site({ office: country({ label: 'Country', type: 'string', control: 'text' }) }), 'types.office.structuredData.address.addressCountry: the field country must be a country, a field shown as a country or a select whose every option\'s value is a country\'s two-letter code');
    refused(site({ office: country({ label: 'Country', type: 'string', control: 'select', options: ['SE', 'Norway'] }) }), 'types.office.structuredData.address.addressCountry: the field country must be a country');
    refused(site({ office: country({ label: 'Country', type: 'string', control: 'select', options: ['se', 'NO'] }) }), 'types.office.structuredData.address.addressCountry: the field country must be a country');
    const place = vacancy({ fields: { ...vacancy().fields, land: { label: 'Country', type: 'string', control: 'textarea' }, city: { label: 'City', type: 'string', control: 'text' } }, structuredData: { jobLocation: { address: { addressLocality: 'city', addressCountry: 'land' } } } });
    refused(site({ vacancy: place }), 'types.vacancy.structuredData.jobLocation.address.addressCountry: the field land must be a country');
  });

  test('an address\'s country mapped to a field shown as a country, or to a select of codes, is taken', () => {
    const country = (field) => office({ fields: { ...office().fields, country: field }, structuredData: { ...office().structuredData, address: { addressLocality: 'city', addressCountry: 'country' } } });
    for (const field of [{ label: 'Country', type: 'string', control: 'country' }, { label: 'Country', type: 'string', control: 'select', options: ['SE', 'NO'] }, { label: 'Country', type: 'string', control: 'select', options: [{ value: 'SE', label: { en_GB: 'Sweden' } }, { value: 'DK', label: { en_GB: 'Denmark' } }] }]) {
      assert.deepEqual(siteDescription(site({ office: country(field) })).types.office.structuredData.properties.address, { addressLocality: 'city', addressCountry: 'country' }, field.control);
    }
  });

  test('an event\'s performer chosen among a type given a job posting, an event or an office', () => {
    const speaker = { label: 'Speaker', plural: 'Speakers', collection: 'speakers', address: '/speakers/{slug}/', elements: ['paragraph'] };
    const event = (postTypes) => ({
      label: 'Event', plural: 'Events', collection: 'events', address: '/events/{slug}/', elements: ['paragraph'], structuredDataTypes: ['Event'],
      fields: { starts: { label: 'Starts', type: 'moment', control: 'moment' }, stream: { label: 'Stream', type: 'string', control: 'text' }, speakers: { label: 'Speakers', type: 'post', control: 'post', postTypes } },
      structuredData: { startDate: 'starts', location: { url: 'stream' }, performer: 'speakers' },
    });
    refused(site({ event: event(['speaker', 'office']), office: office(), speaker }), 'types.event.structuredData.performer: the field speakers chooses among office, which offers LocalBusiness; a performer is a person, so name types that offer none of JobPosting, Event and LocalBusiness');
    refused(site({ event: event(['event']), speaker }), 'types.event.structuredData.performer: the field speakers chooses among event, which offers Event;');
    assert.ok(siteDescription(site({ event: event(['speaker']), speaker })).types.event.structuredData.properties.performer);
  });

  test('a select mapped to a closed list whose options do not each name a value of it', () => {
    const fields = { ...vacancy().fields, employment: { ...employment, options: [...employment.options, { value: 'gig', label: { en_GB: 'Gig' } }, { value: 'odd', schema: 'ODD' }] } };
    refused(site({ vacancy: vacancy({ fields }), office: office() }), 'types.vacancy.structuredData.employmentType: each option of the field employment names under "schema" the value it stands for, one of FULL_TIME, PART_TIME, CONTRACTOR, TEMPORARY, INTERN, VOLUNTEER, PER_DIEM or OTHER, and "gig" and "odd" do not');
  });

  test('remote work without the countries it accepts applicants from, and a salary without its parts', () => {
    refused(site({ vacancy: vacancy({ structuredData: { jobLocation: { office: 'office' }, jobLocationType: 'remote' } }), office: office() }), 'types.vacancy.structuredData: maps jobLocationType but not applicantLocationRequirements, which goes with it');
    refused(site({ vacancy: vacancy({ structuredData: { jobLocation: { office: 'office' }, baseSalary: { currency: 'reference' } } }), office: office() }), 'types.vacancy.structuredData.baseSalary: maps no field to unitText, which it needs');
    refused(site({ vacancy: vacancy({ structuredData: { jobLocation: { office: 'office' }, baseSalary: { currency: 'reference', unitText: 'employment' } } }), office: office() }), 'types.vacancy.structuredData.baseSalary: maps no field to value or minValue, one of which gives the amount');
  });

  test('a job posting without the date it takes its datePosted from', () => {
    const { date: _, ...fields } = vacancy().fields;
    refused(site({ vacancy: vacancy({ fields }), office: office() }), 'types.vacancy.fields: a JobPosting takes its datePosted from the post\'s date, and vacancy has none; declare "date": {} among its fields');
  });

  test('an office without a field mapped to its postal address', () => {
    refused(site({ office: office({ structuredData: { telephone: 'phone' } }) }), 'types.office.structuredData: maps no field to address, which search engines require of a LocalBusiness');
  });

  test('an option\'s schema.org value that is no text', () => {
    const fields = { ...vacancy().fields, employment: { ...employment, options: [{ value: 'full', schema: 7 }] } };
    refused(site({ vacancy: vacancy({ fields }), office: office() }), 'types.vacancy.fields.employment.options.1.schema: must be the schema.org value the option stands for, such as FULL_TIME');
  });
});

describe('what refuses a post\'s save beyond each field\'s own check', () => {
  const read = siteDescription(site({ vacancy: vacancy({ structuredData: { jobLocation: { office: 'office' }, jobLocationType: 'remote', applicantLocationRequirements: 'countries' } }), office: office() }));
  const { structuredData: mapping } = read.types.vacancy;

  test('a remote-capable vacancy with neither its place nor that it is remote, naming both fields', () => {
    assert.deepEqual(structuredDataProblems(mapping, {}), [{ fields: ['office', 'remote'], kind: 'one-of' }]);
    assert.deepEqual(structuredDataProblems(mapping, { office: '', remote: false }), [{ fields: ['office', 'remote'], kind: 'one-of' }]);
    assert.deepEqual(structuredDataProblems(mapping, { office: 'a1b2c3d4e5f6a7b8' }), []);
  });

  test('a remote vacancy without the countries it accepts applicants from', () => {
    assert.deepEqual(structuredDataProblems(mapping, { remote: true }), [{ fields: ['countries'], kind: 'required' }]);
    assert.deepEqual(structuredDataProblems(mapping, { remote: true, countries: 'Sweden' }), []);
  });

  test('an event whose end is before its start, naming the end, then the start', () => {
    const read = siteDescription(site({
      event: {
        label: 'Event', plural: 'Events', collection: 'events', address: '/events/{slug}/', elements: ['paragraph'], structuredDataTypes: ['Event'],
        fields: { starts: { label: 'Starts', type: 'moment', control: 'moment' }, ends: { label: 'Ends', type: 'moment', control: 'moment' }, stream: { label: 'Stream', type: 'string', control: 'text' } },
        structuredData: { startDate: 'starts', endDate: 'ends', location: { url: 'stream' } },
      },
    }));
    const { structuredData: event } = read.types.event;
    const given = (starts, ends) => ({ stream: 'https://stream.example.com/', starts, ends });
    assert.deepEqual(structuredDataProblems(event, given('2027-02-05T17:30:00Z', '2027-02-05T17:29:59Z')), [{ fields: ['ends', 'starts'], kind: 'order' }]);
    assert.deepEqual(structuredDataProblems(event, given(new Date('2027-02-05T17:30:00Z'), '2027-02-05T18:30:00+02:00')), [{ fields: ['ends', 'starts'], kind: 'order' }], 'a moment in another zone, compared as a moment');
    for (const ends of ['2027-02-05T17:30:00Z', '2027-02-05T21:00:00Z', '', undefined, 'soon']) assert.deepEqual(structuredDataProblems(event, given('2027-02-05T17:30:00Z', ends)), [], String(ends));
  });

  test('a type without a mapping, nothing', () => {
    assert.deepEqual(structuredDataProblems(null, {}), []);
  });
});

// The save itself, through the intake: an office, `bbbbbbbbbbbb`, and a vacancy of `fields`.
describe('a vacancy\'s save, through the intake', () => {
  const remoteSite = site({ vacancy: vacancy({ structuredData: { jobLocation: { office: 'office' }, jobLocationType: 'remote', applicantLocationRequirements: 'countries' } }), office: office({ fields: { city: { label: 'City', type: 'string', control: 'text' } }, structuredData: { address: { addressLocality: 'city' } } }) });
  const officeFile = sourcePost({ title: 'Stockholm', slug: 'stockholm', status: 'published', city: 'Stockholm' });
  const save = (fields, declared = remoteSite) => run({ 'offices/bbbbbbbbbbbb.md': officeFile, 'vacancies/aaaaaaaaaaaa.md': sourcePost({ title: 'Engineer', slug: 'engineer', status: 'published', ...fields }) }, declared);
  const refusalsOf = (result) => result.refusals.filter((one) => one.file === 'vacancies/aaaaaaaaaaaa.md').map((one) => ({ field: one.field, message: messageIn('en', one) }));

  test('one with neither place nor remote work is refused, naming both fields', () => {
    const [refusal, ...more] = refusalsOf(save({}));
    assert.deepEqual(more, []);
    assert.equal(refusal.field.name, 'office');
    assert.match(refusal.message, /without one of the fields Office or Remote; fill in at least one/);
  });

  test('one that is remote without the countries it accepts applicants from is refused, naming that field', () => {
    assert.match(refusalsOf(save({ remote: true }))[0].message, /without the field Countries; fill it in/);
  });

  test('one at an office, or remote with its countries, is published', () => {
    assert.deepEqual(refusalsOf(save({ office: 'bbbbbbbbbbbb' })), []);
    assert.deepEqual(refusalsOf(save({ remote: true, countries: 'Sweden, Norway' })), []);
  });

  test('an empty mapped required field refuses the save, naming the field, and an empty optional one does not', () => {
    const declared = site({ vacancy: vacancy(), office: office({ fields: { city: { label: 'City', type: 'string', control: 'text' } }, structuredData: { address: { addressLocality: 'city' } } }) });
    assert.match(refusalsOf(save({}, declared))[0].message, /without the field Office; fill it in/);
    assert.deepEqual(refusalsOf(save({ office: 'bbbbbbbbbbbb' }, declared)), [], 'its last day, employment and reference left empty');
    const empty = run({ 'offices/bbbbbbbbbbbb.md': sourcePost({ title: 'Stockholm', slug: 'stockholm', status: 'published' }) }, declared);
    assert.match(messageIn('en', empty.refusals.find((one) => one.file === 'offices/bbbbbbbbbbbb.md')), /without the field City; fill it in/, 'an office without its address\'s place');
  });
});

// An event's save, through the intake: an office, `bbbbbbbbbbbb`, and an event of `fields`.
describe('an event\'s save, through the intake', () => {
  const declared = site({
    event: {
      label: 'Event', plural: 'Events', collection: 'events', address: '/events/{slug}/', elements: ['paragraph'], structuredDataTypes: ['Event'],
      fields: { starts: { label: 'Starts', type: 'moment', control: 'moment' }, ends: { label: 'Ends', type: 'moment', control: 'moment' }, office: { label: 'Office', type: 'post', control: 'post', postTypes: ['office'], most: 1 }, city: { label: 'City', type: 'string', control: 'text' }, stream: { label: 'Stream', type: 'string', control: 'text' } },
      structuredData: { startDate: 'starts', endDate: 'ends', location: { office: 'office', address: { addressLocality: 'city' }, url: 'stream' } },
    },
    office: office({ fields: { city: { label: 'City', type: 'string', control: 'text' } }, structuredData: { address: { addressLocality: 'city' } } }),
  });
  const officeFile = (status = 'published') => sourcePost({ title: 'Stockholm', slug: 'stockholm', status, city: 'Stockholm' });
  const saved = (fields, files = { 'offices/bbbbbbbbbbbb.md': officeFile() }) => {
    const result = run({ ...files, 'events/aaaaaaaaaaaa.md': sourcePost({ title: 'Lantern night', slug: 'lanterns', status: 'published', starts: '2027-02-05T17:30:00.000Z', ...fields }) }, declared);
    return {
      refusals: result.refusals.filter((one) => one.file === 'events/aaaaaaaaaaaa.md').map((one) => ({ field: one.field.name, message: messageIn('en', one) })),
      warnings: result.warnings.filter((one) => one.file === 'events/aaaaaaaaaaaa.md').map((one) => one.name),
      file: written(result)['events/lanterns.md'] ?? '',
    };
  };

  test('one with neither place nor online address is refused, naming the fields', () => {
    const [refusal, ...more] = saved({}).refusals;
    assert.deepEqual(more, []);
    assert.equal(refusal.field, 'office');
    assert.match(refusal.message, /without one of the fields Office, City or Stream; fill in at least one/);
  });

  test('one whose end is before its start is refused, naming both fields', () => {
    const [refusal, ...more] = saved({ city: 'Stockholm', ends: '2027-02-05T17:00:00.000Z' }).refusals;
    assert.deepEqual(more, []);
    assert.equal(refusal.field, 'ends');
    assert.match(refusal.message, /whose field Ends is earlier than its field Starts; change one of them/);
  });

  test('one in a hall, online or at an office, ending at or after its start or not at all, is published in UTC', () => {
    for (const fields of [{ city: 'Stockholm', ends: '2027-02-05T21:00:00.000Z' }, { stream: 'https://stream.example.com/', ends: '2027-02-05T17:30:00.000Z' }, { office: 'bbbbbbbbbbbb' }]) {
      const { refusals, file } = saved(fields);
      assert.deepEqual(refusals, []);
      assert.match(file, /^starts: 2027-02-05T17:30:00Z$/m);
    }
  });

  test('one whose chosen office is deleted is published with the chosen post\'s warning and without the choice', () => {
    const { refusals, warnings, file } = saved({ office: 'bbbbbbbbbbbb' }, {});
    assert.deepEqual(refusals, []);
    assert.deepEqual(warnings, ['warning.field-post-gone']);
    assert.doesNotMatch(file, /^office:/m);
  });
});

// The form's *Type* choice and the Admin's setting per type name each structured data type by the
// same text of the catalogues, the setting's option's, in each interface language.
test('the form\'s Type choice and the Admin\'s setting name each of the three by its text in each interface language', () => {
  for (const language of INTERFACE_LANGUAGES) {
    for (const [schema, shown] of [['JobPosting', 'JobPosting'], ['Event', 'Event'], ['LocalBusiness', 'LocalBusiness'], ['WebPage', 'WebPage']]) {
      assert.equal(text(language, structuredDataTypeText(schema)), shown, `${schema} in ${language}`);
    }
  }
  const group = siteDescription(site({ vacancy: vacancy(), office: office() })).groups.find((one) => one.name === 'search');
  const setting = group.types.find((part) => part.type === 'vacancy').settings.find((one) => one.name === 'schema');
  assert.deepEqual(setting.options, ['JobPosting']);
  assert.equal(labelIn(setting.optionLabels.JobPosting, 'sv'), 'JobPosting');
});

// A vacancy whose chosen office goes off the site is published without it, with the chosen post's
// warning (ADR 0088), which leaves its job posting out of the graph while it has no place; the office
// published again brings the choice back by itself.
describe('a vacancy whose chosen office is a draft or deleted', () => {
  const declared = site({ vacancy: vacancy(), office: office({ fields: { city: { label: 'City', type: 'string', control: 'text' } }, structuredData: { address: { addressLocality: 'city' } } }) });
  const vacancyFile = sourcePost({ title: 'Engineer', slug: 'engineer', status: 'published', office: 'bbbbbbbbbbbb' });
  const officeFile = (status) => sourcePost({ title: 'Stockholm', slug: 'stockholm', status, city: 'Stockholm' });
  const saved = (files) => {
    const result = run({ 'vacancies/aaaaaaaaaaaa.md': vacancyFile, ...files }, declared);
    return {
      refusals: result.refusals.filter((one) => one.file === 'vacancies/aaaaaaaaaaaa.md'),
      warnings: result.warnings.filter((one) => one.file === 'vacancies/aaaaaaaaaaaa.md').map((one) => one.name),
      file: written(result)['vacancies/engineer.md'] ?? '',
    };
  };

  test('is published with the chosen post\'s warning and without the choice', () => {
    for (const [files, warning] of [[{ 'offices/bbbbbbbbbbbb.md': officeFile('draft') }, 'warning.field-post-unpublished'], [{}, 'warning.field-post-gone']]) {
      const { refusals, warnings, file } = saved(files);
      assert.deepEqual(refusals, []);
      assert.deepEqual(warnings, [warning]);
      assert.match(file, /^title: "Engineer"$/m);
      assert.doesNotMatch(file, /^office:/m);
    }
  });

  test('gets the choice back once the office is published', () => {
    const { warnings, file } = saved({ 'offices/bbbbbbbbbbbb.md': officeFile('published') });
    assert.deepEqual(warnings, []);
    assert.match(file, /^office: \{"title":"Stockholm","file":"offices\/stockholm\.md"\}$/m);
  });
});
