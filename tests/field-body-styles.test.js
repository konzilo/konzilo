// The site's body styles in the Crepe field (ADR 0030, The look): the class a site's templates
// wrap a body in, which the integration takes as `bodyClass`, and the build of `body.css` that
// konzilo-cms writes beside the editor's generated configuration, self-contained and confined to
// the field's text, which the field loads as it opens.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';

import konzilo from '../src/astro/index.js';
import { DEFAULT_DESIGN } from '../src/design/whole.js';
import { siteAstroConfig } from '../src/astro/site-config.js';
import { fieldBodyStyles as builtIn, fieldStyles } from '../src/field-body-styles.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const integration = join(core, 'src/astro/index.js');

describe('the integration\'s option bodyClass', () => {
  test('is the class a site\'s templates wrap a body in, kept with its body styles', () => {
    assert.deepEqual(konzilo({ bodyStyles: ['./src/styles/body.css'], bodyClass: 'body-text' }).drawn(core).bodyClasses, ['kz-body-text', 'body-text']);
    assert.deepEqual(konzilo({ bodyStyles: ['./src/styles/body.css'] }).drawn(core).bodyClasses, ['kz-body-text']);
    assert.deepEqual(konzilo().drawn(core).bodyClasses, ['kz-body-text'], 'the design\'s own class, which every body has');
  });

  test('fails at once, naming the option, where it is no class name or has no body styles to go with', () => {
    for (const bodyClass of ['', 'two classes', '.body-text', '1st', 7]) {
      assert.throws(() => konzilo({ bodyStyles: ['./src/styles/body.css'], bodyClass }), /bodyClass/, String(bodyClass));
    }
    assert.throws(() => konzilo({ bodyClass: 'body-text' }), /bodyClass.*bodyStyles/);
  });
});

// The stylesheet as the field takes it, without the rule that comes first in every one, which
// takes the editor's own text styles off the text.
// Spaces and line breaks are left out of what is compared, since they are the stylesheet's own.
const flat = (text) => text.replace(/\s+/g, ' ').trim();
const confined = (css, options = {}) => flat(fieldStyles(css, { postcss, ...options }).split('\n').slice(1).join('\n'));
const same = (seen, wanted) => assert.equal(seen, flat(wanted));
// The field's text, where a selector's first compound matches, and what of it is no control and
// no table's caption, which the element it styles is; a table's caption, which the site's rules
// for a caption style alone.
const WITHIN = ':is(.kz-site-body, .kz-site-body *)';
const NO_CONTROL = ':not([contenteditable=false], [contenteditable=false] *, [data-konzilo-table-caption])';
const CAPTION = '[data-konzilo-table-caption]';
const CAPTION_NO_CONTROL = ':not([contenteditable=false], [contenteditable=false] *)';
// A selector's lift above the editor's own styles, by IDs no element has.
const lift = (ids) => `:not(${'#konzilo-lift'.repeat(ids)})`;
// A selector of one compound, as the field takes it, lifted by `ids`.
const alone = (compound, ids, after = '') => `${compound}${WITHIN}${lift(ids)}${NO_CONTROL}${after}`;

describe('the site\'s body styles as the field takes them', () => {
  test('first take the editor\'s own text styles off the field\'s text, but for its controls', () => {
    const [first] = fieldStyles('p { color: red; }', { postcss }).split('\n');
    assert.equal(first, '.kz-site-body :is(p, h1, h2, h3, h4, h5, h6, blockquote, pre, code, a, hr, strong, em, del, s, sub, sup, cite):not([contenteditable=false], [contenteditable=false] *, [data-konzilo-table-caption]):not([data-type], .ProseMirror-selectednode):not(#konzilo-lift) { all: revert; }');
  });

  test('style a table\'s caption by the site\'s rules for a caption, and by no other, and leave the field\'s own caption style where the site has none', () => {
    same(confined('.body-text caption, .body-text table > caption a { color: grey; }'), `.body-text${WITHIN}${lift(2)} ${CAPTION}${CAPTION_NO_CONTROL}, .body-text${WITHIN}${lift(2)} ${CAPTION} a${NO_CONTROL} { color: grey; }`);
    same(confined('.body-text .kz-table > table > caption { color: grey; }'), `.body-text${WITHIN}${lift(2)} ${CAPTION}${CAPTION_NO_CONTROL} { color: grey; }`);
    same(confined('caption::before, table.wide caption { content: "x"; }'), `${CAPTION}${WITHIN}${lift(2)}${CAPTION_NO_CONTROL}::before { content: "x"; }`);
    same(confined('.body-text p { margin: 0; }'), `.body-text${WITHIN}${lift(2)} p${NO_CONTROL} { margin: 0; }`);
    // A caption the site styles starts from the browser's look for one, as any text element the
    // field reverts does; one the site leaves alone keeps the field's own caption style.
    const [styled] = fieldStyles('.body-text caption { color: grey; }', { postcss }).split('\n');
    assert.match(styled, / \.kz-site-body \[data-konzilo-table-caption\]:not\(#konzilo-lift\) \{ all: revert; margin: 0; \}$/);
    const [unstyled] = fieldStyles('.body-text p { color: grey; } .body-text figcaption { color: grey; }', { postcss }).split('\n');
    assert.doesNotMatch(unstyled, /\[data-konzilo-table-caption\]:not\(#konzilo-lift\) \{ all: revert; margin: 0; \}/);
  });

  test('style a table\'s note by the site\'s rules for a table\'s figcaption, and by those for every figcaption, as the page does', () => {
    const NOTE = 'figcaption[data-konzilo-table-note]';
    same(confined('.body-text .kz-table-figure > figcaption, figure.kz-table-figure figcaption a { color: grey; }'), `.body-text${WITHIN}${lift(2)} ${NOTE}${NO_CONTROL}, ${NOTE}${WITHIN}${lift(2)} a${NO_CONTROL} { color: grey; }`);
    same(confined('.kz-table-figure > figcaption::before { content: "x"; }'), `${NOTE}${WITHIN}${lift(2)}${NO_CONTROL}::before { content: "x"; }`);
    // A figure named by more than the core's class is one the field cannot tell.
    same(confined('.kz-table-figure.wide > figcaption, p { color: grey; }'), `${alone('p', 2)} { color: grey; }`);
    // A rule for every figcaption reaches the note as it is, a figcaption in the field too.
    same(confined('.body-text figcaption { color: grey; }'), `.body-text${WITHIN}${lift(2)} figcaption${NO_CONTROL} { color: grey; }`);
    // A rule for the figcaption of every figure reaches the note too, as it does the note on the
    // page, though the field's note stands in no figure; and still reaches every other figure's.
    same(confined('.body-text figure > figcaption { color: grey; }'), `.body-text${WITHIN}${lift(2)} figure > figcaption${NO_CONTROL}, .body-text${WITHIN}${lift(2)} ${NOTE}${NO_CONTROL} { color: grey; }`);
    same(confined('figure figcaption a { color: grey; }'), `figure${WITHIN}${lift(2)} figcaption a${NO_CONTROL}, ${NOTE}${WITHIN}${lift(2)} a${NO_CONTROL} { color: grey; }`);
    // A note the site styles, as a table's figcaption or as any, starts from the browser's look
    // for one; one it leaves alone keeps the field's own note style.
    for (const css of ['.kz-table-figure > figcaption { color: grey; }', '.body-text figcaption { color: grey; }', '.body-text figure > figcaption { color: grey; }']) {
      const [styled] = fieldStyles(css, { postcss }).split('\n');
      assert.match(styled, / \.kz-site-body \[data-konzilo-table-note\]:not\(#konzilo-lift\) \{ all: revert; margin: 0; \}$/, css);
    }
    // A rule for the figcaption of a figure named by more, which the note in the field is not in,
    // leaves it the field's own note style.
    for (const css of ['.body-text p { color: grey; } figcaption::before { content: "x"; }', 'figure.gallery > figcaption { color: grey; }']) {
      const [unstyled] = fieldStyles(css, { postcss }).split('\n');
      assert.doesNotMatch(unstyled, /all: revert; margin: 0/, css);
    }
  });

  test('reach the field\'s text alone, never one of its controls, above the editor\'s own styles', () => {
    same(confined('h2 { font-size: 2rem; }'), 'h2:is(.kz-site-body, .kz-site-body *):not(#konzilo-lift#konzilo-lift):not([contenteditable=false], [contenteditable=false] *, [data-konzilo-table-caption]) { font-size: 2rem; }');
    same(confined('.body-text > * + *, a:hover { margin: 0; }'), `.body-text${WITHIN}${lift(2)} > * + *${NO_CONTROL}, ${alone('a:hover', 2)} { margin: 0; }`);
    same(confined('.body-text pre { font-family: monospace; }'), `.body-text${WITHIN}${lift(2)} pre${NO_CONTROL} { font-family: monospace; }`);
  });

  test('take the page\'s root and body for the field\'s text, and drop what holds only on another page', () => {
    same(confined(':root { --ink: #111; }'), `.kz-site-body${lift(2)} { --ink: #111; }`);
    same(confined('html body .body-text p, body > p { color: var(--ink); }'), `.body-text${WITHIN}${lift(2)} p${NO_CONTROL}, ${alone('p', 2)} { color: var(--ink); }`);
    same(confined(':root:not(.dark) { --ink: #111; }'), `.kz-site-body:not(.dark)${lift(2)} { --ink: #111; }`);
    same(confined('html.dark p, p { color: white; }'), `${alone('p', 2)} { color: white; }`);
    same(confined('html.dark p { color: white; }'), '');
  });

  test('keep a pseudo-element last', () => {
    same(confined('p::first-line, a:before, ::selection { color: red; }'), `${alone('p', 2, '::first-line')}, ${alone('a', 2, ':before')}, ${alone('', 2, '::selection')} { color: red; }`);
  });

  test('keep the order of the site\'s cascade layers, each above the one before it, with the unlayered above them all', () => {
    const css = '@layer base, components;\n@layer components { p { color: green; } }\n@layer base { p { color: red; } }\np { color: blue; }';
    same(confined(css), [`${alone('p', 3)} { color: green; }`, `${alone('p', 2)} { color: red; }`, `${alone('p', 4)} { color: blue; }`].join('\n'));
    const nested = '@layer a { @layer b { p { x: 1; } } p { x: 2; } }\n@media (min-width: 1px) { @layer a.b { em { x: 3; } } }';
    same(confined(nested), `${alone('p', 2)} { x: 1; } ${alone('p', 3)} { x: 2; }\n@media (min-width: 1px) { ${alone('em', 2)} { x: 3; } }`);
  });

  test('lift a layer by more than the IDs the site\'s own selectors hold, so that each still outranks the one below it', () => {
    const css = '@layer low { #notes p { x: 1; } }\np { x: 2; }';
    same(confined(css), `#notes${WITHIN}${lift(3)} p${NO_CONTROL} { x: 1; }\n${alone('p', 5)} { x: 2; }`);
  });

  test('leave a nested rule, a font and a keyframe as they are, under a rule they stand in', () => {
    const css = '.body-text { a { color: red; } }\n@font-face { font-family: X; src: url(data:font/woff2;base64,AA) format("woff2"); }\n@keyframes in { from { opacity: 0; } }';
    same(confined(css), `${alone('.body-text', 2)} { a { color: red; } }\n@font-face { font-family: X; src: url(data:font/woff2;base64,AA) format("woff2"); }\n@keyframes in { from { opacity: 0; } }`);
  });

  test('hold every file they name, and nothing on another host', () => {
    const files = { '/images/dot.png': Buffer.from('a dot') };
    const publicFile = (address) => files[address] ?? null;
    const css = "@import url('https://fonts.example.com/css2?family=Elsewhere');\nblockquote { background-image: url(/images/dot.png); color: red; }\nhr { background: url(https://images.example.com/rule.png); height: 1px; }\nem { background: url('/images/gone.png'); }";
    same(confined(css, { publicFile }), `${alone('blockquote', 2)} { background-image: url("data:image/png;base64,${files['/images/dot.png'].toString('base64')}"); color: red; }\n${alone('hr', 2)} { height: 1px; }\n${alone('em', 2)} { }`);
  });

  test('hold a file however its address is written, as a browser reads it', () => {
    const files = { 'picture.svg': Buffer.from('<svg/>') };
    const held = `data:image/svg+xml;base64,${files['picture.svg'].toString('base64')}`;
    const css = 'blockquote { background: url("pict\\75 re.svg"); }\nhr { background: image-set("picture.svg" 1x); content: "url(gone.svg)"; }';
    same(confined(css, { publicFile: (address) => files[address] ?? null }), `${alone('blockquote', 2)} { background: url("${held}"); }\n${alone('hr', 2)} { background: image-set("${held}" 1x); content: "url(gone.svg)"; }`);
  });
});

// A site's own stylesheet, which imports a file of its own and a package's stylesheet, and names
// a font of its own, larger than Vite inlines by itself, an image in its public folder, and two
// addresses on other hosts; and the site's own PostCSS setup, which marks what it processes.
const font = Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(6000, 7)]);
const image = Buffer.from('89504e470d0a1a0a', 'hex');
const STYLES = {
  'src/styles/body.css': [
    "@import './tokens.css';",
    "@import 'konzilo-test-styles/typography.css';",
    "@import url('https://fonts.example.com/css2?family=Elsewhere');",
    "@font-face { font-family: 'Test Serif'; src: url('../fonts/test-serif.woff2') format('woff2'); }",
    '@layer base { .body-text p { font-family: "Test Serif", serif; color: var(--ink); } }',
    'hr { background: url(https://images.example.com/rule.png); }',
    '',
  ].join('\n'),
  'src/styles/tokens.css': ':root { --ink: #1a1a2e; }\nblockquote { background-image: url(/images/dot.png); }\n',
  'src/fonts/test-serif.woff2': font,
  'public/images/dot.png': image,
  'packages/konzilo-test-styles/package.json': JSON.stringify({ name: 'konzilo-test-styles', version: '1.0.0', exports: { './typography.css': './typography.css' } }),
  'packages/konzilo-test-styles/typography.css': '.body-text blockquote { border-inline-start: 4px solid red; }\n',
  'postcss.config.mjs': "export default { plugins: [{ postcssPlugin: 'mark', Once(root, { Rule }) { root.append(new Rule({ selector: '.processed-by-postcss', nodes: [] }).append({ prop: 'content', value: '\"yes\"' })); } }] };\n",
};

// A site's folder with Astro and Konzilo installed and the package of styles above, whose Astro
// configuration is `config`, Konzilo's integration in it as `konzilo`.
function siteWith(config, files = STYLES) {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-field-styles-${process.pid}-`));
  mkdirSync(join(folder, 'node_modules'));
  for (const name of readdirSync(join(core, 'node_modules'))) symlinkSync(join(core, 'node_modules', name), join(folder, 'node_modules', name));
  for (const [path, contents] of Object.entries({ ...files, 'astro.config.mjs': `import konzilo from ${JSON.stringify(integration)};\n${config}` })) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), contents);
  }
  if (files['packages/konzilo-test-styles/package.json']) symlinkSync(join(folder, 'packages/konzilo-test-styles'), join(folder, 'node_modules/konzilo-test-styles'));
  return folder;
}

// The body styles of the site in `folder`, as konzilo-cms builds them, from its Astro configuration
// loaded once; what cannot be loaded or built is told to `warn(message)`.
const fieldBodyStyles = async (folder, warn) => builtIn(folder, await siteAstroConfig(folder, warn), warn);

describe('the build of a site\'s body styles for the field', () => {
  let folder;
  let built;
  const warned = [];

  before(async () => {
    folder = siteWith("export default { integrations: [konzilo({ bodyStyles: ['./src/styles/body.css'], bodyClass: 'body-text' })] };\n");
    built = await fieldBodyStyles(folder, (message) => warned.push(message));
  });

  after(() => rmSync(folder, { recursive: true, force: true }));

  test('is one stylesheet, with the site\'s imports, packages and PostCSS, and the class its templates wrap a body in', () => {
    assert.deepEqual(warned, []);
    assert.equal(built.bodyClass, 'kz-body-text body-text');
    assert.match(built.css, /\.kz-site-body:not\(#konzilo-lift[^)]*\)\s*\{\s*--ink:\s*#1a1a2e/);
    assert.match(built.css, /\.body-text:is\(\.kz-site-body[^{]* blockquote:not\(\[contenteditable=false\][^{]*\{\s*border-inline-start:\s*4px solid red/);
    assert.match(built.css, /\.body-text:is\(\.kz-site-body[^{]* p:not\(\[contenteditable=false\][^{]*\{[^}]*font-family:\s*"?Test Serif/);
    assert.match(built.css, /\.processed-by-postcss/);
    assert.doesNotMatch(built.css, /@layer|@import/);
  });

  test('holds the site\'s font and its public folder\'s image, and nothing on another host', () => {
    assert.ok(built.css.includes(`data:font/woff2;base64,${font.toString('base64')}`));
    assert.ok(built.css.includes(`data:image/png;base64,${image.toString('base64')}`));
    assert.doesNotMatch(built.css, /example\.com/);
  });

  test('keeps light-dark(), as the page does, for the editor\'s browser, whatever older one the site builds its pages for', async () => {
    const files = { 'src/styles/body.css': '.body-text blockquote { border-inline-start: 2px solid light-dark(#1a1a2e, #e0e0f0); }\n' };
    const config = (vite) => `export default { ${vite}integrations: [konzilo({ bodyStyles: ['./src/styles/body.css'], bodyClass: 'body-text' })] };\n`;
    const plain = siteWith(config(''), files);
    const older = siteWith(config("vite: { build: { target: 'chrome100', cssTarget: 'chrome100' } }, "), files);
    try {
      for (const site of [plain, older]) {
        const { css } = await fieldBodyStyles(site, (message) => assert.fail(message));
        assert.match(css, /blockquote:not\(\[contenteditable=false\][^{]*\{\s*border-inline-start:\s*2px solid light-dark\(#1a1a2e,\s*#e0e0f0\)/);
      }
    } finally {
      for (const one of [plain, older]) rmSync(one, { recursive: true, force: true });
    }
  });

  test('is the design\'s for a site that names none of its own: each value as the design has it, its typefaces, and what draws a body\'s text of them', async () => {
    const plain = siteWith('export default { integrations: [konzilo()] };\n', {});
    try {
      const { css, bodyClass } = await fieldBodyStyles(plain, (message) => assert.fail(message));
      assert.equal(bodyClass, 'kz-body-text');
      for (const [name, value] of Object.entries(DEFAULT_DESIGN.values)) assert.ok(css.includes(`${name}: ${value};`), `${name}: ${value}`);
      const typeface = readFileSync(join(core, 'src/design/default/typefaces/MonaSans-VF.woff2')).toString('base64');
      assert.ok(css.includes(`src: url("data:font/woff2;base64,${typeface}") format("woff2")`));
      assert.match(css, /\.kz-body-text:is\(\.kz-site-body/);
      // An article's headings, a step smaller than a page's, on the text an article's field marks as one.
      const headings = (within) => ['h2', 'h3', 'h4'].map((name) => new RegExp(`${within}[^{}]* ${name}[^{}]*\\{[^}]*font-size: ?var\\(--kz-type-(heading-\\d)-size\\)`).exec(css)?.[1]);
      assert.deepEqual(headings('\\.kz-article-body\\.kz-body-text'), ['heading-3', 'heading-4', 'heading-5']);
      // `url(%23a)` is a drawing's own reference to a part of itself, inside a data address.
      assert.doesNotMatch(css, /url\((?!"?data:|%23)/, 'every file it names is held in it');
    } finally {
      rmSync(plain, { recursive: true, force: true });
    }
  });

  test('holds each picture the design\'s values lead to, however its address is written', async () => {
    const grain = '<svg xmlns="http://www.w3.org/2000/svg" />';
    const plain = siteWith('export default { integrations: [konzilo()] };\n', { 'content/design/images/grain.svg': grain });
    try {
      for (const written of ['url("images/grain.svg")', 'url("images/gr\\61in.svg")', 'image-set("images/grain.svg" 1x)']) {
        writeFileSync(join(plain, 'content/design/design.json'), JSON.stringify({ konzilo: DEFAULT_DESIGN.konzilo, values: { '--kz-page-fill-light': written } }));
        const { css } = await fieldBodyStyles(plain, (message) => assert.fail(message));
        const [, fill] = /--kz-page-fill-light: ([^;]*;[^;]*;)/.exec(css) ?? [];
        assert.ok(fill?.includes(`"data:image/svg+xml;base64,${Buffer.from(grain).toString('base64')}"`), `${written}: ${fill?.slice(0, 200)}`);
      }
    } finally {
      rmSync(plain, { recursive: true, force: true });
    }
  });

  test('is none for a site without Konzilo in its configuration, or whose configuration or styles cannot be read, which is said', async () => {
    const none = siteWith('export default {};\n', {});
    const broken = siteWith("throw new Error('no design');\n", {});
    const missing = siteWith("export default { integrations: [konzilo({ bodyStyles: ['./src/styles/nowhere.css'] })] };\n", {});
    const said = [];
    try {
      assert.equal(await fieldBodyStyles(none, (message) => said.push(message)), null);
      assert.equal(await fieldBodyStyles(broken, (message) => said.push(message)), null);
      assert.equal(await fieldBodyStyles(missing, (message) => said.push(message)), null);
      assert.equal(said.length, 2);
      assert.match(said[0], /could not read the site's Astro configuration from astro\.config\.mjs: no design/);
      assert.match(said[1], /could not build the site's body styles for the editor from astro\.config\.mjs: [\s\S]*nowhere\.css/);
    } finally {
      for (const one of [none, broken, missing]) rmSync(one, { recursive: true, force: true });
    }
  });
});

// konzilo-cms on a site's folder, writing the editor's configuration into `out`.
function writeConfiguration(site, out) {
  copyFileSync(join(core, 'site-template/files/site-description.json'), join(site, 'site-description.json'));
  return spawnSync(process.execPath, [join(core, 'bin/konzilo-cms.js'), site, join(out, 'config.json')], {
    encoding: 'utf8',
    env: { ...process.env, KONZILO_FORGEJO_ORIGIN: 'http://localhost:1', KONZILO_SITE_ORIGIN: 'http://localhost:2', KONZILO_REPOSITORY: 'a/b', KONZILO_OAUTH_CLIENT: 'c' },
  });
}

describe('the editor\'s generated configuration', () => {
  test('has the site\'s body styles beside it, as body.css, which each language\'s names with the classes a body stands in', (t) => {
    const site = siteWith("export default { integrations: [konzilo({ bodyStyles: ['./src/styles/body.css'], bodyClass: 'body-text' })] };\n");
    const out = mkdtempSync(join(tmpdir(), `konzilo-cms-out-${process.pid}-`));
    t.after(() => [site, out].forEach((one) => rmSync(one, { recursive: true, force: true })));
    const ran = writeConfiguration(site, out);
    assert.equal(ran.status, 0, ran.stderr);
    assert.deepEqual(readdirSync(out).sort(), ['body.css', 'config.en.json', 'config.json', 'config.sv.json']);
    assert.match(readFileSync(join(out, 'body.css'), 'utf8'), /\.kz-site-body:not\(#konzilo-lift[^)]*\)\s*\{\s*--ink:\s*#1a1a2e/);
    for (const name of ['config.json', 'config.en.json', 'config.sv.json']) {
      assert.deepEqual(JSON.parse(readFileSync(join(out, name), 'utf8')).konzilo.bodyStyles, { stylesheet: 'body.css', bodyClass: 'kz-body-text body-text' }, name);
    }
  });

  // The builder writes it again after a build in another design, while editors load it.
  test('follows the site\'s design where it is written again, and an editor who reads it meanwhile has the one before whole', (t) => {
    const site = siteWith('export default { integrations: [konzilo()] };\n', {});
    const out = mkdtempSync(join(tmpdir(), `konzilo-cms-out-${process.pid}-`));
    t.after(() => [site, out].forEach((one) => rmSync(one, { recursive: true, force: true })));
    const inDesign = (size) => {
      mkdirSync(join(site, 'content/design'), { recursive: true });
      writeFileSync(join(site, 'content/design/design.json'), JSON.stringify({ konzilo: DEFAULT_DESIGN.konzilo, values: { '--kz-type-body-size': size } }));
      const ran = writeConfiguration(site, out);
      assert.equal(ran.status, 0, ran.stderr);
    };
    const names = ['body.css', 'config.json', 'config.sv.json'];
    inDesign('1.1rem');
    const before = names.map((name) => readFileSync(join(out, name), 'utf8'));
    assert.match(before[0], /--kz-type-body-size:\s*1\.1rem/);
    const reading = names.map((name) => openSync(join(out, name), 'r'));
    try {
      inDesign('1.2rem');
      assert.deepEqual(reading.map((file) => readFileSync(file, 'utf8') === before[reading.indexOf(file)]), [true, true, true]);
    } finally {
      reading.forEach(closeSync);
    }
    assert.match(readFileSync(join(out, 'body.css'), 'utf8'), /--kz-type-body-size:\s*1\.2rem/);
    assert.deepEqual(readdirSync(out).sort(), ['body.css', 'config.en.json', 'config.json', 'config.sv.json']);
  });

  test('has none for a site without Konzilo in its configuration, and takes away one an earlier start wrote', (t) => {
    const site = siteWith('export default {};\n', {});
    const out = mkdtempSync(join(tmpdir(), `konzilo-cms-out-${process.pid}-`));
    t.after(() => [site, out].forEach((one) => rmSync(one, { recursive: true, force: true })));
    writeFileSync(join(out, 'body.css'), 'p { color: red; }');
    const ran = writeConfiguration(site, out);
    assert.equal(ran.status, 0, ran.stderr);
    assert.equal(existsSync(join(out, 'body.css')), false);
    assert.equal('bodyStyles' in JSON.parse(readFileSync(join(out, 'config.json'), 'utf8')).konzilo, false);
  });
});

describe('the body field\'s look', () => {
  test('is the site\'s, from the stylesheet beside the configuration, loaded once, with the classes its selectors match on the editor\'s text', async (t) => {
    const { JSDOM } = await import('jsdom');
    const { window } = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'http://localhost:3/' });
    globalThis.document = window.document;
    t.after(() => delete globalThis.document);
    const { siteBodyStyles, useBodyStyles } = await import('../src/cms/body/body-styles.js');
    assert.equal(siteBodyStyles(), null, 'none until the configuration gives them');
    useBodyStyles({ stylesheet: 'body.css', bodyClass: 'kz-body-text body-text' });
    const one = siteBodyStyles();
    const other = siteBodyStyles();
    assert.deepEqual(one.classes, ['kz-site-body', 'kz-body-text', 'body-text']);
    const links = [...window.document.head.querySelectorAll('link[rel=stylesheet]')];
    assert.deepEqual(links.map((link) => link.href), ['http://localhost:3/body.css']);
    links[0].dispatchEvent(new window.Event('load'));
    await Promise.all([one.ready, other.ready]);
    useBodyStyles({ stylesheet: 'body.css', bodyClass: null });
    assert.deepEqual(siteBodyStyles().classes, ['kz-site-body']);
    useBodyStyles(undefined);
    assert.equal(siteBodyStyles(), null, 'none for a site that names none');
  });
});
