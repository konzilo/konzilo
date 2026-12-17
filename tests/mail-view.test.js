// The editor's *Mail* page as it is drawn, on a React of a few lines: where the mail server in use
// is a local copy's mailbox (ADR 0003), it says so and links to the mailbox's page; elsewhere it
// says nothing of it. What the page asks of the service is proved in mail-client.test.js.

import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { mailPage } from '../src/cms/mail/view.js';
import { aReact, find, textOf } from './lib/react.js';

const SETTINGS = {
  mailbox: null,
  ownServer: true,
  adapter: 'smtp',
  smtp: { host: 'mailbox', port: 1025, security: 'none', username: '', password: false, sender: 'konzilo@localhost.invalid' },
  forms: [{ name: 'contact', label: 'Contact us', recipients: [], retention: 30 }],
  failure: null,
};

async function drawn(settings) {
  const { react, draw } = aReact();
  globalThis.__SVELTIA_CMS_REACT__ = react;
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => settings });
  return draw(mailPage({ credential: () => 'token anna' }));
}

afterEach(() => {
  delete globalThis.fetch;
  delete globalThis.__SVELTIA_CMS_REACT__;
});

// The link says to a screen reader, in words unseen, that it opens a new tab (WCAG G201).
test('says that mail lands in the local mailbox where it does, and links to its page in a tab of its own, saying so', async () => {
  for (const [language, said, open] of [
    ['en', /The site’s mail lands in this local copy’s mailbox, which keeps it and sends it no further\./, 'Open the local mailbox (opens in a new tab)'],
    ['sv', /Webbplatsens e-post hamnar i den här lokala kopians brevlåda, som behåller den och inte skickar den vidare\./, 'Öppna den lokala brevlådan (öppnas i en ny flik)'],
  ]) {
    useInterfaceLanguage(language);
    const tree = await drawn({ ...SETTINGS, mailbox: 'http://localhost:20005' });
    const links = find(tree, (element) => element.type === 'a');
    assert.equal(links.length, 1, language);
    assert.deepEqual([links[0].props.href, links[0].props.target, links[0].props.rel, textOf(links[0])], ['http://localhost:20005', '_blank', 'noopener', open]);
    const [unseen] = find(links[0], (element) => element.type === 'span');
    assert.equal(unseen?.props.style?.position, 'absolute', `${language}: the note is unseen`);
    assert.equal(unseen.props.style.clip, 'rect(0 0 0 0)', language);
    assert.match(textOf(tree), said);
  }
});

test('says nothing of a mailbox where mail goes elsewhere', async () => {
  useInterfaceLanguage('en');
  const tree = await drawn({ ...SETTINGS, smtp: { ...SETTINGS.smtp, host: 'smtp.example.com' } });
  assert.deepEqual(find(tree, (element) => element.type === 'a'), []);
  assert.doesNotMatch(textOf(tree), /mailbox/);
});

// Forgejo reads its mailer only when it starts, so on a server of its own its mail is the server's
// settings', apart from the forms' mail this page sets (ADR 0003), which the page says to an Admin
// under its first line; a local copy's goes where its `.env` says, its mailbox as new-site writes
// it, and the page says nothing of it.
test('says on a server of its own that Forgejo\'s own mail is set in the server\'s settings, apart from what the page sets', async () => {
  for (const [language, said] of [
    ['en', 'The mail the site’s Forgejo sends, such as a colleague’s link to choose a password, is not set here: it goes through the mail server the server’s settings name, which whoever runs the server changes.'],
    ['sv', 'E-posten som webbplatsens Forgejo skickar, som länken där en kollega väljer sitt lösenord, ställs inte in här: den går genom den e-postserver som serverns inställningar anger, och som den som driver servern ändrar.'],
  ]) {
    useInterfaceLanguage(language);
    const tree = await drawn(SETTINGS);
    const lines = find(tree, (element) => element.type === 'p').map(textOf);
    assert.equal(lines[1], said, language);
  }
});

test('says nothing of Forgejo\'s own mail on a local copy', async () => {
  for (const language of ['en', 'sv']) {
    useInterfaceLanguage(language);
    const tree = await drawn({ ...SETTINGS, ownServer: false });
    assert.doesNotMatch(textOf(tree), /Forgejo/, language);
  }
});
