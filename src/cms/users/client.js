// What the *Users* page asks of the service (ADR 0008), and what it makes of the answers: the people
// with a role, a colleague added, a new link sent, each problem beside its field, and each refusal
// by its reason. It holds no React.

import { say } from '../interface-language.js';
import { askAsAdmin, fetching } from '../service.js';

const USERS_PATH = '/_konzilo/users';

// What the service answers, as the page takes it, by `ok(body)` for an answer it took: { problems }
// for a colleague it refused, { refused } for what it would not do, by its reason, { adminOnly }
// for one who may write and is no Admin, or null where it cannot be told.
const answered = (address, init, { credential, ask, ok }) => askAsAdmin(address, init, {
  credential,
  ask,
  read: async (answer) => {
    if ([400, 409, 503].includes(answer.status)) {
      const { problems, refused } = await answer.json();
      if (problems) return { problems };
      return refused ? { refused } : null;
    }
    return answer.ok ? ok(await answer.json()) : null;
  },
});

// The people with a role, and whether Forgejo can send mail, { people, mail }, as { users }.
export const readUsers = ({ credential, ask = fetching() }) => answered(USERS_PATH, { method: 'GET' }, { credential, ask, ok: (users) => ({ users }) });

// A colleague an Admin adds, { login, name, email, role }: the people as readUsers() gives them,
// with `added`, { login, sent }, whether the mail with the link went.
export const addColleague = ({ credential, given, ask = fetching() }) => answered(USERS_PATH, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(given),
}, { credential, ask, ok: (users) => ({ users }) });

// A new link to choose a password, mailed to `login`, who has not signed in yet: { sent }.
export const sendLink = ({ credential, login, ask = fetching() }) => answered(`${USERS_PATH}/${encodeURIComponent(login)}/link`, { method: 'POST' }, { credential, ask, ok: ({ sent }) => ({ sent: sent === true }) });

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

// The service's problems, by the field's name, each as the page shows it beside its field: a taken
// address in words of its own.
export const colleagueProblemsShown = (problems) => Object.fromEntries(Object.entries(problems).map(([field, problem]) => [
  field,
  say(field === 'email' && problem === 'taken' ? 'users.problemEmailTaken' : PROBLEMS[problem] ?? 'users.problemMalformed'),
]));

const REFUSALS = {
  noMail: 'users.refusedNoMail',
  tooSoon: 'users.refusedTooSoon',
  signedIn: 'users.refusedSignedIn',
  unanswered: 'users.refusedUnanswered',
};

// What the service would not do, by its reason, in the interface language.
export const refusalShown = (refused) => say(REFUSALS[refused] ?? 'users.refusedOther');
