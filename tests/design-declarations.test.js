// The directives' declarations (src/directives/components.json), as a Konzilo site takes them by `componentsFrom`: held to
// the shape the core reads a component in (its src/format/components.js and src/astro/directives.js, restated here, since
// nothing here imports the core), to docs/spec/directives.md's table and Markdown, and to the package's exports, resolved
// as the core resolves a specifier, by Node's require() from the site.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import components from '../src/format/konzilo-components.json' with { type: 'json' };
import { markerAttributes } from '../src/format/konzilo-components/markers.js';
import { DIRECTIVES } from '../src/design/render/render.js';
import { DESIGN_COMPONENT_CHECKS, DESIGN_COMPONENTS_FROM, DESIGN_DIRECTIVE_ELEMENTS, DESIGN_DIRECTIVES, DESIGN_PRESENTATION_DECLARATIONS, DESIGN_PRESENTATIONS } from '../src/konzilo/index.js';
import { renderMarkdown } from './lib/design.js';

const repo = fileURLToPath(new URL('..', import.meta.url));
const NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const ATTRIBUTE = /^[a-z][a-zA-Z0-9]*$/;
const RESERVED = new Set(['id', 'class', 'content']);
const BODIES = { leaf: ['none', 'text'], container: ['blocks'] };
const TYPES = ['string', 'integer', 'boolean'];
// The core's elements: a component named as one that is no directive is the element `<name>-directive`.
const CORE_ELEMENTS = ['paragraph', 'heading', 'list', 'quote', 'code', 'table', 'footnotes', 'embed', 'image', 'gallery', 'post-list', 'form'];
const CORE_DIRECTIVES = ['post-list', 'form'];
// A label in the two languages the package gives its texts in, British English, which the core needs, and Swedish.
function assertLabel(label, at) {
  assert.deepEqual(Object.keys(label), ['en', 'sv'], at);
  for (const words of Object.values(label)) assert.ok(typeof words === 'string' && words !== '' && words.trim() === words, at);
}
const fits = (type, value) => (type === 'string' ? typeof value === 'string' : type === 'integer' ? Number.isInteger(value) : typeof value === 'boolean');

test('each declaration has the shape the core reads a component in', () => {
  assert.deepEqual(Object.keys(components), [...DIRECTIVES]);
  for (const [name, component] of Object.entries(components)) {
    assert.match(name, NAME, name);
    assert.ok(!CORE_DIRECTIVES.includes(name), `${name} is the core's own directive`);
    assert.deepEqual(Object.keys(component).filter((key) => !['label', 'form', 'body', 'attributes', 'reasons', 'questions'].includes(key)), [], name);
    // `questions`, true or left out, says that a container holds questions and answers (the core's format/components.js).
    if (Object.hasOwn(component, 'questions')) assert.ok(component.questions === true && component.form === 'container', name);
    assertLabel(component.label, name);
    assert.ok(BODIES[component.form]?.includes(component.body), `${name}: ${component.form} with ${component.body}`);
    for (const [attribute, setting] of Object.entries(component.attributes ?? {})) {
      const at = `${name}.${attribute}`;
      assert.match(attribute, ATTRIBUTE, at);
      assert.ok(!RESERVED.has(attribute), at);
      assert.deepEqual(Object.keys(setting).filter((key) => !['type', 'label', 'values', 'default', 'pattern', 'refusal', 'required'].includes(key)), [], at);
      assert.ok(TYPES.includes(setting.type), at);
      assertLabel(setting.label, at);
      if (setting.values) {
        assert.ok(setting.values.length > 0 && setting.values.every((value) => fits(setting.type, value)), at);
        assert.equal(new Set(setting.values).size, setting.values.length, at);
      }
      if (setting.pattern) assert.doesNotThrow(() => new RegExp(setting.pattern, 'u'), at);
      if (Object.hasOwn(setting, 'default')) {
        assert.ok(!setting.required, at);
        assert.ok(fits(setting.type, setting.default), at);
        if (setting.values) assert.ok(setting.values.includes(setting.default), at);
        if (setting.pattern && setting.default !== '') assert.match(String(setting.default), new RegExp(setting.pattern, 'u'), at);
      }
      // Each attribute that takes listed values or a pattern says why it refuses one, with the value.
      if (setting.values || setting.pattern) assert.match(setting.refusal ?? '', /\{value\}/, at);
    }
  }
  // A hero's Surface and height have no default: left out, each is the design's own.
  assert.equal(Object.hasOwn(components.hero.attributes.surface, 'default'), false);
  assert.equal(Object.hasOwn(components.hero.attributes.height, 'default'), false);
  // A Surface's Swedish word is the glossary's, platta (GLOSSARY.md, Surface; names.md, Naming principles).
  for (const name of ['hero', 'section']) assert.deepEqual(components[name].attributes.surface.label, { en: 'Surface', sv: 'Platta' }, name);
});

// A section's alignment (issue #32; directives.md, A centred section): `center`, or `start` where it is left out. The
// core refuses any other value with the declaration's refusal, the value in it (konzilo-build.test.js runs the core's
// own check where the core is at hand); here the declaration itself, so the suite holds it without the core.
test('a section takes align start or center, start where it is left out, and refuses any other value by name', () => {
  const { align } = components.section.attributes;
  assert.equal(align.type, 'string');
  assert.deepEqual(align.values, ['start', 'center']);
  assert.equal(align.default, 'start');
  assert.equal(align.refusal.replaceAll('{value}', 'middle'), 'A section\'s alignment is start or center, and start where this is left out, not middle.');
});

// A section's type (issue #51; directives.md, A call to action): `cta`, or an ordinary section where it is left out.
test('a section takes the type cta, none where it is left out, and refuses any other by name', () => {
  const { type } = components.section.attributes;
  assert.equal(type.type, 'string');
  assert.deepEqual(type.label, { en: 'Type', sv: 'Typ' });
  assert.deepEqual(type.values, ['cta']);
  assert.equal(Object.hasOwn(type, 'default'), false);
  assert.equal(type.refusal.replaceAll('{value}', 'banner'), 'A section\'s type is cta, a call to action, not banner. Leave the type out for an ordinary section.');
});

// A styled list's types (directives.md, `list`), key figures among them since issue #48.
test('a styled list takes the types description, values, logos, actions and figures, and refuses any other by name', () => {
  const { type } = components.list.attributes;
  assert.deepEqual(type.values, ['description', 'values', 'logos', 'actions', 'figures']);
  assert.equal(Object.hasOwn(type, 'default'), false);
  assert.equal(type.refusal.replaceAll('{value}', 'numbers'), 'A styled list is description, values, logos, actions or figures, not numbers. Leave the type out for a list with the design\'s bullets or markers.');
});

// A logo's colours where it stands (issue #52; directives.md, `hero` and `type="logos"`): `one` or `own`, and the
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
  assert.equal(logoColors.refusal.replaceAll('{value}', 'two'), 'An opening\'s logo is drawn in one colour, one, or in its own colours, as its file has them, own, not two. Leave it out for the design\'s own.');
  assert.equal(colors.refusal.replaceAll('{value}', 'two'), 'A styled list of logos draws them in one colour, one, or in their own colours, as their files have them, own, not two. Leave it out for the design\'s own.');
});

// Cards' types (directives.md, `cards`), people's cards among them since issue #49.
test('cards take the types navigation and people, and refuse any other by name', () => {
  const { type } = components.cards.attributes;
  assert.deepEqual(type.label, { en: 'Type', sv: 'Typ' });
  assert.deepEqual(type.values, ['navigation', 'people']);
  assert.equal(Object.hasOwn(type, 'default'), false);
  assert.equal(type.refusal.replaceAll('{value}', 'team'), 'Cards are of the type navigation or people, or of none, not team.');
});

test('only the list is named as an element of the core\'s, so its element is list-directive', () => {
  const elements = Object.keys(components).map((name) => (CORE_ELEMENTS.includes(name) ? `${name}-directive` : name));
  assert.deepEqual(elements, ['hero', 'section', 'aside', 'list-directive', 'cards', 'accordion', 'tabs', 'toc', 'choice', 'eyebrow', 'small', 'breadcrumbs']);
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
  assert.equal(components.cards.attributes.markers.refusal.replaceAll('{value}', 'years'), 'Cards take one marker: v or ✓ for a check, x or ✗ for a cross, a numbering, 1, a, A, i, I, α or aa, with a full stop or a bracket after it, or in brackets, or heading for steps marked by their headings, such as years. years is none of those.');
});

test('the exports a site names resolve from the site, as the core finds a package specifier', () => {
  const require = createRequire(join(repo, 'package.json'));
  assert.equal(DESIGN_COMPONENTS_FROM, '@kntnt/konzilo-design/directives/components.json');
  assert.equal(DESIGN_COMPONENT_CHECKS, '@kntnt/konzilo-design/directives/checks');
  assert.equal(require.resolve(DESIGN_COMPONENTS_FROM), join(repo, 'src/directives/components.json'));
  assert.equal(require.resolve(DESIGN_COMPONENT_CHECKS), join(repo, 'src/directives/checks.js'));
  assert.deepEqual(Object.keys(DESIGN_DIRECTIVES), Object.keys(components));
  for (const [name, specifier] of Object.entries(DESIGN_DIRECTIVES)) {
    const file = require.resolve(specifier);
    assert.match(readFileSync(file, 'utf8'), new RegExp(`renderDirective\\('${name}'`), name);
  }
  assert.deepEqual(Object.keys(DESIGN_PRESENTATIONS), ['cards', 'featured', 'filtered', 'rows']);
  for (const [name, specifier] of Object.entries(DESIGN_PRESENTATIONS)) assert.match(readFileSync(require.resolve(specifier), 'utf8'), new RegExp(`presentationHtml\\('${name}'`), name);
});

test('what a site description names the directives and declares the presentations by is the package\'s, for each it registers', () => {
  // Every directive stands in a page's bands, by its element: the list's is `list-directive`, since the core's list is `list`.
  const element = (name) => (CORE_ELEMENTS.includes(name) ? `${name}-directive` : name);
  assert.deepEqual(DESIGN_DIRECTIVE_ELEMENTS.bands, Object.keys(DESIGN_DIRECTIVES).map(element));
  assert.deepEqual(DESIGN_DIRECTIVE_ELEMENTS.column, ['aside', 'list-directive', 'accordion', 'tabs', 'choice', 'small']);
  for (const one of DESIGN_DIRECTIVE_ELEMENTS.column) assert.ok(DESIGN_DIRECTIVE_ELEMENTS.bands.includes(one), one);
  // A presentation is declared for each the package registers, with its label and the options its component reads.
  assert.deepEqual(Object.keys(DESIGN_PRESENTATION_DECLARATIONS), Object.keys(DESIGN_PRESENTATIONS));
  for (const [name, declaration] of Object.entries(DESIGN_PRESENTATION_DECLARATIONS)) assert.equal(typeof declaration.label, 'string', name);
  assert.deepEqual(DESIGN_PRESENTATION_DECLARATIONS.filtered.options, { filters: { label: 'Filters', type: 'string', control: 'text' } });
  assert.deepEqual(Object.keys(DESIGN_PRESENTATION_DECLARATIONS.rows.options), ['pictures', 'group']);
  assert.ok(Object.isFrozen(DESIGN_PRESENTATION_DECLARATIONS.rows.options.group.options), 'no site changes the package\'s');
  // konzilo.md shows the same declarations.
  const konzilo = readFileSync(join(repo, 'docs/spec/konzilo.md'), 'utf8');
  const shown = JSON.parse(/```json\n(\{\n  "componentsFrom"[\s\S]*?)\n```/.exec(konzilo)[1]);
  assert.deepEqual(shown.presentations, DESIGN_PRESENTATION_DECLARATIONS);
  assert.deepEqual(shown.types.page.elements.slice(-DESIGN_DIRECTIVE_ELEMENTS.bands.length), DESIGN_DIRECTIVE_ELEMENTS.bands);
});

// The accordion alone says that it holds questions and answers, so that the core names those it draws as questions in the
// page's structured data, by the rules it draws them by (directives.md, `accordion`; the core's format/questions.js).
test('the accordion alone declares that it holds questions and answers', () => {
  assert.deepEqual(Object.keys(components).filter((name) => components[name].questions), ['accordion']);
});

// docs/spec/directives.md, The declarations: a row for each directive, its element, form and body, label and attributes.
const doc = readFileSync(join(repo, 'docs/spec/directives.md'), 'utf8');

test('directives.md\'s table of declarations is components.json\'s', () => {
  const lines = doc.slice(doc.indexOf('| Directive | Element |')).split('\n');
  const table = lines.slice(2, lines.findIndex((line) => !line.startsWith('|')));
  const rows = Object.fromEntries(table.map((line) => {
    const cells = line.split(' | ').map((cell) => cell.replace(/^\| ?| ?\|$/g, ''));
    return [cells[0].replaceAll('`', ''), cells];
  }));
  assert.deepEqual(Object.keys(rows), Object.keys(components));
  for (const [name, component] of Object.entries(components)) {
    const [, element, form, label, attributes] = rows[name];
    assert.equal(element, `\`${CORE_ELEMENTS.includes(name) ? `${name}-directive` : name}\``, name);
    assert.equal(form, `${component.form}, ${component.body}`, name);
    assert.equal(label, `${component.label.en}, *${component.label.sv}*`, name);
    const named = [...attributes.matchAll(/`([a-zA-Z]+)`:/g)].map((match) => match[1]);
    assert.deepEqual(named, Object.keys(component.attributes ?? {}), name);
    for (const [attribute, setting] of Object.entries(component.attributes ?? {})) {
      const cell = attributes.slice(attributes.indexOf(`\`${attribute}\`:`)).split(';')[0];
      for (const value of setting.values ?? []) assert.ok(cell.includes(`\`${value}\``), `${name}.${attribute}: ${value}`);
      assert.ok(Object.hasOwn(setting, 'default') ? cell.includes(`default \`${setting.default}\``) : /no default/.test(cell) || !setting.values, `${name}.${attribute}: its default`);
    }
    if (!component.attributes) assert.equal(attributes, 'none', name);
  }
});

test('the Markdown directives.md gives each directive reads and draws without a warning', () => {
  const examples = [...doc.matchAll(/```markdown\n([\s\S]*?)```/g)].map((match) => match[1]);
  assert.ok(examples.length >= 12, `${examples.length} examples`);
  for (const markdown of examples) {
    const warnings = [];
    const html = renderMarkdown(markdown, { warn: (message) => warnings.push(message), breadcrumbs: [{ name: 'Home', href: '/' }, { name: 'Guides', href: '/guides/' }, { name: 'A page', href: '/guides/a/' }] });
    assert.deepEqual(warnings, [], markdown);
    assert.doesNotMatch(html, /data-directive="(?!post-list|form)/, `every directive of the package's is drawn: ${markdown}`);
  }
});
