// A draft as a live preview's intake reads it: the form's values, as Sveltia holds them,
// made into the source file a save would write. The editor sends values and not a file,
// since it has no YAML writer of its own to reach for, and the service must check what it
// is given in any case.

import { stringify } from 'yaml';

import { COMING_SUFFIX, isComingFolder } from '../format/coming-version.js';

const empty = (value) => value === null || value === undefined || value === ''
  || (Array.isArray(value) && value.length === 0)
  || (typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0);

// A form holds an empty string or an empty object for what a save leaves out.
function withoutEmpty(value) {
  if (Array.isArray(value)) return value.map(withoutEmpty).filter((one) => !empty(one));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, withoutEmpty(one)]).filter(([, one]) => !empty(one)));
}

// A draft's source file in its two parts: what stands before its body, its front matter and the
// line after it, and its body.
function partsOf(fields) {
  const { body = '', ...rest } = withoutEmpty(fields);
  const head = Object.keys(rest).length === 0 ? '' : stringify(rest);
  return { before: `---\n${head}---\n\n`, body };
}

// The source file of a draft, from its fields, the body among them.
export function draftFile(fields) {
  const { before, body } = partsOf(fields);
  return `${before}${body}${body === '' ? '' : '\n'}`;
}

// The line of a draft's source file its body begins on, so that a line of the file is told as a
// line of the body the form holds.
export const draftBodyLine = (fields) => partsOf(fields).before.split('\n').length;

const NAME = /^[A-Za-z0-9_-]+$/;

// The type whose post, or whose post's coming version (ADR 0098), the source file at `path` is, by
// its first folder: the type's collection, or the folder of its coming versions. Undefined for any
// other file.
export function typeOfFile(site, path) {
  const [folder] = path.split('/');
  const collection = isComingFolder(folder) ? folder.slice(0, -COMING_SUFFIX.length) : folder;
  return Object.values(site.types).find((type) => type.collection === collection);
}

// Why a path is no post's source file on this site, nor a coming version's, or null: a post of any
// type, in its collection's folder, in its language's on a site in several, has a preview, one
// without an address on a page of the preview's own (INSERT_PATH), and so has a coming version, in
// the folder of its type's coming versions, on its post's page.
export function pathProblem(path, site) {
  if (typeof path !== 'string') return 'a draft needs a path';
  const parts = path.split('/');
  const collection = parts.shift();
  if (!typeOfFile(site, collection)) return `no type keeps its posts in ${collection}`;
  const file = parts.pop() ?? '';
  if (!file.endsWith('.md') || !NAME.test(file.slice(0, -'.md'.length))) return `${file} is no post's file`;
  const several = site.languages.length > 1;
  if (parts.length !== (several ? 1 : 0)) return `${path} is not where a post's file lies`;
  if (several && !site.languages.some(({ tag }) => tag === parts[0])) return `${parts[0]} is no language of this site`;
  return null;
}

const IMAGE = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

// An unsaved image as the service keeps it, { path, contents }, or a reason: `name`, the
// name it has in the draft, below /media/, and `data`, its bytes in base64.
export function unsavedImage({ name, data } = {}) {
  if (typeof name !== 'string' || !IMAGE.test(name)) return { reason: `${name} is no image's name` };
  if (typeof data !== 'string') return { reason: `the image ${name} has no contents` };
  return { path: `media/${name}`, contents: Buffer.from(data, 'base64') };
}

