// The structure field's model: a body of the exact form as a tree of its levels, written back
// byte for byte, each node at the path the live preview marks its block with.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markdownToHtml } from 'satteri';
import { blockMarks } from '../src/astro/block-marks.js';
import { directiveReader, registryOf } from '../src/astro/directives.js';
import { markdownFeatures, markdownHastPlugins } from '../src/astro/reader.js';
import { everyNode, nodeAt, parseBody, pathTo, placeBlock, setAttribute, setLevel, summaryOf, writeBody, writtenHeading } from '../src/cms/structure/model.js';
import { reader } from '../src/intake/reader.js';
import { siteDescription } from '../src/site-description.js';

const site = siteDescription({
  language: 'en_GB',
  images: { smallestWidth: 400, displayWidth: 1280 },
  components: {
    'site-section': { label: 'Section', form: 'container', body: 'blocks', attributes: { surface: { type: 'string', values: ['page', 'raised'], default: 'page' } } },
    'site-eyebrow': { label: 'Eyebrow', form: 'leaf', body: 'text' },
  },
  types: { page: { label: 'Page', plural: 'Pages', collection: 'pages', address: '/{slug}/', elements: ['paragraph', 'heading', 'list', 'site-section', 'site-eyebrow'], editor: 'structure' } },
});
const body = '::::site-section{surface="raised"}\n\n::site-eyebrow[Opening _hours_]\n\n## Every day\n\n:::site-section\n\n- [ ] One\n- Two\n\n:::\n\n::::\n\nAfter';

test('reads a body as its levels and writes it back byte for byte', () => {
  const root = parseBody(body);
  assert.equal(writeBody(root), body);
  assert.deepEqual(root.children.map((node) => node.kind), ['container', 'paragraph']);
  assert.equal(summaryOf(root.children[0]), 'Every day');
  assert.equal(siteDescription(site).types.page.editor, 'structure');
});

test('says which line of the text a fence that is never closed stands on, one within another directive too', () => {
  assert.throws(() => parseBody('Before\n\n:::site-section\n\nText'), /the fence on line 3 is never closed/);
  assert.throws(() => parseBody(':::site-section\n\n::::site-section\n\nText\n\n:::'), /the fence on line 3 is never closed/);
});

test('finds each node at the path the preview marks its block with', () => {
  const root = parseBody(body);
  const { html } = markdownToHtml(body, { features: markdownFeatures, mdastPlugins: [directiveReader(() => {}, { known: registryOf(site) })], hastPlugins: [...markdownHastPlugins, blockMarks] });
  const marked = [...html.matchAll(/data-konzilo-block="([^"]+)"/g)].map(([, path]) => path);
  for (const path of marked) assert.ok(nodeAt(root, path.split('.').map(Number)), `a node at ${path}`);
  const paths = [...everyNode(root)].map((node) => pathTo(root, node).join('.'));
  assert.deepEqual(paths.filter((path) => !marked.includes(path)), [], 'and a mark for each node');
});

test('sums up an item that is a picture by its alt text', () => {
  const root = parseBody(':::site-section\n\n- ![The harbour office](/media/a.webp)\n- [![The guild](/media/b.webp)](/guild/)\n\n:::');
  const [list] = root.children[0].children;
  assert.deepEqual(list.children.map((item) => summaryOf(item)), ['The harbour office', 'The guild']);
});

test('reads an image with a display width as an image, and writes it back with it', () => {
  const written = '![A flow](/media/flow.webp "width=632")\n\n![A photo](/media/photo.webp)';
  const root = parseBody(written);
  assert.deepEqual(root.children.map(({ kind, alt, width }) => [kind, alt, width]), [['image', 'A flow', 632], ['image', 'A photo', null]]);
  assert.equal(writeBody(root), written);
  root.children[1].width = 300;
  root.children[0].width = null;
  assert.equal(writeBody(root), '![A flow](/media/flow.webp)\n\n![A photo](/media/photo.webp "width=300")');
});

test('reads an image with a focal point as an image, keeps it as it was, and writes a moved one', () => {
  const written = '![A flow](/media/flow.webp "width=632 focus=0.25,0.4")\n\n![A photo](/media/photo.webp "focus=0.9,0.1")';
  const root = parseBody(written);
  assert.deepEqual(root.children.map(({ kind, width, focalPoint }) => [kind, width, focalPoint]), [['image', 632, { x: 0.25, y: 0.4 }], ['image', null, { x: 0.9, y: 0.1 }]]);
  assert.equal(writeBody(root), written);
  root.children[0].focalPoint = null;
  root.children[1].focalPoint = { x: 0.5, y: 0 };
  assert.equal(writeBody(root), '![A flow](/media/flow.webp "width=632")\n\n![A photo](/media/photo.webp "focus=0.5,0")');
  assert.equal(parseBody('![A flow](/media/flow.webp "focus=2,0")').children[0].kind, 'paragraph', 'and one the intake refuses as its text');
});

// As the intake reads an image's title (imageTitleIn() of format/body.js): a width with a
// leading zero is its number, and one past the widest is none, which the intake refuses.
test('reads a display width as the intake does: one with a leading zero as its number, one past the widest as no image', () => {
  const [zero] = parseBody('![A flow](/media/flow.webp "width=0632")').children;
  assert.deepEqual([zero.kind, zero.width], ['image', 632]);
  const wide = '![A flow](/media/flow.webp "width=20000")';
  const [past] = parseBody(wide).children;
  assert.equal(past.kind, 'paragraph', 'kept as its text, for the intake to refuse');
  assert.equal(writeBody(parseBody(wide)), wide);
  assert.equal(parseBody('![A flow](/media/flow.webp "width=0")').children[0].kind, 'paragraph');
});

// A setting is given as the text of its value, and a directive is written without one that has
// none, or that stands at what the component gives it by default.
test('gives a directive\'s setting a value, and writes the directive without one taken out', () => {
  const root = parseBody(':::site-section{surface="raised" tone="loud"}\n\n::banner{tone="loud"}\n\n:::');
  const [section] = root.children;
  const [banner] = section.children;
  setAttribute(section, 'surface', '');
  assert.equal(writeBody(root), ':::site-section{tone="loud"}\n\n::banner{tone="loud"}\n\n:::', 'an empty value takes it out');
  setAttribute(banner, 'tone', undefined);
  assert.equal(writeBody(root), ':::site-section{tone="loud"}\n\n::banner\n\n:::', 'and so does none, the braces with the last one');
  setAttribute(banner, 'width', 3);
  setAttribute(section, 'tone', 'calm', { default: 'calm' });
  assert.equal(writeBody(root), ':::site-section\n\n::banner{width="3"}\n\n:::', 'a value is written as its text, and one at its default not at all');
  assert.deepEqual([section.attrs, banner.attrs], [{}, { width: '3' }]);
});

test('writes a heading on the level it is given', () => {
  const root = parseBody('## A heading\n\nA paragraph');
  setLevel(root.children[0], 4);
  assert.equal(writeBody(root), '#### A heading\n\nA paragraph');
});

test('makes a heading of a paragraph written as one on a level the tree reads none on, and leaves any other text as it is', () => {
  const root = parseBody('# A title\n\nA paragraph\n\nTwo lines\n# of which one begins so');
  assert.deepEqual(root.children.map((node) => node.kind), ['paragraph', 'paragraph', 'paragraph']);
  const [title] = root.children;
  setLevel(title, 2);
  assert.equal(root.children[0], title, 'the same node');
  assert.deepEqual([title.kind, title.level, title.text], ['heading', 2, 'A title']);
  setLevel(root.children[1], 2);
  setLevel(root.children[2], 2);
  assert.equal(writeBody(root), '## A title\n\nA paragraph\n\nTwo lines\n# of which one begins so');
  assert.deepEqual(writtenHeading('###### Deep'), { level: 6, text: 'Deep' });
  assert.equal(writtenHeading('####### No heading'), null);
  assert.equal(writtenHeading('#No heading'), null);
});

test('puts a block among those a node holds, at a place counted from 1, at the start or at the end', () => {
  const root = parseBody(':::site-section\n\nOne\n\nTwo\n\n:::');
  const [section] = root.children;
  const block = (text) => ({ kind: 'paragraph', text });
  placeBlock(section, block('End'));
  placeBlock(section, block('Start'), 'start');
  placeBlock(section, block('Third'), 3);
  placeBlock(section, block('Last'), 'end');
  placeBlock(section, block('Far'), 40);
  assert.deepEqual(section.children.map((node) => node.text), ['Start', 'One', 'Third', 'Two', 'End', 'Last', 'Far']);
});


test('reads a directive\'s settings in every spelling the site\'s reader takes, as the reader reads them', () => {
  for (const braces of ['{.wide}', '{#top}', '{surface=\'loud\'}', '{surface=loud}', '{data-x="1"}', '{.wide.tall}', '{#top.wide}', '{.wide class="tall"}', '{tone="calm" tone="loud"}', '{open}', '{tone=""}', '{tone="q}r" .wide}', '{ tone = "calm" }', '{.wide surface=\'loud\' #top data-x=1}']) {
    for (const written of [`:::site-section${braces}\n\nWords.\n\n:::`, `::site-eyebrow[Words]${braces}`]) {
      const [read] = reader.tree(written).children;
      assert.deepEqual(parseBody(written).children[0].attrs, { ...read.attributes }, written);
    }
  }
  assert.deepEqual(parseBody('::site-eyebrow{tone="a&amp;b &quot;c&quot;"}').children[0].attrs, { tone: 'a&b "c"' }, 'with its character references read');
});

test('writes a setting back as it was written while it has the value it was read with, and in its own spelling once it has another', () => {
  const written = ':::site-section{.wide surface=\'loud\' #top data-x=1 open}\n\nWords.\n\n:::';
  const root = parseBody(written);
  const [section] = root.children;
  assert.equal(writeBody(root), written);
  setAttribute(section, 'surface', 'raised');
  assert.equal(writeBody(root), ':::site-section{.wide surface="raised" #top data-x=1 open}\n\nWords.\n\n:::', 'nothing else on the line is written anew');
  setAttribute(section, 'surface', 'loud');
  assert.equal(writeBody(root), written, 'as it was written, with that value again');
  setAttribute(section, 'class', undefined);
  setAttribute(section, 'data-x', undefined);
  setAttribute(section, 'open', undefined);
  assert.equal(writeBody(root), ':::site-section{surface=\'loud\' #top}\n\nWords.\n\n:::');
  setAttribute(section, 'id', undefined);
  setAttribute(section, 'surface', undefined);
  assert.equal(writeBody(root), ':::site-section\n\nWords.\n\n:::');
  // One written more than once is written once, as it is written last, and every class in the tree's spelling.
  assert.equal(writeBody(parseBody('::site-eyebrow[Words]{.wide.tall tone="calm" tone=\'loud\'}')), '::site-eyebrow[Words]{class="wide tall" tone=\'loud\'}');
});

test('writes back what the site\'s reader reads the same, whatever is written between a directive\'s braces', () => {
  for (const braces of ['{open open}', '{tone="calm" tone}', '{tone="calm" tone=""}', '{path=C:\\dir\\ }', '{path=C:\\dir\\ .wide}', '{.wide.tall #top}', '{ tone = "calm" }']) {
    const written = `::site-eyebrow[Words]${braces}`;
    const again = writeBody(parseBody(written));
    assert.deepEqual({ ...reader.tree(again).children[0].attributes }, { ...reader.tree(written).children[0].attributes }, `${written} written as ${again}`);
    assert.equal(reader.tree(again).children[0].type, 'leafDirective', again);
  }
});
