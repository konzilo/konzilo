// A restore's last step before the site opens (ADR 0099): every purge the destination's record of
// purges holds that the restored snapshot's own record of purges does not note is made again,
// oldest first, by the purge's own way, in the restored Forgejo, over the current versions too,
// since a snapshot may hold an entry deleted, or a passage taken out by hand, only after it was
// made. Each is noted in the record of purges again, by whom and when it was first asked for, so
// that a later restore of a later backup finds it noted. What the purges leave to forget, each
// rewritten save's new identity and the addresses an entry had, is said in one state, which the
// service for editors takes as it starts, as it takes a purge's.

import { purgesToMakeAgain } from '../backup/purges.js';
import { progressOf, purgeControl } from './control.js';
import { PurgeRefusal } from './histories.js';
import { purgeRecordReader } from './mark.js';

// `renamed`, each save of the snapshot by its identity now, with `next` taken in, each identity a
// later purge changed by its new one: a save an earlier purge renamed is followed to its newest
// identity, and one it left is taken as `next` has it.
export function carryOver(renamed, next) {
  const now = new Set(Object.values(renamed));
  for (const [before, after] of Object.entries(renamed)) if (after !== null && Object.hasOwn(next, after)) renamed[before] = next[after];
  for (const [before, after] of Object.entries(next)) if (!now.has(before) && !Object.hasOwn(renamed, before)) renamed[before] = after;
  return renamed;
}

// `record`: the destination's record of purges, as backup/purges.js reads it. `held()`: the
// restored source's own record of purges, as mark.js reads it. `purge(request, progress)`: a purge
// made again, as forgejo.js's forgejoPurge() gives it with `again`. Gives { made, found, renamed,
// addresses }: `made`, each purge made again, with what beside `main` holds what it took still, `elsewhere`,
// where anything does (others.js), and `found`, each whose snapshot held nothing of it,
// both oldest first, as the record has them; `renamed`, each save of the snapshot whose identity
// the purges changed, by its last new identity, or null where it went; and `addresses`, those the
// entries purged had.
export async function makeAgain({ record, held, purge }) {
  const chosen = purgesToMakeAgain(record, await held());
  const made = [];
  const found = [];
  const renamed = {};
  const addresses = new Set();
  for (const one of chosen) {
    const request = { id: one.id, ...one.request, by: one.by, at: one.at };
    try {
      const outcome = await purge(request, progressOf(purgeControl(null), { id: one.id, request, steps: [] }));
      carryOver(renamed, outcome.renamed ?? {});
      for (const address of outcome.addresses ?? []) addresses.add(address);
      made.push({ ...one, ...(outcome.elsewhere?.length > 0 ? { elsewhere: outcome.elsewhere } : {}) });
    } catch (error) {
      if (!(error instanceof PurgeRefusal && error.reason === 'not-found')) throw error;
      found.push(one);
    }
  }
  return { made, found, renamed, addresses: [...addresses] };
}

// What a restore's purges leave the service to forget, said in `folder`, the purge's and the
// service's shared folder, as a purge done says it, by a name of its own.
export function sayMadeAgain(folder, { renamed, addresses }, at = new Date()) {
  if (Object.keys(renamed).length === 0 && addresses.length === 0) return;
  purgeControl(folder).writePurgeState({ id: `restore-${at.valueOf()}`, state: 'done', ...(addresses.length > 0 ? { addresses } : {}), ...(Object.keys(renamed).length > 0 ? { renamed } : {}), at: at.toISOString() });
}

// The restored source's own record of purges, read from Forgejo, as mark.js reads it.
export const heldIn = ({ forgejo, repository, token }) => () => purgeRecordReader({ forgejo, repository, token }).record();
