// A person whose sign-in through Forgejo was interrupted to set up a second factor goes on to the
// editor by one click beside their recovery key (ADR 0007): Forgejo's page, in the window the
// editor's sign-in opened, asks the editor for its words once the key is shown, and the editor
// answers it, in its interface language, from Forgejo's origin alone. The link it then draws
// leads to Forgejo's root, which the proxy sends on to the editor, where Sveltia goes on with the
// sign-in that waits.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { answerForgejo, ASKED, ANSWERED } from '../src/cms/second-factor-set-up.js';

const FORGEJO = 'http://localhost:8003';

// The editor's window, which hears what other windows post to it.
const editorWindow = () => {
  const target = new EventTarget();
  return {
    target,
    post: (data, origin, source) => target.dispatchEvent(Object.assign(new Event('message'), { data, origin, source })),
  };
};
// A window that posts to the editor, and keeps what it is answered.
const sender = () => {
  const told = [];
  return { told, postMessage: (data, origin) => told.push({ data, origin }) };
};

test('answers Forgejo\'s page with the words of the link that goes on to the editor, to Forgejo\'s origin alone', () => {
  const editor = editorWindow();
  answerForgejo({ forgejo: `${FORGEJO}/`, words: 'I have kept my recovery key – go to the editor', on: editor.target });
  const forgejo = sender();
  editor.post({ type: ASKED }, FORGEJO, forgejo);
  assert.deepEqual(forgejo.told, [{ data: { type: ANSWERED, words: 'I have kept my recovery key – go to the editor' }, origin: FORGEJO }]);
});

test('answers no other origin, and nothing else Forgejo posts', () => {
  const editor = editorWindow();
  answerForgejo({ forgejo: FORGEJO, words: 'Go on', on: editor.target });
  const other = sender();
  editor.post({ type: ASKED }, 'http://localhost:8001', other);
  editor.post({ type: ASKED }, 'https://elsewhere.example', other);
  const forgejo = sender();
  for (const data of [ASKED, { type: 'other' }, null, 'a string', { type: ANSWERED }]) editor.post(data, FORGEJO, forgejo);
  editor.post({ type: ASKED }, FORGEJO, null);
  assert.deepEqual(other.told, []);
  assert.deepEqual(forgejo.told, []);
});

// Forgejo's page is a template of the core's, which Forgejo renders: it asks with the editor's own
// words for the message, draws only what the editor answers, and only as text.
test('Forgejo\'s page asks and hears in the same words as the editor, and leads to Forgejo\'s root', () => {
  const template = readFileSync(fileURLToPath(new URL('../compose/forgejo/templates/custom/footer.tmpl', import.meta.url)), 'utf8');
  assert.ok(template.includes(`type: '${ASKED}'`), 'asks');
  assert.ok(template.includes(`'${ANSWERED}'`), 'hears');
  assert.match(template, /\.textContent = data\.words/);
  assert.doesNotMatch(template, /innerHTML|insertAdjacentHTML|outerHTML/);
  assert.match(template, /\.href = '\{\{AppSubUrl\}\}\/'/);
  // Only beside the recovery key, which Forgejo shows once, as its message of success on the
  // security settings once a second factor is set up, and only in a window something opened.
  assert.match(template, /^\{\{if \.PageIsSettingsSecurity\}\}\{\{if \.TOTPEnrolled\}\}\{\{if \.Flash\}\}\{\{if \.Flash\.SuccessMsg\}\}/);
  assert.match(template, /source !== window\.opener/);
});
