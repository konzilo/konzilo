// The core's own migration steps (ADR 0091), over the settings as a step is given them: the
// publisher's country, a name in each language, becomes its two-letter code where the names give
// one, and is left empty and named where they do not, the settings otherwise as they were.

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
