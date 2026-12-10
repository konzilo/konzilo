// What an Admin's *Privacy texts* page asks of the service in its role for editors (ADR 0052):
// Konzilo's suggested texts for the site's privacy policy, about what the core itself does on the
// site, one section per feature the site uses, in ADR 0052's order: hosting and backups, naming the
// publisher as the controller; consent and its records; each embed service the posts use; the tag
// manager's statistics; each service an Admin declared; forms; personal share links' records; the
// log of addresses not found; the log of policy violations; and search. Each is made from what the
// site runs with: the registry the site shows now and the publisher, from the consent revision of
// the release in use, which the build writes beside its pages; each form's retention, from the
// service's data; and the core's constants. A suggestion is what visitors will read, so it is in
// the content's language: the site's language, or on a site in several languages the one the Admin
// chooses at the page's top, the main language as the page opens; else British English, which the
// page says needs translating. Its explanation is the Admin's, in the interface language the page
// names (ADR 0066). When an Admin copies a section, the service keeps the SHA-256 of its text in the
// language copied, by a numbered schema step of the service's data, so that a section whose text in
// that language no longer has it is marked as changed there alone, for every Admin alike. An Admin's
// alone, an Editor told only that, and whoever may not write nothing.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { RELEASE_CONSENT_REVISION } from '../build/release.js';
import { CATALOGUES, catalogueFor, languageSubtag, localeTextIn, SOURCE_LANGUAGE, text, textParts } from '../catalogues.js';
import { CONSENT_STORAGE } from '../consent/registry.js';
import { factWords, formatLocale } from '../consent/words.js';
import { servicesIn } from '../format/consent.js';
import rules from '../format/rules.json' with { type: 'json' };
import { BEFORE_CONSENT, tagManagerIds, WITHOUT_STORAGE } from '../format/tag-manager.js';
import { KEPT as NOT_FOUND_KEPT } from '../not-found-counts.js';
import { answerJson, answerMethods, asAdmin, jsonOf } from './answers.js';
import { RECORD_MONTHS } from './consent-records.js';
import { MAIL_OFF, mailSettingsIn } from './mail.js';
import { RETENTION_DAYS, SPAM_DAYS } from './retention.js';
import { SEARCHES_KEPT } from './searches-without-results.js';
import { VIOLATION_DAYS } from './violations.js';

export const PRIVACY_TEXTS_PATH = '/_konzilo/privacy-texts';

// The service's data for the page, a numbered step of store.js: the digest of each section's text
// as an Admin last copied it, by the section's ID, and when.
export const PRIVACY_COPIES_STEP = `CREATE TABLE privacy_copy (
     section TEXT PRIMARY KEY,
     digest TEXT NOT NULL,
     copied_at TEXT NOT NULL
   ) STRICT;`;

// A later step: each copy kept by its section and its language, the tag of the site's language it
// was copied in, or '' for a site that declares none. A copy kept before names no language, '',
// and counts as the main language's.
export const PRIVACY_COPIES_BY_LANGUAGE_STEP = `CREATE TABLE privacy_copy_in (
     section TEXT NOT NULL,
     language TEXT NOT NULL,
     digest TEXT NOT NULL,
     copied_at TEXT NOT NULL,
     PRIMARY KEY (section, language)
   ) STRICT;
   INSERT INTO privacy_copy_in (section, language, digest, copied_at) SELECT section, '', digest, copied_at FROM privacy_copy;
   DROP TABLE privacy_copy;
   ALTER TABLE privacy_copy_in RENAME TO privacy_copy;`;

// The most a copy takes, as JSON, and the longest ID of a section.
const COPY_LIMIT = 4096;
const SECTION_AT_MOST = 200;
const DIGEST = /^[0-9a-f]{64}$/;

const EMBEDS = new Set(Object.keys(rules.embeds.services));
const TAG_MANAGERS = new Set(tagManagerIds());

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// The language the suggestions are in, by the site's main language, a locale, or null where it
// declares none: { language, untranslated }, its catalogue's, else British English's, which needs
// translating where the site's language is another.
export function suggestionLanguage(locale) {
  const subtag = languageSubtag(locale);
  if (subtag === null || Object.hasOwn(CATALOGUES, subtag)) return { language: subtag ?? SOURCE_LANGUAGE, untranslated: false };
  return { language: SOURCE_LANGUAGE, untranslated: true };
}

// A paragraph's parts as the page shows them: each run of words, and each gap for the Admin to
// fill in, { gap }, the words that say what goes there; adjacent words joined, and a value that is
// itself parts spread.
const joined = (parts) => parts.flat(Infinity).reduce((all, part) => {
  if (part === '' || part === null || part === undefined) return all;
  if (typeof part === 'string' && typeof all.at(-1) === 'string') all[all.length - 1] += part;
  else all.push(part);
  return all;
}, []);

// A paragraph as copied, each gap in square brackets.
const plain = (paragraph) => paragraph.map((part) => (typeof part === 'string' ? part : `[${part.gap}]`)).join('');

// The sections, each { id, heading, paragraphs, explanation, text }, `text` the heading and its
// paragraphs as copied. `revision`: the consent revision of the release in use. `site`: the site
// description in use. `forms`: the forms it declares. `retention(form)`: the days a form's
// submissions are kept. `mailed`: whether the site mails them. `personalShares`: where personal
// share links can be made, the server allowing them and the site sending mail, or a record of one
// is still kept, each of which keeps its recipient's address and when they opened it (ADR 0032),
// the most days a link lasts and the days that record is kept after it ends, { days, recordDays },
// as shares.js's privacyFigures() gives them; else null. `notFound`: whether the site counts the
// addresses not found. `language`: the suggestions', and `interfaceLanguage` the explanations'.
// `tag`: the site's language they are for, whose names of the categories they use, else the
// first language's.
export function privacySections({ revision, site, forms, retention, mailed, personalShares = null, notFound, language, interfaceLanguage, tag = null }) {
  const say = (name, values) => joined(textParts(language, name, values));
  const explain = (name, values) => text(interfaceLanguage, name, values);
  const facts = factWords(language, CATALOGUES);
  const explained = factWords(interfaceLanguage, CATALOGUES);
  const list = (items) => new Intl.ListFormat(formatLocale(language, CATALOGUES), { type: 'conjunction' }).format(items);
  const days = (count) => facts.lifetime(`P${count}D`);
  const months = (count) => facts.lifetime(`P${count}M`);
  // The core's services in the suggestions' language, a site's own in its words (ADR 0066).
  const services = servicesIn({ services: [], ...revision.registry }, language);
  const { departures = [] } = revision.registry;
  const publisherName = typeof revision.publisher?.name === 'string' ? revision.publisher.name.trim() : '';
  const publisher = publisherName === '' ? { gap: text(language, 'privacy.gap.publisher') } : publisherName;
  const categories = (revision.languages?.[tag] ?? Object.values(revision.languages ?? {})[0])?.categories ?? [];
  const categoryName = (id) => categories.find((category) => category.id === id)?.name ?? id;

  const sections = [];
  const add = (id, heading, paragraphs, explanation) => {
    const shown = paragraphs.map(joined).filter((paragraph) => paragraph.length > 0);
    sections.push({ id, heading, paragraphs: shown, explanation, text: [heading, ...shown.map(plain)].join('\n\n') });
  };
  const sentences = (...each) => each.filter((one) => one.length > 0).flatMap((one, at) => (at === 0 ? [one] : [' ', one]));

  add('hosting', text(language, 'privacy.hosting.heading'), [
    say('privacy.hosting.controller', { publisher }),
    say('privacy.hosting.server'),
    say('privacy.hosting.backups', { place: { gap: text(language, 'privacy.gap.backupPlace') }, period: { gap: text(language, 'privacy.gap.backupPeriod') } }),
  ], explain('privacy.hosting.explanation'));

  if (services.some((service) => service.category !== 'necessary')) {
    add('consent', text(language, 'privacy.consent.heading'), [
      say('privacy.consent.asks'),
      say('privacy.consent.choice', { period: months(CONSENT_STORAGE.months) }),
      say('privacy.consent.records', { period: months(RECORD_MONTHS) }),
    ], explain('privacy.consent.explanation', { choice: explained.lifetime(`P${CONSENT_STORAGE.months}M`), records: explained.lifetime(`P${RECORD_MONTHS}M`) }));
  }

  // A service's section: what it is, from `intro`, and what it does; whether it waits for consent;
  // who receives what the browser sends it; what it stores; and where its data may go.
  const serviceParagraphs = (service, intro, storesNothing) => {
    const consent = service.category === 'necessary'
      ? say('privacy.service.necessary', { necessity: typeof service.necessity === 'string' ? service.necessity : '' })
      : say('privacy.service.consent', { category: categoryName(service.category) });
    const provider = isObject(service.provider)
      ? say('privacy.service.provided', { service: service.name, provider: service.provider.name, country: facts.country(service.provider.country), privacyPolicy: service.provider.privacyPolicy })
      : say('privacy.service.run', { service: service.name, publisher });
    const storage = Array.isArray(service.storage) && service.storage.length > 0
      ? say('privacy.service.stores', { items: list(service.storage.map((item) => text(language, 'privacy.service.item', { name: item.name, kind: facts.kind(item.kind) ?? item.kind, lifetime: facts.lifetime(item.lifetime) }))) })
      : say(storesNothing);
    const transfers = (service.transfers ?? []).map(({ country, safeguards = [] }) => {
      if (typeof country !== 'string') return text(language, 'site.consent.declaration.unnamed');
      if (safeguards.length === 0) return text(language, 'site.consent.declaration.unguarded', { country: facts.country(country) });
      return text(language, 'site.consent.declaration.transfer', { country: facts.country(country), safeguards: list(safeguards.map((safeguard) => text(language, `site.consent.declaration.safeguard.${safeguard}`))) });
    });
    return [
      sentences(say(intro, { service: service.name }), say('privacy.service.purpose', { purpose: service.purpose ?? '' }), consent.map((part) => (typeof part === 'string' ? part.trimEnd() : part))),
      sentences(provider, storage, transfers.length > 0 ? say('privacy.service.transfers', { transfers: transfers.join('; ') }) : []),
    ];
  };

  for (const service of services.filter(({ id }) => EMBEDS.has(id))) {
    add(`embed:${service.id}`, service.name, serviceParagraphs(service, 'privacy.embed.intro', 'privacy.service.storesNothing'), explain('privacy.embed.explanation', { service: service.name }));
  }
  for (const service of services.filter(({ id }) => TAG_MANAGERS.has(id))) {
    const ways = departures.filter(({ departure }) => departure === BEFORE_CONSENT || departure === WITHOUT_STORAGE)
      .map(({ departure }) => say(`site.consent.declaration.departure.${departure}`));
    add(`tag-manager:${service.id}`, service.name, [...serviceParagraphs(service, 'privacy.tagManager.intro', 'privacy.service.storesNone'), ...ways], explain('privacy.tagManager.explanation', { service: service.name }));
  }
  for (const service of services.filter(({ id }) => id !== 'consent' && !EMBEDS.has(id) && !TAG_MANAGERS.has(id))) {
    add(`service:${service.id}`, service.name, serviceParagraphs(service, 'privacy.declared.intro', 'privacy.service.storesNone'), explain('privacy.declared.explanation', { service: service.name }));
  }

  const declared = Object.values(forms ?? {});
  if (declared.length > 0) {
    add('forms', text(language, 'privacy.forms.heading'), [
      sentences(say('privacy.forms.kept'), mailed ? say('privacy.forms.mailed') : []),
      ...declared.map((form) => say('privacy.forms.retention', { form: localeTextIn(form.label, tag ?? language) ?? form.name, period: days(retention(form.name)) })),
      say('privacy.forms.spam', { period: days(SPAM_DAYS) }),
    ], explain('privacy.forms.explanation'));
  }

  if (personalShares) {
    const { days: lasts, recordDays } = personalShares;
    const none = recordDays === 0;
    add('personal-shares', text(language, 'privacy.personalShares.heading'), [
      say('privacy.personalShares.kept'),
      say(none ? 'privacy.personalShares.periodNone' : 'privacy.personalShares.period', { days: days(lasts), period: days(recordDays) }),
    ], explain(none ? 'privacy.personalShares.explanationNone' : 'privacy.personalShares.explanation', { period: explained.lifetime(`P${recordDays}D`) }));
  }

  if (notFound) {
    add('not-found', text(language, 'privacy.notFound.heading'), [say('privacy.notFound.text', { period: days(NOT_FOUND_KEPT / 86400) })], explain('privacy.notFound.explanation'));
  }

  // Every release has a policy, which reports what it blocks (ADR 0051).
  add('violations', text(language, 'privacy.violations.heading'), [say('privacy.violations.text', { period: days(VIOLATION_DAYS) })], explain('privacy.violations.explanation'));

  // Search, and the log of searches without results, which every site with search keeps (ADR 0053).
  if (site?.search) add('search', text(language, 'privacy.search.heading'), [say('privacy.search.text'), say('privacy.search.unfound', { period: days(SEARCHES_KEPT / 86400) })], explain('privacy.search.explanation'));

  return sections;
}

// The site's language whose texts are asked for, by its tag, `asked`, or where that is null its main
// one: { locale, tag, main, key }, `key` what its copies are kept by, its tag, or '' on a site
// that declares no language; null for a tag that is none of the site's languages.
function languageOf(described, asked) {
  const languages = described?.languages ?? [];
  if (languages.length === 0) return asked === null ? { locale: null, tag: null, main: true, key: '' } : null;
  const found = asked === null ? languages[0] : languages.find(({ tag }) => tag === asked);
  return found === undefined ? null : { locale: found.locale, tag: found.tag, main: found.main === true, key: found.tag };
}

export const digestOf = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

// Whether a release's file holds what the page reads: a consent revision with the registry's
// services, as the build writes it.
const holdsRegistry = (held) => isObject(held) && isObject(held.registry) && Array.isArray(held.registry.services) && held.registry.services.every((service) => isObject(service) && typeof service.id === 'string' && typeof service.name === 'string');

// The page's answers. `store`: as store.js opens it, or null. `site()`: the site description in
// use, as checked, or null. `forms()`: the forms it declares. `releases`: the folder of the
// releases the web server serves, or null. `notFound`: whether the site counts the addresses not
// found. `personalShares()`: the figures personal share links keep a record by, as
// privacySections() takes them, where one can be made now, the server allowing them and the site
// sending mail, or a record of one is still kept, else null; it throws where they cannot be read.
// Where it is null, there is none. `mailStart`: the mail settings in use until an Admin keeps any,
// as mail.js's mailSettingsIn() takes them.
// `adminOf(credential)`: as answers.js's asAdmin() takes it. `now()`: the moment. `warn`: the
// service's log.
//
// Gives { owns(pathname), answer(incoming, outgoing, pathname, searchParams) }.
export function privacyTextsPage({ store, site, forms, releases, notFound, personalShares = null, mailStart = MAIL_OFF, adminOf, now = () => new Date(), warn = console.error }) {
  const copies = store && {
    all: store.prepare('SELECT section, language, digest, copied_at FROM privacy_copy'),
    keep: store.prepare('INSERT INTO privacy_copy (section, language, digest, copied_at) VALUES (?, ?, ?, ?) ON CONFLICT (section, language) DO UPDATE SET digest = excluded.digest, copied_at = excluded.copied_at'),
  };

  // The consent revision of the release in use, or null where there is none to read the page
  // from, as before the first public build; a file that cannot be read throws.
  const revision = () => {
    if (releases === null) return null;
    let held;
    try {
      held = JSON.parse(readFileSync(join(releases, 'current', RELEASE_CONSENT_REVISION), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
      throw error;
    }
    return holdsRegistry(held) ? held : null;
  };

  // What the page is shown, in the interface language `interfaceLanguage`, for the site's language
  // `chosen`, as languageOf() gives it: { language, untranslated, sections }, and on a site in
  // several languages `languages`, their tags, the main one first, and `contentLanguage`, the chosen
  // one's; each section with its digest and how it stands in that language, `new` where no Admin
  // has copied it, `copied` where its text is as last copied, with when, and `changed` where it is
  // not; or { unpublished } where the release in use holds no registry.
  const shown = (interfaceLanguage, shareFigures, chosen) => {
    const held = revision();
    if (held === null) return { unpublished: true };
    const described = site();
    const { language, untranslated } = suggestionLanguage(chosen.locale);
    const kept = store.formSettings();
    const sections = privacySections({
      revision: held,
      site: described,
      forms: forms(),
      retention: (form) => kept[form]?.retention ?? RETENTION_DAYS,
      mailed: mailSettingsIn(store, mailStart).adapter !== MAIL_OFF.adapter,
      personalShares: shareFigures,
      notFound,
      language,
      interfaceLanguage,
      tag: chosen.tag,
    });
    // The copies in the chosen language, and where it is the main one, those kept before copies
    // named their language, which count as its own.
    const rows = copies.all.all();
    const copied = new Map([
      ...(chosen.main ? rows.filter((row) => row.language === '') : []),
      ...rows.filter((row) => row.language === chosen.key),
    ].map((row) => [row.section, row]));
    const languages = described?.languages ?? [];
    return {
      language,
      untranslated,
      ...(languages.length > 1 ? { languages: languages.map(({ tag }) => tag), contentLanguage: chosen.tag } : {}),
      sections: sections.map((section) => {
        const digest = digestOf(section.text);
        const last = copied.get(section.id);
        const state = last === undefined ? 'new' : last.digest === digest ? 'copied' : 'changed';
        return { ...section, digest, state, ...(state === 'copied' ? { copiedAt: last.copied_at } : {}) };
      }),
    };
  };

  return {
    owns: (pathname) => pathname === PRIVACY_TEXTS_PATH,

    async answer(incoming, outgoing, pathname, searchParams) {
      if (!['GET', 'POST'].includes(incoming.method)) return answerMethods(incoming, outgoing, ['GET', 'POST']);
      if (!store) {
        incoming.resume();
        return answerJson(outgoing, 404, {});
      }
      if (!await asAdmin(incoming, outgoing, adminOf)) return undefined;
      const interfaceLanguage = catalogueFor(searchParams.get('language'));
      const given = incoming.method === 'POST' ? await jsonOf(incoming, outgoing, COPY_LIMIT) : null;
      if (given === undefined) return undefined;
      if (incoming.method === 'GET') incoming.resume();
      if (given !== null && !(isObject(given) && typeof given.section === 'string' && given.section.length <= SECTION_AT_MOST && typeof given.digest === 'string' && DIGEST.test(given.digest))) {
        return answerJson(outgoing, 400, {});
      }
      let page;
      let shareFigures;
      let chosen;
      try {
        // The site's language asked for, or as the page opens, its main one; a copy only in one
        // of its languages.
        chosen = languageOf(site(), searchParams.get('contentLanguage'));
        if (chosen === null && given === null) chosen = languageOf(site(), null);
        if (chosen === null) return answerJson(outgoing, 404, {});
        shareFigures = personalShares === null ? null : await personalShares();
        page = shown(interfaceLanguage, shareFigures, chosen);
      } catch (error) {
        warn(`The privacy texts could not be made: ${error.message}`);
        return answerJson(outgoing, 502, {});
      }
      if (given === null) return answerJson(outgoing, 200, page);
      if (page.unpublished) return answerJson(outgoing, 404, {});
      const section = page.sections.find(({ id }) => id === given.section);
      if (section === undefined) return answerJson(outgoing, 404, {});
      // A copy of a text the Admin was not shown keeps nothing: the page is given as it stands.
      if (section.digest !== given.digest) return answerJson(outgoing, 409, page);
      copies.keep.run(section.id, chosen.key, section.digest, now().toISOString());
      return answerJson(outgoing, 200, shown(interfaceLanguage, shareFigures, chosen));
    },
  };
}
