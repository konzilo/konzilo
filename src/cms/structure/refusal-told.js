// A refusal as the structure field tells it (ADR 0065), in the interface language: in full, its
// short name, what is wrong and what to do, with one button for each act that would put it right;
// and in short, as the mark on a block's row. The tree's form tells a block's refusals this way,
// and so does what stands under the Markdown's text, by the same module.
//
// `tree`, wherever it is asked for, is the body's tree with what the field knows of it:
// { root, tools, about }. `root`: the tree an act is done to. `tools`: what an act needs of the
// field (acts.js). `about`: the field's labels, each left out where it knows none:
// `settingLabel(node, attribute)`, a setting's label as the form has it; `valueLabel(node,
// attribute, value)`, a value as the setting's menu names it; and `blockLabel(element)`, the label
// of a block by its element's name in the rule data.

import { labelInPhrase } from '../../catalogues.js';
import { REFUSAL_SIGN } from '../../refusals.js';
import { interfaceLanguage, say } from '../interface-language.js';
import { partsShown } from '../refusals.js';
import { blockOf, canDo } from './acts.js';

const el = (document, tag, className, ...kids) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...kids.filter((kid) => kid !== null));
  return node;
};

// The words for a block the tree adds, by its element, and for a mark an act takes out.
const ADDS = { heading: 'structure.actAddHeading', paragraph: 'structure.actAddParagraph', list: 'structure.actAddList' };
const UNMARKS = { strong: 'structure.actUnmarkStrong', em: 'structure.actUnmarkEm', s: 'structure.actUnmarkS', sup: 'structure.actUnmarkSup', sub: 'structure.actUnmarkSub', a: 'structure.actUnmarkA', code: 'structure.actUnmarkCode' };

// The words on the button of an act, which say what it does.
export function actWords(act, { root, about = {} }) {
  const node = blockOf(root, act.path);
  const setting = () => about.settingLabel?.(node, act.attribute) ?? act.attribute;
  switch (act.act) {
    case 'set': return say(node?.attrs?.[act.attribute] === undefined ? 'structure.actChoose' : 'structure.actSet', { setting: setting(), value: about.valueLabel?.(node, act.attribute, act.value) ?? String(act.value) });
    case 'unset': return say('structure.actUnset', { setting: setting() });
    case 'level': return say('structure.actLevel', { level: act.level });
    case 'add': return Object.hasOwn(ADDS, act.block) ? say(ADDS[act.block]) : say('structure.actAdd', { block: about.blockLabel?.(act.block) ?? act.block });
    case 'unmark': return say(UNMARKS[act.mark]);
    default: return '';
  }
}

// What a refusal says in words, each part it has: its short name, what is wrong, and what to do
// after the words for it.
function wordsOf(refusal) {
  const { short, what, how } = partsShown(refusal);
  return { short, what, how: how === null ? null : { head: say('structure.refusalHow'), words: how } };
}

// A refusal told in full, as an element: its short name, what is wrong, what to do under the
// words for it, and one button for each of its acts that has one, each worded by what it does
// (actWords()). One in a site's own words is told as written, with nothing more.
//
// `refusal`: as the editor's list holds one (form-refusals/list.js). `acts`: its acts, in its own
// order, each as it is done to this tree, or null for one with no button (refused.js,
// refused-lines.js); left out, the refusal's own as they are. An act that would change nothing
// has no button either. `press(act, refusal, button)`: does the act, called when its button is
// pressed. `waits()`: whether the refusal is of another body than the form holds, whose answer
// the field waits for: a button then does nothing, and says so as it is drawn, with the focus it
// has.
//
// A button is known by what it does, `data-act`: the refusal it is of and its act, as the refusal
// carries it, so that it is found again when the refusals are told again (actAgain()).
export function refusalTold(refusal, { tree, acts = refusal.acts ?? [], press = () => {}, waits = () => false, document = globalThis.document }) {
  const { short, what, how } = wordsOf(refusal);
  const buttons = acts.flatMap((act, at) => {
    if (act === null || !canDo(tree.root, act, tree.tools)) return [];
    const button = el(document, 'button', '', actWords(act, tree));
    button.type = 'button';
    button.dataset.act = JSON.stringify([refusal.name ?? refusal.reason ?? null, refusal.block?.path ?? null, refusal.attribute ?? null, refusal.acts?.[at] ?? act]);
    // It keeps its place among what takes the focus, which a button that is off does not.
    if (waits()) button.setAttribute('aria-disabled', 'true');
    button.addEventListener('click', () => {
      if (!waits()) press(act, refusal, button);
    });
    return [button];
  });
  return el(document, 'div', 'konzilo-refusal',
    short === null ? null : el(document, 'strong', 'konzilo-refusal-short', short),
    el(document, 'p', 'konzilo-refusal-what', what),
    how === null ? null : el(document, 'p', 'konzilo-refusal-how', el(document, 'b', '', how.head), ` ${how.words}`),
    buttons.length === 0 ? null : el(document, 'div', 'konzilo-refusal-acts', ...buttons));
}

const ACT_BUTTONS = '.konzilo-refusal-acts button';
const CONTROLS = 'button, select, textarea, input';
// The controls of `within` that are no button of an act, a body field's own apart, in order.
const others = (within) => [...within.querySelectorAll(CONTROLS)].filter((control) => !control.matches(ACT_BUTTONS) && control.closest('[hidden], .konzilo-tree-body') === null);

// Where an act's button stands in `within`, the form or the box that tells its refusal: `act`,
// what the button does, and `next`, how many other controls stand before it; or null for what is
// no such button, as whatever else has the focus.
export function actPlace(button, within) {
  if (!button?.matches?.(ACT_BUTTONS) || !within?.contains(button)) return null;
  return { act: button.dataset.act, next: others(within).filter((control) => button.compareDocumentPosition(control) & 2).length };
}

// The button of the same act of the same refusal, where `within` tells it again, or null; and
// the control that stood next after the button, or null where none did.
export const actAgain = (within, place) => [...within.querySelectorAll(ACT_BUTTONS)].find((button) => button.dataset.act === place.act) ?? null;
export const controlAfter = (within, place) => others(within)[place.next] ?? null;

// The mark on a block's row for the refusals it stands for, as an element: the sign of a refusal
// and, in words, the short name of the one refusal, or how many they are where they are more
// than one, or one with no short name. Its `data-count` is how many it stands for, so that
// the marks of a field add up to the count beside Save, and its title has its words where the row
// cuts them short. `id`: its own in the document, by which the row's name is described.
export function rowMark(refusals, { id = null, document = globalThis.document } = {}) {
  const short = refusals.length === 1 ? partsShown(refusals[0]).short : null;
  // The sign says nothing to a screen reader, since the words beside it do.
  const sign = el(document, 'span', 'konzilo-tree-mark-sign');
  sign.setAttribute('aria-hidden', 'true');
  sign.innerHTML = REFUSAL_SIGN;
  const words = short ?? (refusals.length === 1 ? say('structure.problemOne') : say('structure.problemsMany', { n: refusals.length }));
  const mark = el(document, 'span', 'konzilo-tree-mark', sign, el(document, 'span', 'konzilo-tree-mark-words', words));
  if (id !== null) mark.id = id;
  mark.dataset.count = String(refusals.length);
  // Its words in full, where the row has no room for them.
  mark.title = words;
  return mark;
}

// What stands under the Markdown's text: { parts, words }, `parts` the elements of it, with their
// buttons, and `words` what it says as paragraphs of words alone, for what is read out when it
// changes, which holds no control; both empty where there is nothing to tell. Where the caret's
// line is in a refused block: the line that block opens on with the block's label, and each of
// its refusals in full, as the tree's form tells them. Where it is in none and the page has
// refusals: that the line has none, and a way to each block that has one, a button named by the
// line the block opens on and its label, in a list.
//
// `told`: the block whose refusals are told, { block, refusals }, or null. `stands`: every block
// a refusal stands on, each { block, refusals }, down the page (refused-lines.js). `acts`: each
// refusal's acts that have a button, by the refusal (refused-lines.js). `label(block)`: a block's
// label, or null where the field knows none. `press(act, refusal, block)`: does an act of a
// refusal told on a block. `lead(block)`: shows a block. `waits()`: as refusalTold() takes it.
export function toldUnder({ told = null, stands = [], tree, acts = new Map(), label = () => null, press = () => {}, lead = () => {}, waits = () => false, document = globalThis.document }) {
  // A block by its line, counted from 1 as a reader counts, and its label, in the middle of a
  // phrase.
  const named = (block, both, alone) => {
    const known = label(block);
    return known ? say(both, { line: block.line + 1, block: labelInPhrase(known, interfaceLanguage()) }) : say(alone, { line: block.line + 1 });
  };
  const said = (...lines) => lines.filter((line) => line !== null).map((line) => el(document, 'p', '', line));
  if (told !== null) {
    const where = named(told.block, 'structure.toldAt', 'structure.toldAtLine');
    return {
      parts: [
        el(document, 'p', 'konzilo-tree-told-where', where),
        el(document, 'div', 'konzilo-tree-refusals', ...told.refusals.map((refusal) => refusalTold(refusal, { tree, acts: acts.get(refusal), press: (act) => press(act, refusal, told.block), waits, document }))),
      ],
      words: said(where, ...told.refusals.flatMap((refusal) => {
        const { short, what, how } = wordsOf(refusal);
        return [short, what, how === null ? null : `${how.head} ${how.words}`];
      })),
    };
  }
  if (stands.length === 0) return { parts: [], words: [] };
  const ways = stands.map(({ block }) => named(block, 'structure.toldLead', 'structure.toldLeadLine'));
  const leads = el(document, 'ul', 'konzilo-tree-told-leads', ...stands.map(({ block }, at) => {
    const button = el(document, 'button', '', ways[at]);
    button.type = 'button';
    button.addEventListener('click', () => lead(block));
    return el(document, 'li', '', button);
  }));
  // A list drawn without its marks is told as a list all the same.
  leads.setAttribute('role', 'list');
  return { parts: [el(document, 'p', 'konzilo-tree-told-none', say('structure.toldNone')), leads], words: said(say('structure.toldNone'), ways.join(', ')) };
}
