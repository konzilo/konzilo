// A block's slot as Body.astro hands it to a container's component (ADR 0068). Astro hands the
// arguments a component renders a slot with, `Astro.slots.render(name, [place])`, to a function
// that is the one expression of the slot's template. Its compiler gives the default slot a template
// of that function alone, but a named slot only as an element, `<x slot={name}>{(place) => …}</x>`,
// whose template holds the element's tags around the function, and Astro renders those tags where
// the component renders the slot with no argument, by `<slot name>` or Astro.slots.render(name).
// bareSlots() takes the slots the compiler gives for a list of such elements, each element mapped
// to `{ [name]: (result) => template }`, and gives them as one object of slots, each a template of
// the same expressions with nothing between them, as the default slot's, so that a slot rendered
// with no argument is its content alone, and one rendered with an argument hands it on as before.
// The compiler makes that object of an element only where the element is what a function in the
// list's expression returns, so a component is handed its block slots as
//
//   <Component>{bareSlots(blocks.map(({ slot }) => <konzilo slot={slot}>{(place) => …}</konzilo>))}</Component>
//
// The template is made by renderTemplate() of astro/runtime/server/index.js, the module every
// component Astro compiles renders its templates with. Astro calls that module internal, so a lift
// of Astro is checked by this module's tests and tests/block-place.test.js.
import { renderTemplate } from 'astro/runtime/server/index.js';

export const bareSlots = (slotted) => Object.fromEntries(slotted.flatMap(Object.entries).map(([name, slot]) => [name, (result) => {
  const { expressions } = slot(result);
  return renderTemplate(expressions.map(() => '').concat(''), ...expressions);
}]));
