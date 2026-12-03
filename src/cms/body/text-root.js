// The class the body field puts on its editor's text where the site's body styles load, which
// every selector of theirs is confined to (src/field-body-styles.js).
export const TEXT_ROOT = 'konzilo-site-body';

// The attribute of a table's caption in the field, a paragraph of its own above its table
// (nodes.js), which the site's rules for a caption style in its place.
export const TABLE_CAPTION_ATTRIBUTE = 'data-konzilo-table-caption';

// The attribute of a table's note in the field, a figcaption of its own under its table, outside
// any figure (nodes.js), which the site's rules for the figcaption of a table's figure style in its
// place.
export const TABLE_NOTE_ATTRIBUTE = 'data-konzilo-table-note';
