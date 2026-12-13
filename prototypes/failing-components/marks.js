// PROTOTYPE, throwaway. How the structure field shows what the site refuses, drawn over the real
// field after it has drawn itself. In its tree: a dashed red line round the block that has a
// fault and round the component the page marks for it, a whole one while it is selected, a mark
// on its row with the fault in short, and in its own form the fault in full, with buttons that
// put it right. In its Markdown: a line down the side of each directive, from the line it opens on
// to the line it closes on, one step in for each level, red where the directive has a fault and
// blue where the caret is, with a band of colour behind the lines it opens and closes on, and
// under the text the faults of the block the caret is in.
//
// `context` is { frame, problems, marked, current, components, pick(problem), fix(problem, apply) }.

import { layoutOf } from './layout.js';
import { say } from './swedish.js';

const LINE = 18;
const PADDING = 10;
// How far in each level of directives stands from the one round it, in the Markdown's margin.
const STEP = 9;
const TRIANGLE = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5 15 14H1z" fill="#c53030"/><path d="M8 6v4M8 11.7v.3" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg>';

const el = (tag, attrs = {}, ...kids) => {
  const node = document.createElement(tag);
  node.dataset.kp = '';
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class') node.className = value;
    else if (key === 'html') node.innerHTML = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value !== null && value !== undefined && value !== false) node.setAttribute(key, value === true ? '' : value);
  }
  for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) node.append(kid);
  return node;
};

// The rows of the tree down to a block: each row on the way that is drawn, and whether the last
// of them is the block itself, which it is not while a level above it is folded.
export function rowsTo(frame, path) {
  const rows = [];
  let list = frame.querySelector('.konzilo-tree-tree');
  for (const step of path) {
    const item = list?.children[step];
    if (!item) return { rows, exact: false };
    rows.push(item);
    list = item.querySelector(':scope > .konzilo-tree-kids');
  }
  return { rows, exact: rows.length === path.length };
}

// A block's faults in short, for a place with little room.
const shortsOf = (problem) => el('ul', { class: 'kp-words' }, problem.messages.map((message) => el('li', {}, message.short)));

const fixButtons = (context, problem, message) => (message.fixes.length === 0 ? null : el('div', { class: 'kp-fixes' }, message.fixes.map((fix) => el('button', { type: 'button', onclick: () => context.fix(problem, fix.apply) }, fix.label))));

// A fault in full: its name, what is wrong, what to do, in the form's words or, where the body
// is written by hand, in those written there, and the buttons that do it.
const fullOf = (context, problem, message, { markdown = false } = {}) => {
  const how = markdown ? message.inMarkdown : message.how;
  return el('div', { class: 'kp-full' },
    el('strong', {}, message.short),
    message.what ? el('p', {}, message.what) : null,
    how ? el('p', {}, el('b', {}, say('fault.how')), ' ', how) : null,
    fixButtons(context, problem, message));
};

// The red frame round each failing block: on the block itself where it is drawn, and else on the
// level it is folded into, so that the frame goes inwards as the levels are opened. `marks`: a
// mark on the row, too, with the fault in short, or with where it is.
function frames({ frame, problems, marked }) {
  // How many faults each frame stands for: its own block's, and those of the blocks folded away
  // within it.
  const counts = new Map();
  for (const problem of problems) {
    const { rows, exact } = rowsTo(frame, problem.path);
    const item = rows.at(-1);
    if (!item) continue;
    item.classList.add('kp-bad');
    counts.set(item, (counts.get(item) ?? 0) + problem.messages.length);
    const row = item.querySelector(':scope > .konzilo-tree-row');
    if (!row || row.querySelector(':scope > .kp-mark')) continue;
    row.querySelector('.konzilo-tree-actions').before(el('button', { type: 'button', class: 'kp-mark', 'aria-label': say('tree.problem', { label: problem.label }), html: TRIANGLE },
      el('span', { class: 'kp-tip', role: 'tooltip' }, exact ? shortsOf(problem) : say('tree.within', { label: problem.label }))));
  }
  // The component the page marks with a dashed line has one here too, so that the two are seen
  // to be the same, where the fault is in a block within it: that block has the whole line, and
  // no level between them has any. A component that has the fault itself has the whole line alone.
  for (const path of marked) {
    const { rows, exact } = rowsTo(frame, path);
    if (exact && !rows.at(-1).classList.contains('kp-bad')) rows.at(-1).classList.add('kp-outer');
  }
  // The mark says how many, where it stands for more than one, so that the marks add up to the
  // count in the editor's bar.
  for (const [item, n] of counts) {
    const mark = item.querySelector(':scope > .konzilo-tree-row > .kp-mark');
    if (mark && n > 1) mark.querySelector('svg').after(el('span', { class: 'kp-count' }, String(n)));
  }
}

// In the small form of a failing block that is selected: each fault in full, on the setting it
// is about, and the others above the form, or under the row of a block that has no form.
function inForm(context) {
  for (const problem of context.problems) {
    const { rows, exact } = rowsTo(context.frame, problem.path);
    if (!exact) continue;
    const row = rows.at(-1).querySelector(':scope > .konzilo-tree-row');
    const form = rows.at(-1).querySelector(':scope > .konzilo-tree-form');
    if (!form && row?.dataset.selected !== 'true') continue;
    const loose = [];
    for (const message of problem.messages) {
      const wanted = message.setting ? context.components[problem.name]?.attributes?.[message.setting.name]?.label ?? message.setting.name : null;
      const label = wanted === null || !form ? null : [...form.querySelectorAll(':scope > label')].find((one) => one.firstChild?.textContent === wanted);
      if (!label) {
        loose.push(message);
        continue;
      }
      label.classList.add('kp-field-bad');
      label.after(el('div', { class: 'kp-field-words', role: 'alert' }, fullOf(context, problem, message)));
    }
    const words = loose.length > 0 ? el('div', { class: 'kp-form-words', role: 'alert', html: TRIANGLE }, el('div', {}, loose.map((message) => fullOf(context, problem, message)))) : null;
    if (words && form) form.prepend(words);
    else if (words) row.after(words);
  }
}

// The text of a Markdown value a problem is about, as [from, to] in the value: the setting a
// reason names, else the line its block opens on.
function rangeOf(problem, value) {
  const lines = value.split('\n');
  const start = lines.slice(0, problem.line).reduce((sum, line) => sum + line.length + 1, 0);
  const setting = problem.messages.find((message) => message.setting)?.setting;
  return setting ? [start + setting.from, start + setting.to] : [start, start + (lines[problem.line] ?? '').length];
}

export const caretLine = (textarea) => textarea.value.slice(0, textarea.selectionStart).split('\n').length - 1;

export function selectIn(textarea, problem) {
  const [from, to] = rangeOf(problem, textarea.value);
  textarea.focus();
  textarea.setSelectionRange(from, to);
  textarea.scrollTop = Math.max(0, lineTop(textarea, problem.line) - textarea.clientHeight / 3);
  textarea.dispatchEvent(new Event('kp-caret'));
}

// The failing block a line is in, the innermost where one is in another.
const problemAt = (problems, line) => problems.filter((problem) => problem.line <= line && line <= problem.endLine).sort((a, b) => b.line - a.line)[0] ?? null;

// Under the Markdown: the faults, in full, of the block the caret is in, or where the faults are.
// It stays at the foot of what is in sight, so that a fault gone to is told without scrolling.
function statusUnder(context, textarea) {
  const status = el('div', { class: 'kp-status', 'aria-live': 'polite' });
  const write = () => {
    const problem = problemAt(context.problems, caretLine(textarea));
    if (problem) {
      status.replaceChildren(el('div', { class: 'kp-status-words', html: TRIANGLE }, el('div', {},
        el('span', { class: 'kp-quiet' }, say('markdown.here', { line: problem.line + 1, label: problem.label })),
        problem.messages.map((message) => fullOf(context, problem, message, { markdown: true })))));
      return;
    }
    status.replaceChildren(context.problems.length === 0 ? '' : el('p', { class: 'kp-quiet' }, say('markdown.none'), ' ', say('markdown.summary'), ' ',
      context.problems.map((one) => el('button', { type: 'button', class: 'kp-link', onclick: () => context.pick(one) }, `${say('place.line', { line: one.line + 1 })} (${one.label})`))));
  };
  // The words take their room from the text, so the line the caret is on is kept in sight.
  const seen = () => requestAnimationFrame(() => {
    const y = lineTop(textarea, caretLine(textarea)) - textarea.scrollTop;
    if (y > textarea.clientHeight - 2 * LINE) textarea.scrollTop += y - textarea.clientHeight + 3 * LINE;
  });
  const told = () => {
    write();
    seen();
  };
  for (const event of ['keyup', 'click', 'input', 'kp-caret']) textarea.addEventListener(event, told);
  write();
  return { status, forget: () => ['keyup', 'click', 'input', 'kp-caret'].forEach((event) => textarea.removeEventListener(event, told)) };
}

// What is put round a textarea, kept on it so that the next drawing takes it away first:
// the textarea is never moved while someone types in it, only when the field draws a new one or
// it is let go of.
const kept = new WeakMap();
function settle(textarea) {
  const before = kept.get(textarea);
  if (before) {
    before.redraw?.();
    return null;
  }
  return (made) => kept.set(textarea, made);
}

// Whether a line longer than the field is wide goes on on the next row, which the one who writes
// chooses, and the choice is kept.
let wrap = localStorage.getItem('kp-wrap') !== 'off';

// Where each line of the text begins, from the top of the text, and where the last one ends: by
// its number where no line is wrapped, and where they are, by a copy of the text, never seen, as
// wide as the textarea's own. Only how many rows a line takes is read from the copy.
const measured = new WeakMap();
function topsOf(textarea) {
  const lines = textarea.value.split('\n');
  if (!wrap || !textarea.parentElement.classList.contains('kp-md-text')) return Array.from({ length: lines.length + 1 }, (_, at) => at * LINE);
  const width = textarea.clientWidth;
  const before = measured.get(textarea);
  if (before?.value === textarea.value && before.width === width) return before.tops;
  let ruler = textarea.parentElement.querySelector(':scope > .kp-ruler');
  if (!ruler) {
    ruler = el('div', { class: 'kp-ruler', 'aria-hidden': 'true' });
    textarea.parentElement.append(ruler);
  }
  ruler.style.width = `${width}px`;
  ruler.replaceChildren(...lines.map((line) => {
    const row = document.createElement('div');
    row.textContent = line || '​';
    return row;
  }));
  const tops = [...ruler.children].map((row) => row.offsetTop);
  tops.push(tops.at(-1) + ruler.lastElementChild.offsetHeight);
  measured.set(textarea, { value: textarea.value, width, tops });
  return tops;
}
// Where a line begins in what the textarea scrolls.
export const lineTop = (textarea, line) => PADDING + (topsOf(textarea)[line] ?? 0);

// The choice of wrapping, a switch that is on or off, beside the field's own choice of view. The
// field draws its top again with all else, so the switch is put there each time.
function wrapChoice(context, textarea) {
  context.frame.querySelector('.konzilo-tree-tools').append(el('button', { type: 'button', class: 'kp-wrap-choice', role: 'switch', 'aria-checked': String(wrap), title: say('markdown.wrapHelp'), onclick: (event) => {
    wrap = !wrap;
    localStorage.setItem('kp-wrap', wrap ? 'on' : 'off');
    event.currentTarget.setAttribute('aria-checked', String(wrap));
    textarea.dispatchEvent(new Event('kp-caret'));
    // The line the caret is on stays in sight, the rows above it being other than they were.
    textarea.scrollTop = Math.max(0, lineTop(textarea, caretLine(textarea)) - textarea.clientHeight / 2);
  } }, el('span', { class: 'kp-wrap-word' }, say('markdown.wrap')), el('span', { class: 'kp-wrap-track', 'aria-hidden': 'true' })));
}

export function tree(context) {
  frames(context);
  inForm(context);
}

// The Markdown with a line down its side for each directive. A directive that has a fault, or
// holds the block that has one, has a dashed red line; the one the caret is in has a whole line,
// blue, or red where it has a fault, as the selected block has in the tree. Behind the lines such
// a directive opens and closes on, and behind a faulty block that is no directive, there is a band
// of the same colour. All of it is placed by where a line begins, and the textarea is left as it
// is: nothing is known of where a letter stands.
export function markdown(context, textarea) {
  wrapChoice(context, textarea);
  const keep = settle(textarea);
  if (!keep) return;
  const inner = el('div', { class: 'kp-guides-inner' });
  const gutter = el('div', { class: 'kp-guides' }, inner);
  const bands = el('div', { class: 'kp-bands', 'aria-hidden': 'true' }, el('div', {}));
  const text = el('div', { class: 'kp-md-text' }, bands);
  const wrapper = el('div', { class: 'kp-md kp-md-guides' }, gutter, text);
  textarea.before(wrapper);
  text.append(textarea);
  const follow = () => {
    inner.style.transform = `translateY(${-textarea.scrollTop}px)`;
    bands.firstChild.style.transform = `translateY(${-textarea.scrollTop}px)`;
  };
  const draw = () => {
    wrapper.classList.toggle('kp-wrap', wrap);
    const layout = layoutOf(textarea.value);
    const tops = topsOf(textarea);
    const top = (line) => 1 + PADDING + tops[line];
    const height = (from, to) => tops[to + 1] - tops[from];
    const now = layout.directiveAt(caretLine(textarea));
    const failing = new Set([...context.problems.map((problem) => problem.key), ...context.marked.map((path) => path.join('.'))]);
    const isBad = (directive) => failing.has(directive.path.join('.')) || context.problems.some((problem) => problem.line === directive.line);
    // The faults that are on no line a directive opens on: those of the blocks that are none.
    const opens = new Set(layout.directives.map((directive) => directive.line));
    const loose = context.problems.filter((problem) => !opens.has(problem.line) && problem.line < layout.lines.length);
    bands.firstChild.replaceChildren(
      ...layout.directives.filter((directive) => isBad(directive) || directive === now).flatMap((directive) => [directive.line, directive.end].map((line) => el('div', { class: 'kp-band', 'data-bad': isBad(directive), 'data-now': directive === now, style: `top: ${top(line)}px; height: ${height(line, line)}px` }))),
      ...loose.map((problem) => el('div', { class: 'kp-band', 'data-fault': true, style: `top: ${top(problem.line)}px; height: ${height(problem.line, Math.min(Math.max(problem.endLine, problem.line), layout.lines.length - 1))}px` })),
    );
    const depth = Math.max(0, ...layout.directives.map((directive) => directive.depth));
    gutter.style.flexBasis = `${14 + (depth + 1) * STEP}px`;
    inner.replaceChildren(...layout.directives.map((directive) => el('button', {
      type: 'button',
      class: 'kp-rule',
      tabindex: '-1',
      title: layout.lines[directive.line],
      'data-bad': isBad(directive),
      'data-now': directive === now,
      // From the middle of the first row of the line it opens on to the middle of the line it
      // closes on, which is never wrapped.
      style: `left: ${6 + directive.depth * STEP}px; top: ${top(directive.line) + LINE / 2 - 1}px; height: ${top(directive.end) - top(directive.line) + 2}px`,
      // A line leads to the directive it is of.
      onclick: () => {
        const at = layout.offsetOf(directive.line);
        textarea.focus({ preventScroll: true });
        textarea.setSelectionRange(at, at);
        textarea.dispatchEvent(new Event('kp-caret'));
      },
    })));
    follow();
  };
  const CARET = ['keyup', 'click', 'input', 'kp-caret'];
  textarea.addEventListener('scroll', follow);
  for (const event of CARET) textarea.addEventListener(event, draw);
  // A field of another width wraps its lines elsewhere.
  const sized = new ResizeObserver(draw);
  sized.observe(textarea);
  draw();
  let under = statusUnder(context, textarea);
  wrapper.after(under.status);
  keep({
    redraw() {
      draw();
      under.forget();
      under.status.remove();
      under = statusUnder(context, textarea);
      wrapper.after(under.status);
    },
    undo() {
      sized.disconnect();
      textarea.removeEventListener('scroll', follow);
      for (const event of CARET) textarea.removeEventListener(event, draw);
      under.forget();
      under.status.remove();
      wrapper.before(textarea);
      wrapper.remove();
    },
  });
}
