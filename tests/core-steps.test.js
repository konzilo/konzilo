// The core's own migration steps (ADR 0091), over the settings as a step is given them: the
// publisher's country, a name in each language, becomes its two-letter code where the names give
// one, and is left empty and named where they do not, the settings otherwise as they were; the
// site's design (ADR 0100), brought through the steps of each release after the one it names; and the
// post lists of a site on the built-in templates, drawn by the names Konzilo gives its presentations.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { siteDescriptionFileOf } from '../src/built-in-templates.js';
import { coreSteps, notesOfFiles } from '../src/migrations/core-steps.js';
import { readSiteDescription } from '../src/site-description.js';

const SITE = { languages: [{ locale: 'en_GB', tag: 'en-GB', main: true }, { locale: 'sv_SE', tag: 'sv-SE', main: false }] };
const settingsText = (publisher) => `${JSON.stringify({ title: 'The Lantern', search: { publisher } }, null, 2)}\n`;
const publisherIn = (text) => JSON.parse(text).search.publisher;

describe('the core\'s step for the publisher\'s country', () => {
  test('keeps the country where it stood among the publisher\'s details', () => {
    const { changed } = coreSteps([{ path: 'settings.json', text: settingsText({ name: 'The Lantern AB', country: { en_GB: 'Sweden', sv_SE: 'Sverige' }, email: 'hello@lantern.example' }) }], SITE);
    assert.deepEqual(Object.entries(publisherIn(changed[0].text)), [['name', 'The Lantern AB'], ['country', 'SE'], ['email', 'hello@lantern.example']]);
  });
});

describe('the core\'s steps for the site\'s design', () => {
  const INK = { release: '0.46', forward: ({ values: { '--kz-page-ink-light': ink, ...values }, ...rest }) => ({ ...rest, values: { ...values, ...(ink === undefined ? {} : { '--kz-page-text-light': ink }) } }) };
  const text = (design) => `${JSON.stringify(design, null, 2)}\n`;
  const over = (given, options) => coreSteps([{ path: 'settings.json', text: '{}\n' }, { path: 'design/design.json', text: given }], SITE, { runs: '0.47', designSteps: [INK], ...options });

  test('bring a design made for an older release forward, named by the step\'s release and by the one that runs', () => {
    assert.deepEqual(over(text({ konzilo: '0.45', values: { '--kz-page-ink-light': '#222' }, tool: { name: 'A tool' } })), {
      changed: [{ at: 1, path: 'design/design.json', text: text({ konzilo: '0.47', values: { '--kz-page-text-light': '#222' }, tool: { name: 'A tool' } }), by: ['design-0.46'] }],
      notes: [],
    });
  });

  test('leave a design no step changes as it is, though it names an older release', () => {
    for (const given of [text({ konzilo: '0.45', values: { '--kz-page-text-light': '#222' } }), text({ konzilo: '0.46', values: {} }), '{ no design', text({ konzilo: 'soon', values: {} }), text([])]) assert.deepEqual(over(given).changed, [], given);
    // One nested without end is left for the build to refuse, too.
    assert.deepEqual(over(`{"konzilo":"0.45","values":{"--kz-page-ink-light":"#222"},"tool":{"a":${'['.repeat(20_000)}${']'.repeat(20_000)}}}`).changed, []);
    assert.deepEqual(over(text({ konzilo: '0.45', values: { '--kz-page-ink-light': '#222' } }), { runs: '0.45' }).changed, [], 'a step of a release still to come');
  });
});

describe('a file one of the core\'s steps fails on', () => {
  test('is left as it is and named by its path, and stops no other', () => {
    const site = readSiteDescription(siteDescriptionFileOf('/a-folder-without-templates'));
    const list = (name) => `---\ntitle: News\n---\n::post-list{type="article" presentation="${name}"}\n`;
    const files = [{ path: 'design/design.json', text: `${JSON.stringify({ konzilo: '0.45', values: {} })}\n` }, { path: 'pages/bbbbbbbbbbbb.md', text: list('list') }];
    const designSteps = [{ release: '0.46', forward: () => { throw new Error('no such value'); } }];
    const { changed, notes } = coreSteps(files, site, { builtIn: true, runs: '0.47', designSteps });
    assert.deepEqual(changed, [{ at: 1, path: 'pages/bbbbbbbbbbbb.md', text: list('rows'), by: ['post-lists'] }]);
    assert.deepEqual(notesOfFiles(notes), ['design/design.json: the upgrade’s step ‘design’ failed on this file, so it was left as it was: no such value']);
  });
});

describe('the core\'s step for the post lists of a site on the built-in templates', () => {
  const site = readSiteDescription(siteDescriptionFileOf('/a-folder-without-templates'));
  const page = (body, eol = '\n') => `---\ntitle: 'News'   # as it was typed\nstatus: published\n---\n${body}\n`.replaceAll('\n', eol);
  const over = (text, { path = 'pages/aaaaaaaaaaaa.md', builtIn = true } = {}) => coreSteps([{ path, text }], site, { builtIn }).changed;
  const brought = (body) => over(page(body)).map(({ text }) => text);

  test('names a list by the presentation Konzilo has, without the options it has none of, and leaves the rest of the file as it was', () => {
    assert.deepEqual(over(page('One.\n\n::post-list{type="article" number="3" presentation="list" empty="None yet" date="true" excerpt="true"}\n\nTwo.', '\r\n')), [
      { at: 0, path: 'pages/aaaaaaaaaaaa.md', text: page('One.\n\n::post-list{type="article" number="3" presentation="rows" empty="None yet"}\n\nTwo.', '\r\n'), by: ['post-lists'] },
    ]);
    assert.deepEqual(brought('::post-list{type="article" presentation="cards" columns="3"}\n\n::post-list{type="article" presentation="list"}'), [page('::post-list{type="article" presentation="cards"}\n\n::post-list{type="article" presentation="rows"}')]);
  });

  test('finds a list after whatever ends the lines before it, and leaves each line end as it was', () => {
    const list = '::post-list{type="article" presentation="list" date="true"}';
    const rows = '::post-list{type="article" presentation="rows"}';
    for (const written of [
      (one) => page(`a\rb\rc\rd\n\n${one}`),
      (one) => page(`One \r two, 🏮.\n\n${one}\n\nThree.`),
      (one) => page(`One.\r\r${one}\r\r${one}\r\rTwo.`),
      (one) => page(`One.\rTwo.\n\n${one}\n\nThree.\r\n${one}`, '\r\n'),
      (one) => page(`One.\u0085Two.\u2028Three.\n\n${one}`),
      (one) => `\uFEFF${page(`One.\r\n\r\n> ${one}`)}`,
    ]) assert.deepEqual(over(written(list)).map(({ text }) => text), [written(rows)], JSON.stringify(written(list)));
  });

  test('reaches a list in a landing page and in a coming version', () => {
    for (const path of ['canvases/bbbbbbbbbbbb.md', 'pages-coming/cccccccccccc.md']) assert.equal(over(page('::post-list{type="article" presentation="list"}'), { path }).length, 1, path);
  });

  test('reads a list as the site does, whatever marks its values stand in', () => {
    assert.deepEqual(brought('::post-list{type=article date presentation=\'list\' excerpt=true}'), [page('::post-list{type=article presentation="rows"}')]);
    assert.deepEqual(brought('::post-list{type="article" where="title=presentation=\\"list\\" date" presentation="list"}'), [page('::post-list{type="article" where="title=presentation=\\"list\\" date" presentation="rows"}')]);
  });

  test('leaves what is no such list as it is', () => {
    for (const body of [
      '::post-list{type="article" presentation="rows" pictures="true"}',
      '::post-list{type="article" presentation="cards"}',
      '```\n::post-list{type="article" presentation="list"}\n```',
      'A line on ::post-list{presentation="list"} in its text.',
      'No list.',
    ]) assert.deepEqual(brought(body), [], body);
    assert.deepEqual(over('no frontmatter\n::post-list{type="article" presentation="list"}\n'), [], 'a file the intake refuses');
    assert.deepEqual(over(page('::post-list{type="article" presentation="list"}'), { path: 'notes/aaaaaaaaaaaa.md' }), [], 'a file of no type');
  });

  test('leaves a site with a description of its own alone', () => {
    assert.deepEqual(over(page('::post-list{type="article" presentation="list"}'), { builtIn: false }), []);
  });
});
