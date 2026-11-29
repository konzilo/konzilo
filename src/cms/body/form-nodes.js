// A form and the right to object as nodes of the field's own (ADR 0030; ADR 0045; ADR 0049): each
// holds the directive as it was written, so that opening a value changes no byte, and a real edit
// writes it anew in the exact form (forms.js). Each stands at the top of a body, as a directive does.

import { $command, $nodeSchema, $view } from '@milkdown/kit/utils';

import { made } from './dialog.js';
import { editForm } from './form-edit.js';
import { formText, OBJECTION } from './forms.js';
import { penOn, putAtCursor, TOP_ONLY } from './nodes.js';
import { say } from '../interface-language.js';

const FORM = 'konzilo_form';
const OBJECTION_NODE = 'konzilo_objection';

// A form in a body: its name, its button's text, null for the form's own, and its directive.
export const formNode = $nodeSchema(FORM, () => ({
  group: TOP_ONLY,
  atom: true,
  isolating: true,
  selectable: true,
  draggable: true,
  attrs: { name: { validate: 'string' }, button: { default: null, validate: 'string|null' }, value: { validate: 'string' } },
  parseDOM: [
    {
      tag: 'div[data-konzilo-form]',
      getAttrs: (dom) => ({ name: dom.dataset.name ?? '', button: dom.dataset.button ?? null, value: dom.dataset.value ?? '' }),
    },
  ],
  toDOM: ({ attrs: { name, button, value } }) => ['div', { 'data-konzilo-form': '', 'data-name': name, ...(button === null ? {} : { 'data-button': button }), 'data-value': value }],
  parseMarkdown: {
    match: ({ type }) => type === 'konziloForm',
    runner: (state, node, type) => state.addNode(type, { name: node.name, button: node.button, value: node.value }),
  },
  toMarkdown: {
    match: (node) => node.type.name === FORM,
    runner: (state, node) => state.addNode('html', undefined, node.attrs.value),
  },
}));

// The right to object in a body, which has nothing to set.
export const objectionNode = $nodeSchema(OBJECTION_NODE, () => ({
  group: TOP_ONLY,
  atom: true,
  isolating: true,
  selectable: true,
  draggable: true,
  parseDOM: [{ tag: 'div[data-konzilo-objection]' }],
  toDOM: () => ['div', { 'data-konzilo-objection': '' }],
  parseMarkdown: {
    match: ({ type }) => type === 'konziloObjection',
    runner: (state, _, type) => state.addNode(type),
  },
  toMarkdown: {
    match: (node) => node.type.name === OBJECTION_NODE,
    runner: (state) => state.addNode('html', undefined, OBJECTION),
  },
}));

const formAttrs = ({ name, button }) => ({ name, button, value: formText({ name, button }) });

// A form in the body, of what its dialog gave.
export const insertForm = $command('KonziloInsertForm', () => (chosen) => (state, dispatch) => {
  if (!chosen?.name) return false;
  if (dispatch) putAtCursor(state, dispatch, state.schema.nodes[FORM].create(formAttrs(chosen)));
  return true;
});

// The right to object in the body.
export const insertObjection = $command('KonziloInsertObjection', () => () => (state, dispatch) => {
  if (dispatch) putAtCursor(state, dispatch, state.schema.nodes[OBJECTION_NODE].create());
  return true;
});

// How a form shows in the field: what it is, its label, its button's text where it has one of its
// own, and the pen to its dialog. `site`: { forms, labels, editable } as the dialog takes them.
function formControls(initial, view, getPos, site) {
  let node = initial;
  const dom = made('div', 'konzilo-form-field');
  dom.contentEditable = 'false';
  made('span', 'konzilo-form-kind', dom).textContent = say('body.form');
  const label = made('strong', 'konzilo-form-label', dom);
  const button = made('span', 'konzilo-form-button', dom);
  const show = () => {
    label.textContent = site.labels[node.attrs.name] ?? node.attrs.name;
    button.textContent = node.attrs.button === null ? '' : say('body.formButtonSays', { text: node.attrs.button });
    button.hidden = node.attrs.button === null;
  };
  const pen = penOn(dom, say('body.formEdit'), async () => {
    const answer = await editForm({ form: { name: node.attrs.name, button: node.attrs.button }, ...site });
    if (view.isDestroyed) return;
    const pos = getPos();
    if (answer !== null && pos !== undefined) {
      if (answer.remove) view.dispatch(view.state.tr.delete(pos, pos + node.nodeSize));
      else if (answer.name !== node.attrs.name || answer.button !== node.attrs.button) view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, formAttrs(answer)));
    }
    view.focus();
  });
  show();
  return {
    dom,
    update(next) {
      if (next.type !== node.type) return false;
      node = next;
      show();
      return true;
    },
    stopEvent: ({ target }) => pen.contains(target),
    ignoreMutation: () => true,
  };
}

export const formView = (site) => $view(formNode.node, () => (node, view, getPos) => formControls(node, view, getPos, site));

// How the right to object shows in the field: what it is, and what visitors see in its place.
export const objectionView = $view(objectionNode.node, () => () => {
  const dom = made('div', 'konzilo-objection-field');
  dom.contentEditable = 'false';
  made('strong', 'konzilo-objection-label', dom).textContent = say('body.objection');
  made('span', 'konzilo-objection-line', dom).textContent = say('body.objectionShows');
  return { dom, update: (next) => next.type.name === OBJECTION_NODE, ignoreMutation: () => true };
});
