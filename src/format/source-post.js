// A post made from a data source (ADR 0079, ADR 0008), as its source file says it is one: the key the
// core writes for the source, and the machine accounts sources push with, each of which alone may
// change what its source wrote. This module imports nothing, so that the editor's code in the
// browser reads it as the intake does.

// The source file's key that marks a post made from a source: { name, item, version }, the source's
// name in the site description, its key for the post, and what tells that the source has changed
// it. The key stays when the source is taken out of the site description, and the post is then a
// post like any other.
export const SOURCE_ITEM = 'source';

// What a source's machine account is called: `source-` and the source's name.
const PREFIX = 'source-';

// The machine account a source pushes with, which names it in the History.
export const sourceAccount = (name) => `${PREFIX}${name}`;

// Whether a login is of the form a source's machine account has, which no person's may take.
export const isSourceAccount = (login) => typeof login === 'string' && login.toLowerCase().startsWith(PREFIX) && login.length > PREFIX.length;

// The name of the source whose machine account `login` is, or null where it is none.
export const sourceOfAccount = (login) => (isSourceAccount(login) ? login.slice(PREFIX.length).toLowerCase() : null);

// The name of the source a post's fields, as its source file holds them, mark it as made from, or
// null where they mark it as no source's.
export function sourceOfPost(fields) {
  const marked = fields !== null && typeof fields === 'object' ? fields[SOURCE_ITEM] : undefined;
  return marked !== null && typeof marked === 'object' && typeof marked.name === 'string' && marked.name !== '' ? marked.name : null;
}
