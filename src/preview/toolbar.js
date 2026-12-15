// The live preview's toolbar (ADR 0032): a small bar the gate puts on every page it shows in a
// tab of its own, which says what the page is built from, a post with its status or a term, or
// that it is not edited in one place, and, for someone who may write, leads to its form on the
// admin host, in the same tab. It starts in the bottom right corner, moves wherever it is dragged,
// by a mouse or a finger, or by the arrow keys, and pushed against the left or right edge it
// tucks away into a small tab there, which brings it back. Its place is kept in the browser's
// storage, where there is any. It is the gate's, in no build of the site: never in the pane, which
// is a frame, never on the public site and never in a share link's build.
//
// It lists the site's timeline, now and each later moment at which something goes out, labelled
// with what goes out then, and names the moment the page shows. The moment chosen is the tab's:
// kept in the tab's own storage, and told the gate by a cookie of the preview's host, written
// before each page the tab goes to, and before the page is asked for again where the gate was
// told another tab's. A new tab starts at now, but for one opened at a moment its address names.
//
// On a post's page it lists the post's coming versions (ADR 0098), each a link to the page with
// that version: a scheduled one by its moment, any other by its status and its own title, and
// links that would still read alike numbered. A page shown with a coming version says which, with
// its status, or what holds it back, and leads to that version's form. The version asked for is
// the page's, by its address, and not the tab's: the address goes on naming it, and a link on the
// page leads on without it.

import { interfaceLanguageTag, labelIn, text } from '../catalogues.js';
import { MOMENT_PARAMETER, momentKey, NOW, postPageAddress } from '../cms/preview/paths.js';
import { heldWords, holderWords } from '../cms/publishing/held.js';
import { isComingFolder } from '../format/coming-version.js';
import { DRAFT, PUBLISHED, SCHEDULED } from '../format/post-status.js';
import { waitedFor } from '../trigger-words.js';

// A post's status as the toolbar says it, by its text's name.
const STATUSES = Object.freeze({
  [PUBLISHED]: 'previewTab.toolbar.published',
  [DRAFT]: 'previewTab.toolbar.draft',
  [SCHEDULED]: 'previewTab.toolbar.scheduled',
});

// A coming version's status as the toolbar says it on a page shown with it, by its text's name.
const VERSION_STATUSES = Object.freeze({
  [PUBLISHED]: 'previewTab.toolbar.versionPublished',
  [DRAFT]: 'previewTab.toolbar.versionDraft',
  [SCHEDULED]: 'previewTab.toolbar.versionScheduled',
});

// Where a scheduled post's moment goes in its status, which the page fills in its reader's own
// time zone.
const MOMENT_PLACE = '{moment}';

// Where a moment a waiting post waits for goes in its words, the moment itself between the marks,
// which the page fills in its reader's own time zone, as it does a status's.
const WAITED_MOMENT = (at) => `{at:${at}}`;

// A source file's entry in the editor on the admin host: its collection, the file's first
// folder, and its ID, the file's name. On a site in several languages the file is in its
// language's folder, between the two, `<collection>/<tag>/<ID>.md`, and the form opens with that
// language's form on the left (Sveltia's `_locale`, ADR 0064); on a site in one language there is
// no folder between.
const entryOf = (adminOrigin, file) => {
  const parts = file.split('/');
  const language = parts.length === 3 ? `?_locale=${encodeURIComponent(parts[1])}` : '';
  return `${adminOrigin}/#/collections/${encodeURIComponent(parts[0])}/entries/${encodeURIComponent(parts.at(-1).replace(/\.[^.]+$/, ''))}${language}`;
};

// What the toolbar shows on a page, all of it in the interface language `language`: `about`, what
// the page is built from, as the preview's runner gives it, or null; `writes`, whether its person
// may write to the source, and so edit; `adminOrigin`, where the editor is. A scheduled post's
// status holds `{moment}` where its moment goes, `moment`, which the page says in its reader's own
// form and time zone, named, since only the browser knows that zone, as everything in the editing
// tool is read in its reader's own zone.
// `timeline`: now and each later moment, as the preview's runner gives it; `moment`: the one the
// page shows, null for now; `asked`: the one the gate was told, which it took to `moment`; and
// `cookie`: { name, secure }, the cookie the tab's moment is told by. `waiting`: the posts that wait
// for triggers nothing known tells the moment of, as the runner gives them, which the toolbar lists
// apart from the timeline, each with what it waits for, its moments marked for the page to fill in
// its reader's own zone, named (ADR 0076).
// A post's coming versions, `about.coming`, are listed, `versions`, each { href, label, at, current },
// a link to the page with it, its label holding `{moment}` where its moment `at` goes, and
// `current` where the page is shown with it: the status is then that version's, and the link
// leads to its form. `coming`: the source file the page's address asks for as its post, or null,
// and `path`: the page's address without it, which `without` leads back to where a coming version
// was asked for (ADR 0098).
export function toolbarOf({ about, writes, language, adminOrigin, timeline = [{ at: null, posts: [] }], moment = null, asked = NOW, cookie = null, waiting = [], coming = null, path = null }) {
  let says;
  let waitsFor = null;
  let link;
  let tone = 'other';
  const shown = about?.kind === 'post' ? about.coming?.find((one) => one.shown) ?? null : null;
  if (shown !== null) {
    tone = Object.hasOwn(VERSION_STATUSES, shown.status) ? shown.status : DRAFT;
    const words = tone === SCHEDULED && !shown.at ? 'previewTab.toolbar.versionWaits' : tone === SCHEDULED && shown.assumed ? 'previewTab.toolbar.versionScheduledAssumed' : VERSION_STATUSES[tone];
    says = text(language, words, { moment: MOMENT_PLACE });
    waitsFor = tone === SCHEDULED ? shown.at ?? null : null;
    // One its publishing set holds back, with the member that holds it and why, as a post (ADR 0084).
    if (shown.heldBy) {
      const held = heldOf(shown.heldBy, language);
      says = text(language, 'previewTab.toolbar.versionHeld', { held: held.says });
      waitsFor = held.at;
    }
    link = { href: entryOf(adminOrigin, shown.file), text: text(language, 'previewTab.toolbar.editPost') };
  } else if (about?.kind === 'post') {
    tone = Object.hasOwn(STATUSES, about.status) ? about.status : DRAFT;
    // A post that waits for triggers: at a moment the rest is taken to come by, or at none known.
    const words = tone === SCHEDULED && !about.at ? 'previewTab.toolbar.waits' : tone === SCHEDULED && about.assumed ? 'previewTab.toolbar.scheduledAssumed' : STATUSES[tone];
    says = text(language, words, { moment: MOMENT_PLACE });
    waitsFor = tone === SCHEDULED ? about.at ?? null : null;
    // A member its publishing set holds back, with the member that holds it and why (ADR 0084), a
    // coming version named by its post's title, as one (ADR 0098).
    if (about.heldBy) ({ says, at: waitsFor } = heldOf(about.heldBy, language));
    link = { href: entryOf(adminOrigin, about.file), text: text(language, 'previewTab.toolbar.editPost') };
  } else if (about?.kind === 'term') {
    says = text(language, 'previewTab.toolbar.term', { name: about.title });
    link = { href: entryOf(adminOrigin, about.file), text: text(language, 'previewTab.toolbar.editTerm') };
  } else {
    says = text(language, 'previewTab.toolbar.many');
    link = { href: `${adminOrigin}/`, text: text(language, 'previewTab.toolbar.editor') };
  }
  return {
    language: interfaceLanguageTag(language),
    label: text(language, 'previewTab.toolbar.label'),
    says,
    moment: waitsFor,
    tone,
    link: writes ? link : null,
    move: text(language, 'previewTab.toolbar.move'),
    hint: text(language, 'previewTab.toolbar.hint'),
    show: text(language, 'previewTab.toolbar.show'),
    moments: timeline.map(({ at, posts, datasets = [] }) => (at === null
      ? { value: NOW, at: null, label: text(language, 'previewTab.toolbar.now') }
      : { value: at, at, label: text(language, 'previewTab.toolbar.goesOut', { moment: MOMENT_PLACE, posts: [...posts.map((post) => goingOut(post, language)), ...datasets.map((one) => rowsGoingOut(one, language))].join(', ') }) })),
    waitingLabel: text(language, 'previewTab.toolbar.waiting'),
    waiting: waiting.map(({ title, triggers, versionOf }) => text(language, versionOf === undefined ? 'previewTab.toolbar.waitsFor' : 'previewTab.toolbar.versionWaitsFor', { post: title, triggers: waitedFor(triggers, language, WAITED_MOMENT) })),
    versionsLabel: text(language, 'previewTab.toolbar.coming'),
    versions: about?.kind === 'post' ? apart((about.coming ?? []).map((one) => ({ href: postPageAddress(one.file), ...versionLabel(one, language), current: one.shown === true })), language) : [],
    without: coming !== null && path !== null && isComingFolder(coming.split('/')[0]) ? { href: path, text: text(language, 'previewTab.toolbar.comingOff') } : null,
    chosen: momentKey(moment),
    asked,
    momentLabel: text(language, 'previewTab.toolbar.moment'),
    showMoment: text(language, 'previewTab.toolbar.showMoment'),
    parameter: MOMENT_PARAMETER,
    now: NOW,
    cookie,
  };
}

// A post that goes out at a moment, as the timeline names it: by its title, a coming version by
// its post's, as one (ADR 0098), and with what its moment is taken on where it is.
function goingOut({ title, assumed, versionOf }, language) {
  const named = versionOf === undefined ? title : text(language, 'previewTab.toolbar.version', { post: title });
  return assumed ? text(language, 'previewTab.toolbar.assumed', { post: named }) : named;
}

// What a member its publishing set holds back says, `heldBy` as the intake reports it (ADR 0084):
// { says, at }, why it is held, naming the member that holds it, a coming version by its post's
// title, as one (ADR 0098), with `{moment}` where the moment it goes out goes, `at`, or null.
function heldOf(heldBy, language) {
  const holder = text(language, holderWords(heldBy), { title: heldBy.title });
  const key = heldWords(heldBy);
  return { says: text(language, key, { holder, at: MOMENT_PLACE }), at: key === 'publishing.heldMoment' ? heldBy.at : null };
}

// A coming version as its post's page lists it, { label, at }: a scheduled one by its moment,
// `{moment}` in its label, which the page fills in from `at`; and one that waits for triggers
// nothing known tells the moment of, one set to published and a draft by that and by its own
// title, which tells one from another.
function versionLabel({ status, at, title }, language) {
  if (status === SCHEDULED && at) return { label: MOMENT_PLACE, at };
  const words = status === SCHEDULED ? 'previewTab.toolbar.comingWaits' : status === PUBLISHED ? 'previewTab.toolbar.comingPublished' : 'previewTab.toolbar.comingDraft';
  return { label: text(language, words, { title }), at: null };
}

// The links of `versions` with each that would read as another does, by its label and its moment,
// numbered by its place among them, so that no two links that lead apart read alike (WCAG 2.4.4).
function apart(versions, language) {
  const alike = Map.groupBy(versions, ({ label, at }) => `${label}\n${at ?? ''}`);
  return versions.map((one) => {
    const same = alike.get(`${one.label}\n${one.at ?? ''}`);
    return same.length < 2 ? one : { ...one, label: text(language, 'previewTab.toolbar.comingNumbered', { label: one.label, number: same.indexOf(one) + 1 }) };
  });
}

// The rows of a dataset that go out at a moment, as the timeline lists them after its posts: the
// dataset by its label in the interface language, with how many rows, grouped as the language
// groups a number, `Key figures (1,250 rows)`.
const rowsGoingOut = ({ label, rows }, language) => text(language, new Intl.PluralRules(interfaceLanguageTag(language)).select(rows) === 'one' ? 'previewTab.toolbar.rowsOne' : 'previewTab.toolbar.rows', { dataset: labelIn(label, language), rows: new Intl.NumberFormat(interfaceLanguageTag(language)).format(rows) });

// The script that draws the toolbar `given`, as toolbarOf() gives it, which holds all it needs,
// and nothing in it can end the element it stands in. Its texts are ASCII, every other character
// escaped, so that they read alike in a page whatever the encoding it is read in.
const escaped = (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`;
export const toolbarScript = (given) => `(${previewToolbar})(${JSON.stringify(given).replace(/[<\u0080-\uffff]/g, escaped)});`;

// A page of the site with the toolbar `given` in it, last in its body.
export function withToolbar(html, given) {
  const script = `<script>${toolbarScript(given)}</script>`;
  const at = html.toLowerCase().lastIndexOf('</body');
  return at === -1 ? `${html}${script}` : `${html.slice(0, at)}${script}${html.slice(at)}`;
}

// The toolbar itself, run in the page, in a shadow tree of its own, which the site's styles do not
// reach. It does nothing in a frame, which is the pane's.
export function previewToolbar(given) {
  if (window.parent !== window || !document.body || document.querySelector('konzilo-preview-toolbar')) return;

  // The tab's moment: the one its address names, else the one it holds, else now for a new tab;
  // where its storage cannot be read, the one the gate was told. A page shown at another, as a
  // page is where another tab told the gate its own, is asked for again at the tab's.
  const KEPT_MOMENT = 'konzilo-preview-moment';
  const tell = (value) => {
    if (given.cookie) document.cookie = `${given.cookie.name}=${value}; Path=/; SameSite=Lax${given.cookie.secure ? '; Secure' : ''}`;
  };
  const tabMoment = () => {
    try {
      return sessionStorage.getItem(KEPT_MOMENT) ?? given.now;
    } catch {
      return given.asked;
    }
  };
  const keepMoment = (value) => {
    try {
      sessionStorage.setItem(KEPT_MOMENT, value);
    } catch {
      // The gate's cookie holds it alone.
    }
  };
  const address = new URL(location.href);
  const named = address.searchParams.get(given.parameter);
  if (named !== null) {
    keepMoment(named);
    address.searchParams.delete(given.parameter);
    history.replaceState(history.state, '', address.href);
  }
  if (tabMoment() !== given.asked) {
    tell(tabMoment());
    location.replace(location.href);
    return;
  }
  // The moment the gate took it to, where the one asked for is no longer on the timeline.
  keepMoment(given.chosen);
  tell(given.chosen);
  globalThis.navigation?.addEventListener('navigate', () => tell(tabMoment()));
  window.addEventListener('pageshow', (event) => {
    if (event.persisted && tabMoment() !== given.chosen) {
      tell(tabMoment());
      location.reload();
    }
  });

  // Where its place is kept, how far from the window's edges it starts, how far an arrow key moves
  // it, four times as far with Shift, how far past an edge it is pushed to tuck away, and how far a
  // press moves before it is a drag, in CSS pixels.
  const KEPT = 'konzilo-preview-toolbar';
  const EDGE = 16;
  const STEP = 16;
  const PAST = 32;
  const STARTS = 4;

  const host = document.createElement('konzilo-preview-toolbar');
  const root = host.attachShadow({ mode: 'open' });
  const make = (name, attributes = {}, ...children) => {
    const element = document.createElement(name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    element.append(...children);
    return element;
  };
  const style = make('style');
  style.textContent = `
:host { all: initial; }
[hidden] { display: none !important; }
.frame { position: fixed; z-index: 2147483647; font: 14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; color: #f8fafc; }
.bar { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 10px; box-sizing: border-box; width: max-content; max-width: calc(100vw - 16px); padding: 4px 14px 4px 4px; background: #1e293b; border-radius: 8px; box-shadow: 0 4px 16px rgb(0 0 0 / 0.35); touch-action: none; user-select: none; -webkit-user-select: none; cursor: grab; }
.bar.dragged { cursor: grabbing; }
.bar.tucking { opacity: 0.6; }
button { margin: 0; padding: 0; border: 0; background: none; color: inherit; font: inherit; cursor: inherit; }
.grip { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 6px; }
.says { display: flex; align-items: center; gap: 6px; }
.says::before { content: ""; flex: none; width: 8px; height: 8px; border-radius: 50%; background: #94a3b8; }
.says[data-tone="published"]::before { background: #4ade80; }
.says[data-tone="draft"]::before { background: #fbbf24; }
.says[data-tone="scheduled"]::before { background: #60a5fa; }
a { color: #bfdbfe; text-decoration: underline; white-space: nowrap; cursor: pointer; }
.moment { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; }
select { max-width: 12rem; margin: 0; padding: 2px 4px; border: 1px solid #64748b; border-radius: 4px; background: #0f172a; color: inherit; font: inherit; cursor: pointer; }
.show { padding: 2px 8px; border-radius: 4px; background: #334155; cursor: pointer; }
.waiting { flex-basis: 100%; max-width: 32rem; padding: 0 0 4px 36px; font-size: 13px; }
.waiting ul { margin: 2px 0 0; padding-left: 18px; }
.coming { flex-basis: 100%; max-width: 32rem; padding: 0 0 4px 36px; font-size: 13px; }
.coming ul { margin: 2px 0 0; padding-left: 18px; }
.coming a { white-space: normal; }
.coming a[aria-current="page"] { font-weight: 700; }
.tab { display: grid; place-items: center; width: 24px; height: 48px; background: #1e293b; box-shadow: 0 4px 16px rgb(0 0 0 / 0.35); cursor: pointer; }
.tab[data-edge="left"] { border-radius: 0 8px 8px 0; }
.tab[data-edge="right"] { border-radius: 8px 0 0 8px; }
.tab[data-edge="right"] svg { transform: scaleX(-1); }
:focus-visible { outline: 2px solid #93c5fd; outline-offset: 2px; }
@media (forced-colors: active) { .bar, .tab { border: 1px solid CanvasText; } }
@media print { .frame { display: none; } }
`;
  const icon = (markup) => {
    const holder = make('span', { 'aria-hidden': 'true' });
    holder.innerHTML = markup;
    return holder.firstChild;
  };
  const hint = make('span', { id: 'hint', hidden: '' }, given.hint);
  const grip = make('button', { type: 'button', class: 'grip', 'aria-label': given.move, 'aria-describedby': 'hint' },
    icon('<svg width="12" height="18" viewBox="0 0 12 18" fill="currentColor" aria-hidden="true"><circle cx="3" cy="3" r="1.5"/><circle cx="9" cy="3" r="1.5"/><circle cx="3" cy="9" r="1.5"/><circle cx="9" cy="9" r="1.5"/><circle cx="3" cy="15" r="1.5"/><circle cx="9" cy="15" r="1.5"/></svg>'));
  // A moment in the language's own form, in the reader's time zone, which it names.
  const MOMENT = { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' };
  const status = given.moment === null ? given.says : given.says.replace('{moment}', new Date(given.moment).toLocaleString(given.language, MOMENT));
  const says = make('span', { class: 'says', 'data-tone': given.tone }, status);
  const bar = make('div', { class: 'bar' }, grip, says);
  if (given.link) {
    const link = make('a', { class: 'edit', href: given.link.href, draggable: 'false' }, given.link.text);
    bar.append(link);
  }
  // The timeline, each moment in the reader's own form and time zone, named, with what goes out
  // then; a moment chosen is shown by its button, so that the keys that move through the list
  // take the reader nowhere.
  const choice = make('select', { id: 'moment' }, ...given.moments.map(({ value, at, label }) => {
    const option = make('option', { value }, at === null ? label : label.replace('{moment}', new Date(at).toLocaleString(given.language, MOMENT)));
    option.selected = value === given.chosen;
    return option;
  }));
  const showMoment = make('button', { type: 'button', class: 'show' }, given.showMoment);
  showMoment.addEventListener('click', () => {
    keepMoment(choice.value);
    tell(choice.value);
    location.reload();
  });
  bar.append(make('span', { class: 'moment' }, make('label', { for: 'moment' }, given.momentLabel), choice, showMoment));
  // The posts that wait off the timeline, each with what it waits for, each moment in the reader's
  // own form and time zone, named.
  if (given.waiting.length > 0) {
    const filled = (words) => words.replace(/\{at:([^}]+)\}/g, (_, at) => new Date(at).toLocaleString(given.language, MOMENT));
    bar.append(make('div', { class: 'waiting' },
      make('span', { id: 'waiting' }, given.waitingLabel),
      make('ul', { 'aria-labelledby': 'waiting' }, ...given.waiting.map((words) => make('li', {}, filled(words))))));
  }
  // The post's coming versions, each a link to the page with it, a scheduled one by its moment in
  // the reader's own form and time zone, named, the one the page is shown with marked as the
  // current one; and, where one was asked for, the way back to the page without it.
  if (given.versions.length > 0) {
    const entry = ({ href, label, at, current }) => make('a', { href, draggable: 'false', ...(current ? { 'aria-current': 'page' } : {}) }, at === null ? label : label.replace('{moment}', new Date(at).toLocaleString(given.language, MOMENT)));
    bar.append(make('div', { class: 'coming' },
      make('span', { id: 'coming' }, given.versionsLabel),
      make('ul', { 'aria-labelledby': 'coming' }, ...given.versions.map((one) => make('li', {}, entry(one)))),
      ...(given.without ? [make('a', { class: 'without', href: given.without.href, draggable: 'false' }, given.without.text)] : [])));
  }
  const tab = make('button', { type: 'button', class: 'tab', 'aria-label': given.show, hidden: '' },
    icon('<svg width="8" height="14" viewBox="0 0 8 14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M1 1l6 6-6 6"/></svg>'));
  const frame = make('div', { class: 'frame', role: 'region', 'aria-label': given.label, lang: given.language }, bar, tab, hint);
  root.append(style, frame);
  document.body.append(host);

  // Where it stands, as it is kept: one of `left` and `right` and one of `top` and `bottom`, each
  // its distance from that edge of the window, the nearer, so that it stays by its corner as the
  // window changes; and `tucked`, the edge it is tucked into, or null.
  const STARTING = { right: EDGE, bottom: EDGE, tucked: null };
  const distance = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  const valid = (kept) => kept !== null && typeof kept === 'object' && distance(kept.top) !== distance(kept.bottom)
    && (['left', 'right'].includes(kept.tucked) || ((kept.tucked ?? null) === null && distance(kept.left) !== distance(kept.right)));
  let place = STARTING;
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT));
    if (valid(kept)) place = kept;
  } catch {
    // No storage, or nothing usable in it: it starts where it starts.
  }
  const keep = () => {
    try {
      localStorage.setItem(KEPT, JSON.stringify(place));
    } catch {
      // It stays where it is on this page.
    }
  };

  const windowSize = () => ({ width: document.documentElement.clientWidth, height: document.documentElement.clientHeight });
  const within = (value, most) => Math.max(0, Math.min(value, Math.max(0, most)));
  const shown = () => (place.tucked ? tab : bar);

  // The window's edges by `place`, each distance kept to what leaves the bar or the tab in view.
  const draw = () => {
    bar.hidden = Boolean(place.tucked);
    tab.hidden = !place.tucked;
    if (place.tucked) tab.dataset.edge = place.tucked;
    const { width, height } = windowSize();
    const size = shown().getBoundingClientRect();
    const across = place.tucked ? { [place.tucked]: 0 } : distance(place.left) ? { left: within(place.left, width - size.width) } : { right: within(place.right, width - size.width) };
    const along = distance(place.top) ? { top: within(place.top, height - size.height) } : { bottom: within(place.bottom, height - size.height) };
    for (const side of ['left', 'right', 'top', 'bottom']) {
      const value = across[side] ?? along[side];
      frame.style[side] = value === undefined ? '' : `${value}px`;
    }
  };

  // The bar's top left corner, where it stands now.
  const corner = () => {
    const { left, top } = bar.getBoundingClientRect();
    return { x: left, y: top };
  };

  // The bar at a corner, kept from its nearer edges.
  const settleAt = ({ x, y }) => {
    const { width, height } = windowSize();
    const size = bar.getBoundingClientRect();
    const left = within(x, width - size.width);
    const top = within(y, height - size.height);
    place = {
      ...(left + size.width / 2 <= width / 2 ? { left } : { right: Math.max(0, width - size.width - left) }),
      ...(top + size.height / 2 <= height / 2 ? { top } : { bottom: Math.max(0, height - size.height - top) }),
      tucked: null,
    };
    draw();
    keep();
  };

  // Tucked into an edge, the tab as far from the top or the bottom as the bar stood; and back from
  // it, a little way from that edge. The focus goes along with what it was on.
  const holdsFocus = () => root.activeElement !== null && root.activeElement !== undefined;
  const tuck = (edge) => {
    const focused = holdsFocus();
    const { y } = corner();
    const { height } = windowSize();
    const size = bar.getBoundingClientRect();
    place = { ...(y + size.height / 2 <= height / 2 ? { top: y } : { bottom: Math.max(0, height - size.height - y) }), tucked: edge };
    draw();
    keep();
    if (focused) tab.focus();
  };
  const bringBack = () => {
    const focused = holdsFocus();
    const { tucked: edge, ...along } = place;
    place = { [edge]: EDGE, ...along, tucked: null };
    draw();
    keep();
    if (focused) grip.focus();
  };
  tab.addEventListener('click', bringBack);

  // Whether a bar dragged so that its left side would be at `x`, by a pointer at `pointer`, is
  // pushed past an edge, and which: by a little way past it, or against it by a pointer that has
  // gone as far as the window goes, as a mouse does in a window as wide as the screen.
  const pushedPast = (x, pointer) => {
    const { width } = windowSize();
    const size = bar.getBoundingClientRect();
    if (x < -PAST || (x < 0 && pointer <= 1)) return 'left';
    if (x + size.width > width + PAST || (x + size.width > width && pointer >= width - 1)) return 'right';
    return null;
  };

  // A drag, by a mouse, a finger or a pen, which starts once a press on the bar has moved a little,
  // wherever the pointer then is, so that a click or a tap on the link still follows it. A press
  // on a control of the bar's own, but for its handle, is the control's, and starts none: a
  // drop-down's own list takes the release of the press that opened it, which the page never
  // hears. A move with no button down ends a press, as a cancel does, should its release have
  // gone unheard all the same; and Escape ends a press or a drag, and puts the bar back where it
  // stood when the press began, as a drag is cancelled in an operating system and on the web.
  const CONTROLS = 'select, input, button';
  let press = null;
  let dragged = false;
  const listeners = () => [['pointermove', moved], ['pointerup', released], ['pointercancel', released], ['keydown', cancelled]];
  const ended = () => {
    const was = press;
    press = null;
    for (const [type, listener] of listeners()) window.removeEventListener(type, listener, true);
    bar.classList.remove('dragged', 'tucking');
    return was;
  };
  const moved = (event) => {
    if (press === null || event.pointerId !== press.id) return;
    if (event.buttons === 0) {
      released(event);
      return;
    }
    const dx = event.clientX - press.from.x;
    const dy = event.clientY - press.from.y;
    if (!press.dragging) {
      if (Math.hypot(dx, dy) < STARTS) return;
      press.dragging = true;
      // Held by the bar, so that the drag goes on wherever the pointer goes, and ends on the bar.
      // A pointer no longer down cannot be held, and the drag goes on as far as the window's.
      try {
        bar.setPointerCapture?.(event.pointerId);
      } catch {
        // As above.
      }
      bar.classList.add('dragged');
    }
    event.preventDefault();
    press.wanted = { x: press.at.x + dx, y: press.at.y + dy };
    press.pointer = event.clientX;
    const { width, height } = windowSize();
    const size = bar.getBoundingClientRect();
    frame.style.left = `${within(press.wanted.x, width - size.width)}px`;
    frame.style.top = `${within(press.wanted.y, height - size.height)}px`;
    frame.style.right = '';
    frame.style.bottom = '';
    bar.classList.toggle('tucking', pushedPast(press.wanted.x, press.pointer) !== null);
  };
  const released = (event) => {
    if (press === null || event.pointerId !== press.id) return;
    const was = ended();
    if (!was.dragging) return;
    dragged = true;
    const edge = event.type === 'pointerup' ? pushedPast(was.wanted.x, was.pointer) : null;
    if (edge) tuck(edge);
    else settleAt(corner());
  };
  // Escape: the bar back where it stood, which it is kept as until a drag ends, and the click the
  // press still ends in follows nothing.
  const cancelled = (event) => {
    if (event.key !== 'Escape' || press === null) return;
    event.preventDefault();
    event.stopPropagation();
    const was = ended();
    try {
      bar.releasePointerCapture?.(was.id);
    } catch {
      // A pointer not held.
    }
    dragged = true;
    draw();
  };
  bar.addEventListener('dragstart', (event) => event.preventDefault());
  bar.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0 || press !== null) return;
    dragged = false;
    const control = event.target.closest?.(CONTROLS);
    if (control && control !== grip) return;
    press = { id: event.pointerId, from: { x: event.clientX, y: event.clientY }, at: corner(), dragging: false, wanted: null, pointer: event.clientX };
    for (const [type, listener] of listeners()) window.addEventListener(type, listener, true);
  });
  // The click that ends a drag, or a press Escape ended, follows nothing.
  bar.addEventListener('click', (event) => {
    if (!dragged) return;
    dragged = false;
    event.preventDefault();
    event.stopPropagation();
  }, true);

  // The arrow keys on its handle move it; against the left or right edge, a step further tucks it.
  grip.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? STEP * 4 : STEP;
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (!by || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const { x, y } = corner();
    const { width } = windowSize();
    const size = bar.getBoundingClientRect();
    // Within a pixel of an edge is against it, since a bar's width need not be a whole number.
    if (by[0] < 0 && x <= 1) return tuck('left');
    if (by[0] > 0 && x + size.width >= width - 1) return tuck('right');
    return settleAt({ x: x + by[0], y: y + by[1] });
  });

  draw();
  window.addEventListener('resize', draw);
}
