// A post's status, as its source file holds it in `status` and its form offers it: a draft, which
// is nobody's business but its editor's; a post scheduled to go live at its date; and a post
// published. A post that names none of them is a draft (ADR 0031, ADR 0069).

export const DRAFT = 'draft';
export const SCHEDULED = 'scheduled';
export const PUBLISHED = 'published';

export const POST_STATUSES = Object.freeze([DRAFT, SCHEDULED, PUBLISHED]);

// A title, a text, of digits alone a number to YAML and still the title; or null.
export const textOf = (value) => (typeof value === 'number' ? String(value) : typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

// What a post's frontmatter, or a coming version's, says of it to every list: { title, status },
// `title` null where it gives none, and `status` a draft's where it gives none the site knows.
export const postHead = (fields) => ({ title: textOf(fields.title), status: POST_STATUSES.includes(fields.status) ? fields.status : DRAFT });
