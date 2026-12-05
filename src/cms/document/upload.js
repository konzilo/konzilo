// What the document library's form does with a file chosen before anything is sent (ADR 0063): it
// takes a PDF, a JPEG, a PNG or a WebP of up to 100 MB, by its first bytes, whatever its name says,
// and a corrected file only of the document's type, as the intake does, which has the last word all
// the same; and says how large the page a PDF's cover is drawn from is drawn.

import { documentSizeText, DOCUMENTS_FOLDER, documentTypeOf, MOST_DOCUMENT_BYTES } from '../../format/documents.js';
import { languageTag, say } from '../interface-language.js';

// As many first bytes as tell every type of document apart.
const HEAD = 16;

// The most pixels a cover is drawn with, which every browser's canvas takes.
export const MOST_COVER_PIXELS = 16_777_216;

// A type of document as the editor reads it, its word in the interface language.
export const documentTypeWord = (type) => say(`site.document.type.${type}`);

// What the site takes `file` as: { type }, its type of document by its word, or { problem }, why the
// site would not take it, in the editor's words. `keeps`: the type of the document a corrected file
// is chosen for, which the file must have, since the document's address ends in it, or null for a
// new document.
export async function documentChoice(file, keeps = null) {
  if (file.size > MOST_DOCUMENT_BYTES) return { problem: say('document.tooLarge', { most: documentSizeText(MOST_DOCUMENT_BYTES, languageTag()) }) };
  const type = documentTypeOf(new Uint8Array(await file.slice(0, HEAD).arrayBuffer()));
  if (type === null) return { problem: say('document.notDocument') };
  if (keeps !== null && type !== keeps) return { problem: say('document.otherType', { type: documentTypeWord(type), was: documentTypeWord(keeps) }) };
  return { type };
}

// The address an entry gives its original by, and the path of the original in the source.
export const originalAddress = (name) => `/${DOCUMENTS_FOLDER}/${name}`;
export const originalPath = (name) => `${DOCUMENTS_FOLDER}/${name}`;

// The scale a page of `size`, { width, height }, in PDF's points, is drawn at for its cover: so
// that its longest side is `longestSide` pixels, and its area at most MOST_COVER_PIXELS.
export function coverScale({ width, height }, longestSide) {
  const bySide = longestSide / Math.max(width, height);
  const byArea = Math.sqrt(MOST_COVER_PIXELS / (width * height));
  return Math.min(bySide, byArea);
}
