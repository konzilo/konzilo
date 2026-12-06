// The Escape of a field of chips (field.js), which Sveltia would otherwise take: Sveltia leaves the
// entry at an Escape, which it hears on the window before anything on the page does. Heard here
// first, since this is set before Sveltia starts, an Escape is the box's while it has a list to
// close or words to clear, and Sveltia's otherwise; the box is handed it by the event
// `ESCAPE_EVENT`.

export const ESCAPE_EVENT = 'konzilo-chips-escape';

let heard = false;

// Hears each Escape first, once for the page, whichever field asks.
export function takeEscapeFirst() {
  if (heard) return;
  heard = true;
  globalThis.addEventListener('keydown', (event) => {
    const box = event.target;
    if (event.key !== 'Escape' || !box?.matches?.('.konzilo-chips-input')) return;
    if (box.getAttribute('aria-expanded') !== 'true' && box.value === '') return;
    event.stopImmediatePropagation();
    event.preventDefault();
    box.dispatchEvent(new CustomEvent(ESCAPE_EVENT));
  }, { capture: true });
}
