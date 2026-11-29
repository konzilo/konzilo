// A site's own component in the field (ADR 0060): a node of each form, made for each component
// the type takes from its declaration as the configuration gives it (components.js). A leaf with
// no body is an atom, one with a label holds the label's text in place, with the inline elements
// a heading takes, and a container holds the blocks the type takes, edited in place as the rest of
// the body is. Each stands in a frame that names the component, with its attributes' form on it.

import { setBlockType } from '@milkdown/kit/prose/commands';
import { keymap } from '@milkdown/kit/prose/keymap';
import { TextSelection } from '@milkdown/kit/prose/state';
import { $command, $nodeSchema, $prose, $view } from '@milkdown/kit/utils';

import { atDefault, attributesText, refusalOf } from './component-attributes.js';
import { siteComponents } from './components.js';
import { made } from './dialog.js';
import { CONTAINER_NODE, LABEL_NODE } from './format.js';
import { CONTAINER, putAtCursor, TOP_ONLY } from './nodes.js';
import { say } from '../interface-language.js';

export const LEAF = 'konzilo_leaf';
export const LABELLED_LEAF = 'konzilo_labelled_leaf';

// A component's form of node: a container, or a leaf with a label or without.
export const nodeFor = (component) => (component.form === 'container' ? CONTAINER : component.body === 'text' ? LABELLED_LEAF : LEAF);

// A component by its name, as declared; one no longer declared, which a value read anew keeps as
// source, is still written with what it holds, every attribute as it stands.
const componentOf = (name, attributes = {}) => (Object.hasOwn(siteComponents(), name) ? siteComponents()[name] : { name, label: name, form: 'leaf', attributes: Object.fromEntries(Object.keys(attributes).map((key) => [key, { type: 'string' }])) });
const attributesIn = (dom) => {
  try {
    const read = JSON.parse(dom.dataset.attributes ?? '{}');
    return read !== null && typeof read === 'object' && !Array.isArray(read) ? read : {};
  } catch {
    return {};
  }
};

const ATTRS = { name: { validate: 'string' }, attributes: { default: {}, validate: 'object' } };
const domAttrs = ({ name, attributes }) => ({ 'data-name': name, 'data-attributes': JSON.stringify(attributes) });

// A leaf with no body: its name and its attributes, each as the text of its value.
export const leafNode = $nodeSchema(LEAF, () => ({
  group: 'block',
  atom: true,
  isolating: true,
  selectable: true,
  draggable: true,
  attrs: ATTRS,
  parseDOM: [{ tag: 'div[data-konzilo-leaf]', getAttrs: (dom) => ({ name: dom.dataset.name ?? '', attributes: attributesIn(dom) }) }],
  toDOM: ({ attrs }) => ['div', { 'data-konzilo-leaf': '', ...domAttrs(attrs) }],
  parseMarkdown: {
    match: ({ type }) => type === 'konziloLeaf',
    runner: (state, node, type) => state.addNode(type, { name: node.name, attributes: node.attributes }),
  },
  toMarkdown: {
    match: (node) => node.type.name === LEAF,
    runner: (state, node) => state.addNode('html', undefined, `::${node.attrs.name}${attributesText(componentOf(node.attrs.name, node.attrs.attributes), node.attrs.attributes)}`),
  },
}));

// A leaf with a label: what it holds is the label, written in brackets after its name.
export const labelledLeafNode = $nodeSchema(LABELLED_LEAF, () => ({
  group: 'block',
  content: 'inline*',
  isolating: true,
  defining: true,
  selectable: true,
  draggable: true,
  attrs: ATTRS,
  parseDOM: [{ tag: 'div[data-konzilo-labelled-leaf]', getAttrs: (dom) => ({ name: dom.dataset.name ?? '', attributes: attributesIn(dom) }) }],
  toDOM: ({ attrs }) => ['div', { 'data-konzilo-labelled-leaf': '', ...domAttrs(attrs) }, 0],
  parseMarkdown: {
    match: ({ type }) => type === 'konziloLabelledLeaf',
    runner: (state, node, type) => {
      state.openNode(type, { name: node.name, attributes: node.attributes });
      state.next(node.children);
      state.closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === LABELLED_LEAF,
    runner: (state, node) => {
      state.openNode('paragraph');
      state.addNode('html', undefined, `::${node.attrs.name}[`);
      state.openNode(LABEL_NODE);
      state.next(node.content);
      state.closeNode();
      state.addNode('html', undefined, `]${attributesText(componentOf(node.attrs.name, node.attrs.attributes), node.attrs.attributes)}`);
      state.closeNode();
    },
  },
}));

// A container: the blocks it holds, which are what the type takes anywhere in the body, other
// containers among them, written inside its fences (format.js). It stands where a block of the
// body stands, at its top or in a container, and its blocks keep to it: Backspace at the start of
// its first one takes nothing out of it, nor joins it to the block above.
export const containerNode = $nodeSchema(CONTAINER, () => ({
  group: TOP_ONLY,
  content: `(block | ${TOP_ONLY})+`,
  isolating: true,
  defining: true,
  selectable: true,
  draggable: true,
  attrs: ATTRS,
  parseDOM: [{ tag: 'div[data-konzilo-container]', getAttrs: (dom) => ({ name: dom.dataset.name ?? '', attributes: attributesIn(dom) }) }],
  toDOM: ({ attrs }) => ['div', { 'data-konzilo-container': '', ...domAttrs(attrs) }, 0],
  parseMarkdown: {
    match: ({ type }) => type === 'konziloContainer',
    runner: (state, node, type) => {
      state.openNode(type, { name: node.name, attributes: node.attributes });
      state.next(node.children);
      state.closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === CONTAINER,
    runner: (state, node) => {
      state.openNode(CONTAINER_NODE, undefined, { head: `${node.attrs.name}${attributesText(componentOf(node.attrs.name, node.attrs.attributes), node.attrs.attributes)}` });
      state.next(node.content);
      state.closeNode();
    },
  },
}));

// Whether the selection is in a leaf's label.
export const inLabel = ({ selection: { $from } }) => $from.parent.type.name === LABELLED_LEAF;

// A component in place of an empty block, or after the block at the cursor, at the top of the body
// or in the container the cursor is in: a label to write in, with the cursor in it, a container
// with an empty paragraph in it, with the cursor there, or a leaf with no body, with the cursor
// after it.
export const insertComponent = $command('KonziloInsertComponent', () => (name) => (state, dispatch) => {
  if (!Object.hasOwn(siteComponents(), name)) return false;
  const component = siteComponents()[name];
  const type = state.schema.nodes[nodeFor(component)];
  if (!type) return false;
  if (!dispatch) return true;
  if (type.name === CONTAINER) putAtCursor(state, dispatch, type.create({ name, attributes: {} }, state.schema.nodes.paragraph.create()), 2);
  else putAtCursor(state, dispatch, type.create({ name, attributes: {} }), type.name === LABELLED_LEAF ? 1 : null);
  return true;
});

// The container the cursor's block stands right inside, as { node, depth }, or null.
function containerAround({ selection: { $from } }) {
  const depth = $from.depth - 1;
  return depth > 0 && $from.node(depth).type.name === CONTAINER ? { node: $from.node(depth), depth } : null;
}

const inEmptyParagraph = ({ selection: { empty, $from }, schema }) => empty && $from.parent.type === schema.nodes.paragraph && $from.parent.content.size === 0;

// Backspace in a container's one block, an empty paragraph, takes the container away as a whole,
// leaving that paragraph in its place. Enter in an empty paragraph that is the last of several in
// a container leaves the container, for a new block after it, as Enter in a list's last item does.
export const containerKeys = $prose(() => keymap({
  Backspace: (state, dispatch) => {
    const around = containerAround(state);
    if (!around || !inEmptyParagraph(state) || around.node.childCount !== 1) return false;
    if (dispatch) {
      const { $from } = state.selection;
      const pos = $from.before(around.depth);
      const tr = state.tr.replaceWith(pos, pos + around.node.nodeSize, state.schema.nodes.paragraph.create());
      dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 1)).scrollIntoView());
    }
    return true;
  },
  Enter: (state, dispatch) => {
    const around = containerAround(state);
    const { $from } = state.selection;
    if (!around || !inEmptyParagraph(state) || around.node.childCount < 2 || $from.index(around.depth) !== around.node.childCount - 1) return false;
    if (dispatch) {
      // Where the container ends once the empty paragraph has left it.
      const end = $from.after(around.depth) - $from.parent.nodeSize;
      const tr = state.tr.delete($from.before(), $from.after()).insert(end, state.schema.nodes.paragraph.create());
      dispatch(tr.setSelection(TextSelection.create(tr.doc, end + 1)).scrollIntoView());
    }
    return true;
  },
}));

// A label is one line: Enter leaves it for a new block after it, and a line break is none of its.
// Backspace in an empty label takes the leaf away, leaving the block it stood in, as a heading goes
// back to a paragraph; in one with text it goes no further than the label's start.
export const componentKeys = $prose(() => keymap({
  Backspace: (state, dispatch, view) => {
    if (!inLabel(state) || !state.selection.empty || state.selection.$from.parentOffset !== 0) return false;
    if (state.selection.$from.parent.content.size === 0) setBlockType(state.schema.nodes.paragraph)(state, dispatch, view);
    return true;
  },
  Enter: (state, dispatch) => {
    if (!inLabel(state)) return false;
    if (dispatch) {
      const after = state.selection.$from.after();
      const tr = state.tr.insert(after, state.schema.nodes.paragraph.create());
      dispatch(tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView());
    }
    return true;
  },
  'Shift-Enter': inLabel,
}));

// The default a control shows, or null where the attribute has none worth saying.
function defaultWords(setting) {
  if (!Object.hasOwn(setting, 'default') || setting.default === '') return null;
  if (setting.type === 'boolean') return say(setting.default ? 'body.componentDefaultOn' : 'body.componentDefaultOff');
  return say('body.componentDefault', { value: String(setting.default) });
}

// One attribute's control, by its declared type: a menu of its values, a box, a number, or text.
// `value` is the text of its value, or undefined where it is not given.
function controlFor(parent, name, setting, change) {
  const row = made('label', 'konzilo-component-attribute', parent);
  row.dataset.attribute = name;
  made('span', 'konzilo-component-attribute-name', row).textContent = setting.label ?? name;
  const hasDefault = Object.hasOwn(setting, 'default');
  let input;
  if (setting.values) {
    input = made('select', '', row);
    if (!hasDefault) {
      const none = made('option', '', input);
      none.value = '';
      none.textContent = say(setting.required ? 'body.componentChoose' : 'body.componentNone');
      none.disabled = Boolean(setting.required);
    }
    for (const one of setting.values) {
      const option = made('option', '', input);
      option.value = String(one);
      option.textContent = hasDefault && setting.default === one ? say('body.componentDefaultValue', { value: String(one) }) : String(one);
    }
  } else if (setting.type === 'boolean') {
    input = made('input', '', row);
    input.type = 'checkbox';
    row.classList.add('is-box');
  } else {
    input = made('input', '', row);
    input.type = setting.type === 'integer' ? 'number' : 'text';
    if (setting.type === 'integer') input.step = '1';
    if (hasDefault) input.placeholder = String(setting.default);
  }
  input.required = Boolean(setting.required);
  // Named by its label alone, which its default and its refusal beside it would otherwise join.
  input.setAttribute('aria-label', setting.label ?? name);
  const hint = defaultWords(setting);
  if (hint) made('small', 'konzilo-component-default', row).textContent = hint;
  const refusal = made('small', 'konzilo-component-refusal', row);
  refusal.hidden = true;
  refusal.setAttribute('role', 'alert');

  // The text of the value the control shows, or undefined where it stands for no value given.
  const read = () => {
    if (setting.type === 'boolean') {
      const next = String(input.checked);
      return atDefault(setting, next) || (!hasDefault && next === 'false') ? undefined : next;
    }
    const next = input.value;
    return next === '' || atDefault(setting, next) ? undefined : next;
  };
  const refuse = (value) => {
    const words = value === undefined ? null : refusalOf(setting, value, name);
    refusal.textContent = words ?? '';
    refusal.hidden = words === null;
    input.setCustomValidity(words ?? '');
    input.toggleAttribute('aria-invalid', words !== null);
  };
  const show = (value) => {
    if (setting.values) {
      const shown = value ?? (hasDefault ? String(setting.default) : '');
      // A value from the source that is none of its values, shown as it stands until changed.
      input.querySelector('option[data-stray]')?.remove();
      if (shown !== '' && !setting.values.some((one) => String(one) === shown)) {
        const stray = made('option', '', input);
        stray.value = shown;
        stray.textContent = shown;
        stray.dataset.stray = '';
      }
      input.value = shown;
    } else if (setting.type === 'boolean') input.checked = (value ?? String(setting.default ?? false)) === 'true';
    else if (input.ownerDocument.activeElement !== input) input.value = value ?? '';
    refuse(value);
  };
  input.addEventListener(setting.values || setting.type === 'boolean' ? 'change' : 'input', () => {
    const value = read();
    refuse(value);
    change(name, value);
  });
  return { show };
}

// A component's attributes as a small form, made from its declaration, in `parent`: each by the
// site's label, with its default shown, and a value it does not take refused in the site's own
// words. `changed(attributes)` hears of each change, the attributes as a file holds them, one at
// its default left out. { root, show(attributes) } shows another set, leaving a control being
// typed in alone.
export function attributeForm(parent, component, changed) {
  const root = made('div', 'konzilo-component-attributes', parent);
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', say('body.componentAttributes', { component: component.label }));
  let held = {};
  const controls = Object.entries(component.attributes ?? {}).map(([name, setting]) => [name, controlFor(root, name, setting, (which, value) => {
    const next = { ...held };
    if (value === undefined) delete next[which];
    else next[which] = value;
    held = next;
    changed(next);
  })]);
  root.hidden = controls.length === 0;
  return {
    root,
    show(attributes) {
      held = attributes;
      for (const [name, control] of controls) control.show(Object.hasOwn(attributes, name) ? attributes[name] : undefined);
    },
  };
}

// The frame a component stands in: its label, at its head beside its attributes' form, and, where
// it holds something, the element that holds it, `content`. { dom, head, content }.
export function componentFrame(component, { content = null } = {}) {
  const dom = made('div', 'konzilo-component');
  dom.dataset.component = component.name;
  const head = made('div', 'konzilo-component-head', dom);
  head.contentEditable = 'false';
  made('span', 'konzilo-component-label', head).textContent = component.label;
  const held = content === null ? null : made(content, 'konzilo-component-content', dom);
  return { dom, head, content: held };
}

// The view of a component's node, in its frame with its attributes' form, which changes the node's
// attributes as one step each. `content`: the tag of what holds what it holds, or null for an atom.
export function componentView(initial, view, getPos, { content = null, decorate = () => {} } = {}) {
  let node = initial;
  const component = componentOf(node.attrs.name, node.attrs.attributes);
  const frame = componentFrame(component, { content });
  const form = attributeForm(frame.head, component, (attributes) => {
    const pos = getPos();
    if (pos === undefined || view.isDestroyed) return;
    view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, attributes }));
  });
  const refresh = () => {
    form.show(node.attrs.attributes);
    decorate(frame, node);
  };
  refresh();
  return {
    dom: frame.dom,
    contentDOM: frame.content ?? undefined,
    update(next) {
      if (next.type !== node.type || next.attrs.name !== node.attrs.name) return false;
      node = next;
      refresh();
      return true;
    },
    stopEvent: ({ target }) => frame.head.contains(target),
    ignoreMutation: (mutation) => (frame.content === null ? true : mutation.type === 'selection' ? false : !frame.content.contains(mutation.target) || mutation.type === 'attributes'),
  };
}

export const leafView = $view(leafNode.node, () => (node, view, getPos) => componentView(node, view, getPos));

export const labelledLeafView = $view(labelledLeafNode.node, () => (node, view, getPos) => componentView(node, view, getPos, {
  content: 'div',
  decorate: ({ content }, held) => {
    content.dataset.placeholder = say('body.componentLabelHint');
    content.classList.toggle('is-empty', held.content.size === 0);
  },
}));

export const containerView = $view(containerNode.node, () => (node, view, getPos) => componentView(node, view, getPos, {
  content: 'div',
  decorate: ({ dom }) => dom.classList.add('is-container'),
}));
