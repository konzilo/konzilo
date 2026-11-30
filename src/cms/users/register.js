// The *Users* page in Sveltia (ADR 0008), on every site: the people with a role, and a colleague
// added, for an Admin alone, which the service decides.

import { say } from '../interface-language.js';
import { usersPage } from './view.js';

export function registerUsers(CMS) {
  CMS.registerCustomPage({ id: 'users', label: say('users.page'), icon: 'group', component: usersPage() });
}
