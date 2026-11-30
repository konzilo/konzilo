// The folder of the masters in the content folder, an image as the site shows
// it; no collection may take its name.
export const MEDIA_FOLDER = 'media';

// Where the source repository keeps the image library (ADR 0055), which no content file reads.
export const IMAGE_LIBRARY_FOLDER = 'image-library';

// The ten hexadecimal digits a master's name holds of its original's SHA-256.
export const hashDigits = (hash) => hash.slice(0, 10);

const withoutExtension = (name) => name.replace(/\.[^.]*$/, '');
const words = (text) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || 'image';

// A file's name as words a site's address can hold, lowercase and joined by hyphens, with no
// leading or trailing hyphen, or `image` where nothing is left.
export const wordsOf = (name) => words(withoutExtension(name));

// The stem of a master of the original named `name`: the original's own words, without the
// `-<ten hex digits>` an uploaded original's name ends in, so that one original is one master,
// whichever posts show it.
export const masterStem = (name) => words(withoutExtension(name).replace(/-[0-9a-f]{10}$/i, ''));
