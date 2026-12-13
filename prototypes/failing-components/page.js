// PROTOTYPE, throwaway. How the structure field and the preview show a failing component, on
// the demo's Swedish start page.
// The field is the real one, the refusals are the site's own, from serve.js, and the preview is the
// built page, which is never drawn again.

import { useBodyStyles } from '../../src/cms/body/body-styles.js';
import { useComponents } from '../../src/cms/body/components.js';
import { useInterfaceLanguage } from '../../src/cms/interface-language.js';
import { PLACE_EVENT, SHOW_EVENT } from '../../src/cms/preview/paths.js';
import { mountStructureField } from '../../src/cms/structure/field.js';
import { startComments } from './comments.js';
import { layoutOf } from './layout.js';
import { fixed, placeOnPage, problemsIn, sameBlocks, treeOf } from './problems.js';
import { ATTRIBUTE_LABELS, COMPONENT_LABELS, say } from './swedish.js';
import { caretLine, lineTop, markdown, rowsTo, selectIn, tree } from './marks.js';
import './page.css';

const TAG = 'konziloPrototype';
const WIDTH = 1280;

// A fault an editor could make, put into the body as they would have written it.
const PLANTS = {
  cards: (body) => body.replace(':::cards{markers="1"}', ':::cards{markers="1" type="steg"}'),
  section: (body) => body.replace('::::section{surface="brand"}', '::::section{surface="brand" bakgrund="mork"}'),
  actions: (body) => body.replace(/^- (\[Se hur ett projekt går till\]\([^)]*\))$/m, '- **$1**'),
  cta: (body) => body.replace('::::section{surface="brand"', ':::section{surface="accent" type="cta"}\n\nNy text\n\n:::\n\n::::section{surface="brand"'),
};

const el = (tag, attrs = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value !== null && value !== undefined && value !== false) node.setAttribute(key, value === true ? '' : value);
  }
  for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) node.append(kid);
  return node;
};

const data = await (await fetch('/__data')).json();
const components = Object.fromEntries(Object.entries(data.components).map(([name, component]) => [name, {
  ...component,
  label: COMPONENT_LABELS[name] ?? component.label,
  attributes: Object.fromEntries(Object.entries(component.attributes ?? {}).map(([attribute, setting]) => [attribute, { ...setting, label: ATTRIBUTE_LABELS[attribute] ?? setting.label }])),
}]));
useInterfaceLanguage(data.language);
useComponents(components);
useBodyStyles(null);

const drawn = treeOf(data.body);
let value = PLANTS.cta(PLANTS.cards(data.body));
let scale = 1;
let ready = false;
let known = new Set();
let showNew = true;

// The page: the editor's bar, the field, the preview's pane, and the prototype's own bar.
const host = el('div', { class: 'kp-field' });
const frameOfPreview = el('iframe', { title: 'Förhandsvisning', src: data.preview });
const stale = el('p', { class: 'kp-stale', hidden: true }, say('chrome.stale'));
const pane = el('div', { class: 'kp-pane' }, frameOfPreview);
// The editor's bar says that the page has faults, and how many, beside its buttons: a draft can
// be saved with them, to go on with, and the page cannot be published until they are put right.
// The count leads to each fault in turn.
const WARNING = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5 15 14H1z" fill="#c53030"/><path d="M8 6v4M8 11.7v.3" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg>';
const faultsWords = el('span', {});
const faults = el('button', { type: 'button', class: 'kp-faults', hidden: true, title: say('chrome.nextFault'), onclick: () => {
  const at = context.problems.findIndex((problem) => problem.key === context.current);
  const next = context.problems[(at + 1) % context.problems.length];
  if (next) context.pick(next);
} });
faults.innerHTML = WARNING;
faults.append(faultsWords);
const publish = el('button', { type: 'button', class: 'kp-save' }, say('chrome.publish'));
function tellFaults() {
  const n = context.problems.reduce((sum, problem) => sum + problem.messages.length, 0);
  faults.hidden = n === 0;
  faultsWords.textContent = n === 1 ? say('chrome.faults.one') : say('chrome.faults.many', { n });
  publish.disabled = n > 0;
  publish.title = n > 0 ? say('chrome.noPublish') : '';
}

const plant = el('select', { 'aria-label': say('chrome.plant'), title: say('chrome.plantHelp'), onchange: (event) => {
  const chosen = event.target.value;
  event.target.value = '';
  if (chosen === 'reset') write(data.body);
  else if (chosen) {
    showNew = true;
    write(PLANTS[chosen](value));
  }
} }, el('option', { value: '' }, say('chrome.plant')), Object.keys(PLANTS).map((name) => el('option', { value: name }, say(`plant.${name}`))), el('option', { value: 'reset' }, say('chrome.reset')));
document.body.append(
  el('header', { class: 'kp-top' }, el('span', { class: 'kp-back-link' }, '‹ Sidor'), el('strong', {}, say('chrome.title')), el('span', { class: 'kp-chip' }, 'Svenska'), el('span', { class: 'kp-grow' }), faults, el('button', { type: 'button', class: 'kp-draft' }, say('chrome.draft')), publish),
  el('main', { class: 'kp-panes' }, el('section', { class: 'kp-form' }, el('div', { class: 'kp-label' }, 'Brödtext'), host), el('section', { class: 'kp-preview' }, stale, pane)),
  el('div', { class: 'kp-switcher' },
    plant,
    el('span', { class: 'kp-note' }, say('chrome.note'))),
);

// The frame last gone to, which glows for a moment: { key, at }.
let glow = null;
const GLOW = 1800;

// A block's row put at the top of what the form's pane shows, under the field's own top, which
// stays there.
function toTop(problem) {
  const scroller = document.querySelector('.kp-form');
  const settle = () => {
    const { rows } = rowsTo(context.frame, problem.path);
    const row = rows.at(-1);
    if (!row) return;
    const top = context.frame.querySelector('.konzilo-tree-top').getBoundingClientRect().bottom;
    scroller.scrollTo({ top: scroller.scrollTop + row.getBoundingClientRect().top - top - 8, behavior: 'smooth' });
  };
  // After the field has drawn the selection and brought it into sight its own way, and once more
  // when everything drawn since has taken its room.
  setTimeout(settle, 30);
  setTimeout(settle, 450);
}

const context = {
  frame: null,
  problems: [],
  marked: [],
  // The block selected in the tree, and the one the caret is in in the Markdown, each by its
  // place in the tree: what the one view hands the other when the field is switched between them.
  selected: null,
  caretPath: null,
  components,
  current: null,
  // To a failing block, from the pane the way to it was taken in: that pane lies still, and the
  // other brings the block into sight and lights its frame for a moment. In the field, the block
  // is selected and its row put at the top of what is in sight, or its text selected in the
  // Markdown; a way taken in the field moves the field too, the block being elsewhere in it.
  pick(problem, from = 'editor') {
    context.current = problem.key;
    glow = { key: problem.key, at: performance.now() };
    const textarea = context.frame.querySelector('.konzilo-tree-source');
    if (textarea) {
      selectIn(textarea, problem);
      decorate();
    } else {
      globalThis.dispatchEvent(new CustomEvent(PLACE_EVENT, { detail: { path: problem.key } }));
      toTop(problem);
    }
    if (from !== 'preview') tell({ type: 'show', key: marked(problem), glow: true });
  },
  // In the Markdown, the caret stays in the block that was mended, on the line it opens on, so
  // that what is still wrong with it goes on being told under the text.
  fix(problem, apply) {
    write(fixed(value, apply), problem.key.split('.').map(Number));
  },
};

const field = mountStructureField(host, {
  value,
  changed: (next) => {
    value = next;
    check();
  },
  key: 'prototype-failing-components',
  forms: data.forms,
  editable: {},
  elements: data.elements,
});
context.frame = field.frame;

// A value from outside the field, a planted fault or a fix, as if the editor had written it.
// A textarea given a value puts its caret at the end and may lose where it was scrolled to, so
// both are put back: the caret on the block at `stay`, where one is given.
function write(next, stay = null) {
  value = next;
  field.setValue(next);
  const textarea = context.frame.querySelector('.konzilo-tree-source');
  if (textarea) {
    const top = textarea.scrollTop;
    textarea.value = next;
    textarea.scrollTop = top;
    if (stay) caretTo(textarea, stay, { still: true });
  }
  check();
}

// The two views of the field keep to the same block. Into the Markdown, the caret is put on the
// block that was selected in the tree, and its line in the middle of what is in sight; back in
// the tree, the block the caret was in is selected.
let shown = 'tree';
const heard = new WeakSet();
function caretTo(textarea, path, { still = false } = {}) {
  const layout = layoutOf(textarea.value);
  const block = layout.where(path);
  if (!block) return;
  const at = layout.offsetOf(block.line);
  textarea.focus({ preventScroll: true });
  textarea.setSelectionRange(at, at);
  // What is told of the block under the text takes its room first, and then the line is put in
  // the middle of what is left; a text that is to lie still moves only if the line is out of sight.
  textarea.dispatchEvent(new Event('kp-caret'));
  const y = lineTop(textarea, block.line) - textarea.scrollTop;
  if (still && y >= 0 && y < textarea.clientHeight - 40) return;
  textarea.scrollTop = Math.max(0, lineTop(textarea, block.line) - textarea.clientHeight / (still ? 3 : 2));
}
function keepPlace(textarea) {
  const now = textarea ? 'markdown' : 'tree';
  if (textarea && !heard.has(textarea)) {
    heard.add(textarea);
    const note = () => {
      context.caretPath = layoutOf(textarea.value).pathAt(caretLine(textarea));
      tellActive();
    };
    for (const event of ['keyup', 'click', 'input', 'kp-caret']) textarea.addEventListener(event, note);
  }
  if (!textarea) context.selected = selectedPath() ?? context.selected;
  if (now === shown) return;
  shown = now;
  if (textarea) {
    context.caretPath = null;
    if (context.selected) caretTo(textarea, context.selected);
  } else if (context.caretPath) {
    // Once the field has drawn its tree, since it draws it again for the block it is given.
    const path = context.caretPath.join('.');
    setTimeout(() => globalThis.dispatchEvent(new CustomEvent(PLACE_EVENT, { detail: { path } })), 0);
  }
}

// The marks, drawn again over the field: after each check, and after the field has
// drawn itself, which it does whenever a block is selected, opened or moved.
const watcher = new MutationObserver(() => decorate());
function decorate() {
  watcher.disconnect();
  const { frame } = context;
  for (const made of frame.querySelectorAll('[data-kp]')) if (!made.closest('.kp-md, .kp-status')) made.remove();
  for (const name of ['kp-bad', 'kp-outer', 'kp-glow', 'kp-field-bad']) for (const marked of frame.querySelectorAll(`.${name}`)) marked.classList.remove(name);
  const textarea = frame.querySelector('.konzilo-tree-source');
  if (!textarea) for (const left of frame.querySelectorAll('.kp-md, .kp-status')) left.remove();
  if (textarea) markdown(context, textarea);
  else tree(context);
  // The frame gone to glows, from where its glow had come to if the field drew itself meanwhile.
  const since = glow ? performance.now() - glow.at : GLOW;
  if (!textarea && since < GLOW) {
    const { rows, exact } = rowsTo(frame, glow.key.split('.').map(Number));
    if (exact) {
      rows.at(-1).classList.add('kp-glow');
      rows.at(-1).style.animationDelay = `${-since}ms`;
    }
  }
  keepPlace(textarea);
  tellActive();
  watcher.observe(frame, { childList: true });
}

// The failing blocks as the preview draws them: one mark for each place on the page, a block in
// a new block marked on that block. The page says only how many faults the component has, so
// that the marks on it add up to the count in the editor's bar; what each fault is, the editor
// tells.
let marks = [];
const marked = (problem) => marks.find((mark) => mark.keys.includes(problem.key))?.key ?? problem.key;
function marksOf(problems) {
  const now = treeOf(value);
  const places = new Map();
  for (const problem of problems) {
    const place = placeOnPage({ path: problem.pagePath }, drawn, now);
    if (!place) continue;
    const id = JSON.stringify(place);
    // A new block at the top of the body is named, whichever block within it fails.
    const named = place.state === 'new' && place.top === undefined ? components[now.children[problem.path[0]]?.name]?.label ?? problem.componentLabel : problem.componentLabel;
    if (!places.has(id)) places.set(id, { key: problem.key, keys: [], place, newLabel: say('preview.newLabel', { label: named }), n: 0, hint: say('preview.hint'), block: place.state === 'new' && place.top === undefined ? [problem.path[0]] : problem.pagePath.slice(0, 2) });
    places.get(id).keys.push(problem.key);
    places.get(id).n += problem.messages.length;
  }
  return [...places.values()].map((mark) => ({ ...mark, title: mark.n === 1 ? say('faults.one') : say('faults.many', { n: mark.n }) }));
}

const tell = (message) => {
  if (ready) frameOfPreview.contentWindow.postMessage({ [TAG]: true, ...message }, '*');
};
// The block selected in the field, by its place in the tree as it is drawn.
function selectedPath() {
  const path = [];
  for (let item = context.frame.querySelector('.konzilo-tree-row[data-selected="true"]')?.parentElement; item?.matches('li'); item = item.parentElement.closest('li')) path.unshift([...item.parentElement.children].indexOf(item));
  return path.length > 0 ? path : null;
}
// The component the page marks that the selected block is, or is within: its line on the page is
// whole while one is there. In the Markdown, the block is the one the caret is in.
function tellActive() {
  const path = context.frame.querySelector('.konzilo-tree-source') ? context.caretPath : selectedPath();
  const mark = path ? marks.find((one) => one.block.every((step, at) => path[at] === step)) : null;
  tell({ type: 'active', key: mark?.key ?? null });
}
const tellMarks = () => {
  tell({ type: 'marks', scale, marks });
  tellActive();
};

let timer = null;
let asked = 0;
function check() {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const mine = (asked += 1);
    const answer = await (await fetch('/__check', { method: 'POST', body: value })).json();
    if (mine !== asked) return;
    context.problems = problemsIn(answer.problems, value, components);
    marks = marksOf(context.problems);
    // The blocks the page marks, for the field to mark the same ones.
    context.marked = marks.map((mark) => mark.block);
    stale.hidden = !(context.problems.length === 0 && value.trim() !== data.body.trim()) && !answer.failed;
    if (answer.failed) stale.textContent = say('chrome.checkFailed', { reason: answer.failed });
    else stale.textContent = say('chrome.stale');
    decorate();
    tellMarks();
    tellFaults();
    // A fault just planted is brought into sight, in the field and on the page.
    const fresh = context.problems.find((problem) => !known.has(problem.key));
    known = new Set(context.problems.map((problem) => problem.key));
    if (showNew && fresh) {
      showNew = false;
      context.pick(fresh);
    }
  }, 150);
}

// The pane: the page laid out at a desktop's width and shown smaller, as the real pane shows it.
new ResizeObserver(() => {
  scale = Math.min(1, pane.clientWidth / WIDTH);
  frameOfPreview.style.width = `${Math.max(WIDTH, pane.clientWidth)}px`;
  frameOfPreview.style.height = `${pane.clientHeight / scale}px`;
  frameOfPreview.style.transform = `scale(${scale})`;
  tellMarks();
}).observe(pane);

addEventListener('message', ({ data: said }) => {
  if (!said?.[TAG]) return;
  if (said.type === 'ready') {
    ready = true;
    tellMarks();
    const first = context.problems[0];
    if (first) tell({ type: 'show', key: marked(first) });
  }
  // A click on a marked component goes to that component's block in the field, from where the
  // way goes on down to the block that has the fault; in the Markdown, to its first fault.
  if (said.type === 'pick') {
    const mark = marks.find((one) => one.key === said.key);
    const block = mark?.block.join('.');
    const own = context.problems.find((one) => one.key === block);
    const problem = own ?? (mark && !context.frame.querySelector('.konzilo-tree-source') ? { key: block, path: mark.block } : context.problems.find((one) => one.key === said.key));
    if (problem) context.pick(problem, 'preview');
  }
  // A click on a part of the page that has no fault: its block is framed in the field, as the
  // real pane has it. The part is found among the blocks as they stand now.
  if (said.type === 'place') {
    const now = treeOf(value);
    const top = [...sameBlocks(drawn.children, now.children)].find(([, was]) => was === said.top)?.[0];
    if (top === undefined) return;
    const path = [top];
    const then = drawn.children[said.top].children ?? [];
    const child = said.part < 0 ? undefined : [...sameBlocks(then, now.children[top].children ?? [])].find(([, was]) => was === said.part + then.length - said.parts)?.[0];
    if (child !== undefined) path.push(child);
    const problem = context.problems.find((one) => one.key === path.join('.'));
    const textarea = context.frame.querySelector('.konzilo-tree-source');
    if (problem) context.pick(problem, 'preview');
    else if (textarea) caretTo(textarea, path);
    else globalThis.dispatchEvent(new CustomEvent(PLACE_EVENT, { detail: { path: path.join('.') } }));
  }
});

// A block selected in the tree is brought into sight on the page, as the real pane does.
addEventListener(SHOW_EVENT, ({ detail }) => {
  const path = String(detail.path).split('.').map(Number);
  const place = placeOnPage({ path }, drawn, treeOf(value));
  // A block that was never drawn is shown by its placeholder, which the page has under its mark.
  const mark = place ? marks.find((one) => JSON.stringify(one.place) === JSON.stringify(place)) : null;
  if (mark) tell({ type: 'show', key: mark.key });
  else if (place?.state === 'existing') tell({ type: 'show', key: null, place });
});

startComments({
  state: () => ({ variant: 'B', problems: context.problems.map((problem) => `${problem.crumbs} · ${say('place.line', { line: problem.line + 1 })}`) }),
  show: () => {},
  tell,
  frame: frameOfPreview,
});
decorate();
check();
