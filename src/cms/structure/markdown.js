// The structure field's Markdown view: the file as it stands, in a textarea that stays a textarea,
// with a line down its side for each container directive, from the line it opens on to the line
// it closes on, one step in for each level. A leaf directive, which opens and closes on one line,
// has none. The directive the caret is in has a whole blue line, and a band of the same colour
// behind the lines it opens and closes on. What the site refuses is marked in red (refused-lines.js):
// a directive that has a refusal, or that the page marks for a refused block it holds, has a
// dashed line, a whole one where the caret is in it, with a band behind the lines it opens and
// closes on, and a refused block that is no container directive has a band behind its lines. All
// of it is drawn beside and behind the text and placed by where each line of the text begins,
// which is read from a copy of the text that is never seen, as wide as the textarea's own, so
// that it holds where lines wrap. Nothing is known of where a letter stands.

import { blockLines } from './block-lines.js';
import { refusedLines } from './refused-lines.js';

// How far in each level's line stands from the one round it, and the first from the edge, in px.
const STEP = 9;
const EDGE = 6;
// How wide the gutter is beside its levels' steps.
const ROOM = 14;

const WRAP = 'konzilo.markdown-wrap';

// Whether long lines wrap, which is the editor's own choice, kept in the browser, and on at first.
// Where the browser keeps nothing, the choice lasts as long as the page does.
let chosen = null;
export function wrapsLines(storage = globalThis.localStorage) {
  try {
    const kept = storage.getItem(WRAP);
    if (kept !== null) return kept !== 'off';
  } catch {
    // What the page was told last then holds.
  }
  return chosen ?? true;
}

export function keepWrapping(on, storage = globalThis.localStorage) {
  chosen = on;
  try {
    storage.setItem(WRAP, on ? 'on' : 'off');
  } catch {
    // What the page was told then holds.
  }
}

const div = (className, attrs = {}) => {
  const node = document.createElement('div');
  node.className = className;
  for (const [name, value] of Object.entries(attrs)) if (value !== false && value !== null && value !== undefined) node.setAttribute(name, value === true ? '' : value);
  return node;
};

// What a field scrolls in: the nearest element round it that scrolls up and down, a pane of
// Sveltia's form, else null, for the window.
function scrollerOf(element) {
  for (let at = element.parentElement; at && at !== document.body; at = at.parentElement) {
    if (/^(auto|scroll|overlay)$/.test(getComputedStyle(at).overflowY)) return at;
  }
  return null;
}

// Tells `frame` how high its pane is, as `--konzilo-tree-pane`, and goes on telling it as the pane
// changes, so that a field with no height of its own can fill it. It gives back what stops it.
export function followPane(frame) {
  const scroller = scrollerOf(frame);
  const tell = () => frame.style.setProperty('--konzilo-tree-pane', `${scroller ? scroller.clientHeight : globalThis.innerHeight}px`);
  tell();
  if (!scroller) {
    globalThis.addEventListener('resize', tell);
    return () => globalThis.removeEventListener('resize', tell);
  }
  const sized = new ResizeObserver(tell);
  sized.observe(scroller);
  return () => sized.disconnect();
}

// `value`: the text. `wrap`: whether long lines wrap. `label`: the textarea's name. `changed(text)`:
// what was written. `refused()`: what the site refuses of the body, { refusals, marked }, as the
// editor's list holds them (form-refusals/list.js), asked for at each drawing. `drawn()`: called
// once the view has drawn itself, as it does whenever the text, the caret or the text's size
// changes. The view is `element`, with `textarea` in it; `under`, an element below the text for
// what is told there, which takes its room from the text; `written()`, where each block is
// written in the text as it stands (block-lines.js); `place()`, the block the caret is in, a
// caret in none being in the nearest; `line()`, the line the caret is on, from 0; `marks()`,
// where the text's refusals stand (refused-lines.js); `draw()`; `putCaret(path, { middle })`,
// the caret on the line the block at a path opens on, in the middle of what is in sight, or,
// where `middle` is false, brought into sight only where it is out of it; `caretSeen()`, whether
// the caret's line is in sight, and `seeCaret()`, which brings it there; `setWrap(on)`;
// `setValue(text)`, another text, the caret left in its block; and `destroy()`.
export function mountMarkdownView({ value, wrap, label, changed, refused = () => ({}), drawn = () => {} }) {
  const rules = div('konzilo-tree-rules');
  const gutter = div('konzilo-tree-gutter', { 'aria-hidden': 'true' });
  gutter.append(rules);
  const bandsInner = div('');
  const bands = div('konzilo-tree-bands', { 'aria-hidden': 'true' });
  bands.append(bandsInner);
  const ruler = div('konzilo-tree-ruler', { 'aria-hidden': 'true' });
  const textarea = document.createElement('textarea');
  textarea.className = 'konzilo-tree-source';
  textarea.spellcheck = false;
  textarea.setAttribute('aria-label', label);
  textarea.value = value;
  const sheet = div('konzilo-tree-written');
  sheet.append(bands, textarea, ruler);
  const element = div('konzilo-tree-markdown', { 'data-wrap': String(wrap) });
  element.append(gutter, sheet);
  const under = div('konzilo-tree-under');

  let read = null;
  const written = () => {
    if (read?.text !== textarea.value) read = { text: textarea.value, lines: blockLines(textarea.value) };
    return read.lines;
  };

  // Where each line begins, from the top of the text, and where the last one ends, with how high
  // one row is: each line of the text is a row of the copy, as high as the rows it wraps to.
  let measured = null;
  const measure = () => {
    const width = textarea.clientWidth;
    if (measured?.text === textarea.value && measured.width === width && measured.wrap === element.dataset.wrap) return measured;
    const { lines } = written();
    ruler.style.width = `${width}px`;
    ruler.replaceChildren(...lines.map((line) => {
      const row = document.createElement('div');
      row.textContent = line === '' ? '\u200b' : line;
      return row;
    }));
    const start = ruler.getBoundingClientRect().top;
    const tops = [...ruler.children].map((row) => row.getBoundingClientRect().top - start);
    tops.push(ruler.lastElementChild.getBoundingClientRect().bottom - start);
    const styles = getComputedStyle(textarea);
    measured = { text: textarea.value, width, wrap: element.dataset.wrap, tops, row: parseFloat(styles.lineHeight) || tops[1] - tops[0], padding: parseFloat(styles.paddingTop) || 0 };
    return measured;
  };

  const caretLine = () => written().lineAt(textarea.selectionStart);
  const marks = () => refusedLines(written(), refused());

  // The block the caret was put on, while the caret has not moved since: a list opens on the line
  // its first item does, and the caret put on the list is in the list, and one put on no block
  // is in none.
  let put = null;
  const putOn = (block) => {
    const offset = block ? written().offsetOf(block.line) : 0;
    textarea.setSelectionRange(offset, offset);
    put = { offset, text: textarea.value, block };
  };
  const place = () => (put && put.offset === textarea.selectionStart && put.text === textarea.value ? put.block : written().near(caretLine()));

  const follow = () => {
    rules.style.transform = `translateY(${-textarea.scrollTop}px)`;
    bandsInner.style.transform = `translateY(${-textarea.scrollTop}px)`;
  };

  // A band behind the lines `from` to `to`, for the block of the key `key`.
  const bandOf = ({ tops, padding }, key, from, to, attrs = {}) => {
    const band = div('konzilo-tree-band', { 'data-path': key, ...attrs });
    band.style.top = `${padding + tops[from]}px`;
    band.style.height = `${tops[to + 1] - tops[from]}px`;
    return band;
  };
  // A directive's line, from the middle of the first row of the line it opens on to the middle of
  // the first row of the line it closes on.
  const ruleOf = ({ tops, padding, row }, directive, attrs = {}) => {
    const rule = div('konzilo-tree-rule', { 'data-path': directive.key, ...attrs });
    rule.style.left = `${EDGE + directive.depth * STEP}px`;
    rule.style.top = `${padding + tops[directive.line] + row / 2 - 1}px`;
    rule.style.height = `${tops[directive.end] - tops[directive.line] + 2}px`;
    return rule;
  };

  // Each directive's line, the caret's whole and a refused one red; a band behind the lines the
  // caret's directive and each refused one opens and closes on; and a band behind each refused
  // block that is no container directive, which says so, since its band is drawn with an edge.
  const draw = () => {
    if (!element.isConnected) return;
    const at = measure();
    const { directives } = written();
    const now = written().directiveAt(caretLine());
    const red = marks();
    const levels = 1 + Math.max(0, ...directives.map((directive) => directive.depth));
    gutter.style.width = `${ROOM + levels * STEP}px`;
    const stateOf = (directive) => ({ 'data-now': directive === now, 'data-refused': red.rules.has(directive.key) });
    rules.replaceChildren(...directives.map((directive) => ruleOf(at, directive, stateOf(directive))));
    bandsInner.replaceChildren(
      ...directives.filter((directive) => directive === now || red.rules.has(directive.key)).flatMap((directive) => [directive.line, directive.end].map((line) => bandOf(at, directive.key, line, line, stateOf(directive)))),
      ...red.bands.map((block) => bandOf(at, block.key, block.line, block.end, { 'data-refused': true, 'data-block': true })),
    );
    // A gutter of another width leaves the text another, which wraps its lines elsewhere.
    if (measure() !== at) {
      draw();
      return;
    }
    follow();
    drawn();
  };

  // A line of the text in the middle of what is in sight.
  const showLine = (line) => {
    const { tops, padding, row } = measure();
    textarea.scrollTop = Math.max(0, padding + tops[line] - (textarea.clientHeight - row) / 2);
    follow();
  };
  // How far the text is to be scrolled for the first row of a line to be in sight: nothing where
  // it is.
  const outOfSight = (line) => {
    const { tops, padding, row } = measure();
    const top = padding + tops[line];
    if (top < textarea.scrollTop) return top - padding - textarea.scrollTop;
    return Math.max(0, top + row + padding - textarea.clientHeight - textarea.scrollTop);
  };
  const seeLine = (line) => {
    const by = outOfSight(line);
    if (by === 0) return;
    textarea.scrollTop += by;
    follow();
  };

  const onInput = () => {
    draw();
    changed(textarea.value);
  };
  // The caret moved by a key held down says so as it goes, where the browser tells it.
  const onSelection = () => {
    if (document.activeElement === textarea) draw();
  };
  const CARET = ['keyup', 'click', 'focus', 'select'];
  textarea.addEventListener('input', onInput);
  textarea.addEventListener('scroll', follow);
  for (const event of CARET) textarea.addEventListener(event, draw);
  document.addEventListener('selectionchange', onSelection);
  // A text of another width wraps its lines elsewhere.
  const sized = new ResizeObserver(draw);
  sized.observe(textarea);

  return {
    element,
    textarea,
    under,
    written,
    place,
    line: caretLine,
    marks,
    draw,
    putCaret(path, { middle = true } = {}) {
      const block = path === null ? null : written().at(path);
      textarea.focus({ preventScroll: true });
      putOn(block);
      draw();
      if (middle) showLine(block?.line ?? 0);
      else seeLine(block?.line ?? 0);
    },
    caretSeen: () => outOfSight(caretLine()) === 0,
    seeCaret: () => seeLine(caretLine()),
    setWrap(on) {
      element.dataset.wrap = String(on);
      draw();
      // The rows above the caret's line are other than they were, so it is brought back into sight.
      showLine(caretLine());
    },
    setValue(next) {
      const before = place();
      textarea.value = next;
      putOn(before ? written().at(before.path) : null);
      draw();
    },
    destroy() {
      sized.disconnect();
      document.removeEventListener('selectionchange', onSelection);
    },
  };
}
