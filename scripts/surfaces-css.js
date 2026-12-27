#!/usr/bin/env node
// Writes the fixed stylesheet of a design, src/design/css/surfaces.css, which makes each kind of
// Surface of the design's values and holds none of its own (ADR 0100). It names every kind and every
// role a design has a value for, several times over, so it is written from the format's own lists
// (src/design/format.js); a test holds the file to what this writes (tests/design-css.test.js).
//
//   node scripts/surfaces-css.js           writes it
//   node scripts/surfaces-css.js --check   exits 1 where it differs

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { MODES, SHADOWS, SURFACE_KINDS, SURFACE_ROLES, TEXT_STYLES } from '../src/design/format.js';

export const SURFACES = fileURLToPath(new URL('../src/design/css/surfaces.css', import.meta.url));

// The kinds that are a light ground in light mode and a dark one in dark mode, by what they are of,
// and the one that is always light. Every other is a dark ground in both modes.
const FOLLOWS_MODE = /^(?:page|raised|tint|status)(?:-|$)/;
const ALWAYS_LIGHT = 'picture-light';
const DARK = SURFACE_KINDS.filter((kind) => !FOLLOWS_MODE.test(kind) && kind !== ALWAYS_LIGHT);
const PICTURES = SURFACE_KINDS.filter((kind) => kind.startsWith('picture-'));

// Every coloured band.
const COLOURED = ['tint', 'brand', 'accent'].flatMap((kind) => [kind, `${kind}-secondary`, `${kind}-tertiary`]);
// The parts the design puts on a plate of their own, each with the grounds on which that plate would
// not stand out, and the plate it then takes.
const PLATES = [
  { grounds: ['raised', ...COLOURED], written: 'raised', taken: 'page', parts: ['.kz-card:has(> .kz-card-heading .kz-card-link)', '.kz-choice-answer', '.kz-choice-panel'] },
  { grounds: ['tint'], written: 'tint', taken: 'raised', parts: ['.kz-card:has(.kz-actions)', '.kz-fact-box', '.kz-sidenote'] },
];

const block = (selector, lines) => `${selector} {\n${lines.map((line) => `  ${line}`).join('\n')}\n}`;
const at = (rule, blocks) => `${rule} {\n${blocks.join('\n')}\n}`;
const surface = (kind) => `[data-konzilo-surface="${kind}"]`;

// Of two values the one whose switch is on. Nothing stands between them, since a space would be left
// in the value, and a style query for `none` would no longer find it.
const either = (switches, [light, dark]) => `var(--kz-${switches}-light, ${light})var(--kz-${switches}-dark, ${dark})`;
const forBoth = (name) => MODES.map((mode) => `var(${name}-${mode})`);
const LIGHT_MODE = ['--kz-mode: light;', '--kz-in-light: initial;', '--kz-in-dark: ;'];
const DARK_MODE = ['--kz-mode: dark;', '--kz-in-light: ;', '--kz-in-dark: initial;'];
const LIGHT_SCHEME = [...LIGHT_MODE, 'color-scheme: light;'];
const DARK_SCHEME = [...DARK_MODE, 'color-scheme: dark;'];

const translucent = (kind) => MODES.map((mode) => `rgb(from var(--kz-${kind}-background-${mode}) r g b / var(--kz-${kind}-opacity-${mode}))`);

// What a kind of Surface is made of. A colour of a kind that follows the mode is told by
// light-dark(), which goes by the colour scheme of the element that reads it, so that a part of the
// Surface in a mode of its own has that mode's; one of a kind that keeps one scheme in both modes by
// the Surface's mode. A picture kind has no translucent ground, but a veil.
function madeOf(kind) {
  const follows = FOLLOWS_MODE.test(kind);
  const color = (light, dark) => (follows ? `light-dark(${light}, ${dark})` : either('in', [light, dark]));
  const [follow, light, dark] = [follows, kind === ALWAYS_LIGHT, DARK.includes(kind)].map((on) => (on ? 'initial' : ''));
  return [
    ...SURFACE_ROLES.map((name) => `--kz-${name}: ${color(...forBoth(`--kz-${kind}-${name}`))};`),
    ...(PICTURES.includes(kind) ? [] : [`--kz-background-translucent: ${color(...translucent(kind))};`]),
    `--kz-polarity: ${follows ? 'var(--kz-mode)' : light ? 'light' : 'dark'};`,
    `--kz-follows-mode: ${follow};`,
    `--kz-always-light: ${light};`,
    `--kz-always-dark: ${dark};`,
  ];
}
// The kind itself comes first: it is inherited, so that a part within knows the ground it stands on.
const kindOf = (kind) => [`--kz-surface-kind: ${kind};`, ...madeOf(kind)];

// A header the page starts under, whose page's first band passes `test`.
const underHeader = (test) => `[data-konzilo-surface]:has(> main > :first-child${test}) > [data-konzilo-start="under"]`;
// The page's main, over a footer whose first band is of one of `kinds`.
const overFooter = (kinds) => `[data-konzilo-surface]:has(> footer > :is(${kinds.map(surface).join(', ')}):first-child) > main`;

const share = (value) => `rgb(0 0 0 / ${value})`;
const FADE = 'var(--kz-scrim-fade-length)';

// A plain size for each text style, for a browser that cannot work out the type scale's formulas.
const PLAIN = { body: 1.125, lead: 1.25, small: 0.9375, 'heading-1': 2.25, 'heading-2': 1.75, 'heading-3': 1.5, 'heading-4': 1.375, 'heading-5': 1.25, 'heading-6': 1.125, display: 3, label: 0.8125, mono: 1.125 };

const WIDE = 'min(calc(100vw - 2 * var(--kz-layout-side-margin)), var(--kz-layout-wide))';
const TO_WIDE = `calc((100% - ${WIDE}) / 2)`;
const TO_WINDOW = 'calc((100% - 100vw) / 2)';
const FROM_WINDOW = `calc((100vw + ${WIDE}) / 2)`;

/** The stylesheet, as its file is to hold it. */
export function written() {
  return `/* What Konzilo makes of a design's values on every site. No value of a design's stands here: they are in the
   stylesheet designCss() writes (src/design/design-css.js), and the two may be loaded in either order.

   Written by scripts/surfaces-css.js. Change that, and run it. */
@layer kz-design, kz-base, kz-components, kz-core;
@layer kz-design.values, kz-design.surfaces;
@layer kz-design.surfaces {
/* The mode, light until an element says otherwise. Of the two switches, the one of the mode is \`initial\`, so that
   var() takes its fallback, and the other is empty, so that var() gives nothing. */
${block(':root', LIGHT_MODE)}
${block('[data-konzilo-mode="light"]', LIGHT_SCHEME)}
${block('[data-konzilo-mode="dark"]', DARK_SCHEME)}

/* The widest a page's content is in a window. */
${block(':root', ['--kz-layout-content-area: min(calc(100% - 2 * var(--kz-layout-side-margin)), var(--kz-layout-wide));'])}

/* What every Surface has, by what its kind gives it below. */
${block(':root,\n[data-konzilo-surface]', ['color-scheme: var(--kz-polarity);', 'background: var(--kz-background);', 'color: var(--kz-text);'])}

/* A shadow goes by the ground it falls on, light or dark: the kind's own, or the mode's where the kind follows it, so it
   is told anew wherever a mode is set. Each switch here is made as the mode's are, with no space within, which would
   stay in what it tells. */
${block(':root,\n[data-konzilo-surface],\n[data-konzilo-mode]', [
    '--kz-on-light: var(--kz-follows-mode, var(--kz-in-light))var(--kz-always-light);',
    '--kz-on-dark: var(--kz-follows-mode, var(--kz-in-dark))var(--kz-always-dark);',
    ...SHADOWS.map((shadow) => `--kz-shadow-${shadow}: ${either('on', forBoth(`--kz-shadow-${shadow}`))};`),
  ])}

/* The kinds. */
${SURFACE_KINDS.map((kind) => block(kind === 'page' ? `:root,\n${surface(kind)}` : surface(kind), kindOf(kind))).join('\n')}

/* The veil between a picture and what is written on it, --kz-scrim, as strong as the design has it: over the whole Surface, or for a
   component whose text stands on part of the picture one layer in this colour, with these as its masks. Masks add up to
   at most the whole layer, so however they overlap it is never stronger than that. A component turns the fade round, to
   have it strongest at the top, by --kz-scrim-fade-direction. */
${PICTURES.map((kind) => block(surface(kind), [`--kz-scrim: ${either('in', translucent(kind))};`])).join('\n')}
${block(PICTURES.map(surface).join(',\n'), [
    `--kz-scrim-fade: linear-gradient(var(--kz-scrim-fade-direction, to bottom), ${share(0)} 0, ${share(0.16)} calc(${FADE} * 0.25), ${share(0.5)} calc(${FADE} * 0.5), ${share(0.84)} calc(${FADE} * 0.75), ${share(1)} ${FADE});`,
    `--kz-scrim-header: linear-gradient(to bottom, ${share(1)} var(--kz-header-height), ${share(0)} calc(var(--kz-header-height) + 6rem));`,
    'background-image: linear-gradient(var(--kz-scrim), var(--kz-scrim)), var(--kz-picture-image, none);',
  ])}

/* A part on a plate of its own that stands on a ground of the plate's own kind, or on one the plate would not stand out
   from, takes another. A part written for its ground has that plate already. The ground is what the part stands in, whose
   kind it inherits. */
${PLATES.map(({ grounds, written: own, taken, parts }) => at(`@container ${grounds.map((kind) => `style(--kz-surface-kind: ${kind})`).join(' or ')}`, [block(`:is(${parts.join(', ')})${surface(own)}`, kindOf(taken))])).join('\n')}

/* The page casts its shadow on the footer's first band, whose ground it goes by. A band whose ground follows the mode has
   the page's. */
${block(overFooter(DARK), ['--kz-shadow-page: var(--kz-shadow-page-dark);'])}
${block(overFooter([ALWAYS_LIGHT]), ['--kz-shadow-page: var(--kz-shadow-page-light);'])}

/* A header the page starts under is clear at the page's top, and has there the mode and the colours of the page's first
   band, which it stands on. */
${at('@container style(--kz-header-clear: 1)', [
    block(underHeader('[data-konzilo-mode="light"]'), LIGHT_SCHEME),
    block(underHeader('[data-konzilo-mode="dark"]'), DARK_SCHEME),
    ...SURFACE_KINDS.map((kind) => block(underHeader(kind === 'page' ? `:is(:not([data-konzilo-surface]), ${surface(kind)})` : surface(kind)), kindOf(kind))),
  ])}

/* On paper a page is in light mode, whatever mode it or a part of it has on screen, and what is a dark ground there has
   the page's colours and no background, so that a page prints alike with or without backgrounds. The type scale is at its
   narrow end, whatever the sheet. */
${at('@media print', [
    block(':root', ['--kz-type-window: 0;']),
    // Apart, so that the page's mode never waits for its first band's.
    block('[data-konzilo-mode="dark"]', LIGHT_SCHEME),
    block(underHeader('[data-konzilo-mode="dark"]'), LIGHT_SCHEME),
    block(DARK.flatMap((kind) => [surface(kind), underHeader(surface(kind))]).join(',\n'), [...madeOf('page'), '--kz-scrim: transparent;', 'background: none;']),
  ])}

/* For a visitor who asks for less motion. */
${at('@media (prefers-reduced-motion: reduce)', [block(':root', ['--kz-duration-feedback: 0ms;', '--kz-duration-movement: 0ms;'])])}

/* A browser that cannot work out the type scale's formulas has a plain size for each text style. */
${at('@supports not (width: calc(1rem * pow(tan(atan2(100vw, 1rem)), 2)))', [block(':root', TEXT_STYLES.map((style) => `--kz-type-${style}-size: ${PLAIN[style]}rem;`))])}

/* The widths a part of the page takes: the reading column's, the content's, or the window's, from one side or both. It
   stands in a parent as wide as the window, or centred in it. */
${block('[data-konzilo-width]', ['box-sizing: border-box;', 'min-inline-size: 0;', 'max-inline-size: none;'])}
${block('[data-konzilo-width="narrow"]', ['inline-size: min(100%, var(--kz-layout-narrow));', 'margin-inline: auto;'])}
${block('[data-konzilo-width="wide"]', [`inline-size: ${WIDE};`, `margin-inline: ${TO_WIDE};`])}
${block('[data-konzilo-width="full"]', ['inline-size: 100vw;', `margin-inline: ${TO_WINDOW};`])}
${block('[data-konzilo-width="bleed-start"]', [`inline-size: ${FROM_WINDOW};`, `margin-inline-start: ${TO_WINDOW};`, `margin-inline-end: ${TO_WIDE};`])}
${block('[data-konzilo-width="bleed-end"]', [`inline-size: ${FROM_WINDOW};`, `margin-inline-start: ${TO_WIDE};`, `margin-inline-end: ${TO_WINDOW};`])}
}
`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv.includes('--check')) writeFileSync(SURFACES, written());
  else if (readFileSync(SURFACES, 'utf8') !== written()) {
    console.error('src/design/css/surfaces.css is not what scripts/surfaces-css.js writes; run node scripts/surfaces-css.js');
    process.exitCode = 1;
  }
}
