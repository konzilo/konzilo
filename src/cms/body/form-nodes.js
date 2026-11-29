// A form and the right to object as nodes of the field's own (ADR 0030; ADR 0045; ADR 0049): each
// holds the directive as it was written, so that opening a value changes no byte, and a real edit
// writes it anew in the exact form (forms.js). Each stands at the top of a body, as a directive does.

import { $command, $view } from '@milkdown/kit/utils';

import { made } from './dialog.js';
import { editForm } from './form-edit.js';
import { formText, OBJECTION } from './forms.js';
import { answered, directiveNode, penOn, putAtCursor } from './nodes.js';
import { say } from '../interface-language.js';

const FORM = 'konzilo_form';
const OBJECTION_NODE = 'konzilo_objection';

// A form in a body: its name, its button's text, null for the form's own, and its directive.
export const formNode = directiveNode(FORM, 'konziloForm', { attrs: { name: { validate: 'string' }, button: { default: null, validate: 'string|null' }, value: { validate: 'string' } } });

// The right to object in a body, which has nothing to set.
export const objectionNode = directiveNode(OBJECTION_NODE, 'konziloObjection', { write: () => OBJECTION });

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
// own, and the pen to its dialog. `siteForms`: the site's forms, { forms, labels, editable }, as
// the dialog takes them.
function formControls(initial, view, getPos, siteForms) {
  let node = initial;
  const dom = made('div', 'konzilo-form-field');
  dom.contentEditable = 'false';
  made('span', 'konzilo-form-kind', dom).textContent = say('body.form');
  const label = made('strong', 'konzilo-form-label', dom);
  const button = made('span', 'konzilo-form-button', dom);
  const show = () => {
    label.textContent = siteForms.labels[node.attrs.name] ?? node.attrs.name;
    button.textContent = node.attrs.button === null ? '' : say('body.formButtonSays', { text: node.attrs.button });
    button.hidden = node.attrs.button === null;
  };
  const pen = penOn(dom, say('body.formEdit'), async () => {
    const answer = await editForm({ form: { name: node.attrs.name, button: node.attrs.button }, ...siteForms });
    answered(view, getPos, node, answer, (chosen) => (chosen.name === node.attrs.name && chosen.button === node.attrs.button ? null : formAttrs(chosen)));
    if (!view.isDestroyed) view.focus();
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

export const formView = (siteForms) => $view(formNode.node, () => (node, view, getPos) => formControls(node, view, getPos, siteForms));

// How the right to object shows in the field: what it is, and what visitors see in its place.
export const objectionView = $view(objectionNode.node, () => () => {
  const dom = made('div', 'konzilo-objection-field');
  dom.contentEditable = 'false';
  made('strong', 'konzilo-objection-label', dom).textContent = say('body.objection');
  made('span', 'konzilo-objection-line', dom).textContent = say('body.objectionShows');
  return { dom, update: (next) => next.type.name === OBJECTION_NODE, ignoreMutation: () => true };
});
