// A page with the body field alone, no Sveltia and no Compose: the test mounts it on a value,
// drives it with a real keyboard where an editor would, and reads what it told its owner.

import { toggleMark } from '@milkdown/kit/prose/commands';
import { undo } from '@milkdown/kit/prose/history';
import { NodeSelection, Selection, TextSelection } from '@milkdown/kit/prose/state';

import { mountAuthorsField } from '../../../src/cms/authors/field.js';
import { base64 } from '../../../src/cms/base64.js';
import { convertForUpload } from '../../../src/cms/image/convert.js';
import { displayWidthBox } from '../../../src/cms/image/display-width.js';
import { mountImageField } from '../../../src/cms/image/field.js';
import { coverDrawn, pagesRead } from '../../../src/cms/document/channels.js';
import { mountDocumentCover, mountDocumentFile } from '../../../src/cms/document/field.js';
import { focalPointPicker } from '../../../src/cms/image/focal-point.js';
import { handsFor, loadFormulas, loadReader } from '../../../src/cms/body/check.js';
import { useBodyStyles } from '../../../src/cms/body/body-styles.js';
import { useComponents } from '../../../src/cms/body/components.js';
import { blockAt, bodyBlocks } from '../../../src/cms/body/place.js';
import { mountBodyField } from '../../../src/cms/body/field.js';
import { tellPreview } from '../../../src/cms/body/tell.js';
import { earlyRefusalsOf } from '../../../src/cms/body/pre-save.js';
import { leader } from '../../../src/cms/form-refusals/lead.js';
import { openRefusals } from '../../../src/cms/form-refusals/list.js';
import { useInterfaceLanguage } from '../../../src/cms/interface-language.js';
import { mountStructureField } from '../../../src/cms/structure/field.js';
import { PLACE_EVENT, SHOW_EVENT } from '../../../src/cms/preview/paths.js';
import { wordsShown } from '../../../src/cms/refusals.js';
import { checkBody } from '../../../src/format/body.js';

const EVERY_ELEMENT = ['paragraph', 'heading', 'list', 'quote', 'code', 'table', 'footnotes', 'embed', 'image', 'gallery', 'post-list', 'form', 'inline-math', 'block-math', 'consent-objection'];

let fields = [];

// A library with nothing behind it, for what the field does with one. `throwing` says what it
// fails at; `added` is what it was asked to add, and `addedBytes` each file's bytes, as base64.
// `settings` is how an upload is converted, as the site's settings would say. `held` keeps the
// list from answering until `letTheListGo()`, as Forgejo answers a moment after the chooser opens.
const PICTURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEBgIApD5fRAAAAABJRU5ErkJggg==';
// A picture three wide to two high, 300 × 200, for an image whose address says `wide`. One whose
// address says `held` is at /held/<its file's name> on the page's own origin, which no file of the
// page answers, so that a test serves it, and holds it back, by a route of its own, as a picture
// comes a moment after the dialog that shows it opens.
const WIDE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="#468"/></svg>')}`;
const pictureOf = async (address) => (/no-picture|too-large/.test(address) ? null : address.includes('held') ? `/held/${address.split('/').at(-1)}` : address.includes('wide') ? WIDE : PICTURE);
const libraryWith = ({ entries = [], throwing = {}, settings = { longestSide: 3840, quality: 90 }, held = false }) => {
  const added = [];
  const addedBytes = [];
  let letGo = () => {};
  const answered = held ? new Promise((go) => { letGo = go; }) : null;
  return {
    added,
    addedBytes,
    entries,
    throwing,
    letGo: () => letGo(),
    async list() {
      await answered;
      if (this.throwing.list) throw new Error('the list failed');
      return this.entries;
    },
    async uploadSettings() {
      return settings;
    },
    async add({ file, alt, caption, lossless = false, displayWidth = null }) {
      if (this.throwing.add) throw new Error('the upload failed');
      const width = displayWidth === null ? {} : { displayWidth };
      added.push({ name: file.name, type: file.type, alt, caption, lossless, ...width });
      addedBytes.push(base64(new Uint8Array(await file.arrayBuffer())));
      const entry = { src: `/media/${file.name}`, alt: alt.trim(), caption: caption.trim(), ...width };
      return entry;
    },
    picture: pictureOf,
    isTooLarge: (address) => address.includes('too-large'),
  };
};

// A list item puts back the selection it saw when it mounted, one frame later (Milkdown's
// component does, which is issues 2501 and 2506), so a page with a list settles for a frame
// before it is driven. A person cannot type that soon after opening.
const settled = () => new Promise((resolve) => {
  if (document.querySelector('.milkdown-list-item-block')) requestAnimationFrame(() => setTimeout(resolve, 0));
  else setTimeout(resolve, 0);
});

// The site's forms as the generated configuration gives them: `contact` lets an editor give its
// button a text where it is placed, and `newsletter` does not. The site counts visits without
// storage before consent, so the right to object is on offer.
const FORMS = ['contact', 'newsletter'];
const FORM_LABELS = { contact: 'Contact us', newsletter: 'The newsletter' };
const EDITABLE = { forms: { contact: ['button'], newsletter: [] } };

// The list of titles internal links are chosen from, on a list with nothing behind it: `titles`,
// as the service gives it, or `false` for one that cannot be fetched. The site's public host is
// www.example.com.
const LINKS = { hosts: ['www.example.com'], types: { article: 'Article', page: 'Page' }, taxonomies: { topics: 'Topic' } };
const titlesOf = (titles) => {
  if (titles === null) return null;
  let held = null;
  return {
    held: () => held,
    async read() {
      if (titles === false) throw new Error('the list could not be fetched');
      held = titles;
      return held;
    },
  };
};

// `answering` keeps what the field writes, as an owner would hold it on its way back, until
// the test lets the answers come. `language` is the interface language, which the editor
// names from its configuration, `components` the site's own, and `bodyStyles` the site's body
// styles, { stylesheet, bodyClass }, each as the configuration gives them.
// `lists` is what a post list may name, as the configuration gives it, and `terms` the terms of
// each taxonomy's folder, each { id, name }, which `termsHeld` may change while the field is open,
// and which `holdTheTerms()` keeps from answering until `letTheTermsGo()`, as the source answers a
// moment after a post list's dialog opens.
let termsHeld = {};
let termsWait = null;
const mount = (value, { elements = EVERY_ELEMENT, forms = FORMS, formLabels = FORM_LABELS, editable = EDITABLE, countsWithoutStorage = true, answering = false, library = null, smallestWidth = null, language = 'en', frames = [], lists = null, terms = null, components = {}, titles = null, editing = null, bodyStyles = null } = {}) => {
  useInterfaceLanguage(language);
  useComponents(components);
  useBodyStyles(bodyStyles);
  const changes = [];
  const answers = [];
  const host = document.createElement('div');
  document.body.append(host);
  const changed = (next) => {
    changes.push(next);
    if (answering) answers.push(next);
  };
  const held = library && libraryWith(library);
  termsHeld = terms ?? {};
  const termsOf = terms ? async (folder) => {
    if (termsWait) await termsWait.held;
    return termsHeld[folder] ?? [];
  } : null;
  const site = { forms, formLabels, editable, countsWithoutStorage, lists, terms: termsOf, titles: titlesOf(titles), links: LINKS, language: editing };
  const field = mountBodyField(host, { value, changed, elements, site, adminHost: null, library: held, smallestWidth, frames });
  return { field, changes, host, answers, library: held };
};

const clear = () => {
  // A dialog a test left open goes with the field it was opened from.
  for (const dialog of document.querySelectorAll('dialog.kz-dialog')) dialog.close();
  for (const { field, host } of fields) {
    field.destroy();
    host.remove();
  }
  fields = [];
};

const current = () => fields[0];
const viewOf = (index = 0) => fields[index].field.view;
const source = (index = 0) => fields[index].field.frame.querySelector('.kz-body-source');

const textblocks = (view) => {
  const found = [];
  view.state.doc.descendants((node, pos) => {
    if (node.isTextblock) found.push({ node, pos });
    return !node.isTextblock;
  });
  return found;
};

const selectAt = (view, selection) => {
  view.focus();
  view.dispatch(view.state.tr.setSelection(selection));
};

const toEnd = (index = 0) => {
  if (fields[index].field.mode === 'markdown') {
    const area = source(index);
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
    return;
  }
  const view = viewOf(index);
  view.focus();
  // The first change of selection is what brings Milkdown's trailing paragraph, if any.
  view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));
  view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));
};

const imageHeld = (node) => ({ src: node.attrs.src, alt: node.attrs.alt, caption: node.textContent, ...(node.attrs.width ? { width: node.attrs.width } : {}), ...(node.attrs.focalPoint ? { focalPoint: node.attrs.focalPoint } : {}) });

globalThis.fieldPage = {
  async open(value, options) {
    clear();
    fields = [mount(value, options)];
    await current().field.ready;
    await settled();
    return current().field.mode;
  },
  async openTwo(one, other) {
    clear();
    fields = [mount(one), mount(other)];
    await Promise.all(fields.map(({ field }) => field.ready));
    await settled();
  },
  settled: () => current().field.ready,
  valuesOfTwo() {
    for (const { field } of fields) field.flush();
    return fields.map(({ field }) => field.value);
  },
  focusEnd: () => toEnd(),
  atEmptyBlock: () => viewOf().state.selection.$from.parent.content.size === 0,
  blockName: () => viewOf().state.selection.$from.parent.type.name,
  focusEndOf: (index) => toEnd(index),
  focusParagraphEnd(index) {
    const view = viewOf();
    const { node, pos } = textblocks(view)[index];
    selectAt(view, TextSelection.create(view.state.doc, pos + 1 + node.content.size));
  },
  focusParagraphStart(index) {
    const view = viewOf();
    selectAt(view, TextSelection.create(view.state.doc, textblocks(view)[index].pos + 1));
  },
  selectText(text, skip = 0) {
    const view = viewOf();
    let left = skip;
    let done = false;
    view.state.doc.descendants((node, pos) => {
      if (done || !node.isText) return;
      for (let at = node.text.indexOf(text); at !== -1 && !done; at = node.text.indexOf(text, at + 1)) {
        if (left > 0) left -= 1;
        else {
          selectAt(view, TextSelection.create(view.state.doc, pos + at, pos + at + text.length));
          done = true;
        }
      }
    });
    if (!done) throw new Error(`no text ${text}`);
  },
  runMark(name, attrs) {
    const view = viewOf();
    toggleMark(view.state.schema.marks[name], attrs)(view.state, view.dispatch);
  },
  runCommand: (name) => current().field.command(name),
  // What an editor's first moves do, none of which is an edit.
  poke() {
    const { field } = current();
    if (field.mode === 'markdown') {
      const area = source();
      area.focus();
      area.click();
      area.blur();
      return;
    }
    const { view } = field;
    view.focus();
    view.dom.click();
    view.dispatch(view.state.tr.setSelection(Selection.atStart(view.state.doc)));
    view.dom.blur();
    field.flush();
  },
  undoAll() {
    const { field } = current();
    if (field.mode === 'markdown') {
      const area = source();
      area.focus();
      for (let was = null; was !== area.value;) {
        was = area.value;
        document.execCommand('undo');
      }
      return;
    }
    while (undo(field.view.state, field.view.dispatch));
    field.flush();
  },
  remount() {
    const { field, host } = current();
    field.flush();
    field.frame.remove();
    host.append(field.frame);
  },
  paste({ html, text }) {
    const view = viewOf();
    view.focus();
    const data = new DataTransfer();
    if (html) data.setData('text/html', html);
    if (text) data.setData('text/plain', text);
    if (html && !text) data.setData('text/plain', html.replace(/<[^>]*>/g, ''));
    view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  },
  // What a copy of the selection puts on the clipboard.
  copy() {
    const view = viewOf();
    view.focus();
    const data = new DataTransfer();
    view.dom.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }));
    return { html: data.getData('text/html'), text: data.getData('text/plain') };
  },
  // The early check's verdict, as the browser gives it, each reason in the interface language,
  // on the components the field was last opened with.
  async check(body, forms, editable = {}, elements = EVERY_ELEMENT) {
    const { body: written, problems } = checkBody(body, handsFor(await loadReader(), { elements, forms, editable, formula: await loadFormulas() }));
    return { written, reasons: problems.map(({ reason }) => wordsShown(reason)) };
  },
  added: () => current().library.added,
  addedBytes: () => current().library.addedBytes,
  stopThrowing() {
    current().library.throwing = {};
  },
  letTheListGo: () => current().library.letGo(),
  // The library's entries as they stand.
  libraryEntries: () => current().library.entries,
  // Each image as the document holds it, its display width only where it has one.
  images() {
    const found = [];
    viewOf().state.doc.descendants((node) => {
      if (node.type.name === 'konzilo_image') found.push(imageHeld(node));
    });
    return found;
  },
  // The block a place from the preview leads to, by its place among the body's blocks as the page
  // has them, a table's caption being its table's, or null.
  placeIndex(place) {
    const { doc } = viewOf().state;
    const found = blockAt(doc, place);
    if (!found) return null;
    const top = doc.resolve(found.pos).index(0);
    return bodyBlocks(doc).findIndex(({ pos }) => pos === doc.resolve(found.pos).posAtIndex(top, 0));
  },
  // A click on the preview's page, as the pane tells it, and what the field then frames: the text
  // of the block within the frame, and whether the frame is in sight, or null where it frames none.
  place(detail) {
    for (const ring of document.querySelectorAll('.kz-body-ring')) ring.remove();
    globalThis.dispatchEvent(new CustomEvent(PLACE_EVENT, { detail }));
    const ring = current().field.frame.querySelector('.kz-body-ring');
    if (!ring) return null;
    const around = ring.getBoundingClientRect();
    const within = ({ left, top, right, bottom }) => left >= around.left && top >= around.top && right <= around.right && bottom <= around.bottom;
    const area = ({ width, height }) => width * height;
    const framed = [...viewOf().dom.querySelectorAll('*')].filter((one) => within(one.getBoundingClientRect())).sort((one, other) => area(other.getBoundingClientRect()) - area(one.getBoundingClientRect()))[0];
    return { text: framed?.textContent ?? null, inSight: around.top >= 0 && around.bottom <= globalThis.innerHeight };
  },
  // Where the cursor is, and whether the field has the focus.
  selection: () => ({ from: viewOf().state.selection.from, to: viewOf().state.selection.to }),
  focused: () => current().field.frame.contains(document.activeElement),
  // Focus elsewhere, as a click in the preview's frame takes it.
  blur() {
    document.activeElement?.blur();
  },
  // Each post list as the document holds it, its directive's bytes.
  postLists() {
    const found = [];
    viewOf().state.doc.forEach((node) => {
      if (node.type.name === 'konzilo_post_list') found.push(node.attrs.value);
    });
    return found;
  },
  setTerms(terms) {
    termsHeld = terms;
  },
  holdTheTerms() {
    let letGo;
    const held = new Promise((resolve) => { letGo = resolve; });
    termsWait = { held, letGo };
  },
  letTheTermsGo() {
    termsWait?.letGo();
    termsWait = null;
  },
  // The block at the top level by its index chosen whole, as a click on its handle chooses it.
  chooseBlock(index) {
    const view = viewOf();
    let at = 0;
    view.state.doc.forEach((node, offset, place) => {
      if (place === index) at = offset;
    });
    selectAt(view, NodeSelection.create(view.state.doc, at));
  },
  embeds() {
    const found = [];
    viewOf().state.doc.forEach((node) => {
      if (node.type.name === 'konzilo_embed') found.push(node.attrs.address);
    });
    return found;
  },
  // Each form as the document holds it, and how many rights to object it holds.
  forms() {
    const found = [];
    viewOf().state.doc.forEach((node) => {
      if (node.type.name === 'konzilo_form') found.push({ name: node.attrs.name, button: node.attrs.button });
    });
    return found;
  },
  objections() {
    let found = 0;
    viewOf().state.doc.forEach((node) => {
      if (node.type.name === 'konzilo_objection') found += 1;
    });
    return found;
  },
  galleries() {
    const found = [];
    viewOf().state.doc.forEach((node) => {
      if (node.type.name !== 'konzilo_gallery') return;
      const images = [];
      node.forEach((child) => {
        if (child.type.name === 'konzilo_image') images.push(imageHeld(child));
      });
      found.push({ images, caption: node.lastChild.textContent });
    });
    return found;
  },
  // Each component of the site's own the document holds: its name, its attributes and its text.
  components() {
    const found = [];
    viewOf().state.doc.descendants((node) => {
      if (node.type.name === 'konzilo_leaf' || node.type.name === 'konzilo_labelled_leaf') found.push({ name: node.attrs.name, attributes: node.attrs.attributes, text: node.textContent });
    });
    return found;
  },
  // Each container of the site's own the document holds, outermost first: its name, its
  // attributes and the kinds of the blocks it holds.
  containers() {
    const found = [];
    viewOf().state.doc.descendants((node) => {
      if (node.type.name !== 'konzilo_container') return;
      const blocks = [];
      node.forEach((child) => blocks.push(child.type.name));
      found.push({ name: node.attrs.name, attributes: node.attrs.attributes, blocks });
    });
    return found;
  },
  // The cursor at the start of the first text that reads `text`, or at its end.
  caretAt(text, { end = false } = {}) {
    const view = viewOf();
    let at = null;
    view.state.doc.descendants((node, pos) => {
      if (at !== null || !node.isText) return;
      const index = node.text.indexOf(text);
      if (index !== -1) at = pos + index + (end ? text.length : 0);
    });
    if (at === null) throw new Error(`no text ${text}`);
    selectAt(view, TextSelection.create(view.state.doc, at));
  },
  // The block a place from the preview leads to, as its kind and its text, or null.
  placeFound(place) {
    const found = blockAt(viewOf().state.doc, place);
    return found && { kind: found.node.type.name, text: found.node.textContent };
  },
  // What the field tells the preview of the block the cursor is in, the cursor at `text`, as an
  // arrow key moving it there would.
  told(text) {
    this.caretAt(text);
    let detail = null;
    const heard = (event) => {
      ({ detail } = event);
    };
    globalThis.addEventListener(SHOW_EVENT, heard);
    try {
      tellPreview(viewOf(), { type: 'keyup', key: 'ArrowDown' });
    } finally {
      globalThis.removeEventListener(SHOW_EVENT, heard);
    }
    return detail && detail.path;
  },
  focusLabel(index = 0) {
    const view = viewOf();
    const { node, pos } = textblocks(view).filter((one) => one.node.type.name === 'konzilo_labelled_leaf')[index];
    selectAt(view, TextSelection.create(view.state.doc, pos + 1 + node.content.size));
  },
  selectionIsNode: () => viewOf().state.selection.node?.type.name ?? null,
  // Whether the selection, as the editor's state holds it, stands within `element` of the page.
  selectionIn: (element) => element.contains(viewOf().domAtPos(viewOf().state.selection.from).node),
  focusGalleryCaption(index = 0) {
    const view = viewOf();
    const captions = textblocks(view).filter(({ node }) => node.type.name === 'konzilo_gallery_caption');
    const { node, pos } = captions[index];
    selectAt(view, TextSelection.create(view.state.doc, pos + 1 + node.content.size));
  },
  topBlocks() {
    const found = [];
    viewOf().state.doc.forEach((node) => found.push(node.type.name));
    return found;
  },
  selectAll() {
    const view = viewOf();
    selectAt(view, TextSelection.create(view.state.doc, 1, view.state.doc.content.size - 1));
  },
  focusCaption(index = 0) {
    const view = viewOf();
    const captions = textblocks(view).filter(({ node }) => node.type.name === 'konzilo_image');
    const { node, pos } = captions[index];
    selectAt(view, TextSelection.create(view.state.doc, pos + 1 + node.content.size));
  },
  changes: () => current().changes,
  mode: () => current().field.mode,
  value: () => current().field.value,
  written: () => current().field.written(),
  flush: () => current().field.flush(),
  setValue: (value) => current().field.setValue(value),
  answer() {
    const { field, answers } = current();
    for (const next of answers.splice(0)) field.setValue(next);
  },
  sameEditorAs(mark) {
    const { view } = current().field;
    if (mark) globalThis.markedView = view;
    return globalThis.markedView === view;
  },
  // Each table's caption, by its text.
  tableCaptions() {
    const found = [];
    viewOf().state.doc.forEach((node) => {
      if (node.type.name === 'table_caption') found.push(node.textContent);
    });
    return found;
  },
  focusTableCaption(index = 0) {
    const view = viewOf();
    const { node, pos } = textblocks(view).filter((one) => one.node.type.name === 'table_caption')[index];
    selectAt(view, TextSelection.create(view.state.doc, pos + 1 + node.content.size));
  },
  // Each table's note, by its text.
  tableNotes() {
    const found = [];
    viewOf().state.doc.forEach((node) => {
      if (node.type.name === 'table_note') found.push(node.textContent);
    });
    return found;
  },
  focusTableNote(index = 0) {
    const view = viewOf();
    const { node, pos } = textblocks(view).filter((one) => one.node.type.name === 'table_note')[index];
    selectAt(view, TextSelection.create(view.state.doc, pos + 1 + node.content.size));
  },
  // The top-level block at `index` taken out, as a selection of it and Backspace would.
  removeBlock(index) {
    const view = viewOf();
    let pos = 0;
    for (let at = 0; at < index; at += 1) pos += view.state.doc.child(at).nodeSize;
    view.dispatch(view.state.tr.delete(pos, pos + view.state.doc.child(index).nodeSize));
    current().field.flush();
  },
  tablesAndCells() {
    const count = { table: 0, table_header: 0, table_cell: 0 };
    viewOf().state.doc.descendants((node) => {
      if (node.type.name in count) count[node.type.name] += 1;
    });
    return [count.table, count.table_header + count.table_cell];
  },
  notes: () => [...current().field.frame.querySelectorAll('.kz-body-note')].filter((note) => !note.hidden).map((note) => note.textContent),
};

// The structure field alone (ADR 0065), with the site's forms, its own components and its body
// styles, as the configuration gives them, and the body field it writes a paragraph in.
let structureField = null;
globalThis.structurePage = {
  // `pane`: the field in a pane of that width and height, which scrolls as a form's does in
  // Sveltia, with a field above it and one below. `language`: the interface language. `checked`:
  // the editor's list of the open form's refusals is told of the body as it stands, with the
  // early check of it, as a form in Sveltia tells it. `beside`: a second structure field of the
  // same body stands after it in the document, as another pane of a form holds one.
  open(value, { elements = EVERY_ELEMENT, components = {}, bodyStyles = null, language = 'en', pane = null, checked = false, beside = false } = {}) {
    globalThis.structurePage.close();
    clear();
    useInterfaceLanguage(language);
    useComponents(components);
    useBodyStyles(bodyStyles);
    const host = document.createElement('div');
    const holder = pane ? document.createElement('div') : null;
    if (holder) {
      holder.id = 'structure-pane';
      holder.style.cssText = `width: ${pane.width}px; height: ${pane.height}px; overflow: auto; padding: 0 16px;`;
      const above = document.createElement('p');
      const below = document.createElement('p');
      above.style.height = '240px';
      below.style.height = '240px';
      holder.append(above, host, below);
    }
    document.body.append(holder ?? host);
    const changes = [];
    const body = { elements, forms: FORMS, editable: EDITABLE };
    const listed = (text) => {
      if (checked) openRefusals.form({ bodies: [{ locale: null, body: text }], check: (one) => earlyRefusalsOf(one, body) });
    };
    const told = (next) => {
      changes.push(next);
      listed(next);
    };
    listed(value);
    const held = { host, holder, changes, opened: value, checked, preview: null, asked: 0, other: null };
    held.unasked = openRefusals.asked(() => {
      held.asked += 1;
    });
    held.field = mountStructureField(host, { value, changed: told, key: `structure-${Date.now()}`, forms: FORMS, editable: EDITABLE, elements });
    if (beside) {
      const second = document.createElement('div');
      second.id = 'structure-beside';
      document.body.append(second);
      held.other = { host: second, field: mountStructureField(second, { value, changed: () => {}, key: `structure-beside-${Date.now()}`, forms: FORMS, editable: EDITABLE, elements }) };
    }
    structureField = held;
  },
  // A live preview's answer to the body as it stands: its refusals, a site's own among them, and
  // the blocks its page marks; or that the preview is off, with none.
  answer(answered) {
    if (answered === null) {
      structureField.preview?.close();
      structureField.preview = null;
      return;
    }
    structureField.preview ??= openRefusals.preview();
    structureField.preview.answered({ locale: null, body: structureField.changes.at(-1) ?? structureField.opened, refusals: answered.refusals, marked: answered.marked });
  },
  // How many times the field has asked for its refusals anew.
  asked: () => structureField.asked,
  // A press on the count beside Save: the field is asked to show the first refused block, as the
  // count asks it (form-refusals/lead.js). Gives whether a field showed it.
  lead: () => leader({ refusals: openRefusals.refusals, fieldOf: () => null })() !== null,
  // What the field last told its owner, with what it still held told first, or null where it has
  // told nothing.
  value() {
    structureField.field.flush();
    return structureField.changes.at(-1) ?? null;
  },
  // Another value from the field's owner, as Sveltia hands one written elsewhere.
  setValue: (text) => structureField.field.setValue(text),
  resizePane({ width, height }) {
    structureField.holder.style.width = `${width}px`;
    structureField.holder.style.height = `${height}px`;
  },
  // A click on the block at `path` of the page in the preview.
  pick: (path) => globalThis.dispatchEvent(new CustomEvent(PLACE_EVENT, { detail: { path } })),
  close() {
    structureField?.field.destroy();
    structureField?.other?.field.destroy();
    structureField?.other?.host.remove();
    (structureField?.holder ?? structureField?.host)?.remove();
    structureField?.preview?.close();
    structureField?.unasked();
    if (structureField?.checked) openRefusals.form(null);
    structureField = null;
  },
};

// The authors field alone, on authors with nothing behind them: `authors`, each { id, name }, and
// `throwing`, what they fail at. It records what it told its owner and what it was asked to add.
let authorsField = null;
const failing = {};
globalThis.authorsPage = {
  open(value, { authors = [], throwing = {}, language = 'en' } = {}) {
    authorsField?.field.destroy();
    authorsField?.host.remove();
    useInterfaceLanguage(language);
    Object.assign(failing, { list: false, add: false }, throwing);
    const known = [...authors];
    const added = [];
    const source = {
      async list() {
        if (failing.list) throw new Error('the list failed');
        return [...known];
      },
      async add({ name, biography }) {
        if (failing.add) throw new Error('the commit failed');
        added.push({ name, biography });
        const made = { id: `new${added.length}`, name: name.trim() };
        known.push(made);
        return made;
      },
    };
    const host = document.createElement('div');
    const before = Object.assign(document.createElement('input'), { type: 'text', className: 'before-the-field' });
    before.setAttribute('aria-label', 'Before the field');
    host.append(before);
    document.body.append(host);
    const changes = [];
    const field = mountAuthorsField(host, { value, changed: (next) => changes.push(next), authors: source, label: 'Authors', forID: 'the-authors' });
    authorsField = { field, host, changes, added };
    return field.ready;
  },
  value: () => authorsField.changes.at(-1) ?? null,
  changes: () => authorsField.changes.length,
  added: () => authorsField.added,
  setValue: (value) => authorsField.field.setValue(value),
  stopThrowing() {
    Object.assign(failing, { list: false, add: false });
  },
};

// The image library entry's own file field (ADR 0063), on a library and a draft with nothing
// behind them: what it added, as Sveltia's `addFile` would take it, with its bytes as base64, what
// it wrote, and each choice of Lossless compression it told. `originals`: the files the source
// holds, by their paths, each as base64, which its Download reads, and records the paths it read.
const originalsOf = (originals, record) => async (path) => {
  record.read.push(path);
  if (!Object.hasOwn(originals, path)) return null;
  return new Blob([Uint8Array.from(atob(originals[path]), (character) => character.charCodeAt(0))]);
};
let imageField = null;
let displayWidth = null;
globalThis.imagePage = {
  open({ value = '', lossless = false, settings = { longestSide: 3840, quality: 90 }, smallestWidth = null, originals = {} } = {}) {
    imageField?.field.destroy();
    imageField?.host.remove();
    useInterfaceLanguage('en');
    const host = document.createElement('div');
    host.className = 'the-image-field';
    document.body.append(host);
    const record = { added: [], values: [], told: [], widths: [], read: [] };
    const field = mountImageField(host, {
      value,
      changed: (next) => record.values.push(next),
      addFile: async (file) => {
        record.added.push({ name: file.name, type: file.type, bytes: base64(new Uint8Array(await file.arrayBuffer())) });
        return URL.createObjectURL(file);
      },
      library: { uploadSettings: async () => settings, picture: async () => null },
      exists: async () => false,
      source: { file: originalsOf(originals, record) },
      text: true,
      upload: true,
      smallestWidth,
      lossless,
      chosenLossless: (chosen) => record.told.push(chosen),
      chosenDisplayWidth: (width) => record.widths.push(width),
    });
    imageField = { field, host, record };
  },
  record: () => imageField.record,
  // An image library entry's Display width alone, as its own field draws it, with what it told.
  openDisplayWidth(width = null) {
    displayWidth?.host.remove();
    useInterfaceLanguage('en');
    const host = document.createElement('div');
    host.className = 'the-display-width';
    document.body.append(host);
    const told = [];
    const box = displayWidthBox(host, { label: false, changed: (read) => told.push(read) });
    box.set(width);
    displayWidth = { host, box, told };
  },
  displayWidthTold: () => displayWidth.told,
  note: () => imageField.host.querySelector('.kz-pick-note').textContent,
  // A post's image field, which chooses from `entries` and moves the focal point of its copy by
  // `frames`, with each value it wrote and the library's entries as they stand after.
  openChosen({ value = null, entries = [], frames = [] } = {}) {
    imageField?.field.destroy();
    imageField?.host.remove();
    useInterfaceLanguage('en');
    const host = document.createElement('div');
    host.className = 'the-image-field';
    document.body.append(host);
    const record = { values: [], entries };
    const field = mountImageField(host, {
      value,
      changed: (next) => record.values.push(next),
      library: { list: async () => entries, picture: pictureOf, uploadSettings: async () => ({ longestSide: 3840, quality: 90 }) },
      exists: async () => false,
      frames,
    });
    imageField = { field, host, record };
  },
  // The main language's image, { value, words }, for the field to follow, as a term's other
  // languages' fields do (image/register.js), or null.
  follow: (next) => imageField.field.setFollowed(next),
  alt: () => imageField.host.querySelector('.kz-pick-alt input').value,
};

// An image's focal point alone, as the image library entry's own field draws it (ADR 0055), on a
// picture three wide to two high, with each point it told.
let focal = null;
globalThis.focalPage = {
  open({ focalPoint = null, frames = [], address = 'wide' } = {}) {
    focal?.picker.destroy();
    useInterfaceLanguage('en');
    const told = [];
    const picker = focalPointPicker(document.body, { address: null, focalPoint, frames, changed: (point) => told.push(point) });
    picker.root.classList.add('the-focal-point');
    void pictureOf(address).then((shown) => picker.setAddress(shown));
    focal = { picker, told };
  },
  told: () => focal.told,
  read: () => focal.picker.read(),
  // Each frame, where it stands on the picture, in fractions of its width and height.
  frames: () => [...focal.picker.root.querySelectorAll('.kz-focal-frame')].map((box) => ({
    ratio: box.dataset.ratio,
    label: box.textContent,
    left: Number.parseFloat(box.style.left) / 100,
    top: Number.parseFloat(box.style.top) / 100,
    width: Number.parseFloat(box.style.width) / 100,
    height: Number.parseFloat(box.style.height) / 100,
  })),
};

// The document library entry's own fields (ADR 0063), its file and its cover, on a draft with
// nothing behind it: what each added, as Sveltia's `addFile` would take it, with its bytes as base64,
// what each wrote, and the page count told. `cover` is the entry's cover to start with, and
// `originals` the files the source holds, as the image page's are.
let documentFields = null;
globalThis.documentPage = {
  open({ value = '', pages = null, cover = null, settings = { longestSide: 1600, quality: 90 }, originals = {} } = {}) {
    documentFields?.file.destroy();
    documentFields?.cover.destroy();
    documentFields?.host.remove();
    useInterfaceLanguage('en');
    const host = document.createElement('div');
    host.className = 'the-document-fields';
    document.body.append(host);
    const record = { added: [], files: [], covers: [], pages: [], read: [] };
    const adding = (into) => async (file) => {
      record.added.push({ into, name: file.name, type: file.type, bytes: base64(new Uint8Array(await file.arrayBuffer())) });
      return URL.createObjectURL(file);
    };
    const library = { uploadSettings: async () => settings, picture: async () => null };
    const stopPages = pagesRead.watch((count) => record.pages.push(count));
    const fileHost = Object.assign(document.createElement('div'), { className: 'the-document-file' });
    const coverHost = Object.assign(document.createElement('div'), { className: 'the-document-cover' });
    host.append(fileHost, coverHost);
    const file = mountDocumentFile(fileHost, {
      value,
      pages,
      changed: (next) => record.files.push(next),
      addFile: adding('file'),
      exists: async () => false,
      source: { file: originalsOf(originals, record) },
      library,
      tellPages: (count) => pagesRead.tell(count),
      tellCover: (drawn) => coverDrawn.tell(drawn),
    });
    const coverField = mountDocumentCover(coverHost, {
      value: cover,
      file: value,
      changed: (next) => record.covers.push(next),
      addFile: adding('cover'),
      exists: async () => false,
      library,
      watchDrawn: (listener) => coverDrawn.watch(listener),
    });
    documentFields = { file, cover: coverField, host, record, stopPages };
  },
  record: () => documentFields.record,
  // A file chosen in the file's field, made here, as large as `size` where it is given, its first
  // bytes `head`: what a picker hands the field, without carrying it from the test.
  choose({ head = '%PDF-1.7', size = null, name = 'big.pdf' } = {}) {
    const bytes = new TextEncoder().encode(head);
    const file = new File(size === null ? [bytes] : [bytes, new Uint8Array(size - bytes.length)], name, { type: 'application/pdf' });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    documentFields.file.input.files = transfer.files;
    documentFields.file.input.dispatchEvent(new Event('change'));
  },
};

// The conversion before an upload alone (ADR 0022): a file's bytes in, as base64, and what would be
// uploaded out, with its name, its type and its size.
globalThis.uploadPage = {
  async convert(encoded, name, options) {
    const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
    const { file, size } = await convertForUpload(new File([bytes], name), options);
    return { name: file.name, type: file.type, size, bytes: base64(new Uint8Array(await file.arrayBuffer())) };
  },
};
