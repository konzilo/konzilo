// The styles of the components and of the page's frame (src/design/css/): what they read, how they are written, and that
// what is drawn and what is styled are the same names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { generate, lexer, parse, walk } from 'css-tree';
import { designCss, siteDesign } from '../src/design/index.js';
import { KONZILO_COMPONENTS } from '../src/format/konzilo-components.js';

const FOLDER = new URL('../src/design/css/', import.meta.url);
const read = (file) => readFileSync(new URL(file, FOLDER), 'utf8');
const files = readdirSync(FOLDER).filter((name) => name.endsWith('.css'));
const ENTRIES = ['index.css', 'body-styles.css'];
const OURS = files.filter((name) => !ENTRIES.includes(name) && name !== 'surfaces.css');
const uncommented = (css) => css.replace(/\/\*[^]*?\*\//g, '');
const properties = (css) => new Set([...uncommented(css).matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name));
// What a design's stylesheet and what is made of it write, which every component may read.
const design = siteDesign(new URL('../', import.meta.url));
const quiet = { ...design, settings: { ...design.settings, frame: { ...design.settings.frame, color: 'border' } } };
const ROLES = new Set([design, quiet].flatMap((one) => [...properties(designCss(one))]).concat([...properties(read('surfaces.css'))]));

// A width or a height, or a side, an inset, a margin, a padding or a border of one, or a corner's radius.
const PHYSICAL = /^(?:(?:min-|max-)?(?:width|height)|left|right|top|bottom|(?:margin|padding|inset)-(?:left|right|top|bottom)|border-(?:left|right|top|bottom)(?:-(?:width|style|color))?|border-(?:top|bottom)-(?:left|right)-radius)$/;
const COLOUR_FUNCTIONS = /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)$/i;
// A colour a style gives itself: a table's shade where it scrolls, the text at a fifth of its strength, and the dark
// behind an enlarged picture, which is the same in every design.
const OWN = { 'table.css': ['color-mix(in srgb,var(--kz-text) 20%,transparent)'], 'core.css': ['rgb(0 0 0/0.9)', '#fff', '#222'] };

test('every value a style reads is the design\'s, or its own', () => {
  const shared = new Set(OURS.flatMap((name) => [...properties(read(name))]));
  // One read with a value in its stead may be left unwritten, as the room for what a site has float over its footer.
  for (const name of OURS) for (const [, role] of uncommented(read(name)).matchAll(/var\(\s*(--[\w-]+)\s*\)/g)) {
    assert.ok(ROLES.has(role) || shared.has(role) || /^--astro-code-/.test(role), `${name} reads ${role}, which nothing writes`);
  }
});

test('the styles are logical, so that a page from right to left mirrors them, and take their colours from the design', () => {
  for (const name of OURS) walk(parse(read(name), { parseCustomProperty: true }), { visit: 'Declaration', enter(declaration) {
    const at = `${name}: ${declaration.property}`;
    assert.ok(!PHYSICAL.test(declaration.property), at);
    walk(declaration.value, (node) => {
      if (node.type === 'Hash' || (node.type === 'Function' && COLOUR_FUNCTIONS.test(node.name))) assert.ok((OWN[name] ?? []).includes(generate(node)), `${at}: ${generate(node)}`);
      if (node.type === 'Identifier' && !['currentcolor', 'transparent'].includes(node.name.toLowerCase())) assert.ok(!lexer.matchType('color', node).matched, `${at}: the colour ${node.name}`);
    });
  } });
});

test('every class, property, layer and keyframe begins with kz-, and every data attribute with data-konzilo-', () => {
  // The styles of what the core writes in a body name what those who wrote it do, the classes of the formulas and
  // the lists and the colours of the code.
  for (const name of files) {
    const css = uncommented(read(name));
    for (const [, one] of css.replace(/url\([^)]*\)|"[^"]*"|@layer[^{;]*/g, '').matchAll(/\.(-?[a-zA-Z_][\w-]*)/g)) assert.ok(name === 'core.css' ? !/^(?:kn|konzilo)-/.test(one) : one.startsWith('kz-'), `${name}: .${one}`);
    for (const one of properties(css)) assert.match(one, name === 'core.css' ? /^--(?:kz|astro-code)-/ : /^--kz-/, name);
    for (const [, names] of css.matchAll(/@(?:layer|keyframes)\s+([\w\s,-]+)[;{]/g)) for (const one of names.split(',')) assert.match(one.trim(), /^kz-/, name);
    for (const [, one] of css.matchAll(/\[(data-[\w-]+)/g)) assert.ok(one.startsWith('data-konzilo-') || WRITTEN_BY_THE_CORE.includes(one), `${name}: ${one}`);
  }
});

// A table's cell says its column's alignment so, and the notes of a text their list.
const WRITTEN_BY_THE_CORE = ['data-align', 'data-footnotes'];

test('each style stands in a layer: the reset first, and what the core writes in a body last', () => {
  assert.match(read('index.css'), /@layer kz-core, kz-base, kz-components, kz-konzilo;/);
  const layer = { 'base.css': 'kz-base', 'core.css': 'kz-konzilo' };
  for (const name of OURS) assert.match(read(name), new RegExp(`@layer ${layer[name] ?? 'kz-components'}\\s*\\{`), name);
  const imported = (entry) => [...read(entry).matchAll(/@import "\.\/([\w-]+\.css)";/g)].map(([, name]) => name);
  assert.deepEqual(imported('index.css').sort(), [...OURS].sort(), 'a page has them all');
  assert.equal(imported('index.css').at(-1), 'core.css');
  assert.deepEqual(imported('body-styles.css'), ['base.css', 'body-text.css', 'table.css', 'article-text.css', 'core.css'], 'and the body field what a text takes');
});

// What draws them, without what is said in a comment.
const code = ['design/render', 'design/directives', 'design/frame', 'astro/directives', 'astro/presentations', 'astro/page-parts', 'astro/components']
  .flatMap((folder) => readdirSync(new URL(`../src/${folder}/`, import.meta.url)).filter((name) => /\.(?:js|astro)$/.test(name)).map((name) => [`${folder}/${name}`, readFileSync(new URL(`../src/${folder}/${name}`, import.meta.url), 'utf8').replace(/\/\*[^]*?\*\/|^\s*\/\/.*$|^(?:import|export)\b.*\bfrom '.*$/gm, '')]));

test('nothing drawn has autofocus, which a browser refuses in a frame from another origin, as the preview is', () => {
  for (const [name, source] of code) assert.doesNotMatch(source, /autofocus/i, name);
});

test('nothing drawn is named in any other way', () => {
  // What begins with konzilo- is an id or a key in the page's script, and never a class.
  const keys = new Set(code.flatMap(([, source]) => [...source.matchAll(/(?<![\w-])konzilo-[\w-]+/g)].map(([one]) => one)));
  assert.deepEqual([...keys].sort(), ['konzilo-header', 'konzilo-page', 'konzilo-table-runs']);
  for (const [name, source] of code) assert.doesNotMatch(source, /\bkn-|\bkn[A-Z]/, name);
});

test('two bands on one Surface stand one band\'s space apart, whichever Surface it is', () => {
  // A selector cannot say "the same Surface", so band.css writes the kinds out, one of each in every list.
  const source = read('band.css');
  const kinds = ['', ...KONZILO_COMPONENTS.section.attributes.surface.values.filter((kind) => kind !== 'page')].sort();
  const lists = source.split('\n').reduce((found, line, at, all) => {
    const named = [...line.matchAll(/\.kz-(?:band|hero)(?:\[data-konzilo-surface="([\w-]+)"\]|:not\(\[data-konzilo-surface\]\))/g)];
    if (!named.length) return found;
    if (!all[at - 1]?.match(/data-konzilo-surface/)) found.push([]);
    found.at(-1).push(named.map(([, kind]) => kind ?? ''));
    return found;
  }, []);
  assert.equal(lists.length, 6);
  for (const list of lists) {
    for (const line of list) assert.equal(new Set(line).size, 1, line.join(' + '));
    for (const kind of kinds) assert.ok(list.some(([one]) => one === kind), kind || 'none');
  }
});

test('a heading with a visual type of its own is left alone by the text round it', () => {
  for (const level of [1, 2, 3, 4, 5, 6]) assert.ok(read('body-text.css').includes(`.kz-body-text h${level}:not([data-konzilo-type])`), `h${level}`);
});

// What each rule of a stylesheet that `wanted(selector, atrule)` picks declares, by property, each with its values.
function declarations(css, wanted) {
  const found = new Map();
  walk(parse(css), { visit: 'Rule', enter(rule) {
    const within = this.atrule && this.atrule.name !== 'layer' ? `@${this.atrule.name} ${generate(this.atrule.prelude)}` : '';
    if (!rule.prelude.children.toArray().some((one) => wanted(generate(one), within))) return;
    rule.block.children.forEach((one) => { if (one.type === 'Declaration') found.set(one.property, [...(found.get(one.property) ?? []), generate(one.value).trim()]); });
  } });
  return found;
}

test('in print, what stood on a picture behind its text takes back all that its Surface gives it', () => {
  // There the picture stands above the text, on the page, so a band, a card and a header over a band's picture have the
  // colours of what they stand on.
  const given = declarations(`${designCss(quiet)}\n${read('surfaces.css')}`, (selector, within) => !within && ['[data-konzilo-surface]', '[data-konzilo-surface=picture-dark]', '[data-konzilo-surface="picture-dark"]'].includes(selector));
  assert.ok(given.has('--kz-scrim') && given.has('--kz-text') && given.has('--kz-shadow-box'));
  // A mask shapes a scrim the rule clears.
  const masks = [...given.keys()].filter((name) => name.startsWith('--kz-scrim-'));
  for (const [file, selector] of [
    ['band.css', '.kz-band:has(>.kz-band-picture)'],
    ['cards.css', '.kz-cards[data-konzilo-picture="behind"] .kz-card:has(>.kz-card-picture)'],
    ['header.css', '.kz-page:has(>.kz-page-main>.kz-band:first-child>.kz-band-picture)>.kz-header[data-konzilo-start="under"]'],
  ]) {
    const taken = declarations(read(file), (one, within) => one === selector && (!within || within === '@media print'));
    for (const [property, values] of given) {
      if (masks.includes(property) || (file === 'header.css' && ['--kz-scrim', 'background-image'].includes(property))) continue;
      // One that only reads what the rule takes back follows it.
      if (values.every((value) => /^var\(--kz-[\w-]+\)$/.test(value) && taken.has(value.slice(4, -1)))) continue;
      assert.deepEqual(taken.get(property), [property === '--kz-scrim' ? 'transparent' : property === 'background-image' ? 'none' : 'inherit'], `${file}: ${property}`);
    }
  }
});
