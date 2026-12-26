// The format of a design (ADR 0100): its schema, which any tool reads, and Konzilo's default design,
// which is written in it and holds everything a design may leave out.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { SETTINGS, SURFACE_KINDS, VALUE_NAMES } from '../src/design/format.js';

const folder = new URL('../src/design/default/', import.meta.url);
const design = JSON.parse(readFileSync(new URL('design.json', folder), 'utf8'));

// A setting by its path, `header.search`, in the settings of a design.
const settingAt = (settings, path) => path.split('.').reduce((value, key) => value?.[key], settings);

test('names each value by a custom property of Konzilo\'s, a pattern\'s names written out', () => {
  for (const name of VALUE_NAMES) assert.match(name, /^--kz-[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.equal(new Set(VALUE_NAMES).size, VALUE_NAMES.length);
  for (const name of [
    '--kz-typeface-main', '--kz-type-base', '--kz-type-heading-1-size', '--kz-type-body-features', '--kz-space-band', '--kz-layout-side-margin',
    '--kz-shadow-box-lifted-dark', '--kz-tint-background-light', '--kz-brand-tertiary-button-background-hover-dark', '--kz-picture-dark-opacity-light',
  ]) assert.ok(VALUE_NAMES.includes(name), name);
  // What the core works out or writes itself is no value of a design's.
  for (const name of ['--kz-background', '--kz-space-1', '--kz-reading-columns', '--kz-tabs-rule-place']) assert.ok(!VALUE_NAMES.includes(name), name);
  // 18 kinds of Surface in two modes, each with 17 colours and an opacity.
  assert.equal(SURFACE_KINDS.length, 18);
  assert.equal(VALUE_NAMES.filter((name) => SURFACE_KINDS.some((kind) => name.startsWith(`--kz-${kind}-`)) && !name.startsWith('--kz-page-fill-')).length, 18 * 18 * 2);
});

test('the default design has every value, but those of a third brand colour, which it does not have', () => {
  const tertiary = /^--kz-(?:tint|brand|accent)-tertiary-/;
  assert.deepEqual(Object.keys(design.values).sort(), VALUE_NAMES.filter((name) => !tertiary.test(name)).sort());
  assert.equal(design.konzilo, '0.45');
});

test('the default design holds the demo\'s look: its colours, its typefaces, its scale and its shadows', () => {
  const { values } = design;
  assert.equal(values['--kz-theme-primary'], '#0F5C4D');
  assert.equal(values['--kz-page-background-light'], '#ffffff');
  assert.equal(values['--kz-page-text-light'], '#222222');
  assert.equal(values['--kz-typeface-main'], 'Mona Sans, system-ui, sans-serif');
  assert.equal(values['--kz-type-body-size'], 'calc(1.0625rem + 0.125rem * var(--kz-type-window))');
  assert.equal(values['--kz-type-heading-1-size'], 'calc(var(--kz-type-body-size) * pow(var(--kz-type-base), 7))');
  assert.equal(values['--kz-space-band'], 'clamp(3.125rem, 2.5893rem + 2.6786vw, 5rem)');
  assert.equal(values['--kz-shadow-box-light'], '0 1px 2px rgb(34 34 34 / 0.018), 0 6px 16px -4px rgb(34 34 34 / 0.048)');
  assert.equal(values['--kz-layout-wide'], '75rem');
});

test('the default design has every setting, each with a word the schema has for it', () => {
  assert.ok(SETTINGS.size > 60, `${SETTINGS.size} settings`);
  const paths = (group, at) => Object.entries(group).flatMap(([key, value]) => (typeof value === 'object' ? paths(value, [...at, key]) : [[...at, key].join('.')]));
  assert.deepEqual(paths(design.settings, []).sort(), [...SETTINGS.keys()].sort());
  for (const [path, rule] of SETTINGS) {
    const value = settingAt(design.settings, path);
    assert.equal(typeof value, rule.type, path);
    if (rule.enum) assert.ok(rule.enum.includes(value), `${path}: ${value}`);
    if (rule.pattern) assert.match(value, new RegExp(rule.pattern), path);
  }
  assert.deepEqual(SETTINGS.get('header.arrangement').enum, ['A', 'B', 'C']);
  assert.equal(design.settings.hero.picture, 'behind');
  // The languages show where a page is in several, whatever the design.
  assert.ok(!SETTINGS.has('header.language'));
});

test('the default design has its typefaces beside it, each with its licence, and a logo for each ground', () => {
  const { logo, 'logo-dark': dark, typefaces } = design.assets;
  assert.deepEqual(typefaces.map(({ family }) => family), ['Mona Sans', 'Mona Sans Mono', 'STIX Two Math']);
  for (const path of [logo, dark, ...typefaces.flatMap(({ upright, italic, license }) => [upright, italic, license].filter(Boolean))]) assert.ok(existsSync(new URL(path, folder)), path);
  for (const { family, license } of typefaces) assert.match(readFileSync(new URL(license, folder), 'utf8'), /SIL OPEN FONT LICENSE Version 1\.1/i, family);
});

test('the default design\'s logo is a mark without words', () => {
  for (const path of [design.assets.logo, design.assets['logo-dark']]) {
    const svg = readFileSync(new URL(path, folder), 'utf8');
    assert.match(svg, /^<svg /);
    assert.doesNotMatch(svg, /<text|<title|<desc|aria-label/);
  }
});

test('the default design keeps the tool\'s own choices, and no file within its text', () => {
  assert.equal(design.tool.inputs['brand-colors'].primary, '#0F5C4D');
  assert.equal(design.tool.project.cta.label, 'Book a site assessment');
  assert.doesNotMatch(JSON.stringify(design), /data:/);
});
