// Published content as source files, as an editor's saves would leave them: a post or a
// term under its collection's folder, named by an ID, with references by ID (ADR 0026), an
// image by its place in the media folder, and only the settings that differ from a
// default. The published demo content is the fiction's one record, and this reads it, so
// that the two cannot tell different stories, and a local copy's Forgejo starts with it.
// A post dated after the moment it is read is scheduled for its date, and one whose
// frontmatter says `status: draft` is a draft, whatever its date (ADR 0025).
// A document, `documents/<slug>.<type>` with its facts, is what an editor's upload leaves: an entry
// of the document library, its original and its cover, named by the entry's ID wherever a post
// names it (ADR 0025).
// A coming version of a post (ADR 0098), a file in the folder beside its post's collection that
// names the post by its path, is a coming version's source file, which names the post by its ID.
// An ID comes from the file's place, so that seeding twice gives the same files.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { inCatalogue } from './catalogues.js';
import { isObject } from './checks.js';
import { isDraft, isScheduled, readPost } from './demo-content.js';
import { fittedTo } from './demo-content-fit.js';
import { addressTemplate, contentValues, publicAddress, publishedTermPath } from './format/addresses.js';
import { pageTypeOf } from './format/built-in-types.js';
import { comingFolder, DATE_BY_MOMENT, VERSION_MOMENT, VERSION_OF } from './format/coming-version.js';
import { DOCUMENT, DOCUMENT_LIBRARY_FOLDER, DOCUMENTS_FOLDER, documentAddress, documentOfAddress, factsFile } from './format/documents.js';
import { POST } from './format/field-kinds.js';
import { DRAFT, PUBLISHED, SCHEDULED } from './format/post-status.js';
import { VIDEO_FACTS } from './format/embeds.js';
import { hashDigits, IMAGE_LIBRARY_FOLDER, stemOf } from './format/masters.js';
import { NOT_FOUND_FILE, NOT_FOUND_FOLDER } from './format/not-found.js';
import { joined, PUBLISHED_WITH, PUBLISHING_SETS_FILE, setsFile } from './format/publishing-sets.js';
import { START_ENTRY, START_PAGE, startAddressIn, startEntryId, startFile } from './format/start-page.js';
import { isSiteTitle } from './settings-groups.js';
import { SEO_PARTS, TRANSLATION_KEY } from './site-description.js';

// Twelve hexadecimal digits, the shape of Sveltia's {{uuid_short}}.
export const idOf = (collection, place) => createHash('sha256').update(`${collection}/${place}`).digest('hex').slice(0, 12);

const walk = (folder) => readdirSync(folder).flatMap((name) => {
  if (name.startsWith('.')) return [];
  const path = join(folder, name);
  return statSync(path).isDirectory() ? walk(path) : [path];
});

const scalar = (value) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value) ? value : JSON.stringify(value));

const writePost = (fields, body) => `---\n${Object.entries(fields).map(([key, value]) => `${key}: ${scalar(value)}`).join('\n')}\n---\n${body}`;

const toMedia = (image) => {
  if (!image || typeof image !== 'object') return image;
  return { ...image, src: `/media/${image.src.split('/').at(-1)}` };
};

const mediaPath = (src) => `/media/${src.split('/').at(-1)}`;

// A term's published file among `published`, by its collection and its name there, which a post's
// address, and a term's path, take the term's slug from; null where there is none.
const termsIn = (published) => (collection, name) => {
  const found = published.find(({ path }) => path === `${collection}/${name}.json`);
  return found ? JSON.parse(found.content) : null;
};

// The demo content's documents, each `documents/<slug>.<type>` with its facts file,
// `documents/<slug>.json`, beside it, naming the same type, as an editor's upload leaves one in the
// source (ADR 0025): { address, id, original, content, entry }, its address in the content folder,
// which a post names it by; the ID of its entry in the document library, from its slug; its
// original's path, named as an upload names it, `<stem>-<ten hex digits of its SHA-256>.<type>`,
// and its bytes; and the entry, with its title, its slug, its original, and the page count and the
// cover its facts give, the cover's master an original in `media/`, as a cover the editor uploads
// is. A file without facts of its type beside it is none.
function documentsOf(published) {
  return published.flatMap(({ path, content }) => {
    const named = documentOfAddress(path);
    const facts = named ? published.find((file) => file.path === factsFile(named.slug)) : undefined;
    if (!facts) return [];
    const { title, type, pages, cover } = JSON.parse(facts.content);
    if (type !== named.type) return [];
    const { slug } = named;
    const original = `${DOCUMENTS_FOLDER}/${stemOf(named.name)}-${hashDigits(createHash('sha256').update(content).digest('hex'))}.${type}`;
    const entry = {
      title,
      slug,
      file: `/${original}`,
      ...(pages === null || pages === undefined ? {} : { pages }),
      ...(isObject(cover) ? { cover: { src: mediaPath(cover.src), alt: cover.alt ?? '' } } : {}),
    };
    return [{ address: documentAddress(slug, type), id: idOf(DOCUMENT_LIBRARY_FOLDER, slug), original, content, entry }];
  });
}

// A post's place on a site: { path, type, tag, language, place, fields, body, id, address,
// status, start }, its path in the published content, its `status` a draft where it says so,
// else scheduled where it is dated after `now`, else published. The start page an Admin
// chose, at the content folder's root, or its translation in each language in the folder
// `start` on a site in several, `start` true, has no address of its own, and its place
// is the one its file holds, its `slug` after its `parent`'s path, so that its ID is the one
// its children's parent has, and it has its own address again once it is no longer chosen; a
// file that holds none gives it no place, and an ID no other post's can be.
function postsOf(description, published, now) {
  const statusOf = (fields) => (isDraft(fields) ? DRAFT : isScheduled(fields, now) ? SCHEDULED : PUBLISHED);
  const several = description.languages.length > 1;
  const posts = [];
  const termIn = termsIn(published);
  for (const type of Object.values(description.types)) {
    // On a site in several languages, the chosen post's translation in each language.
    for (const language of type.address === null ? [] : several ? description.languages : [description.languages[0] ?? null]) {
      const tag = several ? language.tag : null;
      const start = published.find(({ path }) => path === startFile(type, tag));
      if (!start) continue;
      const { fields: { slug, parent, ...fields }, body } = readPost(start.content);
      const place = typeof slug === 'string' && slug !== '' ? [parent, slug].filter((part) => typeof part === 'string' && part !== '').join('/') : null;
      const id = several ? translatedId(type.collection, tag, place ?? startEntryId(tag), fields) : idOf(type.collection, place ?? START_ENTRY);
      // On a site in several languages a menu entry or a link that leads to its language's start
      // page leads to it, as the intake wrote it.
      posts.push({ path: start.path, type, tag, language, place, fields, body, id, address: several ? startAddressIn(language, description.languages) : null, start: true, status: statusOf(fields) });
    }
    for (const { path, content } of published) {
      if (!path.startsWith(`${type.collection}/`) || !path.endsWith('.md')) continue;
      const within = path.slice(type.collection.length + 1, -'.md'.length);
      const tag = several ? within.split('/')[0] : null;
      const language = several ? description.languages.find((one) => one.tag === tag) : description.languages[0] ?? null;
      const place = several ? within.slice(tag.length + 1) : within;
      const { fields, body } = readPost(content);
      const address = type.address === null ? null : publicAddress(type, contentValues(type, place, fields, termIn, description.timeZone), language);
      posts.push({ path, type, tag, language, place, fields, body, id: several ? translatedId(type.collection, tag, place, fields) : idOf(type.collection, place), address, status: statusOf(fields) });
    }
  }
  return posts;
}

// A post's ID on a site in several languages, which its translations share, as an editor's save
// of a post in several languages leaves one file in each language's folder under one ID: from the
// translation key its content file holds, else from its language and its place, so that two posts
// that are no translations of each other never share one, whatever their slugs.
function translatedId(collection, tag, place, fields) {
  const key = fields[TRANSLATION_KEY];
  return idOf(collection, typeof key === 'string' && key !== '' ? key : `${tag}/${place}`);
}

// What demo content says that the seed cannot make a source of, which stops it: the message names
// the file and what is wrong with it.
export class DemoContentError extends Error {
  constructor(path, problem) {
    super(`${path}: ${problem}`);
    this.name = 'DemoContentError';
  }
}

// A span of time as ISO 8601 writes one, in whole weeks, days, hours and minutes, each of a fixed
// length: its milliseconds, or null where `text` is none.
function spanOf(text) {
  const parts = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(text);
  if (!parts || parts.slice(1).every((part) => part === undefined) || text.endsWith('T')) return null;
  const [weeks, days, hours, minutes] = parts.slice(1).map((part) => Number(part ?? 0));
  return (((weeks * 7 + days) * 24 + hours) * 60 + minutes) * 60_000;
}

// A moment without its milliseconds, as an editor's save writes one.
const momentText = (moment) => moment.toISOString().replace(/\.\d{3}Z$/, 'Z');

// The moment a coming version of demo content goes out, as its source file holds it: the moment its
// file gives, as written, or, where it gives a span of time, such as `P30D`, that long after the
// minute the demo content is read in, so that it lies ahead whenever a copy is seeded.
function momentOf(path, given, now) {
  if (given instanceof Date && !Number.isNaN(given.getTime())) return momentText(given);
  const span = typeof given === 'string' ? spanOf(given) : null;
  if (span !== null) return momentText(new Date(Math.floor(now.getTime() / 60_000) * 60_000 + span));
  if (typeof given === 'string' && /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(given) && !Number.isNaN(Date.parse(given))) return given;
  throw new DemoContentError(path, `${VERSION_MOMENT} is ${JSON.stringify(given)}, which is neither a moment, such as 2027-03-01T07:00:00Z, nor a span of time from the moment a copy is seeded, such as P30D`);
}

// The coming versions demo content holds (ADR 0025, ADR 0098), each a file below the folder beside
// its post's collection, on a site in several languages below its language's folder there, which
// names its post under `versionOf` by the post's path in the demo content: as a post is, { path,
// type, tag, place, fields, body, id, status }, with `of`, its post. Its place is its post's, so
// that it holds the post's slug and parent, and the post keeps its address. Its status is a draft
// where it says so, else scheduled for the moment it gives. Its ID is made from its post's ID and
// its own place in its folder, so that it is the same at every seeding and no post's, and the files
// of one coming version in several languages, which share a place, share it as their posts share
// theirs. One that names no post of the demo content, a post of another type or language, or a
// post that is not seeded published, and one that is neither a draft nor given a moment, stops the
// seed.
function versionsOf(description, published, posts, now) {
  const several = description.languages.length > 1;
  const byPath = new Map(posts.map((post) => [post.path, post]));
  const versions = [];
  for (const type of Object.values(description.types)) {
    const folder = comingFolder(type.collection);
    for (const { path, content } of published) {
      if (!path.startsWith(`${folder}/`) || !path.endsWith('.md')) continue;
      const within = path.slice(folder.length + 1, -'.md'.length);
      const tag = several ? within.split('/')[0] : null;
      const place = several ? within.slice(tag.length + 1) : within;
      const { fields: { [VERSION_OF]: named, [VERSION_MOMENT]: given, ...fields }, body } = readPost(content);
      if (typeof named !== 'string' || named === '') throw new DemoContentError(path, `a coming version names the post it is of under ${VERSION_OF}, by the post's path in the demo content, such as ${type.collection}/${several ? `${tag}/` : ''}contact.md`);
      const of = byPath.get(named);
      if (!of) throw new DemoContentError(path, `${VERSION_OF} names ${JSON.stringify(named)}, which is no post of the demo content`);
      if (of.type !== type) throw new DemoContentError(path, `${VERSION_OF} names ${named}, a post of another type, whose coming versions are in ${comingFolder(of.type.collection)}/`);
      if (of.tag !== tag) throw new DemoContentError(path, `${VERSION_OF} names ${named}, a post in another language, whose coming versions are in ${folder}/${of.tag}/`);
      if (of.status !== PUBLISHED) throw new DemoContentError(path, `${VERSION_OF} names ${named}, which is seeded as ${of.status === DRAFT ? 'a draft' : 'a scheduled post'}, and only a published post has a coming version`);
      const draft = isDraft(fields);
      if (!draft && given === undefined) throw new DemoContentError(path, `a coming version in demo content is a draft, which says status: draft, or scheduled, which gives the moment it goes out under ${VERSION_MOMENT}`);
      const moment = given === undefined ? null : momentOf(path, given, now);
      // The post keeps its date unless the version says another, or dates it by its moment.
      const dated = fields.date === undefined && fields[DATE_BY_MOMENT] !== true && of.fields.date !== undefined ? { ...fields, date: of.fields.date } : fields;
      versions.push({ path, type, tag, place: of.place, fields: dated, body, id: idOf(folder, `${of.id}/${place}`), status: draft ? DRAFT : SCHEDULED, of, moment });
    }
  }
  return versions;
}

// A body's links to an address on the site, written in Markdown and as raw HTML, each match its
// opening, the address and any fragment. They read the text alone, so a code block that shows
// such a link counts too; the demo's show none.
const MARKDOWN_LINK = /(?<!!)(\]\()(\/[^)\s#]*)(#[^)\s]*)?\)/g;
const HTML_LINK = /(<a href=")(\/[^"#]*)(#[^"]*)?"/g;

// Body links that lead to a post by its address, as references by its ID, and images by
// their place in the media folder, as the editing tool stores them.
function bodyAsSource(body, ids) {
  return body
    .replace(/(!\[[^\]\n]*\]\()(?:\.\.\/)*media\/([^)\s]+)((?: "[^"\n]*")?)\)/g, (_, open, name, title) => `${open}/media/${name}${title})`)
    .replace(MARKDOWN_LINK, (whole, open, address, fragment = '') => (ids.has(address) ? `${open}konzilo:${ids.get(address)}${fragment})` : whole))
    .replace(HTML_LINK, (whole, open, address, fragment = '') => (ids.has(address) ? `${open}konzilo:${ids.get(address)}${fragment}"` : whole));
}

// The publishing sets demo content says (ADR 0025, ADR 0084): each post's `publishedWith`, the
// others it is set to be published with, by their paths in the demo content, a key only demo content
// carries, as the lists of IDs the file of sets holds. A published post is free of every set, so a
// mark on one, and a path to one, is read as none, as a path to no post is, each said by `warn`.
function setsOf(posts, warn) {
  const byPath = new Map(posts.map((post) => [post.path, post]));
  const lists = [];
  for (const post of posts) {
    const publishedWith = post.fields[PUBLISHED_WITH];
    if (publishedWith === undefined) continue;
    if (post.status === PUBLISHED) {
      warn(`${post.path}: publishedWith is read as none, since the post is seeded published, and a published post is free of every publishing set`);
      continue;
    }
    const list = [post.id];
    for (const path of [publishedWith].flat()) {
      const other = byPath.get(path);
      if (!other) warn(`${post.path}: publishedWith names ${JSON.stringify(path)}, which is no post of the demo content, so it is left out of the publishing set`);
      else if (other.status === PUBLISHED) warn(`${post.path}: publishedWith names ${path}, which is seeded published, and so free of every publishing set, so it is left out of it`);
      else list.push(other.id);
    }
    lists.push(list);
  }
  return joined(lists);
}

// A body's links to a document, `[text](/documents/<slug>.<type>)` and its raw HTML form, as references
// by its entry's ID, `ids` by the document's address, as a link to a post is by the post's. A link
// with a fragment is left as it is, since a link to a document takes none.
function documentLinksAsSource(body, ids) {
  return body
    .replace(MARKDOWN_LINK, (whole, open, address, fragment) => (!fragment && ids.has(address) ? `${open}konzilo:${ids.get(address)})` : whole))
    .replace(HTML_LINK, (whole, open, address, fragment) => (!fragment && ids.has(address) ? `${open}konzilo:${ids.get(address)}"` : whole));
}

// A field of the type `post` as source holds it (ADR 0088): each choice, `{ title, url, file }`, by
// the ID of the post at its content file, `filed` by path, a list, or the ID alone where the content
// file holds one choice. A choice of no post the content holds keeps its file, which the intake
// refuses as no ID.
const choicesAsSource = (value, filed) => {
  const idOf = (choice) => filed.get(choice?.file)?.id ?? choice?.file;
  return Array.isArray(value) ? value.map(idOf) : idOf(value);
};

// A body's post lists as source holds them: a condition on a field of the type `post` that names a
// post by its content file, which a post of `filed`, by path, is, names it by its ID.
const POST_LIST_WHERE = /(::post-list\{[^}\n]*\bwhere=")([^"\n]*)(")/g;
const listsAsSource = (body, filed) => body.replace(POST_LIST_WHERE, (_, open, where, close) => `${open}${where.split(';').map((condition) => {
  const parts = /^([a-zA-Z][a-zA-Z0-9_]*)(!=|=)(.+\.md)$/.exec(condition);
  return parts && filed.has(parts[3]) ? `${parts[1]}${parts[2]}${filed.get(parts[3]).id}` : condition;
}).join(';')}${close}`);

// A field of the type `document` as source holds it: each address of a document by its entry's ID,
// `ids` by address, a list, or the ID alone where the content file holds one address.
const documentsAsSource = (value, ids) => (Array.isArray(value) ? value.map((address) => ids.get(address) ?? address) : ids.get(value) ?? value);

// Published content as source files. `published`: each { path, content }, as the content
// folder holds them, or demo content, with its drafts, its publishing sets and its coming versions;
// `now`, the moment after which a post's date makes it scheduled, and from whose minute a coming
// version's span of time is counted; `warn`, told each mark of a set read as none. It throws a
// DemoContentError at a coming version it can make no source file of.
export function sourceFrom(description, published, { now = new Date(), warn = () => {} } = {}) {
  const files = [];
  const several = description.languages.length > 1;
  const posts = postsOf(description, published, now);
  const documents = documentsOf(published);
  // What a post names a document by its entry's ID, by the document's address.
  const documentIds = new Map(documents.map(({ address, id }) => [address, id]));
  const documentFields = new Set(Object.values(description.types).flatMap((type) => type.fields.filter((field) => field.kind === DOCUMENT).map((field) => field.name)));
  const postFields = new Set(Object.values(description.types).flatMap((type) => type.fields.filter((field) => field.kind === POST).map((field) => field.name)));
  // What a menu's entry or a body's link may lead to by its ID, by its address: each post's page,
  // and below each term's, with the title an entry's label is told from.
  const ids = new Map(posts.filter((post) => post.address).map((post) => [post.address, post.id]));
  const titled = new Map(posts.filter((post) => post.address).map((post) => [post.address, post]));
  const named = new Map(posts.filter((post) => post.address).map((post) => [post.address, post.fields.title]));
  // What an insert setting chooses by its ID, by the post's content file.
  const filed = new Map(posts.map((post) => [post.path, post]));
  // A hierarchical post's parent, by its ID: the post of its type at the place above its own, in its
  // language.
  const placed = new Map(posts.map((post) => [`${post.type.collection}/${post.tag}/${post.place}`, post.id]));
  const parentOf = ({ type, tag, place }) => {
    const above = place.split('/').slice(0, -1).join('/');
    return placed.get(`${type.collection}/${tag}/${above}`) ?? idOf(type.collection, above);
  };
  const fieldsTaking = new Map();
  for (const type of Object.values(description.types)) {
    for (const field of type.fields) {
      if (field.kind === 'terms') fieldsTaking.set(field.name, field.taxonomy.collection);
    }
  }

  // Each term's ID, by its collection and its file's name there, `<tag>/<slug>` on a site in
  // several languages: from the key its files in the languages share, which ties them where their
  // slugs differ, else from its slug, which its files share.
  const termIds = new Map();
  for (const taxonomy of Object.values(description.taxonomies)) {
    for (const { path, content } of published) {
      if (!path.startsWith(`${taxonomy.collection}/`) || !path.endsWith('.json')) continue;
      const within = path.slice(taxonomy.collection.length + 1, -'.json'.length);
      const key = JSON.parse(content)[TRANSLATION_KEY];
      termIds.set(`${taxonomy.collection}/${within}`, idOf(taxonomy.collection, typeof key === 'string' && key !== '' ? key : within.split('/').at(-1)));
    }
  }
  const termIn = termsIn(published);
  const termIdOf = (collection, name) => termIds.get(`${collection}/${name}`) ?? idOf(collection, name.split('/').at(-1));

  for (const taxonomy of Object.values(description.taxonomies)) {
    for (const { path, content } of published) {
      if (!path.startsWith(`${taxonomy.collection}/`) || !path.endsWith('.json')) continue;
      const within = path.slice(taxonomy.collection.length + 1, -'.json'.length);
      const tag = several ? within.split('/')[0] : null;
      const slug = several ? within.slice(tag.length + 1) : within;
      const term = JSON.parse(content);
      const { parent, ...rest } = term;
      const id = termIdOf(taxonomy.collection, within);
      // Its image by its place in the media folder, as the editor writes it.
      const written = {
        ...rest,
        ...(rest.image ? { image: toMedia(rest.image) } : {}),
        slug,
        ...(parent ? { parent: termIdOf(taxonomy.collection, parent) } : {}),
      };
      files.push({ path: `${taxonomy.collection}/${tag ? `${tag}/` : ''}${id}.json`, content: `${JSON.stringify(written, null, 2)}\n` });
      // A term's page, at its taxonomy's address in its language, after the language's prefix
      // on a site in several, with its slug, or its path of slugs from the top, as the intake
      // makes it (intake/terms.js).
      if (!taxonomy.address) continue;
      const language = several ? description.languages.find((one) => one.tag === tag) : null;
      if (several && !language) continue;
      const slugs = publishedTermPath(taxonomy.collection, within, termIn) ?? slug;
      const address = addressTemplate(taxonomy, language).replace('{slug}', slug).replace('{path}', slugs);
      if (ids.has(address)) continue;
      ids.set(address, id);
      named.set(address, term.name);
    }
  }

  // A content file holds these in one flat map, and a source file in the three groups an
  // editor sees, each a key of its own, the sharing image with its alt text and its focal point.
  const sharingImage = (flat) => ({ src: mediaPath(flat.socialImage), alt: flat.socialImageAlt, ...(flat.socialImageFocalPoint ? { focalPoint: flat.socialImageFocalPoint } : {}) });
  const seoInParts = (flat) => Object.fromEntries(Object.entries(SEO_PARTS).flatMap(([part, keys]) => {
    const inPart = Object.fromEntries(Object.entries(keys).filter(([, as]) => Object.hasOwn(flat, as)).map(([key, as]) => [key, as === 'socialImage' ? sharingImage(flat) : flat[as]]));
    return Object.keys(inPart).length === 0 ? [] : [[part, inPart]];
  }));

  // A post's source file, or a coming version's, which holds, after its status, the ID of the post
  // it is of and the moment it goes out.
  const versions = versionsOf(description, published, posts, now);
  for (const post of [...posts, ...versions]) {
    const { type, tag, place, fields, body, id, status, of } = post;
    // The status is the seed's to write, by what the post says and its date, as a copy asks, and
    // a publishing set its file of sets.
    // What a video's service said is the build's to ask and keep, and no source file holds it (ADR 0090).
    const { modified: _modified, oldAddresses: _old, status: _status, [PUBLISHED_WITH]: _with, [VIDEO_FACTS]: _videos, ...kept } = fields;
    // A start page whose file holds no place has its slug made from its title, as a new post's is.
    const segments = place === null ? [] : place.split('/');
    const written = place === null ? { title: kept.title, status } : { title: kept.title, slug: segments.at(-1), status };
    if (segments.length > 1) written.parent = parentOf(of ?? post);
    if (of) Object.assign(written, { [VERSION_OF]: of.id }, post.moment === null ? {} : { [VERSION_MOMENT]: post.moment });
    for (const [key, value] of Object.entries(kept)) {
      if (key === 'title') continue;
      if (fieldsTaking.has(key)) written[key] = value.map((term) => termIdOf(fieldsTaking.get(key), term));
      else if (key === 'image') written.image = toMedia(value);
      else if (key === 'teaser') written.teaser = value.image ? { ...value, image: toMedia(value.image) } : value;
      else if (key === 'seo') Object.assign(written, seoInParts(value));
      else if (documentFields.has(key)) written[key] = documentsAsSource(value, documentIds);
      else if (postFields.has(key)) written[key] = choicesAsSource(value, filed);
      else written[key] = value;
    }
    files.push({ path: `${of ? comingFolder(type.collection) : type.collection}/${tag ? `${tag}/` : ''}${id}.md`, content: writePost(written, listsAsSource(documentLinksAsSource(bodyAsSource(body, ids), documentIds), filed)) });
  }

  for (const { path, content } of published) {
    if (path.startsWith('media/')) files.push({ path, content });
  }

  const sets = setsOf(posts, warn);
  // Demo content sets no coming version to be published with other posts, and says so of a mark
  // on one.
  for (const { path, fields } of versions) {
    if (fields[PUBLISHED_WITH] !== undefined) warn(`${path}: ${PUBLISHED_WITH} is read as none, since demo content sets no coming version to be published with other posts`);
  }
  if (sets.length > 0) files.push({ path: PUBLISHING_SETS_FILE, content: setsFile(sets) });

  // Each document, as its upload leaves it: its entry in the document library and its original.
  for (const { id, original, content, entry } of documents) {
    files.push({ path: `${DOCUMENT_LIBRARY_FOLDER}/${id}.json`, content: `${JSON.stringify(entry, null, 2)}\n` });
    files.push({ path: original, content });
  }

  // The image library starts with what the posts and their coming versions show, each picture once,
  // with what its first post holds beside it: its alt text, and its focal point where it has one.
  const inLibrary = new Set();
  for (const { fields: { image } } of [...posts, ...versions]) {
    const hash = /-([0-9a-f]{10})\.[a-z]+$/.exec(image?.src ?? '')?.[1];
    if (!hash || inLibrary.has(hash)) continue;
    inLibrary.add(hash);
    const { src, alt, focalPoint } = toMedia(image);
    files.push({ path: `${IMAGE_LIBRARY_FOLDER}/${idOf(IMAGE_LIBRARY_FOLDER, hash)}.json`, content: `${JSON.stringify({ src, alt, ...(focalPoint ? { focalPoint } : {}) }, null, 2)}\n` });
  }

  // The page for addresses not found is a post an Admin chooses, of a type with an address,
  // published whatever its date and status, since it has no address at which it could wait.
  const notFoundId = notFoundPost(description, published, ids, files);

  // The start page an Admin chose is the post at the content folder's root.
  const startId = posts.find((post) => post.start)?.id ?? null;

  // What an Admin sets: a choice of a post by its ID, an image by its place in the media
  // folder, and only what differs from a default.
  const settings = published.find(({ path }) => path === settingsPath(description));
  if (settings || notFoundId || startId) {
    const source = settingsAsSource(description, settings ? JSON.parse(settings.content) : {}, { titled, filed }, several ? languageFiles(description, published) : []);
    if (several) Object.assign(source, translatedSettings(description, published));
    if (startId) source[START_PAGE] = { page: startId };
    if (notFoundId) source.notFound = { page: notFoundId };
    files.push({ path: 'settings.json', content: `${JSON.stringify(source, null, 2)}\n` });
  }
  const rules = published.find(({ path }) => path === 'redirects.json');
  if (rules) files.push({ path: 'redirects.json', content: rules.content });
  for (const { path, content } of published) {
    if (!path.startsWith('menus/') || !path.endsWith('.json')) continue;
    const menu = JSON.parse(content);
    files.push({ path, content: `${JSON.stringify({ items: entriesAsSource(menu.items, ids, named) }, null, 2)}\n` });
  }
  files.sort((a, b) => (a.path < b.path ? -1 : 1));
  return files;
}

// The page for addresses not found as a page's source file, `not-found.md` of the published
// content, with the slug `not-found`; on a site in several languages a file in each language's
// folder that has the page, under one ID, the main language's from `not-found.md` and each
// other's from `not-found/<tag>.md`, as an editor's save of a post in several languages leaves
// them, each translation's slug made from its own title, as a new post's is. Its ID, or null where
// no language has the page.
function notFoundPost(description, published, ids, files) {
  const type = pageTypeOf(description.types);
  const id = idOf(type.collection, 'not-found');
  const several = description.languages.length > 1;
  const fileOf = (language) => (!several || language.main ? NOT_FOUND_FILE : `${NOT_FOUND_FOLDER}/${language.tag}.md`);
  let found = false;
  for (const language of several ? description.languages : [null]) {
    const file = published.find(({ path }) => path === fileOf(language));
    if (!file) continue;
    const { fields, body } = readPost(file.content);
    const written = several ? { title: fields.title, status: PUBLISHED } : { title: fields.title, slug: 'not-found', status: PUBLISHED };
    files.push({ path: `${type.collection}/${several ? `${language.tag}/` : ''}${id}.md`, content: writePost(written, bodyAsSource(body, ids)) });
    found = true;
  }
  return found ? id : null;
}

// The settings file the seed reads the site's settings from: on a site in several languages the
// main language's, which holds every setting, and the others' only what is translated.
function settingsPath(description) {
  if (description.languages.length < 2) return 'settings.json';
  return `settings/${description.languages.find((language) => language.main).tag}.json`;
}

// Each language's settings file on a site in several languages, as [locale, values], in the
// order the site declares its languages; a language without a file is left out.
function languageFiles(description, published) {
  return description.languages.flatMap((language) => {
    const file = published.find(({ path }) => path === `settings/${language.tag}.json`);
    return file ? [[language.locale, JSON.parse(file.content)]] : [];
  });
}

// On a site in several languages, the site's title and each of its own translated settings, by
// locale, from each language's settings file, as the editor holds a translated setting; a language
// without a file, or without the value, is left out.
function translatedSettings(description, published) {
  const files = languageFiles(description, published);
  const byLocale = (name) => {
    const values = Object.fromEntries(files.filter(([, values]) => values[name] !== undefined).map(([locale, values]) => [locale, values[name]]));
    return Object.keys(values).length === 0 ? {} : { [name]: values };
  };
  return Object.assign(byLocale('title'), ...description.settings.filter((setting) => setting.translated).map((setting) => byLocale(setting.name)));
}

// A menu's entries by the IDs of the posts and terms they lead to, with a label only where
// it differs from the post's title or the term's name, and a description where the entry has one.
function entriesAsSource(items, ids, named) {
  return items.map(({ title, url, description, items: under }) => {
    const id = ids.get(url);
    const lead = id
      ? { ...(named.get(url) === title ? {} : { title }), post: id }
      : { title, ...(url === undefined ? {} : { url }) };
    return { ...lead, ...(description === undefined ? {} : { description }), ...(under ? { items: entriesAsSource(under, ids, named) } : {}) };
  });
}

function differs(setting, value, title) {
  if (setting.default === undefined) return true;
  return JSON.stringify(isSiteTitle(setting.default) ? title : setting.default) !== JSON.stringify(value);
}

// A setting's value as source holds it, or undefined for what a default gives.
function settingAsSource(setting, value, title, { titled, filed }) {
  if (value === undefined) return undefined;
  if (setting.type === 'post') return titled.get(value.url)?.id;
  if (setting.type === 'insert') return filed.get(value.file)?.id;
  if (setting.type === 'image') return { ...value, src: mediaPath(value.src) };
  return differs(setting, value, title) ? value : undefined;
}

// A translated setting of a group whose languages' files hold it differently, as source holds
// it on a site in several languages: by locale, each language's value that differs from its own
// default, or undefined where none does. `at` gives the object a file holds the setting in.
function byLocale(setting, files, at) {
  const values = files.map(([locale, file]) => [locale, at(file)?.[setting.name]]);
  const own = (locale) => (setting.defaults ? inCatalogue(setting.defaults, locale) : setting.default);
  const kept = values.filter(([locale, value]) => value !== undefined && JSON.stringify(value) !== JSON.stringify(own(locale)));
  return kept.length === 0 ? undefined : Object.fromEntries(kept);
}

// Whether the languages' files, [locale, values], hold a setting differently.
const differsByLanguage = (setting, files, at) => new Set(files.map(([, file]) => JSON.stringify(at(file)?.[setting.name]))).size > 1;

// Settings as source holds them: what differs from a default, each part kept only when
// anything in it does. `files`: on a site in several languages each language's settings file, as
// [locale, values], from which a translated setting of a group the languages hold differently is
// held by locale, as the editor holds it.
function settingsAsSource(description, published, chosen, files = []) {
  const out = {};
  const { title, logo, logoDark, icon } = published;
  if (title !== undefined) out.title = title;
  if (logo) out.logo = toMedia(logo);
  if (logoDark) out.logoDark = toMedia(logoDark);
  if (icon) out.icon = toMedia(icon);
  const copy = (settings, values, into, at) => {
    for (const setting of settings) {
      const kept = setting.translated && at && differsByLanguage(setting, files, at)
        ? byLocale(setting, files, at)
        : settingAsSource(setting, values?.[setting.name], title, chosen);
      if (kept !== undefined) into[setting.name] = kept;
    }
  };
  copy(description.settings, published, out);
  for (const group of description.groups) {
    const values = published[group.name];
    if (!isObject(values)) continue;
    const into = {};
    copy(group.settings, values, into, (file) => file[group.name]);
    const part = (name, settings, source, target, at) => {
      const inner = {};
      copy(settings, source, inner, at);
      if (Object.keys(inner).length > 0) target[name] = inner;
    };
    for (const one of group.parts) part(one.name, one.settings, values[one.name], into, (file) => file[group.name]?.[one.name]);
    for (const one of group.each ?? []) part(one.name, one.settings, values[one.name], into, (file) => file[group.name]?.[one.name]);
    if (group.types !== null) {
      const types = {};
      for (const one of group.types) part(one.type, one.settings, values.types?.[one.type], types, (file) => file[group.name]?.types?.[one.type]);
      if (Object.keys(types).length > 0) into.types = types;
    }
    if (Object.keys(into).length > 0) out[group.name] = into;
  }
  return out;
}

// The published demo content in the folder `demo`, each file { path, content }, by its path
// there, an image's and a document's content as bytes and every other's as text; without what `fit`,
// as fittedTo() gives it, leaves out of the core's.
function publishedIn(demo, fit = { without: [], texts: new Map() }) {
  return walk(demo).filter((path) => !fit.without.includes(relative(demo, path))).map((path) => {
    const inner = relative(demo, path);
    if (fit.texts.has(inner)) return { path: inner, content: fit.texts.get(inner) };
    const original = inner.startsWith('media/') || documentOfAddress(inner) !== null;
    return { path: inner, content: original ? readFileSync(path) : readFileSync(path, 'utf8') };
  });
}

/**
 * @param {object} description the form siteDescription() returns
 * @param {string} demo the folder of published demo content
 * @param {{ now?: Date, warn?: (line: string) => void }} [options] `now`, the moment of seeding, after which a post's date makes it scheduled, and from whose minute a coming version's span of time is counted; `warn`, told each mark of a publishing set read as none, and what of the core's demo content the site does not declare
 * @returns {{ path: string, content: string|Buffer }[]} every source file, a draft's, a coming version's and the file of publishing sets among them, sorted by path
 * @throws {DemoContentError} where a coming version names no post of the demo content, or one that has none, or is neither a draft nor given a moment, naming its file
 */
export function demoSource(description, demo, { now = new Date(), warn = () => {} } = {}) {
  const fit = fittedTo(description, demo);
  if (fit.said !== null) warn(fit.said);
  return sourceFrom(description, publishedIn(demo, fit), { now, warn });
}

/**
 * What in published demo content leads to a post a copy without Compose leaves out, dated ahead
 * or a draft (copyDemoContent() of demo-content.js), which has no page there: each link of a
 * body, the page for addresses not found's too, and each entry of a menu, at any depth, whose
 * address is that post's, as a warning naming its file. It refuses nothing; the intake, which
 * Compose runs, drops such a link and entry with a warning of its own.
 * @param {object} description the form siteDescription() returns
 * @param {string} demo the folder of published demo content
 * @param {string[]} left each post left out, by its path in `demo`
 * @returns {string[]} the warnings, file by file in the order of their paths
 */
export function leadsToLeftOut(description, demo, left) {
  if (left.length === 0) return [];
  const published = publishedIn(demo).filter(({ path }) => !left.includes(path)).sort((a, b) => (a.path < b.path ? -1 : 1));
  const gone = new Map(postsOf(description, publishedIn(demo).filter(({ path }) => left.includes(path)), new Date())
    .filter((post) => post.address !== null)
    .map((post) => [post.address, post]));
  const said = (address) => {
    const { fields: { title }, status } = gone.get(address);
    return `${address}, ${title}, ${status === DRAFT ? 'a draft' : 'a post dated ahead'} that is left out, so it leads to no page`;
  };
  const warnings = [];
  for (const { path, content } of published) {
    if (path.endsWith('.md')) {
      const { body } = readPost(content);
      for (const [, , address] of [...body.matchAll(MARKDOWN_LINK), ...body.matchAll(HTML_LINK)]) {
        if (gone.has(address)) warnings.push(`${path}: a link leads to ${said(address)}`);
      }
    } else if (path.startsWith('menus/') && path.endsWith('.json')) {
      const entries = (items) => (items ?? []).flatMap((entry) => [entry, ...entries(entry.items)]);
      for (const { title, url } of entries(JSON.parse(content).items)) {
        if (gone.has(url)) warnings.push(`${path}: the entry ${JSON.stringify(title)} leads to ${said(url)}`);
      }
    }
  }
  return warnings;
}
