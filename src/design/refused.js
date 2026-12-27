// A refusal of a design (ADR 0100): the name its words have in the catalogues, with the values that
// fill them in (refusals.js), so that the command and the editor say the same.
//
// This module imports nothing, so that code in the browser may use it.

/** The refusal `name` with its `values`. */
export const refusal = (name, values = {}) => ({ name, values });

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
