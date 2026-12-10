// The nodes of a page's structured data that a type's mapped fields give (ADR 0089,
// mapped-types.js), beside the graph's own (structured-data.js):
//
// - `<page address>#jobposting`, a JobPosting, on a vacancy's own page alone, which its page
//   names as its `mainEntity`: the post's main headline, else its title, as its `title`, its body
//   as HTML as its `description`, its date as `datePosted`, the publisher as
//   `hiringOrganization`, and what its fields give: `validThrough`, the last moment of its last day
//   in the site's time zone, given in UTC, its `employmentType` by the select's option, its place
//   as `jobLocation`, remote work as `jobLocationType` `TELECOMMUTE` with the countries it accepts
//   applicants from, `baseSalary`, `identifier` and `directApply`. A vacancy with no place, and
//   that is not remote, has no such node, as one whose chosen office is not published;
// - `<page address>#event`, an Event, on an event's own page alone, which its page names as its
//   `mainEntity`: the post's main headline, else its title, as its `name`, the page's meta
//   description as its `description`, the image the page shares as its `image`, the publisher as
//   its `organizer`, and what its fields give: `startDate` and `endDate` in UTC, `eventStatus` by
//   the select's option, as a schema.org address, its places as `location`, from which follows
//   its `eventAttendanceMode`, offline, online or mixed, its `offers` and each post a field
//   chooses as a `performer`, a Person by its title. An event moved online, by its status, that
//   has its online address is attended online, that address its one place, as Google's guide
//   asks. An event with no place has no such node;
// - `<origin>/#office-<slug>`, a LocalBusiness, an office, by its slug in the page's language: its
//   name, the field mapped to it or else its title, its page's address where its type has one, its
//   postal address, telephone, email address and image, and the publisher as its
//   `parentOrganization`, but where the publisher is a Person. It stands on each page that shows
//   it: a vacancy or an event whose place it is, its own page, which names it as its
//   `mainEntity`, and a page whose post lists or template list it (page-graph.js).
//
// A place is an office chosen by a field, a Place with the office's name and postal address as its
// node gives them, since Google's guides take a Place there and refuse a LocalBusiness; a Place
// with a PostalAddress written in the post's own fields; or an online address, a VirtualLocation,
// where its property takes one.
// An optional property whose field is empty is left out, as the graph leaves out every value the
// site has not got.

import { EVENT, isOfficeType, JOB_POSTING, OFFICE } from '../format/mapped-types.js';
import { momentOf } from '../format/moment.js';
import { dayAfter, dayIn, startOfDay, UTC } from '../format/time-zone.js';
import { entryOfFile, fileOfEntry } from './chosen-posts.js';
import { feedSafe } from './feeds.js';
import { entryAddress, entryName } from './languages.js';
import { imageObject, ownImage, present } from './structured-data.js';

const SCHEMA_ORG = 'https://schema.org/';

// The `@id` of an office, by its entry, on the public host `home`, `<origin>/`: by its slug in
// its language, a path's steps joined by hyphens.
function officeId(home, entry, languages) {
  return `${home}#office-${entryName(entry.id, languages).replaceAll('/', '-')}`;
}

// What a page's graph gains of a post's mapped fields: { main, nodes, offices }, the node the page
// names as its main entity, a job posting, an event or an office, or null; the nodes beside it, in
// order, the offices a job posting or an event names as its place; and the offices the graph
// holds, by their content files. `entry` is the post's entry and `type` its type, as the site
// description reads it, `schema` the structured data type it has; `url` the page's address and
// `home` the public host's root, `<origin>/`; `page` what the head says of the post, its
// `headline`, its meta description as `description`, its date as `published`, a moment in UTC, and
// the image it shares as `image`, by its `@id`, or null; `site` the site description; `search`
// the Search and sharing settings, whose publisher the nodes name. Astro's `getEntry` and
// `getImage`, and `bodyOf`, which gives an entry's body as the site renders it, HTML.
export async function mappedGraph({ entry, type, schema, url, home, page, site, search = {} }, astro) {
  const none = { main: null, nodes: [], offices: [] };
  const mapping = type?.structuredData;
  if (!mapping || mapping.schema !== schema) return none;
  const known = { home, site, search, ...astro };
  if (schema === OFFICE) {
    // An office's own page names it as its subject.
    const node = await officeNode(entry, type, known);
    return { main: node, nodes: [], offices: [fileOfEntry(type, entry.id, site.languages)] };
  }
  if (schema === JOB_POSTING) return jobPosting({ entry, type, mapping, url, page }, known);
  if (schema === EVENT) return eventOf({ entry, type, mapping, url, page }, known);
  return none;
}

// How an event is attended, by its places: at a place, online or both.
const ATTENDANCE = Object.freeze({ offline: 'OfflineEventAttendanceMode', online: 'OnlineEventAttendanceMode', mixed: 'MixedEventAttendanceMode' });

// The status of an event moved online, which Google's guide gives with its online address alone as
// its place.
const MOVED_ONLINE = 'EventMovedOnline';

// An event's node and the offices it holds, or none where it has no place: no office the build has,
// no address's place and no online address. One moved online that has its online address names
// that alone, and holds no office.
async function eventOf({ entry, type, mapping, url, page }, known) {
  const { properties } = mapping;
  const data = entry.data;
  const field = (property) => (properties[property] ? fieldOf(type, properties[property]) : null);
  const status = choiceOf(field('eventStatus'), data[properties.eventStatus]);
  const given = await placesOf(properties.location, entry, type, known);
  const virtual = given.places.filter((place) => place['@type'] === 'VirtualLocation');
  const places = status === MOVED_ONLINE && virtual.length > 0 ? { places: virtual, nodes: [], offices: [] } : given;
  if (places.places.length === 0) return { main: null, nodes: [], offices: [] };
  const online = places.places.some((place) => place['@type'] === 'VirtualLocation');
  const offline = places.places.some((place) => place['@type'] !== 'VirtualLocation');
  const people = properties.performer ? await performersOf(data[properties.performer], known) : [];
  const node = present({
    '@type': EVENT,
    '@id': `${url}#event`,
    name: page.headline,
    description: page.description,
    image: page.image,
    startDate: utcMoment(data[properties.startDate]),
    endDate: properties.endDate ? utcMoment(data[properties.endDate]) : null,
    eventStatus: status && schemaOrgValue(status),
    eventAttendanceMode: schemaOrgValue(ATTENDANCE[online && offline ? 'mixed' : online ? 'online' : 'offline']),
    location: places.places.length === 1 ? places.places[0] : places.places,
    organizer: { '@id': `${known.home}#publisher` },
    offers: properties.offers ? offerOf(properties.offers, type, data, known.site.timeZone) : null,
    performer: people.length === 1 ? people[0] : people,
  });
  return { main: node, nodes: places.nodes, offices: places.offices };
}

// An event's offer of the parts a mapping names: an Offer with its price, its currency, its
// address, its availability by the select's option and the first moment it is on sale, or nothing
// where it has no price or no currency. A free event's price is 0.
function offerOf(parts, type, data, timeZone) {
  const price = typeof data[parts.price] === 'number' ? data[parts.price] : null;
  const currency = text(data[parts.priceCurrency]);
  if (price === null || currency === '') return null;
  const availability = parts.availability ? choiceOf(fieldOf(type, parts.availability), data[parts.availability]) : null;
  return present({
    '@type': 'Offer',
    price,
    priceCurrency: currency,
    url: parts.url ? text(data[parts.url]) : null,
    availability: availability && schemaOrgValue(availability),
    validFrom: parts.validFrom ? firstMoment(data[parts.validFrom], fieldOf(type, parts.validFrom), timeZone) : null,
  });
}

// The performers a field of the type `post` chooses, each a Person by its title, with its page's
// address where its type has one; a post the build has not, since it is not published, gives none.
async function performersOf(value, known) {
  const people = [];
  for (const { entry, type } of await chosenEntries(value, known)) {
    people.push(present({ '@type': 'Person', name: entry.data.title, url: pageAddress(type, entry, known) }));
  }
  return people;
}

// The posts a field of the type `post` chooses, `value` as its entry holds it, each { entry, type }
// as the build has it, in order, of a type `only` takes, every type where it is left out; one the
// build has not, since it is not published, left out.
async function chosenEntries(value, { site, getEntry }, only = () => true) {
  const chosen = [];
  for (const { file } of [value ?? []].flat()) {
    const place = entryOfFile(file, site);
    const found = place && only(place.type) ? await getEntry(place.collection, place.id) : undefined;
    if (found) chosen.push({ entry: found, type: place.type });
  }
  return chosen;
}

// A post's page's address on the public host `home`, or null where its type has no address.
function pageAddress(type, entry, { home, site }) {
  const at = entryAddress(type, entry, site.languages, { timeZone: site.timeZone });
  return at === null ? null : new URL(at, home).href;
}

// A job posting's node and the offices it holds, or none where it has neither a place nor remote
// work.
async function jobPosting({ entry, type, mapping, url, page }, known) {
  const { properties } = mapping;
  const data = entry.data;
  const places = properties.jobLocation ? await placesOf(properties.jobLocation, entry, type, known) : { places: [], nodes: [], offices: [] };
  const remote = properties.jobLocationType ? data[properties.jobLocationType] === true : false;
  const countries = remote ? countriesOf(data[properties.applicantLocationRequirements]) : [];
  const telecommute = remote && countries.length > 0;
  if (places.places.length === 0 && !telecommute) return { main: null, nodes: [], offices: [] };
  const publisher = { '@id': `${known.home}#publisher` };
  const field = (property) => (properties[property] ? fieldOf(type, properties[property]) : null);
  const node = present({
    '@type': JOB_POSTING,
    '@id': `${url}#jobposting`,
    title: page.headline,
    description: known.bodyOf ? feedSafe(await known.bodyOf(entry), url).trim() : page.description,
    datePosted: page.published,
    validThrough: lastMoment(data[properties.validThrough], field('validThrough'), known.site.timeZone),
    employmentType: choiceOf(field('employmentType'), data[properties.employmentType]),
    hiringOrganization: publisher,
    jobLocation: places.places.length === 1 ? places.places[0] : places.places,
    jobLocationType: telecommute ? 'TELECOMMUTE' : null,
    applicantLocationRequirements: telecommute ? countries.map((name) => ({ '@type': 'Country', name })) : null,
    baseSalary: properties.baseSalary ? salaryOf(properties.baseSalary, type, data) : null,
    identifier: properties.identifier ? identifierOf(text(data[properties.identifier]), known.search.publisher?.name) : null,
    directApply: properties.directApply && data[properties.directApply] === true ? true : null,
  });
  return { main: node, nodes: places.nodes, offices: places.offices };
}

// The places a place's mapping `mapped` gives a post: { places, nodes, offices }, each place as its
// property holds it, an office as a Place with its name and postal address, a Place with its
// PostalAddress, or a VirtualLocation; the offices' own nodes, which the page holds beside it; and
// their content files. An office its field chose that the build has not, since it is not
// published, gives nothing. An event shares it.
async function placesOf(mapped, entry, type, known) {
  const data = entry.data;
  const places = [];
  const nodes = [];
  const offices = [];
  if (mapped.office) {
    for (const office of await chosenEntries(data[mapped.office], known, isOfficeType)) {
      const node = await officeNode(office.entry, office.type, known);
      places.push(present({ '@type': 'Place', name: node.name, address: node.address }));
      nodes.push(node);
      offices.push(fileOfEntry(office.type, office.entry.id, known.site.languages));
    }
  }
  const address = mapped.address ? postalAddress(mapped.address, data) : null;
  if (address?.addressLocality) places.push(present({ '@type': 'Place', name: mapped.name ? text(data[mapped.name]) : null, address }));
  const online = mapped.url ? text(data[mapped.url]) : '';
  if (online !== '') places.push({ '@type': 'VirtualLocation', url: online });
  return { places, nodes, offices };
}

// An office's node, by its entry and its type, on the public host `known.home`.
export async function officeNode(entry, type, known) {
  const { home, site, search = {}, getImage } = known;
  const { properties } = type.structuredData;
  const data = entry.data;
  const publisher = search.publisher ?? {};
  const address = properties.address ? postalAddress(properties.address, data) : null;
  const image = properties.image && data[properties.image]?.src && getImage ? await ownImage(data[properties.image], home, getImage) : null;
  return present({
    '@type': OFFICE,
    '@id': officeId(home, entry, site.languages),
    name: (properties.name && text(data[properties.name])) || data.title,
    url: pageAddress(type, entry, known),
    image: image && imageObject(image),
    address: address && Object.keys(address).length > 1 ? address : null,
    telephone: properties.telephone ? text(data[properties.telephone]) : null,
    email: properties.email ? text(data[properties.email]) : null,
    parentOrganization: publisher.kind === 'Person' ? null : { '@id': `${home}#publisher` },
  });
}

// A PostalAddress of the parts a mapping names, each from its field; only those filled in.
function postalAddress(parts, data) {
  return present({ '@type': 'PostalAddress', ...Object.fromEntries(Object.entries(parts).map(([part, name]) => [part, text(data[name])])) });
}

// A salary of the parts a mapping names: a MonetaryAmount with its currency and a
// QuantitativeValue of its amount, its least and most and the unit it is paid by, or nothing where
// it has no currency or no amount.
function salaryOf(parts, type, data) {
  const number = (part) => (typeof data[parts[part]] === 'number' ? data[parts[part]] : null);
  const currency = choiceOf(fieldOf(type, parts.currency), data[parts.currency]) ?? text(data[parts.currency]);
  const amount = present({ '@type': 'QuantitativeValue', value: number('value'), minValue: number('minValue'), maxValue: number('maxValue'), unitText: choiceOf(fieldOf(type, parts.unitText), data[parts.unitText]) });
  if (!currency || (amount.value === undefined && amount.minValue === undefined)) return null;
  return { '@type': 'MonetaryAmount', currency, value: amount };
}

// An identifier, the publisher's name with the post's own value, as Google's guide gives it.
function identifierOf(value, name) {
  return value === '' ? null : present({ '@type': 'PropertyValue', name, value });
}

// The schema.org value a select's chosen option names, as its rule writes it, or null.
function choiceOf(field, value) {
  const named = field?.optionSchemas?.[value];
  return named === undefined ? null : named;
}

// The countries a text names, one by comma or line, each trimmed, the empty left out.
function countriesOf(value) {
  return text(value).split(/[,\n]/).map((one) => one.trim()).filter(Boolean);
}

// A post's field by its name.
const fieldOf = (type, name) => type.fields.find((field) => field.name === name) ?? null;

// A value as text, trimmed; '' for none.
function text(value) {
  return typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
}

// The last moment a field gives, in UTC, to the second: a moment as it is, and a day's last moment
// in the site's time zone `timeZone`; nothing for none.
function lastMoment(value, field, timeZone = UTC) {
  if (!(value instanceof Date) || Number.isNaN(value.valueOf())) return null;
  return momentOf(field?.type === 'date' ? new Date(startOfDay(dayAfter(dayIn(value, UTC)), timeZone).valueOf() - 1000) : value);
}

// The first moment a field gives, in UTC, to the second: a moment as it is, and a day's first moment
// in the site's time zone `timeZone`; nothing for none.
function firstMoment(value, field, timeZone = UTC) {
  if (!(value instanceof Date) || Number.isNaN(value.valueOf())) return null;
  return momentOf(field?.type === 'date' ? startOfDay(dayIn(value, UTC), timeZone) : value);
}

// A moment as the graph gives it, in UTC, to the second, as a content file holds it; nothing for
// none.
const utcMoment = (value) => (value instanceof Date ? momentOf(value) : null);

// The schema.org address of a value of a closed list that schema.org names by address.
const schemaOrgValue = (value) => `${SCHEMA_ORG}${value}`;
