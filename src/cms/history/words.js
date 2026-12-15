// What the editor says of a form's revisions (ADR 0074), in the interface language: each text by
// its name and values, a moment in the reader's own form and time zone (refusals.js).

import { VERSION_WRITER } from '../../format/version-save.js';
import { MIGRATOR } from '../../migrations/migrator.js';
import { momentValue, wordsShown } from '../refusals.js';

// An account as a revision names it: by its name, but a machine account's whose save is named as
// what made it, `first` where the words start a sentence: the migrator's, the site's migration steps
// (ADR 0091), and the version writer's, a coming version that went out (ADR 0098). Every refusal
// that names a save's account names it so.
export function named(account, { first = false } = {}) {
  if (account.login === MIGRATOR) return wordsShown({ name: first ? 'history.migrationStepsFirst' : 'history.migrationSteps' });
  if (account.login === VERSION_WRITER) return wordsShown({ name: first ? 'history.versionWentOutFirst' : 'history.versionWentOut' });
  return account.name;
}

export const savedWords = (at) => wordsShown({ name: 'history.saved', values: { moment: momentValue(at) } });

export const accountWords = (account) => (account
  ? wordsShown({ name: 'history.by', values: { account: named(account) } })
  : wordsShown({ name: 'history.byUnknown' }));

// A revision's two lines, as the service gives it: when, and who. The revision that brought a
// coming version into its post's file, `wentOut`, { at, by }, says that a coming version went out,
// at the moment it did, and names the account that saved the version last, not the machine account
// that made the save (ADR 0098); and the one that removed a coming version whose post was
// deleted, `withPost`, says so.
export const whenOf = (revision) => revision.wentOut?.at ?? revision.moment;
export const whenWords = (revision) => (revision.wentOut
  ? wordsShown({ name: 'history.wentOut', values: { moment: momentValue(revision.wentOut.at) } })
  : savedWords(revision.moment));
export function whoWords(revision) {
  if (revision.wentOut) {
    return revision.wentOut.by
      ? wordsShown({ name: 'history.savedLastBy', values: { account: named(revision.wentOut.by) } })
      : wordsShown({ name: 'history.savedLastByUnknown' });
  }
  return revision.withPost ? wordsShown({ name: 'history.withPost' }) : accountWords(revision.account);
}

// A revision as a choice of what to compare: when it was saved, and by whom, or, of the one that
// brought a coming version into its post's file, when the version went out and who saved it last.
export function choiceWords({ moment: at, account, wentOut = null }) {
  if (wentOut) {
    return wentOut.by
      ? wordsShown({ name: 'history.choiceWentOut', values: { moment: momentValue(wentOut.at), account: named(wentOut.by) } })
      : wordsShown({ name: 'history.choiceWentOutUnknown', values: { moment: momentValue(wentOut.at) } });
  }
  return account
    ? wordsShown({ name: 'history.choice', values: { moment: momentValue(at), account: named(account) } })
    : wordsShown({ name: 'history.choiceUnknown', values: { moment: momentValue(at) } });
}

// The latest save, which a save older than it is refused by, as a choice of what to compare:
// `account` { login, name } as a revision names it.
export const latestWords = ({ account, at }) => (account?.name && at
  ? wordsShown({ name: 'history.latest', values: { account: named(account), moment: momentValue(at) } })
  : wordsShown({ name: 'history.latestUnnamed' }));

// A text by name with one moment, `{moment}`, in it.
export const withMoment = (name, at) => wordsShown({ name, values: { moment: momentValue(at) } });
