// The *Redirects* page (ADR 0036): every rule the site answers with, in the order it answers an
// address (ADR 0034), each with where it comes from, what it answers and where it leads, and one
// that something higher holds first marked; a few hundred rows at a time, found by source and
// target. An Admin adds, changes and removes the site's own rules in a row's form, and reorders its
// patterns by dragging them or by their buttons, which the keyboard reaches; each change is one
// commit of the source's redirects.json, checked first as the intake checks it, and a rule it would
// refuse is not saved, the reason given. An automatic old address is changed into a rule of the
// site's at its address, or removed, by an entry of the file's `released`. A post's other addresses
// and the rules that lead to a post lead to the post's form, where they are edited. The site's
// rules are imported from CSV, each row's verdict shown before anything changes, and exported to
// CSV that imports back unchanged. An Admin's alone, as the service says. It is React, since that
// is what Sveltia takes.

import { useAnswer } from '../admin-page.js';
import { signedInCredential } from '../credential.js';
import { say } from '../interface-language.js';
import { wordsShown } from '../refusals.js';
import { sourceOf as sourceIn } from '../source.js';
import { offeredSeparator, saveInBrowser } from '../submissions/client.js';
import { readHolders, readSiteRules, saveChange } from './client.js';
import { csvOf, importOf, readCsv } from './csv.js';
import { AT_ONCE, changedOld, pageOf, ruleOf, rowsFound, rowsOf, sourceOf, withPatternOrder } from './rules.js';
import './redirects.css';

const react = () => globalThis.__SVELTIA_CMS_REACT__;

// The answers a rule may give, and what each says.
const ANSWERS = [
  [301, 'redirects.answer301'],
  [302, 'redirects.answer302'],
  [307, 'redirects.answer307'],
  [308, 'redirects.answer308'],
  [404, 'redirects.answer404'],
  [410, 'redirects.answer410'],
];
const answerWords = (answer) => (answer === 'show' ? say('redirects.answerShow') : say(ANSWERS.find(([status]) => status === answer)?.[1] ?? 'redirects.answerOther', { status: String(answer) }));
const REDIRECTS = [301, 302, 307, 308];

const KINDS = { other: 'redirects.kindOther', site: 'redirects.kindSite', old: 'redirects.kindOld', pattern: 'redirects.kindPattern' };

// Where a post's or a term's form is in Sveltia.
const formOf = (one) => `#/collections/${encodeURIComponent(one.collection)}/entries/${encodeURIComponent(one.id)}`;

// What a row's form holds for a rule of the file, or for a new one.
const formFor = (rule) => {
  if (!rule) return { kind: 'exact', source: '', status: '301', target: 'address', post: '', term: '', to: '' };
  const pattern = typeof rule.pattern === 'string' || String(rule.from ?? '').startsWith('^');
  const target = rule.post ? 'post' : rule.term ? 'term' : 'address';
  return { kind: pattern ? 'pattern' : 'exact', source: String(sourceOf(rule) ?? ''), status: String(rule.status ?? 301), target, post: rule.post ? String(rule.post) : '', term: rule.term ? String(rule.term) : '', to: typeof rule.to === 'string' ? rule.to : '' };
};

// A row's form: an exact source or a pattern, an answer, and for a redirect a target, a post or a
// term chosen by title, or an address.
function RuleForm({ initial, held, busy, onSave, onCancel }) {
  const { createElement: h, useState } = react();
  const [form, setForm] = useState(initial);
  const set = (name) => (event) => setForm({ ...form, [name]: event.target.value });
  const id = (name) => `konzilo-redirects-${name}`;
  const redirect = REDIRECTS.includes(Number(form.status));
  const target = form.kind === 'pattern' ? 'address' : form.target;
  const choice = (name, value, words) => h('label', { className: 'konzilo-redirects-choice' },
    h('input', { type: 'radio', name: id(name), value, checked: form[name] === value, onChange: set(name) }), ` ${words}`);
  const byTitle = (list) => [...list].sort((a, b) => a.title.localeCompare(b.title));
  return h('form', {
    className: 'konzilo-redirects-form',
    'aria-label': say(initial.source ? 'redirects.changing' : 'redirects.adding'),
    onSubmit: (event) => {
      event.preventDefault();
      onSave({ ...form, target });
    },
  },
  h('fieldset', null, h('legend', null, say('redirects.sourceKind')),
    choice('kind', 'exact', say('redirects.exact')),
    choice('kind', 'pattern', say('redirects.pattern'))),
  h('label', { htmlFor: id('source') }, say('redirects.source')),
  h('input', { id: id('source'), type: 'text', value: form.source, autoFocus: true, spellCheck: false, autoComplete: 'off', 'aria-describedby': `${id('source')}-hint`, onChange: set('source') }),
  h('p', { id: `${id('source')}-hint`, className: 'konzilo-redirects-note' }, say(form.kind === 'pattern' ? 'redirects.patternHint' : 'redirects.sourceHint')),
  h('label', { htmlFor: id('status') }, say('redirects.answer')),
  h('select', { id: id('status'), value: form.status, onChange: set('status') }, ANSWERS.map(([status, words]) => h('option', { key: status, value: String(status) }, say(words)))),
  ...(redirect
    ? [
        form.kind === 'pattern' ? null : h('fieldset', null, h('legend', null, say('redirects.targetKind')),
          choice('target', 'post', say('redirects.targetPost')),
          choice('target', 'term', say('redirects.targetTerm')),
          choice('target', 'address', say('redirects.targetAddress'))),
        target === 'post'
          ? [h('label', { htmlFor: id('post'), key: 'l' }, say('redirects.post')),
              h('select', { id: id('post'), key: 's', value: form.post, onChange: set('post') }, h('option', { value: '' }, say('redirects.choose')), byTitle(held.posts).map((post) => h('option', { key: post.id, value: post.id }, post.title)))]
          : null,
        target === 'term'
          ? [h('label', { htmlFor: id('term'), key: 'l' }, say('redirects.term')),
              h('select', { id: id('term'), key: 's', value: form.term, onChange: set('term') }, h('option', { value: '' }, say('redirects.choose')), byTitle(held.terms).map((term) => h('option', { key: term.id, value: term.id }, term.title)))]
          : null,
        target === 'address'
          ? [h('label', { htmlFor: id('to'), key: 'l' }, say('redirects.to')),
              h('input', { id: id('to'), key: 'i', type: 'text', value: form.to, spellCheck: false, autoComplete: 'off', 'aria-describedby': `${id('to')}-hint`, onChange: set('to') }),
              h('p', { id: `${id('to')}-hint`, key: 'p', className: 'konzilo-redirects-note' }, say(form.kind === 'pattern' ? 'redirects.patternTargetHint' : 'redirects.toHint'))]
          : null,
      ]
    : []),
  h('div', { className: 'konzilo-redirects-ways' },
    h('button', { type: 'submit', className: 'konzilo-redirects-button', disabled: busy }, say('redirects.save')),
    h('button', { type: 'button', className: 'konzilo-redirects-button', onClick: onCancel }, say('redirects.cancel'))));
}

// What a row says of where it leads.
function targetCell(h, target) {
  if (target === null) return h('span', { className: 'konzilo-redirects-note' }, say('redirects.noTarget'));
  if (target.post) return h('span', null, say('redirects.leadsToTitle', { title: target.post.title }), target.post.address ? [' ', h('code', { key: 'a' }, target.post.address)] : null);
  if (target.term) return h('span', null, say('redirects.leadsToTitle', { title: target.term.title }), target.term.address ? [' ', h('code', { key: 'a' }, target.term.address)] : null);
  return h('code', null, target.to);
}

// What a row says of whether it answers.
function notesOf(h, row) {
  const notes = [];
  if (row.problem) notes.push(say('redirects.refused', { reason: wordsShown(row.problem) }));
  const by = row.shadowedBy;
  if (by?.post) notes.push(say('redirects.shadowedPost', { title: by.post.title }));
  else if (by?.term) notes.push(say('redirects.shadowedTerm', { title: by.term.title }));
  else if (by?.kind === 'other') notes.push(say('redirects.shadowedOther', { title: by.target.post.title }));
  else if (by) notes.push(say('redirects.shadowedSite', { source: by.source }));
  if (row.waiting) notes.push(say('redirects.waiting'));
  return notes.map((words) => h('p', { key: words, className: row.problem || by ? 'konzilo-redirects-warning' : 'konzilo-redirects-note' }, words));
}

// What a row of an import would do, in words.
const VERDICTS = { added: 'redirects.verdictAdded', unchanged: 'redirects.verdictUnchanged', replaces: 'redirects.verdictReplaces' };
const verdictWords = ({ verdict, reason }) => (verdict === 'refused' ? say('redirects.verdictRefused', { reason: wordsShown(reason) }) : say(VERDICTS[verdict]));

// Today as `YYYY-MM-DD` where the browser is, which an export's name holds.
const today = () => {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
};

// The site's rules to and from CSV (ADR 0036): an export by the separator chosen, and an import,
// read and checked here, its rows' verdicts shown, *Replace* ticked or not, before `onImport`
// saves it. `rules`: the site's, as the file holds them. `held`: what the service lists. `free`:
// whether the rules may be changed now. `onTold(words, alert)`: what the page says.
function CsvTransfer({ rules, held, free, busy, csv, setCsv, onImport, onTold }) {
  const { createElement: h, useMemo, useState } = react();
  const [separator, setSeparator] = useState(offeredSeparator);
  const [replace, setReplace] = useState(false);
  const [page, setPage] = useState(0);
  const plan = useMemo(() => (csv ? importOf(csv.rows, { rules, ...held }, { replace }) : null), [csv, rules, held, replace]);
  const choice = (value, words) => h('label', { className: 'konzilo-redirects-choice' },
    h('input', { type: 'radio', name: 'konzilo-redirects-separator', value, checked: separator === value, onChange: () => setSeparator(value) }), ` ${words}`);
  const chosen = async (event) => {
    const [given] = event.target.files ?? [];
    event.target.value = '';
    if (!given) return;
    const read = readCsv(new Uint8Array(await given.arrayBuffer()));
    if (read.refusal) {
      setCsv(null);
      onTold(say('redirects.csvRefused', { name: given.name, reason: wordsShown(read.refusal) }), true);
      return;
    }
    setPage(0);
    setCsv({ name: given.name, rows: read.rows });
    onTold('', false);
  };
  const exported = () => saveInBrowser(new Blob([csvOf(rules, held, separator)], { type: 'text/csv;charset=utf-8' }), `redirects-${today()}.csv`);

  const counts = { added: 0, unchanged: 0, replaces: 0, refused: 0 };
  for (const { verdict } of plan?.rows ?? []) counts[verdict] += 1;
  const shown = plan ? pageOf(plan.rows, page) : null;
  const first = shown ? shown.page * AT_ONCE : 0;
  return h('section', { className: 'konzilo-redirects-csv', 'aria-labelledby': 'konzilo-redirects-csv' },
    h('h2', { id: 'konzilo-redirects-csv' }, say('redirects.csv')),
    h('p', { className: 'konzilo-redirects-note' }, say('redirects.csvHint')),
    h('div', { className: 'konzilo-redirects-ways' },
      h('fieldset', null, h('legend', null, say('redirects.separator')), choice('comma', say('redirects.comma')), choice('semicolon', say('redirects.semicolon'))),
      h('button', { type: 'button', className: 'konzilo-redirects-button', onClick: exported }, say('redirects.export'))),
    h('div', { className: 'konzilo-redirects-ways' },
      h('label', { htmlFor: 'konzilo-redirects-import' }, say('redirects.import')),
      h('input', { id: 'konzilo-redirects-import', type: 'file', accept: '.csv,text/csv', disabled: !free, onChange: chosen })),
    plan === null ? null : h('div', { className: 'konzilo-redirects-preview', role: 'group', 'aria-label': say('redirects.preview', { name: csv.name }) },
      h('p', { role: 'status' }, say('redirects.counts', { added: String(counts.added), unchanged: String(counts.unchanged), replaces: String(counts.replaces), refused: String(counts.refused) })),
      plan.refusal ? h('p', { className: 'konzilo-redirects-warning', role: 'alert' }, say('redirects.importRefused', { reason: wordsShown(plan.refusal) })) : null,
      h('label', { className: 'konzilo-redirects-choice' },
        h('input', { type: 'checkbox', checked: replace, onChange: (event) => setReplace(event.target.checked) }), ` ${say('redirects.replace')}`),
      h('div', { className: 'konzilo-redirects-ways' },
        h('button', { type: 'button', className: 'konzilo-redirects-button', disabled: !free || busy || plan.rules === null, onClick: () => onImport({ rows: csv.rows, replace, verdicts: plan.rows.map(({ verdict }) => verdict) }, counts) }, say('redirects.importSave')),
        h('button', { type: 'button', className: 'konzilo-redirects-button', disabled: busy, onClick: () => setCsv(null) }, say('redirects.cancel'))),
      plan.rules === null && !plan.refusal ? h('p', { className: 'konzilo-redirects-note' }, say('redirects.importNothing')) : null,
      plan.rows.length === 0 ? null : h('p', { className: 'konzilo-redirects-note' }, say('redirects.rowsShown', { from: String(first + 1), to: String(first + shown.rows.length), count: String(plan.rows.length) })),
      plan.rows.length === 0 ? null : h('table', { className: 'konzilo-redirects-table' },
        h('caption', null, say('redirects.previewList')),
        h('thead', null, h('tr', null,
          h('th', { scope: 'col' }, say('redirects.columnRow')),
          h('th', { scope: 'col' }, say('redirects.columnSource')),
          h('th', { scope: 'col' }, say('redirects.columnAnswer')),
          h('th', { scope: 'col' }, say('redirects.columnTarget')),
          h('th', { scope: 'col' }, say('redirects.columnVerdict')))),
        h('tbody', null, shown.rows.map((one) => h('tr', { key: one.row, 'data-row': one.row, 'data-verdict': one.verdict },
          h('th', { scope: 'row' }, String(one.row)),
          h('td', null, h('code', null, one.from)),
          h('td', null, one.status === '' ? '301' : one.status),
          h('td', null, one.to === '' ? null : h('code', null, one.to)),
          h('td', { className: one.verdict === 'refused' ? 'konzilo-redirects-warning' : undefined }, verdictWords(one)))))),
      shown.pages > 1
        ? h('div', { className: 'konzilo-redirects-ways' },
          h('button', { type: 'button', className: 'konzilo-redirects-button', disabled: shown.page === 0, onClick: () => setPage(shown.page - 1) }, say('redirects.previous')),
          h('button', { type: 'button', className: 'konzilo-redirects-button', disabled: shown.page === shown.pages - 1, onClick: () => setPage(shown.page + 1) }, say('redirects.next')))
        : null));
}

// `config`: Sveltia's configuration, which names the source the rules are saved to. `lock`: what
// registerLock() gives, which refuses a change while an Admin's purge waits or runs (ADR 0078).
export function redirectsPage({ config, credential = signedInCredential, lock = null } = {}) {
  const source = sourceIn(config);
  return function KonziloRedirectsPage() {
    const { createElement: h, useMemo, useState } = react();
    const [tried, setTried] = useState(0);
    // What the service lists, and the site's rules: undefined until told, null where they cannot
    // be told; read again at each *Try again*.
    const [held] = useAnswer(() => readHolders({ credential }), [tried]);
    const [file, setFile] = useAnswer(() => readSiteRules({ ...source, credential }).catch(() => null), [tried]);
    const [sought, setSought] = useState('');
    const [page, setPage] = useState(0);
    // The form open: { was, initial, old }, `was` the source of the rule it changes, or null for a
    // new one, and `old` the row of the automatic old address it changes, by its key; or null.
    const [editing, setEditing] = useState(null);
    // The patterns in an order not yet saved, by their sources, or null.
    const [order, setOrder] = useState(null);
    const [dragged, setDragged] = useState(null);
    const [told, setTold] = useState(null);
    const [busy, setBusy] = useState(false);
    // A CSV file read for an import, { name, rows }, until it is imported or put away.
    const [csv, setCsv] = useState(null);

    const rules = file?.rules ?? [];
    const shownRules = useMemo(() => (order ? withPatternOrder(rules, order).rules ?? rules : rules), [file, order]);
    const rows = useMemo(() => (held?.posts ? rowsOf({ rules: shownRules, released: file?.released ?? [], posts: held.posts, terms: held.terms }) : []), [held, shownRules]);
    const found = useMemo(() => rowsFound(rows, sought), [rows, sought]);
    const shown = pageOf(found, page);
    const patterns = rows.filter((row) => row.kind === 'pattern').map((row) => row.source);

    // A change saved, the rules read again, and the page told: `done`, the words, or what gives
    // them from what the save answered.
    const save = async (change, done) => {
      setBusy(true);
      setTold({ words: say('redirects.saving'), alert: false });
      try {
        const refusal = await lock?.purgeRefusal();
        const answer = refusal ? { refusal } : await saveChange({ ...source, credential, change, held });
        if (answer.refusal) {
          setTold({ words: wordsShown(answer.refusal), alert: true });
          if (change.imported) setFile(await readSiteRules({ ...source, credential }));
          return;
        }
        setFile(await readSiteRules({ ...source, credential }));
        setEditing(null);
        setOrder(null);
        if (change.imported) setCsv(null);
        setTold({ words: typeof done === 'function' ? done(answer) : done, alert: false });
      } catch (error) {
        console.warn(`The redirect rules could not be saved: ${error.message}`);
        setTold({ words: say('redirects.failed'), alert: true });
      } finally {
        setBusy(false);
      }
    };
    const saveForm = (was) => (form) => {
      const rule = ruleOf(form, held);
      save({ was, rule }, say('redirects.saved', { source: rule.pattern ?? rule.from }));
    };
    const move = (from, to) => {
      if (to < 0 || to >= patterns.length || from === to) return;
      const next = [...patterns];
      const [one] = next.splice(from, 1);
      next.splice(to, 0, one);
      setOrder(next);
    };

    const frame = (...children) => h('div', { className: 'konzilo-redirects' }, ...children);
    if (held === undefined || file === undefined) return frame(h('p', { className: 'konzilo-redirects-note', role: 'status' }, say('redirects.loading')));
    if (held?.adminOnly) return frame(h('p', { className: 'konzilo-redirects-note' }, say('redirects.adminOnly')));
    if (held === null || file === null) {
      return frame(
        h('p', { className: 'konzilo-redirects-note', role: 'alert' }, say('redirects.unknown')),
        h('button', { type: 'button', className: 'konzilo-redirects-button', onClick: () => setTried(tried + 1) }, say('redirects.retry')));
    }
    const editable = !file.unreadable && !busy;
    const transfer = h(CsvTransfer, {
      rules,
      held,
      free: editable && editing === null && order === null,
      busy,
      csv,
      setCsv,
      onTold: (words, alert) => setTold({ words, alert }),
      onImport: (imported, counts) => save({ imported }, say('redirects.imported', { added: String(counts.added), replaced: String(counts.replaces) })),
    });
    const formRow = (was, initial) => h(RuleForm, { initial, held, busy, onSave: saveForm(was), onCancel: () => setEditing(null) });
    const first = shown.page * AT_ONCE;

    return frame(
      h('p', { className: 'konzilo-redirects-note' }, say('redirects.intro')),
      file.unreadable ? h('p', { className: 'konzilo-redirects-warning', role: 'alert' }, say('redirects.unreadableList')) : null,
      h('p', { className: 'konzilo-redirects-told', role: told?.alert ? 'alert' : 'status' }, told?.words ?? ''),
      h('div', { className: 'konzilo-redirects-ways' },
        h('button', { type: 'button', className: 'konzilo-redirects-button', disabled: !editable || editing !== null || order !== null, onClick: () => setEditing({ was: null, initial: formFor(null) }) }, say('redirects.add')),
        h('label', { htmlFor: 'konzilo-redirects-search' }, say('redirects.search')),
        h('input', { id: 'konzilo-redirects-search', type: 'search', value: sought, spellCheck: false, autoComplete: 'off', onChange: (event) => { setSought(event.target.value); setPage(0); } })),
      editing?.was === null && !editing.old ? formRow(null, editing.initial) : null,
      file.unreadable ? null : transfer,
      order !== null
        ? h('div', { className: 'konzilo-redirects-ways', role: 'group', 'aria-label': say('redirects.orderChanged') },
          h('p', { className: 'konzilo-redirects-warning' }, say('redirects.orderChanged')),
          h('button', { type: 'button', className: 'konzilo-redirects-button', disabled: busy, onClick: () => save({ order }, say('redirects.orderSaved')) }, say('redirects.saveOrder')),
          h('button', { type: 'button', className: 'konzilo-redirects-button', disabled: busy, onClick: () => setOrder(null) }, say('redirects.undoOrder')))
        : null,
      found.length === 0
        ? h('p', { className: 'konzilo-redirects-note', role: 'status' }, sought.trim() === '' ? say('redirects.none') : say('redirects.noneFound', { sought: sought.trim() }))
        : h('p', { className: 'konzilo-redirects-note' }, say('redirects.shown', { from: String(first + 1), to: String(first + shown.rows.length), count: String(found.length) })),
      found.length === 0 ? null : h('table', { className: 'konzilo-redirects-table' },
        h('caption', null, say('redirects.list')),
        h('thead', null, h('tr', null,
          h('th', { scope: 'col' }, say('redirects.columnSource')),
          h('th', { scope: 'col' }, say('redirects.columnAnswer')),
          h('th', { scope: 'col' }, say('redirects.columnTarget')),
          h('th', { scope: 'col' }, say('redirects.columnFrom')),
          h('th', { scope: 'col' }, say('redirects.columnActions')))),
        h('tbody', null, shown.rows.map((row) => {
          const own = row.kind === 'site' || row.kind === 'pattern';
          const at = row.kind === 'pattern' ? patterns.indexOf(row.source) : -1;
          const leadsTo = row.target?.post?.collection ? row.target.post : row.target?.term?.collection ? row.target.term : null;
          const key = `${row.kind} ${row.source}`;
          const changing = own ? editing?.was === row.source : row.kind === 'old' && editing?.old === key;
          return h('tr', {
            key,
            'data-kind': row.kind,
            'data-source': row.source,
            className: [row.shadowedBy || row.problem ? 'konzilo-redirects-shadowed' : '', dragged === row.source ? 'konzilo-redirects-dragged' : ''].filter(Boolean).join(' ') || undefined,
            ...(at !== -1 && editable && !sought.trim()
              ? {
                  draggable: true,
                  onDragStart: (event) => {
                    event.dataTransfer?.setData('text/plain', row.source);
                    setDragged(row.source);
                  },
                  onDragOver: (event) => event.preventDefault(),
                  onDrop: (event) => {
                    event.preventDefault();
                    if (dragged !== null) move(patterns.indexOf(dragged), at);
                    setDragged(null);
                  },
                  onDragEnd: () => setDragged(null),
                }
              : {}),
          },
          h('th', { scope: 'row' }, h('code', null, row.source)),
          h('td', null, answerWords(row.answer)),
          h('td', null, targetCell(h, row.target)),
          h('td', null, say(KINDS[row.kind]), ...notesOf(h, row)),
          h('td', null, changing
            ? formRow(own ? row.source : null, own ? formFor(row.rule) : editing.initial)
            : h('div', { className: 'konzilo-redirects-ways' },
              ...(own
                ? [
                    h('button', { type: 'button', key: 'c', className: 'konzilo-redirects-button', disabled: !editable || editing !== null || order !== null, 'aria-label': say('redirects.changeOne', { source: row.source }), onClick: () => setEditing({ was: row.source, initial: formFor(row.rule) }) }, say('redirects.change')),
                    h('button', { type: 'button', key: 'r', className: 'konzilo-redirects-button', disabled: !editable || editing !== null || order !== null, 'aria-label': say('redirects.removeOne', { source: row.source }), onClick: () => save({ remove: row.source }, say('redirects.removed', { source: row.source })) }, say('redirects.remove')),
                  ]
                : []),
              ...(row.kind === 'old'
                ? [
                    h('button', { type: 'button', key: 'c', className: 'konzilo-redirects-button', disabled: !editable || editing !== null || order !== null, 'aria-label': say('redirects.changeOld', { source: row.source }), onClick: () => setEditing({ was: null, old: key, initial: formFor(changedOld(row)) }) }, say('redirects.change')),
                    row.target?.post
                      ? h('button', { type: 'button', key: 'r', className: 'konzilo-redirects-button', disabled: !editable || editing !== null || order !== null, 'aria-label': say('redirects.removeOld', { source: row.source }), onClick: () => save({ release: { post: row.target.post.id, address: row.source } }, (answer) => say(answer.again ? 'redirects.releaseAgain' : 'redirects.released', { source: row.source })) }, say('redirects.remove'))
                      : null,
                  ]
                : []),
              ...(at !== -1 && editable && !sought.trim()
                ? [
                    h('button', { type: 'button', key: 'u', className: 'konzilo-redirects-button', disabled: at === 0, 'aria-label': say('redirects.upOne', { source: row.source }), onClick: () => move(at, at - 1) }, say('redirects.up')),
                    h('button', { type: 'button', key: 'd', className: 'konzilo-redirects-button', disabled: at === patterns.length - 1, 'aria-label': say('redirects.downOne', { source: row.source }), onClick: () => move(at, at + 1) }, say('redirects.down')),
                  ]
                : []),
              ...(leadsTo ? [h('a', { key: 'o', className: 'konzilo-redirects-button', href: formOf(leadsTo) }, say(row.target.post ? 'redirects.openPost' : 'redirects.openTerm'))] : []))));
        }))),
      shown.pages > 1
        ? h('div', { className: 'konzilo-redirects-ways' },
          h('button', { type: 'button', className: 'konzilo-redirects-button', disabled: shown.page === 0, onClick: () => setPage(shown.page - 1) }, say('redirects.previous')),
          h('button', { type: 'button', className: 'konzilo-redirects-button', disabled: shown.page === shown.pages - 1, onClick: () => setPage(shown.page + 1) }, say('redirects.next')))
        : null);
  };
}
