// The body field, without Sveltia: a value goes in, and `changed` hears of each real edit.
// Nothing else writes: not opening, focus, a click, or a remount, so a post opened and left
// stays as it was, and an edit undone gives the value's own bytes back.
//
// The way out: if writing a value would change what it means, as Sätteri reads it, the
// field opens it as Markdown and says why. If the reader did not load, nothing can prove a
// rewrite safe, so only a value the editor writes back to the byte opens in the editor.

import { forPaneOf, paneLocaleOf } from '../form-language.js';
import { caretAtLine } from '../form-refusals/caret.js';
import { LEAD_EVENT } from '../form-refusals/list.js';
import { nearestAbove } from '../preview/marked-blocks.js';
import { PLACE_EVENT, SHOW_EVENT } from '../preview/paths.js';
import { holdPieces, showAlongside } from '../scroll-together.js';
import { blockByPath, bodyBlocks } from './place.js';
import { SHOWN_TEXT, tellPreview } from './tell.js';
import { tellSelected } from '../preview/selected.js';

const RING_FOR = 1600;

// A frame around `block` for a moment, drawn in `frame`, outside the editor's document.
function ring(frame, block) {
  if (getComputedStyle(frame).position === 'static') frame.style.position = 'relative';
  const outer = frame.getBoundingClientRect();
  const inner = block.getBoundingClientRect();
  const shown = document.createElement('div');
  shown.className = 'kz-body-ring';
  Object.assign(shown.style, { left: `${inner.left - outer.left - 6}px`, top: `${inner.top - outer.top - 4}px`, width: `${inner.width + 12}px`, height: `${inner.height + 8}px` });
  frame.append(shown);
  setTimeout(() => shown.remove(), RING_FOR);
}
import { siteBodyStyles } from './body-styles.js';
import { changeBetween, handsFor, loadFormulas, loadReader, takesFormulas } from './check.js';
import { chooseImage } from './chooser.js';
import { makeEditor } from './crepe.js';
import './field.css';
import { fieldClosed, fieldOpened } from './open-fields.js';
import { say } from '../interface-language.js';

const ELEMENTS = {
  paragraph: 'body.element.paragraph',
  heading: 'body.element.heading',
  list: 'body.element.list',
  quote: 'body.element.quote',
  code: 'body.element.code',
  table: 'body.element.table',
  footnotes: 'body.element.footnotes',
  embed: 'body.element.embed',
  image: 'body.element.image',
  gallery: 'body.element.gallery',
  'post-list': 'body.element.post-list',
  form: 'body.element.form',
  'inline-math': 'body.element.inline-math',
  'block-math': 'body.element.block-math',
  'consent-objection': 'body.element.consent-objection',
};

// An element of the rule data by name, as it stands in a sentence: "a paragraph".
const elementName = (element) => say(Object.hasOwn(ELEMENTS, element) ? ELEMENTS[element] : ELEMENTS.paragraph);

// A short wait, so that a burst of keys is written once. Blur and Mod-S write at once.
const WRITE_AFTER = 50;
// An owner that never answers must not make the list grow without end.
const UNANSWERED_AT_MOST = 64;

const element = (tag, className, parent) => {
  const made = document.createElement(tag);
  made.className = className;
  parent?.append(made);
  return made;
};

const sameBytes = (one, other) => one.replace(/\r\n?/g, '\n').trimEnd() === other.replace(/\r\n?/g, '\n').trimEnd();

// `withPreview: false` for a field within another, the structure field's, which answers the
// preview's clicks and tells it of its own, and stands beside another language's form by its rows.
// `frames`: those an image's focal point is moved by in its dialog, the site's aspect ratios
// (image/frames.js). `textClass`: a class the text has beside the site's body styles', an article's,
// whose headings the page draws smaller (config.js). `site`: what the field knows of the site, its
// forms, its post lists and its internal links, as makeEditor() takes it (crepe.js), and `directives`
// as it takes it.
export function mountBodyField(host, { value: given, changed, elements, directives = true, site = {}, adminHost, library = null, smallestWidth = null, frames = [], textClass = null, withPreview = true }) {
  const images = library && { choose: () => chooseImage({ library, smallestWidth }), chooseSeveral: () => chooseImage({ library, smallestWidth, several: true }), picture: library.picture };
  const frame = element('div', 'kz-body', host);
  const bar = element('div', 'kz-body-bar', frame);
  const notes = element('div', 'kz-body-notes', bar);
  notes.setAttribute('role', 'status');
  const offNote = element('p', 'kz-body-note', notes);
  const wayOutNote = element('p', 'kz-body-note', notes);
  offNote.hidden = true;
  wayOutNote.hidden = true;
  const toggle = element('button', 'kz-body-toggle', bar);
  toggle.type = 'button';
  const loading = element('p', 'kz-body-loading', frame);
  loading.textContent = say('body.loading');
  const visual = element('div', 'kz-body-visual', frame);
  const source = element('textarea', 'kz-body-source', frame);
  source.setAttribute('aria-label', say('body.markdownLabel'));
  source.spellcheck = true;
  visual.hidden = true;
  source.hidden = true;
  toggle.hidden = true;

  let value = given ?? '';
  let mode = 'loading';
  let editor = null;
  let hands;
  let openedValue = null; // What the editor was opened on.
  let baseline = null; // What the editor writes of it, untouched.
  let lastWritten = null;
  let refused = null; // What the editor would have written of a value it did not get to hold.
  let timer = null;
  let generation = 0;
  let gone = false;
  // What the owner has been told and has not answered yet. It answers a write with the value,
  // later than a person's next key can come, so an answer is no news from outside.
  const unanswered = [];

  const tell = (next) => {
    unanswered.push(next);
    if (unanswered.length > UNANSWERED_AT_MOST) unanswered.shift();
    changed(next);
  };

  const closeEditor = () => {
    if (!editor) return;
    clearTimeout(timer);
    const closing = editor;
    editor = null;
    closing.destroy();
    visual.replaceChildren();
  };

  const flush = () => {
    clearTimeout(timer);
    timer = null;
    if (!editor) return;
    const written = editor.write();
    if (written === lastWritten) return;
    lastWritten = written;
    const next = written === baseline ? openedValue : written;
    if (next === value) return;
    value = next;
    tell(next);
  };

  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(flush, WRITE_AFTER);
  };

  const showNote = (note, words) => {
    note.textContent = words ?? '';
    note.hidden = !words;
  };

  const showMarkdown = (reason) => {
    mode = 'markdown';
    source.value = value;
    source.hidden = false;
    visual.hidden = true;
    loading.hidden = true;
    toggle.hidden = false;
    toggle.textContent = say('body.showEditor');
    showNote(wayOutNote, reason);
    frame.dataset.mode = 'markdown';
  };

  const showEditor = () => {
    mode = 'editor';
    visual.hidden = false;
    source.hidden = true;
    loading.hidden = true;
    toggle.hidden = false;
    toggle.textContent = say('body.showMarkdown');
    showNote(wayOutNote, null);
    frame.dataset.mode = 'editor';
  };

  // Why the editor must not hold this value, or null.
  const reasonAgainst = (written) => {
    if (!hands) return sameBytes(value, written) ? null : say('body.wayOutOff');
    let change;
    try {
      change = changeBetween(value, written, hands);
    } catch (error) {
      console.warn(`The body field could not compare a value: ${error.message}`);
      return say('body.wayOutLost');
    }
    if (change === null) return null;
    return change.path ? say('body.wayOutBlock', { element: elementName(change.element), path: change.path }) : say('body.wayOutLost');
  };

  const openEditor = async () => {
    generation += 1;
    const mine = generation;
    closeEditor();
    const opening = value;
    let made;
    try {
      const reader = await loadReader();
      const formula = takesFormulas(elements) ? await loadFormulas() : null;
      hands = reader ? handsFor(reader, { elements, forms: site.forms ?? [], editable: site.editable ?? {}, adminHost, formula }) : null;
      showNote(offNote, reader ? null : say('body.checkOff'));
      // The site's body styles, where it names them, before the text is shown in them.
      const bodyStyles = siteBodyStyles();
      await bodyStyles?.ready;
      made = await makeEditor({ root: visual, value: opening, elements, directives, changed: () => schedule(), images, frames, site, classes: bodyStyles === null ? [] : [...bodyStyles.classes, ...(textClass ? [textClass] : [])] });
    } catch (error) {
      console.warn(`The body field could not read a value: ${error.message}`);
      if (mine === generation && !gone) {
        visual.replaceChildren();
        showMarkdown(say('body.wayOutRead'));
      }
      return;
    }
    if (mine !== generation || gone) {
      made.destroy();
      return;
    }
    const written = made.write();
    const reason = reasonAgainst(written);
    if (reason !== null) {
      refused = written;
      made.destroy();
      visual.replaceChildren();
      showMarkdown(reason);
      return;
    }
    editor = made;
    openedValue = opening;
    baseline = written;
    lastWritten = written;
    showEditor();
  };

  const toMarkdown = () => {
    flush();
    showMarkdown(null);
    source.focus();
  };

  const toEditor = () => {
    // The editor kept its undo while the Markdown was shown, if the Markdown did not change.
    if (editor && value === (lastWritten === baseline ? openedValue : lastWritten)) showEditor();
    else {
      mode = 'loading';
      field.ready = openEditor();
    }
  };

  toggle.addEventListener('click', () => (mode === 'editor' ? toMarkdown() : toEditor()));
  source.addEventListener('input', () => {
    if (source.value === value) return;
    value = source.value;
    tell(value);
  });
  visual.addEventListener('focusout', () => {
    if (timer !== null) flush();
  });

  const field = {
    flush,
    // A value from outside, a revert or a restored backup, opens anew and writes nothing.
    setValue(next) {
      const newer = next ?? '';
      const answered = unanswered.indexOf(newer);
      if (answered !== -1) {
        unanswered.splice(0, answered + 1);
        return;
      }
      if (timer !== null) flush();
      if (newer === value) return;
      unanswered.length = 0;
      value = newer;
      if (mode === 'markdown') source.value = value;
      else field.ready = openEditor();
    },
    get value() {
      return value;
    },
    get mode() {
      return mode;
    },
    // What the editor writes of the document, or would have; for a test of the writer.
    written: () => editor?.write() ?? refused,
    get view() {
      return editor?.view ?? null;
    },
    command: (name) => editor?.run(name),
    frame,
    destroy() {
      flush();
      gone = true;
      globalThis.removeEventListener(PLACE_EVENT, placed);
      globalThis.removeEventListener(LEAD_EVENT, led);
      visual.removeEventListener('click', told);
      visual.removeEventListener('keyup', told);
      if (withPreview) tellSelected(null, paneLocaleOf(frame));
      fieldClosed(field);
      closeEditor();
      frame.remove();
    },
  };
  // A click on the preview's page, for the field that holds that block: on a site in several
  // languages, the field of the language the preview shows, and no other. The field scrolls to the block and frames it for a
  // moment, outside the editor's own document, and leaves the focus and the cursor where they
  // were, so that a key pressed while looking around the page never lands in the text.
  const placed = ({ detail }) => {
    if (!frame.isConnected || mode !== 'editor' || editor === null || !forPaneOf(frame, detail.locale)) return;
    const block = editor.blockElement(detail);
    if (!block) return;
    block.scrollIntoView({ block: 'center' });
    ring(frame, block);
  };
  // From the count beside Save (form-refusals/lead.js): the block a refusal stands on, shown in
  // the view that is open, by the field of the refusal's language alone, which says that it has
  // shown it: the caret is put in the block, in the editor, or at the line the refusal is about,
  // in the Markdown, with the focus in the text, and the page shows the block too. A field that
  // is still loading shows nothing, and is asked again.
  const led = (event) => {
    const { locale, path, line } = event.detail;
    if (!frame.isConnected || !forPaneOf(frame, locale)) return;
    const onThePage = (shown, text) => globalThis.dispatchEvent(new CustomEvent(SHOW_EVENT, { detail: { path: shown, text: text.slice(0, SHOWN_TEXT), locale: paneLocaleOf(frame) } }));
    if (mode === 'markdown') {
      event.preventDefault();
      caretAtLine(source, line);
      if (path !== null) onThePage(path, '');
      return;
    }
    if (mode !== 'editor' || editor === null) return;
    event.preventDefault();
    // The block, or the nearest block above it that the editor holds.
    const block = path === null ? null : nearestAbove(path.split('.'), (steps) => editor.caretIn(steps.join('.')));
    if (block === null) frame.scrollIntoView({ block: 'nearest' });
    else {
      onThePage(block.path, block.text);
      showAlongside(frame, block.path);
    }
  };
  // A click in the field, or the arrows moving to another block, shows that block in the preview
  // of the field's language, and in another language's form beside it (scroll-together.js).
  const told = (event) => {
    const view = editor?.view;
    if (mode !== 'editor' || !view?.dom.contains(event.target)) return;
    const block = tellPreview(view, event, paneLocaleOf(frame));
    if (block) showAlongside(frame, block.path);
  };
  // The element ProseMirror draws a block in, where it is one.
  const drawn = (pos) => {
    const shown = editor.view.nodeDOM(pos);
    return shown?.nodeType === Node.ELEMENT_NODE ? shown : null;
  };
  if (withPreview) {
    globalThis.addEventListener(PLACE_EVENT, placed);
    globalThis.addEventListener(LEAD_EVENT, led);
    visual.addEventListener('click', told);
    visual.addEventListener('keyup', told);
    // Its blocks, by their place among the body's blocks, which another language's form beside
    // it scrolls together with; none while it shows the Markdown.
    holdPieces(frame, {
      pieces: () => (mode === 'editor' && editor ? bodyBlocks(editor.view.state.doc).map(({ from }, at) => ({ key: String(at), element: drawn(from) })) : []),
      find: (path) => {
        const found = mode === 'editor' && editor ? blockByPath(editor.view.state.doc, path) : null;
        return found && drawn(found.pos);
      },
    });
  }
  fieldOpened(field);
  // The latest opening, which a value from outside and the toggle start anew.
  field.ready = openEditor();
  return field;
}
