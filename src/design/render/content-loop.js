// A document's type and size as a visitor reads them beside its link, `PDF, 2.4 MB`, the words the Konzilo core writes after
// a link to a document in a body; either left out where it is not given (issue #45).
export const fileWords = ({ type, size } = {}) => [type, size].filter(Boolean).join(', ');

// Excerpts admit search-hit marks only; all other markup remains literal text.
export function excerptHtml(text = '') {
  return String(text).split(/(<\/?mark>)/g).map((part) => /^<\/?mark>$/.test(part) ? part : part.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')).join('');
}
