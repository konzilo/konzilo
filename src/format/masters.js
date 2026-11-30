// The folder of the masters in the content folder, an image as the site shows
// it; no collection may take its name.
export const MEDIA_FOLDER = 'media';

// Where the source repository keeps the image library (ADR 0055), which no content file reads.
export const IMAGE_LIBRARY_FOLDER = 'image-library';

// The ten hexadecimal digits a master's name holds of its original's SHA-256.
export const hashDigits = (hash) => hash.slice(0, 10);

const withoutExtension = (name) => name.replace(/\.[^.]*$/, '');
const asStem = (text) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || 'image';

// A file's stem: its name without its extension, in lowercase words joined by hyphens, letters
// without their accents, at most 60 characters, with no leading or trailing hyphen, or `image`
// where nothing is left.
export const stemOf = (name) => asStem(withoutExtension(name));

// The stem of the master of the original at `path`, a path or a file's name: the stem of its
// file's name, without the `-<ten hex digits>` an uploaded original's name ends in, so that one
// original is one master, whichever posts show it.
export const masterStem = (path) => asStem(withoutExtension(path.split('/').pop()).replace(/-[0-9a-f]{10}$/i, ''));
