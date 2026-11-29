// How the field extends Crepe's link tooltip, which it never replaces (ADR 0030): each feature that
// adds to the tooltip is told when the tooltip opens on a link, finds Crepe's tooltip beside the
// editor, listens on it while it is there, and lets go of it when the editor goes. A feature that
// changes the link Crepe makes reads the steps of the transactions that make it, each mapped through
// what comes after it.

import { linkEditTooltip, linkTooltipAPI } from '@milkdown/kit/component/link-tooltip';
import { editorViewCtx } from '@milkdown/kit/core';

// Extends the tooltip of `editor`. `opened({ view, mark, from, to, tooltip })`: the tooltip has
// opened on the link at `from`…`to`, `mark` null for a new one, `tooltip` Crepe's element.
// `made(view)`: the editor's tooltip is made, as the editor opens. `gone()`: the editor and its
// tooltip are gone. `listeners`: each [type, listener, capture] heard on the tooltip.
export function extendLinkTooltip(editor, { opened, made = () => {}, gone = () => {}, listeners = [] }) {
  let tooltip = null;

  const listenOn = (element) => {
    for (const [type, listener, capture = false] of listeners) tooltip?.removeEventListener(type, listener, capture);
    tooltip = element;
    for (const [type, listener, capture = false] of listeners) tooltip?.addEventListener(type, listener, capture);
  };

  const open = (view, mark, from, to) => {
    // Crepe's tooltip stands beside the editor, in the element that holds it.
    const found = view.dom.parentElement?.querySelector(':scope > .milkdown-link-edit') ?? null;
    if (found !== tooltip) listenOn(found);
    opened({ view, mark, from, to, tooltip });
  };

  editor.config((ctx) => {
    ctx.update(linkTooltipAPI.key, (api) => ({
      ...api,
      addLink: (from, to) => {
        api.addLink(from, to);
        open(ctx.get(editorViewCtx), null, from, to);
      },
      editLink: (mark, from, to) => {
        api.editLink(mark, from, to);
        open(ctx.get(editorViewCtx), mark, from, to);
      },
    }));
    ctx.update(linkEditTooltip.key, (spec) => ({
      ...spec,
      view: (view) => {
        const inner = spec.view(view);
        made(view);
        return {
          update: (...args) => inner.update?.(...args),
          destroy: () => {
            inner.destroy?.();
            listenOn(null);
            gone();
          },
        };
      },
    }));
  });
}

// Where a position before the step at `index` of `transactions[number]` is once every later step,
// of that transaction and of those after it, has been made: (pos, assoc) gives it.
export function mappedAfter(transactions, number, index) {
  const later = [transactions[number].mapping.slice(index + 1), ...transactions.slice(number + 1).map(({ mapping }) => mapping)];
  return (pos, assoc) => later.reduce((at, mapping) => mapping.map(at, assoc), pos);
}
