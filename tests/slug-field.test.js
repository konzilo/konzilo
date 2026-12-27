// The slug's field in the form: a slug longer than the site takes is said there, before the post is saved, and is not taken.

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { afterEach, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { aReact, find, textOf } from './lib/react.js';

// The article parts' fields bring their style sheet, which the editor's build takes and Node cannot: here it is nothing.
registerHooks({
  load: (url, context, next) => (url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context)),
});
const { registerParts } = await import('../src/cms/parts/register.js');
const { SLUG_WIDGET } = await import('../src/cms/parts/widgets.js');

afterEach(() => {
  delete globalThis.__SVELTIA_CMS_REACT__;
});

// The field of a post with the slug `value`, drawn: its `input`, its first `button`, what it tells in an alert, and `given`,
// each slug the field gave the form.
function field(value) {
  const { react, draw } = aReact();
  globalThis.__SVELTIA_CMS_REACT__ = react;
  const widgets = {};
  registerParts({ registerFieldType: (name, widget) => { widgets[name] = widget; } }, { site_url: 'https://www.example.com' });
  const settings = { get: (key) => ({ label: 'Slug', address: '/articles/{slug}/' })[key] };
  const entry = { get: (key) => ({ slug: 'a-post', collection: 'articles', data: { title: 'A post', slug: value } })[key] };
  const given = [];
  return {
    given,
    async drawn() {
      const tree = await draw(() => react.createElement(widgets[SLUG_WIDGET], { value, onChange: (slug) => given.push(slug), field: settings, forID: 'slug', entry }));
      const [input] = find(tree, ({ type }) => type === 'input');
      const [button] = find(tree, ({ type }) => type === 'button');
      const [alert] = find(tree, ({ props }) => props.role === 'alert');
      return { input, button, alert, told: textOf(alert) };
    },
  };
}

test('a slug written too long is not taken, and the field says how long it is and how long it may be until it is shorter', async () => {
  for (const [language, words] of [['en', 'The slug has 241 characters, and the site takes at most 240. Make it shorter.'], ['sv', 'Slugen har 241 tecken, och webbplatsen tar högst 240. Gör den kortare.']]) {
    useInterfaceLanguage(language);
    const { given, drawn } = field('a-post');
    (await drawn()).button.props.onClick();
    (await drawn()).input.props.onChange({ target: { value: 'b'.repeat(241) } });
    (await drawn()).button.props.onClick();
    const refused = await drawn();
    assert.deepEqual(given, []);
    assert.equal(refused.told, words);
    assert.equal(refused.input.props.value, 'b'.repeat(241), 'what was written stands to be shortened');
    assert.equal(refused.input.props['aria-invalid'], true);
    assert.equal(refused.input.props['aria-describedby'], refused.alert.props.id);
    refused.input.props.onChange({ target: { value: 'b'.repeat(240) } });
    const shorter = await drawn();
    assert.equal(shorter.told, '');
    shorter.button.props.onClick();
    await drawn();
    assert.deepEqual(given, ['b'.repeat(240)]);
  }
});

test('a slug the file holds that is too long is said as the form opens', async () => {
  useInterfaceLanguage('en');
  assert.match((await field('a'.repeat(300)).drawn()).told, /^The slug has 300 characters/);
  assert.equal((await field('a'.repeat(240)).drawn()).told, '');
});
