// How long a slug may be. A slug names a file and a folder, and a disk takes 255 bytes for the name of one, ending and all. A
// slug holds a to z, digits, hyphens and underscores alone, each one byte. The most is above 234, the longest
// that can have been published since the core began to write each file beside the one it replaces, so that none of those
// moves, and leaves room for what the core puts after it (ADR 0017). It imports nothing, so that the editor's code in the
// browser and the intake hold to the same number.
export const LONGEST_SLUG = 240;

// The longest address of a post or a term's page: its steps are folders within folders, and a disk takes 4,096 bytes for a
// whole path on a server and 1,024 on a Mac, and a sitemap an address of fewer than 2,048 characters.
export const LONGEST_ADDRESS = 2000;

// What is wrong with a name in the site description that a file or a folder has, or with the steps of an address there, for
// being longer than that, or null.
export const nameTooLong = (name) => (String(name).split('/').some((step) => step.length > LONGEST_SLUG) ? `must hold at most ${LONGEST_SLUG} characters${String(name).includes('/') ? ' between two slashes' : ''}, since a file or a folder on the disk is named by it` : null);

// `slug`, made of a text, in at most `most` characters: whole words of it, or, where the word it would end within began in
// its first half, cut there.
export function slugWithin(slug, most = LONGEST_SLUG) {
  if (slug.length <= most) return slug;
  const at = slug.lastIndexOf('-', most);
  return slug.slice(0, at >= most / 2 ? at : most).replace(/-+$/, '');
}
