// What the *Users* page asks of the service (ADR 0008), and what it makes of the answers: the
// people with a role, and the removed accounts where the page shows them, a colleague added, a new
// link sent, to one person or to everyone who has not signed in yet, and what that did said, a
// role changed, a colleague removed, a removed account given a role or deleted, each problem beside
// its field, and each refusal by its reason. It holds no React.

import { say } from '../interface-language.js';
import { wordsShown } from '../refusals.js';
import { askAsAdmin, fetching } from '../service.js';
import { countShown } from '../sources/client.js';

const USERS_PATH = '/_konzilo/users';

// The address of `path` below the page's, asking for the removed accounts too where `removed`.
const addressOf = (path, removed) => `${USERS_PATH}${path}${removed ? '?removed' : ''}`;
// What a person's own address below the page's is, for `action`.
const ofPerson = (login, action) => `/${encodeURIComponent(login)}/${action}`;

// What the service answers, as the page takes it, by `ok(body)` for an answer it took: { problems }
// for a colleague it refused, { refused } for what it would not do, by its reason, { adminOnly }
// for one who may write and is no Admin, or null where it cannot be told.
const answered = (address, init, { credential, ask, ok }) => askAsAdmin(address, init, {
  credential,
  ask,
  read: async (answer) => {
    if ([400, 409, 503].includes(answer.status)) {
      const { problems, refused, login } = await answer.json();
      if (problems) return { problems };
      if (refused === 'removed' && typeof login === 'string') return { refused, login };
      return refused ? { refused } : null;
    }
    return answer.ok ? ok(await answer.json()) : null;
  },
});

const asJson = (body) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const asUsers = (users) => ({ users });

// The people with a role, and whether Forgejo can send mail, { people, mail }, and where `removed`
// every removed account too, `removed`, as { users }.
export const readUsers = ({ credential, removed = false, ask = fetching() }) => answered(addressOf('', removed), { method: 'GET' }, { credential, ask, ok: asUsers });

// A colleague an Admin adds, { login, name, email, role }: the people as readUsers() gives them,
// with `added`, { login, sent }, whether the mail with the link went; or { refused: 'removed',
// login } for a removed account's username, which is offered a role instead.
export const addColleague = ({ credential, given, removed = false, ask = fetching() }) => answered(addressOf('', removed), asJson(given), { credential, ask, ok: asUsers });

// `login`'s role changed to `role`: the people as readUsers() gives them.
export const changeRole = ({ credential, login, role, removed = false, ask = fetching() }) => answered(addressOf(ofPerson(login, 'role'), removed), asJson({ role }), { credential, ask, ok: asUsers });

// `login` removed, their account shut and kept: the people as readUsers() gives them.
export const removeColleague = ({ credential, login, removed = false, ask = fetching() }) => answered(addressOf(ofPerson(login, 'remove'), removed), { method: 'POST' }, { credential, ask, ok: asUsers });

// The removed account `login` given `role`, its sign-in opened: the people as readUsers() gives
// them.
export const restoreAccount = ({ credential, login, role, removed = false, ask = fetching() }) => answered(addressOf(ofPerson(login, 'restore'), removed), asJson({ role }), { credential, ask, ok: asUsers });

// The removed account `login` deleted, `confirmation` the username the Admin typed to confirm it:
// the people as readUsers() gives them, or { problems: { confirmation } } where it is not the
// username.
export const deleteAccount = ({ credential, login, confirmation, removed = false, ask = fetching() }) => answered(addressOf(ofPerson(login, 'delete'), removed), asJson({ confirmation }), { credential, ask, ok: asUsers });

// A new link to choose a password, mailed to `login`, who has not signed in yet: { sent }.
export const sendLink = ({ credential, login, ask = fetching() }) => answered(addressOf(ofPerson(login, 'link'), false), { method: 'POST' }, { credential, ask, ok: ({ sent }) => ({ sent: sent === true }) });

// A new link to choose a password, mailed to each person listed who has not signed in yet, in one
// request: { sent, notSent }, the logins it went to, and each other { login, refused } by why it
// did not; or { refused }, `allSignedIn` where nobody is waiting for one, or `noMail`.
export const sendLinks = ({ credential, ask = fetching() }) => answered(addressOf('/links', false), { method: 'POST' }, {
  credential,
  ask,
  ok: ({ sent, notSent }) => ({ sent: Array.isArray(sent) ? sent : [], notSent: Array.isArray(notSent) ? notSent : [] }),
});

// How many of `people` the button that sends everyone a new link sends one to: each who has not
// signed in yet, or none where Forgejo cannot send mail, `mail`, and the button is not offered.
export const waitingForLinks = ({ people, mail }) => (mail ? people.filter((person) => !person.removed && !person.signedIn).length : 0);

// The label of the button that sends a new link to each of the `count` who have not signed in yet.
export const sendLinksShown = (count) => countShown({ one: 'users.sendLinks.one', other: 'users.sendLinks.other' }, count);

// What sending everyone a new link did, as the page says it, `people` naming each by their full
// name and address: `said`, how many went out of how many, and `notSent`, a line for each person
// none went to, with why, one who no longer has a role among them.
const LINKS_SENT = { one: 'users.linksSent.one', other: 'users.linksSent.other' };
const LINKS_NONE = { one: 'users.linksNone.one', other: 'users.linksNone.other' };

export function linksShown({ sent, notSent }, people) {
  const total = sent.length + notSent.length;
  let said;
  if (notSent.length === 0) said = countShown(LINKS_SENT, total);
  else if (sent.length === 0) said = countShown(LINKS_NONE, total);
  else said = wordsShown({ name: 'users.linksSome', values: { sent: { number: sent.length }, total: { number: total } } });
  return {
    said,
    notSent: notSent.map(({ login, refused }) => {
      const person = people.find((one) => one.login === login);
      const why = refused === 'unknown' ? say('users.refusedUnknown') : refusalShown(refused);
      return person ? say('users.linkNotSent', { name: person.name, email: person.email, why }) : say('users.linkNotSentLogin', { login, why });
    }),
  };
}

const ROLES = { admin: 'users.roleAdmin', editor: 'users.roleEditor', reviewer: 'users.roleReviewer' };

// A role's name in the interface language.
export const roleShown = (role) => say(ROLES[role] ?? 'users.problemMalformed');

const PROBLEMS = {
  missing: 'users.problemMissing',
  notName: 'users.problemNotName',
  tooLong: 'users.problemTooLong',
  notAddress: 'users.problemNotAddress',
  unknown: 'users.problemUnknown',
  taken: 'users.problemTaken',
  notAllowed: 'users.problemNotAllowed',
};

// An address's own words for a problem, where it has them.
const EMAIL_PROBLEMS = { taken: 'users.problemEmailTaken', refused: 'users.problemEmailRefused' };

// The service's problems, by the field's name, each as the page shows it beside its field: a taken
// address, and one Forgejo refuses, in words of their own.
export const colleagueProblemsShown = (problems) => Object.fromEntries(Object.entries(problems).map(([field, problem]) => [
  field,
  say((field === 'email' && EMAIL_PROBLEMS[problem]) || PROBLEMS[problem] || 'users.problemMalformed'),
]));

const REFUSALS = {
  noMail: 'users.refusedNoMail',
  tooSoon: 'users.refusedTooSoon',
  signedIn: 'users.refusedSignedIn',
  unanswered: 'users.refusedUnanswered',
  lastAdmin: 'users.refusedLastAdmin',
  holds: 'users.refusedHolds',
  allSignedIn: 'users.refusedAllSignedIn',
};

// What the service would not do, by its reason, in the interface language.
export const refusalShown = (refused) => say(REFUSALS[refused] ?? 'users.refusedOther');
