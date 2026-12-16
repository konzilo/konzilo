// The status a post's form shows to the fields that follow it (ADR 0098), *Published with*, *Share
// links* and the status group's fields shown by the status: the form's own, but for a post whose
// form says scheduled for a moment alone that has passed, whose `date` holds that moment. A coming
// version's `date` is its post's, and one that has gone out is its post, whose form is locked
// (lock/keeper.js): its form's status is shown as it says. Such a post most often went out at its
// moment, and its status field then shows it published (post-status/), so each field that follows
// the status stands as for a published post while the publish status is read, in the room it most
// often takes once it is read, as #295 asks of every field that reads (reading.js); and once it is
// read, as for a published post where the post is live, else as for a scheduled one. What was read
// is kept for a form drawn anew, and one read is shared by the fields of a form.

import { isComingFolder } from '../format/coming-version.js';
import { PUBLISHED, SCHEDULED } from '../format/post-status.js';
import { signedInCredential } from './credential.js';
import { postValues } from './groups/values.js';
import { maybeOut } from './post-status/model.js';
import { filesOf, inPane, readStatus } from './publishing/status.js';
import { keepRead, lastRead } from './reading.js';

const keptAs = (collection, id) => `shown status ${collection}/${id}`;

// The read of each post's publish status under way, by the post's collection and ID, shared by the
// fields that ask meanwhile: whether the post is live, in its pane's language where one is given,
// else in any, or false where the service cannot be read.
const reading = new Map();
const liveNow = (collection, id, locale) => {
  const key = `${collection}/${id}/${locale ?? ''}`;
  if (!reading.has(key)) {
    reading.set(key, readStatus({ credential: signedInCredential }).then((status) => {
      if (status === null) return false;
      const live = inPane(filesOf(status.posts ?? [], collection, id), locale).some((one) => one.status === 'live');
      keepRead(signedInCredential, keptAs(collection, id), live);
      return live;
    }).finally(() => reading.delete(key)));
  }
  return reading.get(key);
};

/**
 * The status a post's form shows to a field that follows it: { status, reading, byStatus },
 * `byStatus` where it is the publish status's word rather than the form's, for a post that may
 * have gone out at its moment, and `reading` while that is read.
 * @param {object} React the React Sveltia draws with
 * @param {object} entry the form's entry, as Sveltia hands it to a field
 * @param {string | null | undefined} locale what Sveltia calls the field's pane, where it follows
 *   the status of that language alone
 */
export function useShownStatus(React, entry, locale = undefined) {
  const values = postValues(entry?.get?.('data')) ?? {};
  const collection = entry?.get?.('collection') ?? '';
  const id = entry?.get?.('slug') ?? '';
  const status = typeof values.status === 'string' ? values.status : '';
  const wanted = id !== '' && !isComingFolder(collection) && maybeOut({ saved: status, date: values.date, triggers: values.triggers, now: new Date().toISOString() });
  const [answer, setAnswer] = React.useState(undefined);
  React.useEffect(() => {
    if (!wanted) return undefined;
    let gone = false;
    void liveNow(collection, id, locale).then((live) => {
      if (!gone) setAnswer(live);
    });
    return () => {
      gone = true;
    };
  }, [wanted, collection, id, locale]);
  if (!wanted) return { status, reading: false, byStatus: false };
  const live = answer ?? lastRead(signedInCredential, keptAs(collection, id));
  return live === undefined ? { status: PUBLISHED, reading: true, byStatus: true } : { status: live ? PUBLISHED : SCHEDULED, reading: false, byStatus: true };
}
