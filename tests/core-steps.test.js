// The core's own migration steps (ADR 0091), over the settings as a step is given them: the
// publisher's country, a name in each language, becomes its two-letter code where the names give
// one, and is left empty and named where they do not, the settings otherwise as they were; and the
// site's design (ADR 0100), brought through the steps of each release after the one it names.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { coreSteps } from '../src/migrations/core-steps.js';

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
