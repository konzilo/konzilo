// The check of Konzilo's own components (src/format/konzilo-components/checks.js): check() on the body model of a
// component's blocks, each reason by its name, with the setting or the block it is about and the acts that would put it
// right, and each pass. A reason's texts are konzilo-components.json's, held to the check here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { check } from '../src/format/konzilo-components/checks.js';
import { a, bare, cell, directive, footnote, h, image, inline, item, leaf, list, p, quote, strong, table } from './lib/body-model.js';
import { BLOCK_TYPES, cardBlocks, cardsOf } from './lib/card-blocks.js';
import { renderMarkdown } from './lib/design.js';
import { label } from '../src/checks.js';
import { readBody } from '../src/format/body.js';
import { withComponents, readComponents } from '../src/format/components.js';
import { embedOf } from '../src/format/embeds.js';
import { KONZILO_COMPONENTS } from '../src/format/konzilo-components.js';
import components from '../src/format/konzilo-components.json' with { type: 'json' };
import rules from '../src/format/rules.json' with { type: 'json' };
import { reader } from '../src/intake/reader.js';

const gallery = () => ({ type: 'gallery', images: [image('One'), image('Two')], caption: null });
const actions = (...items) => directive('list', { type: 'actions' }, [list(...(items.length ? items : [item(strong(a('/contact/', 'Book a visit')))]))]);

const none = (name, attributes, blocks) => assert.deepEqual(check(name, attributes, blocks), [], `${name} passes`);
const unset = (attribute) => ({ act: 'unset', attribute });

// ---------- a reason as the core takes it, restated ----------

const REASON_KEYS = ['name', 'values', 'attribute', 'block', 'acts'];
const PLACE = /^[1-9][0-9]*(?:\.[1-9][0-9]*)*$/;
const MARKS = { strong: 'strong', em: 'em', s: 's', sup: 'sup', sub: 'sub', a: 'link', code: 'code' };
const ACT_KEYS = { set: ['attribute', 'value'], unset: ['attribute'], add: ['block', 'at', 'attributes'], level: ['level'], unmark: ['mark'] };
// The blocks a block holds that have places of their own, as the core counts them: a container's and a quote's blocks, a
// list's items, and the items of the list within an item.
const heldBy = (block) => (block.type === 'directive' || block.type === 'quote' ? block.children ?? null : block.type === 'list' ? block.items : block.type === undefined ? block.list?.items ?? null : null);
function blockAt(blocks, place) {
  assert.match(place, PLACE, `a place: ${place}`);
  let held = blocks;
  let found = null;
  for (const step of place.split('.').map(Number)) {
    assert.ok(held && held[step - 1], `a block at ${place}`);
    found = held[step - 1];
    held = heldBy(found);
  }
  return found;
}
const unmarked = (nodes, type) => nodes.flatMap((node) => (node.type === type ? unmarked(node.children, type) : [node.children ? { ...node, children: unmarked(node.children, type) } : node]));
// An item's text is its own words and the items under it, as the core's field holds a list's item.
function unmarkItem(one, type) {
  one.children = unmarked(one.children, type);
  for (const under of one.list?.items ?? []) unmarkItem(under, type);
}
const ADDED = {
  heading: () => h(3, 'A new heading'),
  paragraph: () => p('A new paragraph.'),
  list: () => list(item('A new item')),
};

// A component after an act is done to it, as the core's field would do it: its attributes and its blocks.
function done(act, { attributes, blocks }) {
  const after = structuredClone({ attributes, blocks });
  const target = act.path === undefined ? null : blockAt(after.blocks, act.path);
  const settings = target === null ? after.attributes : target.attributes;
  if (act.act === 'set') settings[act.attribute] = act.value;
  else if (act.act === 'unset') delete settings[act.attribute];
  else if (act.act === 'level') target.level = act.level;
  else if (act.act === 'unmark') {
    if (target.type === undefined) unmarkItem(target, MARKS[act.mark]);
    else if (target.label) target.label = unmarked(target.label, MARKS[act.mark]);
    else target.children = unmarked(target.children, MARKS[act.mark]);
  } else if (act.act === 'add') {
    const held = target === null ? after.blocks : target.children;
    held.splice(act.at === 'start' ? 0 : act.at === 'end' ? held.length : act.at - 1, 0, ADDED[act.block]());
  }
  return after;
}

// Every reason the check gives in a test, each with the component it was given for: what the tests at the end of this
// file hold to konzilo-components.json and to what an act does.
const seen = [];
// The reasons a component is given, each as the check gives it, in order.
const refused = (name, attributes, blocks, reasons) => {
  const got = check(name, attributes, blocks);
  for (const reason of got) seen.push({ component: name, attributes, blocks, reason });
  assert.deepEqual(got, reasons, name);
};

test('a component of a site\'s own, a leaf and a section with a post list and a form in it pass', () => {
  none('a-site-own', {}, [directive('form', { name: 'contact' })]);
  for (const name of ['eyebrow', 'small', 'breadcrumbs']) none(name, {}, []);
  none('section', { surface: 'tint' }, [h(2, 'Latest'), directive('post-list', { type: 'article', presentation: 'cards' }), directive('form', { name: 'contact' }), directive('a-site-own')]);
});

// An opening draws whatever it holds: the title as its heading, its first paragraph as the deck, a picture before its
// text as a logo and its last picture as its own, and every other block after the heading group, in the order written.
test('an opening has no reason: a heading, a gallery and further pictures stand in its text', () => {
  none('hero', {}, [leaf('breadcrumbs'), image('A logo'), leaf('eyebrow', 'New'), p('A deck.'), actions(), leaf('small', 'A note.'), image('A picture')]);
  none('hero', {}, [h(2, 'A heading'), p('Words.')]);
  none('hero', {}, [image('One'), p('Words.'), image('Two'), image('Three')]);
  none('hero', {}, [gallery()]);
  none('hero', {}, []);
});

test('a section in columns pairs one cards post list with a plain quotation, after its head, and any other body is refused at the setting', () => {
  const posts = directive('post-list', { type: 'article', number: 1, presentation: 'cards' });
  const head = [leaf('eyebrow', 'Case study'), h(2, 'A shared garden'), p('How it grew.'), actions()];
  none('section', { body: 'columns' }, [...head, posts, quote()]);
  none('section', { body: 'columns' }, [...head, quote(), posts]);
  none('section', { body: 'columns' }, [posts, quote()]);
  none('section', { body: 'columns' }, [image('The garden'), ...head, posts, quote()]);
  for (const body of [[], [posts], [quote()], [quote(), quote()], [posts, posts], [posts, quote(), p('An extra block.')], [directive('post-list', { presentation: 'featured' }), quote()], [directive('post-list'), quote()], [directive('cards', {}, [h(3, 'One')]), quote()], [directive('form'), quote()]]) {
    refused('section', { body: 'columns' }, [...head, ...body], [{ name: 'columns-blocks', attribute: 'body', acts: [unset('body')] }]);
  }
  // With no arrangement chosen the body keeps taking any blocks the core can draw.
  none('section', {}, [...head, posts, quote(), p('An extra block.')]);
});

test('a centred section stacks its parts: the alignment is refused where the layout sets them side by side, each layout by its own reason', () => {
  const center = { align: 'center' };
  const form = directive('form', { name: 'contact' });
  const accordion = directive('accordion', {}, [h(3, 'A question'), p('An answer.')]);
  const cards = directive('cards', {}, [h(3, 'Small'), p('For a balcony.'), h(3, 'Large'), p('For an acre.')]);
  // Stacked sections centre: a form after words or actions (rule 3), a head alone, a head over a series, no head.
  none('section', center, [h(2, 'Ready for the first bed?'), p('Tell us where you live.'), form, leaf('small', 'A note.')]);
  none('section', center, [leaf('eyebrow', 'Now'), h(2, 'Ready?'), actions(), form]);
  none('section', center, [h(2, 'Ready?'), directive('choice', {}, [h(3, 'Yes'), p('Good.'), h(3, 'No'), p('Fine.')])]);
  none('section', center, [h(2, 'Everything in one shed'), p('The tools, the seeds and the soil.'), actions()]);
  none('section', center, [h(2, 'Plans'), p('Two sizes.'), cards]);
  none('section', center, [h(2, 'Questions'), accordion, p('Ask us another.')]);
  none('section', center, [h(2, 'Our story'), p('One.'), image('The first shed')]);
  none('section', center, [p('Words.'), p('More words.')]);
  none('section', center, [form]);
  // Side by side: a picture first, a heading with a form right after it, a head with an accordion alone or with
  // paragraphs alone, and a body in columns.
  const centred = (name, ...acts) => [{ name, attribute: 'align', acts: [unset('align'), ...acts] }];
  refused('section', center, [image('A shed'), h(2, 'A shed'), p('Words.')], centred('centered-picture'));
  refused('section', center, [image('A guide'), h(2, 'The guide'), form], centred('centered-picture'));
  refused('section', center, [leaf('eyebrow', 'Contact'), h(2, 'Write to us'), form, leaf('small', 'A note.')], centred('centered-form'));
  refused('section', center, [h(2, 'Questions we hear'), p('And what we answer.'), actions(), accordion], centred('centered-accordion'));
  refused('section', center, [h(2, 'Questions'), accordion], centred('centered-accordion'));
  refused('section', center, [h(2, 'Our story'), p('One.'), p('Two.')], centred('centered-paragraphs'));
  refused('section', center, [h(2, 'Our story'), p('A deck.'), actions(), p('One.'), leaf('small', 'A note.')], centred('centered-paragraphs'));
  refused('section', { ...center, body: 'columns' }, [h(2, 'A shared garden'), directive('post-list', { type: 'article', presentation: 'cards' }), quote()], centred('centered-columns', unset('body')));
  // At the start edge, written or left out, every layout stands.
  none('section', { align: 'start' }, [image('A shed'), h(2, 'A shed'), p('Words.')]);
  none('section', {}, [h(2, 'Our story'), p('One.'), p('Two.')]);
});

// The check reads the blocks an editor wrote, and the stylesheet the HTML drawn of them, by the selector of the one rule
// that centres a section, so the two cannot share one statement of which sections stack. They are held to each other
// here: for every head, with every kind of block under it, alone and beside a paragraph, the check refuses the
// alignment exactly where the rule leaves the section as it is.
test('a centred section: for every head and every kind of block, the check refuses the alignment exactly where the stylesheet does not centre', () => {
  const css = readFileSync(new URL('../src/design/css/section.css', import.meta.url), 'utf8');
  const [, rule] = /^ *(\.kz-section\[data-konzilo-align="center"\][^{]*) \{\n *--kz-section-head-place: center;/m.exec(css) ?? assert.fail('the rule that centres');
  const picture = { markdown: '![A shed](../media/example.webp)', blocks: [image('A shed')] };
  const eyebrow = { markdown: '::eyebrow[Now]', blocks: [leaf('eyebrow', 'Now')] };
  const heading = { markdown: '## Our story', blocks: [h(2, 'Our story')] };
  const words = { markdown: 'Some words.', blocks: [p('Some words.')] };
  const links = { markdown: '::::list{type="actions"}\n\n- [Visit](/visit/)\n\n::::', blocks: [directive('list', { type: 'actions' }, [list(item(a('/visit/', 'Visit')))])] };
  const held = (name) => ({ kind: name, markdown: `::::${name}\n\n### One\n\nWords.\n\n### Two\n\nWords.\n\n::::`, blocks: [directive(name, {}, [h(3, 'One'), p('Words.'), h(3, 'Two'), p('Words.')])] });
  const heads = [[], [heading], [eyebrow, heading], [heading, words], [heading, links], [eyebrow, heading, words, links], [picture], [picture, heading], [picture, picture, heading, words]];
  // A component of the site's own is drawn as the site draws it, which no check knows.
  const kinds = [...cardBlocks().filter(({ kind, after }) => after === undefined && kind !== 'a leaf of the site'), ...['accordion', 'choice', 'tabs', 'cards', 'toc'].map(held)];
  const bodies = [[], ...kinds.flatMap((one) => [[one], [one, words], [words, one]]), [words, words]];
  // A page below another, whose breadcrumbs are drawn.
  const breadcrumbs = [{ name: 'Home', href: '/' }, { name: 'Guides', href: '/guides/' }, { name: 'Planning', href: '/guides/planning/' }];
  const { body } = new JSDOM('').window.document;
  const drawn = new Set();
  for (const head of heads) for (const under of bodies) for (const columns of [false, true]) {
    const parts = [...head, ...under];
    if (parts.length === 0) continue;
    const attributes = { align: 'center', ...(columns ? { body: 'columns' } : {}) };
    const refusal = check('section', attributes, parts.flatMap(({ blocks }) => blocks)).find(({ attribute }) => attribute === 'align');
    const html = renderMarkdown([`:::::section{align="center"${columns ? ' body="columns"' : ''}}`, ...parts.map(({ markdown }) => markdown), ':::::'].join('\n\n'), { breadcrumbs });
    body.innerHTML = html;
    const centred = body.querySelector(rule) !== null;
    drawn.add(centred);
    assert.equal(refusal === undefined, centred, `${parts.map(({ markdown }) => markdown).join(' | ')}: ${centred ? 'centred' : 'not centred'}, and ${refusal ? `refused by ${refusal.name}` : 'not refused'}`);
  }
  assert.equal(drawn.size, 2, 'some centred and some not');
});

// A call to action has its words in the order written, an eyebrow and the first
// heading as a heading group, and its actions at the end side, after them. So what stands after the actions would
// be drawn before them, and columns and centring would be dropped; everything else it draws as written.
test('a call to action draws its words as written: only a block after its actions, columns and centring are refused', () => {
  const cta = { type: 'cta' };
  none('section', cta, [h(2, 'Ready for the first bed?'), p('We visit your garden at no cost.'), actions()]);
  none('section', cta, [leaf('eyebrow', 'No cost'), h(2, 'Ready?'), actions()]);
  none('section', { ...cta, surface: 'accent', anchor: 'visit', align: 'start' }, [h(2, 'Ready?'), actions()]);
  // Its first heading is its heading, at any level a body takes.
  for (const level of [3, 4, 5, 6]) none('section', cta, [leaf('eyebrow', 'No cost'), h(level, 'Ready for the first bed?'), p('We visit your garden at no cost.'), actions()]);
  // No heading, no actions, and any words in any order before the actions: drawn as written.
  none('section', cta, [p('We visit your garden.'), actions()]);
  none('section', cta, [h(2, 'Ready?'), p('We visit your garden.')]);
  none('section', cta, [h(2, 'Ready?'), p('One.'), p('Two.'), actions()]);
  none('section', cta, [p('Before.'), h(2, 'Ready?'), h(3, 'More'), image('A bed'), leaf('eyebrow', 'Late'), list(item('One')), directive('form', { name: 'visit' }), directive('cards', {}, [h(3, 'One')]), actions()]);
  none('section', cta, [h(2, 'Ready?'), actions(), actions(item(a('/plans/', 'See the plans')))]);
  none('section', cta, []);
  // After the actions: each block by its place, and no second list of actions among them.
  refused('section', cta, [h(2, 'Ready?'), actions(), leaf('small', 'No strings attached.')], [{ name: 'cta-after-actions', block: '3' }]);
  refused('section', cta, [actions(), h(2, 'Ready?'), p('We visit your garden.'), actions()], [{ name: 'cta-after-actions', block: '2' }, { name: 'cta-after-actions', block: '3' }]);
  // Columns: the setting to take out, and never the type, which would leave a section whose columns cannot draw it.
  const columns = { name: 'cta-columns', attribute: 'body', acts: [unset('body')] };
  refused('section', { ...cta, body: 'columns' }, [h(2, 'Ready?'), actions()], [columns]);
  refused('section', { ...cta, body: 'columns' }, [h(2, 'Ready?'), directive('post-list', { presentation: 'cards' }), quote(), actions()], [columns]);
  // Centring: the setting to take out, or the type where the section it leaves can be centred.
  const centered = (...acts) => ({ name: 'cta-centered', attribute: 'align', acts: [unset('align'), ...acts] });
  refused('section', { ...cta, align: 'center' }, [h(2, 'Ready?'), actions()], [centered(unset('type'))]);
  refused('section', { ...cta, align: 'center' }, [h(2, 'Ready?'), p('We visit your garden.'), actions()], [centered(unset('type'))]);
  refused('section', { ...cta, align: 'center' }, [image('A bed'), h(2, 'Ready?'), actions()], [centered()]);
  refused('section', { ...cta, align: 'center' }, [h(2, 'Ready?'), p('One.'), p('Two.')], [centered()]);
  // Only its own reasons: a call to action in columns is not also told what columns hold.
  refused('section', { ...cta, body: 'columns', align: 'center' }, [h(2, 'Ready?'), actions()], [columns, centered()]);
});

test('an item holds a post list, a form, a site\'s own component, a picture and Konzilo\'s own parts, at any depth', () => {
  for (const name of ['cards', 'accordion', 'tabs', 'toc', 'choice', 'aside']) {
    none(name, {}, [h(3, 'One'), directive('form', { name: 'contact' }), h(3, 'Two'), directive('post-list', { type: 'article' }), directive('timeline-of-our-own'), image('A picture')]);
  }
  none('hero', {}, [p('Words.'), directive('form', { name: 'contact' }), directive('post-list', { type: 'article' }), directive('timeline-of-our-own'), image('A picture')]);
  none('accordion', {}, [h(3, 'One'), directive('aside', {}, [directive('form', { name: 'contact' })])]);
  none('list', {}, [list(item('One')), directive('form', { name: 'contact' })]);
  none('tabs', {}, [h(3, 'One'), image('A picture'), directive('accordion', {}, [h(4, 'Q'), p('A')]), h(3, 'Two'), directive('list', { type: 'values' }, [list(item('A label', list(item('A value'))))])]);
});

// A styled list draws the first Markdown list it holds by its type and markers, what stands before it as its label and
// what stands after it as written. So with no list its settings would be dropped, and a further list would be plain.
test('a styled list holds a Markdown list: none is refused with a list to add, and each further list by its place', () => {
  refused('list', {}, [p('Only words.')], [{ name: 'no-list', acts: [{ act: 'add', block: 'list', at: 'end' }] }]);
  refused('list', { type: 'values' }, [], [{ name: 'no-list', acts: [{ act: 'add', block: 'list', at: 'end' }] }]);
  refused('list', {}, [list(item('One')), list(item('Two'))], [{ name: 'further-list', block: '2' }]);
  refused('list', { markers: 'v' }, [p('An intro.'), list(item('One')), p('Between.'), list(item('Two')), list(item('Three'))], [{ name: 'further-list', block: '4' }, { name: 'further-list', block: '5' }]);
  none('list', { markers: 'v' }, [p('An intro.'), list(item('One')), p('An outro.')]);
});

// Actions: an item is drawn as a button from its link's text, so whatever else an item with a link holds would be left
// out. An item with no link is drawn as its words, and every link in bold as a main action, as written.
test('a styled list of actions refuses an item that holds more than its link, by its place, and nothing else', () => {
  const type = { type: 'actions' };
  none('list', type, [list(item(strong(a('/one/', 'One'))), item(a('/two/', 'Two')))]);
  none('list', type, [list(item(strong(a('/one/', 'One'))), item(strong(a('/two/', 'Two'))))]);
  none('list', type, [list(item('Plain words'), item('More words', list(item('Below'))))]);
  none('list', type, [list(item(a('/one/', strong('One'), ' and all')))]);
  // A mark round the link, emphasis or a line through it, is no more than the link: the button is drawn from its words.
  none('list', type, [list(item({ type: 'em', children: [a('/one/', 'One')] }), item({ type: 's', children: [strong(a('/two/', 'Two'))] }))]);
  const more = (block) => ({ name: 'action-more-than-link', block });
  // A picture in the link, which a button does not draw.
  refused('list', type, [list(item(a('/one/', image('A mark'), ' Words')), item(strong(a('/two/', image('A mark')))))], [more('1.1'), more('1.2')]);
  refused('list', type, [list(item(a('/one/', 'One')), item(['See ', a('/two/', 'two')]))], [more('1.2')]);
  refused('list', type, [p('A label'), list(item(a('/one/', 'One'), list(item('Below'))), item([strong(a('/two/', 'Two')), ' and more']), item([a('/three/', 'Three'), ' ', a('/four/', 'Four')]))], [more('2.1'), more('2.2'), more('2.3')]);
  refused('list', type, [list(item('Words', list(item(a('/below/', 'Below')))))], [more('1.1')]);
});

// Values and descriptions: an item without its value or description is drawn as its label alone, as written.
test('a styled list of values or of descriptions has no reason for an item without what stands under it', () => {
  none('list', { type: 'values' }, [list(item('Opening hours', list(item('8–17'))))]);
  none('list', { type: 'values' }, [list(item('Opening hours'))]);
  none('list', { type: 'description' }, [list(item('A term'), item('Another', list(item('Described'))))]);
});

// A list under a value or under a description is drawn there, under its own words, with every level under it, so
// nothing is left out. Under a figure's note it would be, which `note-list` tells below.
test('a styled list of values or of descriptions has no reason for a list under a value or a description', () => {
  for (const type of ['values', 'description']) {
    none('list', { type }, [list(item('Label', list(item('Value', list(item('Deeper'))))))]);
    none('list', { type }, [p('A label'), list(item('Label', list(item('Value', { type: 'list', ordered: true, items: [item(['With ', a('/there/', 'a link')], list(item('Deepest'))), item('Another')] }))))]);
  }
  assert.deepEqual(check('list', { type: 'figures' }, [list(item([strong('15'), ' years'], list(item('A note', list(item('Deeper'))))))]), [{ name: 'note-list', block: '1.1.1' }]);
});

// Logos: an item is drawn as its picture alone, a link where the picture is one, so whatever else an item with a
// picture holds would be left out. An item with no picture is drawn as its words.
test('a styled list of logos refuses an item that holds more than its picture, by its place', () => {
  const type = { type: 'logos' };
  none('list', type, [p('Trusted by'), list(item(image('A name')), item(a('https://example.com/', image('Another'))))]);
  none('list', type, [list(item('A name'), item(image('A mark')))]);
  const more = (block) => ({ name: 'logo-more-than-picture', block });
  refused('list', type, [list(item(image('A mark')), item([image('A mark'), ' and its name']))], [more('1.2')]);
  refused('list', type, [p('Trusted by'), list(item(image('A mark'), list(item('Below'))), item(a('https://example.com/', image('A mark'), ' and its name')), item([image('One'), image('Two')]))], [more('2.1'), more('2.2'), more('2.3')]);
});

// A list's logos in colours of its own: `colors` decides a list of logos' colours, and any other list has no logos for
// it to decide, so it would be dropped. Its value the core checks by the declaration.
test('a styled list takes colors with the type logos alone: any other is refused at the setting, to take out, or to make logos where it has no type', () => {
  const logos = [list(item(image('A name')))];
  for (const colors of ['one', 'own']) none('list', { type: 'logos', colors }, logos);
  // A list of another type keeps its type: the setting is taken out, and nothing offers to draw its items as logos.
  const dropped = { name: 'colors-without-logos', attribute: 'colors', acts: [unset('colors')] };
  for (const type of ['actions', 'values', 'description', 'figures']) {
    const blocks = type === 'actions' ? [list(item(a('/one/', 'One')))] : type === 'figures' ? [list(item([strong('1'), ' one']))] : [list(item('A label', list(item('A value'))))];
    refused('list', { type, colors: 'own' }, blocks, [dropped]);
  }
  // A list with no type may be meant as logos.
  const untyped = { ...dropped, acts: [unset('colors'), { act: 'set', attribute: 'type', value: 'logos' }] };
  refused('list', { colors: 'own' }, [list(item('One'))], [untyped]);
  refused('list', { colors: 'own' }, logos, [untyped]);
  // But not where its items, as logos, would hold more than their pictures.
  refused('list', { colors: 'own' }, [list(item([image('A mark'), ' and its name']))], [dropped]);
  // Refused beside the list's other reasons, not in their place.
  refused('list', { colors: 'one' }, [p('Only words.')], [untyped, { name: 'no-list', acts: [{ act: 'add', block: 'list', at: 'end' }] }]);
});

// Figures: an item is drawn as written, its bold beginning as the value, its other words as the label and each item
// under it as a note. A note is one line of text, so a list under a note would be left out.
test('a styled list of figures refuses a list under a note, by the note\'s place, and nothing else', () => {
  const type = { type: 'figures' };
  none('list', type, [p('In numbers'), list(item([strong('120'), ' gardens planted']), item([strong('15'), ' years in the trade'], list(item('Since the first bed in 2011.'))))]);
  none('list', type, [list(item('120 gardens planted'), item(['Planted ', strong('120'), ' gardens']), item(strong('120')))]);
  none('list', type, [list(item([strong('15'), ' years'], list(item('One note.'), item('Another.'))))]);
  refused('list', type, [list(item([strong('15'), ' years'], list(item('A note', list(item('Below it.'))))))], [{ name: 'note-list', block: '1.1.1' }]);
  refused('list', type, [p('In numbers'), list(item([strong('1'), ' one']), item([strong('2'), ' two'], list(item('A note'), item('Another', list(item('Below it.'))))))], [{ name: 'note-list', block: '2.2.2' }]);
});

// A form begins each item at a heading: with none it has no item to draw, and what it holds would stand as plain
// blocks, as its label, or be left out. The heading to add stands first in cards and an accordion, where what they hold
// then is the first item's own, and last in tabs, a table of contents and a choice, where what stands before the first
// heading has a role of its own, the label or the question. A choice of one answer is drawn as one answer.
test('a form with no heading is refused, with a heading to add: cards, an accordion, tabs, a table of contents and a choice', () => {
  const lacking = (at) => ({ name: 'no-headings', acts: [{ act: 'add', block: 'heading', at }] });
  refused('cards', {}, [p('Only words.')], [lacking('start')]);
  refused('accordion', {}, [p('Only words.')], [lacking('start')]);
  refused('tabs', {}, [], [lacking('end')]);
  refused('tabs', {}, [p('A label')], [lacking('end')]);
  refused('toc', {}, [p('A label')], [lacking('end')]);
  refused('choice', {}, [p('A question?')], [lacking('end')]);
  none('choice', {}, [p('A question?'), h(3, 'Yes'), p('Then.')]);
  none('choice', {}, [p('A question?'), h(3, 'Yes'), h(4, 'Then'), p('Words.'), h(3, 'No')]);
});

// All a form's reasons are given at once, so that putting one right shows no other that was there from the start.
test('a form with no heading is told its other reasons too: its settings, and what a table of contents holds before its first heading', () => {
  const add = { name: 'no-headings', acts: [{ act: 'add', block: 'heading', at: 'start' }] };
  const dropped = (name, attribute, ...acts) => ({ name, attribute, acts: [unset(attribute), ...acts] });
  refused('cards', { type: 'people', markers: '1.', symbol: 'item' }, [p('Only words.')], [add, dropped('people-markers', 'markers'), dropped('people-symbol', 'symbol')]);
  refused('cards', { markers: '1.', picture: 'behind' }, [p('Only words.')], [add, dropped('steps-picture', 'picture', unset('markers'))]);
  // Cards that lead on: a heading the field adds holds no link, which is refused, so none is offered.
  refused('cards', { type: 'navigation' }, [p('Only words.')], [{ name: 'no-headings' }]);
  refused('cards', { type: 'navigation', markers: 'v' }, [p('Only words.')], [{ name: 'no-headings' }, dropped('navigation-markers', 'markers', unset('type'))]);
  // A table of contents: its label, and each block it would leave out.
  refused('toc', {}, [p('A label'), p('More words.')], [{ name: 'no-headings', acts: [{ act: 'add', block: 'heading', at: 'end' }] }, { name: 'before-first-heading', block: '2' }]);
  refused('toc', {}, [list(item('One'))], [{ name: 'no-headings', acts: [{ act: 'add', block: 'heading', at: 'end' }] }, { name: 'label-not-paragraph', block: '1' }]);
});

// A table of contents draws one block before its first heading, as its label, a line of text: a further block there
// would be left out, and a label that is no paragraph would be drawn as its words alone.
test('a table of contents refuses what it cannot draw before its first heading, each block by its place', () => {
  none('toc', {}, [p('In depth'), h(3, 'One'), h(3, 'Two')]);
  none('toc', {}, [h(3, 'One'), p('Words.')]);
  // An eyebrow and small print are a line of text as a paragraph is, and are drawn as one.
  none('toc', {}, [leaf('eyebrow', 'In depth'), h(3, 'One')]);
  none('toc', {}, [leaf('small', 'In depth'), h(3, 'One')]);
  refused('toc', {}, [quote(), h(3, 'One')], [{ name: 'label-not-paragraph', block: '1' }]);
  refused('toc', {}, [directive('aside', {}, [p('In depth')]), h(3, 'One')], [{ name: 'label-not-paragraph', block: '1' }]);
  refused('toc', {}, [p('In depth'), p('More words'), list(item('One')), h(3, 'One')], [{ name: 'before-first-heading', block: '2' }, { name: 'before-first-heading', block: '3' }]);
  refused('toc', {}, [list(item('One')), h(3, 'One')], [{ name: 'label-not-paragraph', block: '1' }]);
  refused('toc', {}, [image('A picture'), p('In depth'), h(3, 'One')], [{ name: 'label-not-paragraph', block: '1' }, { name: 'before-first-heading', block: '2' }]);
});

// A callout takes any block, as a fact box does.
test('a callout has no reason, whatever it holds', () => {
  none('callout', { status: 'warning' }, [h(3, 'Save first'), p('Words.'), list(item('One')), image('A bed'), bare('form', { name: 'contact' }), h(4, 'More'), table([cell('One')])]);
  none('callout', {}, []);
});

test('a sidenote holds paragraphs, under a heading where it begins with one: any other block is refused by its place', () => {
  none('sidenote', {}, [p('Words, ', a('/hardening/', 'a link'), ' and ', strong('bold'), '.'), p('More.')]);
  none('sidenote', {}, [h(3, 'Hardening off'), p('Words.')]);
  refused('sidenote', {}, [p('Words.'), h(3, 'Hardening off'), p('More.')], [{ name: 'beyond-text', block: '2' }]);
  refused('sidenote', {}, [h(3, 'One'), h(4, 'Two')], [{ name: 'beyond-text', block: '2' }]);
  for (const block of [list(item('One')), image('A bed'), gallery(), table([cell('One')]), quote(), bare('form', { name: 'contact' }), bare('post-list'), leaf('eyebrow', 'Before'), leaf('small', 'Terms'), directive('aside', {}, [p('Words.')]), directive('sidenote', {}, [p('Words.')])]) {
    refused('sidenote', {}, [h(3, 'One'), p('Words.'), block], [{ name: 'beyond-text', block: '3' }]);
  }
});

// Cards that lead on are link cards: each is a link as a whole, by the one link in its heading, with an arrow and no
// number, sign or mark. So markers would be dropped, a card whose heading holds no link would lead nowhere, a further
// link in the heading would lie under the card's own, and with a link among its blocks the card would be no link.
test('cards that lead on: markers are refused at the setting, and a heading with no link or several, and a block with a link, by their places', () => {
  const type = { type: 'navigation' };
  none('cards', type, [p('Where next'), h(3, a('/a/', 'A page')), p('Its text.'), h(3, a('/b/', 'Another'))]);
  // Words beside the link in a heading are drawn as written: the link is the card's.
  none('cards', type, [h(3, a('/a/', 'A'), ' and more'), p('Its text.')]);
  refused('cards', type, [h(3, 'A page'), p('Its text.'), h(3, a('/b/', 'Another'))], [{ name: 'navigation-no-link', block: '1' }]);
  // A card with no link is told that alone, whatever its blocks hold.
  refused('cards', type, [h(3, a('/a/', 'A page')), h(3, 'Another'), p('See ', a('/b/', 'also'))], [{ name: 'navigation-no-link', block: '2' }]);
  refused('cards', type, [h(3, a('/a/', 'A'), ' and ', a('/b/', 'B')), p('Its text.')], [{ name: 'navigation-heading-links', block: '1' }]);
  const unlinked = (path) => ({ act: 'unmark', path, mark: 'a' });
  refused('cards', type, [h(3, a('/a/', 'A page')), p('See ', a('/b/', 'also'))], [{ name: 'navigation-further-link', block: '2', acts: [unlinked('2')] }]);
  const further = (block, path = block) => ({ name: 'navigation-further-link', block, ...(path ? { acts: [unlinked(path)] } : {}) });
  refused('cards', type, [image('A'), leaf('eyebrow', 'By ', a('/us/', 'us')), h(3, a('/a/', 'A page')), leaf('small', 'By ', a('/us/', 'us')), h(3, a('/c/', 'Another')), p('Plain.')], [further('2'), further('4')]);
  // The place that holds the link, as deep as the core counts places: an item of a list, with the items under it, whose
  // text the field holds as the item's own; a block of a component within the card; and a paragraph of a quotation,
  // which the field holds as one text and takes no link out of.
  refused('cards', type, [h(3, a('/a/', 'A page')), list(item('Plain'), item(['See ', a('/b/', 'also')]), item('Words', list(item(a('/c/', 'Below')))))], [further('2.2'), further('2.3')]);
  refused('cards', type, [h(3, a('/a/', 'A page')), directive('aside', {}, [p('Plain.'), p('See ', a('/b/', 'also')), list(item(a('/c/', 'One')))])], [further('2.2'), further('2.3.1')]);
  refused('cards', type, [h(3, a('/a/', 'A page')), { type: 'quote', children: [p('Plain.'), p('See ', a('/b/', 'also'))] }], [further('2.2', null)]);
  // A leaf of a site's own, whose body Konzilo does not know, is told with nothing to do.
  refused('cards', type, [h(3, a('/a/', 'A page')), leaf('site-note', 'See ', a('/b/', 'also'))], [further('2', null)]);
  // Any markers are refused once, and not as steps', which cards that lead on are never drawn as.
  const markers = (...acts) => [{ name: 'navigation-markers', attribute: 'markers', acts: [unset('markers'), ...acts] }];
  for (const value of ['heading', '1.', 'v']) refused('cards', { ...type, markers: value }, [h(3, a('/a/', 'A page')), p('Its text.'), h(3, a('/b/', 'Another'))], markers(unset('type')));
  refused('cards', { ...type, markers: 'v', symbol: 'item' }, [h(3, a('/a/', 'A page')), image('A')], markers(unset('type')));
  // Taking out the type is offered only where the cards it leaves are no steps with a setting steps drop.
  refused('cards', { ...type, markers: '1', symbol: 'item' }, [h(3, a('/a/', 'A page')), image('A')], markers());
  refused('cards', { ...type, markers: 'heading', picture: 'behind' }, [h(3, a('/a/', 'A page')), image('A')], markers());
});

// A table's cells have no place of their own, and the core's field takes no link out of one, so a table that holds a
// link in a card that leads on is told once, on the table, with nothing to do.
test('cards that lead on: a table that holds a link is refused on the table, once, with no act', () => {
  const type = { type: 'navigation' };
  const further = { name: 'navigation-further-link', block: '2' };
  // A link in a cell.
  refused('cards', type, [h(2, a('/one/', 'One')), table([cell('A'), cell('B')], [cell(a('/x/', 'x')), cell('y')])], [further]);
  // However many of its cells hold one, in its header, its rows and its footer.
  refused('cards', type, [h(3, a('/a/', 'A page')), { ...table([cell(a('/x/', 'A')), cell('B')], [cell(a('/y/', 'x')), cell(strong(a('/z/', 'y')))]), foot: [[cell('Sum'), cell(a('/s/', 'z'))]] }], [further]);
  // A table with no link leaves the card a link as a whole.
  none('cards', type, [h(3, a('/a/', 'A page')), table([cell('A'), cell('B')], [cell('x'), cell('y')])]);
  // Its caption and the note under it are the table's too.
  refused('cards', type, [h(3, a('/a/', 'A page')), { ...table([cell('A')], [cell('x')]), caption: inline(['See ', a('/b/', 'also')]) }], [further]);
  refused('cards', type, [h(3, a('/a/', 'A page')), { ...table([cell('A')], [cell('x')]), note: inline(['Source: ', a('/b/', 'the survey')]) }], [further]);
  // In a component within the card it stands on the table there.
  refused('cards', type, [h(3, a('/a/', 'A page')), directive('aside', {}, [p('Plain.'), table([cell('A')], [cell(a('/x/', 'x'))])])], [{ ...further, block: '2.2' }]);
});

// What else the core draws with a link in it, which would keep the card from being a link as a whole as a link in a
// text does: the source of a quotation, which has no place of its own.
test('cards that lead on: a quotation whose source holds a link is refused on the quotation, with no act', () => {
  const type = { type: 'navigation' };
  const further = (block) => ({ name: 'navigation-further-link', block });
  const cited = (...paragraphs) => ({ type: 'quote', children: paragraphs, citation: inline([a('/b/', 'A. Gardener')]) });
  refused('cards', type, [h(3, a('/a/', 'A page')), cited(p('We stop to see what has grown.'))], [further('2')]);
  // A paragraph of it that holds one is told at its own place, before the source, as they are written.
  refused('cards', type, [h(3, a('/a/', 'A page')), cited(p('Plain.'), p('See ', a('/c/', 'also')))], [further('2.2'), further('2')]);
  none('cards', type, [h(3, a('/a/', 'A page')), { type: 'quote', children: [p('Plain.')], citation: inline(['A. Gardener']) }]);
  none('cards', type, [h(3, a('/a/', 'A page')), { type: 'quote', children: [p('Plain.')], citation: null }]);
});

// A footnote's mark is drawn as a link to its note, and an embed holds the link to its address beside its player.
// Neither is a mark the core's field takes out of a text, so there is nothing to do but to take it away by hand, and
// taking the links out of a text that holds a footnote's mark too would leave the reason standing.
test('cards that lead on: a footnote\'s mark and an embed are links too, refused at their places with no act', () => {
  const type = { type: 'navigation' };
  const further = (block) => ({ name: 'navigation-further-link', block });
  const mark = footnote();
  refused('cards', type, [h(3, a('/a/', 'A page')), p('Its text.', mark)], [further('2')]);
  refused('cards', type, [h(3, a('/a/', 'A page')), list(item('Plain'), item(['Words.', mark]), item('Above', list(item(['Below.', mark]))))], [further('2.2'), further('2.3')]);
  refused('cards', type, [h(3, a('/a/', 'A page')), p('See ', a('/b/', 'also'), '.', mark)], [further('2')]);
  refused('cards', type, [h(3, a('/a/', 'A page')), directive('aside', {}, [p('Its text.', mark)])], [further('2.1')]);
  const embed = { type: 'embed', address: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' };
  refused('cards', type, [h(3, a('/a/', 'A page')), p('Its text.'), embed], [further('3')]);
  refused('cards', type, [h(3, a('/a/', 'A page')), directive('aside', {}, [embed])], [further('2.1')]);
});

// The reason's texts are the same on every place it stands on, a table and whatever else holds a link.
test('cards that lead on: a further link has the same texts wherever it stands', () => {
  assert.deepEqual(components.cards.reasons['navigation-further-link'], {
    short: { en: 'Further link in a link card', sv: 'Ytterligare en länk i ett länkkort' },
    what: { en: 'A card of the type ‘Navigation’ is a link as a whole, by the link in its heading, and a link cannot hold another. There is a link here too, so the card would not be drawn as a link: only the words of its heading would lead on.', sv: 'Ett kort av typen ”Navigering” är en länk i sin helhet, genom länken i rubriken, och en länk kan inte innehålla en annan. Här finns också en länk, så kortet skulle inte ritas som en länk: bara rubrikens ord skulle leda vidare.' },
    how: { en: 'Take the links out of this text.', sv: 'Ta bort länkarna ur den här texten.' },
  });
});

// The check reads the editor's tree before anything is drawn, and the card what the core drew of it, for a link
// (render.js, card()), so the two cannot share one statement of where a link is. They are held to each other here: for
// every kind of block the core can hand a card, the check gives the reason where the card is drawn as no link as a
// whole, and nowhere else.
test('cards that lead on: for every kind of block, the check gives a further link exactly where the card is drawn as no link as a whole', () => {
  const kinds = cardBlocks();
  assert.deepEqual([...new Set(kinds.flatMap((one) => one.blocks.map((block) => block.type)))].sort(), [...BLOCK_TYPES].sort(), 'every type of block the core has');
  for (const one of kinds) {
    const reasons = one.reasons.map(({ place, act }) => ({ name: 'navigation-further-link', block: place, ...(act ? { acts: [{ act: 'unmark', path: place, mark: 'a' }] } : {}) }));
    refused('cards', { type: 'navigation' }, [h(3, a('/a/', one.kind)), ...one.blocks], reasons);
    const html = renderMarkdown(cardsOf([one]));
    const [, whole] = /<h3 class="kz-card-heading"[^>]*><a( class="kz-card-link")? href="\/a\/">/.exec(html) ?? assert.fail(`${one.kind}: a card`);
    assert.equal(whole !== undefined, reasons.length === 0, `${one.kind}: drawn as ${whole ? 'a' : 'no'} link as a whole`);
    assert.equal(/<article class="kz-card" data-konzilo-variant="link" data-konzilo-surface="[^"]*">/.test(html), reasons.length === 0, `${one.kind}: the look of a link card`);
  }
});

test('the reader of a body hands the check each kind of block a card can hold in the shape the check is tried on', () => {
  const note = { label: 'Note', form: 'leaf', body: 'text' };
  const known = withComponents(rules, readComponents({ ...KONZILO_COMPONENTS, 'site-note': note }, rules, 'components', [], label, { konzilos: true }));
  for (const one of cardBlocks()) {
    const handed = [];
    const { problems } = readBody(cardsOf([one]), {
      reader, rules: known, embedOf, elements: Object.keys(known.elements), declared: { forms: ['contact'], datasets: [], editable: { forms: {} } }, link: () => ({ href: '/' }), image: () => ({ src: 'example.webp' }), formula: () => null,
      directive: (_, values) => ({ reasons: [], warnings: [], values }),
      components: (name, _, blocks) => { handed.push([name, blocks]); return []; },
    });
    assert.deepEqual(problems, [], one.kind);
    const [, blocks] = handed.find(([name]) => name === 'cards');
    assert.deepEqual(JSON.parse(JSON.stringify(blocks)), [h(3, a('/a/', one.kind)), ...one.blocks], one.kind);
  }
});

// The core asks for each component's reasons by itself, those of cards within a card too, and an act is done to the
// one body both are written in. So an act of the outer cards' that takes the link out of an inner card's heading would
// leave the inner cards with a card that leads nowhere: one reason traded for another, in another component. No such
// act is offered: every act of either's reasons is done here, and neither has a reason after it that it had not.
test('cards that lead on within a card that leads on: no act of either\'s reasons brings either a reason it had not', () => {
  const type = { type: 'navigation' };
  const unlinked = (path) => ({ act: 'unmark', path, mark: 'a' });
  const further = (block, act = false) => ({ name: 'navigation-further-link', block, ...(act ? { acts: [unlinked(block)] } : {}) });
  // Each: the inner cards, the blocks of the outer card they stand in, with where, and the reasons the outer cards get.
  const within = (inner) => ({ inner, held: [inner], at: [1] });
  const nested = [
    // The link an inner card leads on by is the inner card's own: taken out, that card would lead nowhere.
    { ...within(directive('cards', type, [h(4, a('/b/', 'Inner')), p('Its text.')])), reasons: [further('2.1')] },
    // A further link in an inner card is refused by both, and either's act puts both right.
    { ...within(directive('cards', type, [h(4, a('/b/', 'Inner')), p('See ', a('/c/', 'also'))])), reasons: [further('2.1'), further('2.2', true)] },
    // Two links in an inner heading: with both taken out the inner card would hold none.
    { ...within(directive('cards', type, [h(4, a('/b/', 'One'), ' and ', a('/c/', 'two'))])), reasons: [further('2.1')] },
    // Inner cards with no heading are no cards, and lose nothing by the links in their words.
    { ...within(directive('cards', type, [p('See ', a('/c/', 'also'))])), reasons: [further('2.1', true)] },
    // Inner cards with markers may be made cards of no type, whose headings need no link.
    { ...within(directive('cards', { ...type, markers: 'v' }, [h(4, a('/b/', 'Inner'))])), reasons: [further('2.1')] },
    // Cards of no type within the card: a link in a heading of theirs is taken out as any other.
    { ...within(directive('cards', {}, [h(4, a('/b/', 'Inner')), p('Its text.')])), reasons: [further('2.1', true)] },
  ];
  // As deep as a component within the card holds them.
  const deep = directive('cards', type, [h(4, a('/b/', 'Inner'))]);
  nested.push({ inner: deep, held: [directive('aside', {}, [p('Plain.'), deep])], at: [1, 2], reasons: [further('2.2.1')] });
  const names = (reasons) => reasons.map((reason) => reason.name);
  const times = (all, name) => all.filter((one) => one === name).length;
  // No reason more of any name than there was.
  const noNew = (had, left, at) => assert.deepEqual([...new Set(names(left))].filter((name) => times(names(left), name) > times(had, name)), [], at);
  let acts = 0;
  for (const { inner, held, at, reasons } of nested) {
    const outer = { attributes: type, blocks: [h(3, a('/a/', 'A page')), ...held] };
    refused('cards', outer.attributes, outer.blocks, reasons);
    // The inner cards, in a copy of the outer's blocks after an act: at `at` among what the card holds after its heading.
    const innerOf = (blocks) => at.slice(1).reduce((block, step) => block.children[step - 1], blocks[at[0]]);
    const had = { outer: names(check('cards', outer.attributes, outer.blocks)), inner: names(check('cards', inner.attributes, inner.children)) };
    const tried = (after, said) => {
      const within = innerOf(after.blocks);
      noNew(had.outer, check('cards', after.attributes, after.blocks), `${said}: the outer cards`);
      noNew(had.inner, check('cards', within.attributes, within.children), `${said}: the inner cards`);
      acts += 1;
    };
    for (const reason of check('cards', outer.attributes, outer.blocks)) for (const act of reason.acts ?? []) tried(done(act, outer), `the outer's ${reason.name}: ${JSON.stringify(act)}`);
    for (const reason of check('cards', inner.attributes, inner.children)) for (const act of reason.acts ?? []) {
      // An act of the inner cards' is done to them where they stand in the outer's body.
      const after = structuredClone(outer);
      const changed = done(act, { attributes: inner.attributes, blocks: inner.children });
      Object.assign(innerOf(after.blocks), { attributes: changed.attributes, children: changed.blocks });
      tried(after, `the inner's ${reason.name}: ${JSON.stringify(act)}`);
    }
  }
  assert.ok(acts >= 6, `${acts} acts`);
});

// Where one part's drawing meets another's check. A list under a value or a description is drawn, so a link
// in it is on the page, within the card: the check tells of it on the item that holds it, and the card is no link as a
// whole. What stands where the cards' label is written is drawn above the cards and is no card's, so a
// link there, in a table, a quotation's source or a second paragraph, has no reason, and every card stays a link as a
// whole.
test('cards that lead on: a link in a list under a value is drawn and refused, and a link in what stands above the cards is neither a card\'s nor refused', () => {
  const type = { type: 'navigation' };
  for (const kind of ['a value with a list under it', 'a description with a list under it']) {
    const one = cardBlocks().find((block) => block.kind === kind);
    assert.deepEqual(check('cards', type, [h(3, a('/a/', kind)), ...one.blocks]), [{ name: 'navigation-further-link', block: '2.1.1', acts: [{ act: 'unmark', path: '2.1.1', mark: 'a' }] }]);
    const html = renderMarkdown(cardsOf([one]));
    assert.match(html, /<dd[^>]*>[^<]+<ul>\s*<li>See <a href="\/b\/">also<\/a><\/li>\s*<\/ul><\/dd>/, `${kind}: the link drawn under its value or description`);
    assert.doesNotMatch(html, /kz-card-link/, `${kind}: no link as a whole`);
  }
  const linked = table([cell('A')], [cell(a('/x/', 'x'))]);
  const cited = { type: 'quote', children: [p('We stop to see what has grown.')], citation: inline([a('/b/', 'A. Gardener')]) };
  none('cards', type, [p('Where next'), linked, cited, p('See ', a('/c/', 'also'), '.'), h(3, a('/a/', 'A page')), p('Its text.')]);
  none('cards', type, [linked, h(3, a('/a/', 'A page')), table([cell('A')], [cell('x')])]);
  const html = renderMarkdown([
    ':::cards{type="navigation"}', 'Where next', '| A |\n|---|\n| [x](/x/) |', '> We stop to see what has grown.\n>\n> <cite>[A. Gardener](/b/)</cite>', 'See [also](/c/).',
    '### [A page](/a/)', 'Its text.', '### [Another](/d/)', ':::',
  ].join('\n\n'));
  const [above, ...drawn] = html.split(/(?=<article class="kz-card")/);
  assert.match(above, /<div class="kz-cards-intro">.*<table>.*<a href="\/x\/">x<\/a>.*<a href="\/b\/">A\. Gardener<\/a>.*<a href="\/c\/">also<\/a>/s, 'each link drawn above the cards');
  assert.equal(drawn.length, 2);
  for (const card of drawn) assert.match(card, /^<article class="kz-card" data-konzilo-variant="link" data-konzilo-surface="[^"]*"><h3 class="kz-card-heading"[^>]*><a class="kz-card-link" href=/, 'a link as a whole');
});

// Numbered cards and cards marked by their headings are drawn as steps, which have no picture behind their text and no
// symbol, so each of those settings would be dropped. A picture in a step is drawn among its words, as written, and a
// card with no picture has no symbol.
test('steps take no picture behind and no symbol: each is refused at its setting, to take out or to draw cards', () => {
  const picture = { name: 'steps-picture', attribute: 'picture', acts: [unset('picture'), unset('markers')] };
  const symbol = { name: 'steps-symbol', attribute: 'symbol', acts: [unset('symbol'), unset('markers')] };
  refused('cards', { markers: '1', picture: 'behind' }, [h(3, 'One')], [picture]);
  refused('cards', { markers: 'a)', symbol: 'item' }, [h(3, 'One'), image('One')], [symbol]);
  refused('cards', { markers: 'heading', picture: 'behind' }, [h(3, '2011')], [picture]);
  refused('cards', { markers: 'heading', picture: 'behind', symbol: 'heading' }, [h(3, '2011'), image('A bed')], [picture, symbol]);
  none('cards', { markers: 'v', symbol: 'item' }, [h(3, 'One'), image('One')]);
  none('cards', { markers: 'heading' }, [p('From a bed to a business'), h(3, '2011'), image('A bed'), p('The first bed.'), h(3, '2019'), gallery(), h(3, '2024'), p('Words.')]);
  none('cards', { markers: '1.' }, [h(3, 'We talk'), image('A bed'), p('Words.')]);
  // A symbol for the cards that have a picture, written before its heading or after it, and none for one without.
  none('cards', { symbol: 'item' }, [h(3, 'One'), image('One'), h(3, 'Two'), image('Two')]);
  none('cards', { symbol: 'heading' }, [image('One'), h(3, 'One'), p('Text.'), image('Two'), h(3, 'Two')]);
  none('cards', { symbol: 'item' }, [h(3, 'One'), image('One'), h(3, 'Two'), p('Text.')]);
});

// People's cards have a portrait above the name and no number, mark or symbol, so each of those settings would be
// dropped. A link in a name is drawn as a link in the heading, as written.
test('people\'s cards take no markers, picture behind or symbol: each is refused at its setting, to take out', () => {
  none('cards', { type: 'people' }, [p('Our team'), image('Anna'), h(3, 'Anna Lind'), p('Head gardener'), p(a('mailto:anna@example.com', 'anna@example.com')), p(a('tel:+442079460000', '+44 20 7946 0000')), h(3, 'Erik Berg'), p('Designer')]);
  none('cards', { type: 'people' }, [h(3, a('/anna/', 'Anna Lind')), p('Head gardener'), h(3, 'Erik ', a('/berg/', 'Berg'))]);
  const dropped = (attribute) => ({ name: `people-${attribute}`, attribute, acts: [unset(attribute)] });
  refused('cards', { type: 'people', markers: '1.' }, [h(3, 'Anna Lind')], [dropped('markers')]);
  refused('cards', { type: 'people', picture: 'behind' }, [h(3, 'Anna Lind'), image('Anna')], [dropped('picture')]);
  refused('cards', { type: 'people', symbol: 'item' }, [h(3, 'Anna Lind'), image('Anna')], [dropped('symbol')]);
  // A numbering is refused once, for people, and not as steps', which people's cards are never drawn as.
  refused('cards', { type: 'people', markers: '1', picture: 'behind', symbol: 'heading' }, [h(3, 'Anna Lind'), image('Anna')], [dropped('markers'), dropped('picture'), dropped('symbol')]);
});

// ---------- every reason, held to its texts and to what its acts do ----------

test('no reason is a string: each has a name, and konzilo-components.json gives its three texts in British English and Swedish', () => {
  assert.ok(seen.length > 0);
  for (const { component, reason } of seen) {
    assert.equal(typeof reason, 'object', component);
    assert.match(reason.name, /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/, component);
    assert.deepEqual(Object.keys(reason).filter((key) => !REASON_KEYS.includes(key)), [], `${component}: ${reason.name}`);
    assert.ok(Object.hasOwn(components[component].reasons ?? {}, reason.name), `${component} declares texts for ${reason.name}`);
  }
  // Every reason declared is one the check gives in a test here, so each is held to everything below.
  for (const [name, component] of Object.entries(components)) {
    const tested = new Set(seen.filter((one) => one.component === name).map((one) => one.reason.name));
    assert.deepEqual(Object.keys(component.reasons ?? {}).filter((reason) => !tested.has(reason)), [], `${name}: every reason declared is tested`);
    for (const [reason, texts] of Object.entries(component.reasons ?? {})) {
      assert.deepEqual(Object.keys(texts), ['short', 'what', 'how'], `${name}: ${reason}`);
      for (const [part, words] of Object.entries(texts)) {
        const at = `${name}: ${reason}.${part}`;
        assert.deepEqual(Object.keys(words), ['en', 'sv'], at);
        for (const [language, sentence] of Object.entries(words)) {
          assert.ok(typeof sentence === 'string' && sentence.trim() === sentence && sentence !== '', `${at}.${language}`);
          // A short name has no full stop; what is wrong and what to do are whole sentences (the core's ADR 0066).
          assert.equal(/[.!?]$/.test(sentence), part !== 'short', `${at}.${language}: ${sentence}`);
          assert.match(sentence, /^\p{Lu}/u, `${at}.${language}`);
          // What an editor does in the form, never what is written in Markdown, and each language's own quotation marks.
          assert.doesNotMatch(sentence, /[="#*`[\]]|:::/, `${at}.${language}: ${sentence}`);
          assert.doesNotMatch(sentence, language === 'en' ? /[”„»]/ : /[‘“]/, `${at}.${language}: ${sentence}`);
          // A problem, never a fault or an error, is the word for a refusal.
          assert.doesNotMatch(sentence, /\bfel\b|\bfelet\b|\bfelen\b|\bfaults?\b|\berrors?\b/i, `${at}.${language}: ${sentence}`);
        }
      }
    }
  }
  // Each `{key}` a text holds has a value in every reason given by that name.
  for (const { component, reason } of seen) {
    for (const words of Object.values(components[component].reasons[reason.name])) {
      for (const sentence of Object.values(words)) {
        for (const [, key] of sentence.matchAll(/\{([^{}]*)\}/g)) assert.ok(Object.hasOwn(reason.values ?? {}, key), `${component}: ${reason.name} gives {${key}}`);
      }
    }
    for (const value of Object.values(reason.values ?? {})) assert.ok(typeof value === 'string' || Number.isFinite(value), `${component}: ${reason.name}`);
  }
});

// A short name is a name: a noun phrase with no article before it, and one of its own among its component's, so that
// two problems on one component are told apart by their names.
test('a reason\'s short name begins with no article, and no two of a component\'s are alike', () => {
  for (const [name, component] of Object.entries(components)) {
    const reasons = Object.entries(component.reasons ?? {});
    for (const language of ['en', 'sv']) {
      const shorts = reasons.map(([, texts]) => texts.short[language]);
      assert.deepEqual(shorts.filter((short, index) => shorts.indexOf(short) !== index), [], `${name} in ${language}`);
      for (const short of shorts) assert.doesNotMatch(short, /^(?:An?|The|En|Ett|Den|Det) /, `${name} in ${language}`);
    }
  }
});

// The sentence the build log prints has no form around it, so a text names the setting it speaks of: by its label, in
// the language's quotation marks, as the core's own texts quote a setting's name. The label is the declaration's own,
// so one that is renamed fails here until the texts follow.
test('a text names each setting it speaks of by its label, quoted, and a reason about a setting names that one in what to do', () => {
  const SETTING = { en: [/\bsettings?\b/g, 'setting ‘', '’'], sv: [/inställning\p{L}*/gu, 'inställningen ”', '”'] };
  let named = 0;
  for (const [name, component] of Object.entries(components)) {
    for (const [reason, texts] of Object.entries(component.reasons ?? {})) {
      for (const language of ['en', 'sv']) {
        const [word, before, after] = SETTING[language];
        const quoted = Object.values(component.attributes ?? {}).map((attribute) => `${before}${attribute.label[language]}${after}`);
        for (const part of ['short', 'what', 'how']) {
          const sentence = texts[part][language];
          for (const { index } of sentence.matchAll(word)) {
            assert.ok(quoted.some((label) => sentence.startsWith(label, index)), `${name}: ${reason}.${part}.${language} names a setting by a label of ${name}'s: ${sentence}`);
            named += 1;
          }
        }
      }
    }
  }
  assert.ok(named > 60, `${named} settings named`);
  for (const { component, reason } of seen) {
    if (reason.attribute === undefined) continue;
    const { label } = components[component].attributes[reason.attribute];
    const { what, how } = components[component].reasons[reason.name];
    assert.ok(how.en.includes(`the setting ‘${label.en}’`), `${component}: ${reason.name}: ${how.en}`);
    assert.ok(how.sv.includes(`inställningen ”${label.sv}”`), `${component}: ${reason.name}: ${how.sv}`);
    assert.ok(what.en.includes(`etting ‘${label.en}’`), `${component}: ${reason.name}: ${what.en}`);
    assert.ok(what.sv.includes(`nställningen ”${label.sv}”`), `${component}: ${reason.name}: ${what.sv}`);
  }
});

// What to do and what the buttons do are one: each act a reason carries is named in its `how`, and a setting `how`
// says to take out is one that some act of the reason takes out.
test('what to do names each act its reason carries, and no setting to take out that no act takes out', () => {
  const NAMED = {
    unset: ({ attribute }, label) => (attribute === 'markers' ? { en: /the setting ‘Markers’|the markers/, sv: /inställningen ”Markörer”|markörerna/ } : { en: new RegExp(`the setting ‘${label.en}’`), sv: new RegExp(`inställningen ”${label.sv}”`) }),
    set: ({ value }, label, values) => ({ en: new RegExp(`‘${values[value].en}’`), sv: new RegExp(`”${values[value].sv}”`) }),
    add: ({ block }) => (block === 'heading' ? { en: /^Add (?:a|the) headings?\b/, sv: /^Lägg till (?:en rubrik|rubrikerna)\b/ } : { en: /^Add a list\b/, sv: /^Lägg till en lista\b/ }),
    unmark: () => ({ en: /^Take the links out\b/, sv: /^Ta bort länkarna\b/ }),
  };
  const done = new Map();
  for (const { component, reason } of seen) {
    const { how } = components[component].reasons[reason.name];
    const key = `${component}: ${reason.name}`;
    if (!done.has(key)) done.set(key, { component, how, attributes: new Set() });
    for (const act of reason.acts ?? []) {
      const { label, valueLabels } = components[component].attributes?.[act.attribute] ?? {};
      const named = NAMED[act.act](act, label, valueLabels);
      for (const language of ['en', 'sv']) assert.match(how[language], named[language], `${key}: ${JSON.stringify(act)} in ${language}`);
      if (act.attribute) done.get(key).attributes.add(act.attribute);
    }
  }
  for (const [key, { component, how, attributes }] of done) {
    for (const [attribute, { label }] of Object.entries(components[component].attributes ?? {})) {
      if (how.en.includes(`the setting ‘${label.en}’`) || how.sv.includes(`inställningen ”${label.sv}”`)) assert.ok(attributes.has(attribute), `${key}: an act on ${attribute}, which its how names`);
    }
  }
});

test('a reason names a value as the setting\'s menu shows it, never by the file\'s word', () => {
  // `heading` is a marker too, which an editor writes in a text field as it stands.
  const values = new Set(Object.values(components).flatMap(({ attributes = {} }) => Object.values(attributes).flatMap((setting) => setting.values ?? [])).filter((value) => value !== 'heading'));
  for (const [component, { reasons = {} }] of Object.entries(components)) for (const [name, texts] of Object.entries(reasons)) for (const words of Object.values(texts).flatMap(Object.values)) {
    for (const [, quoted] of words.matchAll(/[‘”]([^’”]+)[’”]/g)) assert.ok(!values.has(quoted), `${component}: ${name} says ${quoted}`);
  }
});

test('each reason about one setting names it, and each about one block names that block, by its place', () => {
  // What each reason is about: a setting of the component's, a block within it, or the component as a whole.
  const ABOUT = {
    section: { 'columns-blocks': 'body', 'centered-picture': 'align', 'centered-columns': 'align', 'centered-form': 'align', 'centered-accordion': 'align', 'centered-paragraphs': 'align', 'cta-columns': 'body', 'cta-centered': 'align', 'cta-after-actions': 'block' },
    sidenote: { 'beyond-text': 'block' },
    list: { 'colors-without-logos': 'colors', 'no-list': 'component', 'further-list': 'block', 'action-more-than-link': 'block', 'logo-more-than-picture': 'block', 'note-list': 'block' },
    cards: { 'no-headings': 'component', 'navigation-markers': 'markers', 'steps-picture': 'picture', 'steps-symbol': 'symbol', 'navigation-no-link': 'block', 'navigation-heading-links': 'block', 'navigation-further-link': 'block', 'people-markers': 'markers', 'people-picture': 'picture', 'people-symbol': 'symbol' },
    accordion: { 'no-headings': 'component' },
    tabs: { 'no-headings': 'component' },
    toc: { 'no-headings': 'component', 'label-not-paragraph': 'block', 'before-first-heading': 'block' },
    choice: { 'no-headings': 'component' },
  };
  assert.deepEqual(Object.fromEntries(Object.entries(components).filter(([, one]) => one.reasons).map(([name, one]) => [name, Object.keys(one.reasons)])),
    Object.fromEntries(Object.entries(ABOUT).map(([name, reasons]) => [name, Object.keys(reasons)])));
  for (const { component, attributes, blocks, reason } of seen) {
    const about = ABOUT[component][reason.name];
    const at = `${component}: ${reason.name}`;
    if (about === 'component') assert.ok(reason.attribute === undefined && reason.block === undefined, at);
    else if (about === 'block') {
      assert.equal(reason.attribute, undefined, at);
      assert.ok(blockAt(blocks, reason.block), at);
    } else {
      assert.equal(reason.attribute, about, at);
      assert.equal(reason.block, undefined, at);
      // A setting the component declares, and one that is written.
      assert.ok(Object.hasOwn(components[component].attributes, about), at);
      assert.ok(Object.hasOwn(attributes, about), at);
    }
  }
});

test('each act is one of the core\'s five, can be done to its block, and leaves its reason gone and no new one once it is done', () => {
  let acts = 0;
  for (const { component, attributes, blocks, reason } of seen) {
    const same = (one) => one.name === reason.name && one.block === reason.block;
    for (const act of reason.acts ?? []) {
      const at = `${component}: ${reason.name}: ${JSON.stringify(act)}`;
      acts += 1;
      assert.ok(Object.hasOwn(ACT_KEYS, act.act), at);
      assert.deepEqual(Object.keys(act).filter((key) => !['act', 'path', ...ACT_KEYS[act.act]].includes(key)), [], at);
      const target = act.path === undefined ? null : blockAt(blocks, act.path);
      const declared = target === null ? components[component] : components[target.name];
      if (act.act === 'set' || act.act === 'unset') {
        const setting = declared?.attributes?.[act.attribute];
        assert.ok(setting, `${at}: a setting its block declares`);
        if (act.act === 'unset') assert.ok(!setting.required, at);
        else assert.ok(setting.values ? setting.values.includes(act.value) : new RegExp(setting.pattern ?? '').test(act.value), at);
      }
      if (act.act === 'add') {
        assert.equal(declared?.body, 'blocks', `${at}: done to a container`);
        assert.ok(Object.hasOwn(ADDED, act.block), at);
        assert.ok(act.at === 'start' || act.at === 'end' || (Number.isInteger(act.at) && act.at >= 1 && act.at <= (target?.children ?? blocks).length + 1), at);
      }
      if (act.act === 'unmark') {
        assert.ok(Object.hasOwn(MARKS, act.mark), at);
        assert.ok(target && (['paragraph', 'heading', undefined].includes(target.type) || components[target.name]?.body === 'text'), `${at}: done to a block that holds text`);
      }
      if (act.act === 'level') assert.ok(target?.type === 'heading' && [2, 3, 4, 5, 6].includes(act.level), at);
      const after = done(act, { attributes, blocks });
      const left = check(component, after.attributes, after.blocks);
      assert.deepEqual(left.filter(same), [], `${at}: the reason is gone`);
      // And it trades its reason for no other: every reason left is one the component had, as many times at most.
      const had = check(component, attributes, blocks);
      const times = (reasons, name) => reasons.filter((one) => one.name === name).length;
      assert.deepEqual([...new Set(left.map((one) => one.name))].filter((name) => times(left, name) > times(had, name)), [], `${at}: no new reason`);
    }
  }
  assert.ok(acts > 20, `${acts} acts`);
});

test('the checks take what the core gives them and nothing more', () => {
  assert.deepEqual(check('cards').map((reason) => reason.name), ['no-headings']);
  assert.deepEqual(check('list', undefined, undefined).map((reason) => reason.name), ['no-list']);
});
