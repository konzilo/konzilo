// The *Users* page (ADR 0008): the people with a role on the site, each with their username, full
// name, address, role and whether they have signed in yet, a new link for one who has not, a button
// that sends one to everyone who has not, and says how many went and to whom none went and why, and
// a mark on each a local copy puts back in their role at every start; a person's role changed, and a
// person removed, whose account is shut and kept, after the Admin confirms it; every removed
// account too, marked, when the Admin asks, each of which can be given a role again, or deleted for
// good once the Admin has typed its username; and the form that adds a colleague as an Admin, an
// Editor or a Reviewer, who gets a mail from Forgejo with the link to choose their own password,
// and which offers a removed account's username a role again in place of a new account. Where
// Forgejo cannot send mail, it says that no colleague can be added until it can, and has no form;
// where its mail lands in a local copy's mailbox, it says so and links to the mailbox's page. An
// Admin alone sees it. It is React, since that is what Sveltia takes, with its styles on the
// elements.

import { CELL as PLAIN_CELL, heldBack, LINE, pageOf, TEXT, useAnswer } from '../admin-page.js';
import { signedInCredential } from '../credential.js';
import { say } from '../interface-language.js';
import { addColleague, changeRole, colleagueProblemsShown, deleteAccount, linksShown, readUsers, refusalShown, removeColleague, restoreAccount, roleShown, sendLink, sendLinks, sendLinksShown, waitingForLinks } from './client.js';

const TABLE = { ...TEXT, borderCollapse: 'collapse', width: '100%', marginBottom: 16 };
const CELL = { ...PLAIN_CELL, padding: '8px 12px 8px 0', borderBottom: '1px solid rgba(128, 128, 128, 0.3)' };
const HEAD = { ...CELL, fontWeight: 600 };
const ROW_HEAD = { ...CELL, fontWeight: 'normal' };
const NOTE = { ...TEXT, margin: '4px 0 0', opacity: 0.8 };
const SET = { border: '1px solid rgba(128, 128, 128, 0.3)', borderRadius: 6, margin: '0 0 16px', padding: 12, display: 'grid', gap: 10, maxWidth: '40em' };
const LEGEND = { ...TEXT, fontWeight: 600, padding: '0 4px' };
const FIELD = { ...TEXT, display: 'grid', gap: 4 };
const PROBLEM = { ...TEXT, margin: 0, color: '#b3261e' };
const CONTROLS = { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' };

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

// Each change the page asks of the service: how client.js asks it, and what the page says once it
// is made, by the text `said(person)` names, which says whether a local copy undoes it at its next
// start, since `KONZILO_PEOPLE` lists the person.
const CHANGES = {
  role: { asked: changeRole, said: (person) => (person.seeded ? 'users.roleChangedSeeded' : 'users.roleChanged') },
  remove: { asked: removeColleague, said: (person) => (person.seeded ? 'users.removedSeeded' : 'users.removedDone') },
  restore: { asked: restoreAccount, said: () => 'users.restored' },
  delete: { asked: deleteAccount, said: () => 'users.deleted' },
};

// What the page does with an answer to a change: the people shown anew and the change said, or
// the refusal said. `ask()` asks the service.
const changing = async ({ ask, setBusy, onShown, onTold, done, person, role }) => {
  setBusy(true);
  const result = await ask();
  setBusy(false);
  if (result?.users) {
    onShown(result.users);
    onTold(say(CHANGES[done].said(person), { login: person.login, role: role ? roleShown(role) : '' }), 'status');
    return true;
  }
  onTold(result?.refused ? refusalShown(result.refused) : say('users.failed'), 'alert');
  return false;
};

// A role chosen for `person`, from `current`, and the button that gives it, `action` naming it.
function RoleControl({ person, current, action, busy, onGive }) {
  const { createElement: h, useState } = react();
  const [role, setRole] = useState(current ?? '');
  const id = `konzilo-user-${person.login}-role`;
  return h('div', { style: CONTROLS },
    h('select', { id, 'aria-label': say('users.roleOf', { login: person.login }), value: role, onChange: (event) => setRole(event.target.value), disabled: busy },
      current ? null : h('option', { value: '' }, say('users.chooseRole')),
      ROLES.map((one) => h('option', { key: one, value: one }, roleShown(one)))),
    h('button', { type: 'button', disabled: busy || role === '' || role === current, onClick: () => onGive(role) }, action));
}

// A change the Admin confirms before it is made, `label` naming it on the button that asks for it:
// what it does said, `said`, with `children`, such as a field to fill, and the button that makes
// it, `yes`, which `ready` enables, and one that cancels it. `onYes()` makes it, and gives whether
// it was made, after which the confirmation closes; `onCancel()` is told of a cancel.
function Confirmed({ label, said, yes, busy, ready = true, onYes, onCancel = () => {}, children = null }) {
  const { createElement: h, useState } = react();
  const [confirming, setConfirming] = useState(false);
  if (!confirming) return h('button', { type: 'button', disabled: busy, onClick: () => setConfirming(true) }, label);
  return h('div', { role: 'group', 'aria-label': label, style: { ...CONTROLS, marginTop: 4 } },
    h('p', { style: { ...TEXT, margin: 0, flexBasis: '100%' } }, said),
    children,
    h('button', { type: 'button', disabled: busy || !ready, onClick: async () => {
      if (await onYes()) setConfirming(false);
    } }, yes),
    h('button', { type: 'button', disabled: busy, onClick: () => {
      setConfirming(false);
      onCancel();
    } }, say('users.cancel')));
}

// Deleting a removed account, `person`, for good: what deleting does said, and done only once its
// username is typed exactly. `ask(done, login, role, confirmation)` asks the service.
function DeleteAccount({ person, ask, onShown, onTold }) {
  const { createElement: h, useState } = react();
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState('');
  return h(Confirmed, {
    label: say('users.delete'),
    said: say('users.deleteConfirm', { login: person.login, name: person.name }),
    yes: say('users.deleteYes', { login: person.login }),
    busy,
    ready: typed === person.login,
    onYes: () => changing({ ask: () => ask('delete', person.login, undefined, typed), setBusy, onShown, onTold, done: 'delete', person }),
    onCancel: () => setTyped(''),
  }, h(Field, { id: `konzilo-user-${person.login}-delete`, label: say('users.deleteTyped'), control: 'input', value: typed, onChange: (event) => setTyped(event.target.value), autoComplete: 'off', spellCheck: false, disabled: busy }));
}

// A person with a role: the way to change it, to send them a new link while they have not signed
// in, and to remove them, after the Admin confirms it. A removed account, `person.removed`, is
// marked as such, with the way to give it a role again, and to delete it.
function Person({ person, mail, ask, onShown, onTold }) {
  const { createElement: h, useState } = react();
  const [busy, setBusy] = useState(false);
  const link = async () => {
    setBusy(true);
    const result = await sendLink({ credential: signedInCredential, login: person.login });
    setBusy(false);
    if (result?.sent) onTold(say('users.linkSent', { email: person.email }), 'status');
    else onTold(result?.refused ? refusalShown(result.refused) : say('users.failed'), 'alert');
  };
  const change = (done, role) => changing({ ask: () => ask(done, person.login, role), setBusy, onShown, onTold, done, person, role });
  const removing = h(Confirmed, {
    label: say('users.remove'),
    said: say('users.removeConfirm', { name: person.name }),
    yes: say('users.removeYes', { login: person.login }),
    busy,
    onYes: () => change('remove'),
  });
  return h('tr', { 'data-login': person.login, 'data-removed': person.removed ? 'true' : undefined },
    h('th', { scope: 'row', style: ROW_HEAD }, person.login,
      person.seeded ? h('p', { style: NOTE }, say('users.seeded')) : null),
    h('td', { style: CELL }, person.name),
    h('td', { style: CELL }, person.email),
    h('td', { style: CELL }, person.removed
      ? [h('p', { key: 'mark', style: { ...TEXT, margin: '0 0 4px', fontWeight: 600 } }, say('users.removedMark')),
        h(RoleControl, { key: 'role', person, current: null, action: say('users.restore'), busy, onGive: (role) => change('restore', role) })]
      : h(RoleControl, { person, current: person.role, action: say('users.changeRole'), busy, onGive: (role) => change('role', role) })),
    h('td', { style: CELL }, person.removed ? null : person.signedIn ? say('users.signedIn') : [
      say('users.notSignedIn'),
      mail ? h('div', { key: 'link', style: { marginTop: 4 } }, h('button', { type: 'button', disabled: busy, onClick: link }, say('users.sendLink'))) : null,
    ]),
    h('td', { style: CELL }, person.removed ? h(DeleteAccount, { person, ask, onShown, onTold }) : removing));
}

// The button that sends a new link to everyone among `people` who has not signed in yet, offered
// only where someone has not and Forgejo sends mail, `mail`; what it did is told with a line for
// each person no link went to.
function EveryLink({ people, mail, onTold }) {
  const { createElement: h, useState } = react();
  const [busy, setBusy] = useState(false);
  const waiting = waitingForLinks({ people, mail });
  if (waiting === 0) return null;
  const send = async () => {
    setBusy(true);
    onTold(say('users.working'), 'status');
    const result = await sendLinks({ credential: signedInCredential });
    setBusy(false);
    if (result?.sent) {
      const { said, notSent } = linksShown(result, people);
      onTold(said, notSent.length === 0 ? 'status' : 'alert', notSent);
    } else {
      onTold(result?.refused ? refusalShown(result.refused) : say('users.failed'), 'alert');
    }
  };
  return h('div', { style: LINE }, h('button', { type: 'button', disabled: busy, onClick: send }, sendLinksShown(waiting)));
}

// A colleague to add: their username, full name, address and role.
function NewColleague({ removed, ask, onShown, onTold }) {
  const { createElement: h, useState } = react();
  const empty = { login: '', name: '', email: '', role: '' };
  const [draft, setDraft] = useState(empty);
  const [problems, setProblems] = useState({});
  // What the page last said of an add that was not made, shown as an alert.
  const [said, setSaid] = useState(null);
  // Whether an add is being asked of the service.
  const [working, setWorking] = useState(false);
  // A removed account the username names, { login, role }, offered its role again.
  const [offer, setOffer] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (name) => (event) => setDraft({ ...draft, [name]: event.target.value });
  const add = async (event) => {
    event.preventDefault();
    setWorking(true);
    setSaid(null);
    setOffer(null);
    const result = await addColleague({ credential: signedInCredential, given: draft, removed });
    setWorking(false);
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
    } else if (result?.refused === 'removed') {
      setProblems({});
      setSaid(null);
      setOffer({ login: result.login, role: draft.role });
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
      h('div', null, h('button', { type: 'submit', disabled: working }, say('users.add'))),
      working ? h('p', { role: 'status', style: { ...TEXT, margin: 0 } }, say('users.working')) : null,
      !working && said ? h('p', { role: 'alert', style: { ...TEXT, margin: 0 } }, said) : null,
      offer ? h('div', { role: 'alert', style: { ...CONTROLS, ...TEXT } },
        h('p', { style: { margin: 0, flexBasis: '100%' } }, say('users.refusedRemoved', { login: offer.login, role: roleShown(offer.role) })),
        h('button', { type: 'button', disabled: busy, onClick: async () => {
          const person = { login: offer.login, seeded: false };
          if (await changing({ ask: () => ask('restore', offer.login, offer.role), setBusy, onShown, onTold, done: 'restore', person, role: offer.role })) {
            setOffer(null);
            setDraft(empty);
          }
        } }, say('users.restoreOffer', { login: offer.login, role: roleShown(offer.role) }))) : null));
}

export function usersPage({ credential = signedInCredential } = {}) {
  return function KonziloUsersPage() {
    const { createElement: h, useState } = react();
    const [showRemoved, setShowRemoved] = useState(false);
    const [answer, setAnswer] = useAnswer(() => readUsers({ credential, removed: showRemoved }), [showRemoved]);
    const [told, setTold] = useState(null);
    const held = heldBack(answer, { unknown: 'users.unknown', adminOnly: 'users.adminOnly', className: 'konzilo-users' });
    if (held !== undefined) return held;
    const { people, mail, mailbox = null, removed = [] } = answer.users;
    const onTold = (words, role, items = []) => setTold({ words, role, items });
    const onShown = (shown) => setAnswer({ users: shown });
    // A change to `login`, by what is done, asked with the removed accounts where the page shows
    // them: a deletion with the username typed to confirm it, `confirmation`.
    const ask = (done, login, role, confirmation) => CHANGES[done].asked({ credential, login, role, confirmation, removed: showRemoved });
    const rows = [...people, ...(showRemoved ? removed : [])];
    return pageOf([
      h('p', { style: LINE }, say('users.intro')),
      // Where Forgejo's mail lands in a local copy's mailbox (ADR 0003), which keeps each mail.
      mailbox ? h('p', { style: LINE }, say('users.mailbox'), ' ', h('a', { href: mailbox, target: '_blank', rel: 'noopener' }, say('users.mailboxOpen'))) : null,
      told ? h('div', { role: told.role, style: LINE },
        h('p', { style: { margin: 0 } }, told.words),
        told.items.length > 0 ? h('ul', { style: { margin: '4px 0 0' } }, told.items.map((item) => h('li', { key: item }, item))) : null) : null,
      h('label', { style: { ...LINE, display: 'flex', gap: 6, alignItems: 'center' } },
        h('input', { type: 'checkbox', checked: showRemoved, onChange: (event) => setShowRemoved(event.target.checked) }),
        say('users.showRemoved')),
      h(EveryLink, { people, mail, onTold }),
      rows.length === 0 ? h('p', { style: LINE }, say('users.none')) : h('table', { style: TABLE, 'aria-label': say('users.page') },
        h('thead', null, h('tr', null,
          h('th', { scope: 'col', style: HEAD }, say('users.login')),
          h('th', { scope: 'col', style: HEAD }, say('users.name')),
          h('th', { scope: 'col', style: HEAD }, say('users.email')),
          h('th', { scope: 'col', style: HEAD }, say('users.role')),
          h('th', { scope: 'col', style: HEAD }, say('users.state')),
          h('th', { scope: 'col', style: HEAD }, say('users.removing')))),
        h('tbody', null, rows.map((person) => h(Person, { key: `${person.removed ? 'removed' : 'role'}-${person.login}`, person, mail, ask, onShown, onTold })))),
      showRemoved && removed.length === 0 ? h('p', { style: LINE }, say('users.noneRemoved')) : null,
      mail
        ? h(NewColleague, { removed: showRemoved, ask, onShown, onTold })
        : h('p', { role: 'alert', style: LINE }, say('users.refusedNoMail')),
    ], 'konzilo-users');
  };
}
