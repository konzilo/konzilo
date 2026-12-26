import { kindOf } from './originals.js';

// The folder of the masters in the content folder, an image as the site shows
// it; no collection may take its name.
export const MEDIA_FOLDER = 'media';

// The original an address names below the source's media folder, `/media/<name>` or `media/<name>`,
// as an image library entry's `src` and a document's cover give it: its path in the source, its name
// decoded as a URL's path is, else as it is written, which a file's own name may be; or null for
// an address of no original there.
export function mediaOriginal(address) {
  const [, name] = new RegExp(`^/?${MEDIA_FOLDER}/([^?#]+)$`).exec(typeof address === 'string' ? address.trim() : '') ?? [];
  if (name === undefined) return null;
  try {
    return `${MEDIA_FOLDER}/${decodeURI(name)}`;
  } catch {
    return `${MEDIA_FOLDER}/${name}`;
  }
}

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

// A master's file name below the content folder's `media/`: its stem, the digits of its original's
// `hash`, and its own `extension`.
export const masterName = (stem, { hash, extension }) => `${stem}-${hashDigits(hash)}.${extension}`;

// The extension an uploaded image original's name ends in, by its kind (originals.js). A document's
// original is named by documentOriginalName() of documents.js, ending in its type.
const EXTENSIONS = { jpeg: 'jpg', png: 'png', webp: 'webp', svg: 'svg' };

const hex = (buffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

// The name an image original uploaded as `name`, its `bytes` an image by their first bytes, is
// given: `<stem>-<ten hex digits>.<ext>`, the digits of its SHA-256 (hashDigits), so that the same
// file uploaded twice is one original; or null for bytes of no kind the site takes. `digest`:
// SHA-256 as Web Crypto gives it, which the editor and Node both have.
export async function uploadedName(name, bytes, digest = (given) => globalThis.crypto.subtle.digest('SHA-256', given)) {
  const extension = EXTENSIONS[kindOf(bytes)];
  if (!extension) return null;
  return `${stemOf(name)}-${hashDigits(hex(await digest(bytes)))}.${extension}`;
}
