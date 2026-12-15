// A coming version of a published post (ADR 0098), as the source holds it: a source file of its
// own, with an ID of its own, in a folder beside its type's collection, on a site in several
// languages one file for each language under the same ID. It names its post by the post's ID, and
// its other keys are its type's. This module imports nothing, so that the editor's code in the
// browser reads it as the intake does.

// What a type's collection's name ends in to name the folder its posts' coming versions are in.
export const COMING_SUFFIX = '-coming';

// The folder the coming versions of a type's posts are in, beside the type's `collection`.
export const comingFolder = (collection) => `${collection}${COMING_SUFFIX}`;

// Whether `folder` could be the folder of some type's coming versions, which no collection is named.
export const isComingFolder = (folder) => typeof folder === 'string' && folder.endsWith(COMING_SUFFIX);

// The source file's key that names the post a coming version is of, by the post's ID.
export const VERSION_OF = 'versionOf';

// The key that holds the moment a scheduled coming version goes out, apart from its `date`, which
// is the post's date. One that waits for more than a moment holds its triggers instead.
export const VERSION_MOMENT = 'moment';

// The key that, where it is `true`, dates the post by the moment the version goes out.
export const DATE_BY_MOMENT = 'dateByMoment';

// Why a coming version that is not on is where it is, as the intake reports it beside its state:
// it waits, since its post is not published; it is off, since no source file is its post's; or it
// is off, since another coming version of its post went out after it.
export const POST_UNPUBLISHED = 'post-unpublished';
export const NO_POST = 'no-post';
export const REPLACED = 'replaced';

// A coming version's key, in the ledger and wherever the intake keeps something by it: its source
// file's path without its extension, which is no post's key.
export const versionKeyOf = (file) => file.replace(/\.md$/, '');

// The source file of the post a coming version names: in its type's collection, beside the folder
// the coming version's file `file` is in, in the same language's folder, under the ID `versionOf`.
export function postFileOf(file, versionOf) {
  const [folder, ...rest] = file.split('/');
  return [folder.slice(0, -COMING_SUFFIX.length), ...rest.slice(0, -1), `${versionOf}.md`].join('/');
}
