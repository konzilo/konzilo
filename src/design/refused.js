// A refusal of a design (ADR 0100): the name its words have in the catalogues, with the values that
// fill them in (refusals.js), so that the command and the editor say the same.
//
// This module imports nothing, so that code in the browser may use it.

// The most characters told of what a design holds: a longer text is one nobody reads to its end.
const MOST_SHOWN = 200;
const shown = (value) => (typeof value === 'string' && value.length > MOST_SHOWN ? `${value.slice(0, MOST_SHOWN)}…` : value);

/** The refusal `name` with its `values`, a long text among them cut short. */
export const refusal = (name, values = {}) => ({ name, values: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, shown(value)])) });

/** What ends the reading or the saving of a design that is not taken: `refusals`, its reasons. */
export class Refused extends Error {
  constructor(refusals) {
    super(refusals.map(({ name }) => name).join(', '));
    this.name = 'Refused';
    this.refusals = refusals;
  }
}

/** Refuses a design for one reason. */
export const refuse = (name, values) => {
  throw new Refused([refusal(name, values)]);
};
