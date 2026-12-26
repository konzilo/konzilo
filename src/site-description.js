// The site description: the one file in a site repository,
// `site-description.json` at its root, that declares the site's content
// model. Astro reads what it declares as typed content collections.
//
// siteDescription() checks a description as declared and returns it in the
// form the readers use. Every problem is named at once, by its path in the
// file; a description with any problem is refused whole.

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { catalogueFor, INTERFACE_LANGUAGES, labelIn, localeTextIn, SOURCE_LANGUAGE } from './catalogues.js';
import { freeze, interfaceLanguagesNamed, isLinkAddress, isObject, label, onlyKeys as checkedKeys, SERVICE_ID, text } from './checks.js';
import { addressSteps, DATE_TOKENS, feedAt, feedName, searchPages, stepsGive, takesSteps } from './format/addresses.js';
import { ADMIN_PATH, ADMIN_PATH_SHAPE, adminPathAt, adminPaths } from './format/admin-path.js';
import { reservedBy } from './format/redirects.js';
import { ARTICLE, BUILT_IN_TAXONOMIES, BUILT_IN_TYPES, catalogueLabel, EVERY_STRUCTURED_DATA_TYPE, fieldsWith, relatedPoints } from './format/built-in-types.js';
import { isMappedKind, MAPPED, MAPPED_KINDS, mappingOf, OPTION_SCHEMA, requiredGroups, STRUCTURED_DATA, withArticle } from './format/mapped-types.js';
import { COUNTRY } from './format/countries.js';
import { datasetsOf, DATASETS_FOLDER } from './format/datasets.js';
import { sourcesOf } from './format/sources.js';
import { DOCUMENT, DOCUMENT_LIBRARY_FOLDER, DOCUMENTS_FOLDER } from './format/documents.js';
import { isOwnField, MOMENT, POST } from './format/field-kinds.js';
import { IMAGE_LIBRARY_FOLDER, MEDIA_FOLDER } from './format/masters.js';
import { suffixTakenIn } from './format/public-suffixes.js';
import { readComponents, withComponents } from './format/components.js';
import { KONZILO_COMPONENTS, KONZILO_PRESENTATIONS } from './format/konzilo-components.js';
import rules from './format/rules.json' with { type: 'json' };
import { resolvedZone, UTC } from './format/time-zone.js';
import { TRANSLATIONS_TOGETHER } from './format/publishing-sets.js';
import { TRIGGERS } from './format/triggers.js';
import { FEED_ITEM, ORIGINAL_ADDRESS } from './format/feed-post.js';
import { VIDEO_FACTS } from './format/embeds.js';
import { SOURCE_ITEM } from './format/source-post.js';
import { COMING_SUFFIX, DATE_BY_MOMENT, isComingFolder, VERSION_MOMENT, VERSION_OF } from './format/coming-version.js';
import { PARTS } from './refusals.js';
import { coreSettingsGroups, groupsFor, settingsGroups } from './settings-groups.js';
import { isSiteFile, siteJson } from './site-repository.js';

// Where a site keeps its description, relative to the site repository's root.
export const SITE_DESCRIPTION_FILE = 'site-description.json';

// The keys a site description takes at its top, each part of Konzilo's public API
// (docs/public-api.md), which a test holds to this list.
export const SITE_DESCRIPTION_KEYS = Object.freeze(['language', 'languages', 'interfaceLanguage', 'timeZone', 'adminPath', 'images', 'types', 'taxonomies', 'presentations', 'menus', 'settings', 'consent', 'security', 'forms', 'datasets', 'sources', 'search', 'components', 'componentsFrom', 'componentLabels', 'componentChecks']);

// The reserved paths: everything below this prefix, on the site's own host
// and its pre-launch address, belongs to the site's services, its public
// endpoint and its search. No type's address and no page
// of a build may lie there.
export const RESERVED_PREFIX = '/_konzilo/';

// A locale's shape: a language subtag
// of two or three lowercase letters, then a region of two capitals, then a
// variant, such as `fi`, `sv_SE` or `de_DE_formal`.
export const LOCALE = /^[a-z]{2,3}(?:_[A-Z]{2}(?:_[A-Za-z0-9]+)?)?$/;

// The language tag of a locale, as HTML takes it (BCP 47): the locale's first
// two parts joined by a hyphen, `sv-SE` for
// `sv_SE` and `de-DE` for `de_DE_formal`. A site that declares no language,
// whose locale is null, says `en`.
export function languageTag(locale) {
  return locale === null ? 'en' : locale.split('_').slice(0, 2).join('-');
}

// The fields the core gives meaning to, by the name the content file gives
// them, each with the keys it takes. The title is always written, so it is not
// declared. The content format document names each (content-format.md).
export const CORE_FIELDS = Object.freeze({
  date: Object.freeze([]),
  modified: Object.freeze([]),
  excerpt: Object.freeze(['required']),
  image: Object.freeze(['required']),
  // The parts of an article (article-parts.js), each a text but the teaser: the post's
  // name in breadcrumbs, the headline's eyebrow, main headline and subheadline, the
  // standfirst, and the teaser, which shows the post elsewhere, with its image, headline
  // and text.
  breadcrumb: Object.freeze([]),
  eyebrow: Object.freeze([]),
  headline: Object.freeze(['required']),
  subheadline: Object.freeze([]),
  standfirst: Object.freeze(['required']),
  teaser: Object.freeze([]),
});

// The core's fields that hold a plain text, which the intake writes as one.
export const TEXT_FIELDS = Object.freeze(['excerpt', 'breadcrumb', 'eyebrow', 'headline', 'subheadline', 'standfirst']);

// The value types of the site's own fields and settings, and the editor
// controls each may be shown with. A post, an insert and an image are a site
// setting's alone: the choice of one published post of a type with an address,
// written as the post's title and current address; the choice of an insert, a
// published post of the one type without an address the setting names, which
// a template places, written as the post's title and its content file; and the
// choice of an image, written as its master's address with its alt text. A
// text shown as a country is the choice of one, written as its two-letter code
// (format/countries.js). The content format document names each type
// (content-format.md).
export const SETTING_TYPES = Object.freeze({
  string: Object.freeze(['text', 'textarea', 'select', COUNTRY]),
  number: Object.freeze(['number']),
  integer: Object.freeze(['number']),
  boolean: Object.freeze(['toggle']),
  date: Object.freeze(['date']),
  post: Object.freeze(['post']),
  insert: Object.freeze(['insert']),
  image: Object.freeze(['image']),
});

// The type of a setting that chooses an insert, and the key by which it names the
// type it chooses among.
export const INSERT = 'insert';
export const POST_TYPE = 'postType';

// The type of a setting that chooses an image.
export const IMAGE = 'image';

// The value types of a post's fields of the site's own, which never choose an
// insert or an image, and may name documents of the document library, or hold a
// moment, which no setting does. A post's field of the type `post` chooses posts
// of the types it names, `postTypes`, by their IDs, as many as its `most` (ADR
// 0088), where a setting of that type chooses one post with an address. A field
// of the type `moment` holds a day and a time of day, written in UTC as the
// post's own date is, where one of the type `date` holds a day with no zone
// (ADR 0083).
export { MOMENT };
export const FIELD_TYPES = Object.freeze({
  ...Object.fromEntries(Object.entries(SETTING_TYPES).filter(([type]) => type !== INSERT && type !== IMAGE)),
  [MOMENT]: Object.freeze([MOMENT]),
  [DOCUMENT]: Object.freeze([DOCUMENT]),
});

// The key by which a post's field of the type `post` names the types it chooses among.
export const POST_TYPES = 'postTypes';

// The frontmatter key that holds a post's old addresses, the addresses it had
// before its slug changed, in every type with an address. Every
// such post has them, so no field is declared by this name.
export const OLD_ADDRESSES = 'oldAddresses';

// The frontmatter key that holds a post's other addresses, the rules that
// lead to it, in every type with an address.
export const OTHER_ADDRESSES = 'otherAddresses';

// The frontmatter key that names a post's translation set, on a site in
// several languages, when the post has a translation.
export const TRANSLATION_KEY = 'translationKey';
// What that key holds once written: sixteen hexadecimal digits.
export const TRANSLATION_KEY_PATTERN = /^[0-9a-f]{16}$/;

// Konzilo's own field group, the search and sharing fields: `"seo": {}` among
// a type's fields, which takes no keys. These are the frontmatter's `seo` map's
// keys, in the map's order.
export const SEO_FIELD = 'seo';
export const SEO_KEYS = Object.freeze(['title', 'description', 'canonical', 'socialTitle', 'socialDescription', 'socialImage', 'socialImageAlt', 'socialImageFocalPoint', 'schema', 'noindex', 'nofollow']);
// How a source file holds them: in three groups, as an editor sees them, each a key of
// the source file's own beside the post's fields, and not as the content file's flat
// map. Each group's keys as the source names them, with the key each is written under;
// the sharing image is { src, alt, focalPoint }, written as `socialImage`, `socialImageAlt` and
// `socialImageFocalPoint`.
export const SEO_PARTS = Object.freeze({
  search: Object.freeze({ title: 'title', description: 'description', canonical: 'canonical', noindex: 'noindex', nofollow: 'nofollow' }),
  sharing: Object.freeze({ image: 'socialImage', title: 'socialTitle', description: 'socialDescription' }),
  structured: Object.freeze({ schema: 'schema' }),
});

// The keys the core reads from a post's source file beside its type's fields, whatever the type
// declares: what a key nothing declares is told from, which the intake warns of and leaves out
// (ADR 0027). A key the core comes to read from a post's source file is added here. `parent` is
// read in a hierarchical type alone, and the search and sharing fields' groups where the type has
// them (sourceKeysOf()). The last three are a coming version's: the post it is of, the moment it
// goes out, and whether that moment dates the post (format/coming-version.js).
export const SOURCE_KEYS = Object.freeze(['title', 'slug', 'status', 'date', TRIGGERS, OTHER_ADDRESSES, TRANSLATION_KEY, TRANSLATIONS_TOGETHER, ORIGINAL_ADDRESS, FEED_ITEM, SOURCE_ITEM, VERSION_OF, VERSION_MOMENT, DATE_BY_MOMENT]);

// Every key a post of `type` may hold in its source file: the core's own, and each of its fields
// by its name, the search and sharing fields by their three groups and by the single `seo` map
// these replaced, which the intake refuses.
export function sourceKeysOf(type) {
  return new Set([
    ...SOURCE_KEYS,
    ...(type.hierarchical ? ['parent'] : []),
    ...type.fields.flatMap((field) => (field.kind === SEO_FIELD ? [SEO_FIELD, ...Object.keys(SEO_PARTS)] : [field.name])),
  ]);
}

// The site's identity: its title, logo and site icon, which settings.json holds
// before the site's own settings, under these names. No setting of the site's own, and no settings
// group of Konzilo's, takes one of them.
export const IDENTITY = Object.freeze(['title', 'logo', 'logoDark', 'icon']);

// How an editor writes a type's bodies: as text, in the body field, or as a tree of their
// levels, in the structure field, for bodies built of components.
export const EDITORS = Object.freeze(['text', 'structure']);

// The elements a type's posts may hold in their bodies, by the names in the rule data
// with the site's components (`known`), or any name where `known` is null, the description read
// without the components it takes.
function elementsOf(elements, path, known, problems) {
  if (!Array.isArray(elements) || !elements.every((element) => typeof element === 'string')) {
    problems.push(`${path}: must list the elements the type takes, by name`);
    return [];
  }
  for (const element of elements) {
    if (known !== null && !Object.hasOwn(known.elements, element)) problems.push(`${path}: the core cannot publish the element ${JSON.stringify(element)}`);
  }
  if (new Set(elements).size !== elements.length) problems.push(`${path}: names an element twice`);
  return [...elements];
}

// Konzilo's own components, which every site has (ADR 0100), as readComponents() reads them, each
// marked `builtIn`; and the rule data with them, which a body is read against where there is no site
// description.
const KONZILO = freeze(Object.fromEntries(Object.entries(readComponents(KONZILO_COMPONENTS, rules, 'components', [], label)).map(([name, component]) => [name, { ...component, builtIn: true }])));
const KONZILO_RULES = withComponents(rules, KONZILO);

// The structured data types a post may be given in place of its type's
// template, schema.org's names, which the rule data lists.
export const SCHEMA_TYPES = Object.freeze([...rules.structuredDataTypes]);

// The descriptions checked, by the settings groups they were checked with,
// and what siteDescription() returned.
const checked = new WeakMap();
const results = new WeakSet();

// A description as declared (the parsed JSON) to the form the readers use:
//
//   { language: <locale> or null,
//     languages: [ { locale, tag, prefix, main } ],
//     interfaceLanguage: <interface language>,
//     timeZone: <IANA name of a time zone>,
//     adminPath: <path> or null,
//     types: { <post type>: { name, builtIn, label, plural, collection, address, feed, hierarchical, search, elements, fields, editor, structuredDataTypes } },
//     taxonomies: { <taxonomy>: { name, builtIn, label, plural, collection, hierarchical, image, address, feed } },
//     images: { smallestWidth, displayWidth } or null,
//     menus: { <menu>: { name, label } },
//     settings: [ { name, label, type, control, options, required, translated, postType } ],
//     consent: { departures: [ { departure, service, reason } ], domain },
//     security: { includeSubDomains, frameAncestors: [ <origin> ], dataImages },
//     forms: { <form>: { name, label, button, editable, fields: [ { name, label, labelParts, kind, required, maxLength, options, help } ] } },
//     datasets: { <dataset>: { name, label, columns: [ { name, type, required, label, translated } ], key: [ <column> ], source } },
//     sources: { <source>: { name, label, module, types: [ <type> ], datasets: [ <dataset> ], every, staleAfter, settings: [ { name, label, secret } ] } },
//     search: { address } or null,
//     components: { <component>: { name, element, label, form, body, attributes, reasons } } or null,
//     componentsFrom: <path or package specifier> or null,
//     componentChecks: <path or package specifier> or null,
//     groups: [ { name, label, description, settings, types, each } ] }
//
// The language is the one the site's content is written in, a locale, or null for a
// site that declares none; on a site with several languages, its main language. The
// languages are the site's, in the order declared, the main language first: each by its
// locale (`sv_SE`), its language tag (`sv-SE`, languageTag()), its prefix, the first
// segment of its pages' addresses, and whether it is the main language. A prefix is the
// language subtag (`sv`), or the whole tag in lowercase (`en-gb`) where another of the
// site's locales starts with the same subtag, as two variants of one language do. A
// site with one language gives it with no prefix (null), and a site that declares none
// gives none. The interface language is the one the editor's interface takes where an
// editor has chosen none (interfaceLanguageOf()). The time zone is the one every day
// and time a visitor reads is reckoned in, and a type's address's date, by its IANA
// name, `UTC` for a site that declares none (format/time-zone.js). The admin path is
// the path the public site leads to the editor, `/admin` for a site that declares none,
// or null for one that declares false (adminPathOf()). A type named `canvas`, `page` or
// `article` is the
// core's own, built in (format/built-in-types.js), and `builtIn` names it, null on a
// type of the site's own: the site gives it what it gives any type but its fields, its
// label and plural where it wants its own, and fields of its own, and the type has the
// core's fields, with the site's own before the search and sharing fields. A type's
// `structuredDataTypes` are those its posts may have, its default first: a built-in type's
// the core's, and a type of the site's own's those it declares, else a page's. An article
// brings the built-in taxonomies `authors`, `category` and `topics`, first among the
// taxonomies, to which a site may give an address, a feed and a label of its own; on a
// site without the article, a taxonomy of one of these names is the site's own. Where a
// built-in type or taxonomy has no label of the site's, it has the core's, from the
// catalogues, in the form of a label by language. A label of the site's own, a type's or a
// taxonomy's `label` and `plural`, a menu's, a setting's, a field's, a
// presentation's and its options', and a component's and its attributes', is as
// declared: one text for every language, or an object of a text by interface
// language, `en` among them (checks.js, label()), which catalogues.js's labelIn()
// gives in a language. A form's label and its fields' are one text, since
// visitors read them. A type's address is
// where visitors reach each of its posts, a path from the site's root with
// `{slug}` as its last segment, or `{path}` in a hierarchical type, whose
// posts have parents, and before it tokens of the post's date and of the term
// of a field that takes one (format/addresses.js); null for a type whose posts have
// no page of their own. On a site with several languages it may be an object
// of an address by locale, one for each language, as declared. A type's
// `search` says whether its posts are in the site's search: every
// type with an address is, on a site with search, unless it declares
// `"search": false`. A type's `feed` is the address of its RSS feed, and a
// taxonomy's that of each term's, with `{slug}` for the term's slug, or null
// for none. A taxonomy's `address` is where visitors reach each of
// its terms' pages, as a type's is, with `{slug}`, or `{path}` in a
// hierarchical taxonomy, the slugs of the term's parents and its own; null for
// a taxonomy whose terms have no page, which no taxonomy has unless it
// declares one. `components` are the directives the site declares of its
// own, as format/components.js reads them, each an element of the rule data
// that siteRules() gives: those it takes whole from the JSON file
// `componentsFrom` names in the site repository, a package's or its own
// (site-repository.js), with the labels it gives them under `componentLabels`,
// and the texts it gives over those of their reasons there, and its own after
// them; null where the description is read without what it takes. A component's
// `reasons` are the texts of the reasons its check gives by name, each
// { short, what, how }, none where it declares none. `componentChecks` is the module that checks what they hold, a
// package's or the site's own. Each field is { name, kind, required } and what its kind
// needs: `date`, `modified`, `excerpt` and `image`, the core's own; `seo` ({ keys },
// SEO_KEYS), Konzilo's own; `terms` ({ taxonomy }), `meta` ({ label, type, control,
// options, optionLabels, translated }), `document` ({ label, type, control, most,
// translated }) or `post` ({ label, type, control, most, postTypes, translated }, postTypes
// the names of the types it chooses among), a field of the site's own, a select's `options`
// its values and `optionLabels` each value's label, one text or texts by locale
// (labelledOptions()), `translated` whether it is written per language or holds the same
// value in every language (fieldTranslated()). `images`
// gives the widths uploads are checked against: an image narrower than the
// smallest is refused, one narrower than the display width the site usually
// shows images at is warned about. A menu is a place in the site's design,
// named as the design names it, and on a site with several
// languages a place per language. The site settings take the form of a type's
// fields of the site's own, in the order declared, and a text may be
// `translated`, true only when declared, with a value per language. `consent` holds the site's departures from
// the consent rules, each one of DEPARTURES with its reason, a
// necessaryService's naming its service, in the order declared, none for a
// site that declares none; and the domain the consent choice is kept on,
// for every site below it, or null, where each site keeps its own. `security` holds the site's opt-ins to its security
// headers: HSTS for every subdomain of its host too, and the
// origins, each `https://` and a host, that may frame its pages beside its
// own; none for a site that declares none. `forms` are the forms the site
// declares, each by the last segment of its address on the endpoint,
// /_konzilo/forms/<form>, with its label, its button's text, or null for the site's word for
// sending, the texts an editor may change where it is placed (EDITABLE_FORM_TEXTS), and its fields
// in order: each field of one of FIELD_KINDS, with its label, as its words and its parts, whether
// it is required, a text's `maxLength` in characters, a choice's `options` and a `help` text or
// null. The form's label, its button's text and its fields' labels, label parts, help texts and
// options are each one text, or on a site in several languages one by locale as declared, which
// formIn() gives in one language. `datasets` are the
// datasets the site declares, each by the name of its file, `datasets/<name>.csv`, as
// format/datasets.js reads them: its label, its columns in order, its key, always a list, and the
// data source that writes it, or null where editors write it; none for a site that declares none. `sources` are the
// data sources the site declares, each by its name, as format/sources.js reads them: its label, its
// module, the types and datasets it writes, the minutes between its runs and after which it is
// stale, and the settings an Admin gives it; none for a site that declares none. `search` is the
// site's search, the public address of its search page, or null for
// a site without search, which has no search page, box or index. `groups` are
// Konzilo's own settings groups as settingsGroups() reads them, by default the
// core's (settings-groups.js): no setting of the site's own takes the name of
// any of them, and the result's `groups` are those that apply to the site, as
// groupsFor() gives them. `fromSite` gives the JSON of a file of the site
// repository that the description names, the components it takes
// (`componentsFrom`), by its path or its package specifier, and throws where it
// cannot (site-repository.js, siteJson()); readSiteDescription() gives it.
// Without it, the description is read without the components it takes: its
// `components` are null, a type may name any element beside the core's and the
// site's own, and siteRules() refuses it, so that no body is read against it.
// Throws an Error naming every problem. What it returns it takes back as it is.
export function siteDescription(declared, groups = coreSettingsGroups(), fromSite = null) {
  if (results.has(declared)) return declared;
  const read = settingsGroups(groups);
  if (!checked.has(read)) checked.set(read, new WeakMap());
  const known = checked.get(read);
  // What a description takes from the site repository may differ by where it is read.
  const kept = isObject(declared) && declared.componentsFrom === undefined;
  if (kept && known.has(declared)) return known.get(declared);
  const problems = [];
  const result = description(declared, read, fromSite, problems);
  if (problems.length > 0) {
    throw new Error(`the site description is not valid:\n${problems.map((problem) => `  ${problem}`).join('\n')}`);
  }
  if (kept) known.set(declared, result);
  results.add(result);
  return result;
}

// What a post list of the site may name, as format/post-list.js checks a list
// against it:
//
//   { types: { <type>: { plural, taxonomies: [ { name, label } ], ranks: [ <taxonomy> ],
//                        fields: { <field>: { type, options, postTypes, most } } } },
//     presentations: { <presentation>: { options: [ { name, type, options, required } ] } } }
//
// A type's plural and its taxonomies' labels are in British English, as the
// refusals that name them are. Its taxonomies are those its fields hold the terms of, in order;
// its `ranks` those among them whose shared terms score where a list of it is ordered as related
// (relatedPoints() in built-in-types.js), a list ordered so in a post of a type that takes none
// of them listing nothing; its
// fields are those a list filters on and orders by, `date` and `modified`, of
// the type `date`, and the site's own: `text`, `choice` (a
// select, with its options), `boolean`, `number`, `integer`, `date`, a
// `moment` as `date`, compared by its day in the site's zone and ordered by
// its time, as the post's own date is, or `post`
// (with the types it chooses among and the most posts it takes, null for no limit). A
// presentation's options are of the type `string`, `integer` or `boolean`,
// a select's with its options.
export function postListModel({ types, presentations }) {
  const taxonomiesOf = (type) => type.fields.filter((field) => field.kind === 'terms' && field.taxonomy).map(({ taxonomy }) => taxonomy);
  const ranksOf = (type) => {
    const points = relatedPoints(type);
    return taxonomiesOf(type).map(({ name }) => name).filter((name) => points === null || (points[name] ?? 0) > 0);
  };
  const fieldOf = (field) => {
    if (field.kind === 'date' || field.kind === 'modified' || field.type === MOMENT) return { type: 'date' };
    if (field.kind === POST) return { type: POST, [POST_TYPES]: [...field[POST_TYPES]], most: field.most };
    if (field.control === 'select') return { type: 'choice', options: field.options ?? [] };
    return { type: field.type === 'string' ? 'text' : field.type };
  };
  return {
    types: Object.fromEntries(Object.values(types).filter(Boolean).map((type) => [type.name, {
      plural: labelIn(type.plural, SOURCE_LANGUAGE),
      taxonomies: taxonomiesOf(type).map((taxonomy) => ({ name: taxonomy.name, label: labelIn(taxonomy.label, SOURCE_LANGUAGE) })),
      ranks: ranksOf(type),
      fields: Object.fromEntries(type.fields.filter((field) => ['date', 'modified', 'meta', POST].includes(field.kind)).map((field) => [field.name, fieldOf(field)])),
    }])),
    presentations: Object.fromEntries(Object.values(presentations ?? {}).filter(Boolean).map((presentation) => [presentation.name, {
      options: presentation.options.map(({ name, type, options, required }) => ({ name, type, ...(options ? { options } : {}), required })),
    }])),
  };
}

// What the site declares that a directive's attribute may name (`declared`
// in the rule data), as format/post-list.js checks such an attribute against
// it: the names of what it declares, by the key they are declared under, `forms` the names
// of its forms and `datasets` those of its datasets; and under `editable`, by the same key, what an editor may change of each where
// it is placed, by its name, such as `{ forms: { contact: ['button'] } }` (`editable` in the
// rule data).
export function declaredNames({ forms, datasets }) {
  const declared = Object.values(forms ?? {}).filter(Boolean);
  return {
    forms: Object.keys(forms ?? {}),
    datasets: Object.keys(datasets ?? {}),
    editable: { forms: Object.fromEntries(declared.map((form) => [form.name, [...form.editable]])) },
  };
}

// The site description in a file, checked with `groups` as siteDescription()
// checks it, with what it names in the site repository, the folder that holds
// it.
export function readSiteDescription(file, groups) {
  return siteDescription(declaredIn(file), groups, (value) => siteJson(value, resolve(dirname(file))));
}

// The site description in a file, checked as readSiteDescription() checks it,
// but without the components it takes (`componentsFrom`), for a reader that
// reads no body, such as the service, the seed and the live preview's gate: the
// folder that holds it need not have installed the packages they come from.
// Its `components` are null, and siteRules() refuses it.
export function readSiteDescriptionWithoutTakenComponents(file, groups) {
  return siteDescription(declaredIn(file), groups);
}

// The site description in a file as declared, its JSON.
function declaredIn(file) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    throw new Error(`the site description cannot be read: ${error.message}`);
  }
  let declared;
  try {
    declared = JSON.parse(text);
  } catch (error) {
    throw new Error(`the site description ${file} is not JSON: ${error.message}`);
  }
  return declared;
}

function description(declared, groups, fromSite, problems) {
  if (!isObject(declared)) {
    problems.push('the site description must be a JSON object');
    return null;
  }
  onlyKeys(declared, SITE_DESCRIPTION_KEYS, '', problems);
  const { components, componentsFrom } = componentsOf(declared, fromSite, problems);
  const known = components === null ? null : withComponents(rules, components);
  const componentChecks = componentChecksOf(declared.componentChecks, components, problems);
  const languages = languagesOf(declared, problems);
  const language = languages.length > 0 ? languages[0].locale : null;
  const interfaceLanguage = interfaceLanguageOf(declared.interfaceLanguage, language, problems);
  const timeZone = timeZoneOf(declared.timeZone, problems);
  const collections = new Map();
  const addresses = { languages, taken: new Map(), told: new Set(), searched: declared.search !== undefined };
  const taxonomies = {};
  const declaredTaxonomies = entries(declared.taxonomies, 'taxonomies', problems, false);
  // The article's taxonomies come first, as the site gives them or with nothing given.
  const brought = isObject(declared.types) && Object.hasOwn(declared.types, ARTICLE) ? BUILT_IN_TYPES[ARTICLE].taxonomies : [];
  for (const name of brought) {
    const given = declaredTaxonomies.find(([declaredName]) => declaredName === name)?.[1] ?? {};
    taxonomies[name] = builtInTaxonomyOf(name, given, `taxonomies.${name}`, { collections, addresses }, problems);
  }
  // Without the article, a taxonomy of one of their names is the site's own.
  for (const [name, taxonomy] of declaredTaxonomies) {
    if (!brought.includes(name)) taxonomies[name] = taxonomyOf(name, taxonomy, `taxonomies.${name}`, { collections, addresses }, problems);
  }
  const types = {};
  for (const [name, type] of entries(declared.types, 'types', problems, true)) {
    types[name] = typeOf(name, type, `types.${name}`, { collections, taxonomies, addresses, rules: known }, problems);
  }
  feedsOf(types, taxonomies, languages, problems);
  postFieldsOf(types, problems);
  ownFieldsOf(types, languages, problems);
  structuredDataOf(types, declared.types, problems);
  const presentations = {};
  const optionTypes = new Map();
  const ownPresentations = entries(declared.presentations, 'presentations', problems, false);
  // Konzilo's own come first, but for one the site declares by its name, which is then the site's.
  for (const [name, presentation] of Object.entries(KONZILO_PRESENTATIONS)) {
    if (!ownPresentations.some(([own]) => own === name)) presentations[name] = { ...presentationOf(name, presentation, `presentations.${name}`, optionTypes, problems), builtIn: true };
  }
  for (const [name, presentation] of ownPresentations) {
    presentations[name] = presentationOf(name, presentation, `presentations.${name}`, optionTypes, problems);
  }
  const search = searchOf(declared.search, { types, taxonomies, languages }, problems);
  const adminPath = adminPathOf(declared.adminPath, { types, languages, search }, problems);
  const images = imagesOf(declared.images, types, problems);
  const menus = {};
  for (const [name, menu] of entries(declared.menus, 'menus', problems, false)) {
    menus[name] = menuOf(name, menu, `menus.${name}`, problems);
  }
  const settings = [];
  for (const [name, setting] of entries(declared.settings, 'settings', problems, false)) {
    const read = settingOf(name, setting, `settings.${name}`, groups, types, problems);
    if (read) settings.push(read);
  }
  const consent = consentOf(declared.consent, problems);
  const security = securityOf(declared.security, problems);
  const forms = {};
  for (const [name, form] of entries(declared.forms, 'forms', problems, false)) {
    forms[name] = formOf(name, form, `forms.${name}`, languages, problems);
  }
  const datasets = datasetsOf(declared.datasets, { sources: isObject(declared.sources) ? Object.keys(declared.sources) : [] }, problems);
  const sources = sourcesOf(declared.sources, { types, datasets }, problems);
  return freeze({ language, languages, interfaceLanguage, timeZone, adminPath, types, taxonomies, presentations, images, menus, settings, consent, security, forms, datasets, sources, search, components, componentsFrom, componentChecks, groups: groupsFor(declared, types, groups, language, forms) });
}

// The site's components: those it takes from a package or a file of its repository, named by
// `componentsFrom`, whole, each with the labels the site gives it under `componentLabels`, and
// the texts it gives over those of its reasons, and its own, under `components`, after them; null where it takes some and there is no `fromSite`
// to take them by.
function componentsOf(declared, fromSite, problems) {
  const own = readComponents(declared.components, rules, 'components', problems, label);
  const componentsFrom = siteFileOf(declared.componentsFrom, 'componentsFrom', JSON_FILE, problems);
  const labels = componentLabelsOf(declared.componentLabels, problems);
  if (componentsFrom !== null && fromSite === null) return { components: null, componentsFrom };
  const taken = componentsFrom === null ? {} : takenComponents(componentsFrom, fromSite, problems);
  if (taken === null) return { components: { ...KONZILO, ...own }, componentsFrom };
  for (const name of Object.keys(own)) {
    if (Object.hasOwn(taken, name)) problems.push(`components.${name}: ${componentsFrom} declares ${name} too, and a site gives a component it takes its labels alone, under componentLabels`);
  }
  const had = { ...KONZILO, ...taken };
  for (const [name, given] of Object.entries(labels)) {
    const from = Object.hasOwn(taken, name) ? componentsFrom : 'Konzilo';
    if (Object.hasOwn(had, name)) had[name] = labelled(had[name], given, from, problems);
    else problems.push(`componentLabels.${name}: ${componentsFrom ?? 'Konzilo'} declares no component ${name}`);
  }
  return { components: { ...had, ...own }, componentsFrom };
}

// A component with the labels the site gives it under `componentLabels`, `given`, over those it has from
// `from`, its own, its attributes' and the texts of its reasons.
function labelled(component, given, from, problems) {
  const { name } = component;
  const at = `componentLabels.${name}`;
  const result = { ...component, attributes: { ...component.attributes }, reasons: { ...component.reasons } };
  if (given.label !== undefined) result.label = labelOver(component.label, given.label, `${at}.label`, problems);
  for (const [attribute, { label: one }] of Object.entries(given.attributes)) {
    const setting = component.attributes[attribute];
    if (setting) result.attributes[attribute] = { ...setting, label: labelOver(setting.label, one, `${at}.attributes.${attribute}.label`, problems) };
    else problems.push(`${at}.attributes.${attribute}: ${name}, as ${from} declares it, has no attribute ${attribute}`);
  }
  for (const [reason, texts] of Object.entries(given.reasons)) {
    const under = component.reasons[reason];
    if (under) result.reasons[reason] = { ...under, ...Object.fromEntries(Object.entries(texts).map(([part, one]) => [part, labelOver(under[part], one, `${at}.reasons.${reason}.${part}`, problems)])) };
    else problems.push(`${at}.reasons.${reason}: ${name}, as ${from} declares it, has no reason ${reason}`);
  }
  return result;
}

// The components a site takes from the file `componentsFrom` names, as readComponents() reads
// them, each problem named by the file, or null where the file cannot be had.
function takenComponents(componentsFrom, fromSite, problems) {
  let declared;
  try {
    declared = fromSite(componentsFrom);
  } catch (error) {
    problems.push(`componentsFrom: ${error.message}`);
    return null;
  }
  if (!isObject(declared)) {
    problems.push(`componentsFrom: ${componentsFrom}: must be an object of components, by name`);
    return null;
  }
  const inFile = [];
  const taken = readComponents(declared, rules, '', inFile, label);
  problems.push(...inFile.map((problem) => `componentsFrom: ${componentsFrom}: ${problem}`));
  return taken;
}

// The files a site description may name in the site repository, each by what it is, `kind`,
// the `extensions` its path ends with, and what the description's checker gives as examples
// where it refuses a value, a path, `pathExample`, and a package specifier, `specifierExample`.
const JSON_FILE = { kind: 'a JSON file', extensions: ['.json'], pathExample: 'components.json', specifierExample: '@example/design/directives/components.json' };
const MODULE = { kind: 'a JavaScript module', extensions: ['.js', '.mjs'], pathExample: 'component-checks.js', specifierExample: '@example/design/directives/checks' };

// A file of the site repository a key names, of a kind above, a path from its root or a package
// specifier (site-repository.js), or null where the key is left out.
function siteFileOf(given, key, { kind, extensions, pathExample, specifierExample }, problems) {
  if (given === undefined) return null;
  if (!isSiteFile(given, extensions)) {
    problems.push(`${key}: must be the path of ${kind} in the site repository, from its root, such as ${pathExample}, or a package specifier, a scoped package's name and the path of a file it exports, such as ${specifierExample}`);
    return null;
  }
  return given;
}

// The labels a site gives the components it takes, as declared: { <component>: { label,
// attributes: { <attribute>: { label } }, reasons: { <reason>: { short, what, how } } } }, each
// label, and each text of a reason the component's check gives by name, as overLabel() takes it.
function componentLabelsOf(declared, problems) {
  if (declared === undefined) return {};
  const read = {};
  for (const [name, given] of entries(declared, 'componentLabels', problems, false)) {
    const at = `componentLabels.${name}`;
    if (!isObject(given)) {
      problems.push(`${at}: must be an object of the component's label and its attributes'`);
      continue;
    }
    onlyKeys(given, ['label', 'attributes', 'reasons'], at, problems, 'the labels of a component the site takes');
    if (given.label !== undefined) overLabel(given.label, `${at}.label`, problems);
    const attributes = {};
    for (const [attribute, setting] of entries(given.attributes ?? {}, `${at}.attributes`, problems, false)) {
      if (!isObject(setting)) {
        problems.push(`${at}.attributes.${attribute}: must be an object of the attribute's label`);
        continue;
      }
      onlyKeys(setting, ['label'], `${at}.attributes.${attribute}`, problems, 'the label of an attribute of a component the site takes');
      if (setting.label !== undefined) attributes[attribute] = { label: overLabel(setting.label, `${at}.attributes.${attribute}.label`, problems) };
    }
    const reasons = {};
    for (const [reason, texts] of entries(given.reasons ?? {}, `${at}.reasons`, problems, false)) {
      if (!isObject(texts)) {
        problems.push(`${at}.reasons.${reason}: must be an object of the reason's texts, ${PARTS.join(', ')}`);
        continue;
      }
      onlyKeys(texts, PARTS, `${at}.reasons.${reason}`, problems, `the texts of a reason of a component the site takes; it takes ${PARTS.join(', ')}`);
      reasons[reason] = Object.fromEntries(PARTS.filter((part) => texts[part] !== undefined).map((part) => [part, overLabel(texts[part], `${at}.reasons.${reason}.${part}`, problems)]));
    }
    read[name] = { label: given.label, attributes, reasons };
  }
  return read;
}

// A label the site gives over another: one text for every language, or one by interface
// language, which need not give British English where the label it goes over does.
function overLabel(value, path, problems) {
  if (typeof value === 'string') return text(value, path, problems);
  if (!isObject(value)) {
    problems.push(`${path}: must be a non-empty string, or one by interface language, such as { "sv": "Sektion" }`);
    return value;
  }
  for (const [language, one] of Object.entries(value)) {
    if (!INTERFACE_LANGUAGES.includes(language)) problems.push(`${path}.${language}: ${language} is not a language Konzilo's interface comes in, which are ${interfaceLanguagesNamed()}`);
    else text(one, `${path}.${language}`, problems);
  }
  return value;
}

// A label given over another, by language: a text for every language takes its place, and one by
// language takes the place of the other's in its languages, the other's one text its British
// English.
function labelOver(under, over, path, problems) {
  if (typeof over === 'string') return over;
  const merged = { ...(typeof under === 'string' ? { [SOURCE_LANGUAGE]: under } : under ?? {}), ...over };
  if (!Object.hasOwn(merged, SOURCE_LANGUAGE)) problems.push(`${path}: gives no ${SOURCE_LANGUAGE}, the British English a label by language needs, which the component it takes gives none of`);
  return merged;
}

// The rule data a site's bodies are read against: the core's, with the components the
// site declares (format/components.js), for a description as siteDescription() gives it.
// Throws for one read without the components it takes.
const ruled = new WeakMap();
export function siteRules(site) {
  if (site?.components === null) throw new Error('the site description was read without the components it takes (componentsFrom), so no body can be read against it');
  if (!site?.components) return KONZILO_RULES;
  if (!ruled.has(site)) ruled.set(site, withComponents(rules, site.components));
  return ruled.get(site);
}

// The module that checks what the site's components hold, a path from the site
// repository's root or a package specifier (site-repository.js), or null for a site that has
// none. Its `componentProblems(name, attributes, blocks)` gives the reasons the site cannot
// publish what a component holds.
function componentChecksOf(given, components, problems) {
  const checks = siteFileOf(given, 'componentChecks', MODULE, problems);
  if (checks !== null && components !== null && Object.values(components).every((component) => component.builtIn)) problems.push('componentChecks: checks what the site\'s components hold, and the site declares none');
  return checks;
}

// An origin that may frame the site's pages: `https://` and a host, in
// lowercase, with no port, path or wildcard.
const FRAMING_ORIGIN = /^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

// What the site chooses of its security headers: HSTS that
// holds for every subdomain of its host too, which would force HTTPS on the
// customer's every other subdomain, the origins that may frame its pages
// beside its own, and whether its pages may show `data:` images, such as a
// design's icons embedded in its stylesheet, which they may unless
// `dataImages` is false. Nothing else of the headers is the site's.
function securityOf(security, problems) {
  const none = { includeSubDomains: false, frameAncestors: [], dataImages: true };
  if (security === undefined) return none;
  if (!isObject(security)) {
    problems.push('security: must be an object');
    return none;
  }
  onlyKeys(security, ['includeSubDomains', 'frameAncestors', 'dataImages'], 'security', problems);
  const includeSubDomains = flag(security.includeSubDomains, 'security.includeSubDomains', problems);
  const dataImages = flag(security.dataImages, 'security.dataImages', problems, true);
  const declared = security.frameAncestors ?? [];
  if (!Array.isArray(declared)) {
    problems.push('security.frameAncestors: must list the origins that may frame the site');
    return { includeSubDomains, frameAncestors: [], dataImages };
  }
  const frameAncestors = [];
  declared.forEach((origin, index) => {
    const path = `security.frameAncestors.${index + 1}`;
    if (typeof origin !== 'string' || !FRAMING_ORIGIN.test(origin)) {
      problems.push(`${path}: ${JSON.stringify(origin)} is no origin that may frame the site; give https:// and the host in lowercase, with no port, path or wildcard, such as https://www.example.com`);
    } else if (frameAncestors.includes(origin)) {
      problems.push(`${path}: lists ${origin} again`);
    } else {
      frameAncestors.push(origin);
    }
  });
  return { includeSubDomains, frameAncestors, dataImages };
}

// The kinds of a form's field, each with the rules it takes beside its
// name, label and kind, in the order they are checked. A field of a text
// kind takes at most `most` characters, `maxLength` when none is declared.
// An acceptance is a box that must be ticked, such as reading the privacy
// policy, so it is always required; a checkbox is a yes or a no, never
// required.
export const FIELD_KINDS = Object.freeze({
  text: { rules: ['required', 'maxLength', 'help'], maxLength: 200, most: 1000 },
  email: { rules: ['required', 'maxLength', 'help'], maxLength: 254, most: 254 },
  tel: { rules: ['required', 'maxLength', 'help'], maxLength: 50, most: 50 },
  textarea: { rules: ['required', 'maxLength', 'help'], maxLength: 5000, most: 10000 },
  select: { rules: ['required', 'options', 'help'] },
  radio: { rules: ['required', 'options', 'help'] },
  checkbox: { rules: ['help'] },
  checkboxes: { rules: ['required', 'options', 'help'] },
  acceptance: { rules: ['help'], required: true },
});

// The most characters a form's text fields take together, so that a
// submission's body stays within what the endpoint takes.
export const FORM_CHARACTERS = 20000;

// A form's name is the last segment of its address on the endpoint,
// /_konzilo/forms/<form>, and its key in the forms' settings group.
export const FORM_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

// A field's name is its name in the form's HTML and in a submission. The
// endpoint's own fields, such as the page a submission came from, start with
// an underscore, which no declared field may.
const FORM_FIELD_NAME = /^[a-z][a-z0-9_]*$/;

// The texts of a form an editor may change where the form is placed, each as the attribute of
// the form's directive that gives it (rules.json). A placeholder's and a label's wait until a
// site asks for them.
export const EDITABLE_FORM_TEXTS = Object.freeze(['button']);

// A form: its label, which names it to editors, in a notification's subject
// and on the Site settings page, and to visitors as the form's name; its button's text, null for
// the site's word for sending; the texts an editor may change where the form is placed, of
// EDITABLE_FORM_TEXTS; and its fields in order. Its label, its button's text and its fields'
// labels, help texts and options are each one text, or on a site in several languages one by
// locale (textsOf()), which formIn() gives in one language.
function formOf(name, form, path, languages, problems) {
  if (!FORM_NAME.test(name)) {
    problems.push(`${path}: a form's name must be lowercase letters and digits, with single hyphens inside, starting with a letter`);
  }
  if (!isObject(form)) {
    problems.push(`${path}: must be an object`);
    return null;
  }
  onlyKeys(form, ['label', 'button', 'editable', 'fields'], path, problems);
  const result = {
    name,
    label: textsOf(form.label, `${path}.label`, "a form's label", languages, problems),
    button: form.button === undefined ? null : textsOf(form.button, `${path}.button`, "a form's button", languages, problems),
    editable: editableOf(form.editable, `${path}.editable`, problems),
    fields: [],
  };
  if (!Array.isArray(form.fields) || form.fields.length === 0 || !form.fields.every(isObject)) {
    problems.push(`${path}.fields: must list the form's fields, at least one, each an object`);
    return result;
  }
  const names = new Map();
  form.fields.forEach((field, index) => {
    const read = formFieldOf(field, `${path}.fields.${index + 1}`, names, languages, problems);
    if (read) result.fields.push(read);
  });
  const characters = result.fields.reduce((sum, field) => sum + (field.maxLength ?? 0), 0);
  if (characters > FORM_CHARACTERS) {
    problems.push(`${path}.fields: take ${characters} characters together, and a form takes at most ${FORM_CHARACTERS}`);
  }
  return result;
}

// A text of a form, `what`, as declared: one text, or on a site in several languages one by
// locale, one for each language, as a type's address may be, in the site's order, the main
// language's first. `read(given, path)` reads each one text, a plain text by default.
function textsOf(given, path, what, languages, problems, read = (one, at) => text(one, at, problems)) {
  if (!isObject(given)) return read(given, path);
  if (languages.length < 2) {
    problems.push(`${path}: only a site with several languages gives ${what} a text in each language; give it one text`);
    return null;
  }
  return textsByLocale(given, path, 'a text', languages, problems, read);
}

// Texts by locale, as declared: one in each of the site's `languages` and in no other, in the
// site's order, the main language's first, `each` naming one in a problem. `read(given, path)`
// reads each one text. Which sites may give texts by locale is the caller's to say.
function textsByLocale(given, path, each, languages, problems, read) {
  for (const locale of Object.keys(given)) {
    if (!languages.some((language) => language.locale === locale)) problems.push(`${path}.${locale}: is not one of the site's languages`);
  }
  const texts = {};
  for (const { locale } of languages) {
    if (Object.hasOwn(given, locale)) texts[locale] = read(given[locale], `${path}.${locale}`);
    else problems.push(`${path}: must give ${each} in each of the site's languages, and gives none in ${locale}`);
  }
  return texts;
}

// The first text that `texts`, each one text or texts by locale, give twice in one of the site's
// `languages`, as { text, locale }; null where they differ in each language.
function twiceInALanguage(texts, languages) {
  for (const { locale } of languages) {
    const seen = new Set();
    for (const shown of texts.map((one) => localeTextIn(one, locale))) {
      if (seen.has(shown)) return { text: shown, locale };
      seen.add(shown);
    }
  }
  return null;
}

// A form as a page in `locale` draws it, and as a submission sent from that page keeps it: its
// label, its button's text and each field's label, its parts, its help text and its options in
// that language (localeTextIn()), the main language's where it has none; a form of plain texts as
// it is.
export function formIn(form, locale) {
  const one = (given) => localeTextIn(given, locale);
  return {
    ...form,
    label: one(form.label),
    button: one(form.button),
    fields: form.fields.map((field) => ({
      ...field,
      label: one(field.label),
      labelParts: one(field.labelParts),
      help: one(field.help),
      ...(field.options ? { options: field.options.map(one) } : {}),
    })),
  };
}

// The texts of a form an editor may change where it is placed, as declared, none by default.
function editableOf(editable, path, problems) {
  if (editable === undefined) return [];
  const known = EDITABLE_FORM_TEXTS.join(', ');
  if (!Array.isArray(editable) || new Set(editable).size !== editable.length) {
    problems.push(`${path}: must list the texts an editor may change where the form is placed, of ${known}, each once`);
    return [];
  }
  for (const name of editable.filter((one) => !EDITABLE_FORM_TEXTS.includes(one))) {
    problems.push(`${path}: ${JSON.stringify(name)} is no text an editor may change where the form is placed; an editor may change its ${known}`);
  }
  return editable.filter((one) => EDITABLE_FORM_TEXTS.includes(one));
}

function formFieldOf(field, path, names, languages, problems) {
  onlyKeys(field, ['name', 'label', 'kind', 'required', 'maxLength', 'options', 'help'], path, problems);
  const { name, kind } = field;
  if (typeof name !== 'string' || !FORM_FIELD_NAME.test(name)) {
    problems.push(`${path}.name: a field's name must be lowercase letters, digits and underscores, starting with a letter`);
  } else if (names.has(name)) {
    problems.push(`${path}.name: ${name} is also the name of ${names.get(name)}`);
  } else {
    names.set(name, path);
  }
  // A label by locale is one linked label in each language, each language's links its own.
  const linked = textsOf(field.label, `${path}.label`, "a field's label", languages, problems, (one, at) => linkedLabel(text(one, at, problems), at, problems)) ?? linkedLabel(null);
  const eachOf = (key) => (isObject(field.label) && languages.length > 1 ? Object.fromEntries(Object.entries(linked).map(([locale, read]) => [locale, read[key]])) : linked[key]);
  const label = eachOf('label');
  const labelParts = eachOf('labelParts');
  if (typeof kind !== 'string' || !Object.hasOwn(FIELD_KINDS, kind)) {
    const known = Object.keys(FIELD_KINDS);
    problems.push(`${path}.kind: ${JSON.stringify(kind)} is not one of ${known.slice(0, -1).join(', ')} and ${known.at(-1)}`);
    return null;
  }
  const rules = FIELD_KINDS[kind];
  const article = /^[aeiou]/.test(kind) ? 'an' : 'a';
  for (const rule of ['required', 'maxLength', 'options', 'help']) {
    if (field[rule] !== undefined && !rules.rules.includes(rule)) {
      const always = rules.required ? ', which must always be ticked' : '';
      const taken = rules.rules.length === 1 ? rules.rules[0] : `${rules.rules.slice(0, -1).join(', ')} and ${rules.rules.at(-1)}`;
      problems.push(`${path}.${rule}: is not a rule ${article} ${kind} field takes${always}; it takes ${taken}`);
    }
  }
  const read = { name, label, labelParts, kind, required: rules.required ?? (rules.rules.includes('required') ? flag(field.required, `${path}.required`, problems) : false) };
  if (rules.rules.includes('maxLength')) {
    const given = field.maxLength ?? rules.maxLength;
    if (!Number.isSafeInteger(given) || given < 1 || given > rules.most) {
      problems.push(`${path}.maxLength: must be a whole number from 1 to ${rules.most}, the most ${article} ${kind} field takes`);
    }
    read.maxLength = given;
  }
  if (rules.rules.includes('options')) read.options = optionsOf(field.options, `${path}.options`, languages, problems);
  read.help = field.help === undefined ? null : textsOf(field.help, `${path}.help`, "a field's help text", languages, problems);
  return read;
}

// A choice field's options, as declared: each one text, or on a site in several languages one by
// locale, as a form's other texts are, the options different from each other in each language,
// since an option's words are the value a submission keeps.
function optionsOf(options, path, languages, problems) {
  const plain = (option) => typeof option === 'string' && option.trim() !== '';
  const several = languages.length > 1;
  if (!Array.isArray(options) || options.length === 0
    || !options.every((option) => plain(option) || (isObject(option) && Object.values(option).every(plain)))) {
    problems.push(`${path}: must list the choices, each a different, non-empty string${several ? ', or one by locale' : ''}`);
    return [];
  }
  const before = problems.length;
  const read = options.map((option, index) => textsOf(option, `${path}.${index + 1}`, 'an option', languages, problems));
  if (problems.length > before) return [];
  if (!several || read.every((option) => typeof option === 'string')) {
    if (new Set(read).size === read.length) return read;
    problems.push(`${path}: must list the choices, each a different, non-empty string${several ? ', or one by locale' : ''}`);
    return [];
  }
  const twice = twiceInALanguage(read, languages);
  if (!twice) return read;
  problems.push(`${path}: lists ${JSON.stringify(twice.text)} twice in ${twice.locale}; the choices must differ in each language`);
  return [];
}

// A link in a form field's label, written as Markdown writes one: [words](address).
const LABEL_LINK = /\[([^\]]*)\]\(([^)]*)\)/g;

// A form field's label, which may hold links, written as Markdown links, and nothing else of
// Markdown, each to an address a menu's entry may have: { label, labelParts }, `label` its words
// without the links, as a submission keeps them, and `labelParts` the parts a form draws, each a
// text or { href, text }, as a form's outcomes are given.
function linkedLabel(given, path, problems) {
  if (typeof given !== 'string') return { label: given, labelParts: [] };
  const labelParts = [];
  let at = 0;
  for (const { 0: whole, 1: words, 2: href, index } of given.matchAll(LABEL_LINK)) {
    if (!isLinkAddress(href)) {
      problems.push(`${path}: links to ${JSON.stringify(href)}, which is no address a link in a label may have: a path of the site's own, such as /privacy-policy/, or one that starts with https://, http://, mailto: or tel:`);
    } else if (words.trim() === '') {
      problems.push(`${path}: links to ${href} with no words to follow it by`);
    }
    if (index > at) labelParts.push(given.slice(at, index));
    labelParts.push({ href, text: words });
    at = index + whole.length;
  }
  if (at < given.length) labelParts.push(given.slice(at));
  return { label: labelParts.map((part) => (typeof part === 'string' ? part : part.text)).join(''), labelParts };
}

// The departures a site may make from the consent rules, each by
// its name, and whether it names a service. The list is closed: nothing
// else of the rules can be departed from.
export const DEPARTURES = Object.freeze({
  // The tag manager loads before the visitor's choice, its tags reading the
  // consent signal.
  tagManagerBeforeConsent: { service: false },
  // A named service counts as necessary, which is always on.
  necessaryService: { service: true },
  // The statistics service counts from the first page view, storing and
  // reading nothing in the visitor's browser until the visitor allows
  // statistics; `privacySignals` says whether a browser that sends Global
  // Privacy Control or Do Not Track is not counted at all (`stop`) or
  // counted the same way (`ignore`).
  statisticsWithoutStorageBeforeConsent: { service: false, privacySignals: true },
});

// What a departure's `privacySignals` may say.
export const PRIVACY_SIGNALS = Object.freeze(['stop', 'ignore']);

// What the site declares of consent: its departures from the consent rules,
// each with its reason, which the site repository keeps as the record of a
// deliberate departure, and the domain the choice is kept on.
function consentOf(consent, problems) {
  if (consent === undefined) return { departures: [], domain: null };
  if (!isObject(consent)) {
    problems.push('consent: must be an object');
    return { departures: [], domain: null };
  }
  onlyKeys(consent, ['departures', 'domain'], 'consent', problems);
  const domain = consentDomainOf(consent.domain, problems);
  if (consent.departures === undefined) return { departures: [], domain };
  if (!Array.isArray(consent.departures) || !consent.departures.every(isObject)) {
    problems.push('consent.departures: must list the departures, each an object');
    return { departures: [], domain };
  }
  const departures = [];
  const seen = new Map();
  consent.departures.forEach((declared, index) => {
    const path = `consent.departures.${index + 1}`;
    const read = departureOf(declared, path, problems);
    if (!read) return;
    const key = `${read.departure}\n${read.service ?? ''}`;
    if (seen.has(key)) problems.push(`${path}: departs as ${seen.get(key)} does`);
    else seen.set(key, path);
    departures.push(read);
  });
  return { departures, domain };
}

// The domain the consent choice is kept on, in a cookie every site below it
// reads: a host name in lowercase, the site's own host or a domain above it,
// which the build checks, of at least two labels, and never a public suffix
// or a shared domain of the Public Suffix List, or a name above one, since
// a cookie there would reach anyone's sites; null where none is given.
const DOMAIN_LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const CONSENT_DOMAIN = new RegExp(`^(?:${DOMAIN_LABEL}\\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$`);

function consentDomainOf(domain, problems) {
  if (domain === undefined) return null;
  if (typeof domain !== 'string' || !CONSENT_DOMAIN.test(domain) || domain.length > 253) {
    problems.push(`consent.domain: ${JSON.stringify(domain)} must be a domain name in lowercase, such as example.com, its xn-- form for letters outside a to z`);
    return null;
  }
  const shared = suffixTakenIn(domain);
  if (shared) {
    problems.push(`consent.domain: ${domain} ${shared.suffix === domain ? 'is' : `takes in ${shared.suffix}, which is`} a ${shared.section === 'icann' ? 'public suffix, under which anyone may register a domain' : 'shared domain, under which anyone may have a host'}; name the site's own domain, such as example.com`);
    return null;
  }
  return domain;
}

function departureOf(declared, path, problems) {
  onlyKeys(declared, ['departure', 'service', 'reason', 'privacySignals'], path, problems);
  const { departure, service, reason, privacySignals } = declared;
  const kind = typeof departure === 'string' && Object.hasOwn(DEPARTURES, departure) ? DEPARTURES[departure] : null;
  if (!kind) {
    const allowed = Object.keys(DEPARTURES);
    problems.push(`${path}.departure: ${JSON.stringify(departure)} is not a departure the core allows; it allows ${allowed.slice(0, -1).join(', ')} and ${allowed.at(-1)}`);
  }
  if (typeof reason !== 'string' || reason.trim() === '') problems.push(`${path}.reason: must say why the site departs from the consent rules`);
  if (kind?.service && (typeof service !== 'string' || !SERVICE_ID.test(service))) {
    problems.push(`${path}.service: must name the service that counts as necessary, by its id`);
  } else if (kind && !kind.service && service !== undefined) {
    problems.push(`${path}.service: names no service in this departure`);
  }
  if (kind?.privacySignals && !PRIVACY_SIGNALS.includes(privacySignals)) {
    problems.push(`${path}.privacySignals: must say whether Global Privacy Control or Do Not Track stops the counting altogether, "stop", or not, "ignore"`);
  } else if (kind && !kind.privacySignals && privacySignals !== undefined) {
    problems.push(`${path}.privacySignals: is no part of this departure`);
  }
  if (!kind) return null;
  if (kind.service) return { departure, service, reason };
  return kind.privacySignals ? { departure, reason, privacySignals } : { departure, reason };
}

// A service's id in the service registry (checks.js).
export { SERVICE_ID } from './checks.js';

// The site's languages, as the read form gives them: its one language
//, none for a description that declares none, or its several
//.
function languagesOf({ language, languages }, problems) {
  if (languages !== undefined) {
    if (language !== undefined) problems.push('languages: a site declares its one language in language or its several in languages, not both');
    return severalLanguages(languages, problems);
  }
  if (language === undefined) return [];
  if (typeof language === 'string' && LOCALE.test(language)) return [{ locale: language, tag: languageTag(language), prefix: null, main: true }];
  problems.push(`language: ${JSON.stringify(language)} is not a locale, such as sv_SE or fi`);
  return [];
}

// The language the editor's interface takes where an editor has chosen none
// (ADR 0066): the one the site declares, one Konzilo's interface comes in, else
// the site's main language where the core has a catalogue for it, else British
// English.
function interfaceLanguageOf(declared, language, problems) {
  if (declared === undefined) return catalogueFor(language);
  if (INTERFACE_LANGUAGES.includes(declared)) return declared;
  problems.push(`interfaceLanguage: ${JSON.stringify(declared)} is not a language Konzilo's interface comes in, which are ${interfaceLanguagesNamed()}`);
  return catalogueFor(language);
}

// The site's time zone (format/time-zone.js): the one it declares by its IANA name, which the
// runtime's Intl must know, by the name Intl gives it, else UTC.
function timeZoneOf(declared, problems) {
  if (declared === undefined) return UTC;
  const zone = resolvedZone(declared);
  if (zone !== null) return zone;
  problems.push(`timeZone: ${JSON.stringify(declared)} is not a time zone by its IANA name, such as Europe/Stockholm`);
  return UTC;
}

// The site's admin path (format/admin-path.js, ADR 0093): the one it declares, a path of one plain
// segment, else /admin, or null where it declares false. It may not be an address the site holds
// itself: one the core reserves, a type's feed, the search page, or a language's prefix.
function adminPathOf(declared, { types, languages, search }, problems) {
  if (declared === undefined) return ADMIN_PATH;
  if (declared === false) return null;
  if (typeof declared !== 'string' || !ADMIN_PATH_SHAPE.test(declared)) {
    problems.push(`adminPath: ${JSON.stringify(declared)} is not a path of one segment, such as /admin, of a to z in lowercase, digits, hyphens and underscores, or false, which switches it off`);
    return null;
  }
  const held = (why) => {
    problems.push(`adminPath: ${declared} ${why}; give the editor another path, or switch it off with false`);
    return null;
  };
  if (reservedBy(declared) !== null) return held("is an address the core keeps for the site's own files");
  const language = languages.length > 1 ? languages.find(({ prefix }) => `/${prefix}` === declared) : undefined;
  if (language) return held(`is the prefix of the language ${language.locale}`);
  const at = adminPaths({ adminPath: declared, languages });
  const feed = at.map((path) => feedAt(path, { types, languages })).find(Boolean);
  if (feed) return held(`is the address of ${feedName(feed)}`);
  if (search !== null && searchPages({ search, languages }).some((page) => adminPathAt(page, at) !== null)) return held("is the site's search page");
  return declared;
}

// Several languages, locales in order, the main language first.
function severalLanguages(languages, problems) {
  const locales = Array.isArray(languages) ? languages : [];
  const seen = new Map();
  const tags = new Map();
  const read = [];
  locales.forEach((locale, index) => {
    const path = `languages.${index + 1}`;
    if (typeof locale !== 'string' || !LOCALE.test(locale)) {
      problems.push(`${path}: ${JSON.stringify(locale)} is not a locale, such as "sv_SE" or "en_GB"`);
      return;
    }
    if (seen.has(locale)) {
      problems.push(`${path}: ${locale} is also ${seen.get(locale)}`);
      return;
    }
    seen.set(locale, path);
    const tag = languageTag(locale);
    if (tags.has(tag)) {
      problems.push(`${path}: ${locale} gives the language tag ${tag}, as ${tags.get(tag)} does`);
      return;
    }
    tags.set(tag, path);
    read.push({ locale, tag });
  });
  if (locales.length < 2) {
    problems.push('languages: must list at least two languages, locales such as "sv_SE", the main language first; a site with one declares it in language');
  }
  return read.map(({ locale, tag }, index) => ({ locale, tag, prefix: prefixOf(tag, read), main: index === 0 }));
}

// A language's prefix:
// the language subtag, unless another of the site's locales starts with it.
function prefixOf(tag, languages) {
  const subtag = tag.split('-')[0];
  const variants = languages.filter(({ locale }) => locale.startsWith(subtag));
  return (variants.length > 1 ? tag : subtag).toLowerCase();
}

// The widths uploads are checked against, which a site with a featured
// image, images in body text or a sharing image must give.
function imagesOf(images, types, problems) {
  const having = (has) => Object.values(types).find((type) => type && has(type));
  const featured = having((type) => type.fields.some((field) => field.kind === 'image'));
  const inBody = having((type) => type.elements.includes('image'));
  const sharing = having((type) => type.fields.some((field) => field.kind === 'seo'));
  if (images === undefined) {
    const widths = 'images: must give the smallest width and the display width, since';
    // A built-in type's fields are the core's, which the site does not declare.
    const builtIn = (type, part) => `the built-in ${type.name} has ${part}`;
    if (featured) problems.push(`${widths} ${featured.builtIn ? builtIn(featured, 'a main image') : `types.${featured.name}.fields.image is a featured image`}`);
    else if (inBody) problems.push(`${widths} types.${inBody.name}.elements holds image, images in body text`);
    else if (sharing) problems.push(`${widths} ${sharing.builtIn ? builtIn(sharing, 'the search and sharing fields, with a sharing image') : `types.${sharing.name}.fields.seo holds a sharing image`}`);
    return null;
  }
  if (!isObject(images)) {
    problems.push('images: must be an object');
    return null;
  }
  onlyKeys(images, ['smallestWidth', 'displayWidth'], 'images', problems);
  const width = (key) => {
    const value = images[key];
    if (Number.isSafeInteger(value) && value >= 1) return value;
    problems.push(`images.${key}: must be a whole number of pixels, at least 1`);
    return null;
  };
  const [smallestWidth, displayWidth] = [width('smallestWidth'), width('displayWidth')];
  if (smallestWidth !== null && displayWidth !== null && displayWidth < smallestWidth) {
    problems.push(`images.displayWidth: must be at least the smallest width, ${smallestWidth}`);
  }
  return { smallestWidth, displayWidth };
}

// The content collections of the site's own content files, beside those of
// its types and taxonomies, by what the collection holds.
const siteCollections = {
  menus: 'the site\'s menus',
  settings: 'the site settings',
  consent: 'the service registry',
  [IMAGE_LIBRARY_FOLDER]: 'the image library',
  [DOCUMENT_LIBRARY_FOLDER]: 'the document library',
  [DOCUMENTS_FOLDER]: 'the documents\' facts',
  [DATASETS_FOLDER]: 'the datasets',
  design: 'the site\'s design',
};

// A menu: its name is the file of its entries and its entry in the
// collection `menus`, and its label is the place's name.
function menuOf(name, menu, path, problems) {
  if (!/^[a-z][a-z0-9-]*$/.test(name)) {
    problems.push(`${path}: a menu's name must be lowercase letters, digits and hyphens, starting with a letter`);
  }
  if (!isObject(menu)) {
    problems.push(`${path}: must be an object`);
    return null;
  }
  onlyKeys(menu, ['label'], path, problems);
  return { name, label: label(menu.label, `${path}.label`, problems) };
}

// The attributes of every post list, which no option of a
// presentation may take, since a list writes the options of its
// presentation as attributes of its own beside them: those of each block
// the rule data writes as a directive that takes the options of the
// presentation an attribute names (`optionsOf`).
const LIST_ATTRIBUTES = new Set(Object.values(rules.elements)
  .filter((rule) => rule.directive?.optionsOf)
  .flatMap((rule) => Object.keys(rule.directive.attributes ?? {})));

// What a directive's attribute is never called.
const RESERVED_ATTRIBUTES = ['id', 'class', 'content'];

// The value types of a presentation's options, those a directive's
// attribute takes, and the controls each may be shown with.
const optionControls = { string: SETTING_TYPES.string, integer: SETTING_TYPES.integer, boolean: SETTING_TYPES.boolean };

// A presentation: a way the site's design shows a post list, its
// label the name it is offered by, and its options in the form of a
// setting, which a list writes as attributes of its own. An option that two
// presentations both have is one attribute, of one type, which
// `optionTypes` keeps by name.
function presentationOf(name, presentation, path, optionTypes, problems) {
  if (!/^[a-z][a-z0-9-]*$/.test(name)) {
    problems.push(`${path}: a presentation's name must be lowercase letters, digits and hyphens, starting with a letter`);
  }
  if (!isObject(presentation)) {
    problems.push(`${path}: must be an object`);
    return null;
  }
  onlyKeys(presentation, ['label', 'options'], path, problems);
  const result = { name, label: label(presentation.label, `${path}.label`, problems), options: [] };
  for (const [option, declared] of entries(presentation.options, `${path}.options`, problems, false)) {
    const where = `${path}.options.${option}`;
    if (!/^[a-z][a-zA-Z0-9]*$/.test(option)) {
      problems.push(`${where}: an option's name must be letters and digits, starting with a lowercase letter`);
      continue;
    }
    if (RESERVED_ATTRIBUTES.includes(option)) {
      problems.push(`${where}: no attribute of a directive is called id, class or content; give the option another name`);
      continue;
    }
    if (LIST_ATTRIBUTES.has(option)) {
      problems.push(`${where}: is an attribute of every post list; give the option another name`);
      continue;
    }
    if (!isObject(declared)) {
      problems.push(`${where}: must be an object`);
      continue;
    }
    const read = ownField(option, declared, where, problems, undefined, optionControls);
    const other = optionTypes.get(option);
    if (other && Object.hasOwn(optionControls, read.type) && other.type !== read.type) {
      problems.push(`${where}: is an option of ${other.presentation} too, of the type ${other.type}; give it the same type or another name`);
    } else if (!other && Object.hasOwn(optionControls, read.type)) {
      optionTypes.set(option, { presentation: name, type: read.type });
    }
    result.options.push(read);
  }
  return result;
}

// A site setting: a value of the site's own, in the form of a type's field,
// and `translated: true` for a text with a value in each of the site's
// languages (translatedOf()). Konzilo's own groups are kept and written
// under their names. An insert names the type it chooses among, `postType`, one
// of `types` without an address (insertTypeOf()).
function settingOf(name, setting, path, groups, types, problems) {
  if (!fieldName(name, path, problems)) return null;
  if (IDENTITY.includes(name)) {
    problems.push(`${path}: ${name} is where the site settings hold the site's ${name}; give the setting another name`);
    return null;
  }
  const group = groups.find((found) => found.name === name);
  if (group) {
    problems.push(`${path}: ${name} is the name of Konzilo's own settings group ${JSON.stringify(labelIn(group.label, SOURCE_LANGUAGE))}; give the setting another name`);
    return null;
  }
  if (!isObject(setting)) {
    problems.push(`${path}: must be an object`);
    return null;
  }
  const { translated, [POST_TYPE]: postType, ...declared } = setting;
  const read = ownField(name, declared, path, problems);
  if (translatedOf(translated, read, path, problems)) read.translated = true;
  if (read.type === INSERT) {
    const type = insertTypeOf(postType, types, `${path}.${POST_TYPE}`, problems);
    if (type !== null) read[POST_TYPE] = type;
  } else if (postType !== undefined) {
    problems.push(`${path}.${POST_TYPE}: only a setting of the type insert names a type`);
  }
  return read;
}

// The type an insert setting chooses a post of, by its name: one the site
// description declares, of the site's own or built in, without an address, since an
// insert has no page of its own and a template places it; null for any other.
function insertTypeOf(name, types, path, problems) {
  if (name === undefined) {
    problems.push(`${path}: an insert names the type without an address it chooses a post of`);
    return null;
  }
  if (typeof name !== 'string' || !Object.hasOwn(types, name)) {
    problems.push(`${path}: ${JSON.stringify(name)} is not a type the site description declares`);
    return null;
  }
  if (types[name].address !== null) {
    problems.push(`${path}: ${name} has an address, and an insert is a post of a type without one, which a template places; choose a post of a type with an address with a setting of the type post`);
    return null;
  }
  return name;
}

// Whether a setting, as read, is translated: it has a value in
// each of the site's languages, kept per language and written into each
// language's settings file, where every other setting has one value for
// every language. Only a text shown as text or a text area is, as a
// visitor reads it; `translated` is true, false or left out. A site in one
// language has the one value. Settings groups of Konzilo's own declare it
// the same way (settings-groups.js).
export function translatedOf(translated, read, path, problems) {
  if (translated === undefined || translated === false) return false;
  if (translated !== true) {
    problems.push(`${path}.translated: must be true or false`);
    return false;
  }
  if (read.type !== 'string' || !['text', 'textarea'].includes(read.control)) {
    problems.push(`${path}.translated: only a text shown as text or a text area is translated`);
    return false;
  }
  return true;
}

// A type, the site's own or a built-in one by its name (format/built-in-types.js): the
// site gives a built-in type all it gives its own but the core's fields, and its label
// and plural only where it wants its own.
function typeOf(name, type, path, site, problems) {
  if (!/^[a-z][a-z0-9_-]{0,19}$/.test(name)) {
    problems.push(`${path}: a post type's name must be lowercase letters, digits, hyphens and underscores, starting with a letter, at most 20`);
  }
  if (!isObject(type)) {
    problems.push(`${path}: must be an object`);
    return null;
  }
  const builtIn = Object.hasOwn(BUILT_IN_TYPES, name) ? BUILT_IN_TYPES[name] : null;
  onlyKeys(type, ['label', 'plural', 'collection', 'address', 'feed', 'hierarchical', 'search', 'elements', 'fields', 'editor', 'structuredDataTypes', STRUCTURED_DATA], path, problems);
  if (builtIn && type[STRUCTURED_DATA] !== undefined) problems.push(`${path}.${STRUCTURED_DATA}: the built-in ${name} offers the core's structured data types, none of which maps fields; leave it out`);
  if (type.editor !== undefined && !EDITORS.includes(type.editor)) problems.push(`${path}.editor: must be ${EDITORS.join(' or ')}, how an editor writes the body`);
  if (builtIn && !builtIn.hierarchical && type.hierarchical !== undefined) {
    problems.push(`${path}.hierarchical: an ${name} has no parent; only a page and a canvas may be hierarchical`);
  }
  const hierarchical = builtIn && !builtIn.hierarchical ? false : flag(type.hierarchical, `${path}.hierarchical`, problems);
  const labelOf = (key) => (builtIn && type[key] === undefined ? catalogueLabel(builtIn[key]) : label(type[key], `${path}.${key}`, problems));
  const result = {
    name,
    builtIn: builtIn ? name : null,
    label: labelOf('label'),
    plural: labelOf('plural'),
    collection: collectionOf(type.collection, `${path}.collection`, site.collections, problems),
    address: null,
    feed: feedAddressOf(type.feed, `${path}.feed`, false, site.addresses.languages, problems),
    hierarchical,
    search: false,
    elements: elementsOf(type.elements, `${path}.elements`, site.rules, problems),
    editor: EDITORS.includes(type.editor) ? type.editor : 'text',
    structuredDataTypes: structuredDataTypesOf(name, type.structuredDataTypes, builtIn, `${path}.structuredDataTypes`, problems),
    // The mapping, read once every type is (structuredDataOf()).
    structuredData: null,
    fields: [],
  };
  const declaredFields = entries(type.fields, `${path}.fields`, problems, false);
  const own = builtIn ? declaredFields.filter(([field, declared]) => ownOfBuiltIn(name, field, declared, `${path}.fields.${field}`, problems)) : declaredFields;
  const taken = new Set();
  for (const [field, declared] of builtIn ? fieldsWith(name, own) : own) {
    const read = fieldOf(field, declared, `${path}.fields.${field}`, site.taxonomies, site.addresses.languages, problems);
    if (!read) continue;
    // A built-in type's own fields are kept in a group the editor reads by a field's name alone
    // (ownFieldsOf()), which a choice of documents, a relation as a term is, cannot be.
    if (builtIn && read.kind === DOCUMENT) {
      problems.push(`${path}.fields.${field}: a field of kind document is a type of the site's own's; give the documents a type of their own, whose posts name them`);
      continue;
    }
    if (read.kind === 'terms' && read.taxonomy) {
      if (taken.has(read.taxonomy.name)) problems.push(`${path}.fields.${field}: a second field for the taxonomy ${read.taxonomy.name}`);
      taken.add(read.taxonomy.name);
    }
    result.fields.push(read);
  }
  // The address holds the post's values, so it is read once its fields are. A built-in type's
  // term that takes one at most, the article's category, is required where its address holds it,
  // since a site cannot declare it so.
  for (const field of builtIn ? result.fields : []) {
    if (field.kind === 'terms' && field.most === 1 && holdsToken(type.address, field.name)) field.required = true;
  }
  result.address = addressOf(type.address, { name, hierarchical, builtIn: Boolean(builtIn), fields: result.fields }, `${path}.address`, site.addresses, problems);
  result.search = takesPart(type.search, result.address, site.addresses.searched, `${path}.search`, problems);
  if (result.feed !== null) {
    if (result.address === null) problems.push(`${path}.feed: a feed links each post to its page, and ${name} has no address`);
    if (!hasDate(result)) problems.push(`${path}.feed: a feed lists posts by their date, and ${name} has none${builtIn ? '' : '; declare "date": {} among its fields'}`);
  }
  return result;
}

// Whether a field a site declares on a built-in type is its own, which it is unless it
// is one of the type's core fields, declared again or left out, or names a field of the
// core's that the type does not take.
function ownOfBuiltIn(type, name, declared, path, problems) {
  if (Object.hasOwn(BUILT_IN_TYPES[type].fields, name)) {
    problems.push(declared === false || declared === null
      ? `${path}: is one of the core's fields of the built-in ${type}, which every ${type} has; a site cannot leave it out`
      : `${path}: is one of the core's fields of the built-in ${type}, which has it without being declared; leave it out of fields`);
    return false;
  }
  if (Object.hasOwn(CORE_FIELDS, name) || name === SEO_FIELD) {
    problems.push(`${path}: names a field of the core's, which the built-in ${type} does not take; give a field of the site's own another name`);
    return false;
  }
  return true;
}

// The structured data types a type offers its posts, its default first: a built-in type's are
// the core's, and a type of the site's own's those it declares, each once, else what a page
// offers.
function structuredDataTypesOf(name, declared, builtIn, path, problems) {
  if (builtIn) {
    if (declared !== undefined) problems.push(`${path}: the built-in ${name} offers the core's structured data types; leave it out`);
    return builtIn.structuredDataTypes;
  }
  if (declared === undefined) return EVERY_STRUCTURED_DATA_TYPE;
  const known = Array.isArray(declared) && declared.length > 0 && new Set(declared).size === declared.length && declared.every((one) => SCHEMA_TYPES.includes(one));
  if (!known) {
    problems.push(`${path}: must list the structured data types the type offers, each once, its default first, among ${SCHEMA_TYPES.slice(0, -1).join(', ')} and ${SCHEMA_TYPES.at(-1)}`);
    return EVERY_STRUCTURED_DATA_TYPE;
  }
  // A job posting, an event or an office is offered alone, so that no editor makes one a web page.
  const mapped = declared.find(isMappedKind);
  if (mapped !== undefined && declared.length > 1) {
    problems.push(`${path}: offers ${mapped} beside other structured data types; a type that offers ${MAPPED_KINDS.slice(0, -1).join(', ')} or ${MAPPED_KINDS.at(-1)} offers it alone`);
    return Object.freeze([mapped]);
  }
  return Object.freeze([...declared]);
}

// A field of the site's own on a built-in type, a value, is one the editor keeps in a group of the
// site's own fields, in every form of a built-in type a field of its name stands in. The editor
// reads every built-in type's source files in one format, which goes by a field's name alone,
// since it is told nothing of a file's type (cms/config.js, ADR 0071). A term is a relation, which
// that group cannot hold, so no term on a built-in type has such a name. A type of the site's own
// has its files read in a format of their own, which holds no such group.
//
// For the same reason a field of one name is held alike in every language on every built-in type,
// on a site in several languages: the editor keeps the site's own fields written per language in
// one group and those the same in each in another (cms/config.js).
function ownFieldsOf(types, languages, problems) {
  const builtIn = Object.values(types).filter((one) => one?.builtIn);
  const owners = new Map();
  for (const type of builtIn) {
    for (const field of type.fields.filter(isOwnField)) {
      const first = owners.get(field.name);
      if (!first) {
        owners.set(field.name, { type: type.name, translated: field.translated });
      } else if (languages.length > 1 && first.translated !== field.translated) {
        problems.push(`types.${type.name}.fields.${field.name}.translated: the built-in ${first.type} has a field of the site's own by this name ${first.translated ? 'written per language' : 'held the same in every language'}, and the editor holds a field of one name alike on every built-in type; give it the same translated, or another name`);
      }
    }
  }
  for (const type of builtIn) {
    for (const field of type.fields.filter((one) => one.kind === 'terms' && owners.has(one.name))) {
      problems.push(`types.${type.name}.fields.${field.name}: the built-in ${owners.get(field.name).type} has a field of the site's own by this name, which the editor keeps among the site's own fields on every built-in type; give this term another name`);
    }
  }
}

function taxonomyOf(name, taxonomy, path, { collections, addresses }, problems) {
  if (!/^[a-z][a-z0-9_]{0,31}$/.test(name)) {
    problems.push(`${path}: a taxonomy's name must be lowercase letters, digits and underscores, starting with a letter, at most 32`);
  }
  if (!isObject(taxonomy)) {
    problems.push(`${path}: must be an object`);
    return null;
  }
  onlyKeys(taxonomy, ['label', 'plural', 'collection', 'hierarchical', 'image', 'address', 'feed'], path, problems);
  const hierarchical = flag(taxonomy.hierarchical, `${path}.hierarchical`, problems);
  // Whether its terms have an image, which none has unless the site says so.
  const image = flag(taxonomy.image, `${path}.image`, problems);
  return {
    name,
    builtIn: null,
    label: label(taxonomy.label, `${path}.label`, problems),
    plural: label(taxonomy.plural, `${path}.plural`, problems),
    collection: collectionOf(taxonomy.collection, `${path}.collection`, collections, problems),
    hierarchical,
    image,
    address: termAddressOf(name, taxonomy.address, hierarchical, `${path}.address`, addresses, problems),
    feed: feedAddressOf(taxonomy.feed, `${path}.feed`, true, addresses.languages, problems),
  };
}

// A built-in taxonomy, which comes with the built-in article (format/built-in-types.js):
// its shape is the core's, and a site gives it an address and a feed, and its label and
// plural where it wants its own.
function builtInTaxonomyOf(name, taxonomy, path, { collections, addresses }, problems) {
  const builtIn = BUILT_IN_TAXONOMIES[name];
  if (!isObject(taxonomy)) {
    problems.push(`${path}: must be an object`);
    taxonomy = {};
  }
  for (const key of Object.keys(taxonomy)) {
    if (key === 'collection' || key === 'hierarchical' || key === 'image') problems.push(`${path}.${key}: the shape of the built-in taxonomy ${name} is the core's; a site gives it an address, a feed and a label of its own, if any`);
    else if (!['label', 'plural', 'address', 'feed'].includes(key)) problems.push(`${path}.${key}: is not part of the site description`);
  }
  const labelOf = (key) => (taxonomy[key] === undefined ? catalogueLabel(builtIn[key]) : label(taxonomy[key], `${path}.${key}`, problems));
  return {
    name,
    builtIn: name,
    label: labelOf('label'),
    plural: labelOf('plural'),
    collection: collectionOf(builtIn.collection, `${path}.collection`, collections, problems),
    hierarchical: builtIn.hierarchical,
    image: builtIn.image !== null,
    address: termAddressOf(name, taxonomy.address, builtIn.hierarchical, `${path}.address`, addresses, problems),
    feed: feedAddressOf(taxonomy.feed, `${path}.feed`, true, addresses.languages, problems),
  };
}

// The address of each term's page of a taxonomy, or null for a taxonomy whose terms have none,
// which is every taxonomy that declares none: one path from the site's root, ending in `{slug}`,
// the term's slug, or in a hierarchical taxonomy `{slug}` or `{path}`, the slugs of its parents and
// its own, held to a type's rules. On a site in several languages one may be given for each
// language, as an object of the address by locale, as a type's may (addressOf()); a term's page
// stands under each language's prefix at its address in that language. No type or other taxonomy
// has it in any of the site's languages.
function termAddressOf(name, address, hierarchical, path, addresses, problems) {
  if (address === undefined) return null;
  const { languages } = addresses;
  const owner = path.replace(/\.address$/, '');
  const shape = (one) => shapeOf(one, (token) => token === 'path');
  if (!isObject(address)) {
    if (!termPath(address, { name, hierarchical }, path, problems)) return null;
    for (const { locale } of languages.length > 0 ? languages : [{ locale: null }]) claim(address, shape(address), locale, owner, path, addresses, problems, `"/${name}${address}"`);
    return address;
  }
  if (languages.length < 2) {
    problems.push(`${path}: only a site with several languages gives a taxonomy an address in each language; give it one address`);
    return null;
  }
  for (const locale of Object.keys(address)) {
    if (!languages.some((language) => language.locale === locale)) problems.push(`${path}.${locale}: is not one of the site's languages`);
  }
  const read = {};
  let whole = true;
  for (const { locale } of languages) {
    if (!Object.hasOwn(address, locale)) {
      problems.push(`${path}: must give an address in each of the site's languages, and gives none in ${locale}`);
      whole = false;
    } else if (termPath(address[locale], { name, hierarchical }, `${path}.${locale}`, problems)) {
      read[locale] = address[locale];
      claim(address[locale], shape(address[locale]), locale, owner, `${path}.${locale}`, addresses, problems, `"/${name}${address[locale]}"`);
    } else whole = false;
  }
  return whole ? read : null;
}

// Whether a type (as read) declares a date among its fields.
function hasDate(type) {
  return type.fields.some((field) => field.kind === 'date');
}

// One path, or on a site in several `languages` one may be given for each
// language, as an object of the path by locale, every language's, as a type's
// address may (addressOf()): `readOne(one, path)` reads each, giving it or null.
// Null for one with a problem. `what` names the owner of the address in a
// problem, `the search page`.
function byLocale(given, path, languages, what, readOne, problems) {
  if (!isObject(given)) return readOne(given, path);
  if (languages.length < 2) {
    problems.push(`${path}: only a site with several languages gives ${what} an address in each language; give it one address`);
    return null;
  }
  for (const locale of Object.keys(given)) {
    if (!languages.some((language) => language.locale === locale)) problems.push(`${path}.${locale}: is not one of the site's languages`);
  }
  const read = {};
  let whole = true;
  for (const { locale } of languages) {
    if (!Object.hasOwn(given, locale)) {
      problems.push(`${path}: must give an address in each of the site's languages, and gives none in ${locale}`);
      whole = false;
      continue;
    }
    const one = readOne(given[locale], `${path}.${locale}`);
    if (one === null) whole = false;
    else read[locale] = one;
  }
  return whole ? read : null;
}

// What a path given by byLocale() is in `locale`, null for a site in one
// language: each language's the one path, or its own.
const inLocale = (given, locale) => (typeof given === 'string' ? given : given[locale]);

// The address of a type's feed, or of the feed of each term of a taxonomy
// (`term`), as declared: a path from the site's root, ending in
// `/`, whose segments are lowercase letters, digits, hyphens and
// underscores, and in a taxonomy's one of them `{slug}`, the term's slug,
// never the last, which is the form of a post's or a term's own page. On a
// site in several `languages` it may be one for each language, by locale
// (byLocale()). Null for none, and for one with a problem.
function feedAddressOf(feed, path, term, languages, problems) {
  if (feed === undefined) return null;
  return byLocale(feed, path, languages, 'a feed', (one, at) => feedPath(one, at, term, problems), problems);
}

function feedPath(feed, path, term, problems) {
  const example = term ? '"/category/{slug}/feed/"' : '"/feed/"';
  if (typeof feed !== 'string' || !/^(\/([a-z0-9_][a-z0-9_-]*|\{slug\}))+\/$/.test(feed)) {
    problems.push(`${path}: must be a path from the site's root that ends in /, such as ${example}, in lowercase letters, digits, hyphens and underscores${term ? ', with {slug} for the term\'s slug' : ''}`);
    return null;
  }
  const segments = feed.slice(1, -1).split('/');
  const slugs = segments.filter((segment) => segment === '{slug}').length;
  if (!term && slugs > 0) {
    problems.push(`${path}: a type has one feed, so its address holds no {slug}, such as ${example}`);
    return null;
  }
  if (term && slugs !== 1) {
    problems.push(`${path}: a taxonomy has a feed for each term, so its address holds {slug}, the term's slug, once, such as ${example}`);
    return null;
  }
  if (term && segments.at(-1) === '{slug}') {
    problems.push(`${path}: ends in {slug}, where a post or a term's page would be; end it in a segment of its own, such as ${example}`);
    return null;
  }
  const below = [RESERVED_PREFIX, ...rules.addresses.reserved.filter((entry) => entry.endsWith('/*')).map((entry) => entry.slice(0, -1))]
    .find((prefix) => feed.startsWith(prefix));
  if (below !== undefined) {
    problems.push(`${path}: ${feed} lies below ${below}, which the site keeps for itself; give the feed another address`);
    return null;
  }
  return feed;
}

// The feeds of a site against each other and against what they list: a
// taxonomy's feeds hold the posts of the types that take it and have a date
// and an address, so one such type must; and no two feeds may have one
// address in a language, which they could where every segment of one is the
// other's or `{slug}`. Each pair is told once, at the later, and where either
// is given by locale, in each language they meet in.
function feedsOf(types, taxonomies, languages, problems) {
  for (const taxonomy of Object.values(taxonomies)) {
    if (taxonomy?.feed == null) continue;
    const listed = Object.values(types).some((type) => type !== null && type.address !== null && hasDate(type)
      && type.fields.some((field) => field.kind === 'terms' && field.taxonomy?.name === taxonomy.name));
    if (!listed) {
      problems.push(`taxonomies.${taxonomy.name}.feed: a term's feed holds the posts of the types that take ${taxonomy.name} and have a date and an address, and no type does`);
    }
  }
  const feeds = [
    ...Object.values(types).filter((type) => type?.feed != null).map((type) => [`types.${type.name}`, type.feed]),
    ...Object.values(taxonomies).filter((taxonomy) => taxonomy?.feed != null).map((taxonomy) => [`taxonomies.${taxonomy.name}`, taxonomy.feed]),
  ];
  const told = new Set();
  for (const { locale } of languages.length > 1 ? languages : [{ locale: null }]) {
    feeds.forEach(([path, given], index) => {
      const feed = inLocale(given, locale);
      const other = feeds.slice(0, index).find(([, earlier]) => feedsMeet(inLocale(earlier, locale), feed));
      if (!other) return;
      const own = typeof given === 'string' && typeof other[1] === 'string';
      const problem = `${path}.feed${typeof given === 'string' ? '' : `.${locale}`}: ${feed} could be the address of the feed of ${other[0]} too, at ${inLocale(other[1], locale)}${own ? '' : `, in ${locale}`}`;
      if (!told.has(problem)) problems.push(problem);
      told.add(problem);
    });
  }
}

// Whether two feeds' addresses, or a feed's and the search page's, could be
// one: where every segment of one is the other's or `{slug}`.
function feedsMeet(a, b) {
  const [x, y] = [a.slice(1, -1).split('/'), b.slice(1, -1).split('/')];
  return x.length === y.length && x.every((segment, i) => segment === y[i] || segment === '{slug}' || y[i] === '{slug}');
}

// A template reads a field or a setting as `entry.data.<name>`.
export function fieldName(name, path, problems) {
  if (/^[a-z][a-zA-Z0-9_]*$/.test(name)) return true;
  problems.push(`${path}: a field's name must be letters, digits and underscores, starting with a lowercase letter`);
  return false;
}

function fieldOf(name, field, path, taxonomies, languages, problems) {
  if (!fieldName(name, path, problems)) return null;
  if (name === 'title') {
    problems.push(`${path}: every post has its title; it is not declared`);
    return null;
  }
  if (name === 'status' || name === 'slug') {
    problems.push(`${path}: a post's ${name} is kept under this name; it is not declared`);
    return null;
  }
  if (name === OLD_ADDRESSES) {
    problems.push(`${path}: a post's old addresses are kept under this name; it is not declared`);
    return null;
  }
  if (name === OTHER_ADDRESSES) {
    problems.push(`${path}: a post's other addresses are kept under this name; it is not declared`);
    return null;
  }
  if (name === TRANSLATION_KEY) {
    problems.push(`${path}: a post's translation set is kept under this name; it is not declared`);
    return null;
  }
  if (name === TRIGGERS) {
    problems.push(`${path}: a scheduled post's triggers are kept under this name; it is not declared`);
    return null;
  }
  if (name === ORIGINAL_ADDRESS) {
    problems.push(`${path}: the address of the original a post's text was first published at is kept under this name; it is not declared`);
    return null;
  }
  if (name === FEED_ITEM) {
    problems.push(`${path}: a source file marks a post made from a feed under this name; give the field another`);
    return null;
  }
  if (name === VIDEO_FACTS) {
    problems.push(`${path}: what a post's videos' services said of them is kept under this name; it is not declared`);
    return null;
  }
  if (name === SOURCE_ITEM) {
    problems.push(`${path}: a source file marks a post made from a data source under this name; give the field another`);
    return null;
  }
  if (name === VERSION_OF || name === VERSION_MOMENT || name === DATE_BY_MOMENT) {
    problems.push(`${path}: a coming version's source file keeps ${name === VERSION_OF ? 'the post it is of' : name === VERSION_MOMENT ? 'the moment it goes out' : 'whether that moment dates its post'} under this name; give the field another`);
    return null;
  }
  if (Object.hasOwn(SEO_PARTS, name)) {
    problems.push(`${path}: a source file keeps a group of the search and sharing fields under this name; give the field another`);
    return null;
  }
  if (!isObject(field)) {
    problems.push(`${path}: must be an object`);
    return null;
  }
  if (Object.hasOwn(CORE_FIELDS, name)) {
    onlyKeys(field, CORE_FIELDS[name], path, problems);
    return { name, kind: name, required: flag(field.required, `${path}.required`, problems) };
  }
  if (name === SEO_FIELD) {
    if (['label', 'type', 'control', 'options'].some((key) => Object.hasOwn(field, key))) {
      problems.push(`${path}: the search and sharing fields are kept under this name; give the field of the site's own another`);
      return null;
    }
    onlyKeys(field, [], path, problems);
    return { name, kind: 'seo', keys: SEO_KEYS, required: false };
  }
  if (Object.hasOwn(field, 'taxonomy')) {
    onlyKeys(field, ['taxonomy', 'required', 'most'], path, problems);
    const taxonomy = Object.hasOwn(taxonomies, field.taxonomy) ? taxonomies[field.taxonomy] : null;
    if (!taxonomy) problems.push(`${path}.taxonomy: ${JSON.stringify(field.taxonomy)} is not a taxonomy the site description declares`);
    const most = field.most === undefined ? null : Number.isSafeInteger(field.most) && field.most > 0 ? field.most : undefined;
    if (most === undefined) problems.push(`${path}.most: must be a whole number from 1, the most terms a post takes`);
    return { name, kind: 'terms', taxonomy, required: flag(field.required, `${path}.required`, problems), most: most ?? null };
  }
  return metaField(name, field, path, languages, problems);
}

// A field of the site's own, on a site in `languages`, which a select's options are labelled in.
function metaField(name, field, path, languages, problems) {
  if (field.type === INSERT) {
    problems.push(`${path}.type: only a site setting can choose an insert; a post's field cannot`);
    return null;
  }
  if (field.type === IMAGE) {
    problems.push(`${path}.type: only a site setting can be an image; a post's field cannot`);
    return null;
  }
  const { translated, ...rest } = field;
  if (field.type === DOCUMENT) return documentField(name, rest, path, problems, translated);
  if (field.type === POST) return postField(name, rest, path, problems, translated);
  const read = ownField(name, rest, path, problems, undefined, FIELD_TYPES, languages);
  return { kind: 'meta', ...read, translated: fieldTranslated(translated, read, path, problems) };
}

// A field that names documents of the document library, by their entries' IDs in source and their
// addresses in a content file: a list of them, or as many as its `most`, one where it is 1.
function documentField(name, field, path, problems, translated) {
  const { most: given, ...rest } = field;
  const most = given === undefined ? null : Number.isSafeInteger(given) && given > 0 ? given : undefined;
  if (most === undefined) problems.push(`${path}.most: must be a whole number from 1, the most documents a post takes`);
  const read = ownField(name, rest, path, problems, undefined, FIELD_TYPES);
  return { kind: DOCUMENT, ...read, most: most ?? null, translated: fieldTranslated(translated, read, path, problems) };
}

// A field that chooses posts of the site (ADR 0088), by their IDs in source and as each one's title,
// address and content file in a content file: a list of them, or as many as its `most`, one where it
// is 1, among the types its `postTypes` names, by name, which the types read after it are checked
// against (postFieldsOf()), every type with an address where it names none. Its `required` refuses
// a post that chooses none, and a choice that has lost its page is left out with a warning, so no
// post is refused for another's going.
function postField(name, field, path, problems, translated) {
  onlyKeys(field, ['label', 'type', 'control', POST_TYPES, 'most', 'required'], path, problems);
  const given = field[POST_TYPES];
  const listed = Array.isArray(given) && given.length > 0 && given.every((one) => typeof one === 'string' && one !== '') && new Set(given).size === given.length;
  if (given !== undefined && !listed) problems.push(`${path}.${POST_TYPES}: must list the post types it chooses among, each once, by name`);
  const most = field.most === undefined ? null : Number.isSafeInteger(field.most) && field.most > 0 ? field.most : undefined;
  if (most === undefined) problems.push(`${path}.most: must be a whole number from 1, the most posts a post takes`);
  if (field.control !== POST) problems.push(`${path}.control: ${JSON.stringify(field.control)} cannot show a field of the type post, which takes post`);
  const read = {
    name,
    kind: POST,
    label: label(field.label, `${path}.label`, problems),
    type: POST,
    control: POST,
    required: flag(field.required, `${path}.required`, problems),
    most: most ?? null,
    [POST_TYPES]: listed ? [...given] : null,
  };
  return { ...read, translated: fieldTranslated(translated, read, path, problems) };
}

// Each field of the type `post` with the types it chooses among, once every type is read: those it
// names, each one the site description declares, or every type with an address where it names none.
function postFieldsOf(types, problems) {
  const withAddress = Object.values(types).filter((type) => type?.address != null).map((type) => type.name);
  for (const type of Object.values(types).filter(Boolean)) {
    for (const field of type.fields.filter((one) => one.kind === POST)) {
      const path = `types.${type.name}.fields.${field.name}.${POST_TYPES}`;
      if (field[POST_TYPES] === null) {
        field[POST_TYPES] = withAddress;
        if (withAddress.length === 0) problems.push(`${path}: no post type has an address; name the types it chooses among`);
        continue;
      }
      for (const named of field[POST_TYPES]) {
        if (!Object.hasOwn(types, named)) problems.push(`${path}: ${JSON.stringify(named)} is not a post type the site description declares`);
      }
    }
  }
}

// Each type's mapping of its fields to its structured data type's properties (ADR 0089), once every
// type is read, since a place's office is a post of a type that offers LocalBusiness: read from
// `declaredTypes`, the site description's `types` as declared, where the type offers a job
// posting, an event or an office, and refused where it maps fields for none. A job posting and an
// event are read on a page of their own, so a type without an address offers neither; an office
// may be of a type with or without one. A type that offers none has none, null. A field that alone
// gives a required property is then made required (requireMapped()).
function structuredDataOf(types, declaredTypes, problems) {
  for (const type of Object.values(types).filter(Boolean)) {
    const path = `types.${type.name}`;
    const schema = type.structuredDataTypes.length === 1 && isMappedKind(type.structuredDataTypes[0]) ? type.structuredDataTypes[0] : null;
    const declared = type.builtIn || !isObject(declaredTypes?.[type.name]) ? null : declaredTypes[type.name][STRUCTURED_DATA] ?? null;
    if (schema === null) {
      if (declared !== null) problems.push(`${path}.${STRUCTURED_DATA}: maps fields to properties, and ${type.name} offers none of ${MAPPED_KINDS.slice(0, -1).join(', ')} and ${MAPPED_KINDS.at(-1)}, whose properties a field gives`);
      continue;
    }
    if (MAPPED[schema].page && type.address === null) problems.push(`${path}.structuredDataTypes: ${withArticle(schema)} is read on a page of its own, and ${type.name} has no address`);
    const fromDate = MAPPED[schema].fromDate;
    if (fromDate && !type.fields.some((field) => field.kind === 'date')) problems.push(`${path}.fields: ${withArticle(schema)} takes its ${fromDate} from the post's date, and ${type.name} has none; declare "date": {} among its fields`);
    type.structuredData = mappingOf(type, declared, schema, types, `${path}.${STRUCTURED_DATA}`, problems);
    requireMapped(type);
  }
}

// A field of a type's mapping that alone gives a property search engines require is required, in
// the form and at a save, as if the site declared it so.
function requireMapped(type) {
  for (const group of requiredGroups(type.structuredData)) {
    if (group.length === 1) type.fields.find((field) => field.name === group[0]).required = true;
  }
}

// Whether a field of the site's own, as read, is written per language, true, or holds the same
// value in every language, false, on a site in several languages (ADR 0042): as its `translated`
// says, of any kind, else as its kind is held, a text shown as text or a text area per language
// and every other kind, a select, a number, a yes or no, a date, a moment and a choice of
// documents, the same in each. A site in one language reads it too, where it changes nothing, so that a site
// that adds a language later edits nothing.
function fieldTranslated(translated, read, path, problems) {
  if (translated === undefined) return read.type === 'string' && ['text', 'textarea'].includes(read.control);
  if (typeof translated !== 'boolean') problems.push(`${path}.translated: must be true or false`);
  return translated === true;
}

// A value of the site's own: its label, its type, the control that shows it,
// a select's options, and whether it is required. `whole` names what declares
// it in a problem with its keys: the site description, or the core's
// settings groups (settings-groups.js). `takes`: the types it may have, each
// with its controls; a field's are those of a setting but a post. `languages`:
// the site's, where a select's options may each be a value with its label by
// locale (labelledOptions()), as a post's field's may; null where each is a string.
export function ownField(name, field, path, problems, whole, takes = SETTING_TYPES, languages = null) {
  onlyKeys(field, ['label', 'type', 'control', 'options', 'required'], path, problems, whole);
  const result = {
    name,
    label: label(field.label, `${path}.label`, problems),
    type: field.type,
    control: field.control,
    required: flag(field.required, `${path}.required`, problems),
  };
  if (!Object.hasOwn(takes, field.type)) {
    problems.push(`${path}.type: ${JSON.stringify(field.type)} is not one of ${Object.keys(takes).join(', ')}`);
    return result;
  }
  if (!takes[field.type].includes(field.control)) {
    const shown = takes[field.type];
    const list = shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(', ')} or ${shown.at(-1)}`;
    problems.push(`${path}.control: ${JSON.stringify(field.control)} cannot show a field of the type ${field.type}, which takes ${list}`);
  }
  if (field.type === 'boolean' && field.required !== undefined) {
    problems.push(`${path}.required: a yes-or-no field always has a value`);
  }
  if (field.type === POST && field.required !== undefined) {
    problems.push(`${path}.required: a chosen post can lose its page at any time, and the site then leaves it out, so it cannot be required`);
  }
  if (field.type === INSERT && field.required !== undefined) {
    problems.push(`${path}.required: a chosen insert can stop being published at any time, and the site then leaves it out, so it cannot be required`);
  }
  if (field.control === 'select' || field.options !== undefined) {
    if (field.control !== 'select') {
      problems.push(`${path}.options: only a field shown as a select has options`);
    } else if (languages !== null) {
      const read = labelledOptions(field.options, `${path}.options`, languages, problems);
      if (read) Object.assign(result, read);
    } else if (!Array.isArray(field.options) || field.options.length === 0
      || !field.options.every((option) => typeof option === 'string' && option !== '')
      || new Set(field.options).size !== field.options.length) {
      problems.push(`${path}.options: must list the choices, each a different, non-empty string`);
    } else {
      result.options = [...field.options];
    }
  }
  return result;
}

// A select's options of a post's field, as declared: each a string, its own value and its label
// in every language, or `{ value, label }`, a value the post's file holds and its label by locale,
// one in each of the site's `languages` and in no other, since visitors read it, as a form's
// options are by locale. A site in one language may give such a label too, by its one locale. The
// values differ, and so do the labels in each language. Gives { options, optionLabels }: the
// values in order, and each value's label, one text or texts by locale in the site's order, the
// main language's first, which catalogues.js's localeTextIn() gives in a language; null where
// the options are refused.
function labelledOptions(options, path, languages, problems) {
  const shape = `${path}: must list the choices, each a non-empty string or an object of a value and its label by locale`;
  if (!Array.isArray(options) || options.length === 0 || !options.every((option) => (typeof option === 'string' && option.trim() !== '') || isObject(option))) {
    problems.push(shape);
    return null;
  }
  const before = problems.length;
  const values = [];
  const labels = {};
  const schemas = {};
  options.forEach((option, index) => {
    if (typeof option === 'string') {
      values.push(option);
      labels[option] = option;
      return;
    }
    const at = `${path}.${index + 1}`;
    onlyKeys(option, ['value', 'label', OPTION_SCHEMA], at, problems);
    if (typeof option.value !== 'string' || option.value.trim() === '') {
      problems.push(`${at}.value: must be a non-empty string, the value a post's file holds`);
      return;
    }
    values.push(option.value);
    // An option that names its schema.org value may leave out its label, which is then its value.
    labels[option.value] = option.label === undefined && option[OPTION_SCHEMA] !== undefined ? option.value : labelByLocale(option.label, `${at}.label`, languages, problems);
    if (option[OPTION_SCHEMA] === undefined) return;
    if (typeof option[OPTION_SCHEMA] !== 'string' || option[OPTION_SCHEMA] === '') problems.push(`${at}.${OPTION_SCHEMA}: must be the schema.org value the option stands for, such as FULL_TIME`);
    else schemas[option.value] = option[OPTION_SCHEMA];
  });
  const twice = values.find((value, index) => values.indexOf(value) !== index);
  if (twice !== undefined) problems.push(`${path}: gives the value ${JSON.stringify(twice)} twice; each option's value must differ`);
  if (problems.length > before) return null;
  const shownTwice = twiceInALanguage(values.map((value) => labels[value]), languages);
  if (!shownTwice) return { options: values, optionLabels: labels, ...(Object.keys(schemas).length > 0 ? { optionSchemas: schemas } : {}) };
  problems.push(`${path}: gives the label ${JSON.stringify(shownTwice.text)} twice in ${shownTwice.locale}; the labels must differ in each language`);
  return null;
}

// An option's label by locale, one in each of the site's languages and in no other, which a site
// in one language may give too, by its one locale, unlike a form's texts (textsOf()).
function labelByLocale(label, path, languages, problems) {
  if (!isObject(label)) {
    problems.push(`${path}: must give the option's label in each of the site's languages, by locale, such as { "en_GB": "Battery", "sv_SE": "Batteri" }`);
    return null;
  }
  if (languages.length === 0) {
    problems.push(`${path}: a site that declares no language gives an option no label by locale; give the option as a string`);
    return null;
  }
  return textsByLocale(label, path, 'a label', languages, problems, (one, at) => text(one, at, problems));
}

// Whether a type's posts are in the site's search: on a site with
// search, every type with an address is, unless it declares `"search":
// false`; a type without one has no page to find.
function takesPart(declared, address, searched, path, problems) {
  if (declared !== undefined && typeof declared !== 'boolean') {
    problems.push(`${path}: must be true or false`);
    return false;
  }
  if (declared === true && address === null) {
    problems.push(`${path}: a type without an address has no page that search could find; leave search out`);
    return false;
  }
  return searched && address !== null && declared !== false;
}

// The site's search: the public address of its search page, a
// path from the site's root that ends in `/`, or on a site in several
// languages one may be given for each language, by locale (byLocale()), each
// language's search page standing at its own after the language's prefix;
// null for a site without search. No page of the site's services' is a
// search page (RESERVED_PREFIX), nor any language's start page. A type whose
// own folder holds the address in a language, as /news/{slug}/ holds
// /news/search/, is refused, since its posts are what that folder is for; a
// type at the root, as /{slug}/ and /{path}/ are, could give any address, and
// the intake refuses the one post that would take the search page's (two
// types' addresses are left to their posts the same way). A feed, a type's or
// a term's, that could have the search page's address in a language is
// refused as well.
function searchOf(search, { types, taxonomies, languages }, problems) {
  if (search === undefined) return null;
  if (!isObject(search)) {
    problems.push('search: must be an object that gives the search page\'s address, such as { "address": "/search/" }');
    return null;
  }
  onlyKeys(search, ['address'], 'search', problems);
  const address = byLocale(search.address, 'search.address', languages, 'the search page', (one, path) => searchPath(one, path, languages, problems), problems);
  if (address === null) return null;
  const told = new Set();
  const tell = (problem) => {
    if (!told.has(problem)) problems.push(problem);
    told.add(problem);
  };
  for (const { locale } of languages.length > 1 ? languages : [{ locale: null }]) {
    const page = inLocale(address, locale);
    for (const type of Object.values(types)) {
      if (!type || type.address === null) continue;
      const [pattern, path] = typeof type.address === 'string' ? [type.address, `types.${type.name}.address`] : [type.address[locale], `types.${type.name}.address.${locale}`];
      const folder = pattern.slice(0, pattern.indexOf('{'));
      if (folder === '/') continue;
      if (stepsGive(addressSteps(pattern), page.slice(1, -1).split('/'), (token) => takesSteps(token, type.fields))) {
        tell(`${path}: ${pattern} can give a post the search page's address, ${page}; give the search page an address outside ${folder}`);
      }
    }
    // A term's page is the same.
    for (const taxonomy of Object.values(taxonomies)) {
      if (!taxonomy || taxonomy.address === null) continue;
      const one = inLocale(taxonomy.address, locale);
      const folder = one.slice(0, one.indexOf('{'));
      if (folder === '/') continue;
      if (stepsGive(addressSteps(one), page.slice(1, -1).split('/'), (token) => token === 'path')) {
        tell(`taxonomies.${taxonomy.name}.address: ${one} can give a term the search page's address, ${page}; give the search page an address outside ${folder}`);
      }
    }
    // And so is a feed's, a type's or a term's, in the same language.
    const feeds = [
      ...Object.values(types).filter((type) => type?.feed != null).map((type) => [`types.${type.name}`, type.feed]),
      ...Object.values(taxonomies).filter((taxonomy) => taxonomy?.feed != null).map((taxonomy) => [`taxonomies.${taxonomy.name}`, taxonomy.feed]),
    ];
    for (const [path, given] of feeds) {
      const feed = inLocale(given, locale);
      if (!feedsMeet(page, feed)) continue;
      const own = typeof address === 'string' && typeof given === 'string';
      tell(`search.address${typeof address === 'string' ? '' : `.${locale}`}: ${page} could be the address of the feed of ${path} too, at ${feed}${own ? '' : `, in ${locale}`}`);
    }
  }
  return { address };
}

// The search page's address in one language, or in every one, as searchOf()
// takes it, or null.
function searchPath(address, path, languages, problems) {
  if (typeof address !== 'string' || !/^(\/[a-z0-9_][a-z0-9_-]*)+\/$/.test(address)) {
    const given = address === undefined ? '' : `${JSON.stringify(address)} `;
    problems.push(`${path}: ${given}must be a path from the site's root that ends in /, such as "/search/", in lowercase letters, digits, hyphens and underscores`);
    return null;
  }
  if (address.startsWith(RESERVED_PREFIX)) {
    problems.push(`${path}: ${address} lies below ${RESERVED_PREFIX}, where the site's services answer; give the search page another address`);
    return null;
  }
  const start = languages.length > 1 ? languages.find(({ prefix }) => address === `/${prefix}/`) : undefined;
  if (start) {
    problems.push(`${path}: ${address} is the start page of ${start.locale}; give the search page another address`);
    return null;
  }
  return address;
}


// A type's address, or null for a type without one: one address, or on a
// site with several languages one may be given for each language, as an
// object of the address by locale. A hierarchical type's ends in `{path}`,
// the post's ancestors' slugs and its own, any other's in `{slug}`
// (format/addresses.js), and before it each step is a text or a token: the
// date's, and the term of one of its fields (typePath()). `form` is the type
// as read so far, { name, hierarchical, builtIn, fields }. No two types, nor a
// type and a taxonomy, have addresses of one shape in a language, which would
// give every address one gives the other too; two whose addresses can give one
// address, as `/{path}/` and `/{slug}/` can, leave it to the posts (claim()).
function addressOf(address, form, path, addresses, problems) {
  if (address === undefined) return null;
  const { languages } = addresses;
  const type = path.replace(/\.address$/, '');
  const shape = (one) => shapeOf(one, (token) => takesSteps(token, form.fields));
  const example = `"/${form.name}${typeof address === 'string' ? address : ''}"`;
  if (!isObject(address)) {
    if (!typePath(address, form, path, problems)) return null;
    for (const { locale } of languages.length > 0 ? languages : [{ locale: null }]) claim(address, shape(address), locale, type, path, addresses, problems, example);
    return address;
  }
  if (languages.length < 2) {
    problems.push(`${path}: only a site with several languages gives a type an address in each language; give it one address`);
    return null;
  }
  for (const locale of Object.keys(address)) {
    if (!languages.some((language) => language.locale === locale)) problems.push(`${path}.${locale}: is not one of the site's languages`);
  }
  const read = {};
  for (const { locale } of languages) {
    if (!Object.hasOwn(address, locale)) {
      problems.push(`${path}: must give an address in each of the site's languages, and gives none in ${locale}`);
    } else if (typePath(address[locale], form, `${path}.${locale}`, problems)) {
      read[locale] = address[locale];
      claim(address[locale], shape(address[locale]), locale, type, `${path}.${locale}`, addresses, problems, `"/${form.name}${address[locale]}"`);
    }
  }
  return read;
}

// Whether an address as declared, one or one by locale, holds a token, by its name, in any
// language; false for one that is no address.
function holdsToken(address, token) {
  const all = typeof address === 'string' ? [address] : isObject(address) ? Object.values(address).filter((one) => typeof one === 'string') : [];
  return all.some((one) => /^\/.*\/$/.test(one) && addressSteps(one).some((step) => step.token === token));
}

// An address's shape: its texts as they are, each token that fills one step `*` and each that
// may fill several `**`. Two addresses of one shape give the same addresses.
const shapeOf = (address, multiple) => `/${addressSteps(address).map((step) => (step.token === undefined ? step.text : multiple(step.token) ? '**' : '*')).join('/')}/`;

// A step of an address that is a text: lowercase letters, digits, hyphens and underscores.
const TEXT_STEP = /^[a-z0-9_][a-z0-9_-]*$/;

// Whether a type's address is one path from the site's root that ends in `{path}/` in a
// hierarchical type and in `{slug}/` in any other, each step before it a text or a token
// that fills it whole, each token once: the post's date, `{year}`, `{year}/{month}` or
// `{year}/{month}/{day}`, together and in that order, in a type with a date; and the term of
// one of its fields of terms that takes exactly one, `"most": 1` and `"required": true`, by the
// field's name, in a type that is not hierarchical, whose posts stand under their parents.
// Each problem names the type, with an example that works.
function typePath(address, { name, hierarchical, builtIn, fields }, path, problems) {
  const [own, other] = hierarchical ? ['{path}', '{slug}'] : ['{slug}', '{path}'];
  // A built-in type's term that takes one at most is required where its address holds it.
  const term = fields.find((field) => field.kind === 'terms' && field.most === 1 && (field.required || builtIn));
  const dated = fields.some((field) => field.kind === 'date');
  const example = hierarchical ? '"/pages/{path}/"' : term ? `"/news/{${term.name}}/{slug}/"` : dated ? '"/news/{year}/{month}/{slug}/"' : '"/news/{slug}/"';
  const steps = typeof address === 'string' && /^(\/[^/]+)+\/$/.test(address) ? addressSteps(address) : null;
  const shapeless = () => {
    problems.push(`${path}: must be a path from the site's root that ends in /${own}/, such as ${hierarchical ? '"/{path}/" or "/pages/{path}/"' : '"/{slug}/" or "/pages/{slug}/"'}, in lowercase letters, digits, hyphens and underscores, with a token for each step a post's values fill`);
    return false;
  };
  if (steps === null) return shapeless();
  const shared = steps.find((step) => step.token === undefined && /[{}]/.test(step.text));
  if (shared) {
    problems.push(`${path}: ${address} lets text share a step with a token, in /${shared.text}/; a token fills a step of its own, such as ${example}`);
    return false;
  }
  if (steps.some((step) => step.token === undefined && !TEXT_STEP.test(step.text))) return shapeless();
  const last = steps.at(-1).token;
  if (last !== 'slug' && last !== 'path') return shapeless();
  if (`{${last}}` !== own) {
    problems.push(`${path}: ${name} is ${hierarchical ? '' : 'not '}hierarchical, so its address ends in /${own}/, not /${other}/, such as ${example}`);
    return false;
  }
  const tokens = steps.slice(0, -1).map((step) => step.token).filter(Boolean);
  let fine = true;
  const refuse = (problem) => {
    problems.push(`${path}: ${problem}`);
    fine = false;
  };
  for (const token of new Set(tokens)) {
    if (tokens.filter((one) => one === token).length > 1) refuse(`${address} holds {${token}} twice; each token fills one place, such as ${example}`);
    if (token === 'slug' || token === 'path') {
      refuse(`${address} holds {${token}} before its last step, which alone it fills, such as ${example}`);
    } else if (!DATE_TOKENS.includes(token)) {
      const field = fields.find((one) => one.name === token);
      if (!field) refuse(`{${token}} is no field of ${name}'s; an address holds {year}, {month} and {day}, from the post's date, and the term of a field that takes exactly one, by the field's name, such as ${example}`);
      else if (field.kind !== 'terms') refuse(`{${token}} is a field of ${name}'s that holds no term; an address holds the term of a field of terms alone, such as ${example}`);
      else if (hierarchical) refuse(`${name} is hierarchical, so its posts stand under their parents and its address holds no term, such as "/pages/{path}/"`);
      else if (field.most !== 1 || !field.required) refuse(`{${token}} names a field that does not take exactly one term; an address holds the term of a field with "most": 1 and "required": true, ${builtIn ? `such as ${example}` : `as "${token}": { "taxonomy": "${field.taxonomy?.name ?? token}", "most": 1, "required": true }`}`);
    }
  }
  const dates = steps.map((step, index) => [step.token, index]).filter(([token]) => DATE_TOKENS.includes(token));
  if (dates.length > 0) {
    const together = dates.every(([token, index], at) => token === DATE_TOKENS[at] && index === dates[0][1] + at);
    if (!together && new Set(dates.map(([token]) => token)).size === dates.length) refuse(`${address} holds the date's tokens out of order or apart; they stand together, as {year}, {year}/{month} or {year}/{month}/{day}, such as "/news/{year}/{month}/{slug}/"`);
    if (!dated) refuse(`${name} has no date to fill {year}, {month} and {day}${builtIn ? '' : '; declare "date": {} among its fields'}`);
  }
  if (!fine) return false;
  if (!address.startsWith(RESERVED_PREFIX)) return true;
  problems.push(`${path}: ${address} lies below ${RESERVED_PREFIX}, where the site's services answer; give the type another address`);
  return false;
}

// Whether a taxonomy's address is one path from the site's root, ending in `{slug}/`, or in a
// hierarchical taxonomy in `{slug}/` or `{path}/`. Each problem names the taxonomy.
function termPath(address, { name, hierarchical }, path, problems) {
  const shaped = typeof address === 'string' && /^(\/[a-z0-9_][a-z0-9_-]*)*\/\{(slug|path)\}\/$/.test(address);
  // A term's slug is its own in its taxonomy, so a hierarchical taxonomy's
  // terms may have their pages at their slugs alone too.
  if (shaped && (address.endsWith('/{slug}/') || hierarchical)) {
    if (!address.startsWith(RESERVED_PREFIX)) return true;
    problems.push(`${path}: ${address} lies below ${RESERVED_PREFIX}, where the site's services answer; give the taxonomy another address`);
    return false;
  }
  if (shaped) {
    problems.push(`${path}: ${name} is not hierarchical, so its address ends in /{slug}/, not /{path}/, such as "/category/{slug}/"`);
  } else {
    problems.push(`${path}: must be a path from the site's root that ends in ${hierarchical ? '/{slug}/ or /{path}/' : '/{slug}/'}, such as "/category/{slug}/", in lowercase letters, digits, hyphens and underscores`);
  }
  return false;
}

// An address of a shape taken by a type or a taxonomy (`owner`) in a language (null for a
// site with one), told once for each pair that share one: as the other's address where the two
// are one, and else as one that gives every address the other's gives.
function claim(address, shape, locale, owner, path, { languages, taken, told }, problems, example) {
  const key = `${locale}\n${shape}`;
  const other = taken.get(key);
  const where = languages.length > 1 ? ` in ${locale}` : '';
  if (other === undefined) {
    taken.set(key, { owner, address });
  } else if (!told.has(`${owner}\n${other.owner}`)) {
    told.add(`${owner}\n${other.owner}`);
    problems.push(other.address === address
      ? `${path}: ${address} is also the address of ${other.owner}${where}`
      : `${path}: ${address} gives every address that ${other.address}, the address of ${other.owner}, gives${where}; give one of them a step of its own, such as ${example}`);
  }
}

function collectionOf(collection, path, collections, problems) {
  if (typeof collection !== 'string' || !/^[a-z][a-z0-9-]*$/.test(collection)) {
    problems.push(`${path}: must be lowercase letters, digits and hyphens, starting with a letter`);
    return collection;
  }
  if (collection === MEDIA_FOLDER) {
    problems.push(`${path}: ${MEDIA_FOLDER} is where the masters go; give the collection another name`);
    return collection;
  }
  if (isComingFolder(collection)) {
    problems.push(`${path}: a folder whose name ends in ${COMING_SUFFIX} is where a type's coming versions are kept; give the collection another name`);
    return collection;
  }
  if (Object.hasOwn(siteCollections, collection)) problems.push(`${path}: ${collection} is the collection of ${siteCollections[collection]}`);
  else if (collections.has(collection)) problems.push(`${path}: ${collection} is also the collection of ${collections.get(collection)}`);
  else collections.set(collection, path.replace(/\.collection$/, ''));
  return collection;
}

// The entries of an object of named declarations, such as the types.
function entries(value, path, problems, required) {
  if (value === undefined && !required) return [];
  if (!isObject(value) || (required && Object.keys(value).length === 0)) {
    problems.push(`${path}: must be an object${required ? ' that declares at least one' : ''}`);
    return [];
  }
  return Object.entries(value);
}

function onlyKeys(object, allowed, path, problems, whole = 'the site description') {
  checkedKeys(object, allowed, path, problems, whole);
}

// A key that is true or false, `fallback` where it is left out.
function flag(value, path, problems, fallback = false) {
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') problems.push(`${path}: must be true or false`);
  return value === true;
}
