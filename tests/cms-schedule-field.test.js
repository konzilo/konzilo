// A scheduled post's triggers in its form (ADR 0076), as the field draws them, on a React of a few
// lines: what the note on them says is met with them by a screen reader.

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { afterEach, beforeEach, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { aReact, find } from './lib/react.js';

// The field brings its style sheet, which the editor's build takes and Node cannot: here it is
// nothing.
registerHooks({
  load: (url, context, next) => (url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context)),
});
const { registerSchedule } = await import('../src/cms/schedule/register.js');
const { TRIGGERS_WIDGET } = await import('../src/cms/schedule/widget.js');

beforeEach(() => {
  useInterfaceLanguage('en');
  // Save is heard on the page, for each trigger's moment (stampedAtSave()).
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
});
afterEach(() => {
  delete globalThis.addEventListener;
  delete globalThis.removeEventListener;
  delete globalThis.__SVELTIA_CMS_REACT__;
});

// WCAG 1.3.1 and 3.3.2: a note tied to an element no role exposes is met by no screen reader.
test('stands in a group named by the field\'s label and described by the note on its triggers', async () => {
  const { react, draw } = aReact();
  globalThis.__SVELTIA_CMS_REACT__ = react;
  const widgets = {};
  registerSchedule({ registerFieldType: (name, widget) => { widgets[name] = widget; }, registerEventListener: () => {} }, {}, { timeZone: 'Europe/Stockholm' });
  const field = { get: (key) => ({ types: [{ name: 'article', label: 'Article' }], taxonomies: [] })[key] };
  const triggers = [[{ moment: '2099-12-01T09:00:00Z' }, { published: [[{ words: 'launch' }]], since: '2026-11-20T10:00:00Z' }]];
  const tree = await draw(() => react.createElement(widgets[TRIGGERS_WIDGET], { value: triggers, onChange: () => {}, field, forID: 'triggers' }));
  const [group] = find(tree, (element) => element.props.className === 'konzilo-schedule');
  const [note] = find(tree, (element) => element.props.className === 'konzilo-schedule-note');
  assert.deepEqual([group.props.role, group.props['aria-labelledby'], group.props['aria-describedby']], ['group', 'triggers-label', note.props.id]);
});
