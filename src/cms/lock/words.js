// What the editor says of a form's lock and of a save older than the latest (ADR 0073), in the
// interface language: each text by its name and values, a moment in the reader's own form and
// time zone (refusals.js).

import { momentValue, wordsShown } from '../refusals.js';

// Who holds a form, and since when: another Editor, or the Editor's own other tab.
export const heldWords = (holder) => (holder.yours
  ? wordsShown({ name: 'lock.heldByYou', values: { since: momentValue(holder.since) } })
  : wordsShown({ name: 'lock.heldBy', values: { name: holder.name, since: momentValue(holder.since) } }));

// Why a form an Admin's purge shuts is read-only, and the title of the dialog that says so, by how
// the purge stands: waiting for the forms open now, or for an update, a backup, an export or a build,
// unfinished, or else under way (ADR 0078).
const SHUT = {
  waiting: 'lock.shutWaiting',
  waitingForUpdate: 'lock.shutWaitingForUpdate',
  waitingForBackup: 'lock.shutWaitingForBackup',
  waitingForExport: 'lock.shutWaitingForExport',
  waitingForBuild: 'lock.shutWaitingForBuild',
  unfinished: 'lock.shutUnfinished',
};
export function shutTitle({ purge }) {
  if (purge?.startsWith('waiting')) return wordsShown({ name: 'lock.shutTitleWaiting' });
  return wordsShown({ name: purge === 'unfinished' ? 'lock.shutTitleUnfinished' : 'lock.shutTitle' });
}

// The line above a read-only form: why it is read-only.
export function lineWords(state) {
  switch (state.mode) {
    case 'asking':
      return heldWords(state.holder);
    case 'reading':
      return state.holder
        ? `${heldWords(state.holder)} ${wordsShown({ name: 'lock.reading' })}`
        : wordsShown({ name: 'lock.free' });
    case 'takenOver':
      return state.holder.yours
        ? wordsShown({ name: 'lock.takenOverByYou', values: { at: momentValue(state.holder.since) } })
        : wordsShown({ name: 'lock.takenOver', values: { name: state.holder.name, at: momentValue(state.holder.since) } });
    case 'adminOnly':
      return wordsShown({ name: 'lock.adminOnly' });
    case 'fromFeed':
      return wordsShown({ name: 'lock.fromFeed' });
    case 'fromSource':
      return wordsShown({ name: 'lock.fromSource', values: { source: { field: state.source } } });
    case 'wentOut':
      return wordsShown({ name: 'lock.wentOut' });
    case 'checking':
      return wordsShown({ name: 'lock.checking' });
    case 'staleBackup':
      return wordsShown({ name: state.takenOver ? 'lock.takenBack' : 'lock.staleBackup', values: { at: momentValue(state.at) } });
    case 'shut':
      return wordsShown({ name: SHUT[state.purge] ?? 'lock.shut' });
    default:
      return '';
  }
}

// What the list of entries says of an entry another tab holds.
export const markWords = (mark) => (mark.yours ? wordsShown({ name: 'lock.markYours' }) : wordsShown({ name: 'lock.mark', values: { name: mark.name } }));

// Sveltia's words for a form older than the entry's latest save, as the core's refusal: what
// happened, `description`, and what that means, `warning`. `type` is `modified` or `deleted`,
// `name` the account that pushed the later save as Forgejo recorded it, where it did, and `date`
// when.
export function conflictWords({ type, name, date }) {
  if (type === 'deleted') return { description: wordsShown({ name: 'lock.deletedAfter' }), warning: wordsShown({ name: 'lock.notRecreated' }) };
  const at = date ? momentValue(date) : null;
  let description = wordsShown({ name: 'lock.savedAfterUnnamed' });
  if (name && at) description = wordsShown({ name: 'lock.savedAfter', values: { account: name, moment: at } });
  else if (at) description = wordsShown({ name: 'lock.savedAfterAt', values: { moment: at } });
  return { description, warning: wordsShown({ name: 'lock.notOverwritten' }) };
}
