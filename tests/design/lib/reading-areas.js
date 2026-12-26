// Designs whose windows have two columns in a reading area from different widths, and what room each has for the second.

import { designWith } from './designs.js';
import { clampOf, fluid, MARGIN } from './measures.js';

const ASIDE = 224;

// The default design, narrow, wide and in between, with little space and much, one whose content is never wide enough,
// and one whose content is wide enough only until the gap has grown.
export const READING_AREAS = Object.freeze({
  default: { narrow: 720, wide: 1200, gap: [40, 50] },
  small: { narrow: 480, wide: 800, gap: [16, 20] },
  large: { narrow: 960, wide: 1800, gap: [48, 60] },
  measure: { narrow: 560, wide: 1440, gap: [29, 36] },
  never: { narrow: 720, wide: 900, gap: [40, 50] },
  bounded: { narrow: 720, wide: 1003, gap: [48, 60] },
});

export const readingDesign = ({ narrow, wide, gap }) => designWith({ values: {
  '--kz-layout-narrow': `${narrow / 16}rem`, '--kz-layout-wide': `${wide / 16}rem`, '--kz-layout-aside-min': `${ASIDE / 16}rem`,
  '--kz-layout-side-margin': clampOf(MARGIN), '--kz-space-column-gap': clampOf(gap),
} });

/** The room a window of so many px leaves an aside past its least width; negative where the two columns do not fit. */
export const roomAt = ({ narrow, wide, gap }, window) => Math.min(window - 2 * fluid(MARGIN, window), wide) - fluid(gap, window) - narrow - ASIDE;

/** The windows, in rem, from which two columns fit, and to which where they stop fitting: `[{ from, to }]`. */
export function windowsOf(area) {
  const windows = [];
  let fits = false;
  // Every window wide enough, from a phone to a very wide screen, in steps of a hundredth of a rem.
  for (let window = 320; window <= 3200; window += 0.16) {
    const now = roomAt(area, window) >= 0;
    if (now && !fits) windows.push({ from: window / 16, to: null });
    if (!now && fits) windows.at(-1).to = window / 16;
    fits = now;
  }
  return windows;
}
