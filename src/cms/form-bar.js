// What the core puts in a form's bar, before its Save. The patched Sveltia hands the place as it
// draws the bar, `konziloFormBar`: the word of a save under way, which stands just before Save
// (patches.json). Each thing that stands there puts itself before that word, in the order of
// `at`, the lower first, so that the highest stands nearest Save.

const places = [];

// `place(afterIt)`: puts something before `afterIt`, the element handed. `at`: its place among
// what stands there.
export function inFormBar(place, at = 0) {
  places.push({ place, at });
  places.sort((one, other) => one.at - other.at);
  globalThis.konziloFormBar = (afterIt) => {
    for (const one of places) one.place(afterIt);
  };
}
