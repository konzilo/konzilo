// Whether the form open in this tab is read-only (ADR 0073), for the core's own fields, which
// Sveltia does not tell: `readOnlyNow()`, and `onReadOnly(listener)`, which calls `listener` at
// each change until the function it gives is called. The lock's keeper sets it (register.js), and
// with it whether the form is read-only only until the service has answered for its lock, as a
// saved post's form is for a moment each time it opens, `lockAskedNow()`: a field that would then
// leave a control out keeps its room, switched off, since most forms can be changed once the
// answer has come, and what is under the field then stays where it is. And why it is read-only, by
// the keeper's name for it (keeper.js), `readOnlyWhyNow()`, null while it is not: a field with an
// act that changes nothing in the form, as beginning a coming version, offers it where the form is
// only read because another tab holds it, and never in a form of an Admin's, a feed's or a data
// source's. And whether the form is of a page an Admin alone publishes while this person is none,
// `adminsPageNow()`, as the service said with the form's lock: a legal page's own form, which such
// a person may change or read, and in which no act begins a coming version or unpublishes
// (ADR 0098).

let readOnly = false;
let asked = false;
let why = null;
let adminsPage = false;
const listeners = new Set();

export const readOnlyNow = () => readOnly;
export const lockAskedNow = () => asked;
export const readOnlyWhyNow = () => why;
export const adminsPageNow = () => adminsPage;

// `asked`: read-only only until the service has answered for the form's lock. `why`: the keeper's
// name for why it is read-only. `adminsPage`: the form is of a page an Admin alone publishes, and
// this person is none.
export function setReadOnly(next, { asked: nextAsked = false, why: nextWhy = null, adminsPage: nextAdminsPage = false } = {}) {
  const reason = next ? nextWhy : null;
  if (next === readOnly && nextAsked === asked && reason === why && nextAdminsPage === adminsPage) return;
  readOnly = next;
  asked = nextAsked;
  why = reason;
  adminsPage = nextAdminsPage;
  for (const listener of [...listeners]) listener();
}

export function onReadOnly(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// The same in a React control: whether the form is read-only, whether only until its lock is
// answered for, why, and whether its page is an Admin's to publish, each drawn again as it changes.
export const useReadOnly = (React) => React.useSyncExternalStore(onReadOnly, readOnlyNow);
export const useLockAsked = (React) => React.useSyncExternalStore(onReadOnly, lockAskedNow);
export const useReadOnlyWhy = (React) => React.useSyncExternalStore(onReadOnly, readOnlyWhyNow);
export const useAdminsPage = (React) => React.useSyncExternalStore(onReadOnly, adminsPageNow);
