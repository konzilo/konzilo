// A colleague an Admin adds on the *Users* page (ADR 0008), as the service checks it before it asks
// the accounts' program, and as the program checks it again before it asks Forgejo: a name Forgejo
// takes for an account, a full name, an e-mail address and a role.

import { isEmailAddress } from '../service/email-address.js';
import { isPersonName, ROLES } from '../people.js';

// The longest full name Forgejo keeps.
const NAME_AT_MOST = 100;

// `given`, as a request's body has it: { colleague }, { login, name, email, role } with the full
// name trimmed, or { problems }, each field's by its reason's name: `missing`, `notName`,
// `tooLong`, `notAddress` or `unknown`.
export function checkColleague(given) {
  const problems = {};
  const text = (value) => (typeof value === 'string' ? value.trim() : '');
  const login = text(given?.login);
  const name = text(given?.name);
  const email = text(given?.email);
  const role = text(given?.role);
  if (login === '') problems.login = 'missing';
  else if (!isPersonName(login)) problems.login = 'notName';
  if (name === '') problems.name = 'missing';
  else if (name.length > NAME_AT_MOST || /[\u0000-\u001f\u007f]/.test(name)) problems.name = 'tooLong';
  if (email === '') problems.email = 'missing';
  else if (!isEmailAddress(email)) problems.email = 'notAddress';
  if (role === '') problems.role = 'missing';
  else if (!Object.hasOwn(ROLES, role)) problems.role = 'unknown';
  return Object.keys(problems).length > 0 ? { problems } : { colleague: { login, name, email, role } };
}
