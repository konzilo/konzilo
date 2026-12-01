// What the document library's form does with a file chosen before anything is sent (ADR 0063): it
// takes a PDF of up to 100 MB, by its first bytes, whatever its name says, as the intake does, which
// has the last word all the same; names its original as an uploaded image's is, so that the same file
// uploaded twice is one original; and says how large the page its cover is drawn from is drawn.

import { documentSizeText, DOCUMENTS_FOLDER, MOST_DOCUMENT_BYTES } from '../../format/documents.js';
import { isPdf } from '../../format/originals.js';
import { languageTag, say } from '../interface-language.js';

const HEAD = 8;

// The most pixels a cover is drawn with, which every browser's canvas takes.
export const MOST_COVER_PIXELS = 16_777_216;

// Why the site would not take `file` as a document, in the editor's words, or null.
export async function documentProblem(file) {
  if (file.size > MOST_DOCUMENT_BYTES) return say('document.tooLarge', { most: documentSizeText(MOST_DOCUMENT_BYTES, languageTag()) });
  if (!isPdf(new Uint8Array(await file.slice(0, HEAD).arrayBuffer()))) return say('document.notPdf');
  return null;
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
