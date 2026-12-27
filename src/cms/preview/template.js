// The live preview in Sveltia's pane (ADR 0032): the page itself, from the preview's own
// origin, in a frame scaled from a desktop's width to the pane, and above it why the draft
// cannot be published, while the last good page stays, and over it, for a moment, where the page
// would have gone when it tried to leave. A draft refused for blocks of its body alone is drawn
// all the same, each such block marked on the page: the pane then says nothing above the page
// of a body of the structure field, which tells each refusal in place, and what to change above
// any other, and tells the page which blocks each answer marks and which block is selected in the
// field. The page is shown at the moment of the site's timeline
// the post goes out at, now for one out already or with none, and the editor's link to the live
// preview leads to it at that moment (live.js), told of it here. It is a React component, since that
// is what Sveltia takes, with its styles on the elements, since the pane is a document of Sveltia's
// own.

import { isComingFolder } from '../../format/coming-version.js';
import { say } from '../interface-language.js';
import { signedInCredential } from '../credential.js';
import { postValues } from '../groups/values.js';
import { refusalShown } from '../refusals.js';
import { atMoment, previewClient } from './client.js';
import { draftOf } from './draft.js';
import { marksOnPage } from './marked-blocks.js';
import { DRAWN_MESSAGE, LATEST_MESSAGE, LEAVING_MESSAGE, MARKED_MESSAGE, PLACE_EVENT, PLACE_MESSAGE, READY_MESSAGE, SELECTED_EVENT, SELECTED_MESSAGE, SHOW_EVENT, SHOW_MESSAGE, STOPPED_MESSAGE } from './paths.js';
import { previewWindow } from '../preview-window/window.js';
import { formOf } from '../lock/keeper.js';
import { interfaceLanguage } from '../interface-language.js';
import { STRUCTURE_WIDGET } from '../structure/widget.js';
import { pageShown } from './live.js';
import { answersInto } from './answers.js';
import { openRefusals } from '../form-refusals/list.js';
import { selectedIn } from './selected.js';

// The narrowest the page is laid out at. A narrower pane shows it smaller; a wider one shows it
// at its own size, as wide as the pane, as a browser window that wide would: never larger.
const WIDTH = 1280;
// A page in the frame may run scripts and send forms, and do nothing to the editor around it.
export const SANDBOX = 'allow-same-origin allow-scripts allow-forms';

const BAR = { margin: 0, padding: '8px 12px', font: '14px/1.4 system-ui, sans-serif' };
const NOTE = { ...BAR, background: '#fff3cd', color: '#3d2f00' };
const QUIET = { ...BAR, background: '#f0f0f0', color: '#1c1c1c' };
// Over the page, so that nothing on it moves, and nothing on it is kept from a click.
const PASSING = { position: 'absolute', left: 12, bottom: 12, maxWidth: 'calc(100% - 24px)', boxSizing: 'border-box', margin: 0, padding: '8px 12px', borderRadius: 6, background: 'rgba(28, 28, 28, 0.92)', color: '#fff', font: '13px/1.4 system-ui, sans-serif', overflowWrap: 'anywhere', pointerEvents: 'none', boxShadow: '0 2px 8px rgba(0, 0, 0, 0.3)' };
// A wait of more than a moment shows that something is under way beside its words: a ring that
// turns, or, for someone who has asked for less motion, one that fades in and out in place.
const BUSY_CLASS = 'kz-preview-busy';
const SPINNER = { display: 'inline-block', boxSizing: 'border-box', width: '1em', height: '1em', marginInlineEnd: 8, verticalAlign: '-0.125em', border: '2px solid currentColor', borderInlineEndColor: 'transparent', borderRadius: '50%', animation: 'kz-preview-turn 0.9s linear infinite' };
const BUSY_STYLE = `@keyframes kz-preview-turn { to { transform: rotate(1turn); } }
@keyframes kz-preview-fade { 50% { opacity: 0.3; } }
@media (prefers-reduced-motion: reduce) { .${BUSY_CLASS} { animation: kz-preview-fade 2s ease-in-out infinite !important; } }`;
const STOPPED_WORDS = { link: 'preview.stoppedLink', window: 'preview.stoppedWindow', form: 'preview.stoppedForm', script: 'preview.stoppedScript', history: 'preview.stoppedHistory' };

const freshId = () => globalThis.crypto.randomUUID().replaceAll('-', '').slice(0, 12);

// The frames a page of the preview has spoken from, each by its window. Until its page has said
// it is there, a frame holds an empty document of the editor's own origin, where a message for the
// preview's origin is refused, which a browser says in its console; and the editor cannot look,
// since WebKit says that too.
const spokenFrom = new WeakSet();

// What the pane says of a page kept from leaving: where it would have gone on the public site,
// and what a visitor would meet there.
export function stoppedWords({ to, how, where }) {
  const words = [say(STOPPED_WORDS[how], { to })];
  if (where?.loop) words.push(say('preview.thenLoops'));
  if (where?.redirect) words.push(say('preview.thenRedirects', where.redirect));
  if (where?.status >= 400 && where.status < 500) words.push(say('preview.thenMissing', { status: where.status }));
  return words.join(' ');
}

// What the pane says above the page of a draft the site refuses, by its text's name, or null
// where it says nothing: `address`, the page the frame may show, and `marked`, the blocks the
// page marks, as the pane's client has them, and `structured`, whether the body is the structure
// field's. A draft drawn with its refused blocks marked needs no word that the page is the last
// good one, and none at all where the field tells each refusal in place. `coming`: whether the
// form is a coming version's, whose refusal leaves its post as it is, which the page below is,
// and no earlier page of the version (ADR 0098).
export function refusedWords({ address, marked }, structured, coming = false) {
  if (marked.length > 0) return structured ? null : 'preview.refusedMarked';
  if (address === null) return 'preview.refusedNoPage';
  return coming ? 'preview.refusedVersion' : 'preview.refused';
}

// The collections whose body is the structure field's, by their names, from the editor's
// configuration.
export const structuredCollections = (config) => new Set((config.collections ?? []).filter(({ fields }) => fields?.some(({ widget }) => widget === STRUCTURE_WIDGET)).map(({ name }) => name));

// What the pane tells the page of the block selected in a field: its path, or null, how much
// smaller than laid out the pane draws the page, and the editor's interface language.
const selectedMessage = (path, scale) => ({ type: SELECTED_MESSAGE, path, scale, language: interfaceLanguage() });

export function previewTemplate({ origin, several, structured = new Set(), credential = signedInCredential }) {
  return function KonziloPreview({ entry, document: paneDocument, window: paneWindow }) {
    const React = globalThis.__SVELTIA_CMS_REACT__;
    const { createElement: h } = React;
    const [state, setState] = React.useState({ phase: 'opening', address: null, refusals: [], marked: [], leads: null, stopped: null, moment: null, due: null, latest: null, longWait: false, drawn: false });
    const [size, setSize] = React.useState({ width: WIDTH, height: 800 });
    const holder = React.useRef(null);
    const shown = React.useRef(null);
    // The page the frame was made for, as the frame is made anew for each until one is drawn.
    const frameMadeFor = React.useRef(null);
    const client = React.useRef(null);
    const unsavedId = React.useRef(null);
    // A window of its own, when the editor's menu says so and the window is open: the page is
    // drawn there, and this pane is hidden. The frame the page is in is then the window's.
    const [, windowChanged] = React.useReducer((turn) => turn + 1, 0);
    React.useEffect(() => previewWindow.watch(windowChanged), []);
    const away = previewWindow.wanted() && previewWindow.isOpen();
    const framed = () => previewWindow.frame() ?? shown.current;
    // The language the page is in, on a site in several languages, else null: a click on it is for
    // that language's field alone, and only a field of that language asks it to show a block.
    const tag = several ? paneDocument.documentElement.lang || null : null;
    const shownTag = React.useRef(tag);
    shownTag.current = tag;
    // The block selected in the field of the page's language, by its path, and how the page is
    // scaled, for the page to be told of whenever it says it is there.
    const selectedPath = React.useRef(selectedIn(tag));
    const shownScale = React.useRef(1);
    const tellSelected = () => {
      const page = framed()?.contentWindow;
      if (spokenFrom.has(page)) page.postMessage(selectedMessage(selectedPath.current, shownScale.current), origin);
    };
    // The marks the page should have, which it draws (preview/refused-marks.js): the page is told
    // them with each answer, since the dev server draws a page again only where what it shows
    // changes, and a draft's marks may change while that does not, as for a block refused that
    // is drawn as it last looked, and for a second refusal in a marked block; and a page that
    // says it is there is told them again, as the client gives them (client.js, marksForPage()),
    // since a page still being read hears nothing.
    const tellMarked = (marks) => {
      const page = framed()?.contentWindow;
      if (marks !== null && spokenFrom.has(page)) page.postMessage({ type: MARKED_MESSAGE, marks }, origin);
    };
    // The last draft answered, by the address the frame is sent to for it, or null: the page there is
    // told of it with each answer and whenever it says it is there, and one drawn before that from
    // other files has itself drawn again (preview/page-behind.js).
    const latest = React.useRef(null);
    const tellLatest = () => {
      const page = framed()?.contentWindow;
      if (latest.current !== null && spokenFrom.has(page)) page.postMessage({ type: LATEST_MESSAGE, ...latest.current }, origin);
    };

    client.current ??= previewClient({ origin, credential, changed: setState });
    unsavedId.current ??= freshId();
    React.useEffect(() => () => client.current.close(), []);
    // The editor's list of the open form's refusals follows each answer to a draft (answers.js).
    React.useEffect(() => answersInto(openRefusals, client.current), []);
    // The marks are the draft's own, or those of its last good page where the draft is not drawn.
    React.useEffect(() => client.current.follow((answer) => {
      if (answer !== null) tellMarked(marksOnPage(answer.onPage));
    }), []);

    // Only the page in this frame, from where it is served, has anything to say here.
    React.useEffect(() => {
      const heard = ({ origin: from, source, data }) => {
        if (from !== origin || source !== framed()?.contentWindow) return;
        spokenFrom.add(source);
        if (data?.type === READY_MESSAGE) {
          tellSelected();
          tellMarked(client.current.marksForPage());
          tellLatest();
        }
        if (data?.type === STOPPED_MESSAGE) client.current.stopped(data);
        // The page in the pane's own frame is drawn and answers to a click, whatever it still loads.
        if (data?.type === DRAWN_MESSAGE && source === shown.current?.contentWindow) client.current.drawn();
        // A click on a block of the body, for the field that holds it to frame it: `block`, its
        // place among the body's blocks, `path`, its place within them, and `locale`, the language
        // of the field it is for.
        if (data?.type === PLACE_MESSAGE && Number.isInteger(data.block) && data.block >= 0 && typeof data.text === 'string') {
          const path = typeof data.path === 'string' && /^\d+(?:\.\d+)*$/.test(data.path) ? data.path : String(data.block);
          globalThis.dispatchEvent(new CustomEvent(PLACE_EVENT, { detail: { block: data.block, path, text: data.text.slice(0, 200), locale: shownTag.current } }));
        }
      };
      paneWindow.addEventListener('message', heard);
      const unheard = previewWindow.heard(heard);
      // A block a field of the page's language shows, for the page to show it too, once the page
      // has said it is there.
      const show = ({ detail }) => {
        if (shownTag.current !== null && detail.locale && detail.locale !== shownTag.current) return;
        const page = framed()?.contentWindow;
        if (spokenFrom.has(page)) page.postMessage({ type: SHOW_MESSAGE, path: detail.path, text: detail.text ?? '' }, origin);
      };
      globalThis.addEventListener(SHOW_EVENT, show);
      // The block selected in a field of the page's language, for the page to draw the line round
      // a refused block whole while the selected block is that block or stands in it.
      const select = ({ detail }) => {
        if (shownTag.current !== null && detail.locale && detail.locale !== shownTag.current) return;
        selectedPath.current = typeof detail.path === 'string' ? detail.path : null;
        tellSelected();
      };
      globalThis.addEventListener(SELECTED_EVENT, select);
      return () => {
        paneWindow.removeEventListener('message', heard);
        unheard();
        globalThis.removeEventListener(SHOW_EVENT, show);
        globalThis.removeEventListener(SELECTED_EVENT, select);
      };
    }, []);

    // Flat, as the source file holds it, with the field groups' fields as they are now.
    const plainData = postValues(entry.get('data'));
    const written = JSON.stringify(plainData);
    const collection = entry.get('collection');
    const id = entry.get('slug') || unsavedId.current;
    React.useEffect(() => {
      client.current.update(() => draftOf({ collection, id, tag, data: plainData }));
    }, [written, collection, id, tag]);

    React.useEffect(() => {
      // A form closed as its pane was being drawn has taken the pane's frame with it, and a window
      // without its frame has nothing to measure, and none of a browser's constructors.
      if (!paneWindow.ResizeObserver) return undefined;
      paneDocument.body.style.margin = '0';
      const watched = holder.current;
      const measure = () => setSize({ width: watched.clientWidth, height: watched.clientHeight });
      measure();
      const observer = new paneWindow.ResizeObserver(measure);
      observer.observe(watched);
      return () => observer.disconnect();
    }, []);

    const scale = size.width > 0 ? Math.min(1, size.width / WIDTH) : 1;
    // The page in a window of its own is drawn as large as it is laid out.
    React.useEffect(() => {
      shownScale.current = away ? 1 : scale;
      tellSelected();
    }, [scale, away]);
    // What the preview says above the page, and over it for a moment, as data, so that the pane
    // and the window can each draw it.
    const notes = [];
    if (state.phase === 'off') notes.push({ key: 'off', role: 'alert', look: NOTE, text: say('preview.off') });
    const refused = state.refusals.length > 0 ? refusedWords(state, structured.has(collection), isComingFolder(collection)) : null;
    if (refused !== null) notes.push({ key: 'refused', role: 'alert', look: NOTE, text: say(refused), items: state.refusals.map((refusal, at) => ({ key: `${at}:${refusal.field?.name ?? refusal.field}:${refusal.name ?? refusal.reason}`, text: refusalShown(refusal) })) });
    if (state.leads !== null) notes.push({ key: 'leads', role: 'status', look: QUIET, text: state.leads.loop ? say('preview.leadsRound', state.leads) : say('preview.leads', state.leads) });
    // Waiting for the first page, until the frame has drawn it and it answers to a click, so that
    // nothing blank stands between those words and the page, in longer words where the wait is a
    // long one.
    const waiting = state.phase === 'opening' || (state.phase === 'shown' && state.address !== null && !state.drawn && !away);
    if (waiting) notes.push({ key: 'waiting', role: 'status', look: QUIET, busy: true, text: say(state.longWait ? 'preview.starting' : 'preview.opening') });
    if (state.phase === 'shown' && state.address === null && state.refusals.length === 0 && state.leads === null) notes.push({ key: 'none', role: 'status', look: QUIET, text: say('preview.noPage') });
    const passing = state.stopped ? { text: stoppedWords(state.stopped), look: PASSING } : null;

    React.useEffect(() => {
      if (away) previewWindow.show({ origin, address: state.address === null ? null : atMoment(state.address, state.moment), notes, passing, sandbox: SANDBOX, frameTitle: say('preview.title'), title: say('preview.windowTitle', { title: plainData?.title ?? '' }) });
    });
    React.useEffect(() => {
      globalThis.document.documentElement.classList.toggle('kz-preview-away', away);
    }, [away]);
    // The page for the editor's link to the live preview, at the moment the post goes out, where a
    // tab says why it is refused, or why there is none.
    React.useEffect(() => {
      if (state.phase === 'shown') pageShown.set({ form: formOf(globalThis.location.hash), address: state.address, moment: state.due, refusals: state.refusals });
    }, [state.phase, state.address, state.due, state.refusals]);
    React.useEffect(() => () => {
      globalThis.document.documentElement.classList.remove('kz-preview-away');
      previewWindow.idle();
    }, []);

    // Until its first page is drawn, the frame is made anew for each page it is sent to, so that
    // nothing of a page asked for before, its word or its load, is taken for the page asked for
    // now; from then on, it goes from page to page in place, with no empty frame between.
    const src = state.address === null ? null : `${origin}${atMoment(state.address, state.moment)}`;
    if (!state.drawn) frameMadeFor.current = src;
    // The page the frame is sent away from is told so, in the pane and in a window of its own alike,
    // so that it lets the dev server's reloads be until it has gone (preview-redraw.js): the frame is
    // sent to an address once, and a page drawn again on its way out would keep the frame.
    React.useEffect(() => {
      const page = framed()?.contentWindow;
      if (src !== null && spokenFrom.has(page)) page.postMessage({ type: LEAVING_MESSAGE, to: src }, origin);
    }, [src, away]);
    // After the word that the frame is sent elsewhere, so that the page left minds that alone.
    latest.current = src === null || state.latest === null ? null : { to: src, version: state.latest.version, turn: state.latest.turn };
    React.useEffect(tellLatest, [state.latest, src, away]);
    // White behind the page, so that a page being drawn again never shows the editor's colours.
    // A page drawn says so (preview-drawn.js), and one that says nothing, as an error's, has drawn
    // once it has loaded.
    const frame = away || src === null ? null : h('iframe', {
      key: frameMadeFor.current,
      ref: shown,
      title: say('preview.title'),
      src,
      sandbox: SANDBOX,
      style: { display: 'block', border: 0, width: Math.max(WIDTH, size.width), height: size.height / scale, transform: `scale(${scale})`, transformOrigin: '0 0', background: '#fff' },
      onLoad: () => client.current.drawn(),
    });
    const noteIn = ({ key, role, look, text, items, busy }) => (items
      ? h('div', { key, role, style: look }, text, h('ul', { style: { margin: '4px 0 0', paddingInlineStart: 20 } }, items.map((item) => h('li', { key: item.key }, item.text))))
      : h('p', { key, role, style: look }, busy && h('span', { className: BUSY_CLASS, 'aria-hidden': 'true', style: SPINNER }), text));
    // Chosen, but not open: the window has been closed, or the browser would not open it.
    const closed = previewWindow.wanted() && !away && h('p', { role: 'status', style: QUIET }, say('preview.windowClosed'), ' ', h('button', { type: 'button', onClick: () => previewWindow.open() }, say('preview.windowOpen')));

    // The frame is laid out wider and taller than what holds it, and only drawn smaller, so what
    // holds it clips it and is no scroll container: whatever the page scrolls into view, nothing
    // moves the page within the pane, where no scrollbar could bring a hidden edge of it back.
    return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100vh' } },
      h('style', null, BUSY_STYLE),
      closed,
      away ? null : notes.map(noteIn),
      h('div', { ref: holder, 'aria-busy': waiting ? 'true' : 'false', style: { position: 'relative', flex: '1 1 auto', overflow: 'clip', minHeight: 0, background: '#fff' } }, frame, !away && passing && h('p', { role: 'status', style: PASSING }, passing.text)));
  };
}

// A preview for each post type, one without an address on a page of the preview's own. Other
// collections keep Sveltia's own pane.
export function registerPreview(CMS, config, { origin, collections }) {
  const template = previewTemplate({ origin, several: Boolean(config.i18n), structured: structuredCollections(config) });
  for (const name of collections) CMS.registerPreviewTemplate(name, template);
}
