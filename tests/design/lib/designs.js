// The designs the drawn tests draw in: Konzilo's default design, and small variants of it.

import { MODES, SHADOWS } from '../../../src/design/format.js';
import { testDesign } from '../../lib/design.js';

/**
 * The default design with what a test changes.
 * @param {{ settings?: object, values?: object }} [changed] Settings by component, and values by custom property.
 */
export function designWith({ settings, values = {} } = {}) {
  const design = testDesign(settings);
  return { ...design, values: { ...design.values, ...values } };
}

// The values of a design that casts no shadow.
export const NO_SHADOWS = Object.freeze(Object.fromEntries(SHADOWS.flatMap((level) => MODES.map((mode) => [`--kz-shadow-${level}-${mode}`, 'none']))));

// A picture of one colour, of its own size, as an address.
export const picture = (width, height, fill = '#8a8') => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${fill}"/></svg>`)}`;
