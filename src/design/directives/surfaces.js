// Where a part stands on a plate of its own, it is written with the Surface this gives, since a stylesheet cannot put one
// on an element. Each part has its plate, and another where the band around it would not let the plate stand out from its
// ground: a band of the plate's own kind, and for a part on the raised grey every coloured band too. A part written
// without knowing its ground is given the other plate by surfaces.css.

// Every coloured band: the tint, the brand band and the accent band of every brand colour. The raised grey is as light as
// a tint, so only its hue would tell it from one, and it is duller than a dark band's own white; the page's plate stands
// off both.
const COLOURED_GROUNDS = Object.freeze(['tint', 'brand', 'accent'].flatMap((kind) => [kind, `${kind}-secondary`, `${kind}-tertiary`]));

// Each part's plate, the other plate, and the grounds besides its plate's own kind on which it takes the other.
const PART_SURFACES = Object.freeze({
  'link-card': ['raised', 'page', COLOURED_GROUNDS],
  'action-card': ['tint', 'raised', []],
  'behind-card': ['picture-dark', 'picture-dark', []],
  'fact-box': ['tint', 'raised', []],
  sidenote: ['tint', 'raised', []],
  'choice-answer': ['raised', 'page', COLOURED_GROUNDS],
  'choice-panel': ['raised', 'page', COLOURED_GROUNDS],
});

// `ground` is the Surface kind of the band around the part: left out, or undefined, for the page or a ground not known.
// An unknown part has no plate.
export function surfaceOf(part, ground) {
  if (!Object.hasOwn(PART_SURFACES, part)) return null;
  const [surface, other, grounds] = PART_SURFACES[part];
  return ground === surface || grounds.includes(ground) ? other : surface;
}
