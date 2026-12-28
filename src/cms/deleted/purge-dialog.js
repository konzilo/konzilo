// An Admin's purge (ADR 0078), of a deleted entry on the *Deleted* page or of a passage on the
// *Purge a passage* page, in steps, each of which says that it is meant and that there is no way
// back, and that backups keep what is purged until they expire: first that it is meant, then the
// entry's name, or the passage, written to confirm it, then, where others have forms open, who has
// which, and whether to run anyway, their tabs loading again, or to wait for them, while nobody may
// open a form; then how it stands until it has ended. Every tab that saw it coming loads again
// once it is done, this one too (lock/register.js), which then says what was purged. It is React,
// since that is what Sveltia takes, in the browser's own dialog.

import { say } from '../interface-language.js';
import { momentValue, wordsShown } from '../refusals.js';
import { PURGE_WAITS_FOR } from '../purge-waits.js';
import { fetchedEntry } from './client.js';
import { purgeWords } from './words.js';

const react = () => globalThis.__SVELTIA_CMS_REACT__;
// How often a purge that waits or runs is looked at again.
const LOOK = 2000;
// What this tab purged, said once after it loads again.
const PURGED_KEY = 'konzilo-purged';

// The purge this tab asked for, { id, title, version }, `title` what was written to confirm it and
// `version` whether it was of a coming version, kept in the tab's storage from the moment it
// starts, since every tab that saw it coming loads again once it is done (lock/register.js),
// before this page may have seen it done.
const asked = (purge, title, version) => {
  try {
    globalThis.sessionStorage?.setItem(PURGED_KEY, JSON.stringify({ id: purge.id, title, version }));
  } catch { /* Nothing said after the page loads again, then. */ }
};

// What this tab purged before it loaded again, by `purge`, the last purge as the service tells it
// to an Admin: { title, version }, as the tab kept them, where it is the purge this tab asked for
// and is done, else null.
// What the tab kept goes once that purge has ended, which one given up on may yet do, and is said for
// as long as the page is open.
let purgedLast;
export function purgedBefore(purge) {
  if (purgedLast !== undefined) return purgedLast;
  let kept = null;
  try {
    kept = JSON.parse(globalThis.sessionStorage?.getItem(PURGED_KEY) ?? 'null');
  } catch {
    kept = null;
  }
  if (kept === null || purge?.id !== kept.id) return null;
  if (!['done', 'failed'].includes(purge.state) || purge.reason === 'unanswered') return null;
  try {
    globalThis.sessionStorage?.removeItem(PURGED_KEY);
  } catch { /* Said once all the same. */ }
  purgedLast = purge.state === 'done' ? { title: kept.title, version: kept.version === true } : null;
  return purgedLast;
}

// A form another tab has open, as an Admin reads it: its type and the name of its entry.
function formShown({ form, name, since }, collectionOf) {
  const [collection, ...rest] = form.split('/');
  const id = rest.join('/');
  const title = fetchedEntry(id)?.title ?? id;
  return wordsShown({ name: 'deleted.purgeFormOpen', values: { name, collection: collectionOf(collection)?.label ?? collection, title, since: momentValue(since) } });
}

// Why a purge of an entry was not made, in words.
const FAILED = { 'not-deleted': 'deleted.purgeFailed-not-deleted', 'not-found': 'deleted.purgeFailed-not-found', unanswered: 'deleted.purgeFailed-unanswered', 'not-begun': 'deleted.purgeFailed-not-begun', unfinished: 'deleted.purgeFailed-unfinished', protected: 'deleted.purgeFailed-protected', elsewhere: 'deleted.purgeFailed-elsewhere' };
export const failedWords = (reason) => say(FAILED[reason] ?? 'deleted.purgeFailed-broke');

// What stands beside the history that is purged and holds what was to go, `name` as the purge's program
// names it, `source refs/heads/mine`, in words; one of the published content's repository by that name.
export function holderWords(name) {
  const [, kind, called] = /^source refs\/(heads|pull|tags)\/(.+?)(?:\/head)?$/.exec(name) ?? [];
  const words = { heads: 'deleted.holderBranch', pull: 'deleted.holderPull', tags: 'deleted.holderTag' }[kind];
  return words ? wordsShown({ name: words, values: { name: called } }) : name;
}
export function Holders({ names }) {
  const { createElement: h } = react();
  return h('ul', { className: 'kz-purge-forms' }, names.map((name) => h('li', { key: name, 'data-holder': name }, holderWords(name))));
}

// A deleted entry as the dialog purges it, `row` as the *Deleted* page lists and names it: what it
// is called, what goes, and how it is confirmed and asked for, kept for the page from the moment it
// starts. A coming version is confirmed by its post's title (words.js).
function entrySubject(row, service) {
  const { heading, during, what, write, written, version } = purgeWords(row);
  return {
    heading,
    during,
    what,
    noWayBack: say('deleted.purgeNoWayBack'),
    write,
    matches: (given) => given.trim() === written.trim(),
    start: async (course) => {
      const answer = await service.start(row.path, course);
      if (answer.purge?.id && !answer.busy) asked(answer.purge, written, version);
      return answer;
    },
    failed: (purge) => failedWords(purge?.reason),
    failedFiles: (purge) => (purge.reason === 'elsewhere' && Array.isArray(purge.paths) ? react().createElement(Holders, { names: purge.paths }) : null),
    doneWords: say('deleted.purgeDone'),
  };
}

// A purge that is unfinished as the dialog finishes it: it was confirmed as it was asked for, and
// what it is the service does not tell.
const unfinishedSubject = () => ({ heading: say('deleted.purgeFinishTitle'), during: say('deleted.purgeFinishTitle'), failed: (purge) => failedWords(purge?.reason), doneWords: say('deleted.purgeDone') });

// How the purge `purge` stands, as the service tells it, in words, `subject` what is purged, as below.
export const standingWords = (purge, subject) => ({
  waiting: () => say(PURGE_WAITS_FOR[purge.waitsFor]?.dialog ?? 'deleted.purgeWaiting'),
  warning: () => say('deleted.purgeWarning'),
  running: () => say('deleted.purgeRunning'),
  done: () => subject.doneWords,
  stopped: () => say('deleted.purgeStopped'),
  unknown: () => subject.unknownWords ?? say('deleted.purgeUnknown'),
  failed: () => subject.failed(purge),
  unfinished: () => say('deleted.purgeUnfinished'),
}[purge.state]());

// How the purge `id` stands, by what the service says, `now`, as purge.js gives it: as it is told, or
// as it ended, where another has been asked for since; or `unknown`, where the service knows nothing of
// it, as of one that ended before many others, or was stopped before the service last started. Null
// where `id` is.
export function standsNow(id, { purge, ended }) {
  if (id === null) return null;
  return [purge, ...ended].find((one) => one?.id === id) ?? { id, state: 'unknown' };
}

// Whether a purge has ended, so that the dialog that shows it may be closed.
const hasEnded = (purge) => ['done', 'failed', 'stopped', 'unknown', 'unfinished'].includes(purge?.state);

// How a purge asked for stands, `purge`, and the ways on from there: one that waits is stopped, one
// that is unfinished finished, `onPurge(purge)` told how it then stands, and one that has ended closed.
// A stop that comes to nothing says why: the purge had begun, or, while it still waits, the service
// could not be asked.
export function PurgeStanding({ purge, subject, service, collectionOf, onPurge, onClose }) {
  const { createElement: h, useState } = react();
  const [notFinished, setNotFinished] = useState(null);
  const [notStopped, setNotStopped] = useState(null);
  const state = purge?.state ?? 'running';
  const stop = async () => {
    setNotStopped(null);
    const stopped = await service.stop();
    if (stopped) onClose();
    else setNotStopped(stopped === false ? 'late' : 'unsaid');
  };
  // A purge that is unfinished asked to be finished, which then runs again.
  const finish = async () => {
    setNotFinished(null);
    try {
      const answer = await service.finish();
      if (answer.purge?.id === purge.id && !answer.busy) onPurge(answer.purge);
      else setNotFinished(failedWords('broke'));
    } catch (error) {
      console.warn(`The purge could not be finished: ${error.message}`);
      setNotFinished(failedWords('broke'));
    }
  };
  const button = (label, act, more = {}) => h('button', { type: 'button', className: 'kz-deleted-button', onClick: act, ...more }, label);
  const alert = (words) => h('p', { role: 'alert', className: 'kz-purge-state' }, words);
  return h('div', null,
    h('p', { role: ['failed', 'unfinished'].includes(state) ? 'alert' : 'status', className: 'kz-purge-state' }, standingWords(purge ?? { state }, subject)),
    state === 'failed' ? subject.failedFiles?.(purge) ?? null : null,
    state === 'waiting' && (purge.forms ?? []).length > 0 ? h('ul', { className: 'kz-purge-forms' }, purge.forms.map((one) => h('li', { key: one.form }, formShown(one, collectionOf)))) : null,
    h('div', { className: 'kz-deleted-ways' },
      state === 'waiting' ? button(say('deleted.purgeStop'), stop) : null,
      state === 'unfinished' ? button(say('deleted.purgeFinish'), finish, { className: 'kz-deleted-button kz-purge-go' }) : null,
      hasEnded(purge) && state !== 'done' ? button(say('deleted.purgeClose'), onClose) : null),
    notStopped === 'late' ? alert(say('deleted.purgeStopLate')) : null,
    notStopped === 'unsaid' && state === 'waiting' ? alert(say('deleted.purgeStopUnsaid')) : null,
    notFinished ? alert(notFinished) : null);
}

// `subject`: what is purged, as the dialog says it, { heading, during, what, noWayBack, write,
// doneWords }, its words, `matches(written)`, whether what is written confirms it, `start(course)`,
// which asks for it as purge.js answers and keeps what the page says of it once it loads again,
// `failed(purge)`, why it was not made, in words, and `failedFiles(purge)`, where it has one, what
// a refusal names, drawn, and `unknownWords`, where it has its own, what is said where the service
// no longer knows of it; or `row`, the entry, as the *Deleted* page
// lists it, which it is made from. `started`: a purge asked for already, as the service tells it,
// whose progress alone it shows. `service`: as purge.js gives it. `onClose()`: closes it.
export function PurgeDialog({ row = null, subject: given = null, started = null, service, collectionOf, onClose }) {
  const { createElement: h, useEffect, useRef, useState } = react();
  const dialog = useRef(null);
  const heading = useRef(null);
  const [step, setStep] = useState(started ? 'progress' : 'meant');
  const [written, setWritten] = useState('');
  const [open, setOpen] = useState([]);
  const [purge, setPurge] = useState(started);
  const [said, setSaid] = useState(null);
  const ours = useRef(started?.id ?? null);
  const [subject] = useState(() => given ?? (row ? entrySubject(row, service) : unfinishedSubject()));

  // The focus goes back where it was once the dialog has gone, as what is behind a modal dialog
  // takes none while it is open.
  useEffect(() => {
    const element = dialog.current;
    const before = document.activeElement;
    if (!element.open) element.showModal();
    return () => {
      if (element.open) element.close();
      if (before?.isConnected) before.focus?.();
    };
  }, []);
  useEffect(() => {
    heading.current?.focus();
  }, [step]);
  // A purge that waits or runs, looked at again until it has ended.
  useEffect(() => {
    if (step !== 'progress') return undefined;
    let gone = false;
    const look = async () => {
      const now = await service.status();
      if (gone || !now?.admin) return;
      const shown = standsNow(ours.current, now);
      if (shown === null) return;
      setPurge(shown);
      if (shown.state === 'done') setTimeout(() => globalThis.location.reload(), LOOK);
    };
    const timer = setInterval(look, LOOK);
    void look();
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, [step]);

  const toForms = async () => {
    setSaid(null);
    const now = await service.status();
    if (!now?.admin) {
      setSaid(subject.failed({ reason: 'broke' }));
      return;
    }
    setOpen(now.open ?? []);
    setStep('forms');
  };
  const start = async (course) => {
    setSaid(null);
    try {
      const answer = await subject.start(course);
      if (answer.gone) {
        setSaid(subject.failed({ reason: 'not-found' }));
        return;
      }
      if (answer.busy) {
        setSaid(say('deleted.purgeBusy'));
        return;
      }
      ours.current = answer.purge.id;
      setPurge(answer.purge);
      setStep('progress');
    } catch (error) {
      console.warn(`The purge could not be asked for: ${error.message}`);
      setSaid(subject.failed({ reason: 'broke' }));
    }
  };
  const cancel = (event) => {
    event.preventDefault();
    if (step !== 'progress' || hasEnded(purge)) onClose();
  };

  const button = (label, act, more = {}) => h('button', { type: 'button', className: 'kz-deleted-button', onClick: act, ...more }, label);
  const noWayBack = h('p', { className: 'kz-purge-warning' }, subject.noWayBack);
  const backups = h('p', null, say('deleted.purgeBackups'));
  let body;
  if (step === 'meant') {
    body = [
      h('p', { key: 'what' }, subject.what),
      h('div', { key: 'no' }, noWayBack, backups),
      h('div', { key: 'ways', className: 'kz-deleted-ways' }, button(say('deleted.purgeCancel'), onClose), button(say('deleted.purgeMeant'), () => setStep('name'), { className: 'kz-deleted-button kz-purge-go' })),
    ];
  } else if (step === 'name') {
    const matches = subject.matches(written);
    body = [
      h('div', { key: 'no' }, noWayBack, backups),
      h('label', { key: 'name', className: 'kz-purge-name' },
        h('span', null, subject.write),
        h('input', { type: 'text', value: written, autoComplete: 'off', spellCheck: false, onChange: (event) => setWritten(event.target.value), onKeyDown: (event) => {
          // By what the box holds as the key is pressed, which the last change may not yet have
          // drawn.
          if (event.key === 'Enter' && subject.matches(event.target.value)) void toForms();
        } })),
      h('div', { key: 'ways', className: 'kz-deleted-ways' }, button(say('deleted.purgeCancel'), onClose), button(say('deleted.purgeConfirm'), toForms, { className: 'kz-deleted-button kz-purge-go', disabled: !matches })),
    ];
  } else if (step === 'forms') {
    body = open.length === 0
      ? [
        h('p', { key: 'none' }, say('deleted.purgeNoneOpen')),
        h('div', { key: 'no' }, noWayBack, backups),
        h('div', { key: 'ways', className: 'kz-deleted-ways' }, button(say('deleted.purgeCancel'), onClose), button(say('deleted.purgeNow'), () => start('anyway'), { className: 'kz-deleted-button kz-purge-go' })),
      ]
      : [
        h('p', { key: 'some' }, say('deleted.purgeSomeOpen')),
        h('ul', { key: 'open', className: 'kz-purge-forms' }, open.map((one) => h('li', { key: one.form }, formShown(one, collectionOf)))),
        h('p', { key: 'anyway' }, say('deleted.purgeAnywayWords')),
        h('p', { key: 'wait' }, say('deleted.purgeWaitWords')),
        h('div', { key: 'no' }, noWayBack, backups),
        h('div', { key: 'ways', className: 'kz-deleted-ways' },
          button(say('deleted.purgeCancel'), onClose),
          button(say('deleted.purgeWait'), () => start('wait'), { className: 'kz-deleted-button kz-purge-go' }),
          button(say('deleted.purgeAnyway'), () => start('anyway'), { className: 'kz-deleted-button kz-purge-go' })),
      ];
  } else {
    body = [h(PurgeStanding, { key: 'standing', purge, subject, service, collectionOf, onPurge: setPurge, onClose })];
  }
  return h('dialog', { ref: dialog, className: 'kz-purge-dialog', 'aria-labelledby': 'konzilo-purge-heading', onCancel: cancel },
    h('h2', { id: 'konzilo-purge-heading', ref: heading, tabIndex: -1 }, step === 'progress' ? subject.during : subject.heading),
    ...body,
    said ? h('p', { role: 'alert', className: 'kz-purge-state' }, said) : null);
}

// What an Admin reads of a purge that is unfinished, `purge` as the service tells it, on the page
// it purges from, and the way to finish it, which then shows its progress in the dialog.
export function UnfinishedPurge({ purge, service, collectionOf }) {
  const { createElement: h, useState } = react();
  const [finishing, setFinishing] = useState(null);
  const [said, setSaid] = useState(null);
  const finish = async () => {
    setSaid(null);
    try {
      const answer = await service.finish();
      if (answer.purge && !answer.busy) setFinishing(answer.purge);
      else setSaid(failedWords('broke'));
    } catch (error) {
      console.warn(`The purge could not be finished: ${error.message}`);
      setSaid(failedWords('broke'));
    }
  };
  return h('div', { className: 'kz-purge-unfinished' },
    finishing ? h(PurgeDialog, { started: finishing, service, collectionOf, onClose: () => setFinishing(null) }) : null,
    h('p', { role: 'alert' }, say('deleted.purgeUnfinishedNotice')),
    h('div', { className: 'kz-deleted-ways' },
      h('button', { type: 'button', className: 'kz-deleted-button kz-purge-go', onClick: finish, disabled: purge?.state !== 'unfinished' }, say('deleted.purgeFinish'))),
    said ? h('p', { role: 'alert', className: 'kz-purge-state' }, said) : null);
}

// The line an Admin reads of the purges made before: how many, and the last by whom and when.
export function purgesWords(purges) {
  if (!purges?.length) return null;
  const last = purges.at(-1);
  return wordsShown({ name: 'deleted.purgedBefore', values: { count: purges.length, name: last.by.name, moment: momentValue(last.at) } });
}
