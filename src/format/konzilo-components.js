// Konzilo's own components (ADR 0100), the directives a body may hold on every site, as the data the format's reader,
// the intake and the editor read them by: each declared as a site declares a component of its own
// (format/components.js), with the check of what it holds, and the presentations of a post list, each declared as a
// site declares one. Nothing here uses Node, so the editor runs the check in the browser.
//
// What draws them is src/design/render/, by the same names.

import components from './konzilo-components.json' with { type: 'json' };
import presentations from './konzilo-components/presentations.json' with { type: 'json' };
import { freeze } from '../checks.js';

export { check } from './konzilo-components/checks.js';

/** The components, by name, each `{ label, form, body, attributes, questions, reasons }`. */
export const KONZILO_COMPONENTS = freeze(components);

/** The presentations of a post list, by name, each `{ label, options }`. */
export const KONZILO_PRESENTATIONS = freeze(presentations);

/** The components, by name, that a type whose body stands in one column of text offers; one whose body stands in bands
 *  offers them all. */
export const COLUMN_COMPONENTS = Object.freeze(['aside', 'callout', 'sidenote', 'list', 'accordion', 'tabs', 'choice', 'small']);
