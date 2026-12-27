// The content collections of a site, made from its site description: one per
// post type, read from the Markdown files the intake writes into
// content/<collection>/, one per taxonomy, read from its terms' JSON files,
// on a site in several languages each from its language's folder,
// content/<collection>/<tag>/,
// `menus`, one entry per menu from content/menus/<menu>.json,
// `settings`, whose one entry, `site`, is the site settings from
// content/settings.json: the site's identity, its title, logo, logo
// for a dark background and icon, its own settings, and each of Konzilo's own settings
// groups that applies to the site under its name. On a site in
// several languages, `menus` has an entry `<tag>/<menu>` per
// language and menu, from content/menus/<tag>/<menu>.json, and `settings`
// an entry per language by its tag, from content/settings/<tag>.json; the
// site template reads those of the page's language (site-settings.js).
// `consent`, whose one entry, `registry`, is the service registry from
// content/consent.json; and `notFound`, whose entry `page` is the
// 404 page an Admin chose, its title and body, from content/not-found.md,
// and which is empty where none serves; on a site in several
// languages, its translation in each other language is an entry by the
// language's tag, from content/not-found/<tag>.md. A site whose types name
// documents has `documents`, an entry per published document by its slug,
// its facts from content/documents/<slug>.json, which documentOf() reads
// (documents.js).
// Each schema is strict and types every value as its field or setting
// declares, so a template never meets content it does not expect.
//
// A post type's schema, a taxonomy's and the settings' is a function, as Astro takes it
// when a schema needs its image() helper: an image's address, next to the
// content file in content/media/, becomes an image Astro's <Image> and
// <Picture> take.
//
// A preview build (preview.js) reads the preview's own content files instead,
// from the folder KONZILO_CONTENT names.

import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { defineCollection } from 'astro/content/config';
import { createReference } from 'astro/content/runtime';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { canonicalAddress } from '../format/addresses.js';
import { DOCUMENT_HASH, DOCUMENT_TYPES, DOCUMENTS_COLLECTION, DOCUMENTS_FOLDER, documentOfAddress, namesDocuments } from '../format/documents.js';
import { POST } from '../format/field-kinds.js';
import { ORIGINAL_ADDRESS } from '../format/feed-post.js';
import { VIDEO_FACTS } from '../format/embeds.js';
import { CATEGORIES, CONSENT_FILE, CONSENT_GROUP, HOST_KINDS, LIFETIME, SAFEGUARDS, SERVICE_TEXTS, STORAGE_KINDS } from '../format/consent.js';
import { NOT_FOUND, NOT_FOUND_FILE, NOT_FOUND_FOLDER } from '../format/not-found.js';
import { isSource, OTHER_ANSWERS } from '../format/redirects.js';
import { START_PAGE, startEntryId, startFileAt, startPattern } from '../format/start-page.js';
import { dayOfField, UTC } from '../format/time-zone.js';
import { isSiteTitle, TYPES } from '../settings-groups.js';
import { declaredNames, DEPARTURES, IMAGE, INSERT, MOMENT, PRIVACY_SIGNALS, OLD_ADDRESSES, OTHER_ADDRESSES, readSiteDescription, SCHEMA_TYPES, SITE_DESCRIPTION_FILE, siteDescription, TRANSLATION_KEY } from '../site-description.js';
import { contentFolder, SETTINGS_ENTRY } from './languages.js';

// The same function as `reference` from astro:content, which only Astro's own
// modules can import.
const reference = createReference();

// `site`: the site description as declared; by default the site's own,
// site-description.json at the root of the site repository. `groups`:
// Konzilo's own settings groups, as settingsGroups() reads them; by default
// the core's own.
export function collections(site, { groups } = {}) {
  const read = site === undefined
    ? readSiteDescription(resolve(SITE_DESCRIPTION_FILE), groups)
    : siteDescription(site, groups);
  const { types, taxonomies, menus, settings, groups: applied, languages, timeZone } = read;
  // What a body's directives name of the site description, its forms, which
  // the site's reader checks as it renders a body: a body is rendered
  // again when it changes.
  const forms = declaredNames(read);
  // On a site in several languages, each language's posts, terms, menus and
  // settings are in a folder or a file of its own.
  const tags = languages.length > 1 ? languages.map((language) => language.tag) : null;
  const inFolders = (pattern) => (tags === null ? pattern : `${alternatives(tags)}/${pattern}`);
  return Object.fromEntries([
    ...Object.values(types).map((type) => [
      type.collection,
      defineCollection({ loader: loader(postFiles(type, inFolders(type.hierarchical ? '**/*.md' : '*.md'), tags), { type, tags, forms, timeZone }), schema: ({ image }) => z.strictObject(postSchema(type, image, timeZone)) }),
    ]),
    ...Object.values(taxonomies).map((taxonomy) => [
      taxonomy.collection,
      defineCollection({ loader: loader(files(taxonomy, inFolders('*.json')), { taxonomy, tags }), schema: termSchema(taxonomy) }),
    ]),
    ...(Object.keys(menus).length === 0 ? [] : [[
      'menus',
      defineCollection({
        loader: loader({ pattern: menuFiles(menus, tags), base: `${contentFolder()}/menus`, generateId: ({ entry }) => entry.replace(/\.json$/, '') }, { menus, tags }),
        schema: z.strictObject({ items: z.array(menuEntry) }),
      }),
    ]]),
    // Every site has an identity, so every site has the settings. The 404
    // page's group is the collection notFound instead, and the start page's
    // the chosen post's entry in its type's collection.
    ['settings', defineCollection({
      loader: loader(tags === null
        ? { pattern: 'settings.json', base: contentFolder(), generateId: () => SETTINGS_ENTRY }
        : { pattern: `${alternatives(tags)}.json`, base: `${contentFolder()}/settings`, generateId: ({ entry }) => entry.replace(/\.json$/, '') }, { settings, groups: applied, tags, timeZone }),
      schema: ({ image }) => z.strictObject({
        ...identitySchema(image),
        ...settingsSchema(settings, image, types, timeZone),
        ...Object.fromEntries(applied.filter((group) => group.name !== NOT_FOUND && group.name !== START_PAGE).map((group) => [group.name, groupSchema(group, image, timeZone)])),
      }),
    })],
    // Every site has a 404 page, the template's own where none is chosen,
    // and on a site in several languages each language its own.
    [NOT_FOUND, defineCollection({
      loader: loader(tags === null
        ? { pattern: NOT_FOUND_FILE, base: contentFolder(), generateId: () => 'page' }
        : { pattern: [NOT_FOUND_FILE, `${NOT_FOUND_FOLDER}/${alternatives(tags)}.md`], base: contentFolder(), generateId: ({ entry }) => (entry === NOT_FOUND_FILE ? 'page' : entry.slice(NOT_FOUND_FOLDER.length + 1, -'.md'.length)) }, { notFound: NOT_FOUND_FILE, tags, forms }),
      schema: z.strictObject({ title: z.string() }),
    })],
    // A site whose types name documents has their facts, one entry per document by its slug, from
    // content/documents/<slug>.json, which documentOf() reads (documents.js).
    ...(!namesDocuments(types) ? [] : [[
      DOCUMENTS_COLLECTION,
      defineCollection({
        loader: loader({ pattern: `${DOCUMENTS_FOLDER}/*.json`, base: contentFolder(), generateId: ({ entry }) => entry.slice(DOCUMENTS_FOLDER.length + 1, -'.json'.length) }, { documents: DOCUMENTS_FOLDER }),
        schema: ({ image }) => factsSchema(image),
      }),
    ]]),
    ...(!applied.some((group) => group.name === CONSENT_GROUP) ? [] : [[
      'consent',
      defineCollection({
        loader: loader({ pattern: CONSENT_FILE, base: contentFolder(), generateId: () => 'registry' }, { consent: CONSENT_GROUP }),
        schema: registrySchema,
      }),
    ]]),
  ]);
}

// A document's facts file (factsText() and readFacts() of format/documents.js): its title, a
// text, or by locale on a site in several languages, its type, its size in bytes, its pages, its
// hash, and its cover, a master with its alt text, which Astro's <Image> takes, or null.
const factsSchema = (image) => z.strictObject({
  title: z.union([z.string().min(1), z.record(z.string(), z.string().min(1))]),
  type: z.enum(DOCUMENT_TYPES),
  size: z.number().int().nonnegative(),
  pages: z.number().int().positive().nullable(),
  hash: z.string().regex(DOCUMENT_HASH),
  cover: z.strictObject({ src: image(), alt: z.string() }).nullable(),
});

// The service registry (format/consent.js): the revision and the day it
// last changed, the categories with their services, each service's facts in
// the site's language, the departures and the consent texts.
const text = z.string().min(1);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).transform((value) => new Date(`${value}T00:00:00Z`));
const country = z.string().regex(/^[A-Z]{2}$/);
const catalogueText = z.strictObject({ text, values: z.record(z.string(), z.string()).optional() });
const registrySchema = z.strictObject({
  revision: z.string().regex(/^[0-9a-f]{16}$/),
  revised: day,
  categories: z.array(z.strictObject({ id: z.enum(CATEGORIES), name: text, description: text, services: z.array(z.string()).min(1) })),
  services: z.array(z.strictObject({
    id: z.string(),
    name: text,
    category: z.enum(CATEGORIES),
    provider: z.strictObject({ name: text, country, privacyPolicy: z.url({ protocol: /^https$/ }) }).nullable(),
    purpose: text,
    storage: z.array(z.strictObject({ name: text, kind: z.enum(STORAGE_KINDS), lifetime: z.string().regex(LIFETIME), party: z.enum(['first', 'third']), domain: text.nullable() })),
    hosts: z.strictObject(Object.fromEntries(HOST_KINDS.map((kind) => [kind, z.array(z.string())]))),
    transfers: z.array(z.strictObject({ country: country.nullable(), safeguards: z.array(z.enum(SAFEGUARDS)) })),
    necessity: text.nullable(),
  })),
  departures: z.array(z.strictObject({ departure: z.enum(Object.keys(DEPARTURES)), service: z.string().optional(), reason: text, privacySignals: z.enum(PRIVACY_SIGNALS).optional() })),
  texts: z.strictObject({
    // The banner's text only where an Admin has written one; else the
    // markup writes it from the services' facts.
    banner: z.strictObject({ title: text, text: text.optional(), accept: text, reject: text, customise: text }),
    dialog: z.strictObject({ title: text, introduction: text, accept: text, reject: text, save: text, close: text }),
    footer: z.strictObject({ change: text, withdraw: text }),
    notice: z.strictObject({ withdrawn: text }),
    placeholder: z.strictObject({ question: text, button: text }),
    // A registry written before the right to object has none of its
    // texts; the markup then takes the core's defaults.
    objection: z.strictObject({ text, objected: text, title: text, appeal: text, confirm: text, cancel: text }).optional(),
  }),
  // The facts of the core's own services that are texts of the
  // catalogues, by service and fact, which a page reads in its language; a
  // registry an older core wrote has none.
  serviceTexts: z.record(z.string(), z.strictObject(Object.fromEntries(SERVICE_TEXTS.map((fact) => [fact, catalogueText.optional()])))).optional(),
});

// A term: its name, its description when it has one, its image, as a post's
// featured image is, where its taxonomy offers one and it has one, in a
// hierarchical taxonomy its parent, a term of the same collection, and, on a
// site in several languages, the translation key that ties its files in the
// languages, as a post's ties its translations. `image` is Astro's helper for
// an image's address.
function termSchema({ collection, hierarchical, image: offered }) {
  return ({ image }) => z.strictObject({
    name: z.string(),
    description: z.string().min(1).optional(),
    ...(offered ? { image: postImage(image).optional() } : {}),
    ...(hierarchical ? { parent: reference(collection).optional() } : {}),
    [TRANSLATION_KEY]: z.string().regex(/^[0-9a-f]{16}$/).optional(),
  });
}

// The files of a type's or a taxonomy's collection, each entry's id its file
// name: the intake names a post's file by its slug and a term's by its
// slug, and a post of a hierarchical type's by its path, in folders, so its
// id is the path, `about-us/team`. On a site in several
// languages each file is in its language's folder, so its id begins with
// the language's tag, `sv-SE/om-oss`.
function files(declared, pattern) {
  return { pattern, base: `${contentFolder()}/${declared.collection}`, generateId: ({ entry }) => entry.replace(/\.(md|json)$/, '') };
}

// The content folder the collections read (languages.js).
export { contentFolder };

// The frontmatter of a post: its title, then each declared field, the key of
// its translation set on a site in several languages when it has a
// translation, and in a type with an address the post's old
// addresses, any addresses on the site it was live at, and its other
// addresses, each with its answer, a redirect's status or `show`,
// when it has any. `image` is
// Astro's helper for an image's address, and `timeZone` the site's, which a field of type `date`
// keeps its day in.
function postSchema(type, image, timeZone) {
  const old = z.array(z.string().refine(isSource, 'not an address on the site')).optional();
  const other = z.array(z.strictObject({
    address: z.string().refine(isSource, 'not an address on the site'),
    answer: z.union(OTHER_ANSWERS.map((answer) => z.literal(answer))),
  })).optional();
  return Object.fromEntries([
    ['title', z.string()],
    ...type.fields.map((field) => [field.name, fieldSchema(field, image, timeZone)]),
    [TRANSLATION_KEY, z.string().regex(/^[0-9a-f]{16}$/).optional()],
    // The address of the original its text was first published at, as a post made from a feed has
    // its item's link (ADR 0079).
    [ORIGINAL_ADDRESS, z.string().refine((address) => canonicalAddress(address) !== null, 'not a whole web address').optional()],
    // What its videos' services said of them, which the intake writes (ADR 0090).
    [VIDEO_FACTS, z.array(z.strictObject({
      address: z.url({ protocol: /^https$/ }),
      name: z.string().min(1),
      thumbnailUrl: z.url({ protocol: /^https$/ }),
      uploadDate: z.string().regex(/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}Z)?$/),
      duration: z.string().regex(/^PT(?:\d+H)?(?:\d+M)?(?:\d+S)?$/).optional(),
      description: z.string().optional(),
    })).optional()],
    ...(type.address === null ? [] : [[OLD_ADDRESSES, old], [OTHER_ADDRESSES, other]]),
    // The start page an Admin chose keeps its own slug in its file, and its parent's path, which
    // its file's name at the content folder's root does not hold (start-page.js).
    ...(type.address === null ? [] : [['slug', z.string().optional()], ...(type.hierarchical ? [['parent', z.string().optional()]] : [])]),
  ]);
}

// An image's focal point (focal-point.js): two fractions, of its width from the left and of its
// height from the top.
const focalPoint = () => z.strictObject({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });

// A post's image: its master, its alt text and its focal point, where it has one.
const postImage = (image) => z.strictObject({ src: image(), alt: z.string().min(1), focalPoint: focalPoint().optional() });

function fieldSchema(field, image, timeZone) {
  switch (field.kind) {
    case 'date':
    case 'modified':
      return z.date();
    case 'excerpt':
    case 'breadcrumb':
    case 'eyebrow':
    case 'headline':
    case 'subheadline':
    case 'standfirst':
      return optional(z.string(), field);
    case 'image':
      return optional(postImage(image), field);
    case 'teaser':
      return z.strictObject({
        image: postImage(image).optional(),
        headline: z.string().min(1).optional(),
        text: z.string().min(1).optional(),
      }).optional();
    case 'seo':
      return seoSchema(image);
    case 'terms':
      return field.most === null ? z.array(reference(field.taxonomy.collection)).min(field.required ? 1 : 0) : z.array(reference(field.taxonomy.collection)).min(field.required ? 1 : 0).max(field.most);
    case 'meta':
      return field.type === 'boolean' ? z.boolean() : optional(metaSchema(field, timeZone), field);
    case 'document':
      return optional(documentSchema(field), field);
    case POST:
      // A choice that has lost its page is left out with a warning, a required field's among them,
      // so the field may be empty whatever it declares (ADR 0088).
      return postChoiceSchema(field).optional();
    default:
      throw new Error(`no schema for a field of the kind ${field.kind}`);
  }
}

// The search and sharing fields: only what the post sets, its sharing image
// an image as the featured image's is, always with its alt text, and its focal
// point where it has one.
function seoSchema(image) {
  const text = z.string().min(1).optional();
  return z.strictObject({
    title: text,
    description: text,
    canonical: z.string().refine((address) => canonicalAddress(address) === address, { message: 'a canonical address is a whole http:// or https:// address, as a browser sends it' }).optional(),
    socialTitle: text,
    socialDescription: text,
    socialImage: image().optional(),
    socialImageAlt: text,
    socialImageFocalPoint: focalPoint().optional(),
    schema: z.enum(SCHEMA_TYPES).optional(),
    noindex: z.literal(true).optional(),
    nofollow: z.literal(true).optional(),
  }).refine(
    (seo) => (seo.socialImage === undefined) === (seo.socialImageAlt === undefined),
    { message: 'a sharing image comes with its alt text, and alt text with its image' },
  ).optional();
}

// A field that names documents: each one's address, a list, or one where it takes one at most.
function documentSchema({ most }) {
  const address = z.string().refine((given) => documentOfAddress(given) !== null && given.startsWith('/'), { message: 'a document\'s address is /documents/<slug>.<type>, its type pdf, jpeg, png or webp' });
  if (most === 1) return address;
  const list = z.array(address).min(1);
  return most === null ? list : list.max(most);
}

// A field that chooses posts: each choice's title, its address where its type has one, and its
// content file, which a template reads its entry by (chosen-posts.js), one where it takes one at
// most, else a list.
function postChoiceSchema({ most }) {
  const choice = z.strictObject({ title: z.string(), url: z.string().refine(isSource, 'not an address on the site').optional(), file: z.string().regex(/\.md$/) });
  if (most === 1) return choice;
  const list = z.array(choice).min(1);
  return most === null ? list : list.max(most);
}

function metaSchema({ type, options, min }, timeZone) {
  const least = (schema) => (min === undefined ? schema : schema.min(min));
  switch (type) {
    case 'string':
      return options ? z.enum(options) : z.string();
    case 'number':
      return least(z.number());
    case 'integer':
      return least(z.number().int());
    case 'date':
      return z.date().transform((date) => dayOfField(date, timeZone));
    // A moment, which the content file holds in UTC, as it holds the post's own date.
    case MOMENT:
      return z.date();
    default:
      throw new Error(`no schema for a field of the type ${type}`);
  }
}

// The files of the declared menus alone, in each language's folder on a
// site in several, `tags` the languages' tags, or null; a menu no longer
// declared keeps its file, which the site no longer reads.
function menuFiles(menus, tags) {
  const files = `${alternatives(Object.keys(menus))}.json`;
  return tags === null ? files : `${alternatives(tags)}/${files}`;
}

// One name, or a glob's alternatives of several.
function alternatives(names) {
  return names.length === 1 ? names[0] : `{${names.join(',')}}`;
}

// A menu's entry: its label, its address unless it only holds others, its
// line of description where it has one, and the entries under it, a list in
// every entry.
const menuEntry = z.strictObject({
  title: z.string(),
  post: z.string().optional(),
  url: z.string().optional(),
  description: z.string().optional(),
  get items() {
    return z.array(menuEntry).default([]);
  },
});

// The site's identity, each part only when it is set: its title,
// its logo, an image with its alt text when the attachment has one, its logo
// for a dark background, an image, and its icon, an image. `image` is Astro's helper for an image's address, next to
// settings.json in content/media/.
function identitySchema(image) {
  return {
    title: z.string().min(1).optional(),
    logo: z.strictObject({ src: image(), alt: z.string().min(1).optional() }).optional(),
    logoDark: z.strictObject({ src: image() }).optional(),
    icon: z.strictObject({ src: image() }).optional(),
  };
}

// Settings by name, each as JSON holds it; `image` is Astro's helper for an
// image's address, `types` the site's post types, whose collections an
// insert setting's entries are in, and `timeZone` the site's, which a day keeps its day in.
function settingsSchema(settings, image, types = {}, timeZone = UTC) {
  return Object.fromEntries(settings.map((setting) => [setting.name, settingSchema(setting, image, types, timeZone)]));
}

// A group of Konzilo's own: its settings, each always there when it has a
// default but the site's title, which a site may lack, each of its named parts under its name, a
// group repeated for each form each form's settings by the form's name, and its per-type part as
// `types`, each post type's settings by the type's name.
function groupSchema(group, image, timeZone) {
  const settings = (declared) => settingsSchema(declared
    .map((setting) => (setting.default === undefined || isSiteTitle(setting.default) ? setting : { ...setting, required: true })), image, {}, timeZone);
  return z.strictObject({
    ...settings(group.settings),
    ...Object.fromEntries(group.parts.map((part) => [part.name, z.strictObject(settings(part.settings))])),
    ...Object.fromEntries((group.each ?? []).map((item) => [item.name, z.strictObject(settings(item.settings))])),
    ...(group.types === null ? {} : {
      [TYPES]: z.strictObject(Object.fromEntries(group.types.map((part) => [part.type, z.strictObject(settings(part.settings))]))),
    }),
  });
}

// A chosen post, as a menu entry for a post: its title and its current
// address. The intake leaves it out while the post has no page.
const chosenPost = z.strictObject({ title: z.string(), url: z.string() });

// A chosen insert, its title and its content file, which a template gets as
// its title and a reference to its entry in its type's collection,
// `{ title, collection, id }`, which Astro's getEntry() takes as it is
// (siteInsert() in site-settings.js). The intake leaves it out while the post
// is not published. A file outside the collection, as a settings.json the
// intake refused to replace keeps after the setting's type changed, is left
// out too, with a warning, so the site is still built.
function chosenInsert(name, collection) {
  const within = `${collection}/`;
  return z.strictObject({ title: z.string(), file: z.string() })
    .transform(({ title, file }) => {
      if (file.startsWith(within) && file.endsWith('.md')) return { title, collection, id: file.slice(within.length, -'.md'.length) };
      console.warn(`Konzilo: the setting ${name} chooses "${title}" in ${file}, which is not a post of ${collection}, so it is left out until the settings are published again`);
      return undefined;
    });
}

// A setting as JSON holds it: a day as its text, `YYYY-MM-DD`, which a
// template gets as a date on that day in UTC and in the site's time zone, as a field's
// (format/time-zone.js); a chosen post as
// its title and address; a chosen insert as its title and a reference to its
// entry; a chosen image as an image, as the logo is, with its alt text when
// the attachment has one.
function settingSchema(setting, image, types, timeZone) {
  if (setting.type === 'boolean') return z.boolean();
  if (setting.type === POST) return chosenPost.optional();
  if (setting.type === INSERT) return chosenInsert(setting.name, types[setting.postType].collection).optional();
  if (setting.type === IMAGE) return optional(z.strictObject({ src: image(), alt: z.string().min(1).optional() }), setting);
  const schema = setting.type === 'date'
    ? z.string().regex(/^\d{4}-\d{2}-\d{2}$/).transform((day) => dayOfField(day, timeZone))
    : metaSchema(setting, timeZone);
  return optional(schema, setting);
}

// A field without a value is left out of the file, unless it is required.
function optional(schema, { required }) {
  return required ? schema : schema.optional();
}

// The files of a post type's collection, as files() finds them, and the start
// page an Admin chose where it is a post of the type: on a site in one language
// (`tags` null) its file at the content folder's root, `start.<type>.md`, whose
// entry's id is START_ENTRY, and on a site in several, `tags` the languages'
// tags, each language's in the folder `start`, `start/<tag>.<type>.md`, whose
// entry's id is `<tag>/`, ids no slug or path is, at the start page's address
// in its language (languages.js).
function postFiles(type, pattern, tags) {
  const within = `${type.collection}/`;
  const start = startPattern(type, tags);
  // The site as startFileAt() reads it, the type alone in its languages.
  const site = { types: { [type.name]: type }, languages: (tags ?? []).map((tag) => ({ tag })) };
  return {
    pattern: [`${within}${pattern}`, start],
    base: contentFolder(),
    generateId: ({ entry }) => {
      const found = startFileAt(entry, site);
      return found ? startEntryId(found.tag) : entry.slice(within.length).replace(/\.md$/, '');
    },
  };
}

// The files of a collection, as `glob` finds them. Astro keeps what it has
// read between runs and reads again only the files that change, so when the
// description of the collection changes, it forgets what it read. A post
// type's and the settings' description has the site's time zone, which
// a field of type `date` is stored as a Date by (dayOfField()), so a changed
// zone reads every post and the settings again (ADR 0083).
function loader(found, declared) {
  const files = glob(found);
  const described = createHash('sha256').update(JSON.stringify(declared)).digest('hex');
  return {
    name: 'konzilo-content-files',
    load: async (context) => {
      if (context.meta.get('site-description') !== described) {
        context.store.clear();
        context.meta.set('site-description', described);
      }
      return files.load(context);
    },
  };
}
