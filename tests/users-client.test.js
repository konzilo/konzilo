// What the editor's *Users* page asks of the service and makes of its answers (ADR 0008), before it
// is React: the people with a role, a colleague added, a new link sent, to one or to everyone who has
// not signed in yet, and what that did said, a role changed, a colleague
// removed, a removed account given a role or deleted, each problem beside its field, and each
// refusal by its reason in the interface language. The service's side is proved in
// service-users.test.js, and the two meet in a real browser in the acceptance suite's
// users.test.js.

import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { addColleague, changeRole, colleagueProblemsShown, deleteAccount, linksShown, readUsers, refusalShown, removeColleague, restoreAccount, roleShown, sendLink, sendLinks, sendLinksShown, waitingForLinks } from '../src/cms/users/client.js';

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

  test('sends a new link to everyone who has not signed in yet, in one request, and gives whom it went to and why it went to nobody else', async () => {
    const credential = () => 'token mine';
    const answer = { sent: ['olle', 'rut'], notSent: [{ login: 'ebba', refused: 'tooSoon' }] };
    const one = service(202, answer);
    assert.deepEqual(await sendLinks({ credential, ask: one.ask }), answer);
    assert.deepEqual(one.asked, [{ path: '/_konzilo/users/links', method: 'POST', headers: { authorization: 'token mine' }, body: undefined }]);
    assert.deepEqual(await sendLinks({ credential, ask: service(409, { refused: 'allSignedIn' }).ask }), { refused: 'allSignedIn' });
    assert.deepEqual(await sendLinks({ credential, ask: service(409, { refused: 'noMail' }).ask }), { refused: 'noMail' });
    assert.deepEqual(await sendLinks({ credential, ask: service(503, { refused: 'unanswered' }).ask }), { refused: 'unanswered' });
    assert.equal(await sendLinks({ credential, ask: service(502, {}).ask }), null);
  });

  test('changes a role, removes a colleague, gives a removed account a role and deletes one, each with the removed accounts where the page shows them', async () => {
    const credential = () => 'token mine';
    const withRemoved = { ...SHOWN, removed: [{ login: 'stig', name: 'Stig', email: 'stig@example.org', removed: true, seeded: false }] };
    const one = service(200, withRemoved);
    assert.deepEqual(await readUsers({ credential, removed: true, ask: one.ask }), { users: withRemoved });
    assert.deepEqual(await changeRole({ credential, login: 'ebba', role: 'admin', ask: one.ask }), { users: withRemoved });
    assert.deepEqual(await removeColleague({ credential, login: 'ebba', removed: true, ask: one.ask }), { users: withRemoved });
    assert.deepEqual(await restoreAccount({ credential, login: 'stig', role: 'reviewer', removed: true, ask: one.ask }), { users: withRemoved });
    assert.deepEqual(await deleteAccount({ credential, login: 'stig', confirmation: 'stig', removed: true, ask: one.ask }), { users: withRemoved });
    assert.deepEqual(one.asked.map(({ path, method, body }) => [path, method, body]), [
      ['/_konzilo/users', 'GET', undefined],
      ['/_konzilo/users/ebba/role', 'POST', { role: 'admin' }],
      ['/_konzilo/users/ebba/remove', 'POST', undefined],
      ['/_konzilo/users/stig/restore', 'POST', { role: 'reviewer' }],
      ['/_konzilo/users/stig/delete', 'POST', { confirmation: 'stig' }],
    ]);
    const queries = [];
    const asking = service(200, SHOWN);
    const ask = (address, init) => (queries.push(new URL(address, 'http://admin').search), asking.ask(address, init));
    await readUsers({ credential, removed: true, ask });
    await readUsers({ credential, ask });
    await changeRole({ credential, login: 'ebba', role: 'admin', removed: true, ask });
    await addColleague({ credential, given: {}, removed: true, ask });
    assert.deepEqual(queries, ['?removed', '', '?removed', '?removed']);
  });

  test('gives the refusal of the last Admin, and the removed account a new colleague\'s username names', async () => {
    const credential = () => 'token mine';
    assert.deepEqual(await changeRole({ credential, login: 'anna', role: 'editor', ask: service(409, { refused: 'lastAdmin' }).ask }), { refused: 'lastAdmin' });
    assert.deepEqual(await removeColleague({ credential, login: 'anna', ask: service(409, { refused: 'lastAdmin' }).ask }), { refused: 'lastAdmin' });
    assert.deepEqual(await addColleague({ credential, given: {}, ask: service(409, { refused: 'removed', login: 'stig' }).ask }), { refused: 'removed', login: 'stig' });
    assert.equal(await restoreAccount({ credential, login: 'nils', role: 'editor', ask: service(404, {}).ask }), null);
  });

  test('gives the refusal to delete an account that holds what only a purge would delete, and a typed name that is not the username', async () => {
    const credential = () => 'token mine';
    assert.deepEqual(await deleteAccount({ credential, login: 'stig', confirmation: 'stig', ask: service(409, { refused: 'holds' }).ask }), { refused: 'holds' });
    assert.deepEqual(await deleteAccount({ credential, login: 'stig', confirmation: 'Stig', ask: service(400, { problems: { confirmation: 'mismatch' } }).ask }), { problems: { confirmation: 'mismatch' } });
    assert.equal(await deleteAccount({ credential, login: 'ebba', confirmation: 'ebba', ask: service(404, {}).ask }), null);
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

describe('the links to everyone who has not signed in yet', () => {
  const PEOPLE = [
    { login: 'anna', name: 'Anna Admin', email: 'anna@example.org', signedIn: true },
    { login: 'ebba', name: 'Ebba Editor', email: 'ebba@example.org', signedIn: false },
    { login: 'olle', name: 'olle', email: 'olle@example.org', signedIn: false },
    { login: 'rut', name: 'Rut Reviewer', email: 'rut@example.org', signedIn: false },
  ];

  test('are offered where someone listed has not signed in and Forgejo sends mail, and nowhere else', () => {
    assert.equal(waitingForLinks({ people: PEOPLE, mail: true }), 3);
    assert.equal(waitingForLinks({ people: PEOPLE, mail: false }), 0);
    assert.equal(waitingForLinks({ people: PEOPLE.slice(0, 1), mail: true }), 0);
    assert.equal(waitingForLinks({ people: [], mail: true }), 0);
  });

  test('say how many went, and name each person none went to with why, in the interface language', () => {
    useInterfaceLanguage('en');
    assert.deepEqual(linksShown({ sent: ['ebba', 'olle', 'rut'], notSent: [] }, PEOPLE), { said: 'A new link to choose a password is on its way to each of the 3 who have not signed in yet.', notSent: [] });
    assert.deepEqual(linksShown({ sent: ['olle'], notSent: [{ login: 'ebba', refused: 'tooSoon' }, { login: 'rut', refused: 'failed' }, { login: 'gone', refused: 'unknown' }] }, PEOPLE), {
      said: 'A new link went to 1 of the 4 who have not signed in yet. No link went to:',
      notSent: [
        'Ebba Editor (ebba@example.org): Forgejo sent a mail to this account a few minutes ago, and sends no other until they have passed. Try again in a few minutes.',
        'Rut Reviewer (rut@example.org): Could not do that just now.',
        'gone: This person no longer has a role on the site.',
      ],
    });
    assert.equal(linksShown({ sent: ['olle'], notSent: [] }, PEOPLE).said, 'A new link to choose a password is on its way to the one person who has not signed in yet.');
    assert.equal(linksShown({ sent: [], notSent: [{ login: 'olle', refused: 'signedIn' }] }, PEOPLE).said, 'No new link went to the one person who has not signed in yet:');
    assert.equal(linksShown({ sent: [], notSent: [{ login: 'olle', refused: 'tooSoon' }, { login: 'rut', refused: 'tooSoon' }] }, PEOPLE).said, 'No new link went to any of the 2 who have not signed in yet:');
    useInterfaceLanguage('sv');
    assert.equal(linksShown({ sent: ['ebba', 'olle', 'rut'], notSent: [] }, PEOPLE).said, 'En ny länk för att välja lösenord är på väg till var och en av de 3 som inte har loggat in ännu.');
    assert.equal(linksShown({ sent: ['olle'], notSent: [{ login: 'ebba', refused: 'tooSoon' }] }, PEOPLE).said, 'En ny länk gick till 1 av de 2 som inte har loggat in ännu. Ingen länk gick till:');
    assert.deepEqual(linksShown({ sent: [], notSent: [{ login: 'gone', refused: 'unknown' }] }, PEOPLE), { said: 'Ingen ny länk gick till den enda som inte har loggat in ännu:', notSent: ['gone: Den här personen har inte längre någon roll på webbplatsen.'] });
    assert.equal(refusalShown('allSignedIn'), 'Alla i listan har redan loggat in, så ingen länk skickades.');
    assert.equal(sendLinksShown(3), 'Skicka nya länkar till 3 personer');
    assert.equal(sendLinksShown(1), 'Skicka en ny länk till 1 person');
    useInterfaceLanguage('en');
    assert.equal(refusalShown('allSignedIn'), 'Everyone listed has signed in already, so no link went out.');
    assert.equal(sendLinksShown(3), 'Send new links to 3 people');
    assert.equal(sendLinksShown(1), 'Send a new link to 1 person');
    assert.equal(sendLinksShown(1200), 'Send new links to 1,200 people');
    assert.equal(refusalShown('unknown'), 'Could not do that just now.', 'no role, in the links\' own words alone');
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
    assert.equal(colleagueProblemsShown({ email: 'taken' }).email, 'Another account has this e-mail address already.');
    assert.equal(colleagueProblemsShown({ email: 'refused' }).email, 'Forgejo does not take this e-mail address; write another.');
    assert.equal(refusalShown('noMail'), 'No colleague can be added until the site’s Forgejo can send mail, since the link to choose a password comes by mail.');
    assert.equal(refusalShown('something new'), 'Could not do that just now.');
    assert.equal(refusalShown('lastAdmin'), 'The site must keep at least one Admin, so this Admin keeps their role until someone else is an Admin.');
    assert.match(refusalShown('holds'), /^Forgejo deletes this account only together with what it owns/);
    useInterfaceLanguage('sv');
    assert.equal(roleShown('reviewer'), 'Granskare');
    assert.equal(colleagueProblemsShown({ email: 'taken' }).email, 'Ett annat konto har redan den här e-postadressen.');
    assert.equal(colleagueProblemsShown({ email: 'refused' }).email, 'Forgejo tar inte emot den här e-postadressen; skriv en annan.');
  });
});
