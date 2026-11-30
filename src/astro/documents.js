// What a site's templates are given of a document (ADR 0022), reached as
// `@kntnt/konzilo/astro/documents`: a published document's facts by its address, a post's
// documents, and a document's size as a visitor reads it, so that a design's document row and card
// are fed without code of the site's own. A document's facts are the content folder's
// `documents/<slug>.json`, read here through the collection `documents` (collections.js), whose
// content layer makes a cover an image Astro's <Image> takes; a body's link to a document, which
// needs only the type and size, reads the file itself (documentFacts() of document-links.js).
//
//   import { documentOf, documentsOf, documentSizeText } from '@kntnt/konzilo/astro/documents';
//   const file = await documentOf(entry.data.file, Astro.url);
//   {file && <a href={file.address}>{file.title}</a> <span>{file.type}, {documentSizeText(file.size, Astro.url)}</span>}
//   {file?.cover && <Image {...file.cover} />}
//   const documents = await documentsOf(entry);
//   {documents.map(({ address, title, type, sizeText }) => <li><a href={address}>{title}</a> {type}, {sizeText}</li>)}

import { textsOf } from '../catalogues.js';
import { DOCUMENT, documentAddress, DOCUMENTS_COLLECTION, documentSizeText as sizeText, namesDocuments, PDF, slugOfAddress } from '../format/documents.js';
import { imageVersions } from './images.js';
import { describedSite, entryLanguage } from './languages.js';
import { publicSite } from './public-site.js';

// What a visitor reads of a document, in the catalogues (ADR 0066) under `site.document.`, as
// beside a link to it in a body (document-links.js): its type, the core's word, by its word in
// the facts file.
const TEXTS = 'site.document.';
const typeIn = (type, locale) => (type === PDF ? textsOf(locale, TEXTS)['type.pdf'] : String(type).toUpperCase());

// The context a document's cover is drawn in, as a teaser's picture is (image-versions.js).
const COVER_CONTEXT = 'card';

// A published document's facts, by its address, `/documents/<slug>.pdf`, as a field of the type
// `document` holds it: { address, title, type, size, pages, cover }, its address below the site's
// base; its title in `language`'s, the page's address, Astro.url, or a locale or language tag such
// as `sv-SE`, by default the site's main language, on a site in several languages where its entry
// gives one per language; its type, the core's word, `PDF`; its size in bytes; its page count, or
// null; and its cover, { src, alt, widths, sizes }, a master and its alt text, empty by default,
// with the widths and sizes of a card (imageVersions()), which Astro's <Image> takes as they are,
// or null. Null for an address that is no published document. `getEntry`: Astro's own from
// astro:content, by default.
export async function documentOf(address, language, { site = describedSite(), getEntry } = {}) {
  const slug = typeof address === 'string' && address.startsWith('/') ? slugOfAddress(address) : null;
  if (slug === null || !namesDocuments(site.types)) return null;
  const read = getEntry ?? (await import('astro:content')).getEntry;
  const entry = await read(DOCUMENTS_COLLECTION, slug);
  if (!entry) return null;
  const { title, type, size, pages, cover } = entry.data;
  const locale = localeOf(language, site);
  const base = (import.meta.env?.BASE_URL ?? '/').replace(/\/$/, '');
  return {
    address: `${base}${documentAddress(slug)}`,
    title: typeof title === 'string' ? title : titleIn(title, locale),
    type: typeIn(type, locale),
    size,
    pages,
    cover: cover === null ? null : { src: cover.src, alt: cover.alt, ...imageVersions(COVER_CONTEXT) },
  };
}

// A post's documents, as a post list hands a presentation them: for each field of its type of the
// type `document`, in the order the type declares them, each document it names, in the order it
// lists them, once, as documentOf() gives it, in the post's language, with `sizeText`, its size as
// a visitor reads it in that language (documentSizeText()). None for a post that names none.
// `entry`: an entry of a type's collection, as Astro hands a template one.
export async function documentsOf(entry, { site = describedSite(), getEntry } = {}) {
  const type = Object.values(site.types).find((declared) => declared?.collection === entry?.collection);
  if (!type) return [];
  const locale = entryLanguage(entry.id, site.languages)?.locale ?? site.language;
  const addresses = type.fields.filter((field) => field.kind === DOCUMENT).flatMap((field) => [entry.data[field.name] ?? []].flat());
  const documents = [];
  for (const address of new Set(addresses)) {
    const document = await documentOf(address, locale, { site, getEntry });
    if (document) documents.push({ ...document, sizeText: sizeText(document.size, locale) });
  }
  return documents;
}

// A document's size, `bytes`, as a visitor reads it in `language`, the page's address, Astro.url,
// or a locale or language tag such as `sv-SE`, with its decimal mark, as a body's link to it says
// it: `2.4 MB` in British English and `2,4 MB` in Swedish, a no-break space before the unit
// (format/documents.js).
export function documentSizeText(bytes, language) {
  return sizeText(bytes, language instanceof URL ? publicSite(language).locale : language);
}

// The locale of `language`, as documentOf() takes it, or the site's main language's.
function localeOf(language, site) {
  if (language instanceof URL) return publicSite(language).locale;
  if (typeof language === 'string' && language !== '') return language.replace('-', '_');
  return site.languages[0]?.locale ?? site.language;
}

// A title given by locale, in `locale`, else in the first language that has one.
function titleIn(title, locale) {
  return title[locale] ?? Object.values(title)[0];
}
