// The structure field: every level of a body as a tree, cards within cards, and the selected one
// as a small form. An editor need not know the structure: a click on a text in the preview opens
// its row, and the line at the top, "Page › … › Item", says where one is. The Markdown mode shows
// the file as it stands (markdown.js), and the two keep to the same block: the caret is put on the
// block selected in the tree, and the block the caret is in is selected back in the tree. The
// value is Markdown, so Sveltia saves it as it saves any field.

import { withComponents } from '../../format/components.js';
import rules from '../../format/rules.json' with { type: 'json' };
import { siteComponents } from '../body/components.js';
import { labelInPhrase } from '../../catalogues.js';
import { forPaneOf, paneLocaleOf } from '../form-language.js';
import { caretAtLine } from '../form-refusals/caret.js';
import { LEAD_EVENT } from '../form-refusals/list.js';
import { interfaceLanguage, say } from '../interface-language.js';
import { PLACE_EVENT, SHOW_EVENT } from '../preview/paths.js';
import { tellSelected } from '../preview/selected.js';
import { holdPieces, showAlongside } from '../scroll-together.js';
import { followPane, keepWrapping, mountMarkdownView, wrapsLines } from './markdown.js';
import { everyNode, nearestLevel, nodeAt, parentOf, parseBody, pathTo, setAttribute, setLevel, summaryOf, writeBody } from './model.js';
import './field.css';

const KINDS = { heading: 'structure.heading', paragraph: 'structure.paragraph', list: 'structure.list', item: 'structure.item', image: 'structure.image', gallery: 'structure.gallery', embed: 'structure.embed', quote: 'structure.quote', other: 'structure.other' };
// What a block the tree adds begins with: a heading on the third level, or the nearest of
// `levels`, those a heading takes.
const NEW_BLOCKS = {
  paragraph: () => ({ kind: 'paragraph', text: say('structure.newText') }),
  heading: (levels) => ({ kind: 'heading', level: nearestLevel(levels), text: say('structure.newHeading') }),
  list: () => ({ kind: 'list', ordered: false, children: [{ kind: 'item', text: say('structure.newItem'), id: `new${Date.now()}` }] }),
};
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
  // another language's form beside it (scroll-together.js).
  const showSelected = (node) => {
    const path = pathTo(root, node);
    if (!path) return;
    globalThis.dispatchEvent(new CustomEvent(SHOW_EVENT, { detail: { path: path.join('.'), text: summary(node), locale: paneLocaleOf(frame) } }));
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
      return el('label', { class: 'konzilo-tree-check' }, input, label);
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
      return el('label', {}, label, choice);
    }
    return textField(label, () => node.attrs[name] ?? '', write);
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
        fields.push(el('label', {}, say('structure.level'), level));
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
          fields.push(el('label', {}, say('structure.whichForm'), choice), button);
          note(say('structure.formNote'));
        } else if (node.name === 'post-list') {
          note(say('structure.postListNote'));
          fields.push(textField(say('structure.number'), () => node.attrs.number ?? '10', (next) => {
            node.attrs.number = next.trim();
          }));
        } else {
          // An attribute of the type `dataset` is offered as the configuration gives it, the
          // datasets the site declares by their labels (config.js), which the rule data has not.
          for (const [name, setting] of Object.entries(declared?.attributes ?? {})) {
            const given = own[node.name]?.attributes?.[name];
            fields.push(attributeField(node, name, given?.type === 'dataset' ? given : setting, given?.label ?? name));
          }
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
    const blocks = Object.entries(BLOCK_ELEMENTS).filter(([, element]) => elements.includes(element)).map(([kind]) => [kind, say(KINDS[kind])]);
    const components = Object.values(own).filter((component) => elements.includes(component.element)).map((component) => [`c:${component.name}`, component.label]);
    return [...blocks, ...components];
  };

  const add = (parent, choice) => {
    let node;
    if (choice === 'item') node = { kind: 'item', text: say('structure.newItem'), id: `new${Date.now()}` };
    else if (choice.startsWith('c:')) {
      const component = own[choice.slice(2)];
      const text = component.form === 'container' ? `:::${component.name}\n\n${say('structure.newText')}\n\n:::` : component.body === 'text' ? `::${component.name}[${say('structure.newText')}]` : `::${component.name}`;
      [node] = parseBody(text).children;
    } else node = { ...NEW_BLOCKS[choice](levels), id: `new${Date.now()}` };
    parent.children.push(node);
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
    if (isSelected && !folded) item.append(formOf(node));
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
  // to stay where they are while the field draws its top again.
  let markdown = null;
  const leaveMarkdown = () => {
    markdown?.unfollow();
    markdown?.view.destroy();
    markdown = null;
  };
  const showMarkdown = () => {
    const view = mountMarkdownView({ value, wrap: wrapsLines(), label: say('structure.markdownLabel'), changed: (next) => {
      value = next;
      ownValue = next;
      changed(next);
    } });
    view.under.append(el('p', { class: 'konzilo-tree-hint' }, say('structure.markdownHint')));
    frame.replaceChildren(view.element, view.under);
    markdown = { view, unfollow: followPane(frame) };
  };
  // The node at a path, or the nearest above it that the tree has.
  const nodeNear = (path) => {
    for (let length = path.length; length > 0; length -= 1) {
      const node = nodeAt(root, path.slice(0, length));
      if (node) return node;
    }
    return null;
  };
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
      markdown.view.draw();
    } else {
      leaveMarkdown();
      frame.replaceChildren(top, note, el('ul', { class: 'konzilo-tree-tree' }, root.children.map((node, at) => rowOf(node, 0, at))), el('div', {}, addRow(root)));
    }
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
    // What was written as Markdown is read first, and a text that cannot be read as a tree stays
    // as Markdown.
    const wasMarkdown = mode === 'markdown';
    if (wasMarkdown && !toTree()) {
      render();
      return;
    }
    // The page counts blocks by what is written, so the tree splits what a text holds first.
    for (const clean of cleanups.splice(0)) clean();
    settle(root);
    const node = nodeAt(root, String(detail.path ?? detail.block).split('.').map(Number));
    if (!node) {
      if (wasMarkdown) render();
      return;
    }
    mode = 'tree';
    select(node, { focus: false, show: false });
    frame.querySelector('.konzilo-tree-row[data-selected="true"]')?.scrollIntoView({ block: 'center' });
  };
  globalThis.addEventListener(PLACE_EVENT, picked);

  // From the count beside Save (form-refusals/lead.js): the block a refusal stands on, shown in
  // the view that is open, by the field of the refusal's language alone, which says that it has
  // shown it. In the tree the block is selected, as its name does it, opened with what it holds
  // and brought into sight, or the nearest block above it that the tree holds; in the Markdown
  // the caret is put at the line the block opens on, in the middle of what is in sight, or at the
  // line the refusal is about where it stands on no block of the tree's. The page shows the block
  // too.
  const led = (event) => {
    const { locale, place, line } = event.detail;
    if (!frame.isConnected || !forPaneOf(frame, locale)) return;
    event.preventDefault();
    if (mode === 'markdown') {
      if (place === null) caretAtLine(markdown.view.textarea, line);
      else {
        markdown.view.putCaret(place);
        globalThis.dispatchEvent(new CustomEvent(SHOW_EVENT, { detail: { path: place, text: '', locale: paneLocaleOf(frame) } }));
      }
      return;
    }
    // A refusal counts blocks by what is written, so the tree splits what a text holds first.
    for (const clean of cleanups.splice(0)) clean();
    settle(root);
    const node = place === null ? null : nodeNear(place.split('.').map(Number));
    if (node === null) frame.scrollIntoView({ block: 'nearest' });
    else select(node);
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
      leaveMarkdown();
      for (const clean of cleanups.splice(0)) clean();
      tellSelected(null, paneLocaleOf(frame));
      frame.remove();
    },
  };
}
