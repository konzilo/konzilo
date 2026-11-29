// An internal link's address as source holds it (content-format.md, *Source files*): `konzilo:<ID>`,
// `konzilo:<tag>/<ID>` for a target in another language, either with `#<anchor>` or not. The body
// check, the intake and the body field read and write it here alone. It imports nothing, so that
// the body field's code in the browser reads it as the intake does.

export const INTERNAL = 'konzilo:';

// Whether `href` is an internal link's address.
export const isInternal = (href) => typeof href === 'string' && href.startsWith(INTERNAL);

// A reference by ID, `<ID>` or `<tag>/<ID>`, as { tag, id }, `tag` null where it names none.
export function referenceParts(reference) {
  const parts = reference.split('/');
  return { tag: parts.length > 1 ? parts[0] : null, id: parts.at(-1) };
}

// An internal link's address as { reference, tag, id, fragment }, `fragment` null where it has
// none or an empty one; or null for any other address.
export function internalAddress(href) {
  if (!isInternal(href)) return null;
  const [reference, ...fragment] = href.slice(INTERNAL.length).split('#');
  return { reference, ...referenceParts(reference), fragment: fragment.join('#') || null };
}

// The address of an internal link to `id`, in the language `tag` where one is named, and to its
// `fragment` where one is given.
export const internalHref = ({ id, tag = null, fragment = null }) => `${INTERNAL}${tag ? `${tag}/` : ''}${id}${fragment ? `#${fragment}` : ''}`;
