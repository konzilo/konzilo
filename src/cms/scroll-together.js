// Two languages' forms side by side scroll together, while sync scrolling is on (ADR 0064).
//
// Sveltia's own sync scrolling lines up the field at the top of one pane with the same field in the
// other, by its `data-key-path`, and goes no deeper than its own fields: a field group, a body and
// a structure field are each one of them. Within those the core lines up the pieces it draws
// itself, each within the piece it stands in: a field group's fields, a body's blocks by their
// place among the body's blocks, the count the preview goes by too, and a structure field's rows.
// The piece at the top edge of the form scrolled is brought to the other form's top edge, as far
// down it as the edge is down its own; a piece with no counterpart in the other form moves
// nothing.
//
// A click in one form's body, or the arrows moving to another block, and a row chosen in a
// structure field, bring the block or the row of the same path into sight in the other form,
// where it is not in sight already, as they show it in the preview. The form clicked in never
// moves.
//
// A piece is an element marked `data-konzilo-line-up` with its key among the pieces beside it,
// and a field that draws pieces the marks cannot reach, the body's blocks, which ProseMirror draws,
// holds them itself (holdPieces()). A field that holds pieces is marked `data-konzilo-lines-up`.

const PIECE = 'data-konzilo-line-up';
const HOLDER = 'data-konzilo-lines-up';
const MARKED = `[${PIECE}], [${HOLDER}]`;
// What each pane scrolls, Sveltia's own: the content area in each pane's body.
const AREAS = '#first-pane-body > *, #second-pane-body > *';
// Where Sveltia looks for the field at the top of a pane, a little in from its left edge.
const IN_FROM_LEFT = 80;

const holders = new WeakMap();

// `frame`: the element a field of the core's draws its pieces in. `pieces()`, where the marks
// cannot reach them: the pieces in their order, each `{ key, element }`. `find(path)`: the element
// of the block at `path`, a body's block's place and within it, `2.1`, or null where the field has
// none.
export function holdPieces(frame, { pieces = null, find = null } = {}) {
  frame.setAttribute(HOLDER, '');
  holders.set(frame, { pieces, find });
}

// Sveltia's own setting, which the view menu turns back on with each choice.
const syncing = () => Boolean(globalThis.konziloEditorView?.current?.syncScrolling);

const areaOf = (element) => element?.closest?.(AREAS) ?? null;
const isForm = (area) => area.closest('[data-mode]')?.dataset.mode === 'edit';

// The other pane's content area, where both panes hold a language's form, else null.
function otherForm(area) {
  if (!isForm(area)) return null;
  const other = [...document.querySelectorAll(AREAS)].find((one) => one !== area);
  return other && isForm(other) ? other : null;
}

const shown = (element) => element?.nodeType === Node.ELEMENT_NODE && element.getClientRects().length > 0;

// The field of Sveltia's in `area` with the key path `keyPath`, shown.
const fieldIn = (area, keyPath) => [...area.querySelectorAll(`[data-key-path="${CSS.escape(keyPath)}"]`)].find(shown) ?? null;

// The pieces right below `here`: a holder's own, or the marked elements nearest it, through a
// holder that stands between.
function piecesBelow(here) {
  const holder = holders.get(here);
  if (holder?.pieces) return holder.pieces();
  const nearest = [...here.querySelectorAll(MARKED)].filter((one) => {
    const up = one.parentElement.closest(MARKED);
    return up === null || up === here || !here.contains(up);
  });
  const inner = nearest.find((one) => one.hasAttribute(HOLDER));
  if (inner) return piecesBelow(inner);
  return nearest.map((element) => ({ key: element.getAttribute(PIECE), element }));
}

// Each piece shown, from its top to the next one's, the last's to its bottom, so that what stands
// between two pieces goes with the one above; pieces of one key in a row, a table and its caption,
// are one.
function spansOf(pieces) {
  const spans = [];
  for (const { key, element } of pieces) {
    if (!shown(element)) continue;
    const { top, bottom } = element.getBoundingClientRect();
    const last = spans.at(-1);
    if (last?.key === key) last.bottom = Math.max(last.bottom, bottom);
    else spans.push({ key, element, top, bottom });
  }
  spans.forEach((span, at) => {
    span.end = spans[at + 1]?.top ?? span.bottom;
  });
  return spans;
}

// Where `to` scrolls to stand beside `from`: undefined where none of the core's pieces is at the
// top of `from`, which leaves it to Sveltia; null where the piece at the top has no counterpart in
// `to`, which leaves `to` where it was.
export function alignedTop(from, to) {
  if (from.scrollTop <= 0) return undefined;
  const { left, top: edge } = from.getBoundingClientRect();
  const field = from.ownerDocument.elementsFromPoint(left + IN_FROM_LEFT, edge).findLast((one) => one.matches('[data-key-path]') && from.contains(one));
  let there = field && fieldIn(to, field.dataset.keyPath);
  if (!there) return undefined;
  const viewTop = to.getBoundingClientRect().top;
  let here = field;
  let aligned;
  for (;;) {
    const at = spansOf(piecesBelow(here)).find(({ top, end }) => top <= edge && edge < end);
    if (!at) return aligned;
    const theirs = spansOf(piecesBelow(there));
    // A field that draws none of its pieces yet, a body shown as Markdown, is lined up as a whole.
    if (theirs.length === 0) return aligned;
    const match = theirs.find(({ key }) => key === at.key);
    if (!match) return null;
    aligned = to.scrollTop + match.top - viewTop + ((edge - at.top) / (at.end - at.top)) * (match.end - match.top);
    here = at.element;
    there = match.element;
  }
}

// Where `area` scrolls to show `element`, in its middle, or at its top where it is taller than the
// area; undefined where it shows it already, all of it, or some of it where it is taller, unless
// `always`. As Sveltia reveals a field.
function revealingTop(area, element, always = false) {
  const viewTop = area.getBoundingClientRect().top;
  const viewHeight = area.clientHeight;
  const { top, height } = element.getBoundingClientRect();
  const bottom = top + height;
  if (height > viewHeight) {
    if (!always && bottom > viewTop && top < viewTop + viewHeight) return undefined;
    return Math.max(0, area.scrollTop + top - viewTop);
  }
  if (!always && top >= viewTop && bottom <= viewTop + viewHeight) return undefined;
  return Math.max(0, area.scrollTop + top - viewTop - (viewHeight - height) / 2);
}

// The field in `other` that stands where `frame` stands in its own form: the field of Sveltia's of
// the same key path, and in it the pieces of the same keys, down to the holder.
function counterpartOf(frame, area, other) {
  const keys = [];
  let field = null;
  for (let at = frame.parentElement; at && at !== area; at = at.parentElement) {
    if (at.hasAttribute(PIECE)) keys.unshift(at.getAttribute(PIECE));
    if (at.matches('[data-key-path]')) field = at;
  }
  let there = field && fieldIn(other, field.dataset.keyPath);
  for (const key of keys) there = there && (piecesBelow(there).find((one) => one.key === key)?.element ?? null);
  if (!there) return null;
  return there.hasAttribute(HOLDER) ? there : there.querySelector(`[${HOLDER}]`);
}

// The element of the block or row at `path` in the field `holder`: its own way, or down its marked
// pieces, as far down as it draws them.
function blockIn(holder, path) {
  const { find } = holders.get(holder) ?? {};
  if (find) return find(path);
  let at = holder;
  for (const key of String(path).split('.')) {
    const below = piecesBelow(at).find((one) => one.key === key)?.element;
    if (!below) break;
    at = below;
  }
  return at === holder ? null : at;
}

// The form being scrolled by a person, with the wheel or a touch, as Sveltia has it: only its
// scrolling is followed, since the other's comes from following it.
let source = null;
let queued = false;

// The other form, once Sveltia has lined up its field, lined up by the core's pieces, in the same
// frame, so that it is never seen where Sveltia put it.
function scrolled({ currentTarget: area }) {
  if (area !== source || queued || !syncing()) return;
  const other = otherForm(area);
  if (!other) return;
  queued = true;
  const was = other.scrollTop;
  requestAnimationFrame(() => {
    queued = false;
    const top = alignedTop(area, other);
    if (top !== undefined) other.scrollTop = top ?? was;
  });
}

// A form scrolled by a person. Its scrolling is listened to after Sveltia's, which listens from
// when the pane is drawn, so that the core's lining up comes after Sveltia's in each frame.
function marked(event) {
  const area = areaOf(event.target);
  if (!area) return;
  source = area;
  area.removeEventListener('scroll', scrolled);
  area.addEventListener('scroll', scrolled, { passive: true });
}

// Whether the reader has asked for less motion, which a scroll then honours by jumping.
const lessMotion = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

// From the field drawn at `frame`: the block or row at `path` was clicked, or moved to, and comes
// into sight in the other form, where it is not in sight already.
export function showAlongside(frame, path) {
  const area = areaOf(frame);
  const other = area && syncing() ? otherForm(area) : null;
  const there = other && counterpartOf(frame, area, other);
  const element = there && blockIn(there, path);
  if (!element || revealingTop(other, element) === undefined) return;
  // After Sveltia's own showing of the field focused, two frames on, so that this one comes last.
  requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!element.isConnected || !syncing()) return;
    // The form clicked in is the one scrolled, for Sveltia too, which then never moves it after
    // the other: a wheel of no distance, which Sveltia hears as a person's.
    area.dispatchEvent(new WheelEvent('wheel'));
    other.scrollTo({ top: revealingTop(other, element, true), behavior: lessMotion() ? 'instant' : 'smooth' });
  })));
}

globalThis.document?.addEventListener('wheel', marked, { capture: true, passive: true });
globalThis.document?.addEventListener('touchstart', marked, { capture: true, passive: true });
