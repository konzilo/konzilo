// A document's type and size as a visitor reads them beside its link, `PDF, 2.4 MB`, the words the core writes after a link
// to a document in a body; either left out where it is not given.
export const fileWords = ({ type, size } = {}) => [type, size].filter(Boolean).join(', ');
