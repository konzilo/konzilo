// The block handle (ADR 0030): Crepe's two buttons, *add* above *drag*, standing in the room
// between the form's edge and the field's text, over the form's margin, the frame and the text's
// padding, its top level with its block, so that the field lines up with the form's other fields
// and the handle covers no letter. It shows for the block under the pointer, as Crepe has it, and
// for the block the cursor is in, as on a touch screen, where nothing hovers; it goes once neither
// the pointer is over the field nor the cursor in it.
//
// Crepe's block service is what knows the block a handle is for, and moves and adds from it: the
// cursor's block is handed to it as the pointer's is, by the height of a point on it.

import { blockServiceInstance } from '@milkdown/kit/plugin/block';
import { NodeSelection, Plugin, PluginKey } from '@milkdown/kit/prose/state';
import { $prose } from '@milkdown/kit/utils';

// Between the handle and the text's first letter.
const GAP = 4;
// How long the pointer may be off the field, crossing from the text to the handle, before the
// handle goes.
const LEAVING = 400;

// Where the handle stands: before the text, where its padding starts it, whatever block, at
// whatever depth, it is for, and its top at its block's, however short the block.
export const handlePlace = {
  getOffset: () => GAP,
  getPlacement: () => 'left-start',
  getPosition: ({ active, editorDom }) => {
    const left = editorDom.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(editorDom).paddingLeft);
    const { top, bottom, height } = active.el.getBoundingClientRect();
    return { x: left, y: top, left, right: left, top, bottom, width: 0, height };
  },
};

const handleOf = (view) => view.dom.parentElement?.querySelector(':scope > .milkdown-block-handle') ?? null;
const dragging = (view) => view.dragging !== null || view.dom.dataset.dragging === 'true';

// The handle at the block the cursor is in, and gone when the field is left.
export const handleAtCursor = $prose((ctx) => new Plugin({
  key: new PluginKey('KONZILO_HANDLE_AT_CURSOR'),
  view(view) {
    const field = view.dom.parentElement ?? view.dom;
    let frame = 0;
    let timer = 0;

    const hide = () => {
      const handle = handleOf(view);
      if (handle && !dragging(view)) handle.dataset.show = 'false';
    };
    // A chosen block, such as one the handle chose as a drag starts, is where the handle stands.
    const show = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const { selection } = view.state;
        if (!view.hasFocus() || !view.editable || view.composing || dragging(view) || selection instanceof NodeSelection) return;
        const { top, bottom } = view.coordsAtPos(selection.head);
        ctx.get(blockServiceInstance.key).mousemoveCallback(view, { clientY: (top + bottom) / 2 });
      });
    };
    const left = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!view.hasFocus() && !field.matches(':hover')) hide();
      }, LEAVING);
    };
    const entered = () => clearTimeout(timer);
    const blurred = () => {
      if (!field.matches(':hover')) hide();
    };

    field.addEventListener('pointerleave', left);
    field.addEventListener('pointerenter', entered);
    view.dom.addEventListener('focus', show);
    // Crepe takes the handle away at every key, and a key that leaves the cursor where it was
    // changes nothing to bring it back by.
    view.dom.addEventListener('keydown', show);
    view.dom.addEventListener('blur', blurred);
    return {
      update(_, previous) {
        if (!previous.selection.eq(view.state.selection) || !previous.doc.eq(view.state.doc)) show();
      },
      destroy() {
        cancelAnimationFrame(frame);
        clearTimeout(timer);
        field.removeEventListener('pointerleave', left);
        field.removeEventListener('pointerenter', entered);
        view.dom.removeEventListener('focus', show);
        view.dom.removeEventListener('keydown', show);
        view.dom.removeEventListener('blur', blurred);
      },
    };
  },
}));
