// The name of the slot through which a container's component is given the block at `index`
// among the nodes at the top of its tree, `content.children`: `block-0`, `block-1` and on. A
// node that is no block, text of whitespace alone or a comment, takes its index and has no slot.
// The body gives the slots by it (directives.js), and Konzilo's components ask for them by it
// (../design/render/render.js). It imports nothing.
export const blockSlot = (index) => `block-${index}`;
