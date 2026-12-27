// The *Design* page (ADR 0100): which design the site has, when it was chosen and by whom, and how far
// it is on its way to visitors, which the page follows until it is there; an export of it; an import of
// another, chosen with a button or dropped, which says what it replaces before anything is sent; and
// the design before, which comes back once the Admin has said yes to the one that is named. A refused
// design shows every reason, in the reader's language. An Admin alone sees the page.
//
// What each part has just done is said in a line of its own, kept mounted, a status for news and an
// alert for a problem, which takes the focus, as the button that was pressed may be gone. A list of
// reasons takes it in the same way, as a group named by what it is a list of. It is React, since that
// is what Sveltia takes.

import { heldBack, LINE, pageOf, TEXT } from '../admin-page.js';
import { signedInCredential } from '../credential.js';
import { documentSizeText } from '../../format/documents.js';
import { languageTag, say } from '../interface-language.js';
import { watchStatus } from '../publishing/status.js';
import { ask } from '../question.js';
import { reasonShown, wordsShown } from '../refusals.js';
import { saveInBrowser } from '../submissions/client.js';
import { browserTimeZone, zoneNote } from '../time-zone.js';
import { broughtBack, chosenShown, designNamed, exported, importedDesign, leftShown, onItsWay, readStanding, replacedShown } from './client.js';
import './design.css';

const HINT = { ...LINE, margin: 0, opacity: 0.8 };
const PLAIN = { ...LINE, margin: 0 };

const react = () => globalThis.__SVELTIA_CMS_REACT__;
const sizeShown = (bytes) => documentSizeText(bytes, languageTag());

// The colour of what the design's way to visitors says, as a post's publish status has it.
const TONES = { live: 'good', building: 'busy', unconfirmed: 'busy', refused: 'bad', failed: 'bad' };

const Reasons = ({ refusals }) => react().createElement('ul', { className: 'kz-design-reasons', style: TEXT }, refusals.map((refusal, at) => react().createElement('li', { key: at }, reasonShown(refusal))));

// What a part of the page says of what it has just done, `told`: null, { words, alert }, or
// { words, refusals }, the reasons of a refusal under what was refused. It takes the focus as it
// comes, but for news that leaves the focus where it is, `aside`: of what is still going on, and of
// what leaves the button that was pressed in its place.
function Told({ id, told }) {
  const { createElement: h, useEffect, useRef } = react();
  const place = useRef(null);
  useEffect(() => {
    if (told && !told.aside) place.current?.focus();
  }, [told]);
  const list = told?.refusals ?? null;
  return h('div', { ref: place, tabIndex: -1, className: 'kz-design-told', role: list ? 'group' : undefined, 'aria-labelledby': list ? id : undefined },
    h('p', { role: 'status', style: PLAIN }, told && !told.alert && !list ? told.words : ''),
    h('p', { role: 'alert', style: PLAIN, className: 'kz-design-bad' }, told?.alert ? told.words : ''),
    list ? h('p', { id, style: PLAIN, className: 'kz-design-bad' }, told.words) : null,
    list ? h(Reasons, { refusals: list }) : null);
}

// A button that does nothing while the page is at work, `busy`, and yet keeps the focus it was pressed
// with, which a disabled one loses.
const Button = ({ words, busy, onClick, go = false, at, hint }) => react().createElement('button', { ref: at, type: 'button', className: `kz-design-button${go ? ' kz-design-go' : ''}`, 'aria-disabled': busy ? 'true' : undefined, 'aria-describedby': hint, onClick: busy ? undefined : onClick }, words);

// How far the site's design is on its way to visitors, read out as it changes.
function Way({ build }) {
  const { createElement: h } = react();
  const state = build?.state ?? null;
  const known = Object.hasOwn(TONES, state) ? state : null;
  const words = () => {
    if (known === 'failed') return [say('design.failed', { reason: wordsShown(build.reason) }), say(['failure.not-built', 'failure.took-too-long'].includes(build.reason?.name) ? 'design.failedWhat' : 'design.failedMore')].join(' ');
    return say({ live: 'design.live', building: 'design.building', unconfirmed: 'design.unconfirmed', refused: 'design.refused' }[known]);
  };
  return h('div', { className: 'kz-design-way', 'data-konzilo-design-state': known ?? undefined },
    h('p', { role: 'status', style: { ...PLAIN, color: known ? `var(--kz-tone-${TONES[known]})` : undefined } }, known ? words() : ''),
    known === 'refused' ? h(Reasons, { refusals: build.refusals ?? [] }) : null);
}

// A design with when it was chosen and by whom.
function Named({ design }) {
  const { createElement: h } = react();
  const when = chosenShown(design);
  return h('div', null,
    h('p', { style: { ...PLAIN, fontWeight: 600 } }, designNamed(design)),
    h('p', { style: PLAIN }, when === '' ? say('design.standardNote') : when));
}

// The way to a file: a button that opens the browser's own choice of one, and the ground around it,
// where one is dropped. `onFile(file)`, or `onFile(null)` for a folder or several files at once. `at`:
// where the button is kept, for the focus.
function Choice({ busy, again, onFile, at }) {
  const { createElement: h, useRef, useState } = react();
  const input = useRef(null);
  const [over, setOver] = useState(false);
  const holdsFiles = (event) => [...event.dataTransfer?.types ?? []].includes('Files');
  const dropped = (event) => {
    event.preventDefault();
    setOver(false);
    if (busy) return;
    const { files, items } = event.dataTransfer;
    const folder = [...items ?? []].some((item) => item.webkitGetAsEntry?.()?.isDirectory);
    if (files.length > 0) onFile(files.length === 1 && !folder ? files[0] : null);
  };
  return h('div', {
    className: `kz-design-drop${over ? ' kz-design-drop-over' : ''}`,
    onDragOver: (event) => {
      if (!holdsFiles(event)) return;
      event.preventDefault();
      if (!busy) setOver(true);
    },
    onDragLeave: (event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOver(false);
    },
    onDrop: dropped,
  },
  h('input', {
    ref: input,
    type: 'file',
    hidden: true,
    accept: '.zip,.json,application/zip,application/json',
    'data-konzilo-design-file': '',
    onChange: (event) => {
      const [file] = event.target.files ?? [];
      event.target.value = '';
      if (file) onFile(file);
    },
  }),
  h(Button, { at, busy, hint: 'konzilo-design-import-hint', onClick: () => input.current?.click(), words: say(again ? 'design.chooseOther' : 'design.choose') }),
  h('span', { style: TEXT }, say('design.drop')));
}

// The file chosen, and what an import of it replaces, before anything is sent.
function Ready({ file, now, busy, onImport, onCancel }) {
  const { createElement: h, useEffect, useRef } = react();
  const place = useRef(null);
  useEffect(() => place.current?.focus(), [file]);
  return h('div', { ref: place, tabIndex: -1, role: 'group', 'aria-labelledby': 'konzilo-design-ready', 'aria-describedby': 'konzilo-design-replaces', className: 'kz-design-ready' },
    h('h3', { id: 'konzilo-design-ready' }, say('design.ready', { file: file.name })),
    h('div', { id: 'konzilo-design-replaces', className: 'kz-design-replaces' },
      h('p', { style: PLAIN }, say('design.replaces', { now: designNamed(now) })),
      h('p', { style: PLAIN }, say('design.replacesImages'))),
    h('div', { className: 'kz-design-ways' },
      h(Button, { busy, go: true, onClick: onImport, words: say('design.importNow') }),
      h(Button, { busy, onClick: onCancel, words: say('design.cancel') })));
}

// `timeZone`: the site's, which the page names beside the browser's where they differ, every moment
// being shown in the browser's. `question`: how the page asks before it brings a design back.
export function designPage({ credential = signedInCredential, timeZone = null, question = ask, watch = watchStatus } = {}) {
  return function KonziloDesignPage() {
    const { createElement: h, useEffect, useRef, useState } = react();
    const [answer, setAnswer] = useState(undefined);
    const [file, setFile] = useState(null);
    const [busy, setBusy] = useState(false);
    // What each part of the page has just done, { import, before, export }.
    const [told, setTold] = useState({});
    const tell = (part, said) => setTold({ [part]: said });
    const choice = useRef(null);

    // Which design the site has, asked again soon while it is on its way to visitors, and once more
    // after each save; an answer that comes after a later one's is left.
    const watching = useRef(null);
    const asked = useRef(0);
    useEffect(() => {
      const read = async () => {
        asked.current += 1;
        const mine = asked.current;
        const given = await readStanding({ credential });
        return mine === asked.current ? given : undefined;
      };
      watching.current = watch({ read, changed: (given) => setAnswer((was) => (given === undefined ? was : given ?? was ?? null)), busy: (given) => given === undefined || onItsWay(given) });
      return () => watching.current.close();
    }, []);

    const held = heldBack(answer, { unknown: 'design.unknown', adminOnly: 'design.adminOnly' });
    if (held !== undefined) return held;
    const { now, before, build, most } = answer.design;

    // Saves by `save()`, and says in the part `part` what came of it: `done(saved)` gives the words of
    // one that was made, and `lead` those a refusal's reasons stand under.
    const saving = async (part, { going, save, done, lead, tooLarge }) => {
      setBusy(true);
      tell(part, { words: going, aside: true });
      const result = await save();
      if (result?.adminOnly) setAnswer(result);
      await watching.current?.look();
      setBusy(false);
      if (result?.saved) tell(part, { words: [...done(result.saved), replacedShown(result.saved.images), leftShown(result.saved.left, result.saved.kept)].filter(Boolean).join(' ') });
      else if (result?.refusals) tell(part, { words: lead, refusals: result.refusals });
      else if (result?.tooLarge) tell(part, { words: tooLarge(), alert: true });
      else tell(part, { words: say(result?.busy ? 'design.busy' : result?.held ? 'design.held' : 'design.notTold'), alert: true });
      return result;
    };

    const tooLarge = (given) => say('design.tooLarge', { file: given.name, size: sizeShown(given.size), most: sizeShown(most) });
    const chosen = (given) => {
      const problem = given === null ? say('design.oneFile') : given.size > most ? tooLarge(given) : null;
      setFile(problem === null ? given : null);
      tell('import', problem === null ? null : { words: problem, alert: true });
    };
    // The button pressed goes with the file, so the focus goes back to where the file was chosen.
    const cancel = () => {
      setFile(null);
      choice.current?.focus();
    };
    const importIt = async () => {
      const result = await saving('import', {
        going: say('design.importing', { file: file.name }),
        save: () => importedDesign({ credential, file }),
        done: ({ commit }) => [say(commit === null ? 'design.same' : 'design.imported', { file: file.name })],
        lead: say('design.importRefused', { file: file.name }),
        tooLarge: () => tooLarge(file),
      });
      // A file that was not taken for its own sake is chosen again, put right; else it can be tried again.
      if (result?.saved || result?.refusals || result?.tooLarge) setFile(null);
    };
    const bringBack = async () => {
      const names = { before: designNamed(before), now: designNamed(now) };
      const words = [say('design.useBrings', names), chosenShown(before), say('design.useWords', names)].filter(Boolean).join(' ');
      if (!await question({ title: say('design.useQuestion'), words, answers: [{ words: say('design.cancel'), answer: false, first: true }, { words: say('design.usePrevious'), answer: true, danger: true }] })) return;
      setFile(null);
      await saving('before', {
        going: say('design.bringing', { file: names.before }),
        save: () => broughtBack({ credential, from: now.commit }),
        done: (saved) => [say('design.broughtBack', { file: designNamed(saved) })],
        lead: say('design.notBroughtBack'),
      });
    };
    const exportIt = async () => {
      setBusy(true);
      tell('export', { words: say('design.exporting'), aside: true });
      const result = await exported({ credential });
      setBusy(false);
      if (result?.blob) {
        saveInBrowser(result.blob, result.name);
        tell('export', { words: say('design.exported', { file: result.name }), aside: true });
      } else if (result?.refusals) tell('export', { words: say('design.exportRefused'), refusals: result.refusals });
      else tell('export', { words: say('design.exportFailed'), alert: true });
    };

    const section = (id, heading, ...children) => h('section', { key: id, className: 'kz-design-section', 'aria-labelledby': `konzilo-design-${id}` },
      h('h2', { id: `konzilo-design-${id}` }, say(heading)), ...children);
    const times = [now, before].some((one) => one?.at);
    // A file dropped beside the ground for it would have the browser leave the editor for the file.
    const stay = (event) => event.preventDefault();
    return pageOf([h('div', { key: 'page', className: 'kz-design', 'aria-busy': busy ? 'true' : undefined, onDragOver: stay, onDrop: stay },
      h('p', { style: LINE }, say('design.intro')),
      section('now', 'design.now',
        h(Named, { design: now }),
        h(Way, { build }),
        h('div', { className: 'kz-design-ways' }, h(Button, { busy, hint: 'konzilo-design-export-hint', onClick: exportIt, words: say('design.export') })),
        h('p', { id: 'konzilo-design-export-hint', style: HINT }, say('design.exportHint')),
        h(Told, { id: 'konzilo-design-export-told', told: told.export ?? null })),
      section('import', 'design.import',
        h('p', { id: 'konzilo-design-import-hint', style: HINT }, say('design.importHint', { most: sizeShown(most) })),
        h(Choice, { at: choice, busy, again: file !== null, onFile: chosen }),
        file === null ? null : h(Ready, { file, now, busy, onImport: importIt, onCancel: cancel }),
        h(Told, { id: 'konzilo-design-import-told', told: told.import ?? null })),
      section('before', 'design.before',
        before === null ? h('p', { style: PLAIN }, say('design.beforeNone')) : h(Named, { design: before }),
        before === null ? null : h('div', { className: 'kz-design-ways' }, h(Button, { busy, onClick: bringBack, words: say('design.usePrevious') })),
        h(Told, { id: 'konzilo-design-before-told', told: told.before ?? null })),
      times ? h('p', { style: HINT }, zoneNote(timeZone, browserTimeZone(), { alike: 'design.zone', other: 'design.zoneNotSite' })) : null)]);
  };
}
