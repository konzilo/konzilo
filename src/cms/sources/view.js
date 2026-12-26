// The *Sources* page (ADR 0079), in Swedish *Datakällor*: the site's data sources, which an Admin
// alone sees and sets, each a section of its own named by its label: how often it runs, when it last
// ran, succeeded and changed anything, its last failure and what it says, whether it is stale or
// turned off, and each post or dataset the last build refused as it wrote it; its settings, a secret
// one never shown back, only whether one is kept, and left empty keeping it, and whether it runs at
// its interval; a way to run it at once; and its run held back, the posts it would take off the site
// by title, each withdrawn or dated ahead and to when, and each dataset's rows by count, which an
// Admin confirms. Every moment is shown in the browser's time zone, which the page names, with the
// site's beside it where it is another (ADR 0083). What each part of the page has just done is said
// in two live regions of its own, kept mounted, a status for news and an alert for a problem. It is
// React, since that is what Sveltia takes, with its styles on the elements.

import { heldBack, LINE, pageOf, TEXT, useAnswer } from '../admin-page.js';
import { signedInCredential } from '../credential.js';
import { say } from '../interface-language.js';
import { momentShown } from '../submissions/client.js';
import { browserTimeZone, zoneNote } from '../time-zone.js';
import { confirmSource, countShown, earlierPostsShown, heldPostsShown, heldRowsShown, labelShown, readSources, refusedDatasetShown, refusedPostShown, runSource, saveSource, sourceFailureShown, sourceProblemsShown } from './client.js';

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
// empty, since the service never gives it back, none of those kept marked to be removed, and
// whether it runs at its interval.
const draftOf = (source) => ({
  settings: Object.fromEntries(source.settings.map((setting) => [setting.name, setting.secret ? '' : setting.value])),
  removed: {},
  on: !source.off,
});

// What a part of the page says of what it has just done, `said`, { words, alert }, or null: two
// live regions, each kept mounted, so that a screen reader reads what is put in one as it comes, a
// status for news and an alert for a problem, and never a region that changes its role.
function Said({ said, refer = undefined }) {
  const { createElement: h } = react();
  return h('div', null,
    h('p', { role: 'status', ref: refer, tabIndex: refer ? -1 : undefined, style: PLAIN }, said && !said.alert ? said.words : ''),
    h('p', { role: 'alert', style: PLAIN }, said?.alert ? said.words : ''));
}

// A setting with its label, its problem beside it, and, for a secret one, whether a value is kept,
// and a way to remove the one kept.
function Setting({ prefix, setting, value, removed, problem, onChange, onRemoved }) {
  const { createElement: h } = react();
  const id = `${prefix}-${setting.name}`;
  const described = [setting.secret ? `${id}-kept` : null, problem ? `${id}-problem` : null].filter(Boolean).join(' ') || undefined;
  return h('div', { style: FIELD },
    h('label', { htmlFor: id }, labelShown(setting.label)),
    h('input', {
      id,
      type: setting.secret ? 'password' : 'text',
      value: removed ? '' : value,
      disabled: removed,
      onChange: (event) => onChange(event.target.value),
      autoComplete: setting.secret ? 'new-password' : 'off',
      spellCheck: false,
      'aria-invalid': problem ? 'true' : undefined,
      'aria-describedby': described,
    }),
    setting.secret ? h('p', { id: `${id}-kept`, style: HINT }, say(setting.set ? 'sources.secretKept' : 'sources.secretNone')) : null,
    setting.secret && setting.set ? h('label', { style: TEXT },
      h('input', { type: 'checkbox', checked: removed, onChange: (event) => onRemoved(event.target.checked) }), ' ', say('sources.secretRemove')) : null,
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
    ...source.refused.posts.map(({ path, title, unconfirmed }) => h('p', { key: `post-${path}`, style: PROBLEM }, refusedPostShown({ title, unconfirmed }))),
    ...source.refused.datasets.map(({ name, label, unconfirmed }) => h('p', { key: `dataset-${name}`, style: PROBLEM }, refusedDatasetShown({ label, unconfirmed }))),
  ];
}

// The run held back: when, what it would take off the site, and the way to confirm it, which asks
// first and names the held run by its moment, so that a later held run is never confirmed unseen.
function Held({ source, prefix, onShown }) {
  const { createElement: h, useState } = react();
  const [said, setSaid] = useState(null);
  const { held } = source;
  const confirming = said?.name === 'sources.confirming';
  const problem = (name, values = {}, more = {}) => setSaid({ name, words: say(name, values), alert: true, ...more });
  const confirm = async () => {
    if (!globalThis.confirm(say('sources.confirmQuestion', { source: labelShown(source.label), held: say('sources.held') }))) return;
    setSaid({ name: 'sources.confirming', words: say('sources.confirming') });
    const result = await confirmSource({ credential: signedInCredential, name: source.name, at: held.at });
    if (result?.written) onShown('sources.confirmed');
    else if (result?.replaced) problem('sources.replaced', {}, { replaced: true });
    else if (result?.unfit) problem('sources.confirmUnfit', { reason: sourceFailureShown(result.unfit) }, { replaced: true });
    else if (result?.off) problem('sources.confirmOff');
    else if (result?.paused) problem('sources.confirmPaused');
    else if (result?.failure) problem('sources.confirmFailed', { reason: sourceFailureShown(result.failure) });
    else problem('sources.confirmNotAsked');
  };
  const heading = `${prefix}-held`;
  return h('section', { 'aria-labelledby': heading, style: { display: 'grid', gap: 8 }, 'data-held': '' },
    h('h3', { id: heading, style: { ...HEADING, fontSize: 14 } }, say('sources.held')),
    h('p', { style: PROBLEM }, say('sources.heldAt', { at: momentShown(held.at) })),
    held.posts.count > 0 ? h('p', { style: PLAIN }, countShown({ one: 'sources.heldPosts.one', other: 'sources.heldPosts.other' }, held.posts.total, { count: { number: held.posts.count } })) : null,
    held.posts.count > 0 ? h('ul', { style: LIST }, heldPostsShown(held.posts).map((words, at) => h('li', { key: at }, words))) : null,
    held.posts.earlier > 0 ? h('p', { style: PLAIN }, earlierPostsShown(held.posts.earlier)) : null,
    held.datasets.length > 0 ? h('ul', { style: LIST }, held.datasets.map((dataset) => h('li', { key: dataset.name }, heldRowsShown(dataset)))) : null,
    h('div', { style: WAYS },
      h('button', { type: 'button', disabled: confirming, onClick: confirm }, say('sources.confirm')),
      said?.replaced ? h('button', { type: 'button', onClick: () => onShown(null) }, say('sources.lookAgain')) : null),
    h(Said, { said }));
}

// A data source: what it has done, its run held back, its settings and whether it runs, and the way
// to run it at once.
function Source({ source, onAnswer, onShown }) {
  const { createElement: h, useState } = react();
  const [draft, setDraft] = useState(() => draftOf(source));
  // The problems of the settings last saved, { fields, form }, as sourceProblemsShown() gives them.
  const [problems, setProblems] = useState({ fields: {}, form: [] });
  const [said, setSaid] = useState(null);
  const [ran, setRan] = useState(null);
  const prefix = `konzilo-source-${source.name}`;
  const news = (name, values) => ({ name, words: say(name, values) });
  const problem = (name, values) => ({ name, words: say(name, values), alert: true });
  const save = async (event) => {
    event.preventDefault();
    setSaid(news('sources.saving'));
    const settings = Object.fromEntries(Object.entries(draft.settings).map(([name, value]) => [name, draft.removed[name] ? null : value]));
    const result = await saveSource({ credential: signedInCredential, name: source.name, given: { settings, off: !draft.on } });
    if (result?.sources) {
      const now = result.sources.sources.find(({ name }) => name === source.name);
      if (now) setDraft(draftOf(now));
      setProblems({ fields: {}, form: [] });
      setSaid(news('sources.saved'));
      onAnswer(result);
    } else if (result?.problems) {
      const shown = sourceProblemsShown(result.problems);
      setProblems(shown);
      setSaid(problem(Object.keys(shown.fields).length > 0 ? 'sources.notSaved' : 'sources.notSavedAbove'));
    } else {
      setSaid(problem('sources.saveFailed'));
    }
  };
  // A run at once, told by how it went, as the service says it, and the sources as they then stand.
  const run = async () => {
    setRan(news('sources.running'));
    const result = await runSource({ credential: signedInCredential, name: source.name });
    if (result?.ran) onAnswer({ sources: result.sources });
    if (result?.ran === 'succeeded') setRan(news('sources.runSucceeded'));
    else if (result?.ran === 'held') setRan(news('sources.runHeld'));
    else if (result?.ran === 'failed') setRan(problem('sources.runFailed', { reason: result.failure ? sourceFailureShown(result.failure) : say('sources.failureOther') }));
    else if (result?.off) setRan(problem('sources.runOff'));
    else if (result?.paused) setRan(problem('sources.runPaused'));
    else if (result?.broke) setRan(problem('sources.runBroke'));
    else setRan(problem('sources.runNotAsked'));
  };
  const heading = `${prefix}-label`;
  const busy = said?.name === 'sources.saving' || ran?.name === 'sources.running';
  const offProblem = `${prefix}-off-problem`;
  return h('section', { 'aria-labelledby': heading, style: SECTION, 'data-source': source.name },
    h('h2', { id: heading, style: HEADING }, labelShown(source.label)),
    ...Facts({ source }),
    source.held ? h(Held, { key: source.held.at, source, prefix, onShown }) : null,
    h('form', { onSubmit: save, noValidate: true, style: { display: 'grid', gap: 10 } },
      problems.form.length > 0 ? h('div', { style: { display: 'grid', gap: 4 } }, problems.form.map((words) => h('p', { key: words, style: PROBLEM }, words))) : null,
      source.settings.length > 0 ? h('fieldset', { style: SET },
        h('legend', { style: LEGEND }, say('sources.settings')),
        source.settings.map((setting) => h(Setting, {
          key: setting.name,
          prefix,
          setting,
          value: draft.settings[setting.name] ?? '',
          removed: draft.removed[setting.name] === true,
          problem: problems.fields[setting.name],
          onChange: (value) => setDraft({ ...draft, settings: { ...draft.settings, [setting.name]: value } }),
          onRemoved: (removed) => setDraft({ ...draft, settings: { ...draft.settings, [setting.name]: '' }, removed: { ...draft.removed, [setting.name]: removed } }),
        }))) : null,
      h('div', { style: FIELD },
        h('label', { style: TEXT },
          h('input', {
            type: 'checkbox',
            checked: draft.on,
            onChange: (event) => setDraft({ ...draft, on: event.target.checked }),
            'aria-invalid': problems.fields.off ? 'true' : undefined,
            'aria-describedby': problems.fields.off ? `${prefix}-on-help ${offProblem}` : `${prefix}-on-help`,
          }), ' ', say('sources.on')),
        h('p', { id: `${prefix}-on-help`, style: HINT }, say('sources.onHelp')),
        problems.fields.off ? h('p', { id: offProblem, style: PROBLEM }, problems.fields.off) : null),
      h('div', { style: WAYS }, h('button', { type: 'submit', disabled: busy }, say('sources.save'))),
      h(Said, { said })),
    source.off ? null : h('div', { style: { display: 'grid', gap: 4 } },
      h('div', { style: WAYS }, h('button', { type: 'button', disabled: busy, onClick: run, 'aria-describedby': `${prefix}-run-help` }, say('sources.runNow'))),
      h('p', { id: `${prefix}-run-help`, style: HINT }, say('sources.runHelp')),
      h(Said, { said: ran })));
}

// `timeZone`: the site's, which the page names beside the browser's where they differ, every moment
// being shown in the browser's.
export function sourcesPage({ credential = signedInCredential, timeZone = null } = {}) {
  return function KonziloSourcesPage() {
    const { createElement: h, useEffect, useRef, useState } = react();
    const [asked, setAsked] = useState(0);
    const [answer, setAnswer] = useAnswer(() => readSources({ credential }), [asked]);
    const [told, setTold] = useState(null);
    // The page's status line, which takes the focus once a held run is written, since the part of
    // the page that held it goes.
    const status = useRef(null);
    useEffect(() => {
      if (told) status.current?.focus();
    }, [told, asked]);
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
      sources.length > 0 ? h('p', { key: 'zone', style: LINE }, zoneNote(timeZone, browserTimeZone(), { alike: 'sources.zone', other: 'sources.zoneNotSite' })) : null,
      h('div', { key: 'told', style: TEXT }, h(Said, { said: told ? { words: say(told) } : null, refer: status })),
      sources.length === 0 ? h('p', { key: 'none', style: LINE }, say('sources.none')) : null,
      ...sources.map((source) => h(Source, { key: source.name, source, onAnswer: setAnswer, onShown })),
    ]);
  };
}
