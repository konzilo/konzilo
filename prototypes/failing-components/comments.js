// PROTOTYPE, throwaway. Comments on the prototype itself, made where the thing commented on is:
// with Option held, a click on anything, in the editor or in the preview, asks for a comment on
// it. Each is kept by serve.js in comments.json with what was clicked: the variant, the view, the
// element's place in the page, its text, and the block or the line it belongs to. A numbered pin
// stays on the thing while it is in sight. A comment that has been dealt with is moved by hand,
// with what was done about it as its `answer`, to comments-done.json, and is no longer shown.

import { say } from './swedish.js';

const TAG = 'konziloPrototype';
const OWN = '.kc-pop, .kc-pins, .kc-panel, .kc-open';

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

const short = (text, length = 140) => (text ?? '').trim().replace(/\s+/g, ' ').slice(0, length);
// The thing a click is on: a drawing counts as the button or the word it is in.
const thing = (element) => {
  let at = element;
  while (at instanceof SVGElement) at = at.parentElement;
  return at;
};

// An element's place in the page, as a selector that finds it again while the page is drawn the
// same way.
function selectorOf(element) {
  const steps = [];
  for (let at = element; at && at !== document.body; at = at.parentElement) {
    const same = [...at.parentElement.children].filter((one) => one.tagName === at.tagName);
    steps.unshift(at.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(at) + 1})` : ''));
  }
  return ['body', ...steps].join(' > ');
}

// The block of the tree an element is in: its path, counted from nought, and its row's words.
function blockOf(element) {
  const item = element.closest('li.konzilo-tree-box, li.konzilo-tree-leaf');
  if (!item) return null;
  const path = [];
  for (let at = item; at; at = at.parentElement.closest('li.konzilo-tree-box, li.konzilo-tree-leaf')) path.unshift([...at.parentElement.children].indexOf(at));
  return { path: path.join('.'), row: short(item.querySelector(':scope > .konzilo-tree-row')?.innerText, 100) };
}

// What was clicked, told so that it can be found again by someone who was not there.
function targetOf(element, event) {
  const box = element.getBoundingClientRect();
  const target = {
    selector: selectorOf(element),
    trail: [],
    text: short(element.textContent),
    fx: box.width ? (event.clientX - box.left) / box.width : 0.5,
    fy: box.height ? (event.clientY - box.top) / box.height : 0.5,
  };
  for (let at = element; at && at !== document.body && target.trail.length < 7; at = at.parentElement) target.trail.push(at.tagName.toLowerCase() + [...at.classList].map((name) => `.${name}`).join(''));
  const block = blockOf(element);
  if (block) target.block = block;
  if (element.matches('textarea.konzilo-tree-source')) {
    const line = Math.max(0, Math.floor((event.clientY - box.top + element.scrollTop - 11) / 18));
    target.line = line + 1;
    target.text = short(element.value.split('\n')[line]);
  } else if (element.matches('input, select, textarea')) {
    target.text = short(element.value);
  }
  return target;
}

// The comments of the prototype. `state()`: { variant, problems }, `show(variant)` turns to a
// variant, `tell(message)` speaks to the preview, and `frame` is the preview's.
export function startComments({ state, show, tell, frame }) {
  let comments = [];
  let aimed = null;
  let over = null;
  let pop = null;

  const mode = () => (document.querySelector('.konzilo-tree-source') ? 'Markdown' : 'Struktur');
  const hover = el('div', { class: 'kc-hover', hidden: true });
  const pins = el('div', { class: 'kc-pins' });
  const panel = el('div', { class: 'kc-panel', hidden: true });
  const open = el('button', { type: 'button', class: 'kc-open', onclick: () => {
    panel.hidden = !panel.hidden;
  } });
  document.body.append(hover, pins, panel);
  const bar = document.querySelector('.kp-switcher');
  bar.querySelector('.kp-note').textContent = say('comment.hint');
  bar.querySelector('.kp-note').before(open);

  const aim = (element) => {
    aimed = element && !element.closest?.(OWN) && element !== document.body && element !== document.documentElement ? element : null;
    document.documentElement.classList.toggle('kc-aiming', Boolean(aimed));
    hover.hidden = !aimed;
    if (!aimed) return;
    const box = aimed.getBoundingClientRect();
    Object.assign(hover.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
  };

  // The element a comment was made on, if it is drawn now as it was then.
  const found = (comment) => {
    if (comment.where !== 'editor' || comment.variant !== state().variant || comment.mode !== mode()) return null;
    const element = document.querySelector(comment.target.selector);
    if (!element) return null;
    if (!element.matches('input, select, textarea') && comment.target.text && !short(element.textContent).startsWith(comment.target.text.slice(0, 30))) return null;
    return element;
  };

  const close = () => {
    pop?.remove();
    pop = null;
  };

  // The small window a comment is written in, at a place on the screen: a new one, or one made
  // before, to change or take away.
  function ask({ x, y, made = null, draft = null }) {
    close();
    const words = el('textarea', { rows: 4, placeholder: say('comment.placeholder') });
    words.value = made?.comment ?? '';
    const save = async () => {
      if (words.value.trim() === '') return;
      const sent = made ? { id: made.id, comment: words.value.trim(), changed: new Date().toISOString() } : { ...draft, id: crypto.randomUUID(), at: new Date().toISOString(), comment: words.value.trim() };
      close();
      took(await (await fetch('/__comments', { method: 'POST', body: JSON.stringify(sent) })).json());
    };
    pop = el('div', { class: 'kc-pop', role: 'dialog' },
      el('strong', {}, made ? `#${made.number}` : say('comment.new')),
      el('p', {}, short((made ?? draft).target.text, 70) || (made ?? draft).target.trail[0]),
      words,
      el('div', {},
        el('button', { type: 'button', class: 'kc-main', onclick: save }, say('comment.save')),
        el('button', { type: 'button', onclick: close }, say('comment.cancel')),
        made ? el('button', { type: 'button', class: 'kc-remove', onclick: () => remove(made) }, say('comment.remove')) : null));
    words.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        save();
      }
      if (event.key === 'Escape') close();
    });
    document.body.append(pop);
    pop.style.left = `${Math.max(8, Math.min(x, innerWidth - pop.offsetWidth - 8))}px`;
    pop.style.top = `${Math.max(8, Math.min(y + 14, innerHeight - pop.offsetHeight - 8))}px`;
    words.focus();
  }

  async function remove(comment) {
    close();
    took(await (await fetch(`/__comments?id=${comment.id}`, { method: 'DELETE' })).json());
  }

  // To a comment's place: its variant, and the thing it was made on brought into sight.
  function go(comment) {
    show(comment.variant);
    if (comment.where === 'preview') tell({ type: 'show-pin', id: comment.id });
    else requestAnimationFrame(() => found(comment)?.scrollIntoView({ block: 'center' }));
  }

  function took(list) {
    comments = list;
    open.textContent = say('comment.count', { n: comments.length });
    panel.replaceChildren(
      comments.length === 0 ? el('p', { class: 'kc-quiet' }, say('comment.none')) : el('ul', {}, comments.map((comment) => el('li', { 'data-answered': String(Boolean(comment.answer)) },
        el('button', { type: 'button', class: 'kc-number', onclick: () => go(comment) }, String(comment.number)),
        el('div', {},
          el('span', { class: 'kc-quiet' }, `${say(`comment.${comment.where}`)} · ${comment.variant}${comment.where === 'editor' ? ` · ${comment.mode}` : ''}${comment.target.text ? ` · ”${short(comment.target.text, 50)}”` : ''}`),
          el('p', {}, comment.comment),
          comment.answer ? el('p', { class: 'kc-answer' }, `${say('comment.answer')} ${comment.answer}`) : null),
        el('button', { type: 'button', class: 'kc-remove', 'aria-label': say('comment.remove'), onclick: () => remove(comment) }, '×')))),
      el('p', { class: 'kc-quiet' }, say('comment.saved')));
    pins.replaceChildren(...comments.filter((comment) => comment.where === 'editor' && !comment.answer).map((comment) => {
      const pin = el('button', { type: 'button', class: 'kc-pin', title: comment.comment, onclick: (event) => ask({ x: event.clientX, y: event.clientY, made: comment }) }, String(comment.number));
      pin.comment = comment;
      return pin;
    }));
    tell({ type: 'pins', pins: comments.filter((comment) => comment.where === 'preview' && !comment.answer).map(({ id, number, comment, target }) => ({ id, number, comment, target })) });
  }

  // Each pin follows the thing it is on, and is out of sight while that is.
  const pane = document.querySelector('.kp-form');
  (function follow() {
    const within = pane.getBoundingClientRect();
    for (const pin of pins.children) {
      const element = found(pin.comment);
      const box = element?.getBoundingClientRect();
      const [x, y] = box ? [box.left + pin.comment.target.fx * box.width, box.top + pin.comment.target.fy * box.height] : [0, 0];
      pin.hidden = !box || box.width === 0 || (pane.contains(element) && (y < within.top || y > within.bottom));
      pin.style.left = `${x}px`;
      pin.style.top = `${y}px`;
    }
    requestAnimationFrame(follow);
  })();

  const draftOf = (where, target) => ({ where, variant: state().variant, mode: mode(), target, failing: state().problems, window: `${innerWidth}×${innerHeight}` });

  addEventListener('mousemove', (event) => {
    over = thing(event.target);
    aim(event.altKey ? over : null);
  }, true);
  addEventListener('keydown', (event) => {
    if (event.key === 'Alt') aim(over);
  }, true);
  addEventListener('keyup', (event) => {
    if (event.key === 'Alt') aim(null);
  }, true);
  addEventListener('blur', () => aim(null));
  for (const type of ['mousedown', 'mouseup', 'click']) {
    addEventListener(type, (event) => {
      if (!event.altKey || event.target.closest?.(OWN)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (type === 'click') ask({ x: event.clientX, y: event.clientY, draft: draftOf('editor', targetOf(thing(event.target), event)) });
    }, true);
  }

  // The preview's own: a click there with Option held, a click on a pin there, and its being
  // ready for its pins.
  addEventListener('message', ({ data: said }) => {
    if (!said?.[TAG]) return;
    const box = frame.getBoundingClientRect();
    const scale = box.width / frame.offsetWidth;
    const at = { x: box.left + (said.x ?? 0) * scale, y: box.top + (said.y ?? 0) * scale };
    if (said.type === 'comment') ask({ ...at, draft: draftOf('preview', said.target) });
    if (said.type === 'pin') ask({ ...at, made: comments.find((comment) => comment.id === said.id) });
    if (said.type === 'ready') took(comments);
  });

  fetch('/__comments').then((answer) => answer.json()).then(took);
}
