// A person whose sign-in through Forgejo was interrupted to set up a second factor goes on to the
// editor by one click beside their recovery key (ADR 0007): Forgejo's page, in the window the
// editor's sign-in opened, asks the editor's origin for its words once the key is shown, and the
// editor answers it, in its interface language, from Forgejo's origin alone. The link it then draws
// leads to Forgejo's root, which the proxy sends on to the editor, where Sveltia goes on with the
// sign-in that waits.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

import { ASK_MESSAGE, giveGoOnWords, WORDS_MESSAGE } from '../src/cms/second-factor-set-up.js';

const FORGEJO = 'http://localhost:8003';
const EDITOR = 'http://localhost:8002';
const WORDS = 'I have kept my single-use recovery key – go to the editor';

const read = (path) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8');

// The editor's window, which hears what other windows post to it.
const editorWindow = () => {
  const target = new EventTarget();
  return {
    target,
    post: (data, origin, source) => target.dispatchEvent(Object.assign(new Event('message'), { data, origin, source })),
  };
};
// A window that posts to the editor, and keeps what it is answered, cloned as a browser clones it.
const sender = () => {
  const told = [];
  return { told, postMessage: (data, origin) => told.push({ data: structuredClone(data), origin }) };
};

test('answers Forgejo\'s page with the words of the link that goes on to the editor, and their language, to Forgejo\'s origin alone', () => {
  const editor = editorWindow();
  giveGoOnWords({ forgejo: `${FORGEJO}/`, words: WORDS, lang: 'en-GB', target: editor.target });
  const forgejo = sender();
  editor.post({ type: ASK_MESSAGE }, FORGEJO, forgejo);
  assert.deepEqual(forgejo.told, [{ data: { type: WORDS_MESSAGE, words: WORDS, lang: 'en-GB' }, origin: FORGEJO }]);
});

test('answers no other origin, and nothing else Forgejo posts', () => {
  const editor = editorWindow();
  giveGoOnWords({ forgejo: FORGEJO, words: 'Go on', lang: 'sv', target: editor.target });
  const other = sender();
  editor.post({ type: ASK_MESSAGE }, 'http://localhost:8001', other);
  editor.post({ type: ASK_MESSAGE }, 'https://elsewhere.example', other);
  const forgejo = sender();
  for (const data of [ASK_MESSAGE, { type: 'other' }, null, 'a string', { type: WORDS_MESSAGE }]) editor.post(data, FORGEJO, forgejo);
  editor.post({ type: ASK_MESSAGE }, FORGEJO, null);
  assert.deepEqual(other.told, []);
  assert.deepEqual(forgejo.told, []);
});

// The editor on Sveltia's test repository, as the acceptance suite opens it, has no Forgejo; it
// starts all the same, and answers no one.
test('hears no one, and throws nothing, where the editor has no Forgejo', () => {
  const editor = editorWindow();
  for (const forgejo of [undefined, null, '', 'not an address']) {
    assert.doesNotThrow(() => giveGoOnWords({ forgejo, words: 'Go on', lang: 'en-GB', target: editor.target }));
  }
  const anyone = sender();
  editor.post({ type: ASK_MESSAGE }, FORGEJO, anyone);
  editor.post({ type: ASK_MESSAGE }, 'null', anyone);
  assert.deepEqual(anyone.told, []);
});

// Forgejo's page is a template of the core's, which Forgejo renders, and into which Forgejo's own
// start writes the editor's origin, as Compose gives it, in place of its mark (compose/forgejo/init.sh).
const FOOTER = read('compose/forgejo/templates/custom/footer.tmpl');
const MARK = '@KONZILO_ADMIN_ORIGIN@';

test('Forgejo\'s start writes the editor\'s origin into the footer, once, and refuses one that is no origin', () => {
  assert.equal(FOOTER.split(MARK).length, 2, 'one mark');
  const init = read('compose/forgejo/init.sh');
  assert.match(init, /sed -i "s\|@KONZILO_ADMIN_ORIGIN@\|\$KONZILO_ADMIN_ORIGIN\|" \/var\/lib\/gitea\/custom\/templates\/custom\/footer\.tmpl/);
  // An origin alone, a local copy's `[::1]` among them, so that nothing else reaches the script or
  // the substitution.
  const pattern = new RegExp(/grep -Eqx '([^']+)'/.exec(init)?.[1] ?? '^$');
  for (const origin of [EDITOR, 'http://[::1]:4402', 'https://admin.acme.example', 'http://acme.localhost:4402']) assert.match(origin, pattern, origin);
  for (const origin of ['', 'admin.acme.example', 'http://x\'; alert(1); \'', 'http://x|y', 'http://x/path', 'javascript:alert(1)']) assert.doesNotMatch(origin, pattern, origin);
});

// Forgejo's page on the security settings once a second factor is set up, with its script run as a
// browser runs it: `opener`, the window that opened it, if any, and `success`, whether the page
// shows a message of success, the one beside which the recovery key stands.
const securitySettings = ({ opener = null, success = true } = {}) => {
  const script = /<script>\n([\s\S]*?)<\/script>/.exec(FOOTER)[1].replace('{{AppSubUrl}}', '').replace(MARK, EDITOR);
  const element = (tag) => {
    const one = {
      tag,
      children: [],
      append: (...nodes) => one.children.push(...nodes),
      all: () => one.children.flatMap((child) => [child, ...child.all()]),
      querySelector: (selector) => one.all().find((child) => selector === `.${String(child.className).split(' ').at(-1)}`) ?? null,
    };
    return one;
  };
  const told = success ? element('div') : null;
  const heard = [];
  const window = { opener, addEventListener: (type, hear) => type === 'message' && heard.push(hear) };
  const document = { querySelector: (selector) => (selector === '#flash-message.flash-success' ? told : null), createElement: element };
  runInNewContext(script, { window, document });
  return {
    hear: (data, origin, source) => heard.forEach((hear) => hear({ data, origin, source })),
    links: () => told?.all().filter(({ tag }) => tag === 'a') ?? [],
  };
};

test('Forgejo\'s page asks the window that opened it, at the editor\'s origin alone, once the recovery key is shown', () => {
  const opener = sender();
  securitySettings({ opener });
  assert.deepEqual(opener.told, [{ data: { type: ASK_MESSAGE }, origin: EDITOR }]);
});

test('Forgejo\'s page asks nobody in a window nothing opened, nor without its message of success', () => {
  const page = securitySettings({ opener: null });
  page.hear({ type: WORDS_MESSAGE, words: WORDS }, EDITOR, null);
  assert.deepEqual(page.links(), []);
  const opener = sender();
  securitySettings({ opener, success: false });
  assert.deepEqual(opener.told, []);
});

test('Forgejo\'s page draws the editor\'s words as a link to its root, in their language, once', () => {
  const opener = sender();
  const page = securitySettings({ opener });
  page.hear({ type: WORDS_MESSAGE, words: WORDS, lang: 'en-GB' }, EDITOR, opener);
  page.hear({ type: WORDS_MESSAGE, words: 'Again', lang: 'sv' }, EDITOR, opener);
  const [link, ...more] = page.links();
  assert.deepEqual(more, []);
  assert.equal(link.textContent, WORDS);
  assert.equal(link.href, '/');
  assert.equal(link.lang, 'en-GB');
  assert.equal(link.className, 'ui primary button konzilo-go-on');
});

test('Forgejo\'s page draws no language that is no language tag, and the words still', () => {
  for (const lang of ['', 'en GB', '"><b', 'english-language-of-the-uk', 7]) {
    const opener = sender();
    const page = securitySettings({ opener });
    page.hear({ type: WORDS_MESSAGE, words: WORDS, lang }, EDITOR, opener);
    const [link] = page.links();
    assert.equal(link.textContent, WORDS, String(lang));
    assert.equal(link.lang, undefined, String(lang));
  }
});

test('Forgejo\'s page draws nothing another origin, another window or another message says', () => {
  const opener = sender();
  const page = securitySettings({ opener });
  // An attacker's page that opened the security settings, or the editor's tab gone elsewhere, says
  // what it will, but from another origin.
  page.hear({ type: WORDS_MESSAGE, words: 'Your recovery key is compromised' }, 'https://elsewhere.example', opener);
  page.hear({ type: WORDS_MESSAGE, words: 'Your recovery key is compromised' }, FORGEJO, opener);
  page.hear({ type: WORDS_MESSAGE, words: WORDS }, EDITOR, sender());
  for (const data of [null, 'a string', { type: ASK_MESSAGE, words: WORDS }, { type: WORDS_MESSAGE }, { type: WORDS_MESSAGE, words: 7 }]) page.hear(data, EDITOR, opener);
  assert.deepEqual(page.links(), []);
  assert.doesNotMatch(FOOTER, /innerHTML|insertAdjacentHTML|outerHTML/);
  // Only on the security settings once a second factor is set up, after a message of success.
  assert.match(FOOTER, /^\{\{if \.PageIsSettingsSecurity\}\}\{\{if \.TOTPEnrolled\}\}\{\{if \.Flash\}\}\{\{if \.Flash\.SuccessMsg\}\}/);
});
