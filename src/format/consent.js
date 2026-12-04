// The service registry: one content file, consent.json, written
// at every build beside settings.json, that lists every service a page of
// the site may let the visitor's browser reach, in the consent categories,
// with each service's facts, the site's departures from the consent rules,
// the consent texts in the site's language and the revision. The banner,
// the embeds, the tag manager, the cookie declaration and the security policy
// all read this one file.

import { inCatalogue, isCatalogueText } from '../catalogues.js';
import { CATEGORIES, CONSENT_STORAGE, HOST_KINDS, registryRevision } from '../consent/registry.js';

import { isWithoutStorage, tagManagerOf, tagManagerServices, trackerOf } from './tag-manager.js';
import { dayIn } from './time-zone.js';
import rules from './rules.json' with { type: 'json' };
import coreFacts from './services.json' with { type: 'json' };

// The path of the registry's file in the content folder.
export const CONSENT_FILE = 'consent.json';

// The settings group of Konzilo's own that holds the consent texts
// (settings-groups.json); the registry is written for a site it applies to,
// which is every site.
export const CONSENT_GROUP = 'consent';

// The registry's fixed lists and the consent's own storage item are the
// shared module's (src/consent/registry.js), which a site Konzilo does not
// build can copy.
export { CATEGORIES, CONSENT_STORAGE, HOST_KINDS, LIFETIME, SAFEGUARDS, STORAGE_KINDS } from '../consent/registry.js';

// The consent's own storage: the visitor's choice and its ID, in the
// consent's own local storage item; or, on a site that keeps the choice on
// a domain for every site below it (`consent.domain`), in a cookie on that
// domain, with the records that wait to be sent in the local storage item.
function consentStorage({ site }) {
  const { domain } = site.consent;
  const lifetime = `P${CONSENT_STORAGE.months}M`;
  return [{
    id: 'consent',
    name: { text: 'site.service.consent.name' },
    category: 'necessary',
    provider: null,
    purpose: domain ? { text: 'site.service.consent.purposeShared', values: { domain } } : { text: 'site.service.consent.purpose' },
    storage: domain
      ? [
          { name: CONSENT_STORAGE.name, kind: 'cookie', lifetime, party: 'first', domain },
          { name: CONSENT_STORAGE.name, kind: 'localStorage', lifetime, party: 'first' },
        ]
      : [{ name: CONSENT_STORAGE.name, kind: 'localStorage', lifetime, party: 'first' }],
    necessity: { text: 'site.service.consent.necessity' },
  }];
}

// Each embed service the site's pages show, with the core's facts of it
// (services.json) and the hosts its players load from, by the rule data.
// A provider that uses what it learns for its own advertising or profiling,
// or whose player stores what another uses so, makes its service marketing;
// any other is functional.
function embedServices({ embeds, facts }) {
  return [...embeds].map((id) => {
    const fact = facts[id];
    if (!fact) throw new Error(`the core has no facts of the embed service ${id}; add them to services.json`);
    return {
      id,
      name: rules.embeds.services[id].name,
      category: fact.advertising ? 'marketing' : 'functional',
      provider: fact.provider,
      purpose: fact.purpose,
      storage: fact.storage,
      hosts: { frames: playerHosts(rules.embeds.services[id]) },
      transfers: fact.transfers,
    };
  });
}

// The hosts a service's players load from: the host of each address form's
// player, in the rule data.
export function playerHosts(service) {
  return [...new Set(service.addresses.map((form) => new URL(form.player.replace(/\{[^}]+\}/g, 'x')).host))].sort();
}

// The ids of the core's own services (core-services.js), which no service an
// Admin declares may take.
export { coreServiceIds } from './core-services.js';

// The core features that add services to the registry, each a function of
// what the build knows to the services it adds: { site, settings, embeds,
// facts }, the site as checked, the values of settings.json, the ids of the
// embed services the site's pages show and the core's facts of them. A
// service is given as the registry holds it (content-format.md, "The
// service registry"), save that a text visitors read may be a text of the
// catalogues by its name, `{ text, values }` (catalogues.js, inCatalogue()),
// of which the registry takes the site's language's. A feature adds its function here, before the last, which
// gives the services an Admin declares (`declared`, from
// declared-services.js), as the tag manager (tag-manager.js) does.
const FEATURES = [consentStorage, embedServices, tagManagerServices, ({ declared }) => declared];

// The registry's file for a site.
//
// `site`: the site as checked. `settings`: the values settings.json holds,
// the consent texts among them, under CONSENT_GROUP. `embeds`: the ids of
// the embed services the site's pages show. `facts`: the core's facts of
// the embed services, as services.json holds them. `previous`: the registry
// as the last build wrote it, parsed, or null; it keeps the day the revision
// last changed, the day of the site's time zone it changed on. `now`: the moment of the build. `declared`: the services
// an Admin declares, as declaredServices() gives them.
//
// Returns { file, warnings, asksConsent }, each warning { consent, reason },
// `consent` the path in the site description of what it is about;
// `asksConsent` whether the registry holds a service beyond the necessary
// ones, which a visitor is asked to allow.
export function registryFile({ site, settings, embeds, facts = coreFacts, previous = null, now, declared = [] }) {
  const texts = settings[CONSENT_GROUP];
  const warnings = [];
  const given = FEATURES.flatMap((feature) => feature({ site, settings, embeds, facts, declared }));
  const services = given.map((service) => serviceOf(service, site.language));
  const ids = new Set();
  for (const service of services) {
    if (ids.has(service.id)) throw new Error(`two services of the registry have the id ${service.id}`);
    ids.add(service.id);
  }
  site.consent.departures.forEach((departure, index) => {
    if (departure.departure !== 'necessaryService') return;
    const service = services.find((found) => found.id === departure.service);
    if (!service) {
      warnings.push({ consent: `consent.departures.${index + 1}`, reason: { name: 'warning.departure-service', values: { service: departure.service } } });
      return;
    }
    service.category = 'necessary';
    service.necessity = departure.reason;
  });
  // Counting without storage is a mode of Matomo's own tracker alone.
  const withoutStorage = site.consent.departures.findIndex(isWithoutStorage);
  if (withoutStorage !== -1 && (tagManagerOf(settings) !== null || trackerOf(settings) === null)) {
    warnings.push({ consent: `consent.departures.${withoutStorage + 1}`, reason: { name: 'warning.departure-tracker', values: {} } });
  }
  services.sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const categories = CATEGORIES
    .map((id) => ({
      id,
      name: texts[`${id}Name`],
      description: categoryDescription(id, texts, site.consent.departures),
      services: services.filter((service) => service.category === id).map((service) => service.id),
    }))
    .filter((category) => category.services.length > 0);
  const departures = site.consent.departures.map((departure) => ({ ...departure }));
  const revision = registryRevision({ categories, services, departures });
  const kept = previous?.revision === revision && /^\d{4}-\d{2}-\d{2}$/.test(previous.revised ?? '');
  const revised = kept ? previous.revised : dayIn(now, site.timeZone);
  const registry = { revision, revised, categories, services, departures, texts: textsOf(texts) };
  // Only a site in several languages has a page in a language other than the registry's.
  if ((site.languages?.length ?? 0) > 1) {
    const byId = new Map(given.map((service) => [service.id, service]));
    registry.serviceTexts = Object.fromEntries(services
      .map((service) => [service.id, cataloguedFacts(byId.get(service.id), service, site.language)])
      .filter(([, named]) => Object.keys(named).length > 0));
  }
  const asksConsent = categories.some((category) => category.id !== 'necessary');
  return { file: { path: CONSENT_FILE, contents: `${JSON.stringify(registry, null, 2)}\n` }, warnings, asksConsent };
}

// A service as the registry holds it: its facts in the site's language (ADR 0066),
// with every kind of request's hosts, sorted.
function serviceOf(service, language) {
  return {
    id: service.id,
    name: inCatalogue(service.name, language),
    category: service.category,
    provider: service.provider ? { ...service.provider } : null,
    purpose: inCatalogue(service.purpose, language),
    storage: (service.storage ?? []).map((item) => ({ name: item.name, kind: item.kind, lifetime: item.lifetime, party: item.party, domain: domainOf(item, service) })),
    hosts: Object.fromEntries(HOST_KINDS.map((kind) => [kind, [...new Set(service.hosts?.[kind] ?? [])].sort()])),
    transfers: (service.transfers ?? []).map((transfer) => ({ country: transfer.country, safeguards: [...transfer.safeguards] })),
    necessity: service.category === 'necessary' ? inCatalogue(service.necessity, language) : null,
  };
}

// The facts of a service a visitor reads in words, which may be texts of the catalogues.
export const SERVICE_TEXTS = ['name', 'purpose', 'necessity'];

// The facts a visitor reads of a service, its name, its purpose and why it is necessary, that
// are texts of the catalogues, as the registry names them in `serviceTexts`: each fact a
// feature gave by its name in the catalogues, `{ text, values }`, which the registry holds in
// the site's language, and not one a departure gave in the site's words instead. A page in
// another language reads them in its own (servicesIn(), ADR 0066).
function cataloguedFacts(given, service, language) {
  return Object.fromEntries(SERVICE_TEXTS
    .filter((fact) => isCatalogueText(given[fact]) && service[fact] === inCatalogue(given[fact], language))
    .map((fact) => [fact, given[fact].values ? { text: given[fact].text, values: { ...given[fact].values } } : { text: given[fact].text }]));
}

// The registry's services in a language, a locale or a language tag: each fact that
// `serviceTexts` names as a text of the catalogues in that language's catalogue, else
// British English's (inCatalogue()), and every other fact as the registry holds it, so that
// a site's own services keep the words the site gives. A registry with no `serviceTexts`, a
// site's in one language or one an older core wrote, gives its services as they are.
export function servicesIn(registry, language) {
  const named = registry.serviceTexts ?? {};
  return registry.services.map((service) => (Object.hasOwn(named, service.id)
    ? { ...service, ...Object.fromEntries(Object.entries(named[service.id]).map(([fact, value]) => [fact, inCatalogue(value, language)])) }
    : service));
}

// A category's description from the consent texts: statistics' own where
// the site counts visits without storage before consent, which says so.
export function categoryDescription(id, texts, departures) {
  if (id === 'statistics' && departures.some(isWithoutStorage)) return texts.statisticsWithoutStorageDescription;
  return texts[`${id}Description`];
}

// The domain a stored item is on: the one its facts give, null for the
// host of the page that stores it, which is a first-party item's unless
// its facts name a domain shared with the sites below it, and for a
// third-party item the host its service shows in, else loads from, which
// is its provider's: the first of its frames, or of its scripts, requests,
// images, styles or fonts, `*.` left out; null where it reaches none.
function domainOf(item, service) {
  if (item.domain !== undefined) return item.domain;
  if (item.party === 'first') return null;
  const kinds = ['frames', ...HOST_KINDS.filter((kind) => kind !== 'frames')];
  const host = kinds.map((kind) => [...(service.hosts?.[kind] ?? [])].sort()[0]).find(Boolean);
  return host ? host.replace(/^\*\./, '') : null;
}

// The consent texts by where a visitor meets them, from the group's settings
// by name: `bannerTitle` is the banner's `title`. The registry holds the
// main language's; a page on a site in several languages takes its own
// language's from its settings.
const places = {
  banner: ['title', 'text', 'accept', 'reject', 'customise'],
  dialog: ['title', 'introduction', 'accept', 'reject', 'save', 'close'],
  footer: ['change', 'withdraw'],
  notice: ['withdrawn'],
  placeholder: ['question', 'button'],
  objection: ['text', 'objected', 'title', 'appeal', 'confirm', 'cancel'],
};

export function textsOf(texts) {
  const capital = (name) => `${name[0].toUpperCase()}${name.slice(1)}`;
  return Object.fromEntries(Object.entries(places).map(([place, names]) => [
    place,
    Object.fromEntries(names.map((name) => [name, texts[`${place}${capital(name)}`]])),
  ]));
}
