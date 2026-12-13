// A refusal as the structure field tells it (ADR 0065), in the interface language: in full, its
// short name, what is wrong and what to do, with one button for each act that would put it right;
// and in short, as the mark on a block's row. The tree's form tells a block's refusals this way,
// and so does what stands under the Markdown's text, by the same module.

import { labelInPhrase } from '../../catalogues.js';
import { interfaceLanguage, say } from '../interface-language.js';
import { partsShown } from '../refusals.js';
import { blockOf, canDo } from './acts.js';

// The sign of a problem, as the page's own mark has it: a red triangle, which says nothing to a
// screen reader, since the words beside it do.
const SIGN = '<svg viewBox="0 0 16 16" width="16" height="16" focusable="false"><path d="M8 1.5 15 14H1z" fill="#c53030"/><path d="M8 6v4M8 11.7v.3" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg>';

const el = (document, tag, className, ...kids) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...kids.filter((kid) => kid !== null));
  return node;
};

// The words for a block the tree adds, by its element, and for a mark an act takes out.
const ADDS = { heading: 'structure.actAddHeading', paragraph: 'structure.actAddParagraph', list: 'structure.actAddList' };
const UNMARKS = { strong: 'structure.actUnmarkStrong', em: 'structure.actUnmarkEm', s: 'structure.actUnmarkS', sup: 'structure.actUnmarkSup', sub: 'structure.actUnmarkSub', a: 'structure.actUnmarkA', code: 'structure.actUnmarkCode' };

// The words on the button of an act, which say what it does. `root`: the tree the act is done
// to. `about`: what the field knows of its labels, each left out where it knows none:
// `setting(node, attribute)`, a setting's label as the form has it; `value(node, attribute,
// value)`, a value as the setting's menu names it; and `block(element)`, the label of a block by
// its element's name in the rule data.
export function actWords(act, root, about = {}) {
  const node = blockOf(root, act.path);
  const setting = () => about.setting?.(node, act.attribute) ?? act.attribute;
  switch (act.act) {
    case 'set': return say(node?.attrs?.[act.attribute] === undefined ? 'structure.actChoose' : 'structure.actSet', { setting: setting(), value: about.value?.(node, act.attribute, act.value) ?? String(act.value) });
    case 'unset': return say('structure.actUnset', { setting: setting() });
    case 'level': return say('structure.actLevel', { level: act.level });
    case 'add': return Object.hasOwn(ADDS, act.block) ? say(ADDS[act.block]) : say('structure.actAdd', { block: about.block?.(act.block) ?? act.block });
    case 'unmark': return say(UNMARKS[act.mark]);
    default: return '';
  }
}

// A refusal told in full, as an element: its short name, what is wrong, what to do under the
// words for it, and one button for each of its acts that would change the body, each worded by
// what it does (actWords()). One in a site's own words is told as written, with nothing more.
//
// `refusal`: as the editor's list holds one (form-refusals/list.js). `root`: the body's tree.
// `tools`: what an act needs of the field (acts.js). `about`: the field's labels (actWords()).
// `press(act, refusal)`: does the act, called when its button is pressed.
export function refusalTold(refusal, { root, tools = {}, about = {}, press = () => {}, document = globalThis.document }) {
  const { short, what, how } = partsShown(refusal);
  const acts = (refusal.acts ?? []).filter((act) => canDo(root, act, tools));
  return el(document, 'div', 'konzilo-refusal',
    short === null ? null : el(document, 'strong', 'konzilo-refusal-short', short),
    el(document, 'p', 'konzilo-refusal-what', what),
    how === null ? null : el(document, 'p', 'konzilo-refusal-how', el(document, 'b', '', say('structure.problemHow')), ` ${how}`),
    acts.length === 0 ? null : el(document, 'div', 'konzilo-refusal-acts', ...acts.map((act) => {
      const button = el(document, 'button', '', actWords(act, root, about));
      button.type = 'button';
      button.addEventListener('click', () => press(act, refusal));
      return button;
    })));
}

// The mark on a block's row for the refusals it stands for, as an element: the sign of a problem
// and, in words, the short name of the one refusal, or how many problems they are where they are
// more than one, or one with no short name. Its `data-count` is how many it stands for, so that
// the marks of a field add up to the count beside Save, and its title has its words where the row
// cuts them short.
export function rowMark(refusals, { document = globalThis.document } = {}) {
  const short = refusals.length === 1 ? partsShown(refusals[0]).short : null;
  const sign = el(document, 'span', 'konzilo-tree-mark-sign');
  sign.setAttribute('aria-hidden', 'true');
  sign.innerHTML = SIGN;
  const words = short ?? (refusals.length === 1 ? say('structure.problemOne') : say('structure.problemsMany', { n: refusals.length }));
  const mark = el(document, 'span', 'konzilo-tree-mark', sign, el(document, 'span', 'konzilo-tree-mark-words', words));
  mark.dataset.count = String(refusals.length);
  // Its words in full, where the row has no room for them.
  mark.title = words;
  return mark;
}

// What stands under the Markdown's text, as the elements of it, none where there is nothing to
// tell. Where the caret's line is in a refused block: the line that block opens on with the
// block's label, and each of its refusals in full, as the tree's form tells them. Where it is in
// none and the page has refusals: that the line has no problem, and a way to each block that has
// one, a button named by the line the block opens on and its label.
//
// `told`: the block whose refusals are told, { block, refusals }, or null. `stands`: every block
// a refusal stands on, each { block, refusals }, down the page (refused-lines.js). `label(block)`:
// a block's label, or null where the field knows none. `press(act, refusal, block)`: does an
// act of a refusal told on a block. `lead(block)`: shows a block. `root`, `tools`, `about`: as
// refusalTold() takes them.
export function toldUnder({ told = null, stands = [], root, tools = {}, about = {}, label = () => null, press = () => {}, lead = () => {}, document = globalThis.document }) {
  // A block by its line, counted from 1 as a reader counts, and its label, in the middle of a
  // phrase.
  const named = (block, both, alone) => {
    const known = label(block);
    return known ? say(both, { line: block.line + 1, block: labelInPhrase(known, interfaceLanguage()) }) : say(alone, { line: block.line + 1 });
  };
  if (told !== null) {
    return [
      el(document, 'p', 'konzilo-tree-told-where', named(told.block, 'structure.toldAt', 'structure.toldAtLine')),
      el(document, 'div', 'konzilo-tree-refusals', ...told.refusals.map((refusal) => refusalTold(refusal, { root, tools, about, press: (act) => press(act, refusal, told.block), document }))),
    ];
  }
  if (stands.length === 0) return [];
  return [
    el(document, 'p', 'konzilo-tree-told-none', say('structure.toldNone')),
    el(document, 'ul', 'konzilo-tree-told-leads', ...stands.map(({ block }) => {
      const button = el(document, 'button', '', named(block, 'structure.toldLead', 'structure.toldLeadLine'));
      button.type = 'button';
      button.addEventListener('click', () => lead(block));
      return el(document, 'li', '', button);
    })),
  ];
}
