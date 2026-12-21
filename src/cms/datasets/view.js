// The *Datasets* page (ADR 0077): the datasets the site declares, listed by their labels, and one at
// a time opened: its rows as a table, in key order, a page at a time and found by any value, each
// with its state, a draft, published, or published at a moment, each moment shown and taken in the
// browser's time zone, named, with the site's beside it where it is another (ADR 0083). An Admin or
// an Editor adds, changes and removes a row in its form, and takes in a CSV file to replace the rows
// or add to them by key; each save is one commit of the dataset's source file by the editor's own
// credential, checked first as the intake checks it, refused where the file was saved since the
// page read it, and brought forward by the site's migration steps where the page was opened before
// the code changed, or refused where they cannot bring it forward (ADR 0091). A dataset a data source writes opens read-only, naming the source. It is React,
// since that is what Sveltia takes.

import { signedInCredential } from '../credential.js';
import { headerOf } from '../../format/datasets.js';
import { placeIn } from '../../refusals.js';
import { latestSaveOf } from '../history/client.js';
import { interfaceLanguage, languageName, languageTag, say } from '../interface-language.js';
import { codeStepOf, datasetBroughtForward, sourceStepOf } from '../steps/forward.js';
import { wordsShown } from '../refusals.js';
import { sourceOf as sourceIn, sourceReader } from '../source.js';
import { browserTimeZone, zoneNote } from '../time-zone.js';
import { readDatasetFile, saveDataset } from './client.js';
import { AT_ONCE, formOf, importOf, momentShown, pageOf, rowKey, rowShown, rowsFound, rowsWithForm, rowsWithout, shownCells, takenMoment } from './rows.js';
import './datasets.css';

const react = () => globalThis.__SVELTIA_CMS_REACT__;

// The most problems of a file the page lists, the rest counted.
const MOST_PROBLEMS = 10;

// A problem in the editor's words: where, the row, the column and the file's line where it has one,
// and why.
const problemShown = (problem) => {
  const place = placeIn(interfaceLanguage(), problem);
  const reason = wordsShown(problem.reason);
  return place ? `${place}: ${reason}` : reason;
};

// A count in the editor's words: the text `one` or `other`, as the interface language's plural
// rules choose for `count`, each number among `values` grouped as the language groups its digits.
const counted = (count, one, other, values) => wordsShown({
  name: new Intl.PluralRules(languageTag()).select(count) === 'one' ? one : other,
  values: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { number: value }])),
});

// A header cell's label: its column's, with the language of a translated column's cell.
const cellLabel = ({ column, locale }, languages) => {
  const language = locale === null ? null : languages.find((one) => one.locale === locale);
  return language ? say('datasets.columnInLanguage', { column: column.label, language: languageName(language.tag, { alone: true }) }) : column.label;
};

// A control's id made of a name that may hold any character.
const idOf = (prefix, name) => `${prefix}-${name.replace(/[^a-zA-Z0-9_-]/g, '-')}`;

// A row's state in words, its moment in the browser's time zone.
const stateWords = (state, timeZone) => {
  if (state.status === 'draft') return say('datasets.stateDraft');
  if (state.status === 'scheduled') return say('datasets.stateScheduled', { moment: momentShown(state.date, timeZone) });
  return state.date && new Date(state.date) > new Date() ? say('datasets.statePublishedFrom', { moment: momentShown(state.date, timeZone) }) : say('datasets.statePublished');
};

// The state's controls of a form: its status, and the moment it goes out at, in the browser's
// zone, which the note under it names with the hint, each tied to the control.
function StateFields({ prefix, status, date, onStatus, onDate, zone, legend }) {
  const { createElement: h } = react();
  return h('fieldset', { className: 'konzilo-datasets-state' },
    h('legend', null, legend),
    h('label', { htmlFor: `${prefix}-status` }, say('datasets.status')),
    h('select', { id: `${prefix}-status`, value: status, onChange: (event) => onStatus(event.target.value) },
      h('option', { value: 'draft' }, say('datasets.stateDraft')),
      h('option', { value: 'published' }, say('datasets.statePublished')),
      h('option', { value: 'scheduled' }, say('datasets.stateScheduledChoice'))),
    h('label', { htmlFor: `${prefix}-date` }, say('datasets.date')),
    h('input', { id: `${prefix}-date`, type: 'datetime-local', step: 1, value: date, 'aria-describedby': `${prefix}-date-zone ${prefix}-date-hint`, onChange: (event) => onDate(event.target.value) }),
    h('p', { id: `${prefix}-date-zone`, className: 'konzilo-datasets-note' }, zone),
    h('p', { id: `${prefix}-date-hint`, className: 'konzilo-datasets-note' }, say('datasets.dateHint')));
}

// A row's form: a control for each cell of the dataset's header, by its column's type, and the
// row's state; a moment's control with the zone it is taken in named under it. The first control
// takes the focus as the form opens.
function RowForm({ dataset, languages, zone, initial, adding, busy, onSave, onCancel }) {
  const { createElement: h, useState } = react();
  const [form, setForm] = useState(initial);
  const setCell = (cell) => (event) => setForm({ ...form, cells: { ...form.cells, [cell]: event.target.value } });
  const id = (cell) => idOf('konzilo-datasets-cell', cell);
  const control = (header, first) => {
    const { cell, column } = header;
    const common = { id: id(cell), value: form.cells[cell] ?? '', onChange: setCell(cell), required: column.required, autoFocus: first };
    if (column.type === 'boolean') {
      return h('select', common,
        column.required ? null : h('option', { value: '' }, say('datasets.empty')),
        h('option', { value: 'true' }, say('datasets.yes')),
        h('option', { value: 'false' }, say('datasets.no')));
    }
    if (column.type === 'date') return h('input', { ...common, type: 'date' });
    if (column.type === 'moment') return h('input', { ...common, type: 'datetime-local', step: 1, 'aria-describedby': `${id(cell)}-zone` });
    if (column.type === 'number') return h('input', { ...common, type: 'text', inputMode: 'decimal', spellCheck: false, autoComplete: 'off' });
    if (column.type === 'integer') return h('input', { ...common, type: 'text', inputMode: 'numeric', spellCheck: false, autoComplete: 'off' });
    return h('input', { ...common, type: 'text', autoComplete: 'off' });
  };
  return h('form', {
    className: 'konzilo-datasets-form',
    'aria-label': adding ? say('datasets.adding') : say('datasets.changing'),
    onSubmit: (event) => {
      event.preventDefault();
      onSave(form);
    },
  },
  ...headerOf(dataset, languages).map((header, index) => h('div', { key: header.cell, className: 'konzilo-datasets-cell' },
    h('label', { htmlFor: id(header.cell) }, cellLabel(header, languages), header.column.required ? ` ${say('datasets.required')}` : ''),
    control(header, index === 0),
    header.column.type === 'moment' ? h('p', { id: `${id(header.cell)}-zone`, className: 'konzilo-datasets-note' }, zone) : null)),
  h(StateFields, {
    prefix: 'konzilo-datasets-row',
    legend: say('datasets.state'),
    status: form.status,
    date: form.date,
    zone,
    onStatus: (status) => setForm({ ...form, status }),
    onDate: (date) => setForm({ ...form, date }),
  }),
  h('div', { className: 'konzilo-datasets-ways' },
    h('button', { type: 'submit', className: 'konzilo-datasets-button', disabled: busy }, say('datasets.saveRow')),
    h('button', { type: 'button', className: 'konzilo-datasets-button', onClick: onCancel }, say('datasets.cancel'))));
}

// Taking in a CSV file: whether it replaces the rows or adds to them by key, the state of the rows
// it gives none, and the file, read and checked here, what it would do shown before `onTake`
// saves it. `rows`: the dataset's now, or null where its file cannot be read, which a file may
// only replace.
function CsvTake({ dataset, languages, zone, rows, free, busy, onTake, onTold }) {
  const { createElement: h, useState } = react();
  const [mode, setMode] = useState(rows === null ? 'replace' : 'add');
  const [status, setStatus] = useState('draft');
  const [date, setDate] = useState('');
  const [taken, setTaken] = useState(null);
  const chosen = async (event) => {
    const [given] = event.target.files ?? [];
    event.target.value = '';
    if (!given) return;
    const moment = takenMoment(date);
    const made = importOf(new Uint8Array(await given.arrayBuffer()), rows ?? [], dataset, languages, { mode: rows === null ? 'replace' : mode, state: { status, date: moment === '' ? null : moment } });
    if (made.refusal) {
      setTaken(null);
      onTold(say('datasets.csvRefused', { name: given.name, reason: wordsShown(made.refusal) }), true);
      return;
    }
    if (made.problems) {
      setTaken(null);
      onTold(say('datasets.csvProblems', { name: given.name }), true, made.problems);
      return;
    }
    onTold('', false);
    setTaken({ name: given.name, mode: rows === null ? 'replace' : mode, ...made });
  };
  const choice = (value, words) => h('label', { className: 'konzilo-datasets-choice' },
    h('input', { type: 'radio', name: 'konzilo-datasets-mode', value, checked: mode === value, disabled: rows === null && value === 'add', onChange: () => setMode(value) }), ` ${words}`);
  return h('section', { className: 'konzilo-datasets-csv', 'aria-labelledby': 'konzilo-datasets-csv' },
    h('h3', { id: 'konzilo-datasets-csv' }, say('datasets.csv')),
    h('p', { className: 'konzilo-datasets-note' }, say('datasets.csvHint')),
    h('fieldset', null, h('legend', null, say('datasets.csvMode')), choice('replace', say('datasets.csvReplace')), choice('add', say('datasets.csvAdd'))),
    h(StateFields, { prefix: 'konzilo-datasets-csv', legend: say('datasets.csvState'), status, date, zone, onStatus: setStatus, onDate: setDate }),
    h('div', { className: 'konzilo-datasets-ways' },
      h('label', { htmlFor: 'konzilo-datasets-file' }, say('datasets.csvFile')),
      h('input', { id: 'konzilo-datasets-file', type: 'file', accept: '.csv,text/csv', disabled: !free, onChange: chosen })),
    taken === null ? null : h('div', { className: 'konzilo-datasets-preview', role: 'group', 'aria-label': say('datasets.csvPreview', { name: taken.name }) },
      h('p', { role: 'status' }, taken.mode === 'replace'
        ? counted(taken.counts.taken, 'datasets.csvWouldReplace.one', 'datasets.csvWouldReplace.other', { taken: taken.counts.taken, removed: taken.counts.removed })
        : counted(taken.counts.taken, 'datasets.csvWouldAdd.one', 'datasets.csvWouldAdd.other', { taken: taken.counts.taken, added: taken.counts.added, replaced: taken.counts.replaced }),
      taken.counts.restated > 0 ? ` ${counted(taken.counts.restated, 'datasets.csvRestated.one', 'datasets.csvRestated.other', { count: taken.counts.restated })}` : null),
      h('div', { className: 'konzilo-datasets-ways' },
        h('button', { type: 'button', className: 'konzilo-datasets-button', disabled: !free || busy, onClick: async () => { if (await onTake(taken)) setTaken(null); } }, say('datasets.csvSave')),
        h('button', { type: 'button', className: 'konzilo-datasets-button', disabled: busy, onClick: () => setTaken(null) }, say('datasets.cancel')))));
}

// One dataset, opened.
function DatasetView({ dataset, languages, siteTimeZone, source, credential, lock, steps }) {
  const { createElement: h, useEffect, useMemo, useRef, useState } = react();
  const timeZone = browserTimeZone();
  const zone = zoneNote(siteTimeZone, timeZone);
  const [tried, setTried] = useState(0);
  // The dataset's source file: undefined until read, null where it cannot be, else as
  // readDatasetFile() gives it.
  const [file, setFile] = useState(undefined);
  const [sought, setSought] = useState('');
  const [page, setPage] = useState(0);
  // The form open: { was, initial }, `was` the key of the row it changes, null for a new one.
  const [editing, setEditing] = useState(null);
  // The key of the row whose removal waits for a yes.
  const [removing, setRemoving] = useState(null);
  const [told, setTold] = useState(null);
  const [busy, setBusy] = useState(false);
  // What opened the form or the removal's question, by its `data-opens`, which the focus goes back
  // to once it is closed and the page is free again: the same button, or *Add a row…* where it is
  // gone, as a row removed or given another key.
  const opener = useRef(null);
  const section = useRef(null);
  const opening = (event) => {
    opener.current = event.currentTarget.dataset.opens;
  };
  useEffect(() => {
    if (editing !== null || removing !== null || busy || opener.current === null) return;
    const opens = opener.current;
    opener.current = null;
    const back = [opens, 'add'].map((one) => section.current?.querySelector(`[data-opens="${CSS.escape(one)}"]`)).find((one) => one && !one.disabled);
    back?.focus();
  }, [editing, removing, busy]);
  const read = () => readDatasetFile({ ...source, credential, dataset, languages });
  useEffect(() => {
    let gone = false;
    setFile(undefined);
    read().then((given) => !gone && setFile(given), (error) => {
      console.warn(`The dataset ${dataset.name} could not be read: ${error.message}`);
      if (!gone) setFile(null);
    });
    return () => {
      gone = true;
    };
  }, [dataset.name, tried]);

  const header = headerOf(dataset, languages);
  const rows = file?.rows ?? [];
  const found = useMemo(() => rowsFound(rows, sought, dataset, languages, timeZone), [file, sought]);
  const shown = pageOf(found, page);
  const readOnly = dataset.source !== null;
  const unreadable = (file?.problems ?? []).length > 0;

  // Rows saved by one commit with `message`, the file read again, and the page told `done`. Gives
  // whether they were saved.
  const save = async (next, message, done) => {
    setBusy(true);
    setTold({ words: say('datasets.saving'), alert: false });
    try {
      const refusal = await lock?.purgeRefusal();
      const answer = refusal ? { refusal } : await saveDataset({ ...source, credential, dataset, languages, sha: file.sha, rows: next, message, latestSave: (path) => latestSaveOf({ path, credential }), forward: (path, text) => datasetBroughtForward({ path, text, own: steps, credential, ask: (...args) => globalThis.fetch(...args), code: codeStepOf((...args) => globalThis.fetch(...args)), source: sourceStepOf(sourceReader({ ...source, credential })) }) });
      // What was typed stays in its form, and the dataset is as the page read it.
      if (answer.past) {
        setTold({ words: say('datasets.notSaved', { reason: wordsShown(answer.past) }), alert: true });
        return false;
      }
      if (answer.refusal) {
        setTold({ words: wordsShown(answer.refusal), alert: true });
        setFile(await read());
        return false;
      }
      setFile(await read());
      setEditing(null);
      setRemoving(null);
      setTold({ words: done, alert: false });
      return true;
    } catch (error) {
      console.warn(`The dataset ${dataset.name} could not be saved: ${error.message}`);
      setTold({ words: say('datasets.failed'), alert: true });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const saveForm = (was) => (form) => {
    const made = rowsWithForm(rows, { form, was }, dataset, languages, timeZone);
    if (made.problem) {
      setTold({ words: say('datasets.rowRefused', { reason: problemShown(made.problem) }), alert: true });
      return;
    }
    const key = rowShown(made.row, dataset);
    save(made.rows, was === null ? `Add the row ${key} to the dataset ${dataset.name}` : `Change the row ${key} in the dataset ${dataset.name}`, say(was === null ? 'datasets.added' : 'datasets.changed', { row: key }));
  };
  const remove = (row) => {
    const key = rowShown(row, dataset);
    save(rowsWithout(rows, rowKey(dataset, row.values), dataset), `Remove the row ${key} from the dataset ${dataset.name}`, say('datasets.removed', { row: key }));
  };
  const take = (taken) => save(taken.rows, taken.mode === 'replace'
    ? `Replace the rows of the dataset ${dataset.name} from CSV: ${taken.counts.taken} rows`
    : `Add rows to the dataset ${dataset.name} from CSV: ${taken.counts.added} added, ${taken.counts.replaced} replaced`,
  taken.mode === 'replace'
    ? counted(taken.counts.taken, 'datasets.csvReplaced.one', 'datasets.csvReplaced.other', { taken: taken.counts.taken })
    : counted(taken.counts.added, 'datasets.csvAdded.one', 'datasets.csvAdded.other', { added: taken.counts.added, replaced: taken.counts.replaced }));

  const heading = h('h2', null, dataset.label);
  if (file === undefined) return h('section', { className: 'konzilo-datasets-one' }, heading, h('p', { className: 'konzilo-datasets-note', role: 'status' }, say('datasets.loading')));
  if (file === null) {
    return h('section', { className: 'konzilo-datasets-one' }, heading,
      h('p', { className: 'konzilo-datasets-note', role: 'alert' }, say('datasets.unknown')),
      h('button', { type: 'button', className: 'konzilo-datasets-button', onClick: () => setTried(tried + 1) }, say('datasets.retry')));
  }
  const free = !readOnly && !busy && editing === null;
  const first = shown.page * AT_ONCE;
  const problemsList = (problems) => h('ul', { className: 'konzilo-datasets-problems' },
    ...problems.slice(0, MOST_PROBLEMS).map((problem, index) => h('li', { key: index }, problemShown(problem))),
    problems.length > MOST_PROBLEMS ? h('li', { key: 'more' }, counted(problems.length - MOST_PROBLEMS, 'datasets.moreProblems.one', 'datasets.moreProblems.other', { count: problems.length - MOST_PROBLEMS })) : null);
  // Whether the table shows a moment, a `moment` column's or a row's own, whose zone its note names.
  const timed = !readOnly || header.some(({ column }) => column.type === 'moment');
  return h('section', { ref: section, className: 'konzilo-datasets-one', 'data-dataset': dataset.name },
    heading,
    readOnly ? h('p', { className: 'konzilo-datasets-note' }, say('datasets.readOnly', { source: dataset.source.label })) : null,
    unreadable ? h('div', { className: 'konzilo-datasets-warning', role: 'alert' }, h('p', null, say('datasets.unreadable')), problemsList(file.problems)) : null,
    file.past ? h('div', { className: 'konzilo-datasets-warning', role: 'alert' }, h('p', null, `${say('datasets.tooLarge', { reason: wordsShown(file.past) })}${readOnly ? '' : ` ${say('datasets.tooLargeHint')}`}`)) : null,
    h('div', { className: 'konzilo-datasets-told', role: told?.alert ? 'alert' : 'status' }, told?.words ? h('p', null, told.words) : null, told?.problems ? problemsList(told.problems) : null),
    readOnly || unreadable ? null : h('div', { className: 'konzilo-datasets-ways' },
      h('button', { type: 'button', className: 'konzilo-datasets-button', 'data-opens': 'add', disabled: !free, onClick: (event) => { opening(event); setEditing({ was: null, initial: formOf(null, dataset, languages, timeZone) }); } }, say('datasets.add'))),
    editing === null ? null : h(RowForm, { key: editing.was ?? 'new', dataset, languages, zone, initial: editing.initial, adding: editing.was === null, busy, onSave: saveForm(editing.was), onCancel: () => setEditing(null) }),
    readOnly ? null : h(CsvTake, {
      dataset,
      languages,
      zone,
      rows: unreadable ? null : rows,
      free: !busy && editing === null,
      busy,
      onTake: take,
      onTold: (words, alert, problems = null) => setTold({ words, alert, problems }),
    }),
    unreadable ? null : h('div', { className: 'konzilo-datasets-ways' },
      h('label', { htmlFor: 'konzilo-datasets-search' }, say('datasets.search')),
      h('input', { id: 'konzilo-datasets-search', type: 'search', value: sought, spellCheck: false, autoComplete: 'off', onChange: (event) => { setSought(event.target.value); setPage(0); } })),
    unreadable ? null : found.length === 0
      ? h('p', { className: 'konzilo-datasets-note', role: 'status' }, sought.trim() === '' ? say('datasets.none') : say('datasets.noneFound', { sought: sought.trim() }))
      : h('p', { className: 'konzilo-datasets-note' }, counted(found.length, 'datasets.shown.one', 'datasets.shown.other', { from: first + 1, to: first + shown.rows.length, count: found.length })),
    unreadable || found.length === 0 ? null : h('div', { className: 'konzilo-datasets-scroll' }, h('table', { className: 'konzilo-datasets-table' },
      h('caption', null, say('datasets.list', { dataset: dataset.label })),
      h('thead', null, h('tr', null,
        ...header.map((one) => h('th', { key: one.cell, scope: 'col', className: ['number', 'integer'].includes(one.column.type) ? 'konzilo-datasets-figure' : undefined }, cellLabel(one, languages))),
        readOnly ? null : h('th', { key: '_state', scope: 'col' }, say('datasets.state')),
        readOnly ? null : h('th', { key: '_ways', scope: 'col' }, say('datasets.columnActions')))),
      h('tbody', null, shown.rows.map((row) => {
        const key = rowKey(dataset, row.values);
        const named = rowShown(row, dataset);
        const cells = shownCells(row, dataset, languages, timeZone);
        return h('tr', { key, 'data-row': named },
          ...header.map((one, index) => {
            const figure = ['number', 'integer'].includes(one.column.type);
            const words = one.column.type === 'boolean' && cells[index] !== '' ? say(cells[index] === 'true' ? 'datasets.yes' : 'datasets.no') : cells[index];
            return h(dataset.key[0] === one.column.name ? 'th' : 'td', { key: one.cell, ...(dataset.key[0] === one.column.name ? { scope: 'row' } : {}), className: figure ? 'konzilo-datasets-figure' : undefined }, words);
          }),
          readOnly ? null : h('td', { key: '_state' }, stateWords(row.state, timeZone)),
          readOnly ? null : h('td', { key: '_ways' }, removing === key
            ? h('div', { className: 'konzilo-datasets-ways', role: 'group', 'aria-labelledby': 'konzilo-datasets-remove-ask' },
              h('span', { id: 'konzilo-datasets-remove-ask' }, say('datasets.removeAsk', { row: named })),
              h('button', { type: 'button', className: 'konzilo-datasets-button', disabled: busy, onClick: () => remove(row) }, say('datasets.removeYes')),
              h('button', { type: 'button', className: 'konzilo-datasets-button', disabled: busy, autoFocus: true, onClick: () => setRemoving(null) }, say('datasets.removeNo')))
            : h('div', { className: 'konzilo-datasets-ways' },
              h('button', { type: 'button', className: 'konzilo-datasets-button', 'data-opens': `change ${key}`, disabled: !free, 'aria-label': say('datasets.changeOne', { row: named }), onClick: (event) => { opening(event); setTold(null); setEditing({ was: key, initial: formOf(row, dataset, languages, timeZone) }); } }, say('datasets.change')),
              h('button', { type: 'button', className: 'konzilo-datasets-button', 'data-opens': `remove ${key}`, disabled: !free, 'aria-label': say('datasets.removeOne', { row: named }), onClick: (event) => { opening(event); setRemoving(key); } }, say('datasets.remove')))));
      })))),
    unreadable || found.length === 0 || !timed ? null : h('p', { className: 'konzilo-datasets-note' }, zoneNote(siteTimeZone, timeZone, { alike: 'datasets.tableZone', other: 'datasets.tableZoneNotSite' })),
    shown.pages > 1
      ? h('div', { className: 'konzilo-datasets-ways' },
        h('button', { type: 'button', className: 'konzilo-datasets-button', disabled: shown.page === 0, onClick: () => setPage(shown.page - 1) }, say('datasets.previous')),
        h('button', { type: 'button', className: 'konzilo-datasets-button', disabled: shown.page === shown.pages - 1, onClick: () => setPage(shown.page + 1) }, say('datasets.next')))
      : null);
}

/**
 * The page. `config`: Sveltia's configuration, which names the source. `datasets`: { languages,
 * declared }, as the editor's configuration hands them (config.js). `timeZone`: the site's, which
 * the page names beside the browser's where they differ, every moment being shown and taken in the
 * browser's. `lock`:
 * what registerLock() gives, which refuses a save while an Admin's purge waits or runs (ADR 0078).
 * `steps`: the last migration step of the editor's own code, as its configuration names it (ADR
 * 0091).
 */
export function datasetsPage({ config, datasets, timeZone = 'UTC', credential = signedInCredential, lock = null, steps = 0 }) {
  const source = sourceIn(config);
  return function KonziloDatasetsPage() {
    const { createElement: h, useState } = react();
    const [open, setOpen] = useState(null);
    const opened = datasets.declared.find((one) => one.name === open) ?? null;
    return h('div', { className: 'konzilo-datasets' },
      h('p', { className: 'konzilo-datasets-note' }, say('datasets.intro')),
      h('nav', { 'aria-label': say('datasets.page') },
        h('ul', { className: 'konzilo-datasets-list' }, datasets.declared.map((dataset) => h('li', { key: dataset.name },
          h('button', { type: 'button', className: 'konzilo-datasets-button', 'aria-current': open === dataset.name ? 'true' : undefined, onClick: () => setOpen(dataset.name) }, dataset.label),
          dataset.source === null ? null : h('span', { className: 'konzilo-datasets-note' }, ` ${say('datasets.bySource', { source: dataset.source.label })}`))))),
      opened === null ? null : h(DatasetView, { key: opened.name, dataset: opened, languages: datasets.languages, siteTimeZone: timeZone, source, credential, lock, steps }));
  };
}
