// The site's body styles as the Crepe field takes them (ADR 0030, The look): its design's, what
// Konzilo draws a body's text with, and the stylesheets the site itself names in
// konzilo({ bodyStyles }), in the order a page has them (astro/drawn-design.js). The design's own
// stylesheet is taken as it is written, and the others are built through the site's own Vite, as
// Astro builds them, with the site's imports, packages and PostCSS. They become one self-contained
// `body.css`, which konzilo-cms writes beside the editor's generated configuration and the field
// loads as it opens.
//
// On the admin host the stylesheet stands beside Sveltia's and Crepe's, so it is made to reach the
// field's text alone. Every selector is confined to the element the field puts the class
// `kz-site-body` on, its text, and to what in it is no control (`contenteditable=false`): the
// page's root and body are that element, and a selector that holds only on another page, below
// `html.dark` say, goes. Each is lifted above the editor's own styles by IDs no element has, and a
// site's cascade layers, which would rank below every style without one, become such lifts in
// their order, each above the one before by more IDs than any selector of the site's holds. A
// first rule takes the editor's own styles off the elements of a body's text, but for what the
// field draws on them, so that what the site leaves to the browser is the browser's here too.
// A table's caption, which the field holds as a paragraph above its table, takes the site's rules
// for a caption and no other; where the site has none, it keeps the field's own caption style. A
// table's note, which the field holds as a figcaption under its table, outside any figure, takes
// the site's rules for the figcaption of a table's figure, `.kz-table-figure > figcaption`,
// those for the figcaption of every figure, `figure > figcaption`, and those for every figcaption,
// as on the page; where the site has none of them, it keeps the field's own note style.
// Anything on another host is left out, since the admin host loads nothing from one, and a file
// of the site's public folder or of its design, such as a typeface, is held as a data address.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { fileFinder, pageImports, stylesheetsAt } from './astro/body-styles.js';
import { DRAWING } from './astro/drawn-design.js';
import { TABLE_CAPTION_ATTRIBUTE, TABLE_NOTE_ATTRIBUTE, TEXT_ROOT } from './cms/body/text-root.js';
import { withAddresses } from './design/css-value.js';

// The class on the field's text, where the site's selectors match, and a table's caption in it.
const ROOT = `.${TEXT_ROOT}`;
const CAPTION = `[${TABLE_CAPTION_ATTRIBUTE}]`;
const NOTE = `[${TABLE_NOTE_ATTRIBUTE}]`;
const WITHIN = `:is(${ROOT}, ${ROOT} *)`;
const NO_CONTROL = ':not([contenteditable=false], [contenteditable=false] *)';
// What no rule but one for a caption styles: a control, and a table's caption, which on a page is
// no paragraph or block of the body's own.
const NO_CONTROL_NOR_CAPTION = `:not([contenteditable=false], [contenteditable=false] *, ${CAPTION})`;
const lift = (ids) => `:not(${'#konzilo-lift'.repeat(ids)})`;

// The elements of a body's text that Sveltia and Crepe style themselves, a list's and a table's
// aside, which Crepe draws with controls of its own.
const TEXT_ELEMENTS = 'p, h1, h2, h3, h4, h5, h6, blockquote, pre, code, a, hr, strong, em, del, s, sub, sup, cite';
const UNSTYLED = `${ROOT} :is(${TEXT_ELEMENTS})${NO_CONTROL_NOR_CAPTION}:not([data-type], .ProseMirror-selectednode)${lift(1)} { all: revert; }`;
// A table's caption or note the site styles starts from the browser's look for one, which has no
// paragraph's margins.
const unstyled = (line) => `${ROOT} ${line}${lift(1)} { all: revert; margin: 0; }`;

// The at-rules whose style rules are a stylesheet's own; the rest, a font's, a keyframe's, hold
// none or none to confine.
const GROUPING = new Set(['media', 'supports', 'container', 'layer', 'document', 'starting-style']);
const PSEUDO_ELEMENT = /^(?:::|:(?:before|after|first-line|first-letter)(?![\w-]))/i;
const ROOT_TYPES = new Set(['html', 'body']);

// Calls `onTop(char, at)` for each character of a selector at its top level, outside strings
// and escapes and inside no brackets or parentheses, an opening one included.
function scan(selector, onTop) {
  let depth = 0;
  let quote = null;
  for (let at = 0; at < selector.length; at += 1) {
    const char = selector[at];
    if (char === '\\') {
      at += 1;
    } else if (quote) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '(' || char === '[') {
      if (depth === 0) onTop(char, at);
      depth += 1;
    } else if (char === ')' || char === ']') {
      depth -= 1;
    } else if (depth === 0) {
      onTop(char, at);
    }
  }
}

// A list of selectors, each one.
function splitList(list) {
  const cuts = [];
  scan(list, (char, at) => {
    if (char === ',') cuts.push(at);
  });
  return [-1, ...cuts].map((start, index) => list.slice(start + 1, cuts[index] ?? list.length).trim()).filter(Boolean);
}

// A selector's parts, each `{ compound }` or `{ combinator }`, a space for a descendant's.
function partsOf(selector) {
  const between = new Set();
  scan(selector, (char, at) => {
    if (/[\s>+~]/.test(char)) between.add(at);
  });
  const parts = [];
  for (let at = 0; at < selector.length;) {
    const combining = between.has(at);
    let end = at;
    while (end < selector.length && between.has(end) === combining) end += 1;
    const text = selector.slice(at, end);
    parts.push(combining ? { combinator: text.trim() || ' ' } : { compound: text });
    at = end;
  }
  return parts;
}

// A compound's simple selectors, in order.
function simplesOf(compound) {
  const cuts = [];
  scan(compound, (char, at) => {
    if (at > 0 && ('.#['.includes(char) || (char === ':' && compound[at - 1] !== ':'))) cuts.push(at);
  });
  return [0, ...cuts].map((start, index) => compound.slice(start, cuts[index] ?? compound.length)).filter(Boolean);
}

const isRootSimple = (simple) => ROOT_TYPES.has(simple.toLowerCase()) || simple.toLowerCase() === ':root';
const isType = (name) => (simple) => simple.toLowerCase() === name;
const TABLE_BOX = '.kz-table';
const TABLE_FIGURE = '.kz-table-figure';

// Whether a selector styles a table's line itself, its caption or its note, as the field holds
// it: the element of `type`, or the line `line` named, in no figure, since the field's lines stand
// in none.
function stylesLine(selector, type, line) {
  const isFigure = (simple) => isType('figure')(simple) || simple === TABLE_FIGURE;
  return linesPlaced(partsOf(selector)).some((placed) => {
    const simples = simplesOf(placed.at(-1)?.compound ?? '');
    const inFigure = placed.slice(0, -1).some(({ compound }) => compound !== undefined && simplesOf(compound).some(isFigure));
    return simples.some((simple) => isType(type)(simple) || simple === line) && !inFigure && !simples.some((simple) => PSEUDO_ELEMENT.test(simple));
  });
}

// The compound the part to place next stands in, or right in, or null.
const holderOf = (placed) => (placed.length >= 2 && [' ', '>'].includes(placed.at(-1).combinator) ? placed.at(-2).compound : null);

// The ways `part` may stand after `placed`, a table's lines as the field holds them: a caption as
// a paragraph before its table rather than in it, the table it stands in left out, where it is a
// table alone, and the box the core writes round the table (astro/tables.js), which the field has
// none of; and a table's note as a figcaption under its table, outside any figure. A figcaption of
// a table's figure is the note alone, the figure left out; one of every figure is that figure's
// and the note too. None where it names the table or its figure by more, which the field cannot
// tell.
function placedWith(placed, part) {
  const simples = part.compound === undefined ? [] : simplesOf(part.compound);
  const figure = holderOf(placed);
  if (simples.some(isType('figcaption')) && figure !== null) {
    const tableFigure = simplesOf(figure).includes(TABLE_FIGURE);
    const note = [...placed.slice(0, -2), { compound: withBefore(part.compound, NOTE) }];
    if (tableFigure) return simplesOf(figure).some((simple) => simple !== TABLE_FIGURE && !isType('figure')(simple)) ? [] : [note];
    if (figure.toLowerCase() === 'figure') return [[...placed, part], note];
  }
  if (!simples.some(isType('caption'))) return [[...placed, part]];
  let held = placed;
  const table = holderOf(held);
  if (table !== null && simplesOf(table).some(isType('table'))) {
    if (table.toLowerCase() !== 'table') return [];
    held = held.slice(0, -2);
    if (holderOf(held)?.toLowerCase() === TABLE_BOX) held = held.slice(0, -2);
  }
  return [[...held, { compound: simples.map((simple) => (isType('caption')(simple) ? CAPTION : simple)).join('') }]];
}

// A selector's parts, each way the field holds what it styles (placedWith).
function linesPlaced(parts) {
  return parts.reduce((placings, part) => placings.flatMap((placed) => placedWith(placed, part)), [[]]);
}

// A compound with `inserted` added before its pseudo-element, if it has one.
function withBefore(compound, inserted) {
  const simples = simplesOf(compound);
  const at = simples.findIndex((simple) => PSEUDO_ELEMENT.test(simple));
  if (at === -1) return `${compound}${inserted}`;
  return `${simples.slice(0, at).join('')}${inserted}${simples.slice(at).join('')}`;
}

// One selector confined to the field's text and lifted by `ids`: its first compound within the
// text, and the element it styles in no control; null where it holds only on another page.
function confine(selector, ids) {
  const parts = partsOf(selector);
  const compounds = parts.map((part, index) => [part, index]).filter(([part]) => part.compound !== undefined);
  const rooted = compounds.filter(([{ compound }]) => simplesOf(compound).some(isRootSimple));
  const write = (list) => list.map((part) => (part.compound ?? (part.combinator === ' ' ? ' ' : ` ${part.combinator} `))).join('');
  if (rooted.length === 0) {
    // Its first compound within the text, and the element it styles no control, and a table's
    // caption only where it names one.
    const placings = linesPlaced(parts);
    if (placings.length === 0) return null;
    return placings.map((placed) => {
      const confined = placed.map((part, index) => (index === 0 ? { compound: withBefore(part.compound, `${WITHIN}${lift(ids)}`) } : part));
      const last = confined.length - 1;
      const caption = simplesOf(placed[last].compound).includes(CAPTION);
      confined[last] = { compound: withBefore(confined[last].compound, caption ? NO_CONTROL : NO_CONTROL_NOR_CAPTION) };
      return write(confined);
    }).join(', ');
  }
  const [last, lastAt] = rooted.at(-1);
  // Whatever stands before the last of them is the page's root or body too.
  if (compounds.some(([, at]) => at < lastAt && !rooted.some(([, one]) => one === at))) return null;
  const conditionsOf = (compound) => simplesOf(compound).filter((simple) => !isRootSimple(simple) && simple !== '*').join('');
  const subject = lastAt === parts.length - 1;
  if (!subject) {
    // Below the page's root or body, which hold no condition of their own in the field.
    if (rooted.some(([{ compound }]) => conditionsOf(compound) !== '')) return null;
    const rest = parts.slice(lastAt + 2);
    return confine(write(rest), ids);
  }
  if (rooted.slice(0, -1).some(([{ compound }]) => conditionsOf(compound) !== '')) return null;
  return withBefore(`${ROOT}${conditionsOf(last.compound)}`, lift(ids));
}

// The most IDs a selector of the site's holds, with those of the rules it stands in.
function mostIds(root) {
  let most = 0;
  // Each ID at any depth, outside strings.
  const count = (selector) => selector.replace(/(["'])(?:\\.|(?!\1).)*\1/g, '').split('#').length - 1;
  root.walkRules((rule) => {
    let ids = 0;
    for (let node = rule; node && node.type !== 'root'; node = node.parent) if (node.type === 'rule') ids += count(node.selector);
    most = Math.max(most, ids);
  });
  return most;
}

// Each style rule of the stylesheet's own, with the layer it is in, in a tree of the layers in
// the order the cascade ranks them.
function layered(root) {
  const top = { children: new Map(), order: [] };
  const child = (node, name) => {
    if (name !== null && node.children.has(name)) return node.children.get(name);
    const made = { children: new Map(), order: [] };
    if (name !== null) node.children.set(name, made);
    node.order.push(made);
    return made;
  };
  const path = (node, name) => name.split('.').map((part) => part.trim()).reduce(child, node);
  const rules = [];
  const layers = [];
  const walk = (container, layer) => {
    for (const node of container.nodes ?? []) {
      if (node.type === 'rule') rules.push([node, layer]);
      if (node.type !== 'atrule' || !GROUPING.has(node.name.toLowerCase())) continue;
      if (node.name.toLowerCase() !== 'layer') {
        walk(node, layer);
        continue;
      }
      layers.push(node);
      const names = splitList(node.params);
      if (node.nodes === undefined) for (const name of names) path(layer, name);
      else walk(node, names.length === 0 ? child(layer, null) : path(layer, names[0]));
    }
  };
  walk(root, top);
  // The cascade ranks a layer's own rules above those of the layers within it, and a layer above
  // those before it.
  let rank = 0;
  const ranked = (node) => {
    for (const one of node.order) ranked(one);
    node.rank = rank;
    rank += 1;
  };
  ranked(top);
  return { rules, layers };
}

const TYPES = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf',
};

// What may name a file, however it is written: a function that leads somewhere, or an escape, which may
// write one.
const MAY_LEAD = /(?:url|src|image|image-set)\(|\\/i;

// Each address a declaration names as a file the stylesheet holds: what is already one, and a
// file of the site's public folder or of its design, which `publicFile(address)` gives the bytes
// of; null where it names anything else, which the field cannot load.
function heldValue(value, publicFile) {
  let held = true;
  const next = withAddresses(value, (address) => {
    if (/^(?:data|blob):/i.test(address)) return null;
    const bytes = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(address) ? null : publicFile(address);
    if (bytes === null) {
      held = false;
      return null;
    }
    const type = TYPES[extname(address.replace(/[?#].*$/s, '')).toLowerCase()] ?? 'application/octet-stream';
    return `data:${type};base64,${Buffer.from(bytes).toString('base64')}`;
  });
  return held ? next : null;
}

// The stylesheet `css`, as Vite built it, as the field takes it. `postcss` reads it: the site's,
// which its Vite brings. `publicFile(address)` gives the bytes of a file of the site's public
// folder at an address on the site, or of its design's at a path from the design, or null.
export function fieldStyles(css, { postcss, publicFile = () => null }) {
  const root = postcss.parse(css);
  root.walkAtRules((rule) => {
    if (['import', 'charset'].includes(rule.name.toLowerCase())) rule.remove();
  });
  root.walkDecls((declaration) => {
    if (!MAY_LEAD.test(declaration.value)) return;
    const held = heldValue(declaration.value, publicFile);
    if (held === null) declaration.remove();
    else declaration.value = held;
  });
  const step = mostIds(root) + 1;
  const { rules, layers } = layered(root);
  let captionStyled = false;
  let noteStyled = false;
  for (const [rule, layer] of rules) {
    const ids = 1 + step * (layer.rank + 1);
    const kept = splitList(rule.selector).map((one) => [one, confine(one, ids)]).filter(([, confined]) => confined !== null);
    if (kept.some(([one]) => stylesLine(one, 'caption', CAPTION))) captionStyled = true;
    if (kept.some(([one]) => stylesLine(one, 'figcaption', NOTE))) noteStyled = true;
    if (kept.length === 0) rule.remove();
    else rule.selector = kept.map(([, confined]) => confined).join(', ');
  }
  // The innermost first, so that each layer's rules reach the one around it.
  for (const layer of layers.reverse()) {
    if (layer.nodes === undefined) layer.remove();
    else layer.replaceWith(layer.nodes.slice());
  }
  return `${UNSTYLED}${captionStyled ? ` ${unstyled(CAPTION)}` : ''}${noteStyled ? ` ${unstyled(NOTE)}` : ''}\n${root.toString()}`;
}

// The module Vite's build is given, which imports each stylesheet.
const ENTRY = 'konzilo-body-styles';
const LOADED = `\0${ENTRY}`;

// The body styles of the site in `site`, its folder, as the field takes them, `{ css, bodyClass }`,
// `bodyClass` the classes a body stands in, a space between, built through the Vite its Astro is
// installed with, with what its Astro configuration, as siteAstroConfig() gives it, gives Vite;
// null for a site without Konzilo's integration in one, or whose styles cannot be built, which
// `warn(message)` is told, since the site's build would say more.
export async function fieldBodyStyles(site, astro, warn = (message) => console.warn(message)) {
  const drawn = astro?.drawn ?? null;
  if (drawn === null) return null;
  const { config } = astro;
  try {
    const vitePath = createRequire(join(site, 'package.json')).resolve('vite');
    const vite = await import(pathToFileURL(vitePath).href);
    const postcss = createRequire(vitePath)('postcss');
    const stylesheets = [...DRAWING.field, ...(drawn.bodyStyles ? stylesheetsAt(drawn.bodyStyles, pathToFileURL(`${resolve(site)}/`)) : [])];
    const own = {
      name: 'konzilo-body-styles',
      resolveId: (id) => (id === ENTRY ? LOADED : null),
      load: (id) => (id === LOADED ? pageImports(stylesheets) : null),
    };
    const output = await vite.build(vite.mergeConfig(config.vite ?? {}, {
      root: resolve(site),
      configFile: false,
      logLevel: 'silent',
      publicDir: false,
      plugins: [own],
      build: {
        write: false,
        emptyOutDir: false,
        cssCodeSplit: false,
        // For the browser the editor runs in, as Astro builds a page's styles, so that nothing a
        // current browser draws, `light-dark()` say, is rewritten into what the field cannot.
        target: 'esnext',
        cssTarget: 'esnext',
        // Every file a stylesheet names is held in it, since the admin host serves no file of a site's.
        assetsInlineLimit: () => true,
        rollupOptions: { input: ENTRY },
      },
    }));
    const css = [output].flat().flatMap((one) => one.output).filter((file) => file.type === 'asset' && file.fileName.endsWith('.css')).map((file) => String(file.source)).join('\n');
    const inPublic = publicFiles(site, config);
    const inDesign = (path) => (Object.hasOwn(drawn.design.files, path) ? readFileSync(drawn.design.files[path]) : null);
    const publicFile = (address) => (address.startsWith('/') ? inPublic(address) : inDesign(address));
    return { css: fieldStyles(`${drawn.css}\n${css}`, { postcss, publicFile }), bodyClass: drawn.bodyClasses.join(' ') };
  } catch (error) {
    warn(`Konzilo could not build the site's body styles for the editor from ${astro.name}: ${error.message}`);
    return null;
  }
}

// The bytes of a file in the site's public folder by its address on the site, or null.
function publicFiles(site, { publicDir = './public', base = '/' }) {
  const find = fileFinder(base, [['/', publicDir instanceof URL ? fileURLToPath(publicDir) : resolve(site, String(publicDir))]]);
  return (address) => {
    const file = find(address);
    return file === null ? null : readFileSync(file);
  };
}
