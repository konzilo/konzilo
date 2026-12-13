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
import { withComponents } from '../src/format/components.js';
import rules from '../src/format/rules.json' with { type: 'json' };
import { componentChecksOf } from '../src/intake/component-checks.js';
import { reader } from '../src/intake/reader.js';
import { siteDescription, siteRules } from '../src/site-description.js';
import { partsIn } from '../src/refusals.js';
import { contentFormat, markedExamples } from './lib/content-format.js';
import { everyElement, pageFile, pagePath, pageSource, run, written } from './lib/intake.js';

const components = {
  section: {
    label: 'Section',
    form: 'container',
    body: 'blocks',
    attributes: {
      surface: { type: 'string', label: 'Surface', values: ['page', 'raised'], default: 'page' },
      anchor: { type: 'string', label: 'Anchor', default: '', pattern: '^[a-z-]*$', refusal: '"{value}" is no anchor; write lowercase letters and hyphens' },
    },
  },
  eyebrow: { label: 'Eyebrow', form: 'leaf', body: 'text' },
  breadcrumbs: { label: 'Breadcrumbs', form: 'leaf', body: 'none' },
  list: { label: 'Series', form: 'container', body: 'blocks', attributes: { type: { type: 'string', values: ['', 'logos'], default: '' } } },
};
const own = (extra = {}) => ({
  ...everyElement,
  components,
  types: { page: { ...everyElement.types.page, elements: [...everyElement.types.page.elements, 'section', 'eyebrow', 'breadcrumbs', 'list-directive'] } },
  ...extra,
});

const out = (body, site = own(), options = {}) => {
  const result = run({ [pagePath]: pageSource(body) }, site, options);
  return { refusals: result.refusals.map((one) => one.message), text: written(result)[pagePath.replace(/[^/]+$/, 'hello-world.md')] };
};

describe('the site description', () => {
  test('reads each component, and names the one called as a core element by <name>-directive', () => {
    const site = siteDescription(own());
    assert.deepEqual(Object.keys(site.components), ['section', 'eyebrow', 'breadcrumbs', 'list']);
    assert.equal(site.components.list.element, 'list-directive');
    assert.equal(site.components.section.element, 'section');
    const ruled = siteRules(site);
    assert.equal(ruled.elements['list-directive'].directive.name, 'list');
    assert.deepEqual(ruled.elements.list, rules.elements.list);
    assert.ok(ruled.elements.section.inner.includes('eyebrow'));
    assert.deepEqual(ruled.elements.eyebrow.inline, rules.elements.heading.inline);
    assert.equal(siteRules(siteDescription(everyElement)), rules);
  });

  test('refuses a type that names a component the site does not declare', () => {
    assert.throws(() => siteDescription({ ...everyElement, types: { page: { ...everyElement.types.page, elements: ['paragraph', 'section'] } } }), /types\.page\.elements: the core cannot publish the element "section"/);
  });

  for (const [what, declared, problem] of [
    ['a component named as the core\'s own directive', { form: { label: 'Form', form: 'leaf', body: 'none' } }, /components\.form: form is the core's own directive/],
    ['a name that is no directive\'s', { Big: { label: 'Big', form: 'leaf', body: 'none' } }, /components\.Big: a component's name is lowercase letters/],
    ['a container with a text body', { box: { label: 'Box', form: 'container', body: 'text' } }, /components\.box\.body: a container's body is blocks/],
    ['a component without a label', { box: { form: 'container', body: 'blocks' } }, /components\.box\.label: must be a non-empty string, or one by interface language/],
    ['an attribute required and with a default', { box: { label: 'Box', form: 'container', body: 'blocks', attributes: { tone: { type: 'string', required: true, default: 'x' } } } }, /components\.box\.attributes\.tone: is required, or has a default, not both/],
    ['a default that is none of the values', { box: { label: 'Box', form: 'container', body: 'blocks', attributes: { tone: { type: 'string', values: ['a'], default: 'b' } } } }, /components\.box\.attributes\.tone\.default: must be one of its values/],
    ['a pattern that is no regular expression', { box: { label: 'Box', form: 'container', body: 'blocks', attributes: { tone: { type: 'string', pattern: '(' } } } }, /components\.box\.attributes\.tone\.pattern: must be a regular expression/],
    ['an attribute named as the prop that holds the place a component is rendered in', { box: { label: 'Box', form: 'container', body: 'blocks', attributes: { place: { type: 'string' } } } }, /components\.box\.attributes\.place: an attribute's name is in camelCase, and not id, class, content or place/],
    ['a key a component does not take', { box: { label: 'Box', form: 'container', body: 'blocks', look: 'wide' } }, /components\.box\.look: is no key of a component/],
  ]) {
    test(`refuses ${what}`, () => {
      assert.throws(() => siteDescription({ ...everyElement, components: declared }), problem);
    });
  }

  test('takes componentChecks as a module of the site repository, and only with components to check', () => {
    assert.equal(siteDescription(own({ componentChecks: 'checks/components.js' })).componentChecks, 'checks/components.js');
    assert.equal(siteDescription(own()).componentChecks, null);
    for (const path of ['/etc/checks.js', '../checks.js', 'checks.json']) {
      assert.throws(() => siteDescription(own({ componentChecks: path })), /componentChecks: must be the path of a JavaScript module/);
    }
    assert.throws(() => siteDescription({ ...everyElement, componentChecks: 'checks.js' }), /componentChecks: checks what the site's components hold, and the site declares none/);
  });

  test('gives the editor the components in Konzilo\'s own part of its configuration', () => {
    const config = cmsConfig(siteDescription(own()), { site: 'https://example.com', forgejo: 'https://git.example.com', repository: 'site/source', clientId: 'id' });
    const declared = siteDescription(own({ components: { ...components, list: { ...components.list, reasons: { 'no-list': { short: 'No list', what: 'A series holds one list.', how: 'Add a list.' } } } } }));
    // Without their reasons' texts, which each refusal carries to whoever shows it.
    const withoutReasons = Object.fromEntries(Object.entries(declared.components).map(([name, { reasons, ...component }]) => [name, component]));
    assert.deepEqual(cmsConfig(declared, { site: 'https://example.com', forgejo: 'https://git.example.com', repository: 'site/source', clientId: 'id' }).konzilo.components, withoutReasons);
    assert.deepEqual(config.konzilo.components, withoutReasons);
    const bare = cmsConfig(siteDescription(everyElement), { site: 'https://example.com', forgejo: 'https://git.example.com', repository: 'site/source', clientId: 'id' });
    assert.equal(bare.konzilo.components, undefined);
  });

  test('reads the texts of a component\'s reasons, each a short name, what is wrong and what to do, one text or one by language', () => {
    const reasons = {
      'no-list': { short: 'No list', what: { en: 'A series holds one list, and this holds none.', sv: 'En serie har en lista, och den här har ingen.' }, how: 'Add a list.' },
    };
    const site = siteDescription(own({ components: { ...components, list: { ...components.list, reasons } } }));
    assert.deepEqual(site.components.list.reasons, reasons);
    assert.deepEqual(site.components.section.reasons, {});
  });

  for (const [what, reasons, problem] of [
    ['reasons that are no object', ['no-list'], /components\.list\.reasons: must be an object of the texts of the component's reasons, by each reason's name/],
    ['a reason by a name that is none', { 'No list': { short: 'a', what: 'b', how: 'c' } }, /components\.list\.reasons\.No list: a reason's name is lowercase letters, digits and hyphens, starting with a letter/],
    ['a reason with no short name', { 'no-list': { what: 'b', how: 'c' } }, /components\.list\.reasons\.no-list\.short: must be a non-empty string, or one by interface language/],
    ['a reason whose text by language gives no British English', { 'no-list': { short: 'a', what: { sv: 'b' }, how: 'c' } }, /components\.list\.reasons\.no-list\.what: gives no en/],
    ['a reason with a key that is none of its texts', { 'no-list': { short: 'a', what: 'b', how: 'c', why: 'd' } }, /components\.list\.reasons\.no-list\.why: is no text of a reason; it takes short, what, how/],
  ]) {
    test(`refuses ${what}`, () => {
      assert.throws(() => siteDescription(own({ components: { ...components, list: { ...components.list, reasons } } })), problem);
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
    const body = '::breadcrumbs\n\n:::::section{surface="raised" anchor="hours"}\n\n::eyebrow[Opening *hours*]\n\n## Every day\n\n:::list\n- From 10 to 18\n:::\n\n:::::';
    const { refusals, text } = out(body);
    assert.deepEqual(refusals, []);
    assert.equal(text, pageFile('::breadcrumbs\n\n::::section{surface="raised" anchor="hours"}\n\n::eyebrow[Opening _hours_]\n\n## Every day\n\n:::list\n\n- From 10 to 18\n\n:::\n\n::::'));
    assert.equal(out(text.replace(/^---[\s\S]*?---\n\n/, '').trimEnd()).text, text);
  });

  test('leaves an attribute at its default out, and writes an empty container closed at once', () => {
    const { refusals, text } = out(':::section{surface="page"}\n:::');
    assert.deepEqual(refusals, []);
    assert.equal(text, pageFile(':::section\n:::'));
  });

  test('takes an image inside a container, as at the top of the body', () => {
    const result = run({ [pagePath]: pageSource(':::section\n\n![A lantern](media/lantern.jpg)\n\n:::'), 'media/lantern.jpg': Buffer.from('x') }, own());
    assert.deepEqual(result.refusals.filter((one) => !/lantern/.test(one.message)).map((one) => one.message), []);
  });

  for (const [what, body, reason] of [
    ['a value a component does not take', ':::section{surface="dark"}\nText\n:::', /the site cannot publish the setting ‘surface’ with the value ‘dark’/],
    ['a value against its pattern, in the site\'s words', ':::section{anchor="Hours"}\nText\n:::', /"Hours" is no anchor; write lowercase letters and hyphens/],
    ['a label on a component with no text', '::breadcrumbs[Home]', /the site cannot publish the directive breadcrumbs with a label/],
    ['a leaf written as a container', ':::eyebrow\nText\n:::', /the site writes the directive eyebrow as ::eyebrow, on a line of its own/],
  ]) {
    test(`refuses ${what}`, () => {
      const { refusals } = out(body);
      assert.ok(refusals.some((one) => reason.test(one)), refusals.join('\n'));
    });
  }

  test('refuses an element inside a container that the type does not take', () => {
    const site = own();
    site.types = { page: { ...site.types.page, elements: site.types.page.elements.filter((element) => element !== 'code') } };
    const { refusals } = out(':::section\n\n```\ncode\n```\n\n:::', site);
    assert.ok(refusals.some((one) => /cannot hold a code block/.test(one)), refusals.join('\n'));
  });

  test('refuses a component a type does not take', () => {
    const site = own();
    site.types = { page: { ...site.types.page, elements: everyElement.types.page.elements.concat('section') } };
    const { refusals } = out('::eyebrow[Hello]', site);
    assert.ok(refusals.some((one) => /cannot hold eyebrow;/.test(one)), refusals.join('\n'));
  });
});

describe("the site's check of what its components hold", () => {
  const folders = [];
  after(() => {
    for (const folder of folders) rmSync(folder, { recursive: true, force: true });
  });
  const checksIn = (source) => {
    const folder = mkdtempSync(join(tmpdir(), 'konzilo-component-checks-'));
    folders.push(folder);
    writeFileSync(join(folder, 'checks.js'), source);
    return componentChecksOf(siteDescription(own({ componentChecks: 'checks.js' })), folder);
  };
  const ONE_LIST = 'export function componentProblems(name, attributes, blocks) {\n  if (name !== "list") return [];\n  return blocks.filter((block) => block.type === "list").length === 1 ? [] : ["a series holds one list"];\n}\n';

  test('refuses a post for each reason the check gives, with the blocks the container holds', async () => {
    const components = await checksIn(ONE_LIST);
    const site = own({ componentChecks: 'checks.js' });
    assert.deepEqual(out(':::list\n- One\n:::', site, { components }).refusals, []);
    assert.ok(out(':::list\nNo list\n:::', site, { components }).refusals.some((one) => /a series holds one list/.test(one)));
  });

  test('asks only of the site\'s own components', async () => {
    const asked = await checksIn('export function componentProblems(name) {\n  return [`asked of ${name}`];\n}\n');
    assert.deepEqual(asked('form', {}, []), []);
    assert.deepEqual(asked('section', {}, []), ['asked of section']);
  });

  test('breaks the check for a module with no function, or one that gives no list of reasons', async () => {
    await assert.rejects(checksIn('export const nothing = 1;\n'), /exports no function componentProblems/);
    const wrong = await checksIn('export function componentProblems() {\n  return "no";\n}\n');
    assert.throws(() => wrong('section', {}, []), /gives no list of reasons for section/);
  });

  // A site whose section declares the texts of three reasons, and a check that gives them by name.
  const raisedEmpty = {
    short: { en: 'Raised and empty', sv: 'Upphöjd och tom' },
    what: { en: 'A section on the surface ‘{surface}’ shows nothing while it is empty.', sv: 'En sektion med ytan ”{surface}” visar ingenting så länge den är tom.' },
    how: 'Add a block to the section, or take the surface out.',
  };
  const named = { ...components, section: { ...components.section, reasons: { 'raised-empty': raisedEmpty } } };
  const checksOf = (source, declared = named) => {
    const folder = mkdtempSync(join(tmpdir(), 'konzilo-component-checks-'));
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
      if (name !== 'section' || attributes.surface !== 'raised' || blocks.length > 0) return [];
      return [{ name: 'raised-empty', values: { surface: attributes.surface }, attribute: 'surface', acts: [{ act: 'unset', attribute: 'surface' }] }];
    }`);
    const [refusal, ...rest] = refusalsOf(checked, 'Before\n\n:::section{surface="raised"}\n:::');
    assert.deepEqual(rest, []);
    const { post, file, ...about } = refusal;
    assert.deepEqual(about, {
      block: { path: '2', name: 'section' },
      line: inFile(3),
      attribute: 'surface',
      written: { line: inFile(3), column: 12, length: 16 },
      acts: [{ act: 'unset', path: '2', attribute: 'surface' }],
      name: 'raised-empty',
      values: { surface: 'raised' },
      texts: raisedEmpty,
      reason: 'A section on the surface ‘raised’ shows nothing while it is empty. Add a block to the section, or take the surface out.',
      message: `The page ‘Hello world’ (1a2b3c4d5e6f), block 2 (section), line ${inFile(3)}: A section on the surface ‘raised’ shows nothing while it is empty. Add a block to the section, or take the surface out.`,
    });
  });

  // A check that refuses each heading of a series within a section, naming it by its place among
  // the section's blocks, and says what would put it right: the heading on level 2, done to that
  // block, and a paragraph added before it, done to the series that holds it.
  const seriesHeading = { short: 'Heading in a series', what: 'A series in a section takes no heading, and this has ‘{heading}’.', how: 'Write it as a paragraph.' };
  const withSeries = { ...components, section: { ...components.section, reasons: { 'series-heading': seriesHeading } } };
  const SERIES_HEADING = `export function componentProblems(name, attributes, blocks) {
    if (name !== 'section') return [];
    const reasons = [];
    blocks.forEach((block, at) => {
      if (block.type !== 'directive' || block.name !== 'list') return;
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
    const [refusal, ...rest] = refusalsOf(checked, '::::section\n\nWords\n\n:::list\n\n- One\n\n### Deep\n\n:::\n\n::::');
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
    const [refusal] = refusalsOf(checked, '::::section\n\n<!-- -->\n\n:::list\n\n<!-- -->\n\n<!-- -->\n\n### Deep\n\n- One\n\n:::\n\n::::');
    assert.deepEqual(refusal.block, { path: '1.2.3', name: 'heading' });
    assert.deepEqual(refusal.acts, [{ act: 'level', path: '1.2.3', level: 2 }, { act: 'add', path: '1.2', block: 'paragraph', at: 3 }]);
  });

  test('names a list\'s item, and an item of its own list, by their places', async () => {
    const itemReason = { short: 'Long step', what: 'The step ‘{step}’ is too long.', how: 'Shorten it.' };
    const checked = await checksOf(`export function componentProblems(name, attributes, blocks) {
      return name === 'list' ? [{ name: 'long-step', values: { step: 'Two' }, block: '1.2' }, { name: 'long-step', values: { step: 'Inner' }, block: '1.2.1' }] : [];
    }`, { ...components, list: { ...components.list, reasons: { 'long-step': itemReason } } });
    const refusals = refusalsOf(checked, ':::list\n\n- One\n- Two\n  - Inner\n\n:::');
    assert.deepEqual(refusals.map(({ block, line }) => ({ block, line })), [
      { block: { path: '1.1.2', name: 'list' }, line: inFile(4) },
      { block: { path: '1.1.2.1', name: 'list' }, line: inFile(5) },
    ]);
  });

  for (const [what, reason, problem] of [
    ['with no name', '{ values: {} }', /gives a reason for section that the core cannot take: a reason's name is lowercase letters, digits and hyphens, starting with a letter, not undefined/],
    ['by a name of the core\'s catalogues', '{ name: "refusal.image-alt" }', /for section that the core cannot take: a reason's name is lowercase letters, digits and hyphens, starting with a letter, not "refusal\.image-alt"/],
    ['the component declares no texts for', '{ name: "no-texts" }', /for section that the core cannot take: the component declares no texts for the reason no-texts, under reasons/],
    ['with an act outside the closed set', '{ name: "raised-empty", acts: [{ act: "run", code: "alert(1)" }] }', /for section that the core cannot take: the reason raised-empty has an act the core cannot take: an act is one of set, unset, add, level, unmark, not "run"/],
    ['with an act that holds more than its kind does', '{ name: "raised-empty", acts: [{ act: "unset", attribute: "surface", then: () => {} }] }', /for section that the core cannot take: the reason raised-empty has an act the core cannot take: the act unset holds no then/],
    ['with an act done to a block the component does not hold', '{ name: "raised-empty", acts: [{ act: "level", path: "3", level: 2 }] }', /the reason raised-empty has an act the core cannot take: the act "level" is done to the block at "3", and the component holds no block there/],
    ['with a block added past the end of its container', '{ name: "raised-empty", acts: [{ act: "add", block: "heading", at: 4 }] }', /the reason raised-empty has an act the core cannot take: the act add puts a block at place 4 among 2/],
    ['with a block added that is no element of the site\'s', '{ name: "raised-empty", acts: [{ act: "add", block: "banner", at: "end" }] }', /the reason raised-empty has an act the core cannot take: the act add adds a banner, which is no element the site's bodies hold/],
    ['about a block the component does not hold', '{ name: "raised-empty", block: "2.1" }', /for section that the core cannot take: the reason raised-empty is about the block at "2\.1", and the component holds no block there/],
    ['about a block named by no place', '{ name: "raised-empty", block: 1 }', /for section that the core cannot take: the reason raised-empty is about the block at 1, and the component holds no block there/],
    ['whose values are no texts or numbers', '{ name: "raised-empty", values: { surface: ["raised"] } }', /for section that the core cannot take: the values of the reason raised-empty are an object of texts and numbers/],
    ['with a key that is none of a reason\'s', '{ name: "raised-empty", setting: "surface" }', /for section that the core cannot take: the reason raised-empty holds setting, and a reason holds name, values, attribute, block, acts/],
    ['that is neither a text nor an object', '42', /for section that the core cannot take: a reason is a text, or an object with its name/],
  ]) {
    test(`breaks the check for a reason ${what}, naming the component`, async () => {
      const { check } = await checksOf(`export function componentProblems() {\n  return [${reason}];\n}\n`);
      const blocks = [{ type: 'paragraph', children: [] }, { type: 'paragraph', children: [] }];
      assert.throws(() => check('section', {}, blocks), problem);
    });
  }

  test('the content format document\'s check, on its own site and page, gives the refusals the document says', async () => {
    const document = contentFormat();
    const example = (marker) => document.examples.find((one) => one.attributes[marker] && one.attributes.site === 'reasons').text;
    const folder = mkdtempSync(join(tmpdir(), 'konzilo-component-checks-'));
    folders.push(folder);
    writeFileSync(join(folder, 'component-checks.js'), example('component-checks'));
    const site = siteDescription(markedExamples(document).sites.reasons);
    const refusals = run({ [pagePath]: pageSource(example('refused-body')) }, site, { components: await componentChecksOf(site, folder) }).refusals;
    assert.deepEqual(refusals.map(({ block, line, attribute, written, acts, name, values, reason }) => ({ block, line, attribute, written, acts, name, values, reason })), [
      {
        block: { path: '2', name: 'cards' },
        line: inFile(3),
        attribute: 'picture',
        written: { line: inFile(3), column: 28, length: 16 },
        acts: [{ act: 'unset', path: '2', attribute: 'picture' }, { act: 'unset', path: '2', attribute: 'markers' }],
        name: 'numbered-picture',
        values: { cards: 2 },
        reason: 'Numbered cards are drawn as steps, which have no picture behind them, so the picture of each of the 2 cards would be left out. Take out the picture, or the markers.',
      },
      {
        block: { path: '2.1', name: 'paragraph' },
        line: inFile(5),
        attribute: undefined,
        written: undefined,
        acts: [{ act: 'add', path: '2', block: 'heading', at: 1 }],
        name: 'before-first-heading',
        values: {},
        reason: 'Each card begins at a heading. This block stands before the first heading, so it belongs to no card and would be left out. Add a heading above it, or move it into a card.',
      },
    ]);
    assert.equal(partsIn('sv', refusals[1]).short, 'Block före första kortet');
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
    const body = ':::section{surface="raised"}\n\n::eyebrow[Hello]\n\n:::';
    useComponents({});
    assert.ok(refusalsOf(body, handsFor(reader, { elements })).length > 0);
    useComponents(siteDescription(own()).components);
    assert.deepEqual(refusalsOf(body, handsFor(reader, { elements })), []);
  });
});
