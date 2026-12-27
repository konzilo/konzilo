// Konzilo's own components as rule data (src/format/konzilo-components.js): that the core reads each as it reads a
// component a site declares, and the presentations as a site's, what their attributes take and what they say of any other
// value, and that each is drawn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { KONZILO_COMPONENTS as components, KONZILO_PRESENTATIONS as presentations } from '../src/format/konzilo-components.js';
import { markerAttributes } from '../src/format/konzilo-components/markers.js';
import { readComponents, withComponents } from '../src/format/components.js';
import { label } from '../src/checks.js';
import { directiveRegistry } from '../src/astro/directives.js';
import { CATALOGUES } from '../src/catalogues.js';
import { partsIn, reasonIn } from '../src/refusals.js';
import rules from '../src/format/rules.json' with { type: 'json' };

// What a setting says of a value it does not take, in a language.
const told = ({ refusal }, value, language = 'en') => reasonIn(language, { name: refusal.name, values: { value } });

test('the core reads each component, its label in both languages, and a page may hold them all', () => {
  const problems = [];
  const read = readComponents(components, rules, 'components', problems, label, { konzilos: true });
  assert.deepEqual(problems, []);
  assert.deepEqual(Object.keys(read), ['hero', 'section', 'aside', 'callout', 'sidenote', 'list', 'cards', 'accordion', 'tabs', 'toc', 'choice', 'eyebrow', 'small', 'breadcrumbs']);
  assert.deepEqual(Object.values(read).map(({ element }) => element), Object.keys(read).map((name) => (name === 'list' ? 'list-directive' : name)), 'only the list is named as an element of the core\'s');
  const registry = directiveRegistry(withComponents(rules, read));
  for (const name of Object.keys(components)) assert.ok(registry.has(name), name);
  const labels = Object.entries(components).flatMap(([name, one]) => [[name, one.label], ...Object.entries(one.attributes ?? {}).map(([attribute, setting]) => [`${name}.${attribute}`, setting.label])]);
  for (const [at, one] of labels) {
    assert.deepEqual(Object.keys(one), ['en', 'sv'], at);
    for (const words of Object.values(one)) assert.ok(words !== '' && words.trim() === words, at);
  }
  // An attribute that takes listed values or a pattern says why it refuses another, with the value, by a name of the
  // catalogues, whole and in its parts, in every language the interface comes in.
  for (const [name, one] of Object.entries(components)) for (const [attribute, setting] of Object.entries(one.attributes ?? {})) {
    if (!setting.values && !setting.pattern) continue;
    const refusal = { name: setting.refusal?.name, values: { value: 'xyzzy' } };
    const told = Object.keys(CATALOGUES).map((language) => ({ whole: reasonIn(language, refusal), ...partsIn(language, refusal) }));
    for (const { whole, short, what, how } of told) {
      for (const words of [whole, what]) assert.match(words, /xyzzy/, `${name}.${attribute}`);
      for (const words of [short, how]) assert.ok(words, `${name}.${attribute}`);
    }
    for (const part of Object.keys(told[0])) assert.notEqual(told[0][part], told[1][part], `${name}.${attribute}: ${part} in each language's own words`);
  }
});

test('every value an editor may choose has a label of its own in each language, so that none reads a word of the file\'s', () => {
  for (const [name, one] of Object.entries(components)) for (const [attribute, setting] of Object.entries(one.attributes ?? {})) {
    if (!setting.values) continue;
    const at = `${name}.${attribute}`;
    assert.deepEqual(Object.keys(setting.valueLabels ?? {}), setting.values, at);
    for (const language of ['en', 'sv']) {
      const words = setting.values.map((value) => setting.valueLabels[value][language]);
      assert.ok(words.every((word) => typeof word === 'string' && word.trim() === word && word !== ''), `${at} in ${language}`);
      assert.equal(new Set(words).size, words.length, `${at}: two values look the same in ${language}`);
    }
  }
  const shown = ({ valueLabels }, language) => Object.values(valueLabels).map((words) => words[language]);
  const { status, style } = components.callout.attributes;
  assert.deepEqual([shown(status, 'en'), shown(status, 'sv')], [['Information', 'Success', 'Warning', 'Error'], ['Information', 'Klart', 'Varning', 'Fel']], 'as the callout names its status on the page');
  assert.deepEqual([shown(style, 'en'), shown(style, 'sv')], [['Filled', 'Outlined'], ['Fylld', 'Med kantlinje']]);
});

// The surfaces in the second and third colours are told by two examples, since there are six of them.
const TOLD_BY_EXAMPLE = ['brand-secondary', 'accent-secondary', 'tint-tertiary', 'accent-tertiary'];

test('a refusal of a value names each by its label in the menu, with the word the file has beside it', () => {
  for (const [name, one] of Object.entries(components)) for (const [attribute, setting] of Object.entries(one.attributes ?? {})) {
    if (!setting.values) continue;
    for (const [language, open, close] of [['en', '‘', '’'], ['sv', '”', '”']]) {
      const refusal = { name: setting.refusal.name, values: { value: 'xyzzy' } };
      const { what, how } = partsIn(language, refusal);
      const at = `${name}.${attribute} in ${language}`;
      const labelOf = (value) => setting.valueLabels[value][language];
      for (const value of setting.values.filter((one) => !TOLD_BY_EXAMPLE.includes(one))) {
        const named = `${open}${labelOf(value)}${close} (${value})`;
        for (const words of [what, reasonIn(language, refusal)]) assert.ok(words.includes(named), `${at} says ${named}: ${words}`);
      }
      // Nothing else stands between quotation marks as though the menu showed it.
      const quoted = (language === 'en' ? /‘((?:[^’]|’(?=s ))*)’/g : /”([^”]*)”/g);
      for (const [, words] of `${what} ${how}`.matchAll(quoted)) assert.ok(['xyzzy', ...setting.values.map(labelOf)].includes(words), `${at}: ${words}`);
    }
  }
});

test('each component is drawn by an Astro component of its own, and each presentation by one', () => {
  const written = (folder) => Object.fromEntries(readdirSync(new URL(`../src/astro/${folder}/`, import.meta.url)).filter((file) => file.endsWith('.astro')).map((file) => [file, readFileSync(new URL(`../src/astro/${folder}/${file}`, import.meta.url), 'utf8')]));
  const drawnBy = (files, call) => Object.values(files).flatMap((source) => [...source.matchAll(new RegExp(`${call}\\('([a-z-]+)'`, 'g'))].map(([, name]) => name)).sort();
  assert.deepEqual(drawnBy(written('directives'), 'renderDirective'), Object.keys(components).sort());
  assert.deepEqual(drawnBy(written('presentations'), 'presentationHtml'), Object.keys(presentations).sort());
});

test('the presentations are declared with a label in both languages and the options they read', () => {
  assert.deepEqual(Object.keys(presentations), ['cards', 'featured', 'filtered', 'rows']);
  for (const [name, one] of Object.entries(presentations)) {
    const problems = [];
    for (const [at, given] of [[name, one.label], ...Object.entries(one.options ?? {}).map(([option, setting]) => [`${name}.${option}`, setting.label])]) {
      label(given, at, problems);
      assert.deepEqual(Object.keys(given), ['en', 'sv'], at);
    }
    assert.deepEqual(problems, []);
  }
  assert.deepEqual(Object.keys(presentations.filtered.options), ['filters']);
  assert.deepEqual(Object.keys(presentations.rows.options), ['pictures', 'group']);
});

test('nothing changes the data of the components', () => {
  assert.throws(() => { components.hero.attributes.height.values.push('any'); }, TypeError);
  assert.throws(() => { presentations.rows.options.group.options.push('month'); }, TypeError);
});

test('a hero\'s Surface and height have no default: left out, each is the design\'s own', () => {
  assert.equal(Object.hasOwn(components.hero.attributes.surface, 'default'), false);
  assert.equal(Object.hasOwn(components.hero.attributes.height, 'default'), false);
  for (const name of ['hero', 'section']) assert.deepEqual(components[name].attributes.surface.label, { en: 'Surface', sv: 'Platta' }, name);
});

test('a section takes align start or center, start where it is left out, and refuses any other value by name', () => {
  const { align } = components.section.attributes;
  assert.equal(align.type, 'string');
  assert.deepEqual(align.values, ['start', 'center']);
  assert.equal(align.default, 'start');
  assert.match(told(align, 'middle'), /alignment is .*, not ‘middle’/);
});

// A section's type: `cta`, or an ordinary section where it is left out.
test('a section takes the type cta, none where it is left out, and refuses any other by name', () => {
  const { type } = components.section.attributes;
  assert.equal(type.type, 'string');
  assert.deepEqual(type.label, { en: 'Type', sv: 'Typ' });
  assert.deepEqual(type.values, ['cta']);
  assert.equal(Object.hasOwn(type, 'default'), false);
  assert.match(told(type, 'banner'), /type is .*, not ‘banner’/);
});

test('a callout takes a status and a style, info and filled where they are left out, and refuses any other value by name', () => {
  const { status, style } = components.callout.attributes;
  assert.deepEqual(components.callout.label, { en: 'Callout', sv: 'Meddelanderuta' });
  assert.deepEqual([status.values, status.default], [['info', 'success', 'warning', 'error'], 'info']);
  assert.deepEqual([style.values, style.default], [['filled', 'outlined'], 'filled']);
  assert.match(told(status, 'danger'), /a callout’s status is ‘Information’ \(info\), ‘Success’ \(success\), ‘Warning’ \(warning\) or ‘Error’ \(error\), not ‘danger’; choose one of those, or take the setting out for ‘Information’/);
  assert.match(told(status, 'danger', 'sv'), /statusen för en meddelanderuta är .*, inte ”danger”/);
  assert.match(told(style, 'boxed'), /a callout’s style is .*, not ‘boxed’/);
  assert.match(told(style, 'boxed', 'sv'), /stilen för en meddelanderuta är .*, inte ”boxed”/);
});

test('a sidenote is a container with no setting', () => {
  assert.deepEqual([components.sidenote.label, components.sidenote.form, components.sidenote.body, components.sidenote.attributes], [{ en: 'Sidenote', sv: 'Marginalnot' }, 'container', 'blocks', undefined]);
});

// A styled list's types, key figures among them.
test('a styled list takes the types description, values, logos, actions and figures, and refuses any other by name', () => {
  const { type } = components.list.attributes;
  assert.deepEqual(type.values, ['description', 'values', 'logos', 'actions', 'figures']);
  assert.equal(Object.hasOwn(type, 'default'), false);
  assert.match(told(type, 'numbers'), /type is .*, not ‘numbers’/);
});

// A logo's colours where it stands: `one` or `own`, and the
// design's `logos.colors` where it is left out, so neither has a default. The core names an attribute in camelCase.
test('a hero takes logoColors and a styled list colors, one or own, the design\'s where left out, and refuse any other by name', () => {
  const { logoColors } = components.hero.attributes;
  const { colors } = components.list.attributes;
  for (const setting of [logoColors, colors]) {
    assert.equal(setting.type, 'string');
    assert.deepEqual(setting.values, ['one', 'own']);
    assert.equal(Object.hasOwn(setting, 'default'), false);
  }
  assert.deepEqual(logoColors.label, { en: 'Logo’s colours', sv: 'Logotypens färger' });
  assert.deepEqual(colors.label, { en: 'Logos’ colours', sv: 'Logotypernas färger' });
  assert.match(told(logoColors, 'two'), /colours of a hero’s logo are .*, not ‘two’/);
  assert.match(told(colors, 'two'), /colours of a list’s logos are .*, not ‘two’/);
});

// Cards' types, people's cards among them.
test('cards take the types navigation and people, and refuse any other by name', () => {
  const { type } = components.cards.attributes;
  assert.deepEqual(type.label, { en: 'Type', sv: 'Typ' });
  assert.deepEqual(type.values, ['navigation', 'people']);
  assert.equal(Object.hasOwn(type, 'default'), false);
  assert.match(told(type, 'team'), /of the type .*, not ‘team’/);
});

test('the markers a list and cards take are what markerAttributes reads, and heading the cards\' own', () => {
  const list = new RegExp(components.list.attributes.markers.pattern);
  const cards = new RegExp(components.cards.attributes.markers.pattern);
  const read = (markers) => markers.split('/').every((value, at) => value.trim() === '' || Object.keys(markerAttributes(markers, at + 1, !/^[v✓x✗]$/.test(value))).length > 0);
  for (const value of ['v', '✓', 'x', '✗', '1', '1.', '1)', '(1)', 'a)', 'A.', 'i', 'I.', 'α', 'aa', '1./a)', '1/1.1', '1/1.1/1.1.1', 'A./A.1', '(i)/(a)', 'v/x', '1//a']) {
    assert.match(value, list, value);
    assert.ok(read(value), `markerAttributes reads ${value}`);
  }
  for (const value of ['b', '2', 'vv', '1.b', '(1', '1))', 'check', ' 1', 'A-', '1.)']) assert.doesNotMatch(value, list, value);
  for (const value of ['v', 'x', '1', '1.', 'A.', '(i)', 'aa)']) assert.match(value, cards, value);
  for (const value of ['1/a', '1.1', 'v/x', 'Heading', 'headings', 'heading/1', ' heading']) assert.doesNotMatch(value, cards, value);
  // A timeline marked by its headings is the cards' own: a list has no heading to mark it by.
  assert.match('heading', cards);
  assert.doesNotMatch('heading', list);
  assert.match(told(components.cards.attributes.markers, 'years'), /markers cannot be ‘years’; write one marker, .*‘heading’ for steps/);
});

// The accordion alone says that it holds questions and answers, so that the core names those it draws as questions in the
// page's structured data, by the rules it draws them by (src/format/questions.js).
test('the accordion alone declares that it holds questions and answers', () => {
  assert.deepEqual(Object.keys(components).filter((name) => components[name].questions), ['accordion']);
});
