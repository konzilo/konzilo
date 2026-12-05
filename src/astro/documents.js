// What a site's templates are given of a document (ADR 0022), reached as
// `@kntnt/konzilo/astro/documents`: a published document's facts by its address, a post's
// documents, and a document's size as a visitor reads it, so that a design's document row and card
// are fed without code of the site's own. A document's facts are the content folder's
// `documents/<slug>.json`, read here through the collection `documents` (collections.js), whose
// content layer makes a cover an image Astro's <Image> takes; a body's link to a document, which
// needs only the type and size, reads the file itself (factsIn() of document-files.js).
//
//   import { documentOf, documentsOf, documentSizeText } from '@kntnt/konzilo/astro/documents';
//   const file = await documentOf(entry.data.file, Astro.url);
//   {file && <><a href={file.address}>{file.title}</a> <span>{file.type}, {file.sizeText}</span></>}
//   {file?.cover && <Image {...file.cover} />}
//   const documents = await documentsOf(entry);
//   {documents.map(({ address, title, type, sizeText }) => <li><a href={address}>{title}</a> {type}, {sizeText}</li>)}
//   <span>{documentSizeText(2_400_000, 'sv-SE')}</span>

import { DOCUMENT, documentAddress, DOCUMENTS_COLLECTION, documentOfAddress, documentSizeText, namesDocuments } from '../format/documents.js';
import { languageTag } from '../site-description.js';
import { documentTypeText } from './document-links.js';
import { imageVersions } from './images.js';
import { describedSite, entryLanguage } from './languages.js';
import { languageTagOf } from './public-site.js';

// A document's size, in bytes, as a visitor reads it in a language, a locale or a language tag
// such as `sv-SE`: `2.4 MB` in British English and `2,4 MB` in Swedish, a no-break space before
// the unit, as a body's link to it says it.
export { documentSizeText };

// The context a document's cover is drawn in, as a teaser's picture is (image-versions.js).
const COVER_CONTEXT = 'card';

// A published document's facts, by its address, `/documents/<slug>.<type>`, as a field of the type
// `document` holds it: { address, title, type, size, sizeText, pages, cover }, its address below
// the site's base; its title in `language`, the page's address, Astro.url, or a language tag such
// as `sv-SE`, by default the site's main language, on a site in several languages where its entry
// gives one per language; its type, the core's word, `PDF`, `JPEG`, `PNG` or `WebP`; its size in
// bytes, and as a visitor reads it in that language (documentSizeText()); its page count, or null;
// and its cover, { src, alt, widths, sizes }, a master and its alt text, empty by default, with the
// widths and sizes of a card (imageVersions()), which Astro's <Image> takes as they are, or null, as
// an image document's always is, since it is a file to open and never drawn on the page. Null for
// an address that is no published document, one of another type than the document's among them.
// `getEntry`: Astro's own from astro:content, by default.
export async function documentOf(address, language, { site = describedSite(), getEntry } = {}) {
  const named = typeof address === 'string' && address.startsWith('/') ? documentOfAddress(address) : null;
  if (named === null || !namesDocuments(site.types)) return null;
  const read = getEntry ?? (await import('astro:content')).getEntry;
  const entry = await read(DOCUMENTS_COLLECTION, named.slug);
  if (!entry || entry.data.type !== named.type) return null;
  const { title, type, size, pages, cover } = entry.data;
  const tag = language === undefined ? languageTag(site.languages[0]?.locale ?? site.language) : languageTagOf(language);
  const base = (import.meta.env?.BASE_URL ?? '/').replace(/\/$/, '');
  return {
    address: `${base}${documentAddress(named.slug, named.type)}`,
    title: typeof title === 'string' ? title : titleIn(title, tag),
    type: documentTypeText(type, tag),
    size,
    sizeText: documentSizeText(size, tag),
    pages,
    cover: cover === null ? null : { src: cover.src, alt: cover.alt, ...imageVersions(COVER_CONTEXT) },
  };
}

// A post's documents, as a post list hands a presentation them: for each field of its type of the
// type `document`, in the order the type declares them, each document it names, in the order it
// lists them, once, as documentOf() gives it, in the post's language. None for a post that names
// none. `entry`: an entry of a type's collection, as Astro hands a template one.
export async function documentsOf(entry, { site = describedSite(), getEntry } = {}) {
  const type = Object.values(site.types).find((declared) => declared?.collection === entry?.collection);
  if (!type) return [];
  const tag = languageTag(entryLanguage(entry.id, site.languages)?.locale ?? site.language);
  const addresses = type.fields.filter((field) => field.kind === DOCUMENT).flatMap((field) => [entry.data[field.name] ?? []].flat());
  const documents = [];
  for (const address of new Set(addresses)) {
    const document = await documentOf(address, tag, { site, getEntry });
    if (document) documents.push(document);
  }
  return documents;
}

// A title given by locale, in the language of the tag `tag`, else in the first language that has
// one.
function titleIn(title, tag) {
  return Object.entries(title).find(([locale]) => languageTag(locale) === tag)?.[1] ?? Object.values(title)[0];
}
