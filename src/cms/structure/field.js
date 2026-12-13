// The structure field: every level of a body as a tree, cards within cards, and the selected one
// as a small form. An editor need not know the structure: a click on a text in the preview opens
// its row, and the line at the top, "Page › … › Item", says where one is. The Markdown mode shows
// the file as it stands (markdown.js), and the two keep to the same block: the caret is put on the
// block selected in the tree, and the block the caret is in is selected back in the tree. The
// value is Markdown, so Sveltia saves it as it saves any field.
//
// Both views mark what the site refuses of the body, from the editor's one list of the open
// form's refusals (form-refusals/list.js). The tree: a red line round the block a refusal is
// about and round the component the page marks for it, a mark on the block's row, and in the
// block's form each refusal in full, at the setting it is about, with a button for each act that
// puts it right (refused.js, refusal-told.js, acts.js). The Markdown: a red line down the side of
// a refused directive and a band behind a refused block (refused-lines.js), and under the text
// the refusals of the block the caret is in, told as a form tells them, with the same buttons.

import { withComponents } from '../../format/components.js';
import rules from '../../format/rules.json' with { type: 'json' };
import { siteComponents } from '../body/components.js';
import { labelInPhrase } from '../../catalogues.js';
import { forPaneOf, paneLocaleOf } from '../form-language.js';
import { caretAtLine } from '../form-refusals/caret.js';
import { LEAD_EVENT, openRefusals } from '../form-refusals/list.js';
import { interfaceLanguage, say } from '../interface-language.js';
import { nearestAbove } from '../preview/marked-blocks.js';
import { PLACE_EVENT, SHOW_EVENT } from '../preview/paths.js';
import { tellSelected } from '../preview/selected.js';
import { holdPieces, showAlongside } from '../scroll-together.js';
import { blockOf, bodyAfter, doAct, isOffered, newBlock } from './acts.js';
import { followPane, keepWrapping, mountMarkdownView, wrapsLines } from './markdown.js';
import { everyNode, nodeAt, parentOf, parseBody, pathTo, placeBlock, setAttribute, setLevel, summaryOf, writeBody } from './model.js';
import { actAgain, actPlace, controlAfter, refusalTold, rowMark, toldUnder } from './refusal-told.js';
import { refusedLines } from './refused-lines.js';
import { refusedIn } from './refused.js';
import './field.css';

const KINDS = { heading: 'structure.heading', paragraph: 'structure.paragraph', list: 'structure.list', item: 'structure.item', image: 'structure.image', gallery: 'structure.gallery', embed: 'structure.embed', quote: 'structure.quote', other: 'structure.other' };
// The blocks the tree adds, by the element a type takes for each.
const BLOCK_ELEMENTS = { paragraph: 'paragraph', heading: 'heading', list: 'list' };

const el = (tag, attrs = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value !== undefined && value !== null && value !== false) node.setAttribute(key, value === true ? '' : value);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) node.append(kid);
  return node;
};

const counted = (kind, n) => say(kind === 'images' ? 'structure.images' : 'structure.items', { n });
const summary = (node) => summaryOf(node, counted);

// What is open and selected lives on while the same entry is opened again.
const remembered = new Map();

// An id no other element of the document has, whichever structure field of it asks: `stem` and
// a number of its own.
let ids = 0;
const freshId = (stem) => `${stem}-${(ids += 1)}`;

// `elements`: what the post's type takes. `forms`: the site's forms by name. `editable`: what an
// editor may change of each where it is placed, `{ forms: { <form>: ['button'] } }`. `frames`: those
// an image's focal point is moved by (image/focal-point.js).
export function mountStructureField(host, { value: given, changed, key, forms = [], editable = {}, elements = [], adminHost = null, library = null, frames = [] }) {
  const known = withComponents(rules, siteComponents());
  const directiveRule = (name) => Object.entries(known.elements).find(([, rule]) => rule.directive?.name === name) ?? null;
  const own = siteComponents();
  // The levels a heading takes, by the rule data.
  const levels = known.elements.heading?.levels ?? [];
  const labelOf = (node) => {
    if (node.kind === 'container' || node.kind === 'leaf') {
      if (node.name === 'post-list') return say('structure.postList');
      if (node.name === 'form') return say('structure.form');
      if (node.name === 'consent-objection') return say('structure.consentObjection');
      return own[node.name]?.label ?? node.name;
    }
    return say(KINDS[node.kind] ?? 'structure.other');
  };
  // A directive's setting as it is declared: as the configuration gives one of the type `dataset`,
  // the datasets the site declares by their labels (config.js), which the rule data has not, and
  // any other as the rule data has it.
  const settingOf = (node, name) => {
    const given = own[node.name]?.attributes?.[name];
    return given?.type === 'dataset' ? given : directiveRule(node.name)?.[1].directive?.attributes?.[name];
  };
  // What an act needs of the field (acts.js): a block the tree adds is one the post's type takes,
  // and begins with these words, a heading on the third level or the nearest of those a heading
  // takes.
  const tools = { components: own, elements, levels, words: { text: say('structure.newText'), heading: say('structure.newHeading'), item: say('structure.newItem') }, settingOf };
  // The field's labels, for the words on an act's button (refusal-told.js): a setting by the
  // label its form has, a value as its menu names it, and a component by its label.
  const about = {
    settingLabel: (node, name) => own[node?.name]?.attributes?.[name]?.label ?? name,
    valueLabel: (node, name, value) => (node ? settingOf(node, name)?.valueLabels?.[value] : undefined) ?? String(value),
    blockLabel: (element) => Object.values(own).find((component) => component.element === element)?.label ?? element,
  };

  const frame = el('div', { class: 'konzilo-tree' });
  host.append(frame);
  holdPieces(frame);
  const memory = remembered.get(key) ?? { open: new Set(), selected: null };
  remembered.set(key, memory);

  let value = given ?? '';
  let root;
  let mode = 'tree';
  let selected = null;
  let query = '';
  let problem = null;
  let ownValue = value;
  const open = new Set();
  let timer = null;

  // Whether the text could be read as a tree: one that cannot is shown as Markdown.
  const loadTree = (text) => {
    try {
      root = parseBody(text);
      problem = writeBody(root) === text.trim() ? null : say('structure.rewrites');
      return true;
    } catch (error) {
      root = parseBody('');
      mode = 'markdown';
      problem = say('structure.unreadable', { reason: error.message });
      return false;
    }
  };

  const pathKey = (node) => pathTo(root, node)?.join('.');
  const restore = () => {
    open.clear();
    for (const path of memory.open) {
      const node = nodeAt(root, path.split('.').map(Number));
      if (node) open.add(node);
    }
    selected = memory.selected ? nodeAt(root, memory.selected.split('.').map(Number)) : null;
  };
  const remember = () => {
    memory.open = new Set([...open].map(pathKey).filter(Boolean));
    memory.selected = selected ? pathKey(selected) : null;
  };

  const flush = () => {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
    ownValue = writeBody(root);
    value = ownValue;
    changed(value);
  };
  const edited = () => {
    clearTimeout(timer);
    timer = setTimeout(flush, 120);
  };

  // The selected block, shown in the preview of the field's language, and brought into sight in
  // another language's form beside it (scroll-together.js). `mark`: the block's mark on the page
  // where that is known, as for a block a refusal names; left out, its place in the tree.
  const showSelected = (node, mark = null) => {
    const path = pathTo(root, node);
    if (!path) return;
    globalThis.dispatchEvent(new CustomEvent(SHOW_EVENT, { detail: { path: mark ?? path.join('.'), text: summary(node), locale: paneLocaleOf(frame) } }));
    showAlongside(frame, path.join('.'));
  };

  // Which block is selected, told to the preview of the field's language whenever it is another
  // one or stands elsewhere in the body: the page draws the line round a refused block whole
  // while the selected block is that block or stands in it.
  let toldSelected;
  const tellOfSelected = () => {
    const path = selected ? pathKey(selected) ?? null : null;
    if (path === toldSelected) return;
    toldSelected = path;
    tellSelected(path, paneLocaleOf(frame));
  };

  const ancestors = (node) => {
    const chain = [];
    let at = parentOf(root, node);
    while (at && at !== root) {
      chain.unshift(at);
      at = parentOf(root, at);
    }
    return chain;
  };

  let focusAfter = false;
  // A block selected opens with what it holds, but where `unfold` is false: one moved stays as
  // it was, folded or open.
  function select(node, { focus = true, show = true, unfold = true } = {}) {
    selected = node;
    for (const up of ancestors(node)) open.add(up);
    if (unfold && (node.children ?? []).length > 0) open.add(node);
    focusAfter = focus;
    remember();
    render();
    if (show) showSelected(node);
  }

  const summaries = new Map();
  const refreshSummary = () => {
    for (const [node, target] of summaries) target.textContent = summary(node);
  };
  const cleanups = [];

  // What the tree has drawn of each node: its item, its row, and its form where that is shown.
  const drawn = new Map();
  // The body the form holds, which the list's refusals are of: the one the tree was read from or
  // has written, or, while a change of the tree's own waits to be written, what it writes.
  const heldBody = () => (timer === null ? value : writeBody(root));
  // The refusals of this field's body, and the blocks the page marks for them: those of the
  // language of the field's pane, and every one on a site in one language.
  const refusalsHere = () => openRefusals.refusals().filter((one) => forPaneOf(frame, one.locale));
  const markedHere = () => openRefusals.marked().filter((one) => forPaneOf(frame, one.locale));

  // The body an act was last done to, as the act left it, until its refusals are answered: the
  // field waits meanwhile, and a button of a refusal told does nothing, since what is told is of
  // the body before, and an act done twice would be done to another body than it was given for.
  // A body changed otherwise since is waited for no more.
  let done = null;
  const waits = () => {
    if (done !== null && (done !== value || openRefusals.answeredFor(value))) done = null;
    return done !== null;
  };

  // The focus after an act's button is gone or drawn anew, `place` where it stood in the block's
  // form (refusal-told.js): on the button of the same act of the same refusal where that is still
  // told, else on the control that stood next after it in the form, else on the block's name.
  const focusFrom = (place) => {
    const { form, row } = drawn.get(selected) ?? {};
    const next = form && place ? actAgain(form, place) ?? controlAfter(form, place) : null;
    (next ?? row?.querySelector('.konzilo-tree-name'))?.focus({ preventScroll: true });
  };

  // An act of a refusal's, done by its button: through the tree's own changes, written at once,
  // and the refusals asked for anew. The block stays selected, so that what is still wrong with it
  // goes on being told.
  const press = (act, refusal, button) => {
    const place = actPlace(button, drawn.get(selected)?.form);
    // What a text's own field still holds is written first.
    for (const clean of cleanups.splice(0)) clean();
    if (!doAct(root, act, tools)) {
      render();
      focusFrom(place);
      return;
    }
    const node = blockOf(root, act.path);
    if (act.act === 'add' && node) open.add(node);
    edited();
    flush();
    done = value;
    remember();
    render();
    openRefusals.again();
    focusFrom(place);
  };

  // Where the form tells a refusal: at the label of the setting it is about, a heading's level
  // among them, or at the top of the form, where it is about none the form has. `acts`: its acts
  // as they are done to the tree.
  const placeIn = (form, refusal, acts) => {
    const fields = [...form.children].filter((field) => !field.hidden);
    if (refusal.attribute !== undefined) return fields.find((field) => field.dataset.setting === refusal.attribute) ?? null;
    if (acts.some((act) => act?.act === 'level' && blockOf(root, act.path) === selected)) return fields.find((field) => field.dataset.level !== undefined) ?? null;
    return null;
  };

  // The selected block's refusals, told in its form, in the list's order: those about a setting
  // under its label, whose control says that it is not right and by what, and the others at the
  // top. A block folded away has no form, and its row's mark alone.
  const tellRefusals = (refused) => {
    const { form } = drawn.get(selected) ?? {};
    if (!form) return;
    // A button of a refusal that has the focus keeps it, where its refusal is told again.
    const focused = actPlace(document.activeElement, form);
    for (const old of form.querySelectorAll(':scope > .konzilo-tree-refusals')) old.remove();
    for (const field of form.querySelectorAll(':scope > [data-refused]')) {
      delete field.dataset.refused;
      for (const control of field.querySelectorAll('[aria-invalid]')) {
        control.removeAttribute('aria-invalid');
        control.removeAttribute('aria-describedby');
      }
    }
    const places = new Map();
    for (const refusal of refused.told.get(selected) ?? []) {
      const place = placeIn(form, refusal, refused.acts.get(refusal));
      places.set(place, [...(places.get(place) ?? []), refusal]);
    }
    const waiting = waits();
    for (const [place, refusals] of places) {
      const box = el('div', { class: 'konzilo-tree-refusals', id: freshId('konzilo-tree-refusals') }, refusals.map((refusal) => refusalTold(refusal, { tree: { root, tools, about }, acts: refused.acts.get(refusal), press, waits: waiting })));
      if (place === null) form.prepend(box);
      else {
        place.after(box);
        place.dataset.refused = '';
        for (const control of place.querySelectorAll('select, textarea, input')) {
          control.setAttribute('aria-invalid', 'true');
          control.setAttribute('aria-describedby', box.id);
        }
      }
    }
    if (focused !== null) focusFrom(focused);
  };

  // The marks of what the site refuses, drawn over the view as it stands, so that a refusal that
  // comes or goes while the body is written in leaves the focus and the caret where they are. In
  // the Markdown the view draws itself, with its marks and what is told under its text
  // (markdown.js). In the tree: the line round a row, the mark on it, by which the row's name is
  // described, so that whoever goes from name to name is told of a refused block, and the
  // selected block's refusals in its form (refused.js).
  const drawRefused = () => {
    if (mode === 'markdown') markdown?.view.draw();
    if (mode !== 'tree') return;
    const refused = refusedIn(root, { text: heldBody(), refusals: refusalsHere(), marked: markedHere(), open, selected });
    for (const [node, { item, row }] of drawn) {
      const line = refused.lines.get(node);
      if (line === undefined) delete item.dataset.refused;
      else item.dataset.refused = line;
      const name = row.querySelector('.konzilo-tree-name');
      row.querySelector(':scope > .konzilo-tree-mark')?.remove();
      name.removeAttribute('aria-describedby');
      const held = refused.marks.get(node);
      if (held === undefined) continue;
      const mark = rowMark(held, { id: freshId('konzilo-tree-mark') });
      row.querySelector('.konzilo-tree-actions').before(mark);
      name.setAttribute('aria-describedby', mark.id);
    }
    tellRefusals(refused);
  };
  const unwatch = openRefusals.watch(drawRefused);

  const textField = (labelText, read, write, { rows = 1 } = {}) => {
    const input = el('textarea', { rows });
    input.value = read();
    const grow = () => {
      input.style.height = 'auto';
      input.style.height = `${input.scrollHeight + 2}px`;
    };
    input.addEventListener('input', () => {
      write(input.value.replace(/\n\s*\n/g, '\n'));
      grow();
      refreshSummary();
      edited();
    });
    requestAnimationFrame(grow);
    return el('label', {}, labelText, input);
  };

  const attributeField = (node, name, setting, label) => {
    const current = node.attrs[name] ?? setting.default ?? '';
    const write = (next) => {
      setAttribute(node, name, next, setting);
      refreshSummary();
      edited();
    };
    if (setting.type === 'boolean') {
      const input = el('input', { type: 'checkbox' });
      input.checked = String(current) === 'true';
      input.addEventListener('change', () => {
        if (input.checked === (setting.default === true)) delete node.attrs[name];
        else node.attrs[name] = String(input.checked);
        edited();
      });
      return el('label', { class: 'konzilo-tree-check', 'data-setting': name }, input, label);
    }
    if (setting.values) {
      const listed = setting.values.map(String);
      // No value is a choice of its own for a setting that need not be set and has none by default,
      // which empties it, and the directive is then written without it. One that must be set has it
      // only until it is set, as words that cannot be chosen, and one with a value by default only
      // where it is written empty.
      const settable = !setting.required && !Object.hasOwn(setting, 'default');
      const none = !listed.includes('') && (settable || current === '');
      const choice = el('select', { required: Boolean(setting.required) }, [
        none ? el('option', { value: '', disabled: Boolean(setting.required) }, say(setting.required ? 'structure.choose' : 'structure.none')) : null,
        // A value that is none of its values shows as it stands until changed, as a dataset the
        // site no longer declares.
        current === '' || listed.includes(String(current)) ? null : el('option', { value: String(current) }, String(current)),
        ...setting.values.map((one) => el('option', { value: String(one) }, one === '' ? say('structure.none') : setting.valueLabels?.[one] ?? String(one))),
      ]);
      choice.value = String(current);
      choice.addEventListener('change', () => write(choice.value));
      return el('label', { 'data-setting': name }, label, choice);
    }
    const field = textField(label, () => node.attrs[name] ?? '', write);
    field.dataset.setting = name;
    return field;
  };

  const imageFields = (node) => {
    const picture = el('img', { alt: '' });
    const shown = library?.picture && /media\/.+$/.test(node.src) ? Promise.resolve(library.picture(node.src)).catch(() => null) : Promise.resolve(null);
    void shown.then((address) => {
      if (address) picture.src = address;
    });
    // Its focal point, moved over its picture in a dialog of its own, where there is one to show.
    const focal = el('button', {
      type: 'button',
      onclick: async () => {
        const address = await shown;
        if (!address) return;
        const { moveFocalPoint } = await import('../image/focal-point.js');
        const answer = await moveFocalPoint({ address, focalPoint: node.focalPoint ?? null, frames });
        if (answer === null) return;
        node.focalPoint = answer.focalPoint;
        edited();
      },
    }, say('image.focalPointMove'));
    const choose = el('button', {
      type: 'button',
      onclick: async () => {
        const { chooseImage } = await import('../body/chooser.js');
        const chosen = await chooseImage({ library });
        if (!chosen) return;
        node.src = chosen.src;
        if (chosen.alt) node.alt = chosen.alt;
        node.width = chosen.displayWidth ?? null;
        node.focalPoint = chosen.focalPoint ?? null;
        edited();
        render();
      },
    }, say('structure.otherImage'));
    return [picture, library ? choose : null, library ? focal : null, textField(say('structure.alt'), () => node.alt, (next) => {
      node.alt = next;
    })];
  };

  // A paragraph is written in the body field itself, alone, which answers no click in the
  // preview of its own: the tree does, and places no directive of its own: the tree does that too.
  const bodyField = (node) => {
    const holder = el('div', { class: 'konzilo-tree-body' });
    void import('../body/field.js').then(({ mountBodyField }) => {
      if (!holder.isConnected) return;
      const mounted = mountBodyField(holder, {
        value: node.text,
        changed: (next) => {
          node.text = next;
          refreshSummary();
          edited();
        },
        elements,
        // The tree holds the directives, forms and components among them, and the paragraph none.
        directives: false,
        site: { forms, editable },
        adminHost,
        library,
        frames,
        withPreview: false,
      });
      cleanups.push(() => {
        mounted.flush();
        mounted.destroy();
      });
    });
    return holder;
  };

  const formOf = (node) => {
    const fields = [];
    const note = (words) => fields.push(el('p', { class: 'konzilo-tree-note' }, words));
    switch (node.kind) {
      case 'heading': {
        fields.push(textField(say('structure.heading'), () => node.text, (next) => {
          node.text = next.replace(/\n/g, ' ');
        }));
        // Its level, among those a heading takes; one that is none of them shows as it stands
        // until changed.
        const level = el('select', {}, [
          levels.includes(node.level) ? null : el('option', { value: String(node.level) }, String(node.level)),
          ...levels.map((one) => el('option', { value: String(one) }, String(one))),
        ]);
        level.value = String(node.level);
        level.addEventListener('change', () => {
          setLevel(node, Number(level.value));
          refreshSummary();
          edited();
        });
        fields.push(el('label', { 'data-level': true }, say('structure.level'), level));
        break;
      }
      case 'paragraph':
      case 'gallery':
      case 'embed':
        fields.push(bodyField(node));
        break;
      case 'item':
        fields.push(textField(say('structure.item'), () => node.text, (next) => {
          node.text = next.replace(/\n/g, ' ');
        }));
        break;
      case 'quote':
      case 'other':
        fields.push(textField(labelOf(node), () => node.text, (next) => {
          node.text = next;
        }, { rows: 4 }));
        break;
      case 'image':
        fields.push(...imageFields(node));
        break;
      case 'list':
        note(say('structure.listNote', { n: node.children.length }));
        break;
      case 'leaf':
      case 'container': {
        const [, rule] = directiveRule(node.name) ?? [];
        const declared = rule?.directive;
        if (node.kind === 'leaf' && node.label !== null) {
          fields.push(textField(say('structure.text'), () => node.label, (next) => {
            node.label = next.replace(/\n/g, ' ');
          }));
        }
        if (node.name === 'form') {
          const choice = el('select', {}, forms.map((one) => el('option', { value: one }, one)));
          choice.value = node.attrs.name;
          // The button's text, where the form lets an editor change it: empty, the form's own.
          const allowsButton = () => (editable.forms?.[node.attrs.name] ?? []).includes('button');
          const button = textField(say('structure.buttonText'), () => node.attrs.button ?? '', (next) => {
            const text = next.replace(/\n/g, ' ');
            if (text.trim() === '') delete node.attrs.button;
            else node.attrs.button = text;
          });
          button.dataset.setting = 'button';
          // A text the form no longer allows shows too, so that the editor can take it out.
          button.hidden = !allowsButton() && node.attrs.button === undefined;
          choice.addEventListener('change', () => {
            node.attrs.name = choice.value;
            if (!allowsButton()) {
              delete node.attrs.button;
              button.querySelector('textarea').value = '';
            }
            button.hidden = !allowsButton();
            edited();
          });
          fields.push(el('label', { 'data-setting': 'name' }, say('structure.whichForm'), choice), button);
          note(say('structure.formNote'));
        } else if (node.name === 'post-list') {
          note(say('structure.postListNote'));
          const number = textField(say('structure.number'), () => node.attrs.number ?? '10', (next) => {
            node.attrs.number = next.trim();
          });
          number.dataset.setting = 'number';
          fields.push(number);
        } else {
          for (const name of Object.keys(declared?.attributes ?? {})) fields.push(attributeField(node, name, settingOf(node, name), about.settingLabel(node, name)));
          if (fields.length === 0) note(node.kind === 'container' ? say('structure.nothingHere') : say('structure.nothingToSet'));
        }
        break;
      }
      default:
    }
    return el('div', { class: 'konzilo-tree-form' }, fields);
  };

  // What may be added where: a list takes items, and anything else the blocks and components the
  // type takes, but the core's own directives, which are added in the body field.
  const addChoices = (parent) => {
    if (parent.kind === 'list') return [['item', say('structure.item')]];
    const blocks = Object.entries(BLOCK_ELEMENTS).filter(([, element]) => isOffered(element, tools)).map(([kind]) => [kind, say(KINDS[kind])]);
    const components = Object.values(own).filter((component) => isOffered(component.element, tools)).map((component) => [`c:${component.name}`, component.label]);
    return [...blocks, ...components];
  };

  const add = (parent, choice) => {
    const node = choice === 'item' ? { kind: 'item', text: tools.words.item } : newBlock(choice.startsWith('c:') ? own[choice.slice(2)].element : BLOCK_ELEMENTS[choice], tools);
    placeBlock(parent, node);
    edited();
    select(node);
  };

  const move = (node, by) => {
    const parent = parentOf(root, node);
    const at = parent.children.indexOf(node);
    const to = at + by;
    if (to < 0 || to >= parent.children.length) return;
    parent.children.splice(at, 1);
    parent.children.splice(to, 0, node);
    edited();
    select(node, { focus: false, unfold: false });
  };
  const remove = (node) => {
    const parent = parentOf(root, node);
    parent.children.splice(parent.children.indexOf(node), 1);
    selected = parent === root ? null : parent;
    edited();
    remember();
    render();
  };

  // What can hold something is a card, and the cards stand in one another as the bands of the
  // page do. What is only text is a row in its card. Depth gives a card its tone. A row is marked
  // with its place among the rows beside it, by which another language's form beside it scrolls
  // together with it, row by row (scroll-together.js).
  function rowOf(node, depth = 0, place = 0) {
    const box = Array.isArray(node.children);
    const hasKids = box && node.children.length > 0;
    const isOpen = open.has(node);
    const isSelected = selected === node;
    const text = el('span', { class: 'konzilo-tree-text' }, summary(node));
    summaries.set(node, text);
    const toggle = () => {
      if (isOpen) open.delete(node);
      else open.add(node);
    };
    const row = el('div', { class: 'konzilo-tree-row', 'data-selected': String(isSelected) },
      box ? el('button', { class: 'konzilo-tree-caret', type: 'button', disabled: !hasKids, 'aria-label': say(isOpen ? 'structure.close' : 'structure.open'), 'aria-expanded': hasKids ? String(isOpen) : undefined, onclick: () => {
        toggle();
        remember();
        render();
        // The focus stays on the block's caret, drawn anew, so that the key that folded it opens it.
        summaries.get(node)?.closest('.konzilo-tree-row').querySelector('.konzilo-tree-caret').focus();
      } }, '›') : null,
      el('button', { class: 'konzilo-tree-name', type: 'button', onclick: () => {
        if (isSelected && hasKids) toggle();
        select(node);
      } }, el('span', { class: 'konzilo-tree-type' }, labelOf(node)), text),
      el('span', { class: 'konzilo-tree-actions' },
        el('button', { type: 'button', title: say('structure.up'), 'aria-label': say('structure.up'), onclick: () => move(node, -1) }, '↑'),
        el('button', { type: 'button', title: say('structure.down'), 'aria-label': say('structure.down'), onclick: () => move(node, 1) }, '↓'),
        el('button', { type: 'button', title: say('structure.remove'), 'aria-label': say('structure.remove'), onclick: () => {
          // The kind in the middle of the question, with a small letter, but in an abbreviation.
          if (globalThis.confirm(say('structure.removeAsk', { what: labelInPhrase(labelOf(node), interfaceLanguage()) }))) remove(node);
        } }, '✕')));
    const item = el('li', {
      class: box ? 'konzilo-tree-box' : 'konzilo-tree-leaf',
      'data-kind': node.kind,
      'data-name': node.name,
      'data-selected': String(isSelected),
      'data-open': String(hasKids && isOpen),
      'data-konzilo-line-up': String(place),
      style: box ? `--depth: ${depth}` : undefined,
    }, row);
    // A block folded away is its row alone, selected or not: its form, and where to add to it,
    // open with what it holds.
    const folded = hasKids && !isOpen;
    const form = isSelected && !folded ? formOf(node) : null;
    drawn.set(node, { item, row, form });
    if (form) item.append(form);
    if (hasKids && isOpen) item.append(el('ul', { class: 'konzilo-tree-kids' }, node.children.map((child, at) => rowOf(child, depth + 1, at))));
    if (isSelected && box && !folded) item.append(addRow(node));
    return item;
  }

  function addRow(parent) {
    const choices = addChoices(parent);
    if (choices.length === 0) return el('div');
    const choice = el('select', { 'aria-label': say('structure.add'), onchange: (event) => {
      if (event.target.value) add(parent, event.target.value);
    } },
    el('option', { value: '' }, say('structure.addHere')),
    choices.map(([one, words]) => el('option', { value: one }, words)));
    return el('div', { class: 'konzilo-tree-add' }, choice);
  }

  // The page's way down to what is selected.
  function crumbs() {
    if (!selected) return el('p', { class: 'konzilo-tree-crumbs' }, say('structure.start'));
    const chain = [...ancestors(selected), selected];
    const out = [el('button', { type: 'button', onclick: () => {
      selected = null;
      remember();
      render();
    } }, say('structure.page'))];
    for (const node of chain) {
      out.push(' › ');
      if (node === selected) out.push(el('span', { 'aria-current': 'true' }, labelOf(node)));
      else out.push(el('button', { type: 'button', title: summary(node), onclick: () => select(node) }, labelOf(node)));
    }
    return el('nav', { class: 'konzilo-tree-crumbs', 'aria-label': say('structure.where') }, out);
  }

  function hits() {
    if (query.trim().length < 2) return null;
    const wanted = query.trim().toLocaleLowerCase();
    const found = [];
    for (const node of everyNode(root)) {
      if ((node.children ?? []).length > 0 && node.kind !== 'list') continue;
      const text = node.kind === 'container' ? '' : summary(node);
      if (text.toLocaleLowerCase().includes(wanted)) found.push(node);
      if (found.length === 12) break;
    }
    if (found.length === 0) return el('p', { class: 'konzilo-tree-hint' }, say('structure.noHits'));
    return el('ul', { class: 'konzilo-tree-hits' }, found.map((node) => el('li', {}, el('button', { type: 'button', onclick: () => {
      query = '';
      select(node);
    } }, summary(node), el('small', {}, [...ancestors(node), node].map(labelOf).join(' › '))))));
  }

  let searchFocus = false;
  // What was written with the / menu in a text can be several blocks, or something else than
  // text. The tree gives each a row of its own when the field closes.
  const settle = (parent) => {
    for (const node of [...(parent.children ?? [])]) {
      if (!['paragraph', 'gallery', 'embed'].includes(node.kind)) {
        settle(node);
        continue;
      }
      const blocks = parseBody(node.text).children;
      if (blocks.length === 0 || (blocks.length === 1 && blocks[0].kind === node.kind)) continue;
      parent.children.splice(parent.children.indexOf(node), 1, ...blocks);
      if (selected === node) [selected] = blocks;
    }
  };

  // The Markdown view lives for as long as it is shown, so that its caret and what it has scrolled
  // to stay where they are while the field draws its top again: `view`, with `told`, the place
  // under its text for a block's refusals, `said`, where what is told there is read out from, and
  // `does` and `text`, what the buttons there do and the text they were made for.
  let markdown = null;
  const leaveMarkdown = () => {
    markdown?.unfollow();
    markdown?.view.destroy();
    markdown = null;
  };
  // The block at a path of the Markdown's, shown there: the caret on the line it opens on, and the
  // block brought into sight on the page, by its mark there, `mark`, where that is known, as for
  // a block a refusal names; left out, its path in the text.
  const showWritten = (path, mark = path) => {
    markdown.view.putCaret(path);
    globalThis.dispatchEvent(new CustomEvent(SHOW_EVENT, { detail: { path: mark, text: '', locale: paneLocaleOf(frame) } }));
  };
  // An act of a refusal's, done by its button under the Markdown's text: to the text as it stands,
  // which is then written as the tree writes it, and the refusals are asked for anew. The caret is
  // left in the text, on the line the block the refusal stands on opens on, so that what is still
  // wrong with that block goes on being told.
  const pressWritten = (act, refusal, block) => {
    const text = bodyAfter(value, act, tools);
    if (text === null) {
      markdown.view.draw();
      return;
    }
    value = text;
    ownValue = text;
    done = text;
    markdown.view.setValue(text);
    changed(text);
    openRefusals.again();
    markdown.view.putCaret(block.key, { middle: false });
  };
  // The text read as a tree, or null where it cannot be, kept for as long as the text stands.
  let read = null;
  const treeOf = (text) => {
    if (read?.text !== text) {
      read = { text, root: null };
      try {
        read.root = parseBody(text);
      } catch {
        // No tree, then: a refusal is told with no button, and a block has the label its line gives.
      }
    }
    return read.root;
  };
  // What stands under the Markdown's text, above the field's hint: the refusals of the innermost
  // refused block the caret's line is in, or, where it is in none, the way to each block of the
  // page that has one (refusal-told.js). It is made again only where the text or what it tells
  // of is another, and drawn again only where it then says or does something else. What it says
  // is read out from a place of its own, which holds its words and no control, and is written
  // anew only where the words are others, so that it is read out once. A button of it that has
  // the focus keeps it where the same act of the same refusal is told again, and hands it to the
  // text where it is not.
  const tellWritten = () => {
    const { view, told, said } = markdown;
    const marks = view.marks();
    const here = marks.at(view.line());
    const waiting = waits();
    // What its buttons do, beside what it shows: each refusal told with the acts that have a
    // button, whether they wait, and each block led to.
    const does = JSON.stringify([waiting, here ? [here.block.key, here.refusals, here.refusals.map((refusal) => marks.acts.get(refusal))] : marks.stands.map(({ block }) => block.key)]);
    const same = does === markdown.does;
    if (same && value === markdown.text) return;
    Object.assign(markdown, { does, text: value });
    const tree = treeOf(value);
    // A block's label as its row in the tree has it, or as its line says where the text is no tree.
    const label = (block) => {
      const node = tree ? nodeAt(tree, block.path) : block.kind === 'text' ? null : block;
      return node ? labelOf(node) : null;
    };
    const next = toldUnder({ told: here, stands: marks.stands, tree: { root: tree ?? parseBody(''), tools, about }, acts: marks.acts, label, press: pressWritten, lead: (block) => showWritten(block.key), waits: waiting });
    if (next.words.length !== said.children.length || next.words.some((line, at) => !line.isEqualNode(said.children[at]))) said.replaceChildren(...next.words);
    const before = [...told.children];
    if (same && next.parts.length === before.length && next.parts.every((part, at) => part.isEqualNode(before[at]))) return;
    const seen = view.caretSeen();
    const focused = told.contains(document.activeElement) ? actPlace(document.activeElement, told) : undefined;
    told.replaceChildren(...next.parts);
    if (focused !== undefined) ((focused && actAgain(told, focused)) ?? view.textarea).focus({ preventScroll: true });
    // What is told takes its room from the text, so the caret's line is kept in sight.
    if (seen) view.seeCaret();
  };
  const showMarkdown = () => {
    const view = mountMarkdownView({ value, wrap: wrapsLines(), label: say('structure.markdownLabel'), refused: () => ({ refusals: refusalsHere(), marked: markedHere() }), drawn: () => {
      if (markdown) tellWritten();
    }, changed: (next) => {
      value = next;
      ownValue = next;
      changed(next);
    } });
    const told = el('div', { class: 'konzilo-tree-told' });
    // A status message stands apart from what can be pressed: it is words, and is not seen.
    const said = el('div', { class: 'konzilo-tree-said', role: 'status' });
    view.under.append(told, said, el('p', { class: 'konzilo-tree-hint' }, say('structure.markdownHint')));
    frame.replaceChildren(view.element, view.under);
    markdown = { view, told, said, does: null, text: null, unfollow: followPane(frame) };
  };
  // The node at a path, or the nearest above it that the tree has.
  const nodeNear = (path) => nearestAbove(path, (steps) => nodeAt(root, steps));
  // From the Markdown to the tree, where the text can be read as one, with the block the caret was
  // in selected. Where it cannot, the Markdown stays as it is, and the field says why.
  const toTree = () => {
    const place = markdown?.view.place() ?? null;
    if (!loadTree(value)) return false;
    restore();
    mode = 'tree';
    const node = place ? nodeNear(place.path) : null;
    if (node) selected = node;
    return true;
  };

  function render() {
    for (const clean of cleanups.splice(0)) clean();
    settle(root);
    summaries.clear();
    drawn.clear();
    const search = el('input', { class: 'konzilo-tree-search', type: 'search', placeholder: say('structure.find'), 'aria-label': say('structure.find'), value: query, oninput: (event) => {
      query = event.target.value;
      searchFocus = true;
      render();
    } });
    const modes = el('div', { class: 'konzilo-tree-modes', role: 'group', 'aria-label': say('structure.showAs') },
      el('button', { type: 'button', 'aria-pressed': String(mode === 'tree'), onclick: () => {
        if (mode === 'tree') return;
        if (toTree() && selected) select(selected);
        else render();
      } }, say('structure.structure')),
      el('button', { type: 'button', 'aria-pressed': String(mode === 'markdown'), onclick: () => {
        if (mode === 'markdown') return;
        // What a text's own field still holds is written first, so that the Markdown has it.
        for (const clean of cleanups.splice(0)) clean();
        flush();
        remember();
        const path = selected ? pathTo(root, selected) : null;
        mode = 'markdown';
        render();
        // The field is as high as its pane, and is brought to fill it.
        frame.scrollIntoView({ block: 'start' });
        markdown.view.putCaret(path);
      } }, 'Markdown'));
    // Whether long lines wrap, beside the choice of view, while the Markdown is shown.
    const wrap = mode === 'markdown' ? el('button', { class: 'konzilo-tree-wrap', type: 'button', role: 'switch', 'aria-checked': String(wrapsLines()), onclick: ({ currentTarget }) => {
      const on = !wrapsLines();
      keepWrapping(on);
      currentTarget.setAttribute('aria-checked', String(on));
      markdown?.view.setWrap(on);
    } }, say('structure.wrap'), el('span', { class: 'konzilo-tree-wrap-track', 'aria-hidden': 'true' })) : null;
    const top = el('div', { class: 'konzilo-tree-top' }, el('div', { class: 'konzilo-tree-tools' }, search, modes, wrap), mode === 'tree' ? crumbs() : null, mode === 'tree' ? hits() : null);
    const note = problem ? el('p', { class: 'konzilo-tree-problem' }, problem) : '';
    frame.dataset.mode = mode;
    if (mode === 'markdown') {
      if (!markdown) showMarkdown();
      while (frame.firstChild !== markdown.view.element) frame.firstChild.remove();
      markdown.view.element.before(top, note);
    } else {
      leaveMarkdown();
      frame.replaceChildren(top, note, el('ul', { class: 'konzilo-tree-tree' }, root.children.map((node, at) => rowOf(node, 0, at))), el('div', {}, addRow(root)));
    }
    drawRefused();
    if (searchFocus) {
      search.focus();
      search.setSelectionRange(query.length, query.length);
      searchFocus = false;
    }
    if (focusAfter && selected) {
      focusAfter = false;
      const row = frame.querySelector('.konzilo-tree-row[data-selected="true"]');
      row?.scrollIntoView({ block: 'center' });
      row?.parentElement.querySelector('.konzilo-tree-form textarea, .konzilo-tree-form input[type="text"], .konzilo-tree-form select')?.focus();
    }
    tellOfSelected();
  }

  // From the preview: a click on the page, by the block's path, opens its row and brings it into
  // sight, and leaves the focus on the page, so that a key pressed there never lands in a field;
  // on a site in several languages, in the field of the language the preview shows alone.
  const picked = ({ detail }) => {
    if (!frame.isConnected || !forPaneOf(frame, detail.locale)) return;
    const steps = String(detail.path ?? detail.block).split('.').map(Number);
    // While the Markdown is shown, what is written there is read first, and the field stays as it
    // is where that holds no such block, the page being of another body, or cannot be read as a
    // tree.
    if (mode === 'markdown') {
      const written = treeOf(value);
      if (!written || !nodeAt(written, steps) || !toTree()) return;
    }
    // The page counts blocks by what is written, so the tree splits what a text holds first.
    for (const clean of cleanups.splice(0)) clean();
    settle(root);
    const node = nodeAt(root, steps);
    if (!node) return;
    mode = 'tree';
    select(node, { focus: false, show: false });
    frame.querySelector('.konzilo-tree-row[data-selected="true"]')?.scrollIntoView({ block: 'center' });
  };
  globalThis.addEventListener(PLACE_EVENT, picked);

  // From the count beside Save (form-refusals/lead.js): the block a refusal stands on, shown in
  // the view that is open, by the field of the refusal's language alone, which says that it has
  // shown it. The block is the one the refusal is marked on, found by its line with its path
  // (refused-block.js). In the tree it is selected, as its name does it, opened with what it
  // holds and brought into sight; in the Markdown the caret is put at the line the block opens
  // on, in the middle of what is in sight, or at the line the refusal is about where it stands
  // on no block of the page's. The page shows the block too, by the mark the refusal names it by.
  const led = (event) => {
    const { refusal, locale, path, line } = event.detail;
    if (!frame.isConnected || !forPaneOf(frame, locale)) return;
    event.preventDefault();
    if (mode === 'markdown') {
      const { view } = markdown;
      if (path === null) caretAtLine(view.textarea, line);
      else showWritten(refusedLines(view.written(), { refusals: [refusal] }).stands[0]?.block.key ?? path, path);
      return;
    }
    // A refusal counts blocks by what is written, so the tree splits what a text holds first.
    for (const clean of cleanups.splice(0)) clean();
    settle(root);
    const [node = null] = path === null ? [] : [...refusedIn(root, { text: heldBody(), refusals: [refusal] }).told.keys(), nodeNear(path.split('.').map(Number))];
    if (node === null) {
      frame.scrollIntoView({ block: 'nearest' });
      return;
    }
    select(node, { show: false });
    showSelected(node, path);
  };
  globalThis.addEventListener(LEAD_EVENT, led);

  loadTree(value);
  restore();
  render();

  return {
    frame,
    flush,
    setValue(next) {
      const text = next ?? '';
      if (text === ownValue || text === value) return;
      value = text;
      ownValue = text;
      loadTree(text);
      restore();
      markdown?.view.setValue(text);
      render();
    },
    destroy() {
      flush();
      remember();
      globalThis.removeEventListener(PLACE_EVENT, picked);
      globalThis.removeEventListener(LEAD_EVENT, led);
      unwatch();
      leaveMarkdown();
      for (const clean of cleanups.splice(0)) clean();
      tellSelected(null, paneLocaleOf(frame));
      frame.remove();
    },
  };
}
