// What marks a refused block on a page of the live preview (ADR 0032): the gate writes it into
// the page of a draft drawn with blocks of its body stood in for (refused-draft.js), in the pane's
// frame and in a tab alike. Over each such block, found by its mark, `data-konzilo-block`, it
// draws a layer of the core's own, in a shadow tree the site's styles do not reach: a dashed red
// line round the block, the block blurred where it is drawn as it last looked, or a hatched
// stand-in of a fixed height where it never was, and on it one small label that says how many
// refusals the block holds, and nothing else. A site's design draws none of this, and its
// selectors find on the page what they find on the public site.
//
// In the pane, a click on a marked block tells the pane which block, as a click on any block of
// the page does (preview-link.js), and the pane tells the page which block is selected in the
// field: the line round a marked block is whole while the selected block is that block or stands
// in it. The pane says too how much smaller than laid out it draws the page, so that the label and
// the line are as large to the eye in a narrow pane as in a wide one, and which interface language
// its editor reads. It is in no build of the site: never on the public site and never in a share
// link's build.

import { CATALOGUES, interfaceLanguageTag, text } from '../catalogues.js';
import { markOfPath } from '../cms/preview/marked-blocks.js';
import { PLACE_MESSAGE, READY_MESSAGE, SELECTED_MESSAGE } from '../cms/preview/paths.js';

// What the page is given to mark the blocks `marked`, as the preview's runner gives them: each
// block by its mark on the page, with how many refusals it holds and whether it is drawn as it
// last looked; the label's words in each interface language, of which `language` is the one to
// begin in; and what the page and the pane know their messages by.
export function refusedMarksOf({ marked, language }) {
  return {
    marks: marked.map(({ path, count, before }) => ({ block: markOfPath(path), count, before })),
    language,
    words: Object.fromEntries(Object.keys(CATALOGUES).map((one) => [one, {
      tag: interfaceLanguageTag(one),
      one: text(one, 'previewTab.problems.one', { count: '{count}' }),
      other: text(one, 'previewTab.problems.other', { count: '{count}' }),
    }])),
    place: PLACE_MESSAGE,
    selected: SELECTED_MESSAGE,
    ready: READY_MESSAGE,
  };
}

// The script that marks the blocks, which holds all it needs, and nothing in it can end the
// element it stands in. Its texts are ASCII, every other character escaped.
const escaped = (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`;
export const refusedMarksScript = (given) => `(${refusedMarks})(${JSON.stringify(given).replace(/[<\u0080-￿]/g, escaped)});`;

// A page of the site with the marks `given` in it, last in its body.
export function withRefusedMarks(html, given) {
  const script = `<script>${refusedMarksScript(given)}</script>`;
  const at = html.toLowerCase().lastIndexOf('</body');
  return at === -1 ? `${html}${script}` : `${html.slice(0, at)}${script}${html.slice(at)}`;
}

// The marks themselves, run in the page.
export function refusedMarks(given) {
  if (!document.body || document.querySelector('konzilo-preview-marks')) return;

  const framed = window.parent !== window;
  const PATH = /^\d+(?:\.\d+)*$/;
  // How tall what stands in for a block never drawn is, in the page's own pixels.
  const STAND_IN_HEIGHT = 192;
  const TRIANGLE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5 15 14H1z" fill="#c53030"/><path d="M8 6v4M8 11.7v.3" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg>';

  let language = Object.hasOwn(given.words, given.language) ? given.language : Object.keys(given.words)[0];
  let scale = 1;
  let selected = null;

  const within = (block, outer) => block === outer || block.startsWith(`${outer}.`);
  const elementsOf = (block) => [...document.querySelectorAll(`[data-konzilo-block="${block}"]`)];

  // The elements a marked block is drawn as: its own, or, where a design draws none for it, those
  // of the nearest block it stands in that has any.
  const drawnAs = (block) => {
    for (let at = block; ; at = at.slice(0, at.lastIndexOf('.'))) {
      const elements = elementsOf(at);
      if (elements.length > 0 || !at.includes('.')) return { block: at, elements };
    }
  };

  // Each block to mark, with the elements it is drawn as. Two that are drawn as one, and one
  // drawn within another, are one mark, the outer, which holds the refusals of both.
  const marks = [];
  for (const mark of given.marks) {
    const { block, elements } = drawnAs(mark.block);
    if (elements.length > 0) marks.push({ block, elements, count: mark.count, before: block === mark.block ? mark.before : true });
  }
  const outer = marks.filter((mark, at) => !marks.some((other, index) => other !== mark && within(mark.block, other.block) && (other.block !== mark.block || index < at)));
  for (const mark of outer) mark.count = marks.filter((other) => within(other.block, mark.block)).reduce((sum, other) => sum + other.count, 0);
  if (outer.length === 0) return;

  const host = document.createElement('konzilo-preview-marks');
  // Which marks the page is drawn with, for the pane to ask whether they are those it should have
  // (preview-link.js).
  host.dataset.marks = JSON.stringify(given.marks.map(({ block, count, before }) => [block, count, before]));
  host.style.cssText = 'position: absolute; left: 0; top: 0; width: 0; height: 0;';
  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = `
:host { --k: 1; }
.layer { position: absolute; z-index: 20; box-sizing: border-box; display: grid; place-items: center; margin: 0; padding: calc(12px * var(--k)); border: calc(2px * var(--k)) dashed #c53030; border-radius: calc(4px * var(--k)); background: rgba(255, 255, 255, 0.3); -webkit-backdrop-filter: blur(calc(4px * var(--k))) saturate(0.6); backdrop-filter: blur(calc(4px * var(--k))) saturate(0.6); font: inherit; color: inherit; text-align: start; -webkit-appearance: none; appearance: none; }
.layer[hidden] { display: none; }
button.layer { cursor: pointer; }
button.layer:focus-visible { outline: calc(3px * var(--k)) solid #1d4ed8; outline-offset: calc(2px * var(--k)); }
.layer[data-selected] { border-style: solid; border-width: calc(3px * var(--k)); }
.layer[data-drawn="never"] { -webkit-backdrop-filter: none; backdrop-filter: none; background: repeating-linear-gradient(135deg, #f1f1f1 0 16px, #e7e7e7 16px 32px); }
.label { position: sticky; top: calc(16px * var(--k)); bottom: calc(16px * var(--k)); box-sizing: border-box; max-width: 100%; display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: calc(8px * var(--k)); padding: calc(7px * var(--k)) calc(14px * var(--k)) calc(7px * var(--k)) calc(10px * var(--k)); border: calc(1px * var(--k)) solid #c53030; border-radius: calc(999px * var(--k)); background: #fff; color: #a12424; font: 600 calc(14px * var(--k))/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; white-space: nowrap; box-shadow: 0 calc(6px * var(--k)) calc(24px * var(--k)) rgba(0, 0, 0, 0.2); }
.label svg { display: block; width: 1.4em; height: 1.4em; }
.layer[data-small] { padding: 0; }
.layer[data-small] .label { position: absolute; top: calc(100% + 8px * var(--k)); bottom: auto; left: 0; max-width: none; }
`;
  root.append(style);

  for (const mark of outer) {
    const layer = document.createElement(framed ? 'button' : 'div');
    if (framed) layer.type = 'button';
    layer.className = 'layer';
    layer.dataset.block = mark.block;
    layer.dataset.drawn = mark.before ? 'before' : 'never';
    const label = document.createElement('span');
    label.className = 'label';
    label.innerHTML = TRIANGLE;
    mark.words = document.createElement('span');
    label.append(mark.words);
    layer.append(label);
    // A click on a marked block is a click on its block, which the pane leads to the field.
    if (framed) layer.addEventListener('click', () => window.parent.postMessage({ type: given.place, block: Number(mark.block.split('.')[0]), path: mark.block, text: '' }, '*'));
    if (!mark.before) for (const element of mark.elements) element.style.minHeight = `${STAND_IN_HEIGHT}px`;
    mark.layer = layer;
    mark.label = label;
    root.append(layer);
  }
  document.body.append(host);

  // How many refusals each marked block holds, in the interface language.
  const say = () => {
    const { tag, one, other } = given.words[language];
    const rules = new Intl.PluralRules(tag);
    for (const mark of outer) mark.words.textContent = (rules.select(mark.count) === 'one' ? one : other).replace('{count}', String(mark.count));
  };

  // The line round a marked block is whole while the block selected in the field is it or stands
  // in it.
  const light = () => {
    for (const { layer, block } of outer) layer.toggleAttribute('data-selected', selected !== null && within(selected, block));
  };

  // Where an element is drawn, one with no box of its own by what it holds.
  const boxOf = (element) => {
    const box = element.getBoundingClientRect();
    if (box.width > 0 || box.height > 0) return box;
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getBoundingClientRect();
  };

  // Each layer over its block, and where a block is lower than its label, the label under it.
  const lay = () => {
    const k = 1 / scale;
    host.style.setProperty('--k', String(k));
    const from = host.getBoundingClientRect();
    for (const { layer, label, elements } of outer) {
      const boxes = elements.map(boxOf).filter((box) => box.width > 0 || box.height > 0);
      layer.hidden = boxes.length === 0;
      if (layer.hidden) continue;
      const left = Math.min(...boxes.map((box) => box.left));
      const top = Math.min(...boxes.map((box) => box.top));
      const width = Math.max(...boxes.map((box) => box.right)) - left;
      const height = Math.max(...boxes.map((box) => box.bottom)) - top;
      Object.assign(layer.style, { left: `${left - from.left}px`, top: `${top - from.top}px`, width: `${width}px`, height: `${height}px` });
      layer.removeAttribute('data-small');
      layer.toggleAttribute('data-small', label.offsetHeight + 24 * k > height);
    }
  };

  // The editor: the window around the pane, the pane itself, or, for a window of its own, the
  // editor that opened it.
  const fromEditor = (source) => {
    try {
      return [window.parent, window.top, window.parent.opener, window.top.opener].includes(source);
    } catch {
      return source === window.parent || source === window.top;
    }
  };
  if (framed) {
    window.addEventListener('message', ({ source, data }) => {
      if (!fromEditor(source) || data?.type !== given.selected) return;
      selected = typeof data.path === 'string' && PATH.test(data.path) ? data.path : null;
      if (typeof data.scale === 'number' && data.scale > 0 && data.scale <= 1) scale = data.scale;
      if (typeof data.language === 'string' && Object.hasOwn(given.words, data.language)) language = data.language;
      say();
      light();
      lay();
    });
  }

  say();
  lay();
  window.addEventListener('resize', lay);
  window.addEventListener('load', lay);
  if (window.ResizeObserver) new ResizeObserver(lay).observe(document.body);
  document.fonts?.ready.then(lay);
  // The pane tells a page that has said it is there which block is selected.
  if (framed) window.parent.postMessage({ type: given.ready }, '*');
}
