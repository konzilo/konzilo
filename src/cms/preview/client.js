// What the preview's pane says to the service, with no React in it: one session, drafts sent
// after a pause, the newest alone, and what the pane should show, as one state (ADR 0032).

import { marksOnPage } from './marked-blocks.js';
import { DRAFT_PATH, MOMENT_PARAMETER, SESSION_PATH, shownWith, VERSION_PARAMETER, WAITS_LONG, WHERE_PATH } from './paths.js';

// A pause in typing, not a pause in thought: long enough to skip the keys between words.
const PAUSE = 500;
// Long enough to read, and gone without anyone having to do anything about it.
const STOPPED_FOR = 8000;
const LONGEST_ADDRESS = 4096;
// How a page tried to leave, as the guard in the page says it. Only `history` has no address.
const WAYS = new Set(['link', 'window', 'form', 'script', 'history']);

// The address of a page at `moment` of the site's timeline, null being now, as the gate reads it.
export function atMoment(address, moment) {
  if (moment === null || moment === undefined) return address;
  const url = new URL(address, 'http://preview');
  url.searchParams.set(MOMENT_PARAMETER, moment);
  return `${url.pathname}${url.search}${url.hash}`;
}

// `origin`: the preview's. `credential()`: the editor's own, for Forgejo. `changed(state)`:
// { phase, address, refusals, marked, leads, stopped, moment, due, latest, longWait, drawn }, where `phase` is
// `opening` while the session and the first page are asked for, `shown` or `off`;
// `address` is the page the frame may show, which is never one that redirects, and which names
// the source file asked for as its post where the page is shown with one (VERSION_PARAMETER); `marked` is each
// block the page marks as refused, { path, count, before }, as the preview answers them, where
// the draft is drawn with its refused blocks stood in for, and else none; `leads` says
// where the draft's own address leads when it does: { address, status, to, loop }; `stopped`
// says what the page last tried to load instead: { to, how, where }, as the gate's answer; and
// `moment` is the moment of the site's timeline the page is shown at, the one the post goes out
// at, or null, now; `due` that moment too, but for a refused draft whose last good page stays at
// its own, and then the one the post goes out at as its form has it; `latest` is which files the
// preview showed as it answered the last draft whose page the frame has, and when, { version, turn },
// or null before any (preview/page-behind.js);
// `longWait` says that the first page, not drawn yet, is a long wait: the
// session has said that the dev server is starting, or it has been waited for longer than
// WAITS_LONG; and `drawn` that the frame has drawn its first page, as drawn() says.
export function previewClient({ origin, credential, changed, send = (...args) => fetch(...args), pause = PAUSE, later = setTimeout, cancel = clearTimeout }) {
  let state = { phase: 'opening', address: null, refusals: [], marked: [], leads: null, stopped: null, moment: null, due: null, latest: null, longWait: false, drawn: false };
  let session = null;
  // The last address looked at. It is looked at once, since each look renders a page and a
  // redirect there changes only with its rules, so nothing here can go round.
  let looked = { address: null, where: null };
  let stoppedTimer = null;
  let stoppedTurn = 0;
  let timer = null;
  let waiting = null;
  let sending = false;
  let closed = false;
  // The timer until the wait for the first page is long.
  let longTimer = null;
  // Who follows the answers beside the pane: each is told of a draft answered,
  // { draft, refusals, marked, onPage }, the draft with every refusal it was answered with, the
  // blocks the page marks for it, and those the page that stands for the draft marks; and of
  // none, null, once the preview is off.
  const followers = new Set();
  const tell = (answer) => {
    for (const follower of [...followers]) follower(answer);
  };
  // While hurried, a draft is sent with no pause.
  let hurried = false;
  let hurryTimer = null;
  const pauseNow = () => (hurried ? 0 : pause);
  // Whether the preview has yet to take a draft of this form.
  let opened = true;
  // The marks of the page that stands for the draft, as the last answer named them, or null.
  let pageMarks = null;

  const become = (next) => {
    state = { ...state, ...next };
    if (!closed) changed(state);
  };

  const open = () => {
    session ??= (async () => {
      const given = credential();
      if (!given) throw new Error('no credential');
      const answer = await send(`${origin}${SESSION_PATH}`, { method: 'POST', credentials: 'include', headers: { authorization: given } });
      if (!answer.ok) throw new Error(`the session: ${answer.status}`);
      // The first page waits for the dev server to start, which takes a while.
      const { starting = false } = await answer.json().catch(() => ({}));
      if (starting === true) long();
    })().catch((error) => {
      session = null;
      throw error;
    });
    return session;
  };

  const whereFrom = async (path, moment = state.moment) => {
    try {
      const answer = await send(`${origin}${WHERE_PATH}?to=${encodeURIComponent(path)}${moment ? `&moment=${encodeURIComponent(moment)}` : ''}`, { credentials: 'include' });
      return answer.ok ? await answer.json() : null;
    } catch {
      return null;
    }
  };

  // What the frame is to show now that a draft has this address, and what to say of it. When
  // nobody can tell, the page is shown, since the gate keeps a frame from following anything.
  const showing = async (address, moment) => {
    if (address === null || address === undefined) return { address: state.address, leads: null };
    if (looked.address !== address || looked.moment !== moment) looked = { address, moment, where: await whereFrom(address, moment) };
    const { where } = looked;
    if (!where?.redirect && !where?.loop) return { address, leads: null };
    return { address: state.address, leads: { address, status: where.redirect?.status ?? null, to: where.redirect?.to ?? null, loop: where.loop === true } };
  };

  // The first page is waited for from the first draft on, until the frame has drawn it, and the
  // wait is long from when the dev server is known to be starting or WAITS_LONG has passed.
  const long = () => {
    if (!state.drawn && !state.longWait && state.phase !== 'off') become({ longWait: true });
  };
  const awaitFirst = () => {
    if (state.drawn || longTimer !== null || closed) return;
    longTimer = later(() => {
      longTimer = null;
      long();
    }, WAITS_LONG);
  };
  const stopWaiting = () => {
    cancel(longTimer);
    longTimer = null;
  };

  // A draft as it is sent: until the preview has taken one, with word that its form has just been
  // opened, so that the preview draws no block of it as it looked in a form open before.
  const sent = (draft) => (opened ? { ...draft, opened: true } : draft);
  const post = (draft) => send(`${origin}${DRAFT_PATH}`, { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sent(draft)) });

  // The blocks the page marks, as an answer to a draft names them, none where it names none.
  const markedIn = ({ marked }) => (Array.isArray(marked) ? marked : []);

  const flush = async () => {
    if (sending || waiting === null || closed) return;
    const making = waiting;
    waiting = null;
    sending = true;
    try {
      const draft = await making();
      await open();
      let answer = await post(draft);
      // A session lasts an hour, and an editor can stay longer.
      if (answer.status === 401) {
        session = null;
        await open();
        answer = await post(draft);
      }
      if (!answer.ok) throw new Error(`the draft: ${answer.status}`);
      const answered = await answer.json();
      const { address, refusals, moment = null, due = moment, of = null } = answered;
      if (!Array.isArray(refusals)) throw new Error('the draft: no answer to read');
      const onPage = Array.isArray(answered.onPage) ? answered.onPage : markedIn(answered);
      pageMarks = marksOnPage(onPage);
      tell({ draft, refusals, marked: markedIn(answered), onPage });
      opened = false;
      const page = await showing(address, moment);
      // A draft with no page of its own to show leaves the frame the page it has, of the draft before.
      const latest = of !== null && page.address === address ? of : state.latest;
      become({ phase: 'shown', refusals, marked: markedIn(answered), moment, due, latest, ...page });
    } catch (error) {
      console.warn(`The preview: ${error.message}`);
      stopWaiting();
      become({ phase: 'off', longWait: false });
      tell(null);
    } finally {
      sending = false;
      if (waiting !== null) flush();
    }
  };

  return {
    state: () => state,

    // A new draft: a function that gives it, since an unsaved image takes reading.
    update(making) {
      awaitFirst();
      waiting = making;
      cancel(timer);
      timer = later(flush, pauseNow());
    },

    // A page in the frame was kept from leaving, as its guard says. Whatever the page says
    // beyond what is asked for here is not read, and this does nothing but say it.
    stopped(told) {
      const { to, how } = told ?? {};
      if (!WAYS.has(how) || typeof to !== 'string' || to.length > LONGEST_ADDRESS) return;
      if (how !== 'history' && !URL.canParse(to)) return;
      const url = how === 'history' ? null : new URL(to);
      const here = url?.origin === origin;
      stoppedTurn += 1;
      const turn = stoppedTurn;
      const stopped = { to: here ? `${url.pathname}${url.search}${url.hash}` : to, how, where: null };
      become({ stopped });
      cancel(stoppedTimer);
      stoppedTimer = later(() => become({ stopped: null }), STOPPED_FOR);
      // What a form is sent to only takes what is sent, and has nothing to say to a look.
      if (!here || how === 'form') return;
      // Asked with the source file the pane's page is shown with as its post, where its address
      // names one (ADR 0098), so that the preview goes on showing what the pane shows.
      const file = state.address === null ? null : new URL(state.address, origin).searchParams.get(VERSION_PARAMETER);
      whereFrom(shownWith(`${url.pathname}${url.search}`, file)).then((where) => {
        if (turn === stoppedTurn && state.stopped !== null) become({ stopped: { ...stopped, where } });
      });
    },

    // The frame's first page is drawn and answers to a click, as the page says, whatever it still
    // loads, or has loaded, where it says nothing.
    drawn() {
      if (state.drawn) return;
      stopWaiting();
      become({ drawn: true, longWait: false });
    },

    close() {
      closed = true;
      stopWaiting();
      cancel(timer);
      cancel(stoppedTimer);
      cancel(hurryTimer);
    },

    // `follower(answer)` is told of each draft answered, { draft, refusals, marked, onPage }: the
    // draft as it was sent, every refusal of the answer, the blocks the page marks for it, none
    // where the answer names none, and the blocks the page that stands for the draft marks, which
    // are those, or those of its last good page where the draft is not drawn; and null once the
    // preview is off. Gives what stops it.
    follow(follower) {
      followers.add(follower);
      return () => followers.delete(follower);
    },

    // The marks to tell a page that says it is there, each [mark, count, before] (marked-blocks.js,
    // marksOnPage()): those of the page that stands for the draft, as the last answer named them,
    // or null where it is told none: before any answer, and while a draft waits for its answer,
    // since the page may be drawn from that draft already, with marks no answer has named yet,
    // which whoever follows the answers is then told.
    marksForPage: () => (sending ? null : pageMarks),

    // The draft that waits is sent at once, and for `span` milliseconds whatever comes is sent
    // with no pause: a Save waits for the answer to the draft as it stands.
    hurry(span) {
      hurried = true;
      cancel(hurryTimer);
      hurryTimer = later(() => {
        hurried = false;
      }, span);
      if (waiting === null) return;
      cancel(timer);
      flush();
    },
  };
}
