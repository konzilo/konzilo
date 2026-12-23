// How a post stands, in its form in Sveltia (ADR 0098): the field that draws its status, and the
// list of its coming versions under it.
//
// The status is Sveltia's own select of the three choices for a post that is a draft or that
// waits. For a post that stands published, whose file says so or which went out at its moment, it
// is one line that says so, with two acts under it: *New coming version*, which asks what to begin
// from and opens a new form of the type's coming versions (begin.js), and *Unpublish*, which asks
// first, saves the post's file as a draft (unpublish.js) and opens that save in the form, which
// then has its three choices. A post that went out at its moment holds the status published in
// its form from then on, in every language that did, with nothing counted as changed, so that its
// next save writes it. A coming version's form keeps the select, and has *New coming version*
// under it, begun from that version as its form holds it.
//
// The acts follow the form's lock (ADR 0073): a form read-only until its lock is answered for
// keeps them, switched off; one that is read because another tab holds it offers *New coming
// version*, which changes nothing in the post; and a form of an Admin's alone, a post made from a
// feed or from a data source, and a form that can no longer be saved offer none. Nor does a legal
// page's own form to anyone but an Admin, which the service says with the form's lock: the form is
// open to an Editor, whose save of it the build refuses, and what becomes of the page on the site
// is an Admin's alone.
//
// The list reads the post's coming versions from the service, as the publish status is read, and
// shows each in the language of its pane: how it stands, in a word or two, with its own title and
// its moment, as a link to its form, and who saved it last (words.js). A published post's stands from its first drawing in the
// room of the line that says it has none, saying that it reads (reading.js); a post that is not
// published shows the list only where it has a coming version, which then waits for it.
//
// The fields' settings in the configuration (config.js):
//   versions: <name>   the collection of the type's coming versions
//   address: <bool>    the status's: whether a post of the type has a page with an address
//   posts: <name>      the list's: the collection of the type's posts

import { VERSION_OF } from '../../format/coming-version.js';
import { DRAFT, PUBLISHED, SCHEDULED } from '../../format/post-status.js';
import { languageOfPane } from '../coming-version/model.js';
import { signedInCredential } from '../credential.js';
import { made } from '../elements.js';
import { ownLanguage, paneLocaleOf } from '../form-language.js';
import { postValues } from '../groups/values.js';
import { fileIn, ONE_LANGUAGE } from '../history/language.js';
import { say } from '../interface-language.js';
import { useAdminsPage, useLockAsked, useReadOnly, useReadOnlyWhy } from '../lock/read-only.js';
import { plain } from '../plain.js';
import { filesOf, inPane, lookNow, readStatus, watchedStatus } from '../publishing/status.js';
import { ask, choose } from '../question.js';
import { busyWhile, keepRead, lastRead, readingLine } from '../reading.js';
import { aboutLanguage, momentValue, refuseAtSave, wordsShown } from '../refusals.js';
import { readSetsFile } from '../publishing-sets/save.js';
import { sourceOf, sourceReader } from '../source.js';
import { beginVersion, markVersionShown, registerBeginning } from './begin.js';
import { readComingVersions, unsettled } from './client.js';
import { leavesByDate, maybeOut, pageOf, rowsOf, savedContent, savedStatus, savedTitle, standsPublished, stillPublishedValues, wentOutValues } from './model.js';
import { copied, forms, markFormShown, markWentOut, publishedInForm, STATUS_PATH, sveltia, wentOut } from './standing.js';
import { unpublishPost } from './unpublish.js';
import { COMING_VERSIONS_WIDGET, STATUS_WIDGET } from './widget.js';
import { choiceWords, rowWords, unpublishedWords, unpublishQuestion } from './words.js';
import './status.css';

const LINE = { margin: '4px 0', font: '14px/1.4 system-ui, sans-serif', overflowWrap: 'anywhere' };
// A form read only because another tab holds it, or might: an act that changes nothing in it stays.
const ONLY_READ = new Set(['asking', 'reading']);
// How often a post's coming versions are asked for again soon, for who saved one a moment ago.
const SOON_AT_MOST = 5;

// What the fields last read, for a form drawn anew (reading.js): how publishing stands, and a
// post's coming versions, by the collection of its type and its ID.
const STATUS_READ = `${STATUS_WIDGET} status`;
const versionsRead = (posts, id) => `${COMING_VERSIONS_WIDGET} ${posts}/${id}`;

// The fields drawn, each drawn again once the open form's entry has been saved, by Sveltia's Save
// or by an unpublishing.
const drawnFields = new Set();
let saves = 0;
const onSave = (listener) => {
  drawnFields.add(listener);
  return () => drawnFields.delete(listener);
};
const saveSeen = () => {
  saves += 1;
  for (const listener of [...drawnFields]) listener();
};

// What an unpublishing left to say in the form it reopened, by the form and the language of the
// pane it was done in, and the status that then takes the focus there, since the act that had it is
// gone: on a site in several languages the other pane's status is another translation's.
let told = null;
let focusIn = null;

// Gives the form's values in a language, `held`, what `next` holds, a value at a time, as Sveltia
// writes a form's values over others.
function hold(held, next) {
  for (const [key, value] of Object.entries(next)) if (held[key] !== value) held[key] = value;
  for (const key of Object.keys(held)) if (!Object.hasOwn(next, key)) delete held[key];
}

// What is said to a screen reader of an act done, in a region that is in the page before it
// speaks, so that it is read out once (WCAG 4.1.3).
let region = null;
function announce(words) {
  if (!globalThis.document) return;
  if (!region) {
    region = made('div', 'konzilo-status-said', document.body);
    region.setAttribute('role', 'status');
  }
  region.textContent = '';
  setTimeout(() => {
    region.textContent = words;
  }, 100);
}

export function registerPostStatus(CMS, config, { lock }) {
  const React = globalThis.__SVELTIA_CMS_REACT__;
  const h = React.createElement;
  const { api, repository, branch } = sourceOf(config);
  const languages = config.i18n?.locales ?? [];
  const source = api ? sourceReader({ api, repository, branch, credential: signedInCredential }) : null;

  // The site's settings as the source holds them, which tell the start page an Admin chose and the
  // page for addresses not found, or null where they cannot be read.
  const readSettings = async () => {
    try {
      const text = await source?.text('settings.json');
      return text ? JSON.parse(text) : null;
    } catch {
      return null;
    }
  };

  // Each type's collection of coming versions, and the collection of the posts it is of, by the
  // status fields of the configuration.
  const statusIn = (collection) => collection.fields?.flatMap((one) => one.fields ?? [one]).find((one) => one.widget === STATUS_WIDGET) ?? null;
  const typed = (config.collections ?? []).map((one) => ({ name: one.name, versions: statusIn(one)?.versions })).filter(({ versions }) => versions);
  const versionsOf = [...new Set(typed.map(({ versions }) => versions))];
  const postsOf = (versions) => typed.find((one) => one.versions === versions && one.name !== versions)?.name ?? versions;
  registerBeginning({ versions: versionsOf, postsOf });

  CMS.registerEventListener({
    name: 'postSave',
    handler: () => {
      told = null;
      saveSeen();
      // Once more when Sveltia has brought its entries up to the save.
      setTimeout(saveSeen, 300);
    },
  });

  // A post that stands published leaves the site by no save from its form: one dated ahead would,
  // until its date, so its Save is stopped, in each language that stands published, in words that
  // name the way to change the page from a day ahead. A coming version's date is its post's, which
  // its own form checks.
  CMS.registerEventListener({
    name: 'preSave',
    handler: ({ entry }) => {
      if (versionsOf.includes(entry.get('collection'))) return;
      const held = [
        { language: ownLanguage(entry, config.i18n ?? null), data: entry.get('data') },
        ...[...(entry.get('i18n')?.entries() ?? [])].map(([language, one]) => ({ language, data: one?.get?.('data') })),
      ];
      const now = new Date().toISOString();
      for (const { language, data } of held) {
        const { status, date } = postValues(data) ?? {};
        if (!leavesByDate({ published: publishedInForm(language), status, date, now })) continue;
        refuseAtSave(
          aboutLanguage(language, wordsShown({ name: 'postStatus.dateAhead', values: { date: momentValue(date), newVersion: say('postStatus.newVersion') } })),
          say('postStatus.dateAheadAbove'),
        );
      }
    },
  });

  // A field's outermost element, and whether it has been drawn: only then is its pane's language
  // known, and the form it is drawn in, so the first drawing holds nothing, and the second comes
  // before the browser paints.
  const afterDrawing = React.useLayoutEffect ?? React.useEffect;
  function useDrawn() {
    const host = React.useRef(null);
    const [drawn, setDrawn] = React.useState(false);
    afterDrawing(() => {
      if (!drawn) setDrawn(true);
    });
    React.useSyncExternalStore(onSave, () => saves);
    return [host, drawn];
  }

  // How publishing stands, read once where `wanted`, for a post one of whose files says scheduled:
  // undefined until it has read, with what the form last read given meanwhile, and null where the
  // service cannot be read.
  function useStatus(wanted) {
    const [answer, setAnswer] = React.useState(undefined);
    React.useEffect(() => {
      if (!wanted) return undefined;
      let gone = false;
      void readStatus({ credential: signedInCredential }).then((status) => {
        if (gone) return;
        if (status) keepRead(signedInCredential, STATUS_READ, status);
        setAnswer(status);
      });
      return () => {
        gone = true;
      };
    }, [wanted]);
    if (!wanted) return undefined;
    return answer === undefined ? lastRead(signedInCredential, STATUS_READ) : answer;
  }

  // The form a field is drawn in, once it is: where Sveltia keeps its draft, the draft, the
  // language of its pane as Sveltia names it and as a tag of the site's, null on a site in one,
  // and the status the post's file holds in it; and whether its file holds the status scheduled in
  // any language, that of a pane not shown too, whose values the form's menu changes as well.
  function formAt(host, drawn) {
    if (!drawn) return { store: null, draft: null, pane: undefined, language: undefined, saved: null, content: null, scheduled: false };
    const store = forms()?.storeAt(host.current) ?? null;
    const draft = store?.current ?? null;
    const pane = paneLocaleOf(host.current) ?? ONE_LANGUAGE;
    const entries = sveltia()?.entries() ?? [];
    const savedIn = (locale) => savedStatus({ draft, entries, locale, path: STATUS_PATH });
    return { store, draft, pane, language: languageOfPane(pane, languages), saved: savedIn(pane), content: savedContent({ draft, entries, locale: pane }), scheduled: Object.keys(draft?.currentValues ?? {}).some((locale) => savedIn(locale) === SCHEDULED) };
  }

  // How a post stands in its form, by its file and, for one whose file says scheduled, by the
  // publish status: `published`, or `reading` while the service has not said of one whose moment
  // has passed, which most often went out at it.
  function standingOf({ saved, content, pane }, status, { collection, id }) {
    const live = Boolean(status?.posts) && inPane(filesOf(status.posts, collection, id), pane)[0]?.status === 'live';
    const published = standsPublished({ saved, live });
    const triggers = Object.keys(content ?? {}).some((key) => key.startsWith('group-status.triggers.')) ? [true] : '';
    const reading = !published && status === undefined && maybeOut({ saved, date: content?.['group-status.date'], triggers, now: new Date().toISOString() });
    return { published, reading };
  }

  // What a coming version's entry holds, as Sveltia reads it from the source as it stands now, in
  // each language, and which languages it has; or null where the source holds no such entry.
  async function versionHeld(id) {
    await readAnew();
    const entry = (sveltia()?.entries() ?? []).find(({ slug }) => slug === id);
    const held = Object.entries(entry?.locales ?? {}).filter(([, one]) => one?.content);
    if (held.length === 0) return null;
    return { values: Object.fromEntries(held.map(([locale, one]) => [locale, copied(one.content)])), locales: Object.fromEntries(Object.keys(entry.locales).map((locale) => [locale, Boolean(entry.locales[locale]?.content)])) };
  }

  // Sveltia's entries, read anew from the source as it stands.
  async function readAnew() {
    try {
      await sveltia()?.refresh();
    } catch (error) {
      console.warn(`The source could not be read anew: ${error.message}`);
    }
  }

  // Begins a coming version of `post` from the form `draft` as it stands, `from` what that form is,
  // the post or another coming version: what it holds unsaved, where `modified`, goes with the new
  // one, and the form is left as it was last saved, its draft backup let go.
  async function beginFromForm({ draft, collection, post, from, modified }) {
    const taken = { values: copied(draft.currentValues), locales: copied(draft.currentLocales) };
    if (modified) {
      await forms()?.letBackupGo(draft);
      draft.interacted = false;
    }
    beginVersion({ collection, post, from, ...taken, keep: modified });
  }

  CMS.registerFieldType(STATUS_WIDGET, function KonziloStatus(props) {
    const { field, forID, entry } = props;
    const [host, drawn] = useDrawn();
    const readOnly = useReadOnly(React);
    const lockAsked = useLockAsked(React);
    const why = useReadOnlyWhy(React);
    const adminsPage = useAdminsPage(React);
    const [busy, setBusy] = React.useState(false);
    // The act that reads what its question needs, before it asks: it shows that it is working.
    const [working, setWorking] = React.useState(null);
    const [refusal, setRefusal] = React.useState(null);
    // An act that is asking, or reading before it asks, is not begun a second time by a second
    // press, as of Enter held down.
    const asking = React.useRef(false);
    const once = (act) => async () => {
      if (asking.current) return;
      asking.current = true;
      try {
        await act();
      } finally {
        asking.current = false;
      }
    };
    const collection = entry?.get('collection') ?? '';
    const id = entry?.get('slug') ?? '';
    const versions = plain(field.get('versions'));
    const isVersion = collection === versions;
    const form = formAt(host, drawn);
    const { store, draft, pane, language, saved } = form;
    const status = useStatus(drawn && !isVersion && id !== '' && form.scheduled);
    const { published, reading } = isVersion ? { published: false, reading: false } : standingOf(form, status, { collection, id });
    // This status, by its form and the language of its pane.
    const place = `${collection}/${id} ${pane}`;

    // A post that went out holds the status published in its form from then on, in each language
    // that did, and one that went out by its triggers the date the site gave it in their place
    // (wentOutValues()), with nothing counted as changed; one that stands published holds it
    // whatever its fields are cleared to (stillPublishedValues()); a check at Save is told which
    // form is open; and where a person lands who leaves a coming version's form, which post it names.
    React.useEffect(() => {
      if (!drawn) return;
      markFormShown(isVersion ? null : store);
      if (isVersion && id !== '') markVersionShown({ collection, id, post: String(postValues(entry?.get?.('data'))?.[VERSION_OF] ?? '') });
      if (isVersion || !draft) return;
      const entries = sveltia()?.entries() ?? [];
      const files = filesOf(status?.posts ?? [], collection, id);
      for (const locale of Object.keys(draft.currentValues ?? {})) {
        const [file] = inPane(files, locale);
        if (savedStatus({ draft, entries, locale, path: STATUS_PATH }) !== SCHEDULED || file?.status !== 'live') continue;
        markWentOut(draft, locale);
        if (draft.currentValues[locale]?.[STATUS_PATH] !== SCHEDULED) continue;
        // What the form was opened with is given anew, whole, since Sveltia tells unsaved changes
        // by what it first read of that, and first, so that it finds the two alike.
        if (draft.originalValues?.[locale]) draft.originalValues[locale] = wentOutValues(copied(draft.originalValues[locale]), file.date);
        const held = draft.currentValues[locale];
        hold(held, wentOutValues(copied(held), file.date));
      }
      for (const [locale, held] of Object.entries(draft.currentValues ?? {})) {
        if (held[STATUS_PATH] === PUBLISHED) continue;
        if (savedStatus({ draft, entries, locale, path: STATUS_PATH }) === PUBLISHED || wentOut(draft, locale)) hold(held, stillPublishedValues(copied(held)));
      }
    });
    // The status's choices take the focus in the form an unpublishing reopened, at the one chosen,
    // since the act that had it is gone (WCAG 2.4.3).
    React.useEffect(() => {
      if (focusIn !== place || published || !host.current) return;
      focusIn = null;
      host.current.querySelector('[role="radio"][aria-checked="true"], input:checked, select, button, input')?.focus();
    });
    // An act refused keeps the focus, which the question gave back to it.
    const refocus = (name) => host.current?.querySelector(`[data-act="${name}"]`)?.focus();

    // A post as the questions of the acts name it: by its saved title, in a coming version's form
    // the title of the post it is of, else by its ID.
    const titleOf = (post, posts) => savedTitle({ entries: sveltia()?.entries() ?? [], collection: posts, id: post, locale: pane }) ?? post;
    const modifiedNow = () => Boolean(store?.current && sveltia()?.modified(store.current));

    // *New coming version*, in a post's form: asks what to begin from, the post as the form holds
    // it at first, then each of its coming versions as the list names it, then nothing.
    const begin = async () => {
      setRefusal(null);
      const now = store?.current;
      if (!now) return;
      const modified = modifiedNow();
      setWorking('new-version');
      const listed = await readComingVersions({ collection, post: id, credential: signedInCredential }).finally(() => setWorking(null)) ?? lastRead(signedInCredential, versionsRead(collection, id)) ?? [];
      const fromPost = { from: 'post' };
      const chosen = await choose({
        title: say('postStatus.beginTitle', { title: titleOf(id, collection) }),
        words: modified ? `${say('postStatus.beginWords')} ${say('postStatus.beginUnsaved')}` : say('postStatus.beginWords'),
        legend: say('postStatus.beginFrom'),
        choices: [
          { words: say('postStatus.fromPost'), value: fromPost },
          ...rowsOf(listed, language).map((row) => ({ words: choiceWords(row, language), value: { from: 'version', id: row.id } })),
          { words: say('postStatus.fromNothing'), value: { from: 'nothing' } },
        ],
        chosen: fromPost,
        go: say('postStatus.begin'),
        cancel: say('postStatus.cancel'),
      });
      if (chosen === null) return;
      if (chosen.from === 'nothing') {
        beginVersion({ collection: versions, post: id, from: 'nothing' });
        return;
      }
      if (chosen.from === 'version') {
        const held = await versionHeld(chosen.id);
        if (held === null) {
          await ask({ title: say('postStatus.notBegunTitle'), words: say('postStatus.notBegun'), answers: [{ words: say('postStatus.ok'), answer: true }] });
          return;
        }
        beginVersion({ collection: versions, post: id, from: 'version', ...held });
        return;
      }
      await beginFromForm({ draft: now, collection: versions, post: id, from: 'post', modified });
    };

    // *New coming version*, in a coming version's form: begun from that version as its form holds
    // it, after asking where the form holds unsaved changes, which go with it.
    const beginFromThis = async () => {
      const now = store?.current;
      const post = String(postValues(entry?.get?.('data'))?.[VERSION_OF] ?? '');
      if (!now || post === '') return;
      const modified = modifiedNow();
      if (modified && !await ask({
        title: say('postStatus.beginTitle', { title: titleOf(post, postsOf(versions)) }),
        words: say('postStatus.beginUnsavedVersion'),
        answers: [{ words: say('postStatus.cancel'), answer: false }, { words: say('postStatus.begin'), answer: true, first: true }],
      })) return;
      await beginFromForm({ draft: now, collection: versions, post, from: 'version', modified });
    };

    // *Unpublish*: asks first, in words that say what a visitor then meets at the post's address,
    // how many coming versions then wait and what they hold back, and that their share links end
    // (words.js), with the safe answer where the focus starts; then saves the post's file as a
    // draft and opens that save in the form, with the form's unsaved changes still in it, unsaved.
    // What the question needs is read as the source and the service stand at the press.
    const unpublish = async () => {
      setRefusal(null);
      const now = store?.current;
      if (!now) return;
      const modified = modifiedNow();
      setWorking('unpublish');
      const [listed, settings, sets] = await Promise.all([
        readComingVersions({ collection, post: id, credential: signedInCredential }),
        readSettings(),
        readSetsFile({ api, repository, branch, credential: signedInCredential }).catch(() => null),
      ]).finally(() => setWorking(null));
      const question = unpublishQuestion({ title: titleOf(id, collection), language, page: pageOf({ address: plain(field.get('address')) !== false, settings, id }), versions: listed, sets, modified });
      const yes = await ask({
        ...question,
        answers: [{ words: say('postStatus.cancel'), answer: false, first: true }, { words: say('postStatus.unpublish'), answer: true, danger: true }],
      });
      if (!yes) return;
      setBusy(true);
      try {
        const before = copied(now.currentValues);
        const locales = copied(now.currentLocales);
        const result = await unpublishPost({
          path: fileIn(now.originalEntry, pane),
          collection,
          api,
          repository,
          branch,
          credential: signedInCredential,
          beforeSave: () => lock.beforeSave(),
          older: async () => Boolean(await forms()?.olderThanLatest(now)),
          latestSave: async (path) => await globalThis.konziloLatestSave?.(path) ?? null,
        });
        if (result.refusal) {
          setRefusal(wordsShown(result.refusal));
          refocus('unpublish');
          return;
        }
        // The save as the form's own, and what the form held unsaved over it, as unsaved changes.
        await readAnew();
        await globalThis.konziloLatest?.(store);
        const next = store.current;
        if (modified && next) {
          await sveltia().restore(next, { currentLocales: locales, currentSlugs: copied(next.currentSlugs), currentValues: { ...before, [pane]: { ...before[pane], [STATUS_PATH]: DRAFT } }, files: {}, pendingEntries: [] });
          next.interacted = true;
        }
        told = { place, words: unpublishedWords(language) };
        focusIn = place;
        announce(told.words);
        lookNow();
        saveSeen();
      } catch (error) {
        console.warn(`The post could not be unpublished: ${error.message}`);
        setRefusal(say('postStatus.notUnpublished'));
        refocus('unpublish');
      } finally {
        setBusy(false);
      }
    };

    // An act stands switched off while the form's lock is asked for and while the publish status is
    // read, before anything is pressed; while an act reads before its question, and while an
    // unpublishing is under way, both acts are held, said to be so and still reached by the
    // keyboard, so that the one pressed keeps the focus, and a press does nothing (APG,
    // focusability of disabled controls); the one that reads, or saves, shows that it is working.
    const act = (words, onClick, name) => h('button', {
      key: name,
      type: 'button',
      className: 'konzilo-part-button',
      'data-act': name,
      disabled: lockAsked || reading,
      'aria-disabled': busy || working !== null ? 'true' : undefined,
      'aria-busy': working === name || (busy && name === 'unpublish') ? 'true' : undefined,
      onClick: once(onClick),
    }, words);
    const mayBegin = !adminsPage && (!readOnly || lockAsked || ONLY_READ.has(why));
    const mayUnpublish = !adminsPage && (!readOnly || lockAsked);
    const refused = refusal ? h('p', { role: 'alert', className: 'konzilo-status-refusal' }, refusal) : null;

    if (!drawn) return h('div', { ref: host, className: 'konzilo-status' });
    if (published || reading) {
      const label = (plain(field.get('options')) ?? []).find((one) => one?.value === PUBLISHED)?.label ?? PUBLISHED;
      const acts = [mayBegin ? act(say('postStatus.newVersion'), begin, 'new-version') : null, mayUnpublish ? act(say('postStatus.unpublish'), unpublish, 'unpublish') : null].filter(Boolean);
      // The group is named by the status's label and described by the line, which a screen reader
      // then says as the keyboard reaches an act in it.
      const line = `${forID}-line`;
      return h('div', { ref: host, className: 'konzilo-status', role: 'group', 'aria-labelledby': `${forID}-label`, ...(reading ? busyWhile(reading) : { 'aria-describedby': line }) },
        reading ? readingLine(say('publishing.reading'), { style: LINE, room: label }) : h('p', { id: line, style: LINE, className: 'konzilo-status-line', 'data-status': PUBLISHED }, label),
        acts.length > 0 ? h('div', { className: 'konzilo-status-acts' }, acts) : null,
        refused);
    }
    const Select = CMS.getFieldType('select')?.control;
    return h('div', { ref: host, className: 'konzilo-status' },
      Select ? h(Select, props) : null,
      isVersion && id !== '' && mayBegin ? h('div', { className: 'konzilo-status-acts' }, act(say('postStatus.newVersion'), beginFromThis, 'new-version')) : null,
      told?.place === place && saved === DRAFT ? h('p', { className: 'konzilo-group-hint', 'data-unpublished': '' }, told.words) : null,
      refused);
  });

  // A post's coming versions, as the service answers them, kept up to date while the field is
  // drawn: undefined until it has read, with what the form last read given meanwhile, and null
  // where the service cannot be read.
  function useVersions(posts, id) {
    const [answer, setAnswer] = React.useState(undefined);
    React.useEffect(() => {
      if (id === '') return undefined;
      let soon = 0;
      const watch = watchedStatus({
        read: () => readComingVersions({ collection: posts, post: id, credential: signedInCredential }),
        changed: (versions) => {
          if (versions) keepRead(signedInCredential, versionsRead(posts, id), versions);
          setAnswer(versions);
        },
        busy: (versions) => {
          soon = unsettled(versions) ? soon + 1 : 0;
          return soon > 0 && soon <= SOON_AT_MOST;
        },
      });
      return () => watch.close();
    }, [posts, id]);
    if (id === '') return [];
    return answer === undefined ? lastRead(signedInCredential, versionsRead(posts, id)) : answer;
  }

  CMS.registerFieldType(COMING_VERSIONS_WIDGET, function KonziloComingVersions({ field, entry }) {
    const [host, drawn] = useDrawn();
    const posts = plain(field.get('posts'));
    const id = entry?.get('slug') ?? '';
    const form = formAt(host, drawn);
    const status = useStatus(drawn && id !== '' && form.saved === SCHEDULED);
    const versions = useVersions(posts, id);
    const { published, reading } = standingOf(form, status, { collection: posts, id });
    const nothing = h('div', { ref: host, hidden: true });
    if (!drawn || id === '') return nothing;
    const shown = (children, busy = false) => h('div', { ref: host, className: 'konzilo-coming-versions', ...busyWhile(busy) }, children);
    // A post that is not published has the list only where it has a coming version.
    const stands = published || reading;
    if (versions === undefined) return stands ? shown(readingLine(say('postStatus.versionsReading'), { style: LINE, room: say('postStatus.versionsNone') }), true) : nothing;
    if (versions === null) return stands ? shown(h('p', { style: LINE }, say('postStatus.versionsUnknown'))) : nothing;
    if (versions.length === 0) return stands ? shown(h('p', { style: LINE, 'data-none': '' }, say('postStatus.versionsNone'))) : nothing;
    // A coming version another Editor saved since this editor last read the source is fetched
    // before its form opens.
    const open = (row) => async (event) => {
      const hands = sveltia();
      if (!hands || hands.entries().some(({ slug }) => slug === row.id)) return;
      event.preventDefault();
      await readAnew();
      globalThis.location.hash = row.href;
    };
    // A list for a screen reader too, which a list whose marks its style takes away is not in every
    // browser; each row the link, and who saved it last parted from it by a full stop, as the
    // choice of what to begin from parts them.
    return shown(h('ul', { className: 'konzilo-coming-versions-list', role: 'list', 'aria-label': plain(field.get('label')) },
      rowsOf(versions, form.language).map((row) => {
        const { link, saved } = rowWords(row, form.language);
        return h('li', { key: row.id, 'data-version': row.id },
          h('a', { href: row.href, onClick: open(row) }, link),
          saved === '' ? null : '. ',
          saved === '' ? null : h('span', { className: 'konzilo-coming-versions-saved' }, saved));
      })));
  });
}
