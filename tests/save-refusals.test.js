// The check before a save (ADR 0097): a post whose status is a draft is saved whatever its page's
// refusals, and one published or scheduled is stopped while its page has any, with how many it
// has, how to go on, and each refusal. It goes by the editor's one list of refusals as the
// bodies stand at Save: the live preview's answer, a site's own reasons among them, and the early
// check's alone where the preview gives none.

import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';

import { refusalAtSave } from '../src/cms/body/pre-save.js';
import { refusalsList } from '../src/cms/form-refusals/list.js';
import { useInterfaceLanguage } from '../src/cms/interface-language.js';

// An entry as Sveltia hands one to `preSave`: its own data, the main language's unless it has no
// file, at `path`, and each other language's under `i18n`.
const entry = ({ path = 'pages/a1b2c3d4e5f6.md', status, body, others = {} }) => {
  const held = { path, data: { status, body }, i18n: new Map(Object.entries(others).map(([locale, data]) => [locale, { get: (key) => (key === 'data' ? data : undefined) }])) };
  return { get: (key) => held[key] };
};
const body = { elements: ['paragraph'], forms: [], editable: {} };
const I18N = { default_locale: 'en-GB', locales: ['en-GB', 'sv-SE'] };
const HEADING = 'this kind of post cannot hold a heading; take it out, or ask the site’s developer to allow it';
const ONE = 'The page has 1 problem, so the site cannot publish it, and nothing has been saved. Your text is still here. Put the problem right, or choose the status Draft to save it as a draft. What to change:';
const many = (n) => `The page has ${n} problems, so the site cannot publish it, and nothing has been saved. Your text is still here. Put the problems right, or choose the status Draft to save it as a draft. What to change:`;

describe('the check before a save', () => {
  afterEach(() => useInterfaceLanguage('en'));

  test('lets a draft through whatever its page\'s refusals, a post that names no status among them', async () => {
    assert.equal(await refusalAtSave(entry({ status: 'draft', body: '# Big\n' }), body, refusalsList()), null);
    assert.equal(await refusalAtSave(entry({ body: '# Big\n' }), body, refusalsList()), null);
  });

  test('stops a published post and a scheduled one while the page has a refusal, with how many it has, how to go on, and each refusal', async () => {
    assert.deepEqual(await refusalAtSave(entry({ status: 'published', body: '# Big\n' }), body, refusalsList()), { above: ONE, reason: `Block 1: ${HEADING}` });
    assert.deepEqual(await refusalAtSave(entry({ status: 'scheduled', body: 'Text\n\n# Big\n\n## Small\n' }), body, refusalsList()), { above: many(2), reason: `Block 2: ${HEADING}\nBlock 3: ${HEADING}` });
    assert.equal(await refusalAtSave(entry({ status: 'published', body: 'Text\n' }), body, refusalsList()), null);
  });

  // A published post's form offers no status Draft (ADR 0098): its work is put away as a coming
  // version, which the words name by the act's own label.
  test('names New coming version as the way to put the work away where the post stands published, in the place of the status Draft', async () => {
    const stands = { published: () => true };
    assert.deepEqual(await refusalAtSave(entry({ status: 'published', body: '# Big\n' }), body, refusalsList(), stands), {
      above: 'The page has 1 problem, so the site cannot publish it, and nothing has been saved. Your text is still here. Put the problem right, or choose ‘New coming version’ to put the work away as a coming version. What to change:',
      reason: `Block 1: ${HEADING}`,
    });
    const { above } = await refusalAtSave(entry({ status: 'published', body: 'Text\n\n# Big\n\n## Small\n' }), body, refusalsList(), stands);
    assert.equal(above, 'The page has 2 problems, so the site cannot publish it, and nothing has been saved. Your text is still here. Put the problems right, or choose ‘New coming version’ to put the work away as a coming version. What to change:');
    useInterfaceLanguage('sv');
    const { above: one } = await refusalAtSave(entry({ status: 'published', body: '# Big\n' }), body, refusalsList(), stands);
    assert.equal(one, 'Sidan har 1 problem, så webbplatsen kan inte publicera den, och inget har sparats. Din text finns kvar. Åtgärda problemet, eller välj ”Ny kommande version” för att lägga undan arbetet som en kommande version. Det här behöver ändras:');
    const { above: more } = await refusalAtSave(entry({ status: 'published', body: 'Text\n\n# Big\n\n## Small\n' }), body, refusalsList(), stands);
    assert.equal(more, 'Sidan har 2 problem, så webbplatsen kan inte publicera den, och inget har sparats. Din text finns kvar. Åtgärda problemen, eller välj ”Ny kommande version” för att lägga undan arbetet som en kommande version. Det här behöver ändras:');
  });

  test('keeps the words of the status Draft for a post that is a draft or scheduled in its file, whatever its form holds', async () => {
    const stands = { published: () => false };
    assert.equal((await refusalAtSave(entry({ status: 'published', body: '# Big\n' }), body, refusalsList(), stands)).above, ONE);
    assert.equal((await refusalAtSave(entry({ status: 'scheduled', body: '# Big\n' }), body, refusalsList(), stands)).above, ONE);
  });

  test('names New coming version on a site in several languages where a language that stops the save stands published', async () => {
    const asked = [];
    const stands = { published: (locale) => { asked.push(locale); return locale === 'sv-SE'; } };
    const two = entry({ path: 'pages/en-GB/a1b2c3d4e5f6.md', status: 'published', body: 'Text\n', others: { 'sv-SE': { status: 'published', body: '# Stor\n' } } });
    assert.match((await refusalAtSave(two, { ...body, i18n: I18N }, refusalsList(), stands)).above, /or choose ‘New coming version’ to put the work away/);
    assert.deepEqual(asked, ['sv-SE'], 'only of a language whose page has a problem');
    const other = entry({ path: 'pages/en-GB/a1b2c3d4e5f6.md', status: 'published', body: '# Big\n', others: { 'sv-SE': { status: 'published', body: 'Text\n' } } });
    assert.match((await refusalAtSave(other, { ...body, i18n: I18N }, refusalsList(), stands)).above, /or choose the status Draft to save it as a draft/);
  });

  test('says it in the interface language, in a sentence that opens with words', async () => {
    useInterfaceLanguage('sv');
    const { above: one } = await refusalAtSave(entry({ status: 'published', body: '# Big\n' }), body, refusalsList());
    assert.equal(one, 'Sidan har 1 problem, så webbplatsen kan inte publicera den, och inget har sparats. Din text finns kvar. Åtgärda problemet, eller välj statusen Utkast för att spara den som utkast. Det här behöver ändras:');
    const { above: more } = await refusalAtSave(entry({ status: 'scheduled', body: 'Text\n\n# Big\n\n## Small\n' }), body, refusalsList());
    assert.equal(more, 'Sidan har 2 problem, så webbplatsen kan inte publicera den, och inget har sparats. Din text finns kvar. Åtgärda problemen, eller välj statusen Utkast för att spara den som utkast. Det här behöver ändras:');
  });

  test('goes by the live preview\'s answer to the body as it stands, a site\'s own reasons among them', async () => {
    const list = refusalsList();
    list.preview().answered({ locale: null, body: 'Text\n', refusals: [{ field: null, block: { path: '1', name: 'section' }, line: 1, reason: 'A section holds a heading.' }] });
    assert.deepEqual(await refusalAtSave(entry({ status: 'published', body: 'Text\n' }), body, list), { above: ONE, reason: 'Block 1: A section holds a heading.' });
    assert.equal(await refusalAtSave(entry({ status: 'draft', body: 'Text\n' }), body, list), null);
  });

  test('on a site in several languages, stops for the languages that are published alone, each refusal named by its language', async () => {
    const both = { path: 'pages/en-GB/a1b2c3d4e5f6.md', body: '# Big\n', others: { 'sv-SE': { status: 'published', body: '# Stor\n\n# Större\n' } } };
    assert.deepEqual(await refusalAtSave(entry({ ...both, status: 'draft' }), { ...body, i18n: I18N }, refusalsList()), { above: many(2), reason: `Swedish (Sweden): Block 1: ${HEADING}\nSwedish (Sweden): Block 2: ${HEADING}` });
    assert.deepEqual(await refusalAtSave(entry({ ...both, status: 'published' }), { ...body, i18n: I18N }, refusalsList()), { above: many(3), reason: `English (UK): Block 1: ${HEADING}\nSwedish (Sweden): Block 1: ${HEADING}\nSwedish (Sweden): Block 2: ${HEADING}` });
    assert.equal(await refusalAtSave(entry({ ...both, status: 'draft', others: { 'sv-SE': { status: 'draft', body: '# Stor\n' } } }), { ...body, i18n: I18N }, refusalsList()), null);
  });
});
