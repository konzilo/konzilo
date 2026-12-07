// The kinds of a post's fields that are the site's own (site-description.js): what the intake, the
// editor and the build all read of them, which reads no file, so that each can have it.

import { DOCUMENT } from './documents.js';

// The type of a setting that chooses a post, and the kind of a post's field that chooses posts by
// their IDs (ADR 0088).
export const POST = 'post';

// The type of a post's field that holds a moment, a day and a time of day, written in UTC as the
// post's own date is, where one of the type `date` holds a day with no zone (ADR 0083, ADR 0089).
export const MOMENT = 'moment';

// Whether a post's field, as read, is a field of the site's own: a value, `meta`, a choice of
// documents or a choice of posts, each with the label the site gives it. A built-in type takes no
// choice of documents (site-description.js, typeOf()).
export const isOwnField = (field) => field?.kind === 'meta' || field?.kind === DOCUMENT || field?.kind === POST;
