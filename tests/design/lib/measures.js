// Lengths that grow with the window, as Konzilo's designs write them, and the same worked out by hand. In px, at a text
// size of 16.

/** A length `[min, max]` in a window so many px wide: a straight line from one of 320 px to one of 1440 px. */
export const fluid = ([min, max], window) => Math.min(max, Math.max(min, min + (max - min) * (window - 320) / 1120));

const rounded = (number) => Number(number.toFixed(4));

/** The same as a value of a design. */
export const clampOf = ([min, max]) => `clamp(${min / 16}rem, ${rounded((min - (max - min) * 320 / 1120) / 16)}rem + ${rounded((max - min) / 11.2)}vw, ${max / 16}rem)`;

/** The space at each side of a page's content. */
export const MARGIN = Object.freeze([16, 48]);
