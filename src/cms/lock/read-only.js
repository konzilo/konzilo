// Whether the form open in this tab is read-only (ADR 0073), for the core's own fields, which
// Sveltia does not tell: `readOnlyNow()`, and `onReadOnly(listener)`, which calls `listener` at
// each change until the function it gives is called. The lock's keeper sets it (register.js), and
// with it whether the form is read-only only until the service has answered for its lock, as a
// saved post's form is for a moment each time it opens, `lockAskedNow()`: a field that would then
// leave a control out keeps its room, switched off, since most forms can be changed once the
// answer has come, and what is under the field then stays where it is.

let readOnly = false;
let asked = false;
const listeners = new Set();

export const readOnlyNow = () => readOnly;
export const lockAskedNow = () => asked;

// `asked`: read-only only until the service has answered for the form's lock.
export function setReadOnly(next, { asked: nextAsked = false } = {}) {
  if (next === readOnly && nextAsked === asked) return;
  readOnly = next;
  asked = nextAsked;
  for (const listener of [...listeners]) listener();
}

export function onReadOnly(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// The same in a React control: whether the form is read-only, and whether only until its lock is
// answered for, each drawn again as it changes.
export const useReadOnly = (React) => React.useSyncExternalStore(onReadOnly, readOnlyNow);
export const useLockAsked = (React) => React.useSyncExternalStore(onReadOnly, lockAskedNow);
