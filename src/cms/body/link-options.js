// A link's Open in new tab and the three marks it may carry in `rel`, nofollow, sponsored and
// user-generated, as boxes in Crepe's link tooltip, which is extended and not replaced (ADR 0030,
// ADR 0035). `noopener` and `noreferrer` are not offered, since a browser treats a new tab as
// `noopener`, and a link that holds either keeps it.

import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import { AddMarkStep } from '@milkdown/kit/prose/transform';
import { $prose } from '@milkdown/kit/utils';

import rules from '../../format/rules.json' with { type: 'json' };
import { say } from '../interface-language.js';
import { extendLinkTooltip, mappedAfter } from './link-tooltip.js';

const FORMAT_ORDER = rules.inline.a.values.rel.words;
const OFFERED = ['nofollow', 'sponsored', 'ugc'];
const NEW_TAB = rules.inline.a.values.target.values[0];

const wordsOf = (rel) => (rel ?? '').split(/\s+/).filter((word) => word !== '');

// The boxes a link's `target` and `rel` tick.
export function linkBoxes({ target, rel }) {
  const words = new Set(wordsOf(rel));
  return { newTab: target === NEW_TAB, ...Object.fromEntries(OFFERED.map((word) => [word, words.has(word)])) };
}

// A link's `target` and `rel` once its boxes say `boxes`, `link` its `target` and `rel` before.
// What no box changed stays as the link has it; a changed `rel` keeps every word no box offers, and
// holds each word once, in the format's order, with a word the format does not take last, for the
// check to speak of.
export function linkWithBoxes(link, boxes) {
  const was = linkBoxes(link);
  const target = boxes.newTab === was.newTab ? link.target : boxes.newTab ? NEW_TAB : null;
  if (OFFERED.every((word) => boxes[word] === was[word])) return { target, rel: link.rel };
  const words = new Set([...wordsOf(link.rel).filter((word) => !OFFERED.includes(word)), ...OFFERED.filter((word) => boxes[word])]);
  const ordered = [...FORMAT_ORDER.filter((word) => words.has(word)), ...[...words].filter((word) => !FORMAT_ORDER.includes(word))];
  return { target, rel: ordered.length > 0 ? ordered.join(' ') : null };
}

const BOXES = [['newTab', 'body.linkNewTab'], ['nofollow', 'body.linkNofollow'], ['sponsored', 'body.linkSponsored'], ['ugc', 'body.linkUgc']];

// The stretch of text around `pos` that one link mark covers, so that a box changes the whole
// link and not the run of it the tooltip was opened on.
function linkAround(doc, pos, type) {
  const $pos = doc.resolve(pos);
  const { parent } = $pos;
  const start = $pos.start();
  let index = $pos.index();
  const mark = type.isInSet(parent.maybeChild(index)?.marks ?? []);
  if (!mark) return null;
  let from = start;
  for (let at = 0; at < index; at += 1) from += parent.child(at).nodeSize;
  while (index > 0 && mark.isInSet(parent.child(index - 1).marks)) {
    index -= 1;
    from -= parent.child(index).nodeSize;
  }
  let to = from;
  for (let at = index; at < parent.childCount && mark.isInSet(parent.child(at).marks); at += 1) to += parent.child(at).nodeSize;
  return { from, to, mark };
}

// The boxes under the tooltip's address field, and what they hold for the link the tooltip is on.
function optionsPanel(onChange) {
  const element = document.createElement('div');
  element.className = 'konzilo-link-options';
  const inputs = {};
  for (const [name, label] of BOXES) {
    const row = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.addEventListener('change', () => onChange(name, input.checked));
    row.append(input, say(label));
    element.append(row);
    inputs[name] = input;
  }
  // Enter on a box is done, as in the address field. Escape takes one step back, to the address
  // field, where the next closes the tooltip: the field's tooltip takes Escape alone, as a dialog
  // does (field.css), and leaves Sveltia's form open.
  element.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    const address = element.parentElement?.querySelector('input.input-area');
    if (event.key === 'Escape') address?.focus();
    else address?.dispatchEvent(new KeyboardEvent('keydown', { key: event.key, bubbles: true, cancelable: true }));
  });
  return { element, show: (boxes) => BOXES.forEach(([name]) => { inputs[name].checked = boxes[name]; }) };
}

// Crepe's link tooltip with the boxes, for a feature added after it. A box changes a link the
// tooltip is on at once, as one step of the undo; for a link being made, and for one whose address
// changes, what the boxes say joins the link Crepe makes when it is done.
export function linkOptions(editor) {
  // The link the tooltip is on: { view, from, link, boxes }, `from` null for a new one, `link` its
  // `target` and `rel` as it opened.
  let open = null;
  let panel = null;
  let tooltip = null;

  const showing = () => open !== null && tooltip?.dataset.show === 'true';

  const change = (name, checked) => {
    if (open === null) return;
    open.boxes = { ...open.boxes, [name]: checked };
    const { view, from } = open;
    if (from === null) return;
    const found = linkAround(view.state.doc, from, view.state.schema.marks.link);
    if (!found) return;
    const attrs = { ...found.mark.attrs, ...linkWithBoxes(open.link, open.boxes) };
    view.dispatch(view.state.tr.removeMark(found.from, found.to, found.mark.type).addMark(found.from, found.to, found.mark.type.create(attrs)));
  };

  extendLinkTooltip(editor, {
    opened: ({ view, mark, from, tooltip: found }) => {
      panel ??= optionsPanel(change);
      if (found !== tooltip) {
        tooltip = found;
        tooltip?.append(panel.element);
      }
      const link = mark ? { target: mark.attrs.target, rel: mark.attrs.rel } : { target: null, rel: null };
      open = { view, from: mark ? from : null, link, boxes: linkBoxes(link) };
      panel.show(open.boxes);
    },
    gone: () => {
      panel?.element.remove();
      open = null;
      panel = null;
      tooltip = null;
    },
  });

  editor.use($prose(() => new Plugin({
    key: new PluginKey('konziloLinkOptions'),
    // The link Crepe makes when its tooltip is done has its address alone.
    appendTransaction(transactions, _, state) {
      if (!showing()) return null;
      const wanted = linkWithBoxes(open.link, open.boxes);
      const { link } = state.schema.marks;
      let tr = null;
      transactions.forEach((transaction, number) => {
        transaction.steps.forEach((step, index) => {
          if (!(step instanceof AddMarkStep) || step.mark.type !== link) return;
          if (step.mark.attrs.target === wanted.target && step.mark.attrs.rel === wanted.rel) return;
          const mapped = mappedAfter(transactions, number, index);
          const from = mapped(step.from, 1);
          const to = mapped(step.to, -1);
          if (from >= to) return;
          tr ??= state.tr;
          tr.removeMark(from, to, link).addMark(from, to, link.create({ ...step.mark.attrs, ...wanted }));
        });
      });
      return tr;
    },
  })));
}
