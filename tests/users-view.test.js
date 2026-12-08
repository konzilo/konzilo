// The editor's *Users* page as it is drawn, on a React of a few lines: the button that sends a new
// link to everyone who has not signed in yet, labelled by how many it sends one to, offered only
// where someone has not and Forgejo sends mail; where Forgejo sends none, neither it nor the form
// that adds a colleague, but the reason. What the page asks of the service is proved in
// users-client.test.js.

import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { usersPage } from '../src/cms/users/view.js';
import { aReact, find, textOf } from './lib/react.js';

const PEOPLE = [
  { login: 'anna', name: 'Anna Admin', email: 'anna@example.org', role: 'admin', signedIn: true, seeded: false },
  { login: 'ebba', name: 'Ebba Editor', email: 'ebba@example.org', role: 'editor', signedIn: false, seeded: false },
  { login: 'rut', name: 'Rut Reviewer', email: 'rut@example.org', role: 'reviewer', signedIn: false, seeded: false },
];

// A service that answers the page's listing with `people` and `mail`.
function service(people, mail) {
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ people, mail }) });
}

async function drawn(people, mail) {
  const { react, draw } = aReact();
  globalThis.__SVELTIA_CMS_REACT__ = react;
  service(people, mail);
  return draw(usersPage({ credential: () => 'token anna' }));
}

const buttons = (tree) => find(tree, (element) => element.type === 'button').map(textOf);

afterEach(() => {
  delete globalThis.fetch;
  delete globalThis.__SVELTIA_CMS_REACT__;
});

test('offers to send new links to everyone who has not signed in yet, labelled by how many', async () => {
  useInterfaceLanguage('en');
  assert.ok(buttons(await drawn(PEOPLE, true)).includes('Send new links to 2 people'));
  assert.ok(buttons(await drawn(PEOPLE.slice(0, 2), true)).includes('Send a new link to 1 person'));
  assert.ok(!buttons(await drawn(PEOPLE.slice(0, 1), true)).some((label) => /^Send (?:a )?new links? to/.test(label)), 'none where everyone has signed in');
});

test('offers no link and no form where Forgejo sends no mail, and says why', async () => {
  useInterfaceLanguage('en');
  const tree = await drawn(PEOPLE, false);
  assert.ok(find(tree, (element) => element.props.className === 'konzilo-users').length > 0, 'the page itself');
  assert.deepEqual(buttons(tree).filter((label) => /new link/i.test(label)), [], 'neither for everyone nor for one');
  assert.equal(find(tree, (element) => element.type === 'form').length, 0, 'no form to add a colleague');
  const alerts = find(tree, (element) => element.props.role === 'alert').map(textOf);
  assert.ok(alerts.some((said) => /mail/i.test(said)), alerts.join(' | '));
});
