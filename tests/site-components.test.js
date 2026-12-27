// A site's own components: the directives its site description declares under
// `components`, read into the rule data its bodies are read against, held to their
// attributes, written back in the exact form with their blocks or their label, and
// checked for what they hold by the site's own module, `componentChecks`.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { handsFor, refusalsOf } from '../src/cms/body/check.js';
import { useComponents } from '../src/cms/body/components.js';
import { cmsConfig } from '../src/cms/config.js';
import { ACT_NAMES } from '../src/format/acts.js';
import { withComponents } from '../src/format/components.js';
import rules from '../src/format/rules.json' with { type: 'json' };
import { componentChecksOf } from '../src/intake/component-checks.js';
import { reader } from '../src/intake/reader.js';
import { siteDescription, siteRules } from '../src/site-description.js';
import { partsIn } from '../src/refusals.js';
import { contentFormat, markedExamples } from './lib/content-format.js';
import { everyElement, pageFile, pagePath, pageSource, run, written } from './lib/intake.js';

const components = {
  'site-section': {
    label: 'Section',
    form: 'container',
    body: 'blocks',
    attributes: {
      surface: { type: 'string', label: 'Surface', values: ['page', 'raised'], default: 'page' },
      anchor: { type: 'string', label: 'Anchor', default: '', pattern: '^[a-z-]*$', refusal: '"{value}" is no anchor; write lowercase letters and hyphens' },
    },
  },
  'site-eyebrow': { label: 'Eyebrow', form: 'leaf', body: 'text' },
  'site-breadcrumbs': { label: 'Breadcrumbs', form: 'leaf', body: 'none' },
  'site-list': { label: 'Series', form: 'container', body: 'blocks', attributes: { type: { type: 'string', values: ['', 'logos'], default: '' } } },
};
const own = (extra = {}) => ({
  ...everyElement,
  components,
  types: { page: { ...everyElement.types.page, elements: [...everyElement.types.page.elements, 'site-section', 'site-eyebrow', 'site-breadcrumbs', 'site-list'] } },
  ...extra,
});

const out = (body, site = own(), options = {}) => {
  const result = run({ [pagePath]: pageSource(body) }, site, options);
  return { refusals: result.refusals.map((one) => one.message), text: written(result)[pagePath.replace(/[^/]+$/, 'hello-world.md')] };
};

// A site that declares nothing of components, whose page takes some of Konzilo's.
const withKonzilos = (extra = {}) => ({
  ...everyElement,
  types: { page: { ...everyElement.types.page, elements: [...everyElement.types.page.elements, 'hero', 'section', 'list-directive', 'cards', 'eyebrow'] } },
  ...extra,
});

describe("Konzilo's own components", () => {
  test('are every site\'s, each by its name, with its label in both languages and its check\'s texts', () => {
    const { components: had } = siteDescription(everyElement);
    assert.deepEqual(Object.keys(had), ['hero', 'section', 'aside', 'callout', 'sidenote', 'list', 'cards', 'accordion', 'tabs', 'toc', 'choice', 'eyebrow', 'small', 'breadcrumbs']);
    assert.deepEqual(had.section.label, { en: 'Section', sv: 'Sektion' });
    assert.equal(had.list.element, 'list-directive');
    assert.ok(Object.keys(had.cards.reasons).length > 0);
    assert.equal(siteRules(siteDescription(everyElement)).elements.hero.directive.name, 'hero');
    assert.equal(siteRules(null).elements.hero.directive.name, 'hero');
  });

  test('stand in the body of a type that takes them, written in the exact form, and in no other', () => {
    const { refusals, text } = out('::::hero{height="half"}\n\n::eyebrow[Rooftop *solar*]\n\n## Power from your own roof\n\n:::list{type="actions"}\n- [Book a visit](https://example.com/visit/)\n:::\n\n::::', withKonzilos());
    assert.deepEqual(refusals, []);
    assert.equal(text, pageFile('::::hero{height="half"}\n\n::eyebrow[Rooftop _solar_]\n\n## Power from your own roof\n\n:::list{type="actions"}\n\n- [Book a visit](https://example.com/visit/)\n\n:::\n\n::::'));
    assert.ok(out(':::aside\nBeside\n:::', withKonzilos()).refusals.some((one) => /cannot hold a? ?fact box|cannot hold aside/.test(one)));
  });

  test('are held to their declarations and to Konzilo\'s check, with no module of the site\'s', () => {
    assert.ok(out(':::hero{height="tall"}\nWords\n:::', withKonzilos()).refusals.some((one) => /tall/.test(one)));
    const { refusals: [refusal, ...rest] } = run({ [pagePath]: pageSource('Before\n\n:::list\nNo list\n:::') }, withKonzilos());
    assert.deepEqual(rest, []);
    assert.equal(refusal.name, 'no-list');
    assert.equal(refusal.block.path, '2');
    assert.deepEqual(refusal.acts, [{ act: 'add', path: '2', block: 'list', at: 'end' }]);
    for (const language of ['en', 'sv']) for (const part of Object.values(partsIn(language, refusal))) assert.ok(part.length > 0, language);
    assert.notEqual(partsIn('sv', refusal).what, partsIn('en', refusal).what);
  });

  test('take labels of the site\'s over their own, by language, and texts over their reasons\'', () => {
    const site = siteDescription(withKonzilos({ componentLabels: { hero: { label: { sv: 'Toppen' }, attributes: { height: { label: 'Size' } } }, list: { reasons: { 'no-list': { how: { sv: 'Lägg till en lista.' } } } } } }));
    assert.deepEqual(site.components.hero.label, { en: 'Hero', sv: 'Toppen' });
    assert.equal(site.components.hero.attributes.height.label, 'Size');
    assert.equal(site.components.list.reasons['no-list'].how.sv, 'Lägg till en lista.');
    assert.deepEqual(siteDescription(withKonzilos()).components.hero.label, { en: 'Hero', sv: 'Hjältesektion' });
    assert.throws(() => siteDescription(withKonzilos({ componentLabels: { banner: { label: 'Banner' } } })), /componentLabels\.banner: Konzilo has no component banner; a component of the site's own has its labels where it is declared, under components/);
    assert.throws(() => siteDescription(withKonzilos({ componentLabels: { hero: { attributes: { width: { label: 'Width' } } } } })), /componentLabels\.hero\.attributes\.width: Konzilo's hero has no attribute width/);
  });

  test('take a label of the site\'s for a value, over Konzilo\'s own, in the languages it gives', () => {
    const site = siteDescription(withKonzilos({ componentLabels: { section: { attributes: { align: { valueLabels: { start: { en: 'Right' }, center: 'Mitt' } } } } } }));
    const { align } = site.components.section.attributes;
    assert.deepEqual(align.valueLabels, { start: { en: 'Right', sv: 'Vänster' }, center: 'Mitt' });
    assert.deepEqual([align.label, align.values], [{ en: 'Alignment', sv: 'Justering' }, ['start', 'center']]);
  });

  for (const [what, labels, problem] of [
    ['texts for a reason a component of Konzilo\'s does not have', { list: { reasons: { 'no-such': { short: 'None' } } } }, /componentLabels\.list\.reasons\.no-such: Konzilo's list has no reason no-such/],
    ['a text of a reason that is none of its texts', { list: { reasons: { 'no-list': { why: 'Because' } } } }, /componentLabels\.list\.reasons\.no-list\.why: is not part of the texts of a reason of one of Konzilo's components; it takes short, what, how/],
    ['a text of a reason in a language the interface does not come in', { list: { reasons: { 'no-list': { how: { xx: 'Fill it.' } } } } }, /componentLabels\.list\.reasons\.no-list\.how\.xx: xx is not a language Konzilo's interface comes in/],
    ['a label for a value a setting of Konzilo\'s does not take', { section: { attributes: { align: { valueLabels: { middle: 'Middle' } } } } }, /componentLabels\.section\.attributes\.align\.valueLabels\.middle: Konzilo's section does not take the value middle for align/],
    ['labels of values that are no object of them', { section: { attributes: { align: { valueLabels: 'Middle' } } } }, /componentLabels\.section\.attributes\.align\.valueLabels: must be an object/],
    ['more than labels', { hero: { form: 'leaf' } }, /componentLabels\.hero\.form: is not part of the labels of one of Konzilo's components/],
    ['a label that is no text', { hero: { label: 42 } }, /componentLabels\.hero\.label: must be a non-empty string/],
    ['a label in a language the interface does not come in', { hero: { label: { xx: 'Hero' } } }, /componentLabels\.hero\.label\.xx: xx is not a language Konzilo's interface comes in/],
  ]) {
    test(`are given labels alone, and refuse ${what}`, () => {
      assert.throws(() => siteDescription(withKonzilos({ componentLabels: labels })), problem);
    });
  }

  test('come with its presentations of a post list, before the site\'s own, one declared by the name of Konzilo\'s being the site\'s', () => {
    const { presentations } = siteDescription(everyElement);
    assert.deepEqual(Object.keys(presentations), ['cards', 'featured', 'filtered', 'rows', 'list']);
    assert.deepEqual(presentations.rows.label, { en: 'Rows', sv: 'Rader' });
    assert.deepEqual(presentations.rows.options.map(({ name }) => name), ['pictures', 'group']);
    const own = siteDescription({ ...everyElement, presentations: { cards: { label: 'Our cards', options: { columns: { label: 'Columns', type: 'integer', control: 'number' } } } } }).presentations;
    assert.equal(own.cards.label, 'Our cards');
    assert.deepEqual(own.cards.options.map(({ name }) => name), ['columns']);
  });
});

describe('the site description', () => {
  test('reads each component of the site\'s own, by its name, beside Konzilo\'s', () => {
    const site = siteDescription(own());
    for (const name of Object.keys(components)) assert.equal(site.components[name].label, components[name].label, name);
    assert.equal(site.components['site-list'].element, 'site-list');
    assert.equal(site.components['site-section'].element, 'site-section');
    const ruled = siteRules(site);
    assert.equal(ruled.elements['site-list'].directive.name, 'site-list');
    assert.deepEqual(ruled.elements.list, rules.elements.list);
    assert.ok(ruled.elements.hero.inner.includes('site-list'), 'one of Konzilo\'s holds the site\'s');
    assert.ok(ruled.elements['site-section'].inner.includes('cards'), 'and one of the site\'s Konzilo\'s');
    assert.ok(ruled.elements['site-section'].inner.includes('site-eyebrow'));
    assert.deepEqual(ruled.elements['site-eyebrow'].inline, rules.elements.heading.inline);
  });

  test('refuses a type that names a component the site does not declare', () => {
    assert.throws(() => siteDescription({ ...everyElement, types: { page: { ...everyElement.types.page, elements: ['paragraph', 'banner'] } } }), /types\.page\.elements: the core cannot publish the element "banner"/);
  });

  for (const [what, declared, problem] of [
    ['a component whose name does not begin with site-', { booking: { label: 'Booking', form: 'leaf', body: 'none' } }, /components\.booking: the name of a component of the site's own begins with site-, which no name of Konzilo's does: name it site-booking, here, in elements, in konzilo\(\{ directives \}\) and, by a migration step, in the posts that hold it/],
    ['a component named as one of Konzilo\'s', { hero: { label: 'Hero', form: 'container', body: 'blocks' } }, /components\.hero: hero is Konzilo's own, which every site has: leave it out, or name a component of the site's own site-hero/],
    ['a component named as the core\'s own directive', { form: { label: 'Form', form: 'leaf', body: 'none' } }, /components\.form: form is Konzilo's own, which every site has: leave it out, or name a component of the site's own site-form/],
    ['a name that is no directive\'s', { Big: { label: 'Big', form: 'leaf', body: 'none' } }, /components\.Big: a component's name is lowercase letters/],
    ['a container with a text body', { 'site-box': { label: 'Box', form: 'container', body: 'text' } }, /components\.site-box\.body: a container's body is blocks/],
    ['a component without a label', { 'site-box': { form: 'container', body: 'blocks' } }, /components\.site-box\.label: must be a non-empty string, or one by interface language/],
    ['an attribute required and with a default', { 'site-box': { label: 'Box', form: 'container', body: 'blocks', attributes: { tone: { type: 'string', required: true, default: 'x' } } } }, /components\.site-box\.attributes\.tone: is required, or has a default, not both/],
    ['a default that is none of the values', { 'site-box': { label: 'Box', form: 'container', body: 'blocks', attributes: { tone: { type: 'string', values: ['a'], default: 'b' } } } }, /components\.site-box\.attributes\.tone\.default: must be one of its values/],
    ['a pattern that is no regular expression', { 'site-box': { label: 'Box', form: 'container', body: 'blocks', attributes: { tone: { type: 'string', pattern: '(' } } } }, /components\.site-box\.attributes\.tone\.pattern: must be a regular expression/],
    ['an attribute named as the prop that holds the place a component is rendered in', { 'site-box': { label: 'Box', form: 'container', body: 'blocks', attributes: { place: { type: 'string' } } } }, /components\.site-box\.attributes\.place: an attribute's name is in camelCase, and not id, class, content or place/],
    ['labels of values that are no object of them', { 'site-box': { label: 'Box', form: 'container', body: 'blocks', attributes: { tone: { type: 'string', values: ['a'], valueLabels: ['A'] } } } }, /components\.site-box\.attributes\.tone\.valueLabels: must be an object of the labels of its values, by each value/],
    ['a label for a value an attribute does not take', { 'site-box': { label: 'Box', form: 'container', body: 'blocks', attributes: { tone: { type: 'string', values: ['a'], valueLabels: { b: 'B' } } } } }, /components\.site-box\.attributes\.tone\.valueLabels\.b: is none of its values/],
    ['labels of values for an attribute that lists none', { 'site-box': { label: 'Box', form: 'container', body: 'blocks', attributes: { tone: { type: 'string', valueLabels: { b: 'B' } } } } }, /components\.site-box\.attributes\.tone\.valueLabels\.b: is none of its values/],
    ['a value\'s label by language that gives no British English', { 'site-box': { label: 'Box', form: 'container', body: 'blocks', attributes: { tone: { type: 'string', values: ['a'], valueLabels: { a: { sv: 'A' } } } } } }, /components\.site-box\.attributes\.tone\.valueLabels\.a: gives no en/],
    ['a key a component does not take', { 'site-box': { label: 'Box', form: 'container', body: 'blocks', look: 'wide' } }, /components\.site-box\.look: is no key of a component/],
  ]) {
    test(`refuses ${what}`, () => {
      assert.throws(() => siteDescription({ ...everyElement, components: declared }), problem);
    });
  }

  test('takes componentChecks as a module of the site\'s own files, and only with components of the site\'s own to check', () => {
    assert.equal(siteDescription(own({ componentChecks: 'checks/components.js' })).componentChecks, 'checks/components.js');
    assert.equal(siteDescription(own()).componentChecks, null);
    for (const path of ['/etc/checks.js', '../checks.js', 'checks.json', '@example']) {
      assert.throws(() => siteDescription(own({ componentChecks: path })), /componentChecks: must be the path of a JavaScript module in the site repository, from its root, such as component-checks\.js$/m, path);
    }
    assert.throws(() => siteDescription(own({ componentChecks: '@example/design/directives/checks' })), /componentChecks: @example\/design\/directives\/checks is a package's module, and Konzilo checks its own components itself: name a module of the site's own files, such as component-checks\.js, which checks the site's own, or leave componentChecks out/);
    assert.throws(() => siteDescription({ ...everyElement, componentChecks: 'checks.js' }), /componentChecks: checks what the site's own components hold, and the site declares none under components/);
  });

  test('refuses componentsFrom, since Konzilo has the components itself', () => {
    for (const from of ['@example/design/directives/components.json', 'design/components.json', 42]) {
      assert.throws(() => siteDescription({ ...everyElement, componentsFrom: from }), (error) => {
        assert.deepEqual(error.message.split('\n').slice(1), ['  componentsFrom: Konzilo has the components itself, hero, section and the rest, on every site: leave componentsFrom out, and declare a component of the site\'s own under components, by a name that begins with site-']);
        return true;
      });
    }
  });

  test('gives the editor the components in Konzilo\'s own part of its configuration, their labels in its language', () => {
    const editor = (site) => cmsConfig(siteDescription(site), { site: 'https://example.com', forgejo: 'https://git.example.com', repository: 'site/source', clientId: 'id' }).konzilo.components;
    // Without their reasons' texts, which each refusal carries to whoever shows it.
    const given = editor(own({ components: { ...components, 'site-list': { ...components['site-list'], reasons: { 'no-list': { short: 'No list', what: 'A series holds one list.', how: 'Add a list.' } } } } }));
    const { reasons, ...series } = siteDescription(own()).components['site-list'];
    assert.deepEqual(given['site-list'], series);
    assert.equal(given.hero.label, 'Hero');
    const swedish = editor({ ...everyElement, language: 'sv_SE' });
    assert.equal(swedish.hero.label, 'Hjältesektion');
    assert.equal(swedish.hero.attributes.height.label, 'Höjd');
    assert.deepEqual([swedish.callout.label, swedish.callout.attributes.style.label, swedish.sidenote.label], ['Meddelanderuta', 'Stil', 'Marginalnot']);
    assert.equal(Object.keys(swedish).length, 14);
  });

  test('gives the editor a value\'s label in its language, one text or one by language, and none where the site gives none', () => {
    const booking = {
      label: 'Booking', form: 'container', body: 'blocks',
      attributes: {
        room: { type: 'string', values: ['any', 'large', 'b-12'], valueLabels: { any: { en: 'Any room', sv: 'Vilket rum som helst' }, large: 'XL' }, default: 'any' },
        seats: { type: 'integer', values: [2, 4], valueLabels: { 2: { en: 'Two', sv: 'Två' } } },
        day: { type: 'string', values: ['monday'] },
      },
    };
    const site = own({ components: { ...components, 'site-booking': booking } });
    const room = (language) => cmsConfig(siteDescription({ ...site, language }), { site: 'https://example.com', forgejo: 'https://git.example.com', repository: 'site/source', clientId: 'id' }).konzilo.components['site-booking'].attributes;
    assert.deepEqual([room('en_GB').room.values, room('en_GB').room.valueLabels], [['any', 'large', 'b-12'], { any: 'Any room', large: 'XL' }]);
    assert.deepEqual([room('sv_SE').room.valueLabels, room('sv_SE').seats.valueLabels], [{ any: 'Vilket rum som helst', large: 'XL' }, { 2: 'Två' }]);
    assert.equal(Object.hasOwn(room('en_GB').day, 'valueLabels'), false);
    // A label is the editor's alone: a body is read against the values.
    assert.deepEqual(siteRules(siteDescription(site)).elements['site-booking'].directive.attributes.room, { type: 'string', values: ['any', 'large', 'b-12'], default: 'any' });
  });

  test('reads the texts of a component\'s reasons, each a short name, what is wrong and what to do, one text or one by language', () => {
    const reasons = {
      'no-list': { short: 'No list', what: { en: 'A series holds one list, and this holds none.', sv: 'En serie har en lista, och den här har ingen.' }, how: 'Add a list.' },
    };
    const site = siteDescription(own({ components: { ...components, 'site-list': { ...components['site-list'], reasons } } }));
    assert.deepEqual(site.components['site-list'].reasons, reasons);
    assert.deepEqual(site.components['site-section'].reasons, {});
  });

  for (const [what, reasons, problem] of [
    ['reasons that are no object', ['no-list'], /components\.site-list\.reasons: must be an object of the texts of the component's reasons, by each reason's name/],
    ['a reason by a name that is none', { 'No list': { short: 'a', what: 'b', how: 'c' } }, /components\.site-list\.reasons\.No list: a reason's name is lowercase letters, digits and hyphens, starting with a letter/],
    ['a reason with no short name', { 'no-list': { what: 'b', how: 'c' } }, /components\.site-list\.reasons\.no-list\.short: must be a non-empty string, or one by interface language/],
    ['a reason whose text by language gives no British English', { 'no-list': { short: 'a', what: { sv: 'b' }, how: 'c' } }, /components\.site-list\.reasons\.no-list\.what: gives no en/],
    ['a reason with a key that is none of its texts', { 'no-list': { short: 'a', what: 'b', how: 'c', why: 'd' } }, /components\.site-list\.reasons\.no-list\.why: is no text of a reason; it takes short, what, how/],
  ]) {
    test(`refuses ${what}`, () => {
      assert.throws(() => siteDescription(own({ components: { ...components, 'site-list': { ...components['site-list'], reasons } } })), problem);
    });
  }

  test('leaves the core\'s rule data as it is', () => {
    const before = JSON.stringify(rules);
    withComponents(rules, siteDescription(own()).components);
    assert.equal(JSON.stringify(rules), before);
  });
});

describe('a body', () => {
  test('writes a container with its blocks, its fence a colon longer than the longest inside, and reads it back', () => {
    const body = '::site-breadcrumbs\n\n:::::site-section{surface="raised" anchor="hours"}\n\n::site-eyebrow[Opening *hours*]\n\n## Every day\n\n:::site-list\n- From 10 to 18\n:::\n\n:::::';
    const { refusals, text } = out(body);
    assert.deepEqual(refusals, []);
    assert.equal(text, pageFile('::site-breadcrumbs\n\n::::site-section{surface="raised" anchor="hours"}\n\n::site-eyebrow[Opening _hours_]\n\n## Every day\n\n:::site-list\n\n- From 10 to 18\n\n:::\n\n::::'));
    assert.equal(out(text.replace(/^---[\s\S]*?---\n\n/, '').trimEnd()).text, text);
  });

  test('leaves an attribute at its default out, and writes an empty container closed at once', () => {
    const { refusals, text } = out(':::site-section{surface="page"}\n:::');
    assert.deepEqual(refusals, []);
    assert.equal(text, pageFile(':::site-section\n:::'));
  });

  test('takes an image inside a container, as at the top of the body', () => {
    const result = run({ [pagePath]: pageSource(':::site-section\n\n![A lantern](media/lantern.jpg)\n\n:::'), 'media/lantern.jpg': Buffer.from('x') }, own());
    assert.deepEqual(result.refusals.filter((one) => !/lantern/.test(one.message)).map((one) => one.message), []);
  });

  for (const [what, body, reason] of [
    ['a value a component does not take', ':::site-section{surface="dark"}\nText\n:::', /the site cannot publish the setting ‘surface’ with the value ‘dark’/],
    ['a value against its pattern, in the site\'s words', ':::site-section{anchor="Hours"}\nText\n:::', /"Hours" is no anchor; write lowercase letters and hyphens/],
    ['a label on a component with no text', '::site-breadcrumbs[Home]', /the site cannot publish the directive site-breadcrumbs with a label/],
    ['a leaf written as a container', ':::site-eyebrow\nText\n:::', /the site writes the directive site-eyebrow as ::site-eyebrow, on a line of its own/],
  ]) {
    test(`refuses ${what}`, () => {
      const { refusals } = out(body);
      assert.ok(refusals.some((one) => reason.test(one)), refusals.join('\n'));
    });
  }

  test('refuses an element inside a container that the type does not take', () => {
    const site = own();
    site.types = { page: { ...site.types.page, elements: site.types.page.elements.filter((element) => element !== 'code') } };
    const { refusals } = out(':::site-section\n\n```\ncode\n```\n\n:::', site);
    assert.ok(refusals.some((one) => /cannot hold a code block/.test(one)), refusals.join('\n'));
  });

  test('refuses a component a type does not take', () => {
    const site = own();
    site.types = { page: { ...site.types.page, elements: everyElement.types.page.elements.concat('site-section') } };
    const { refusals } = out('::site-eyebrow[Hello]', site);
    assert.ok(refusals.some((one) => /cannot hold eyebrow;/.test(one)), refusals.join('\n'));
  });
});

describe("the site's check of what its components hold", () => {
  const folders = [];
  after(() => {
    for (const folder of folders) rmSync(folder, { recursive: true, force: true });
  });
  const checksIn = (source) => {
    const folder = mkdtempSync(join(tmpdir(), `konzilo-component-checks-${process.pid}-`));
    folders.push(folder);
    writeFileSync(join(folder, 'checks.js'), source);
    return componentChecksOf(siteDescription(own({ componentChecks: 'checks.js' })), folder);
  };
  const ONE_LIST = 'export function componentProblems(name, attributes, blocks) {\n  if (name !== "site-list") return [];\n  return blocks.filter((block) => block.type === "list").length === 1 ? [] : ["a series holds one list"];\n}\n';

  test('refuses a post for each reason the check gives, with the blocks the container holds', async () => {
    const components = await checksIn(ONE_LIST);
    const site = own({ componentChecks: 'checks.js' });
    assert.deepEqual(out(':::site-list\n- One\n:::', site, { components }).refusals, []);
    assert.ok(out(':::site-list\nNo list\n:::', site, { components }).refusals.some((one) => /a series holds one list/.test(one)));
  });

  test('asks only of the site\'s own components', async () => {
    const asked = await checksIn('export function componentProblems(name) {\n  return [`asked of ${name}`];\n}\n');
    for (const konzilos of ['form', 'section', 'list']) assert.deepEqual(asked(konzilos, {}, []), []);
    assert.deepEqual(asked('site-section', {}, []), ['asked of site-section']);
  });

  test('breaks the check for a module with no function, or one that gives no list of reasons', async () => {
    await assert.rejects(checksIn('export const nothing = 1;\n'), /exports no function componentProblems/);
    const wrong = await checksIn('export function componentProblems() {\n  return "no";\n}\n');
    assert.throws(() => wrong('site-section', {}, []), /gives no list of reasons for site-section/);
  });

  // A site whose section declares the texts of three reasons, and a check that gives them by name.
  const raisedEmpty = {
    short: { en: 'Raised and empty', sv: 'Upphöjd och tom' },
    what: { en: 'A section on the surface ‘{surface}’ shows nothing while it is empty.', sv: 'En sektion med ytan ”{surface}” visar ingenting så länge den är tom.' },
    how: 'Add a block to the section, or take the surface out.',
  };
  const named = { ...components, 'site-section': { ...components['site-section'], reasons: { 'raised-empty': raisedEmpty } } };
  const checksOf = (source, declared = named) => {
    const folder = mkdtempSync(join(tmpdir(), `konzilo-component-checks-${process.pid}-`));
    folders.push(folder);
    writeFileSync(join(folder, 'checks.js'), source);
    const site = own({ components: declared, componentChecks: 'checks.js' });
    return componentChecksOf(siteDescription(site), folder).then((check) => ({ site, check }));
  };
  const refusalsOf = ({ site, check }, body) => run({ [pagePath]: pageSource(body) }, site, { components: check }).refusals;
  // The line of the source file a line of the body is on, below the page's four fields.
  const inFile = (line) => line + 6;

  test('takes a reason by name about a setting, with where it is written, its acts and its texts', async () => {
    const checked = await checksOf(`export function componentProblems(name, attributes, blocks) {
      if (name !== 'site-section' || attributes.surface !== 'raised' || blocks.length > 0) return [];
      return [{ name: 'raised-empty', values: { surface: attributes.surface }, attribute: 'surface', acts: [{ act: 'unset', attribute: 'surface' }] }];
    }`);
    const [refusal, ...rest] = refusalsOf(checked, 'Before\n\n:::site-section{surface="raised"}\n:::');
    assert.deepEqual(rest, []);
    const { post, file, ...about } = refusal;
    assert.deepEqual(about, {
      block: { path: '2', name: 'site-section' },
      line: inFile(3),
      attribute: 'surface',
      written: { line: inFile(3), column: 17, length: 16 },
      acts: [{ act: 'unset', path: '2', attribute: 'surface' }],
      name: 'raised-empty',
      values: { surface: 'raised' },
      texts: raisedEmpty,
      reason: 'A section on the surface ‘raised’ shows nothing while it is empty. Add a block to the section, or take the surface out.',
      message: `The page ‘Hello world’ (1a2b3c4d5e6f), block 2 (site-section), line ${inFile(3)}: A section on the surface ‘raised’ shows nothing while it is empty. Add a block to the section, or take the surface out.`,
    });
  });

  // A check that refuses each heading of a series within a section, naming it by its place among
  // the section's blocks, and says what would put it right: the heading on level 2, done to that
  // block, and a paragraph added before it, done to the series that holds it.
  const seriesHeading = { short: 'Heading in a series', what: 'A series in a section takes no heading, and this has ‘{heading}’.', how: 'Write it as a paragraph.' };
  const withSeries = { ...components, 'site-section': { ...components['site-section'], reasons: { 'series-heading': seriesHeading } } };
  const SERIES_HEADING = `export function componentProblems(name, attributes, blocks) {
    if (name !== 'site-section') return [];
    const reasons = [];
    blocks.forEach((block, at) => {
      if (block.type !== 'directive' || block.name !== 'site-list') return;
      block.children.forEach((inner, within) => {
        if (inner.type !== 'heading') return;
        const place = \`\${at + 1}.\${within + 1}\`;
        reasons.push({ name: 'series-heading', values: { heading: inner.children[0].value }, block: place, acts: [{ act: 'level', path: place, level: 2 }, { act: 'add', path: \`\${at + 1}\`, block: 'paragraph', at: within + 1 }] });
      });
    });
    return reasons;
  }`;

  test('takes a reason about a block two levels down, on that block\'s path, by its name and line, with its acts placed', async () => {
    const checked = await checksOf(SERIES_HEADING, withSeries);
    const [refusal, ...rest] = refusalsOf(checked, '::::site-section\n\nWords\n\n:::site-list\n\n- One\n\n### Deep\n\n:::\n\n::::');
    assert.deepEqual(rest, []);
    const { post, file, message, ...about } = refusal;
    assert.deepEqual(about, {
      block: { path: '1.2.2', name: 'heading' },
      line: inFile(9),
      acts: [{ act: 'level', path: '1.2.2', level: 2 }, { act: 'add', path: '1.2', block: 'paragraph', at: 2 }],
      name: 'series-heading',
      values: { heading: 'Deep' },
      texts: seriesHeading,
      reason: 'A series in a section takes no heading, and this has ‘Deep’. Write it as a paragraph.',
    });
    assert.match(message, /, block 1\.2\.2 \(heading\), line 15: A series in a section/);
  });

  test('stands a reason on the path of the block the check names, where the body holds blocks the check is not handed', async () => {
    const checked = await checksOf(SERIES_HEADING, withSeries);
    // An empty comment is a block of the body that shows nothing, so the model has none for it.
    const [refusal] = refusalsOf(checked, '::::site-section\n\n<!-- -->\n\n:::site-list\n\n<!-- -->\n\n<!-- -->\n\n### Deep\n\n- One\n\n:::\n\n::::');
    assert.deepEqual(refusal.block, { path: '1.2.3', name: 'heading' });
    assert.deepEqual(refusal.acts, [{ act: 'level', path: '1.2.3', level: 2 }, { act: 'add', path: '1.2', block: 'paragraph', at: 3 }]);
  });

  test('names a list\'s item, and an item of its own list, by their places', async () => {
    const itemReason = { short: 'Long step', what: 'The step ‘{step}’ is too long.', how: 'Shorten it.' };
    const checked = await checksOf(`export function componentProblems(name, attributes, blocks) {
      return name === 'site-list' ? [{ name: 'long-step', values: { step: 'Two' }, block: '1.2' }, { name: 'long-step', values: { step: 'Inner' }, block: '1.2.1' }] : [];
    }`, { ...components, 'site-list': { ...components['site-list'], reasons: { 'long-step': itemReason } } });
    const refusals = refusalsOf(checked, ':::site-list\n\n- One\n- Two\n  - Inner\n\n:::');
    assert.deepEqual(refusals.map(({ block, line }) => ({ block, line })), [
      { block: { path: '1.1.2', name: 'list' }, line: inFile(4) },
      { block: { path: '1.1.2.1', name: 'list' }, line: inFile(5) },
    ]);
  });

  for (const [what, reason, problem] of [
    ['with no name', '{ values: {} }', /gives a reason for site-section that the core cannot take: a reason's name is lowercase letters, digits and hyphens, starting with a letter, not undefined/],
    ['by a name of the core\'s catalogues', '{ name: "refusal.image-alt" }', /for site-section that the core cannot take: a reason's name is lowercase letters, digits and hyphens, starting with a letter, not "refusal\.image-alt"/],
    ['the component declares no texts for', '{ name: "no-texts" }', /for site-section that the core cannot take: the component declares no texts for the reason no-texts, under reasons/],
    ['with an act outside the closed set', '{ name: "raised-empty", values: { surface: "raised" }, acts: [{ act: "run", code: "alert(1)" }] }', /for site-section that the core cannot take: the reason raised-empty has an act the core cannot take: an act is one of set, unset, add, level, unmark, not "run"/],
    ['with an act that holds more than its kind does', '{ name: "raised-empty", values: { surface: "raised" }, acts: [{ act: "unset", attribute: "surface", then: () => {} }] }', /for site-section that the core cannot take: the reason raised-empty has an act the core cannot take: the act unset holds no then/],
    ['with an act done to a block the component does not hold', '{ name: "raised-empty", values: { surface: "raised" }, acts: [{ act: "level", path: "3", level: 2 }] }', /the reason raised-empty has an act the core cannot take: the act "level" is done to the block at "3", and the component holds no block there/],
    ['with a block added past the end of its container', '{ name: "raised-empty", values: { surface: "raised" }, acts: [{ act: "add", block: "heading", at: 4 }] }', /the reason raised-empty has an act the core cannot take: the act add puts a block at place 4 among 2/],
    ['with a block added that is no element of the site\'s', '{ name: "raised-empty", values: { surface: "raised" }, acts: [{ act: "add", block: "banner", at: "end" }] }', /the reason raised-empty has an act the core cannot take: the act add adds a banner, which is no block the component takes/],
    ['about a block the component does not hold', '{ name: "raised-empty", values: { surface: "raised" }, block: "2.1" }', /for site-section that the core cannot take: the reason raised-empty is about the block at "2\.1", and the component holds no block there/],
    ['about a block named by no place', '{ name: "raised-empty", values: { surface: "raised" }, block: 1 }', /for site-section that the core cannot take: the reason raised-empty is about the block at 1, and the component holds no block there/],
    ['whose values are no texts or numbers', '{ name: "raised-empty", values: { surface: ["raised"] } }', /for site-section that the core cannot take: the values of the reason raised-empty are an object of texts and numbers/],
    ['with a key that is none of a reason\'s', '{ name: "raised-empty", values: { surface: "raised" }, setting: "surface" }', /for site-section that the core cannot take: the reason raised-empty holds setting, and a reason holds name, values, attribute, block, acts/],
    ['that is neither a text nor an object', '42', /for site-section that the core cannot take: a reason is a text, or an object with its name/],
  ]) {
    test(`breaks the check for a reason ${what}, naming the component`, async () => {
      const { check } = await checksOf(`export function componentProblems() {\n  return [${reason}];\n}\n`);
      const blocks = [{ type: 'paragraph', children: [] }, { type: 'paragraph', children: [] }];
      assert.throws(() => check('site-section', {}, blocks), problem);
    });
  }

  // A site whose components declare settings of each type, one of them needed, and reasons with
  // and without a value to fill, and a body that holds a block of each kind an act is done to.
  const held = {
    ...components,
    'site-section': {
      ...components['site-section'],
      attributes: { ...components['site-section'].attributes, columns: { type: 'integer', label: 'Columns' }, wide: { type: 'boolean', label: 'Wide' }, tone: { type: 'string', label: 'Tone', values: ['calm', 'loud'], required: true } },
      reasons: {
        'wrong-look': { short: 'Wrong look', what: 'The section cannot be drawn so.', how: 'Change it.' },
        'raised-empty': raisedEmpty,
        'too-many': { short: 'Too many', what: { en: 'The section holds too many blocks.', sv: 'Sektionen har {count} block, vilket är för många.' }, how: 'Take some out.' },
      },
    },
  };
  const HELD = [
    '::::site-section{tone="calm"}',
    'Words with **weight**.',
    '## A heading',
    ':::site-list{type="logos"}\n\n- One\n\n:::',
    '::site-eyebrow[A label]',
    '::site-breadcrumbs',
    '```\ncode\n```',
    '::form{name="contact"}',
    '::post-list{type="page" presentation="cards" heading="H"}',
    '::::',
  ].join('\n\n');
  const heldSite = {
    forms: { contact: everyElement.forms.contact, booking: { label: 'Book a call', fields: [{ name: 'email', label: 'Email', kind: 'email', required: true }] } },
    presentations: { ...everyElement.presentations, cards: { label: 'Cards', options: { size: { label: 'Size', type: 'string', control: 'select', options: ['small', 'large'] }, heading: { label: 'Heading', type: 'string', control: 'text', required: true } } } },
  };
  // The refusals of the body above, where the check gives its section this reason.
  const givenOnHeld = async (reason) => {
    const folder = mkdtempSync(join(tmpdir(), `konzilo-component-checks-${process.pid}-`));
    folders.push(folder);
    writeFileSync(join(folder, 'checks.js'), `export function componentProblems(name) {\n  return name === 'site-section' ? [${reason}] : [];\n}\n`);
    const site = own({ components: held, componentChecks: 'checks.js', ...heldSite });
    const check = await componentChecksOf(siteDescription(site), folder);
    const { refusals, broken } = run({ [pagePath]: pageSource(HELD) }, site, { components: check });
    // A check that breaks refuses the page alone, and what broke is for the log.
    assert.equal(refusals.some(({ name }) => name === 'refusal.source-broke'), broken.length > 0);
    if (broken.length > 0) throw broken[0].error;
    return refusals;
  };

  test('takes a setting the block a reason is about declares, and each act that can be done to the block it is done to', async () => {
    const acts = [
      { act: 'set', attribute: 'surface', value: 'raised' },
      { act: 'set', attribute: 'columns', value: 3 },
      { act: 'set', attribute: 'wide', value: true },
      { act: 'set', attribute: 'anchor', value: 'opening-hours' },
      { act: 'set', path: '3', attribute: 'type', value: '' },
      { act: 'set', path: '7', attribute: 'name', value: 'booking' },
      { act: 'set', path: '8', attribute: 'number', value: 5 },
      { act: 'set', path: '8', attribute: 'size', value: 'small' },
      { act: 'unset', attribute: 'surface' },
      { act: 'unset', path: '8', attribute: 'size' },
      { act: 'level', path: '2', level: 6 },
      { act: 'add', block: 'heading', at: 'start' },
      { act: 'add', path: '3', block: 'paragraph', at: 2 },
      { act: 'add', block: 'site-list', at: 'end', attributes: { type: 'logos' } },
      { act: 'add', block: 'post-list', at: 1, attributes: { type: 'page', presentation: 'cards', size: 'large', number: 3 } },
      { act: 'unmark', path: '1', mark: 'strong' },
      { act: 'unmark', path: '2', mark: 'em' },
      { act: 'unmark', path: '3.1.1', mark: 'a' },
      { act: 'unmark', path: '4', mark: 'code' },
    ];
    // An act added to the closed set is held to what can be done from then on, or fails here.
    assert.deepEqual([...new Set(acts.map(({ act }) => act))].sort(), [...ACT_NAMES].sort());
    const [refusal, ...rest] = await givenOnHeld(`{ name: 'wrong-look', attribute: 'tone', acts: ${JSON.stringify(acts)} }`);
    assert.deepEqual(rest, []);
    assert.equal(refusal.attribute, 'tone');
    assert.deepEqual(refusal.acts, acts.map(({ act, path, ...rest }) => ({ act, path: path === undefined ? '1' : `1.${path}`, ...rest })));
    for (const [block, attribute] of [['3', 'type'], ['7', 'button'], ['8', 'size'], ['8', 'where']]) {
      const [about] = await givenOnHeld(`{ name: 'wrong-look', block: '${block}', attribute: '${attribute}' }`);
      assert.deepEqual([about.block.path, about.attribute], [`1.${block}`, attribute]);
    }
  });

  for (const [what, reason, problem] of [
    ['about a setting its component does not declare', '{ name: "wrong-look", attribute: "colour" }', /for site-section that the core cannot take: the reason wrong-look is about the setting colour, which the component does not declare/],
    ['about a setting of a block that is no directive', '{ name: "wrong-look", block: "1", attribute: "surface" }', /the reason wrong-look is about the setting surface of the block at "1", which is no directive and has no settings/],
    ['about a setting the block it names does not declare', '{ name: "wrong-look", block: "3", attribute: "surface" }', /the reason wrong-look is about the setting surface, which the block at "3" does not declare/],
    ['about an option the post list\'s presentation does not have', '{ name: "wrong-look", block: "8", attribute: "date" }', /the reason wrong-look is about the setting date, which the block at "8" does not declare/],
    ['that sets a setting the component does not declare', '{ name: "wrong-look", acts: [{ act: "set", attribute: "colour", value: "red" }] }', /the reason wrong-look has an act the core cannot take: the act set sets colour, which the component does not declare/],
    ['that sets a setting to a value that is none it declares', '{ name: "wrong-look", acts: [{ act: "set", attribute: "surface", value: "dark" }] }', /the act set sets surface to "dark", and the setting takes one of "page", "raised"/],
    ['that sets a whole number to a text', '{ name: "wrong-look", acts: [{ act: "set", attribute: "columns", value: "three" }] }', /the act set sets columns to "three", and the setting takes a whole number/],
    ['that sets true or false to a text', '{ name: "wrong-look", acts: [{ act: "set", attribute: "wide", value: "yes" }] }', /the act set sets wide to "yes", and the setting takes true or false/],
    ['that sets a text to a number', '{ name: "wrong-look", acts: [{ act: "set", attribute: "surface", value: 1 }] }', /the act set sets surface to 1, and the setting takes a text/],
    ['that sets a setting to a value its pattern does not take', '{ name: "wrong-look", acts: [{ act: "set", attribute: "anchor", value: "Opening Hours" }] }', /the act set sets anchor to "Opening Hours", and the setting takes a text that matches \^\[a-z-\]\*\$/],
    ['that sets a form\'s name to one the site does not declare', '{ name: "wrong-look", acts: [{ act: "set", path: "7", attribute: "name", value: "order" }] }', /the act set sets name to "order", and the setting takes one of "contact", "booking"/],
    ['that sets a setting of a block that is no directive', '{ name: "wrong-look", acts: [{ act: "set", path: "1", attribute: "surface", value: "page" }] }', /the act set is done to the block at "1", which is no directive and has no settings/],
    ['that takes out a setting the component does not declare', '{ name: "wrong-look", acts: [{ act: "unset", attribute: "colour" }] }', /the act unset takes out colour, which the component does not declare/],
    ['that takes out a setting the component needs', '{ name: "wrong-look", acts: [{ act: "unset", attribute: "tone" }] }', /the act unset takes out tone, which the component needs/],
    ['that takes out a setting of a block that is no directive', '{ name: "wrong-look", acts: [{ act: "unset", path: "2", attribute: "anchor" }] }', /the act unset is done to the block at "2", which is no directive and has no settings/],
    ['that puts the component on a level', '{ name: "wrong-look", acts: [{ act: "level", level: 2 }] }', /the act level is done to the component, which is no heading/],
    ['that puts a paragraph on a level', '{ name: "wrong-look", acts: [{ act: "level", path: "1", level: 2 }] }', /the act level is done to the block at "1", which is no heading/],
    ['that puts a heading on a level no heading takes', '{ name: "wrong-look", acts: [{ act: "level", path: "2", level: 1 }] }', /the act level puts a heading on level 1, and a heading takes one of 2, 3, 4, 5, 6/],
    ['that adds a block to a paragraph', '{ name: "wrong-look", acts: [{ act: "add", path: "1", block: "paragraph", at: "end" }] }', /the act add is done to the block at "1", which is no container and holds no blocks/],
    ['that adds a block to a leaf', '{ name: "wrong-look", acts: [{ act: "add", path: "4", block: "paragraph", at: "end" }] }', /the act add is done to the block at "4", which is no container and holds no blocks/],
    ['that adds a block to a list', '{ name: "wrong-look", acts: [{ act: "add", path: "3.1", block: "paragraph", at: 1 }] }', /the act add is done to the block at "3\.1", which is no container and holds no blocks/],
    ['that adds a block with settings where it is no directive', '{ name: "wrong-look", acts: [{ act: "add", block: "heading", at: 1, attributes: { level: 2 } }] }', /the act add gives the heading it adds settings, and it is no directive and has none/],
    ['that adds a block with a setting it does not declare', '{ name: "wrong-look", acts: [{ act: "add", block: "site-list", at: 1, attributes: { colour: "red" } }] }', /the act add gives the site-list it adds the setting colour, which it does not declare/],
    ['that adds a block with a setting on a value it does not take', '{ name: "wrong-look", acts: [{ act: "add", block: "site-list", at: 1, attributes: { type: "steps" } }] }', /the act add gives the site-list it adds the setting type on "steps", and the setting takes one of "", "logos"/],
    ['that takes a mark out of the component, a container', '{ name: "wrong-look", acts: [{ act: "unmark", mark: "strong" }] }', /the act unmark is done to the component, which holds no text/],
    ['that takes a mark out of a leaf with no text', '{ name: "wrong-look", acts: [{ act: "unmark", path: "5", mark: "strong" }] }', /the act unmark is done to the block at "5", which holds no text/],
    ['that takes a mark out of a code block', '{ name: "wrong-look", acts: [{ act: "unmark", path: "6", mark: "strong" }] }', /the act unmark is done to the block at "6", which holds no text/],
    ['that takes a mark out of a whole list', '{ name: "wrong-look", acts: [{ act: "unmark", path: "3.1", mark: "strong" }] }', /the act unmark is done to the block at "3\.1", which holds no text/],
    ['whose texts hold a value it does not give', '{ name: "raised-empty", attribute: "surface" }', /for site-section that the core cannot take: the reason raised-empty gives no value for \{surface\}, which its text what holds in en/],
    ['whose text in one language holds a value it does not give', '{ name: "too-many", values: { blocks: 9 } }', /the reason too-many gives no value for \{count\}, which its text what holds in sv/],
  ]) {
    test(`breaks the check for a reason ${what}, naming the component`, async () => {
      await assert.rejects(givenOnHeld(reason), problem);
    });
  }

  test('breaks the check for a reason whose text for every language holds a value it does not give', async () => {
    const { check } = await checksOf('export function componentProblems() {\n  return [{ name: "no-list" }];\n}\n', { ...components, 'site-section': { ...components['site-section'], reasons: { 'no-list': { short: 'No list', what: 'The section holds {blocks} blocks and no list.', how: 'Add a list.' } } } });
    assert.throws(() => check('site-section', {}, []), /for site-section that the core cannot take: the reason no-list gives no value for \{blocks\}, which its text what holds$/);
  });

  test('the content format document\'s check, on its own site and page, gives the refusals the document says', async () => {
    const document = contentFormat();
    const example = (marker) => document.examples.find((one) => one.attributes[marker] && one.attributes.site === 'reasons').text;
    const folder = mkdtempSync(join(tmpdir(), `konzilo-component-checks-${process.pid}-`));
    folders.push(folder);
    writeFileSync(join(folder, 'component-checks.js'), example('component-checks'));
    const site = siteDescription(markedExamples(document).sites.reasons);
    const refusals = run({ [pagePath]: pageSource(example('refused-body')) }, site, { components: await componentChecksOf(site, folder) }).refusals;
    assert.deepEqual(refusals.map(({ block, line, attribute, written, acts, name, values, reason }) => ({ block, line, attribute, written, acts, name, values, reason })), [
      {
        block: { path: '2', name: 'site-steps' },
        line: inFile(3),
        attribute: 'picture',
        written: { line: inFile(3), column: 33, length: 16 },
        acts: [{ act: 'unset', path: '2', attribute: 'picture' }, { act: 'unset', path: '2', attribute: 'markers' }],
        name: 'numbered-picture',
        values: { steps: 2 },
        reason: 'Numbered steps have no picture behind them, so the picture of each of the 2 steps would be left out. Take out the picture, or the markers.',
      },
      {
        block: { path: '2.1', name: 'paragraph' },
        line: inFile(5),
        attribute: undefined,
        written: undefined,
        acts: [{ act: 'add', path: '2', block: 'heading', at: 1 }],
        name: 'before-first-heading',
        values: {},
        reason: 'Each step begins at a heading. This block stands before the first heading, so it belongs to no step and would be left out. Add a heading above it, or move it into a step.',
      },
    ]);
    assert.equal(partsIn('sv', refusals[1]).short, 'Block före första steget');
    assert.match(document.text, new RegExp(refusals[0].reason.replaceAll('.', '\\.')));
  });

  test('gives no check for a site that names none', async () => {
    assert.equal(await componentChecksOf(siteDescription(own()), tmpdir()), null);
  });
});

describe("the editor's early check", () => {
  const elements = siteDescription(own()).types.page.elements;
  after(() => useComponents({}));

  test('takes the components the configuration gives, and refuses them without', () => {
    const body = ':::site-section{surface="raised"}\n\n::site-eyebrow[Hello]\n\n:::';
    useComponents({});
    assert.ok(refusalsOf(body, handsFor(reader, { elements })).length > 0);
    useComponents(siteDescription(own()).components);
    assert.deepEqual(refusalsOf(body, handsFor(reader, { elements })), []);
  });
});
