// The editor's one list of the open form's refusals (ADR 0097): those of each body the form holds
// that stand on a block, which is what the count beside Save counts, what leads to each in turn,
// what a field marks its blocks by, and what the check at Save goes by. A body's refusals are
// those the live preview answered its draft with, a site's own reasons among them, and where no
// preview answers for it, the early check's alone, which runs no code of a site's (ADR 0060).
// While a newer draft waits for its answer the preview's last one stands, a moment behind, as the
// page is; at Save the answer to the body as it stands is waited for, within a short limit.
//
// One refusal of the list, whichever gave it, is shaped as the preview's answer to a draft has
// one, with the language of the body it stands in:
//
//   { locale, field: null, block: { path, name, label? }, line, attribute?, written?, acts?,
//     name?, values?, reason }
//
// `locale`: the body's language, by its tag, null on a site in one. `block.path`: the block it
// stands on, counted from 1 as the body check counts (format/body.js); `line`, and `written.line`,
// the line of the body as the form holds it, from 1. `name` and `values` tell it by the
// catalogues, and one in a site's own words has `reason` alone (cms/refusals.js, partsShown()).
// A key that does not apply is absent.
//
// Beside them it holds the blocks the page of a live preview marks for its answer, each
// { locale, path, count, before } (ADR 0032), which a field draws the same line round as the page
// does. Only a preview knows them: where none answers for a body, the list holds none for it.
//
// This module holds no rule data and no reader, so that whatever loads with the editor's first
// paint may import it: the early check is handed in.

import { british } from '../../refusals.js';
import { markOfPath } from '../preview/marked-blocks.js';

// How long a Save waits for the preview's answer to the draft as it stands: longer than a draft
// takes to be answered on a small site, and short enough that a preview that never answers
// holds a Save up no longer than the save itself takes.
export const SETTLES_WITHIN = 3000;

// A block's path is written in two ways, and each has its name. A refusal's `block.path`, an
// act's `path` and the `path` of a block the page marks count each step from 1, as the body check
// does (format/body.js): `2.1` is the first block in the second. The block's mark counts each
// step from 0, as the page marks its blocks and a field counts its own: `1.0` is the same block
// (preview/marked-blocks.js), and is the `key` of the block as it is written
// (structure/block-lines.js). An event that names a block names it by its mark, as `detail.path`:
// this one, and those a field tells the preview by (SHOW_EVENT and SELECTED_EVENT,
// preview/paths.js).
//
// What the count beside Save asks a field by, to show the block a refusal stands on, on the
// editor's window: a CustomEvent, which may be cancelled, whose `detail` is
// { refusal, locale, path, line }: the refusal as the list holds it, the language of its body,
// its block's mark (blockMark()), or null where it stands on no block of the page's, and the line
// of the body it is about. The field of that language that holds the body shows the block in the
// view it has open and calls `preventDefault()`, which tells the count that the block is shown.
export const LEAD_EVENT = 'konzilo-refusal-lead';

const PATH = /^\d+(?:\.\d+)*$/;

// The mark of the block a refusal stands on, by the refusal's path: `2.1` gives `1.0`. Null for
// what is no block of the page's, as a footnote's text is.
export const blockMark = (path) => (typeof path === 'string' && PATH.test(path) ? markOfPath(path) : null);

// What `found(steps)` gives for the block at a path, or for the nearest block above it that it
// gives anything for, as a table for its cell; null where it gives nothing all the way up.
// `steps`: the path's steps, the outermost first, handed on as they are.
export function nearestAbove(steps, found) {
  for (let depth = steps.length; depth > 0; depth -= 1) {
    const block = found(steps.slice(0, depth));
    if (block) return block;
  }
  return null;
}

// A refusal as the early check gives one (format/body.js), as the list holds one.
const ofCheck = ({ path, name, label, line, reason, attribute, written, acts }) => ({
  field: null,
  block: { path, name, ...(label === undefined ? {} : { label }) },
  line,
  ...(attribute === undefined ? {} : { attribute }),
  ...(written === undefined ? {} : { written }),
  ...(acts === undefined ? {} : { acts }),
  ...(reason !== null && typeof reason === 'object' ? { name: reason.name, values: reason.values ?? {} } : {}),
  reason: british(reason),
});

// Down the page: by the line each is about, and those of one line as they came.
const downThePage = (refusals) => refusals.map((refusal, at) => ({ refusal, at })).sort((one, other) => (one.refusal.line ?? Infinity) - (other.refusal.line ?? Infinity) || one.at - other.at).map(({ refusal }) => refusal);

export function refusalsList({ limit = SETTLES_WITHIN, later = (work, ms) => setTimeout(work, ms), cancel = (timer) => clearTimeout(timer) } = {}) {
  // The open form's bodies as they stand, in its order: { locale, body, early }, `early` the
  // early check's refusals of the body, or of the one before it until its own are known, and null
  // where none are.
  let held = [];
  // The previews open beside the form: { live, answer, hurry }, `answer` the last one,
  // { locale, body, refusals, marked }, or null.
  const previews = new Set();
  const watchers = new Set();
  // Who waits for a preview's answer, at Save.
  const waiting = new Set();
  const askers = new Set();
  let told = '[[],[]]';

  // The preview's last answer for a language, where one that still answers has given it.
  const answerFor = (locale) => [...previews].find((preview) => preview.live && preview.answer?.locale === locale)?.answer ?? null;
  const shown = ({ locale, early }) => downThePage(answerFor(locale)?.refusals ?? early ?? []).map((refusal) => ({ locale, ...refusal }));
  const refusals = () => held.flatMap(shown);
  const marked = () => held.flatMap(({ locale }) => (answerFor(locale)?.marked ?? []).map((block) => ({ locale, ...block })));

  const changed = () => {
    for (const settle of [...waiting]) settle();
    const now = JSON.stringify([refusals(), marked()]);
    if (now === told) return;
    told = now;
    for (const watcher of [...watchers]) watcher();
  };

  // The early check's refusals of a body, or null where the check could not run.
  const checked = async (check, body) => {
    try {
      return (await check(body))?.map(ofCheck) ?? null;
    } catch (error) {
      console.warn(`The early check could not run: ${error.message}`);
      return null;
    }
  };

  // The preview's answer to exactly this body of a language, once it has given it: its refusals,
  // or null where no preview answers for the language, or none has within the limit.
  const answerTo = (locale, body) => new Promise((resolve) => {
    let timer = null;
    let timedOut = false;
    const settle = () => {
      const exact = [...previews].find((preview) => preview.live && preview.answer?.locale === locale && preview.answer.body === body);
      // A preview that has answered nothing yet may be this language's.
      const may = [...previews].some((preview) => preview.live && (preview.answer === null || preview.answer.locale === locale));
      if (!exact && may && !timedOut) return false;
      waiting.delete(settle);
      cancel(timer);
      resolve(exact ? exact.answer.refusals : null);
      return true;
    };
    if (settle()) return;
    waiting.add(settle);
    timer = later(() => {
      timedOut = true;
      settle();
    }, limit);
    for (const preview of [...previews]) if (preview.live && (preview.answer === null || preview.answer.locale === locale)) preview.hurry?.();
  });

  return {
    // The open form's bodies as they stand, `bodies`, each { locale, body }, in the form's order,
    // with the early check of one, `check(body)`, which gives its refusals as the body check does,
    // or null where it could not run; or null, where no form with a body is open. Told again
    // whenever a body may have changed: only a body that has is checked anew.
    form(form) {
      const before = held;
      held = (form?.bodies ?? []).map(({ locale, body }) => {
        const was = before.find((one) => one.locale === locale);
        if (was?.body === body) return was;
        const now = { locale, body, early: was?.early ?? null };
        void checked(form.check, body).then((early) => {
          if (!held.includes(now)) return;
          now.early = early;
          changed();
        });
        return now;
      });
      changed();
    },

    // Every refusal the list holds, each language's in turn, down its page.
    refusals,
    // Those of one language's body, `locale` its tag, null on a site in one.
    of: (locale) => refusals().filter((refusal) => refusal.locale === locale),
    // The blocks the page of a live preview marks for the refusals the list holds, each
    // { locale, path, count, before }, `path` counted from 1 as a refusal's is, each language's in
    // turn; none of a body no preview answers for, and none where the preview draws no block
    // marked.
    marked,

    // `watcher()` is called whenever the list has changed, its refusals or the blocks the page
    // marks. Gives what stops it.
    watch(watcher) {
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },

    // A live preview open beside the form. `hurry()`: sends its newest draft with no pause. Gives
    // what the preview tells the list by: `answered({ locale, body, refusals, marked })`, its
    // answer to a draft of the language `locale` whose body is `body`, every refusal it gave and
    // the blocks its page marks, none where it is given none; `off()`, that it answers no more,
    // until it does; and `close()`, that it is gone.
    preview({ hurry = null } = {}) {
      const preview = { live: true, answer: null, hurry };
      previews.add(preview);
      return {
        answered({ locale, body, refusals: given, marked: blocks = [] }) {
          preview.live = true;
          preview.answer = { locale, body, refusals: given.filter((refusal) => refusal?.block?.path !== undefined), marked: Array.isArray(blocks) ? blocks : [] };
          changed();
        },
        off() {
          preview.live = false;
          preview.answer = null;
          changed();
        },
        close() {
          previews.delete(preview);
          changed();
        },
      };
    },

    // The refusals of bodies as they stand at Save, `bodies`, each { locale, body }: for each,
    // { locale, body, refusals }, the preview's answer to exactly that body, which is hurried and
    // waited for within the limit, and where none comes, the early check's alone, `check` as
    // form() takes it; none where that could not run.
    settled: (bodies, check) => Promise.all(bodies.map(async ({ locale, body }) => {
      const given = await answerTo(locale, body) ?? await checked(check, body) ?? [];
      return { locale, body, refusals: downThePage(given).map((refusal) => ({ locale, ...refusal })) };
    })),

    // The refusals asked for anew, as a field asks once it has done an act and written what it
    // holds: the form is read again at once, and each preview sends its newest draft with no pause.
    again() {
      for (const asker of [...askers]) asker();
      for (const preview of [...previews]) if (preview.live) preview.hurry?.();
    },
    // `asker()` is called whenever the refusals are asked for anew: it reads the form again. Gives
    // what stops it.
    asked(asker) {
      askers.add(asker);
      return () => askers.delete(asker);
    },
  };
}

// The list of the form open in this editor.
export const openRefusals = refusalsList();
