// How publishing stands, as the service says (ADR 0031): reading it, keeping it up to date while
// someone looks, and what a status means in words. It holds no React.

import { momentInZone, triggerWords } from '../../trigger-words.js';
import { languageOf } from '../form-language.js';
import { ONE_LANGUAGE } from '../history/language.js';
import { interfaceLanguage, languageTag, say } from '../interface-language.js';
import { refusalShown, wordsShown } from '../refusals.js';
import { heldWords, holderWords } from './held.js';

const STATUS_PATH = '/_konzilo/status';
// While something is on its way it is worth asking often, and otherwise a change comes from
// someone else's save, or the clock.
const SOON = 3000;
const LATER = 15_000;

// What the service answers, or null when it cannot be told.
export async function readStatus({ credential, get = globalThis.fetch.bind(globalThis) }) {
  const held = credential();
  if (!held) return null;
  try {
    const answer = await get(STATUS_PATH, { headers: { authorization: held }, cache: 'no-store' });
    return answer.ok ? await answer.json() : null;
  } catch {
    return null;
  }
}

// Every file the service tells the publish status of: the posts', and the coming versions', which
// it answers apart (ADR 0098), so that a list of posts holds none and a coming version's form
// finds its own, that of one that has gone out and whose file still stands among them.
export const everyFile = (status) => [...status.posts, ...(status.coming ?? []), ...(status.wentOut ?? [])];

// A post's files: one, or one for each language, by the ID they share.
export const filesOf = (posts, collection, id) => posts.filter(({ file }) => file === `${collection}/${id}.md` || (file.startsWith(`${collection}/`) && file.endsWith(`/${id}.md`)));

// A post's file's language, by its folder, for what reads a post's status.
export { languageOf };

// The language a form's pane shows, by what Sveltia calls the pane, `locale`: its tag, or null where
// the pane has none, as the one pane of a site in one language, which Sveltia gives a name that is
// no language's.
export const paneLanguageOf = (locale) => (locale && locale !== ONE_LANGUAGE ? locale : null);

// A post's files a form's pane shows, by what Sveltia calls the pane: those in its language, since
// each translation's status is its own, or every one where the pane has no language.
export const inPane = (files, locale) => {
  const language = paneLanguageOf(locale);
  return language === null ? files : files.filter((one) => languageOf(one) === language);
};

// Whether something is on its way in what the service answered of how publishing stands, a file
// that waits for Forgejo to name who saved it among it (ADR 0008).
const onItsWay = (status) => Boolean(status?.posts) && (everyFile(status).some(({ status: one }) => one === 'being-published') || (status.others?.unconfirmed?.length ?? 0) > 0);

// Keeps `changed` told of how publishing stands, for as long as it is not closed. A page in a tab
// nobody looks at asks nothing, and catches up when it is looked at again. `busy(answer)`: whether
// the answer is worth asking for again soon, for what reads another answer of the service's by
// the same watch, as a post's coming versions.
export function watchStatus({ read, changed, busy = onItsWay, hidden = () => globalThis.document?.hidden === true, soon = SOON, later = LATER, wait = globalThis.setTimeout.bind(globalThis), stopWaiting = globalThis.clearTimeout.bind(globalThis) }) {
  let timer = null;
  let closed = false;
  const look = async () => {
    stopWaiting(timer);
    if (closed) return;
    let pace = later;
    if (hidden()) pace = soon;
    else {
      const status = await read();
      if (closed) return;
      changed(status);
      if (busy(status)) pace = soon;
    }
    timer = wait(look, pace);
  };
  void look();
  return {
    look,
    close() {
      closed = true;
      stopWaiting(timer);
    },
  };
}

// What can start a look from outside, as a save just made.
const watching = new Set();
export const lookNow = () => {
  for (const look of watching) void look();
};
export function watchedStatus(options) {
  const watch = watchStatus(options);
  watching.add(watch.look);
  return {
    close() {
      watching.delete(watch.look);
      watch.close();
    },
  };
}

// Where a failure leaves things: a coming version's leaves its post as it is (ADR 0098), and a
// post's leaves the last version on the site, or nothing.
const where = ({ stillShown, versionOf }) => (versionOf !== undefined ? say('publishing.versionLeft') : say(stillShown ? 'publishing.stillShown' : 'publishing.notShown'));
// Each refusal or warning in the interface language, with what it names in the post.
const reasonsOf = (list = []) => list.map(refusalShown);

// A status in a word or two, where there is no room for its sentence, a pane's header and a row
// of a post's coming versions: a coming version's is a post's and more of its own, that it waits
// for its post, a draft too, that it has none, and that it has gone out and is its post (ADR 0098).
// One whose tone warns, a scheduled one the check foresees refused and one held back that will
// stay held at its moment, says so in words too, never by a colour alone.
const SHORT = { 'went-out': 'paneState.wentOut', live: 'paneState.live', 'being-published': 'paneState.being', failed: 'paneState.failed', scheduled: 'paneState.scheduled', 'held-back': 'paneState.heldBack', draft: 'paneState.draft', 'waiting-for-post': 'paneState.waitsForPost', 'no-post': 'paneState.noPost' };
const WARNED = { scheduled: 'paneState.scheduledWarned', 'held-back': 'paneState.heldBackWarned', 'waiting-for-post': 'paneState.waitsForPostWarned' };

// { tone, words } of `status`, a file's status as the service answers it: its tone as its sentence
// has it, and its short words.
export function shortWords(status) {
  const { tone } = statusWords(status);
  if (status.status === 'draft' && status.waitsForPost) return { tone, words: say('paneState.draftWaitsForPost') };
  return { tone, words: say((tone === 'bad' && WARNED[status.status]) || SHORT[status.status] || SHORT['being-published']) };
}

// What an unconfirmed change (src/intake/unconfirmed.js) says, by what it does and whose it is to be
// confirmed as: one that goes live, on a page visitors see nothing of yet, `new`, or an earlier
// version of, `shown`; a post's deletion, `gone`; and one to a file that is no post's, `file`.
const WAITING = {
  new: { admin: 'publishing.unconfirmed', feed: 'publishing.unconfirmedFeed', source: 'publishing.unconfirmedSource', released: 'publishing.unconfirmedReleased', document: 'publishing.unconfirmedDocument' },
  shown: { admin: 'publishing.unconfirmedShown', feed: 'publishing.unconfirmedFeedShown', source: 'publishing.unconfirmedSourceShown', released: 'publishing.unconfirmedReleasedShown', document: 'publishing.unconfirmedDocumentShown' },
  gone: { admin: 'publishing.goneUnconfirmed', feed: 'publishing.goneUnconfirmedFeed', source: 'publishing.goneUnconfirmedSource', released: 'publishing.goneUnconfirmedReleased' },
  file: { admin: 'publishing.otherBeing', source: 'publishing.otherBeingSource' },
};

// Its words, as { name, values }: `form`, one of WAITING's, and `from`, whose the change is to be
// confirmed as where that is no Admin, as the service says it.
export function waitingWords(form, from) {
  const whose = ['released', 'document', 'source', 'feed'].find((one) => from?.[one]) ?? 'admin';
  return { name: WAITING[form][whose], values: from?.source ? { source: from.source } : {} };
}

// What a status says: its `tone`, `good`, `busy`, `bad` or `quiet`, its `words`, and any `details`;
// for a post that waits for its triggers, `rows`, each trigger on each row in `words`, and whether
// it has `happened` (ADR 0076), each moment among them by `inWords`, as a refusal names one. A
// coming version's status says what a post's does, and, of its own, that it waits for its post,
// that it has none, or that it has gone out and is now the post (ADR 0098).
export function statusWords(status, moment = (at) => new Date(at).toLocaleString(languageTag()), inWords = momentInZone(languageTag())) {
  // What the check of the waiting posts found would refuse it, at its moment, or, where nothing
  // known tells that, as the site stands now (ADR 0031): the words that follow its status's, its
  // tone and each refusal.
  const foreseen = status.foreseen ?? [];
  const foreseenAt = foreseen[0]?.at ?? null;
  const ahead = foreseen.length > 0 ? ` ${foreseenAt ? say('publishing.willBeRefused', { at: moment(foreseenAt) }) : say('publishing.wouldBeRefused')}` : '';
  const waiting = { tone: foreseen.length > 0 ? 'bad' : 'quiet', details: reasonsOf(foreseen) };
  const rowsOf = (triggers) => triggers.map((row) => row.map((trigger) => ({ words: triggerWords(trigger, interfaceLanguage(), inWords), happened: trigger.happened === true })));
  switch (status.status) {
    case 'live': {
      const warnings = reasonsOf(status.warnings);
      return { tone: 'good', words: say(warnings.length > 0 ? 'publishing.liveWarned' : 'publishing.live'), details: warnings };
    }
    case 'failed':
      return { tone: 'bad', words: `${say('publishing.failed')} ${where(status)}`, details: status.refusals ? reasonsOf(status.refusals) : [wordsShown(status.reason)] };
    case 'scheduled': {
      if (status.triggers) return { ...waiting, words: `${status.at ? say('publishing.triggersAt', { at: moment(status.at) }) : say('publishing.triggers')}${ahead}`, rows: rowsOf(status.triggers) };
      return { ...waiting, words: `${say('publishing.scheduled', { at: moment(status.at) })}${ahead}` };
    }
    case 'waiting-for-post': {
      // A coming version whose post is not published: it goes out once the post is, at its own
      // moment where that is still ahead, or by its triggers.
      if (status.triggers) return { ...waiting, words: `${say('publishing.versionWaitsTriggers')}${ahead}`, rows: rowsOf(status.triggers) };
      return { ...waiting, words: `${status.at ? say('publishing.versionWaitsAt', { at: moment(status.at) }) : say('publishing.versionWaits')}${ahead}` };
    }
    case 'no-post':
      return { tone: 'quiet', words: say('publishing.versionNoPost'), details: [] };
    case 'went-out':
      // A coming version that has gone out, whose file still stands: it is the post.
      return { tone: 'good', words: say('publishing.versionWentOut'), details: [] };
    case 'held-back': {
      // A member its publishing set holds back, naming the member that holds it and why, a coming
      // version by its post's title, as one (ADR 0098), and how to let it go out alone where its own
      // translation, a draft, holds it; and what the check of the waiting posts found would hold it
      // at the set's moment (ADR 0084).
      const heldBy = status.heldBy ?? {};
      const { why, translation } = heldBy;
      const named = (holder) => say(holderWords(holder), { title: holder.title ?? '' });
      const words = say(heldWords({ why, at: status.at }), { holder: named(heldBy), ...(status.at ? { at: moment(status.at) } : {}) });
      const alone = translation && why === 'draft' ? ` ${say('publishing.uncouple', { choice: say('form.translationsTogether') })}` : '';
      const holds = (status.foreseen ?? []).filter((one) => one.hold);
      const ahead = holds.length > 0 ? ` ${say('publishing.willBeHeld', { at: moment(holds[0].at), holder: named(holds[0].holder ?? {}) })}` : '';
      return { tone: holds.length > 0 ? 'bad' : 'quiet', words: `${words}${alone}${ahead}`, details: holds.flatMap((one) => reasonsOf(one.refusals)) };
    }
    case 'draft':
      // A coming version's draft whose post is not published, which will wait for it (ADR 0098).
      if (status.waitsForPost) return { tone: 'quiet', words: say('publishing.versionDraftWaits'), details: [] };
      return { tone: 'quiet', words: say(status.stillShown ? 'publishing.draftShown' : 'publishing.draft'), details: [] };
    default:
      // One that waits for Forgejo's feed to name who pushed it waits longer than a build (ADR 0008).
      if (status.waitsForFeed) return { tone: 'busy', words: wordsShown(waitingWords(status.stillShown ? 'shown' : 'new', status.from)), details: [] };
      return { tone: 'busy', words: say(status.stillShown ? 'publishing.beingShown' : 'publishing.being'), details: [] };
  }
}
