// Where the design puts a part on a plate of its own, the site writes the Surface this gives, since a stylesheet cannot
// put one on an element (docs/spec/directives.md, How the design reads content). Each part has its plate, and another
// where the band around it would not let the plate stand out from its ground: a band of the plate's own kind, and for a
// part on the raised grey every coloured band too (plates.md, A plate finds its ground).

// Every coloured band: the tint, the brand band and the accent band of every brand colour (plates.md, Every brand
// colour's plates). The raised grey is as light as a tint, so only its hue would tell it from one, and it is duller
// than a dark band's own white; the page's plate stands off both (the owner, 2026-12-07, issue #66). A kind the design
// does not have is never a ground.
export const COLOURED_GROUNDS = Object.freeze(['tint', 'brand', 'accent'].flatMap((kind) => [kind, `${kind}-secondary`, `${kind}-tertiary`]));

// Each part's plate, the other plate, and the grounds besides its plate's own kind on which it takes the other.
const PART_SURFACES = Object.freeze({
  'link-card': ['raised', 'page', COLOURED_GROUNDS],
  'action-card': ['tint', 'raised', []],
  'behind-card': ['picture-dark', 'picture-dark', []],
  'fact-box': ['tint', 'raised', []],
  'choice-answer': ['raised', 'page', COLOURED_GROUNDS],
  'choice-panel': ['raised', 'page', COLOURED_GROUNDS],
});

// Each part that takes another plate on some ground, as directives.md writes it, for the stylesheet to find it there.
const PART_SELECTORS = Object.freeze({
  // A card whose own heading holds its link: a link card nested in another card does not make that card one.
  'link-card': '.kz-card:has(> .kz-card-heading .kz-card-link)',
  'action-card': '.kz-card:has(.kz-actions)',
  'fact-box': '.kz-fact-box',
  'choice-answer': '.kz-choice-answer',
  'choice-panel': '.kz-choice-panel',
});

// `ground` is the Surface kind of the band around the part: left out, or undefined, for the page or a ground not known.
// An unknown part has no plate.
export function surfaceOf(part, ground) {
  if (!Object.hasOwn(PART_SURFACES, part)) return null;
  const [surface, other, grounds] = PART_SURFACES[part];
  return ground === surface || grounds.includes(ground) ? other : surface;
}

// The grounds on which a part takes another plate than the one it has alone: the ground's kind, the plate the part is
// written with where its ground is not known, the plate it turns to, and the selector of the parts that do. The
// generated core gives these parts the other plate on that ground, so a part written without its ground still stands
// off it (docs/spec/plates.md, A plate finds its ground).
export function groundPlates() {
  const rules = new Map();
  for (const [part, [surface, other, grounds]] of Object.entries(PART_SURFACES)) {
    if (surface === other) continue;
    if (!Object.hasOwn(PART_SELECTORS, part)) throw new Error(`${part} takes another plate on some ground, but has no selector`);
    for (const ground of [surface, ...grounds]) {
      const key = `${ground} ${surface} ${other}`;
      if (!rules.has(key)) rules.set(key, { ground, written: surface, surface: other, parts: [] });
      rules.get(key).parts.push(PART_SELECTORS[part]);
    }
  }
  return [...rules.values()].map(({ ground, written, surface, parts }) => ({ ground, written, surface, selector: `:is(${parts.join(', ')})` }));
}
