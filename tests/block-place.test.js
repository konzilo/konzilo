// The place a component says its slots render in (ADR 0068): Astro's static build of a small site
// whose components render their slots with an argument, `Astro.slots.render(name, [place])`, for
// a block's slot or the default one, and others with none. The core hands `place` as given, as the
// prop `place`, to each post list's presentation and each component that slot renders at its top,
// and passes nothing on by itself: what a component's own body renders is given only what that
// component says. A slot rendered with no argument, and a template's body, render as before, with
// no `place`, and the HTML a component reads from a block's slot is the block's alone. The core
// takes nothing out of what a component renders, so an element called `konzilo`, as the one the
// core writes each block's slot on, keeps its tags where a component or a body writes it. The site
// is built as the public site and as the live preview.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { astroConfig, astroEnvironment, nodeSync } from './lib/astro.js';
import { plainImage, sharp } from './lib/images.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const astro = join(core, 'node_modules/astro/bin/astro.mjs');
const integration = join(core, 'src/astro/index.js');

const containers = ['band', 'column', 'box', 'note', 'plain', 'peek', 'wrap'];
const site = {
  language: 'en_GB',
  images: { smallestWidth: 400, displayWidth: 1280 },
  components: Object.fromEntries(containers.map((name) => [`site-${name}`, { label: name, form: 'container', body: 'blocks' }])),
  types: {
    post: { label: 'Article', plural: 'Articles', collection: 'articles', address: '/{slug}/', elements: ['paragraph'], fields: {} },
    sheet: { label: 'Sheet', plural: 'Sheets', collection: 'sheets', address: '/sheets/{slug}/', elements: ['paragraph', 'image', 'post-list', ...containers.map((name) => `site-${name}`)], fields: {} },
  },
  presentations: { list: { label: 'List' } },
};

// The place a component or a presentation is given, on its root, where it is given one.
const given = "data-place={Astro.props.place === undefined ? undefined : JSON.stringify(Astro.props.place)}";

// A band, which renders each block of its body through its slot with the place 'band'; a column,
// which renders its default slot with a place that is an object; a box, which renders its default
// slot with the place 'box', whatever it is given; a note, which renders its default slot with
// `<slot />`; plain, which renders each block's slot with no argument, the first by `<slot name>`
// and the rest by Astro.slots.render(name); peek, which reads its first block's HTML; wrap, which
// writes an element called konzilo of its own; and a list's presentation, each post's title. Each
// shows on its root the place it is given.
const components = {
  'src/components/Band.astro': [
    '---',
    'const { content } = Astro.props;',
    "const names = content.children.flatMap((node, index) => (node.type === 'element' ? [`block-${index}`] : []));",
    'const blocks = [];',
    "for (const name of names) blocks.push(await Astro.slots.render(name, ['band']));",
    '---',
    `<div class="band" ${given}>{blocks.map((html) => <Fragment set:html={html} />)}</div>`,
    '',
  ].join('\n'),
  'src/components/Column.astro': [
    '---',
    "const html = await Astro.slots.render('default', [{ width: 'column' }]);",
    '---',
    `<div class="column" ${given}><Fragment set:html={html} /></div>`,
    '',
  ].join('\n'),
  'src/components/Box.astro': [
    '---',
    "const html = await Astro.slots.render('default', ['box']);",
    '---',
    `<section class="box" ${given}><Fragment set:html={html} /></section>`,
    '',
  ].join('\n'),
  'src/components/Note.astro': `<aside class="note" ${given}><slot /></aside>\n`,
  'src/components/Plain.astro': [
    '---',
    'const { content } = Astro.props;',
    "const [first, ...rest] = content.children.flatMap((node, index) => (node.type === 'element' ? [`block-${index}`] : []));",
    'const blocks = [];',
    'for (const name of rest) blocks.push(await Astro.slots.render(name));',
    '---',
    `<div class="plain" ${given}><slot name={first} />{blocks.map((html) => <Fragment set:html={html} />)}</div>`,
    '',
  ].join('\n'),
  'src/components/Peek.astro': [
    '---',
    "const html = (await Astro.slots.render('block-0')) ?? '';",
    "const placed = (await Astro.slots.render('block-0', [undefined])) ?? '';",
    '---',
    `<div class="peek" data-html={encodeURIComponent(html)} data-placed={encodeURIComponent(placed)} ${given}><Fragment set:html={html} /></div>`,
    '',
  ].join('\n'),
  'src/components/Wrap.astro': [
    '---',
    'const { content } = Astro.props;',
    "const names = content.children.flatMap((node, index) => (node.type === 'element' ? [`block-${index}`] : []));",
    '---',
    `<div class="wrap" ${given}><konzilo>own</konzilo>{names.map((name) => <slot name={name} />)}</div>`,
    '',
  ].join('\n'),
  'src/components/List.astro': `---\nconst { posts } = Astro.props;\n---\n<ul class="list" ${given}>{posts.map(({ entry }) => <li>{entry.data.title}</li>)}</ul>\n`,
};
const options = {
  directives: Object.fromEntries(containers.map((name) => [`site-${name}`, `./src/components/${name[0].toUpperCase()}${name.slice(1)}.astro`])),
  presentations: { list: './src/components/List.astro' },
};

const template = (collection) => [
  '---',
  "import { getCollection, render } from 'astro:content';",
  `import Body from ${JSON.stringify(join(core, 'src/astro/Body.astro'))};`,
  'export async function getStaticPaths() {',
  `  return (await getCollection(${JSON.stringify(collection)})).map((entry) => ({ params: { slug: entry.id }, props: { entry } }));`,
  '}',
  'const { entry } = Astro.props;',
  'const { Content } = await render(entry);',
  '---',
  '<html><head><title>{entry.data.title}</title></head><body><main><Body post={entry}><Content /></Body></main></body></html>',
  '',
].join('\n');

const post = (title, body) => `---\ntitle: ${JSON.stringify(title)}\n---\n\n${body}\n`;
const list = '::post-list{type="post" order="title" number="1" presentation="list"}';
const titles = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'];

// In each sheet, a list in the component's slot, a note and a box within it, each with a list of
// its own, an image, and a list below the component.
const sheet = (name) => post(name, [
  `::::site-${name}`,
  list,
  ':::site-note',
  list,
  ':::',
  ':::site-box',
  list,
  ':::',
  '![A barn](../media/barn.webp)',
  '::::',
  list,
].join('\n\n'));

const content = {
  ...Object.fromEntries(titles.map((title) => [`content/articles/${title.toLowerCase()}.md`, post(title, `${title[0]}.`)])),
  'content/sheets/band.md': sheet('band'),
  'content/sheets/column.md': sheet('column'),
  'content/sheets/plain.md': sheet('plain'),
  'content/sheets/note.md': sheet('note'),
  'content/sheets/peek.md': post('peek', [':::site-peek', 'First.', ':::'].join('\n\n')),
  'content/sheets/wrap.md': post('wrap', [':::site-wrap', 'In <konzilo>a</konzilo> box.', ':::', 'Out <konzilo>b</konzilo> box.'].join('\n\n')),
};

const repositories = [];
after(() => {
  for (const repository of repositories) rmSync(repository, { recursive: true, force: true });
});

// A site repository with the site's files, built; { status, output, main(path), page(path) },
// `main` the HTML of a page's main, its lines joined, and `page` that HTML as written.
async function build(env = {}) {
  const repository = mkdtempSync(join(tmpdir(), `konzilo-block-place-${process.pid}-`));
  repositories.push(repository);
  symlinkSync(join(core, 'node_modules'), join(repository, 'node_modules'));
  const write = (path, contents) => {
    mkdirSync(dirname(join(repository, path)), { recursive: true });
    writeFileSync(join(repository, path), contents);
  };
  write('astro.config.mjs', astroConfig(integration, options));
  write('src/content.config.mjs', `import { collections as konziloCollections } from ${JSON.stringify(integration)};\n\nexport const collections = konziloCollections();\n`);
  write('site-description.json', JSON.stringify(site));
  write('src/pages/sheets/[slug].astro', template('sheets'));
  write('src/pages/[slug].astro', template('articles'));
  write('content/media/barn.webp', await plainImage(sharp, { width: 900, height: 600, format: 'webp' }));
  for (const [path, contents] of Object.entries({ ...components, ...content })) write(path, contents);
  const built = nodeSync([astro, 'build'], { cwd: repository, encoding: 'utf8', env: { ...astroEnvironment, ...env } });
  const page = (path) => /<main>(.*)<\/main>/s.exec(readFileSync(join(repository, 'dist', path, 'index.html'), 'utf8'))?.[1];
  const main = (path) => page(path)?.replaceAll('\n', '');
  return { status: built.status, output: `${built.stdout}\n${built.stderr}`, main, page };
}

// A page's main but for what the image service and the lightbox write within it, which their own
// tests hold: each image by its alt text alone, and each dialog without what it shows.
const pinned = (html) => html.replace(/<img [^>]*?alt="([^"]*)"[^>]*>/g, '<img alt="$1">').replace(/(<dialog [^>]*>).*?<\/dialog>/g, '$1…</dialog>');
const barn = (mark = '') => `<figure${mark}><button class="kz-lightbox-open" type="button" commandfor="konzilo-modal-1" command="show-modal" data-konzilo-at="0" aria-label="Show larger: A barn"><img alt="A barn"></button></figure><dialog class="kz-modal kz-lightbox" id="konzilo-modal-1" aria-label="Image">…</dialog>`;
// A list of one post, given `place` as its root shows it, if any.
const shown = (title, place, mark = '') => `<ul${mark} class="list"${place === undefined ? '' : ` data-place="${place}"`}><li>${title}</li></ul>`;

let published;
let previewed;
before(async () => {
  [published, previewed] = [await build(), await build({ KONZILO_PREVIEW: '1' })];
}, { timeout: 600_000 });

// What each sheet's main holds: the component, `root`, around a list given `place`, a note given
// `place` around a list given none, a box given `place` around a list given 'box', and an image,
// then a list given no place below the component.
const expected = (root, place, mark = () => '') => [
  root,
  shown('Alpha', place, mark('0.0')),
  `<aside${mark('0.1')} class="note"${place === undefined ? '' : ` data-place="${place}"`}>`,
  shown('Bravo', undefined, mark('0.1.0')),
  `</aside><section${mark('0.2')} class="box"${place === undefined ? '' : ` data-place="${place}"`}>`,
  shown('Charlie', '&quot;box&quot;', mark('0.2.0')),
  '</section>',
  barn(mark('0.3')),
  root.replace(/^<(\w+).*$/, '</$1>'),
  shown('Delta', undefined, mark('1')),
].join('');

describe('a component that renders a slot with a place', () => {
  test('has a post list in a block\'s slot rendered by a presentation given that place, and each component there given it too', () => {
    assert.equal(published.status, 0, published.output);
    assert.equal(pinned(published.main('sheets/band')), expected('<div class="band">', '&quot;band&quot;'));
  });

  test('has a post list in its default slot rendered by a presentation given that place, as given, and each component there given it too', () => {
    assert.equal(published.status, 0, published.output);
    assert.equal(pinned(published.main('sheets/column')), expected('<div class="column">', '{&quot;width&quot;:&quot;column&quot;}'));
  });

  test('in the live preview, keeps the mark of each block, once', () => {
    assert.equal(previewed.status, 0, previewed.output);
    const mark = (block) => ` data-konzilo-block="${block}"`;
    assert.equal(pinned(previewed.main('sheets/band')), expected(`<div${mark('0')} class="band">`, '&quot;band&quot;', mark));
    assert.equal(pinned(previewed.main('sheets/column')), expected(`<div${mark('0')} class="column">`, '{&quot;width&quot;:&quot;column&quot;}', mark));
  });
});

describe('a component that renders a slot with no argument', () => {
  test('renders as before, with no place for what its slots render, whether by <slot />, <slot name> or Astro.slots.render(name)', () => {
    assert.equal(published.status, 0, published.output);
    assert.equal(pinned(published.main('sheets/note')), expected('<aside class="note">', undefined));
    assert.equal(pinned(published.main('sheets/plain')), expected('<div class="plain">', undefined));
  });

  test('renders as before in the live preview', () => {
    assert.equal(previewed.status, 0, previewed.output);
    const mark = (block) => ` data-konzilo-block="${block}"`;
    assert.equal(pinned(previewed.main('sheets/note')), expected(`<aside${mark('0')} class="note">`, undefined, mark));
    assert.equal(pinned(previewed.main('sheets/plain')), expected(`<div${mark('0')} class="plain">`, undefined, mark));
  });
});

describe('a component that reads a block\'s HTML', () => {
  // Peek shows on its root the HTML Astro.slots.render() gives it for its block, with no argument
  // and with [undefined], each URI-encoded, so that nothing the core does to what it renders can
  // change it there, and places the first.
  const peek = (mark = () => '') => {
    const block = `<p${mark('0.0')}>First.</p>`;
    return `<div${mark('0')} class="peek" data-html="${encodeURIComponent(block)}" data-placed="${encodeURIComponent(block)}">${block}</div>\n`;
  };

  test('is given it as the block renders it, with no element of the core\'s around it, whether it renders the slot with no argument or with [undefined]', () => {
    assert.equal(published.status, 0, published.output);
    assert.equal(published.page('sheets/peek'), peek());
  });

  test('is given it so in the live preview, with the block\'s mark', () => {
    assert.equal(previewed.status, 0, previewed.output);
    const mark = (block) => ` data-konzilo-block="${block}"`;
    assert.equal(previewed.page('sheets/peek'), peek(mark));
  });
});

describe('an element called konzilo', () => {
  // Wrap writes one of its own around its blocks' slots, and the body holds one inside it and one
  // below it.
  const wrap = (mark = () => '') => `<div${mark('0')} class="wrap"><konzilo>own</konzilo><p${mark('0.0')}>In <konzilo>a</konzilo> box.</p></div>\n<p${mark('1')}>Out <konzilo>b</konzilo> box.</p>\n`;

  test('keeps its tags, a component\'s own and a body\'s, inside a container and out', () => {
    assert.equal(published.status, 0, published.output);
    assert.equal(published.page('sheets/wrap'), wrap());
  });

  test('keeps its tags in the live preview', () => {
    assert.equal(previewed.status, 0, previewed.output);
    const mark = (block) => ` data-konzilo-block="${block}"`;
    assert.equal(previewed.page('sheets/wrap'), wrap(mark));
  });
});
