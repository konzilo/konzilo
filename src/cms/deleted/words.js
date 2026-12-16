// What the *Deleted* page says of a row the service lists (ADR 0077), in the interface language. A
// coming version (ADR 0098) is named by its post's title, as a coming version, says where its post
// is deleted too or no longer there, and is purged in words of its own, confirmed by its post's
// title. It holds no React.

import { DOCUMENT_LIBRARY_FOLDER } from '../../format/documents.js';
import { IMAGE_LIBRARY_FOLDER } from '../../format/masters.js';
import { say } from '../interface-language.js';
import { momentValue, wordsShown } from '../refusals.js';

const isVersion = (row) => row.kind === 'version';

// What a row is called, `own` what its last revision calls it: { title, written }, `title` what
// the page names it by, and `written` what an Admin writes to confirm its purge. A coming version
// is named by its post's title, as the source or the post's last revision has it, else by its own.
export function nameOf(row, own) {
  if (!isVersion(row)) return { title: own, written: own };
  const post = row.versionOf?.title ?? own;
  return { title: wordsShown({ name: 'deleted.comingVersionOf', values: { title: post } }), written: post };
}

// What a coming version's row says of its post, where the post is deleted too or no longer there;
// else null.
export function postNote(row) {
  if (!isVersion(row)) return null;
  if (row.versionOf?.post === 'deleted') return say('deleted.postDeletedToo');
  return row.versionOf?.post === 'gone' ? say('deleted.postGone') : null;
}

// Who deleted the entry: the account that pushed the deletion, by its name; for a coming version
// the version writer removed since its post was deleted, that deletion.
export function byWords(row) {
  if (row.withPost === true) return say('deleted.withPost');
  return row.account ? row.account.name : say('deleted.unknownAccount');
}

// The line under a deleted entry's name: its type, `kind`, when it was deleted, and by whom.
export function lineWords(row, kind) {
  const values = { collection: kind, moment: momentValue(row.moment) };
  if (row.withPost === true) return wordsShown({ name: 'deleted.lineWithPost', values });
  return row.account
    ? wordsShown({ name: 'deleted.line', values: { ...values, account: row.account.name } })
    : wordsShown({ name: 'deleted.lineUnknown', values });
}

// What a restore does, a note for each paragraph: for a coming version, that it comes back as a
// draft that names its post and waits while its post is not published, and what it lacks where its
// post is deleted too or no longer there.
export function restoreNotes(row) {
  if (!isVersion(row)) return [say('deleted.restoreWords')];
  const post = row.versionOf?.post;
  return [
    say('deleted.restoreVersion'),
    ...(post === 'deleted' ? [say('deleted.restoreVersionPostDeleted')] : post === 'gone' ? [say('deleted.restoreVersionPostGone')] : []),
  ];
}

// Why a deleted coming version is not restored by the one reading, or null where it is: a legal
// page's is an Admin's alone, as a change to the page is, which the service marks for anyone else
// (ADR 0098).
export const adminsAlone = (row) => (row.adminOnly === true ? say('deleted.adminOnlyVersion') : null);

// What goes with a library entry, in words, by its library.
const PURGE_WHAT = { [IMAGE_LIBRARY_FOLDER]: 'deleted.purgeWhatImage', [DOCUMENT_LIBRARY_FOLDER]: 'deleted.purgeWhatDocument' };

// The words of a purge of `row`, as nameOf() named it: { one, heading, during, what, write,
// written, version }, `one` what the way to it is called, `what` what goes, `write` the request to
// confirm it, `written` what is to be written, and `version` whether it is a coming version.
export function purgeWords(row) {
  if (isVersion(row)) {
    const values = { title: row.written };
    return {
      one: wordsShown({ name: 'deleted.purgeOneVersion', values }),
      heading: wordsShown({ name: 'deleted.purgeTitleVersion', values }),
      during: wordsShown({ name: 'deleted.purgeOfVersion', values }),
      what: say('deleted.purgeWhatVersion'),
      write: wordsShown({ name: 'deleted.purgeWriteVersion', values }),
      written: row.written,
      version: true,
    };
  }
  const values = { title: row.title };
  return {
    one: wordsShown({ name: 'deleted.purgeOne', values }),
    heading: wordsShown({ name: 'deleted.purgeTitle', values }),
    during: wordsShown({ name: 'deleted.purgeOf', values }),
    what: say(row.kind === 'post' ? 'deleted.purgeWhatPost' : PURGE_WHAT[row.collection] ?? 'deleted.purgeWhat'),
    write: wordsShown({ name: 'deleted.purgeWrite', values }),
    written: row.written ?? row.title,
    version: false,
  };
}

// What the page says once a purge this tab asked for is done, `purged` as the tab kept it,
// { title, version }: `title` what was written to confirm it.
export const purgedWords = ({ title, version }) => wordsShown({ name: version ? 'deleted.purgedNowVersion' : 'deleted.purgedNow', values: { title } });
