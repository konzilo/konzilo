// What the editor's *Users* page asks of the service and makes of its answers (ADR 0008), before it
// is React: the people with a role, a colleague added, a new link sent, each problem beside its
// field, and each refusal by its reason in the interface language. The service's side is proved in
// service-users.test.js, and the two meet in a real browser in the acceptance suite's
// users.test.js.

import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { addColleague, colleagueProblemsShown, readUsers, refusalShown, roleShown, sendLink } from '../src/cms/users/client.js';

after(() => useInterfaceLanguage('en'));

const SHOWN = { people: [{ login: 'anna', name: 'Anna Admin', email: 'anna@example.org', role: 'admin', signedIn: true, seeded: false }], mail: true };

function service(status, body) {
  const asked = [];
  const ask = async (address, { method = 'GET', headers, body: sent }) => {
    asked.push({ path: new URL(address, 'http://admin').pathname, method, headers, body: sent === undefined ? undefined : JSON.parse(sent) });
    return { ok: status < 400, status, json: async () => body };
  };
  return { asked, ask };
}

describe('asking the service', () => {
  test('reads the people, adds a colleague and sends a new link, with the editor\'s credential', async () => {
    const credential = () => 'token mine';
    const listed = service(200, SHOWN);
    assert.deepEqual(await readUsers({ credential, ask: listed.ask }), { users: SHOWN });
    const added = service(201, { ...SHOWN, added: { login: 'ebba', sent: true } });
    const given = { login: 'ebba', name: 'Ebba Editor', email: 'ebba@example.org', role: 'editor' };
    assert.deepEqual(await addColleague({ credential, given, ask: added.ask }), { users: { ...SHOWN, added: { login: 'ebba', sent: true } } });
    const linked = service(202, { sent: true });
    assert.deepEqual(await sendLink({ credential, login: 'olle.o', ask: linked.ask }), { sent: true });
    assert.deepEqual([...listed.asked, ...added.asked, ...linked.asked], [
      { path: '/_konzilo/users', method: 'GET', headers: { authorization: 'token mine' }, body: undefined },
      { path: '/_konzilo/users', method: 'POST', headers: { authorization: 'token mine', 'content-type': 'application/json' }, body: given },
      { path: '/_konzilo/users/olle.o/link', method: 'POST', headers: { authorization: 'token mine' }, body: undefined },
    ]);
  });

  test('gives the problems of a colleague refused, by their fields, and a refusal by its reason', async () => {
    const credential = () => 'token mine';
    assert.deepEqual(await addColleague({ credential, given: {}, ask: service(400, { problems: { login: 'missing' } }).ask }), { problems: { login: 'missing' } });
    assert.deepEqual(await addColleague({ credential, given: {}, ask: service(409, { refused: 'noMail' }).ask }), { refused: 'noMail' });
    assert.deepEqual(await addColleague({ credential, given: {}, ask: service(503, { refused: 'unanswered' }).ask }), { refused: 'unanswered' });
    assert.deepEqual(await sendLink({ credential, login: 'olle', ask: service(409, { refused: 'tooSoon' }).ask }), { refused: 'tooSoon' });
  });

  test('tells an Editor that the page is an Admin\'s, and nothing where it cannot be told', async () => {
    assert.deepEqual(await readUsers({ credential: () => 'token ebba', ask: service(403, {}).ask }), { adminOnly: true });
    assert.equal(await readUsers({ credential: () => 'token rut', ask: service(401, {}).ask }), null);
    assert.equal(await readUsers({ credential: () => null, ask: () => assert.fail('asks nothing') }), null);
    assert.equal(await addColleague({ credential: () => 'token mine', given: {}, ask: service(502, {}).ask }), null);
    assert.equal(await sendLink({ credential: () => 'token mine', login: 'olle', ask: service(404, {}).ask }), null);
  });
});

describe('the words', () => {
  test('say each problem beside its field, and each refusal by its reason', () => {
    useInterfaceLanguage('en');
    assert.deepEqual(colleagueProblemsShown({ login: 'taken', email: 'notAddress', role: 'something new' }), {
      login: 'Someone has this username already.',
      email: 'Write a whole e-mail address, such as anna@example.com.',
      role: 'This cannot be read.',
    });
    assert.equal(refusalShown('noMail'), 'No colleague can be added until the site\'s Forgejo can send mail, since the link to choose a password comes by mail.');
    assert.equal(refusalShown('something new'), 'Could not do that just now.');
    useInterfaceLanguage('sv');
    assert.equal(roleShown('reviewer'), 'Granskare');
    assert.equal(colleagueProblemsShown({ email: 'taken' }).email, 'Ett annat konto har redan den här e-postadressen.');
  });
});
