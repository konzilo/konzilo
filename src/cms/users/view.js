// The *Users* page (ADR 0008): the people with a role on the site, each with their username, full
// name, address, role and whether they have signed in yet, a new link for one who has not, and a
// mark on each a local copy puts back in their role at every start; and the form that adds a
// colleague as an Admin, an Editor or a Reviewer, who gets a mail from Forgejo with the link to
// choose their own password. Where Forgejo cannot send mail, it says that no colleague can be added
// until it can, and has no form. An Admin alone sees it. It is React, since that is what Sveltia
// takes, with its styles on the elements.

import { CELL as PLAIN_CELL, heldBack, LINE, pageOf, TEXT, useAnswer } from '../admin-page.js';
import { signedInCredential } from '../credential.js';
import { say } from '../interface-language.js';
import { addColleague, colleagueProblemsShown, readUsers, refusalShown, roleShown, sendLink } from './client.js';

const TABLE = { ...TEXT, borderCollapse: 'collapse', width: '100%', marginBottom: 16 };
const CELL = { ...PLAIN_CELL, padding: '8px 12px 8px 0', borderBottom: '1px solid rgba(128, 128, 128, 0.3)' };
const HEAD = { ...CELL, fontWeight: 600 };
const ROW_HEAD = { ...CELL, fontWeight: 'normal' };
const NOTE = { ...TEXT, margin: '4px 0 0', opacity: 0.8 };
const SET = { border: '1px solid rgba(128, 128, 128, 0.3)', borderRadius: 6, margin: '0 0 16px', padding: 12, display: 'grid', gap: 10, maxWidth: '40em' };
const LEGEND = { ...TEXT, fontWeight: 600, padding: '0 4px' };
const FIELD = { ...TEXT, display: 'grid', gap: 4 };
const PROBLEM = { ...TEXT, margin: 0, color: '#b3261e' };

const react = () => globalThis.__SVELTIA_CMS_REACT__;
const ROLES = ['admin', 'editor', 'reviewer'];

// A field with its label, and its problem beside it, of an input or a select, `control`.
function Field({ id, label, problem, control, ...rest }) {
  const { createElement: h } = react();
  return h('div', { style: FIELD },
    h('label', { htmlFor: id }, label),
    h(control, { id, 'aria-invalid': problem ? 'true' : undefined, 'aria-describedby': problem ? `${id}-problem` : undefined, ...rest }),
    problem ? h('p', { id: `${id}-problem`, style: PROBLEM }, problem) : null);
}

// A person with a role, and the way to send them a new link while they have not signed in.
function Person({ person, mail, onTold }) {
  const { createElement: h, useState } = react();
  const [busy, setBusy] = useState(false);
  const link = async () => {
    setBusy(true);
    const result = await sendLink({ credential: signedInCredential, login: person.login });
    setBusy(false);
    if (result?.sent) onTold(say('users.linkSent', { email: person.email }), 'status');
    else onTold(result?.refused ? refusalShown(result.refused) : say('users.failed'), 'alert');
  };
  return h('tr', { 'data-login': person.login },
    h('th', { scope: 'row', style: ROW_HEAD }, person.login,
      person.seeded ? h('p', { style: NOTE }, say('users.seeded')) : null),
    h('td', { style: CELL }, person.name),
    h('td', { style: CELL }, person.email),
    h('td', { style: CELL }, roleShown(person.role)),
    h('td', { style: CELL }, person.signedIn ? say('users.signedIn') : [
      say('users.notSignedIn'),
      mail ? h('div', { key: 'link', style: { marginTop: 4 } }, h('button', { type: 'button', disabled: busy, onClick: link }, say('users.sendLink'))) : null,
    ]));
}

// A colleague to add: their username, full name, address and role.
function NewColleague({ onShown, onTold }) {
  const { createElement: h, useState } = react();
  const empty = { login: '', name: '', email: '', role: '' };
  const [draft, setDraft] = useState(empty);
  const [problems, setProblems] = useState({});
  const [said, setSaid] = useState(null);
  const set = (name) => (event) => setDraft({ ...draft, [name]: event.target.value });
  const add = async (event) => {
    event.preventDefault();
    setSaid(say('users.working'));
    const result = await addColleague({ credential: signedInCredential, given: draft });
    if (result?.users) {
      const { added, ...shown } = result.users;
      setDraft(empty);
      setProblems({});
      setSaid(null);
      onShown(shown);
      onTold(say(added.sent ? 'users.added' : 'users.addedNotSent', { name: draft.name.trim(), email: draft.email.trim() }), added.sent ? 'status' : 'alert');
    } else if (result?.problems) {
      setProblems(colleagueProblemsShown(result.problems));
      setSaid(say('users.notSaved'));
    } else {
      setSaid(result?.refused ? refusalShown(result.refused) : say('users.failed'));
    }
  };
  const id = (name) => `konzilo-user-new-${name}`;
  return h('form', { onSubmit: add, noValidate: true },
    h('fieldset', { style: SET },
      h('legend', { style: LEGEND }, say('users.adding')),
      h('p', { style: { ...TEXT, margin: 0 } }, say('users.addHelp')),
      h(Field, { id: id('login'), label: say('users.login'), problem: problems.login, control: 'input', value: draft.login, onChange: set('login'), autoComplete: 'off', spellCheck: false }),
      h(Field, { id: id('name'), label: say('users.name'), problem: problems.name, control: 'input', value: draft.name, onChange: set('name'), autoComplete: 'off' }),
      h(Field, { id: id('email'), label: say('users.email'), problem: problems.email, control: 'input', type: 'email', value: draft.email, onChange: set('email'), autoComplete: 'off' }),
      h(Field, { id: id('role'), label: say('users.role'), problem: problems.role, control: 'select', value: draft.role, onChange: set('role') },
        h('option', { value: '' }, say('users.chooseRole')),
        ROLES.map((role) => h('option', { key: role, value: role }, roleShown(role)))),
      h('div', null, h('button', { type: 'submit', disabled: said === say('users.working') }, say('users.add'))),
      said ? h('p', { role: said === say('users.working') ? 'status' : 'alert', style: { ...TEXT, margin: 0 } }, said) : null));
}

export function usersPage({ credential = signedInCredential } = {}) {
  return function KonziloUsersPage() {
    const { createElement: h, useState } = react();
    const [answer, setAnswer] = useAnswer(() => readUsers({ credential }));
    const [told, setTold] = useState(null);
    const held = heldBack(answer, { unknown: 'users.unknown', adminOnly: 'users.adminOnly', className: 'konzilo-users' });
    if (held !== undefined) return held;
    const { people, mail } = answer.users;
    const onTold = (words, role) => setTold({ words, role });
    return pageOf([
      h('p', { style: LINE }, say('users.intro')),
      told ? h('p', { role: told.role, style: LINE }, told.words) : null,
      people.length === 0 ? h('p', { style: LINE }, say('users.none')) : h('table', { style: TABLE, 'aria-label': say('users.page') },
        h('thead', null, h('tr', null,
          h('th', { scope: 'col', style: HEAD }, say('users.login')),
          h('th', { scope: 'col', style: HEAD }, say('users.name')),
          h('th', { scope: 'col', style: HEAD }, say('users.email')),
          h('th', { scope: 'col', style: HEAD }, say('users.role')),
          h('th', { scope: 'col', style: HEAD }, say('users.state')))),
        h('tbody', null, people.map((person) => h(Person, { key: person.login, person, mail, onTold })))),
      mail
        ? h(NewColleague, { onShown: (shown) => setAnswer({ users: shown }), onTold })
        : h('p', { role: 'alert', style: LINE }, say('users.refusedNoMail')),
    ], 'konzilo-users');
  };
}
