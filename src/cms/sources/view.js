// The *Sources* page (ADR 0079), in Swedish *Datakällor*: the site's data sources, which an Admin
// alone sees and sets, each a section of its own named by its label: how often it runs, when it last
// ran, succeeded and changed anything, its last failure and what it says, whether it is stale or
// turned off, and each post or dataset the last build refused as it wrote it; its settings, a secret
// one never shown back, only whether one is kept, and left empty keeping it, and whether it runs at
// its interval; a way to run it at once; and its run held back, the titles of the posts it would
// withdraw and each dataset's rows by count, which an Admin confirms. Every moment is shown in the
// browser's time zone (ADR 0083). It is React, since that is what Sveltia takes, with its styles on
// the elements.

import { heldBack, LINE, pageOf, TEXT, useAnswer } from '../admin-page.js';
import { signedInCredential } from '../credential.js';
import { say } from '../interface-language.js';
import { momentShown } from '../submissions/client.js';
import { confirmSource, countShown, labelShown, readSources, runSource, saveSource, sourceFailureShown, sourceProblemsShown } from './client.js';

const SECTION = { border: '1px solid rgba(128, 128, 128, 0.3)', borderRadius: 6, margin: '0 0 16px', padding: 12, display: 'grid', gap: 10, maxWidth: '40em' };
const HEADING = { margin: 0, font: '600 15px/1.3 system-ui, sans-serif' };
const SET = { border: 0, margin: 0, padding: 0, display: 'grid', gap: 10 };
const LEGEND = { ...TEXT, fontWeight: 600, padding: 0, marginBottom: 6 };
const FIELD = { ...TEXT, display: 'grid', gap: 4 };
const HINT = { ...TEXT, margin: 0, opacity: 0.8 };
const PLAIN = { ...TEXT, margin: 0 };
const PROBLEM = { ...TEXT, margin: 0, color: '#b3261e' };
const LIST = { ...TEXT, margin: '0 0 0 18px', padding: 0 };
const WAYS = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' };

const react = () => globalThis.__SVELTIA_CMS_REACT__;

// What the page's fields hold of a source: each setting that is not secret as kept, each secret one
// empty, since the service never gives it back, and whether it runs at its interval.
const draftOf = (source) => ({
  settings: Object.fromEntries(source.settings.map((setting) => [setting.name, setting.secret ? '' : setting.value])),
  on: !source.off,
});

// What became of a run made at once, by the source as the service now shows it: held back, a
// success, or a failure, each of the run just made.
const ranWords = (source) => {
  if (source.held && source.held.at === source.runAt) return 'sources.runHeld';
  return source.successAt !== null && source.successAt === source.runAt ? 'sources.runSucceeded' : 'sources.runFailed';
};

// A setting with its label, its problem beside it, and, for a secret one, whether a value is kept.
function Setting({ prefix, setting, value, problem, onChange }) {
  const { createElement: h } = react();
  const id = `${prefix}-${setting.name}`;
  const described = [setting.secret ? `${id}-kept` : null, problem ? `${id}-problem` : null].filter(Boolean).join(' ') || undefined;
  return h('div', { style: FIELD },
    h('label', { htmlFor: id }, labelShown(setting.label)),
    h('input', {
      id,
      type: setting.secret ? 'password' : 'text',
      value,
      onChange: (event) => onChange(event.target.value),
      autoComplete: setting.secret ? 'new-password' : 'off',
      spellCheck: false,
      'aria-invalid': problem ? 'true' : undefined,
      'aria-describedby': described,
    }),
    setting.secret ? h('p', { id: `${id}-kept`, style: HINT }, say(setting.set ? 'sources.secretKept' : 'sources.secretNone')) : null,
    problem ? h('p', { id: `${id}-problem`, style: PROBLEM }, problem) : null);
}

// What the source has done: how often it runs, its last run, success and change, its last failure,
// whether it is stale or off, and what the last build refused of what it wrote.
function Facts({ source }) {
  const { createElement: h } = react();
  const failed = source.failure ? say(source.failing ? 'sources.failing' : 'sources.failedBefore', { at: momentShown(source.failure.at), reason: sourceFailureShown(source.failure) }) : null;
  return [
    h('p', { key: 'every', style: PLAIN }, countShown({ one: 'sources.every.one', other: 'sources.every.other' }, source.every)),
    h('p', { key: 'ran', style: PLAIN }, source.runAt ? say('sources.ran', { at: momentShown(source.runAt) }) : say('sources.notRun')),
    h('p', { key: 'succeeded', style: PLAIN }, source.successAt ? say('sources.succeeded', { at: momentShown(source.successAt) }) : say('sources.notSucceeded')),
    h('p', { key: 'changed', style: PLAIN }, source.changeAt ? say('sources.changed', { at: momentShown(source.changeAt) }) : say('sources.notChanged')),
    source.off ? h('p', { key: 'off', style: { ...PLAIN, fontWeight: 600 } }, say('sources.isOff')) : null,
    !source.off && source.stale ? h('p', { key: 'stale', style: PROBLEM }, countShown({ one: 'sources.stale.one', other: 'sources.stale.other' }, source.staleAfter)) : null,
    failed ? h('p', { key: 'failure', style: source.failing ? PROBLEM : PLAIN }, failed) : null,
    ...source.refused.posts.map(({ path, title }) => h('p', { key: `post-${path}`, style: PROBLEM }, say('sources.refusedPost', { title }))),
    ...source.refused.datasets.map(({ name, label }) => h('p', { key: `dataset-${name}`, style: PROBLEM }, say('sources.refusedDataset', { dataset: labelShown(label) }))),
  ];
}

// The run held back: when, what it would withdraw and remove, and the way to confirm it, which asks
// first and names the held run by its moment, so that a later held run is never confirmed unseen.
function Held({ source, prefix, onShown }) {
  const { createElement: h, useState } = react();
  const [said, setSaid] = useState(null);
  const { held } = source;
  const confirm = async () => {
    if (!globalThis.confirm(say('sources.confirmQuestion', { source: labelShown(source.label) }))) return;
    setSaid({ name: 'sources.confirming' });
    const result = await confirmSource({ credential: signedInCredential, name: source.name, at: held.at });
    if (result?.written) onShown('sources.confirmed');
    else if (result?.replaced) setSaid({ name: 'sources.replaced', replaced: true });
    else if (result?.unfit) setSaid({ name: 'sources.confirmUnfit', values: { reason: sourceFailureShown(result.unfit) }, replaced: true });
    else if (result?.paused) setSaid({ name: 'sources.confirmPaused' });
    else if (result?.failure) setSaid({ name: 'sources.confirmFailed', values: { reason: sourceFailureShown(result.failure) } });
    else setSaid({ name: 'sources.confirmNotAsked' });
  };
  const heading = `${prefix}-held`;
  return h('section', { 'aria-labelledby': heading, style: { display: 'grid', gap: 8 }, 'data-held': '' },
    h('h3', { id: heading, style: { ...HEADING, fontSize: 14 } }, say('sources.held')),
    h('p', { style: PROBLEM }, say('sources.heldAt', { at: momentShown(held.at) })),
    held.posts.count > 0 ? h('p', { style: PLAIN }, countShown({ one: 'sources.heldPosts.one', other: 'sources.heldPosts.other' }, held.posts.total, { count: { number: held.posts.count } })) : null,
    held.posts.count > 0 ? h('ul', { style: LIST }, (held.posts.titles ?? []).map((title, at) => h('li', { key: at }, title))) : null,
    held.datasets.length > 0 ? h('ul', { style: LIST }, held.datasets.map(({ name, label, count, total }) => h('li', { key: name }, countShown({ one: 'sources.heldRows.one', other: 'sources.heldRows.other' }, total, { count: { number: count }, dataset: labelShown(label) })))) : null,
    h('div', { style: WAYS },
      h('button', { type: 'button', disabled: said?.name === 'sources.confirming', onClick: confirm }, say('sources.confirm')),
      said?.replaced ? h('button', { type: 'button', onClick: () => onShown(null) }, say('sources.lookAgain')) : null),
    said ? h('p', { role: said.name === 'sources.confirming' ? 'status' : 'alert', style: PLAIN }, say(said.name, said.values)) : null);
}

// A data source: what it has done, its run held back, its settings and whether it runs, and the way
// to run it at once.
function Source({ source, onAnswer, onShown }) {
  const { createElement: h, useState } = react();
  const [draft, setDraft] = useState(() => draftOf(source));
  const [problems, setProblems] = useState({});
  const [said, setSaid] = useState(null);
  const [ran, setRan] = useState(null);
  const prefix = `konzilo-source-${source.name}`;
  const save = async (event) => {
    event.preventDefault();
    setSaid('sources.saving');
    const result = await saveSource({ credential: signedInCredential, name: source.name, given: { settings: draft.settings, off: !draft.on } });
    if (result?.sources) {
      const now = result.sources.sources.find(({ name }) => name === source.name);
      if (now) setDraft(draftOf(now));
      setProblems({});
      setSaid('sources.saved');
      onAnswer(result);
    } else if (result?.problems) {
      setProblems(sourceProblemsShown(result.problems));
      setSaid('sources.notSaved');
    } else {
      setSaid('sources.saveFailed');
    }
  };
  const run = async () => {
    setRan('sources.running');
    const result = await runSource({ credential: signedInCredential, name: source.name });
    if (result?.sources) {
      const now = result.sources.sources.find(({ name }) => name === source.name);
      setRan(now ? ranWords(now) : 'sources.runNotAsked');
      onAnswer(result);
    } else if (result?.off) setRan('sources.runOff');
    else if (result?.paused) setRan('sources.runPaused');
    else setRan('sources.runNotAsked');
  };
  const heading = `${prefix}-label`;
  const busy = said === 'sources.saving' || ran === 'sources.running';
  return h('section', { 'aria-labelledby': heading, style: SECTION, 'data-source': source.name },
    h('h2', { id: heading, style: HEADING }, labelShown(source.label)),
    ...Facts({ source }),
    source.held ? h(Held, { key: source.held.at, source, prefix, onShown }) : null,
    h('form', { onSubmit: save, noValidate: true, style: { display: 'grid', gap: 10 } },
      source.settings.length > 0 ? h('fieldset', { style: SET },
        h('legend', { style: LEGEND }, say('sources.settings')),
        source.settings.map((setting) => h(Setting, {
          key: setting.name,
          prefix,
          setting,
          value: draft.settings[setting.name] ?? '',
          problem: problems[setting.name],
          onChange: (value) => setDraft({ ...draft, settings: { ...draft.settings, [setting.name]: value } }),
        }))) : null,
      h('div', { style: FIELD },
        h('label', { style: TEXT },
          h('input', { type: 'checkbox', checked: draft.on, onChange: (event) => setDraft({ ...draft, on: event.target.checked }), 'aria-describedby': `${prefix}-on-help` }), ' ', say('sources.on')),
        h('p', { id: `${prefix}-on-help`, style: HINT }, say('sources.onHelp')),
        problems.off ? h('p', { style: PROBLEM }, problems.off) : null),
      h('div', { style: WAYS }, h('button', { type: 'submit', disabled: busy }, say('sources.save'))),
      said ? h('p', { role: ['sources.saving', 'sources.saved'].includes(said) ? 'status' : 'alert', style: PLAIN }, say(said)) : null),
    source.off ? null : h('div', { style: { display: 'grid', gap: 4 } },
      h('div', { style: WAYS }, h('button', { type: 'button', disabled: busy, onClick: run, 'aria-describedby': `${prefix}-run-help` }, say('sources.runNow'))),
      h('p', { id: `${prefix}-run-help`, style: HINT }, say('sources.runHelp')),
      ran ? h('p', { role: ['sources.running', 'sources.runSucceeded', 'sources.runHeld'].includes(ran) ? 'status' : 'alert', style: PLAIN }, say(ran)) : null));
}

export function sourcesPage({ credential = signedInCredential } = {}) {
  return function KonziloSourcesPage() {
    const { createElement: h, useState } = react();
    const [asked, setAsked] = useState(0);
    const [answer, setAnswer] = useAnswer(() => readSources({ credential }), [asked]);
    const [told, setTold] = useState(null);
    const held = heldBack(answer, { unknown: 'sources.unknown', adminOnly: 'sources.adminOnly' });
    if (held !== undefined) return held;
    const { sources } = answer.sources;
    // Told, after a held run was written or found replaced, and the sources asked for again.
    const onShown = (words) => {
      setTold(words);
      setAsked(asked + 1);
    };
    return pageOf([
      h('p', { key: 'intro', style: LINE }, say('sources.intro')),
      told ? h('p', { key: 'told', role: 'status', style: LINE }, say(told)) : null,
      sources.length === 0 ? h('p', { key: 'none', style: LINE }, say('sources.none')) : null,
      ...sources.map((source) => h(Source, { key: source.name, source, onAnswer: setAnswer, onShown })),
    ]);
  };
}
