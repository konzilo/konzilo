// What the design's directives may hold, beyond their attributes, which components.json declares and the core checks by
// its patterns: the module a site names under `componentChecks` in its site description (the core's ADR 0060), as
//
//   "componentChecks": "@kntnt/konzilo-design/directives/checks"
//
// The core's intake calls componentProblems(name, attributes, blocks) for each of the site's components it reads, and
// refuses the post for each reason given. `blocks` is the core's body model of a container's blocks (its
// src/format/body.js): `paragraph`, `heading { level, anchor }`, `list { ordered, items }`, `image`, `gallery`,
// `directive { element, name, attributes, children | label }`, `embed`, `table`, `quote`, `code` and `block-math`,
// inline nodes as `text`, `strong`, `em`, `link { href }`, `footnote`, `image { alt, src }` and the like. A component of
// a site's own, which this package does not know, passes; a site with components of its own names a module of its own,
// which may ask this.
//
// A reason is given by name, in the shape the core takes one (its content-format.md, What a component's check gives):
//
//   { name, attribute?, block?, acts? }
//
// `name` is the reason's, by which components.json gives its texts under the component's `reasons`, a short name, what
// is wrong and what to do, in British English and Swedish; `attribute` the setting it is about, where it is about one;
// `block` the block within the component it is about, where it is about one, by its place among `blocks`, from 1, a
// list's item as `2.1`; and `acts` what would put it right where there is one plain way to: a setting taken out or set,
// a block added, the links taken out of a text. The core gives each place as the body's own path, so nothing here
// counts one. An act is given only where doing it brings no reason the directive did not have, nor any directive it
// holds (componentProblems()).
//
// A reason stays for what would otherwise be dropped or drawn wrong, and its texts say which: a setting the component
// has no use for, and a block or a part of one it would leave out or draw elsewhere than written. Three kinds stay
// beyond that, which the owner may strike (directives.md, The checks, Reasons that stay against the letter of the
// rule): a form with no heading and a styled list with no list, which draw nothing of themselves, and a section in
// columns that holds anything but the one pair they draw. What is merely unusual, a heading in an opening, a call to
// action with no actions, a list of figures whose figure has no value, is drawn as written and has no reason.
//
// A list under a value or a description of a styled list is drawn there, under the value's or the description's own
// words, so it has no reason (render.js, withLists()).
//
// What stands where the label of tabs, of cards that lead on or of a list of logos is written is drawn as written, a
// line of text first as the label and every other block as what it is, so it has no reason (render.js, introParts()).
// A table of contents keeps its two, since its menu has room for one line.
//
// A post list, a form and a component of a site's own stand anywhere: a part takes each through its block's slot, as
// the core draws it (render.js, throughSlot()). What the core draws there is in no tree, so one thing drawn wrong has
// no reason: a link in it, within a card that leads on, is seen neither here nor by the card, which is drawn as a link
// as a whole over it (directives.md, Not seen by a card that leads on).
import { seriesItems } from './items.js';
import { markerAttributes } from './markers.js';
import { afterActions, sectionParts } from './section.js';
import components from '../konzilo-components.json' with { type: 'json' };

const textOf = (nodes = []) => nodes.map((node) => (node.type === 'text' || node.type === 'code' ? node.value : textOf(node.children))).join('');
const isDirective = (block, name) => block?.type === 'directive' && (name === undefined || block.name === name);
const isHeading = (block) => block?.type === 'heading';
const levelOf = (block) => (isHeading(block) ? block.level : null);
const kindOf = (block) => (block?.type === 'image' ? 'picture' : isDirective(block, 'eyebrow') ? 'eyebrow' : null);
// Inline nodes without the white space between them.
const visible = (nodes = []) => nodes.filter((node) => !(node.type === 'text' && node.value.trim() === ''));
// The inline nodes of one type among nodes, at any depth, none of them within another of its type.
const nodesOf = (type) => function among(nodes = []) {
  return nodes.flatMap((node) => (node.type === type ? [node] : among(node.children)));
};
const linksIn = nodesOf('link');
const imagesIn = nodesOf('image');
const footnotesIn = nodesOf('footnote');

// A reason about one setting of the component's, with the acts that would put it right.
const about = (name, attribute, ...acts) => ({ name, attribute, acts });
const unset = (attribute) => ({ act: 'unset', attribute });
// A block's place among the blocks the check is handed, as the core counts it, from 1.
const placeOf = (blocks, block) => String(blocks.indexOf(block) + 1);

// A block the core draws as a paragraph, <p>, in a section's body: a paragraph, small print, or an eyebrow with no
// heading after it, which stands as a label.
const drawnAsParagraph = (block) => block.type === 'paragraph' || isDirective(block, 'small') || isDirective(block, 'eyebrow');

// Where section.css sets a section's parts side by side, by its rules 1, 2, 4 and 5 and its body in columns, the reason
// the section cannot be centred, by its name; none where the parts stack. The stylesheet reads the same from the HTML,
// and keeps a side-by-side layout at the start edge where the attribute reaches it all the same (directives.md, A
// centred section), so the alignment would be dropped. The two cannot share one statement of it: this reads the editor's
// tree before anything is drawn, the stylesheet the drawn HTML, by selectors. directive-checks.test.js and
// directives-section.test.js hold them to the same sections.
function besideReason(attributes, parts, blocks) {
  const head = parts.head.map((at) => blocks[at]);
  const body = parts.body.map((at) => blocks[at]);
  if (parts.media.length) return about('centered-picture', 'align', unset('align'));
  if (attributes.body === 'columns') return about('centered-columns', 'align', unset('align'), unset('body'));
  if (!head.length || !body.length) return null;
  if (parts.deck === null && !head.some((block) => isDirective(block, 'list')) && isDirective(body[0], 'form')) return about('centered-form', 'align', unset('align'));
  if (body.length === 1 && isDirective(body[0], 'accordion')) return about('centered-accordion', 'align', unset('align'));
  if (body.every(drawnAsParagraph)) return about('centered-paragraphs', 'align', unset('align'));
  return null;
}

const isActions = (block) => isDirective(block, 'list') && block.attributes?.type === 'actions';

// A call to action (directives.md, A call to action): CTA Band draws its words in the order written, an eyebrow and the
// first heading as a heading group, and its lists of actions after them, at the end side. So a block written after a
// list of actions would be drawn before it, and the band stands neither in columns nor centred, so each of those
// settings would be dropped. A heading at any level, no heading, no actions and any block among its words are drawn as
// written, and have no reason.
function callToAction(attributes, blocks) {
  const reasons = [];
  // Taking out the type would leave a section in columns, which draws but one pair of blocks, so it is never offered.
  if (attributes.body === 'columns') reasons.push(about('cta-columns', 'body', unset('body')));
  if (attributes.align === 'center') reasons.push(about('cta-centered', 'align', unset('align'), unset('type')));
  for (const block of afterActions(blocks, isActions)) reasons.push({ name: 'cta-after-actions', block: placeOf(blocks, block) });
  return reasons;
}

// Columns pair a list of teasers with the words about it. Both are single roots in the core's slot, so neither needs
// drawing again from its tree, and a list that is empty or has a pager stays one column beside the quotation. Any other
// block is drawn there a root to a column, so one of several roots, such as cards under their intro, is spread over them.
function section(attributes, blocks) {
  if (attributes.type === 'cta') return callToAction(attributes, blocks);
  if (attributes.body !== 'columns' && attributes.align !== 'center') return [];
  const parts = sectionParts(blocks.map((block) => ({
    kind: kindOf(block) ?? (isHeading(block) && block.level === 2 ? 'heading'
      : block.type === 'paragraph' ? 'paragraph'
      : isActions(block) ? 'actions'
      : isDirective(block, 'form') ? 'form' : isDirective(block, 'choice') ? 'choice' : 'other'),
    text: textOf(block.children),
  })));
  const reasons = [];
  const body = parts.body.map((at) => blocks[at]);
  const list = body.find((block) => isDirective(block, 'post-list'));
  if (attributes.body === 'columns' && !(body.length === 2 && body.some((block) => block.type === 'quote') && list?.attributes?.presentation === 'cards')) {
    reasons.push(about('columns-blocks', 'body', unset('body')));
  }
  const beside = attributes.align === 'center' ? besideReason(attributes, parts, blocks) : null;
  if (beside) reasons.push(beside);
  return reasons;
}

// Every inline node of a list's item and of the items under it, at any depth.
const itemInline = (item) => [...(item.children ?? []), ...(item.list?.items ?? []).flatMap(itemInline)];
// The marks that wrap words, as the core's body model names them, and inline nodes without the marks round all of
// them: bold round a link is the link, and so is emphasis round bold round it.
const MARKS = ['strong', 'em', 's', 'sup', 'sub'];
const unwrapped = (nodes) => (nodes.length === 1 && MARKS.includes(nodes[0].type) ? unwrapped(visible(nodes[0].children)) : nodes);

// A styled list (directives.md, `list`) draws the first Markdown list it holds by its type and markers, what stands
// before it as its label and what stands after it as written. With no list it draws no list, and its blocks stand as
// plain text, and a further list would be drawn as a plain one. Within the list, an item of a type is drawn from one
// thing it holds, an action from its link's words and a logo from its picture, and a figure's note as one line of text,
// so what else such an item holds would be left out: words beside an action's link, a picture in it and a list under
// it, but not a mark round the link, which is the link still. What an item lacks, a link, a picture, a value or a
// description under it, a figure's value or its words, is drawn as written, and has no reason.
function list(attributes, blocks) {
  const reasons = [];
  // A list's own colours are its logos'; any other list has none for them to decide, so the setting would be dropped.
  // A list with no type may be meant as one of logos; one of another type keeps it.
  if (attributes.colors !== undefined && attributes.type !== 'logos') {
    reasons.push(about('colors-without-logos', 'colors', unset('colors'), ...(attributes.type === undefined ? [{ act: 'set', attribute: 'type', value: 'logos' }] : [])));
  }
  const [first, ...further] = blocks.filter((block) => block.type === 'list');
  if (!first) return [...reasons, { name: 'no-list', acts: [{ act: 'add', block: 'list', at: 'end' }] }];
  for (const block of further) reasons.push({ name: 'further-list', block: placeOf(blocks, block) });
  const place = placeOf(blocks, first);
  first.items.forEach((item, index) => {
    const at = `${place}.${index + 1}`;
    const own = visible(item.children);
    if (attributes.type === 'actions') {
      const [link, ...beside] = unwrapped(own);
      const alone = link?.type === 'link' && beside.length === 0 && imagesIn(link.children).length === 0 && !item.list;
      if (!alone && linksIn(itemInline(item)).length > 0) reasons.push({ name: 'action-more-than-link', block: at });
    }
    if (attributes.type === 'logos') {
      const picture = (nodes) => nodes.length === 1 && nodes[0].type === 'image';
      const alone = (picture(own) || (own.length === 1 && own[0].type === 'link' && picture(visible(own[0].children)))) && !item.list;
      if (!alone && imagesIn(itemInline(item)).length > 0) reasons.push({ name: 'logo-more-than-picture', block: at });
    }
    if (attributes.type === 'figures') {
      (item.list?.items ?? []).forEach((note, under) => {
        if (note.list) reasons.push({ name: 'note-list', block: `${at}.${under + 1}` });
      });
    }
  });
  return reasons;
}

// A leaf of this package's whose body is its text, an eyebrow and small print, as components.json declares them: a line
// of text as a paragraph is, which the core's field takes a mark out of.
const isTextRole = (block) => block.type === 'directive' && components[block.name]?.body === 'text';

// A form (directives.md, Rules for every directive) begins each item at a heading. With none it has no item to draw:
// what it holds would stand as plain blocks, as a label, or be left out, so that is a reason, with a heading to add.
// The heading stands first in cards and an accordion, where what they hold then is the first item's own, and last in
// tabs, a table of contents and a choice, where what stands before the first heading has a role of its own, the label
// or the question, and keeps it. The form's other reasons are given beside it, so that an editor sees all there is to
// put right from the start. A choice of one answer is drawn as one answer.
function form(name, attributes, blocks) {
  const leading = name === 'cards' || name === 'accordion';
  const { intro, items } = seriesItems(blocks, { levelOf, kindOf, leading: name === 'cards' });
  return [
    ...(items.length === 0 ? [{ name: 'no-headings', acts: [{ act: 'add', block: 'heading', at: leading ? 'start' : 'end' }] }] : []),
    ...(name === 'toc' ? contents(blocks, intro) : []),
    ...(name === 'cards' ? (attributes.type === 'people' ? people(attributes) : cards(attributes, blocks, items)) : []),
  ];
}

// A table of contents draws the first block before its first heading as its label, one line of text, and nothing else
// there: a paragraph, an eyebrow and small print are such a line, any other block would be drawn as its words alone,
// and each further block would be left out.
function contents(blocks, [label, ...further]) {
  const reasons = [];
  if (label && label.type !== 'paragraph' && !isTextRole(label)) reasons.push({ name: 'label-not-paragraph', block: placeOf(blocks, label) });
  for (const block of further) reasons.push({ name: 'before-first-heading', block: placeOf(blocks, block) });
  return reasons;
}

// Where a block holds what the core draws as a link, <a>, each place as the core counts it, `2.1` the first of what the
// second block holds, with whether the core's field takes the links out of the text there (its
// src/cms/structure/acts.js): a paragraph, a heading and a text role by itself; a list by each item that holds one,
// with the items under it, which the field holds as the item's own text; a component by the blocks it holds; and a
// quotation by its paragraphs, with nothing to do, since the field holds a quotation as one text and takes no mark out
// of it. What has no place of its own stands on the block that holds it, with nothing to do: a table for its cells, its
// caption and its note, a quotation for its source, and an embed, which holds the link to its address beside its
// player. A leaf of a site's own, whose body this package does not know, is a place with nothing to do, and so is a
// text that holds a footnote's mark, which the core draws as a link to its note: it is no mark of the field's and
// would stand when the links were taken out, and the reason with it. Every place is given the one reason,
// `navigation-further-link`, with its texts as they are, as issue #79 settled it. The rest of the core's blocks hold no
// link: a picture and a gallery, whose captions take none, code and a formula. What a card draws by is render.js's
// card(), which reads the tree for an <a>; directive-checks.test.js holds the two to each other for every kind of
// block.
function linkPlaces(block, place, reach = true) {
  const within = (held) => held.flatMap((one, index) => linkPlaces(one, `${place}.${index + 1}`, reach && block.type !== 'quote'));
  // The place of a run of inline nodes, where it holds a link or a footnote's mark: one place, however many it holds.
  const placesIn = (nodes, at, unmark = false) => {
    const marks = footnotesIn(nodes).length;
    return linksIn(nodes).length || marks ? [{ place: at, unmark: unmark && !marks }] : [];
  };
  if (block.type === 'paragraph' || block.type === 'heading') return placesIn(block.children, place, reach);
  if (block.type === 'list') return block.items.flatMap((item, index) => placesIn(itemInline(item), `${place}.${index + 1}`, reach));
  if (block.type === 'table') {
    const cells = [block.head, ...block.body, ...block.foot].flat().map((cell) => cell.children);
    return placesIn([block.caption ?? [], block.note ?? [], ...cells].flat(), place);
  }
  if (block.type === 'quote') return [...within(block.children ?? []), ...placesIn(block.citation ?? [], place)];
  if (block.type === 'embed') return [{ place, unmark: false }];
  if (block.type !== 'directive') return [];
  if (block.label) return placesIn(block.label, place, reach && isTextRole(block));
  return within(block.children ?? []);
}

// Cards (directives.md, `cards`). Those that lead on are link cards, each a link as a whole by the one link in its
// heading, with an arrow and no marker: markers would be dropped, a heading with no link would leave a link card that
// leads nowhere, a further link in the heading would lie under the card's own, and a link anywhere else in the card
// would keep the card from being one. Numbered cards and cards marked by their headings are steps, which have no
// picture behind their text and no symbol, so those settings would be dropped. A picture in a step, a card with no
// picture for its symbol and words beside the link in a heading are drawn as written, and have no reason.
function cards(attributes, blocks, items) {
  const reasons = [];
  // Cards that lead on are never steps, so their markers are refused once and not as steps'.
  const navigation = attributes.type === 'navigation';
  if (navigation && attributes.markers !== undefined) reasons.push(about('navigation-markers', 'markers', unset('markers'), unset('type')));
  const steps = !navigation && (attributes.markers === 'heading' || !!markerAttributes(attributes.markers, 1, true)['data-konzilo-numbering']);
  if (steps && attributes.picture !== undefined) reasons.push(about('steps-picture', 'picture', unset('picture'), unset('markers')));
  if (steps && attributes.symbol !== undefined) reasons.push(about('steps-symbol', 'symbol', unset('symbol'), unset('markers')));
  for (const item of navigation ? items : []) {
    const links = linksIn(item.heading.children).length;
    if (links !== 1) {
      reasons.push({ name: links === 0 ? 'navigation-no-link' : 'navigation-heading-links', block: placeOf(blocks, item.heading) });
      continue;
    }
    for (const block of [...item.before, ...item.blocks]) {
      for (const { place, unmark } of linkPlaces(block, placeOf(blocks, block))) {
        reasons.push({ name: 'navigation-further-link', block: place, ...(unmark ? { acts: [{ act: 'unmark', path: place, mark: 'a' }] } : {}) });
      }
    }
  }
  return reasons;
}

// People's cards are Card's person variant (directives.md, `type="people"`): a portrait above the name, and no number,
// mark or symbol, so each of those settings would be dropped. A link in a name is drawn as a link in the heading.
function people(attributes) {
  const reasons = [];
  if (attributes.markers !== undefined) reasons.push(about('people-markers', 'markers', unset('markers')));
  if (attributes.picture !== undefined) reasons.push(about('people-picture', 'picture', unset('picture')));
  if (attributes.symbol !== undefined) reasons.push(about('people-symbol', 'symbol', unset('symbol')));
  return reasons;
}

// The reasons a directive is given, each with every act that would put it right, before any act is tried.
function reasonsOf(name, attributes, blocks) {
  switch (name) {
    case 'section': return section(attributes, blocks);
    case 'list': return list(attributes, blocks);
    case 'cards':
    case 'accordion':
    case 'tabs':
    case 'toc':
    case 'choice':
      return form(name, attributes, blocks);
    default:
      return [];
  }
}

// What the core's field adds for an act that adds a block (its src/cms/structure/acts.js): a heading on level 3 and a
// list of one item, each with words to write over.
const ADDED = {
  heading: () => ({ type: 'heading', level: 3, anchor: null, children: [{ type: 'text', value: 'New heading' }] }),
  list: () => ({ type: 'list', ordered: false, items: [{ checked: null, children: [{ type: 'text', value: 'New item' }], list: null }] }),
};
const unlinked = (nodes = []) => nodes.flatMap((node) => (node.type === 'link' ? unlinked(node.children) : [node.children ? { ...node, children: unlinked(node.children) } : node]));
// An item with its links taken out, those of the items under it too, which the field holds as the item's own text.
const unlinkedItem = (item) => ({ ...item, children: unlinked(item.children), list: item.list ? { ...item.list, items: item.list.items.map(unlinkedItem) } : item.list });
// A directive's attributes and blocks once an act of the check's is done to them, as the core's field does it: a
// setting taken out or set, a heading or a list added at the start or the end, and the links taken out of the text at
// a place.
function after(act, attributes, blocks) {
  if (act.act === 'unset') return [Object.fromEntries(Object.entries(attributes).filter(([name]) => name !== act.attribute)), blocks];
  if (act.act === 'set') return [{ ...attributes, [act.attribute]: act.value }, blocks];
  if (act.act === 'add') return [attributes, act.at === 'start' ? [ADDED[act.block](), ...blocks] : [...blocks, ADDED[act.block]()]];
  // The links taken out of the text at a place, in a copy of the blocks on the way to it.
  const unmarkedAt = (held, [step, ...deeper]) => held.map((block, index) => {
    if (index !== step - 1) return block;
    if (deeper.length) return block.type === 'list' ? { ...block, items: unmarkedAt(block.items, deeper) } : block.type === undefined ? { ...block, list: { ...block.list, items: unmarkedAt(block.list.items, deeper) } } : { ...block, children: unmarkedAt(block.children, deeper) };
    return block.type === undefined ? unlinkedItem(block) : block.label ? { ...block, label: unlinked(block.label) } : { ...block, children: unlinked(block.children) };
  });
  return [attributes, unmarkedAt(blocks, act.path.split('.').map(Number))];
}

const times = (reasons, name) => reasons.filter((reason) => reason.name === name).length;

// The reasons of every directive among blocks, at any depth, each directive's by itself, in the order written: the
// core asks for each component's own, and an act done to a component is done to the body those within it are written
// in too.
const reasonsWithin = (blocks) => blocks.flatMap((block) => (block.type === 'directive' && Array.isArray(block.children)
  ? [reasonsOf(block.name, block.attributes ?? {}, block.children), ...reasonsWithin(block.children)]
  : block.type === 'quote' ? reasonsWithin(block.children ?? []) : []));

/**
 * The reasons a site cannot publish one of this package's directives as it is written, each by its name. An act is
 * offered only where doing it brings no reason the directive did not have, nor any directive within it: each is tried
 * on what the check was handed, and one that would trade its reason for another, the directive's own or that of a
 * directive it holds, such as cards that lead on within a card, is left out.
 * @param {string} name The directive's name.
 * @param {Record<string, unknown>} attributes Its attributes, as written.
 * @param {object[]} blocks Its blocks, as the core's body model holds them; none for a leaf.
 * @returns {{ name: string, attribute?: string, block?: string, acts?: object[] }[]}
 */
export function componentProblems(name, attributes = {}, blocks = []) {
  const own = Array.isArray(blocks) ? blocks : [];
  const written = attributes ?? {};
  const reasons = reasonsOf(name, written, own);
  // No act adds or takes out a directive, so the directives within stand in the same order after one.
  const had = [reasons, ...reasonsWithin(own)];
  return reasons.map(({ acts, ...reason }) => {
    const sound = (acts ?? []).filter((act) => {
      const [settings, held] = after(act, written, own);
      return [reasonsOf(name, settings, held), ...reasonsWithin(held)].every((left, at) => left.every((one) => times(left, one.name) <= times(had[at], one.name)));
    });
    return sound.length ? { ...reason, acts: sound } : reason;
  });
}
