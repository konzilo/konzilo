// Where the preview's gate takes a session and a draft and says where an address leads, which
// the gate and the editor share, what a page in the pane says when it has been kept from leaving,
// and how long a first page is waited for before the wait is told of as a long one. It holds
// nothing else, since the editor must not load what the gate imports.

export const SESSION_PATH = '/_konzilo/preview/session';
export const DRAFT_PATH = '/_konzilo/preview/draft';
export const HEALTH_PATH = '/_konzilo/preview/health';
export const WHERE_PATH = '/_konzilo/preview/where';
// Where the live preview's dev server draws a post of a type without an address, an insert, alone,
// its body drawn by the site's design, as the pane shows it while it is edited: below it, the
// post's content file without `.md`, `<collection>/<entry>/` (ADR 0082). The dev server answers it
// itself, never the endpoint, and no build has it.
export const INSERT_PATH = '/_konzilo/preview/insert/';

// The address of the preview's own page of the post whose content file is `file`.
export const insertAddress = (file) => `${INSERT_PATH}${file.replace(/\.md$/, '')}/`;
// Where the live preview leads to the page of a saved post, in a tab, whether or not a pane has
// shown it: below it, the post's content file without `.md`, `<collection>/<entry>/`, or
// `<collection>/<language>/<entry>/` on a site in several, which the gate sends on to the post's
// page at the moment it goes out, as what is saved stands (ADR 0032).
export const POST_PAGE_PATH = '/_konzilo/preview/post/';

// The address that leads to the page of the saved post whose content file is `file`.
export const postPageAddress = (file) => `${POST_PAGE_PATH}${file.replace(/\.md$/, '')}/`;
// Where Forgejo sends a browser back once its person has signed in to the preview's tab, which
// the seed gives the preview's OAuth client as its one address.
export const SIGN_IN_PATH = '/_konzilo/preview/sign-in';
export const STOPPED_MESSAGE = 'konzilo-preview-stopped';
// What a page in the pane says when a block of its body is clicked, and what the pane tells the
// body field of it.
export const PLACE_MESSAGE = 'konzilo-preview-place';
export const PLACE_EVENT = 'konzilo-preview-place';
// What a field tells the preview of the block it shows, and what the pane tells the page of it:
// `path`, the block's place among the body's blocks and within them, each step counted from 0 as
// the page marks its blocks, `1.0` the first block in the second, and `text`, its text.
export const SHOW_EVENT = 'konzilo-preview-show';
export const SHOW_MESSAGE = 'konzilo-preview-show';
// What a field tells the preview of the block selected in it, and what the pane tells the page of
// it, for the page to draw the line round a refused block whole while the selected block is that
// block or stands in it: `path`, as SHOW_EVENT has it, or null where no block is selected. The
// pane's message says too how much smaller than laid out the pane draws the page, `scale`, and
// the interface language its editor reads, `language`, by its catalogue's name.
export const SELECTED_EVENT = 'konzilo-preview-selected';
export const SELECTED_MESSAGE = 'konzilo-preview-selected';
// What the pane tells the page of the marks it should have, `marks`, each [mark, count, before]
// (marked-blocks.js, marksOnPage()), with each answer to a draft, and when the page says it is
// there: the page draws them (preview/refused-marks.js), since a page is drawn again only when
// what it shows changes, and its marks may change while that does not, as for a block refused
// that is drawn as it last looked, and for a second refusal in a marked block.
export const MARKED_MESSAGE = 'konzilo-preview-marked';
// What a page in the pane says once it is there to be asked to show a block, since until then the
// frame holds an empty document of the editor's own origin, and again once it has marked its
// refused blocks, for the pane to tell it which block is selected.
export const READY_MESSAGE = 'konzilo-preview-ready';
// What a page in the pane says once it is read and first drawn, and so answers to a click,
// whatever it still loads, such as a slow image: the pane's word that it waits for the page then
// goes (preview-drawn.js).
export const DRAWN_MESSAGE = 'konzilo-preview-drawn';
// What the pane tells the page in its frame as it sends the frame to another address, `to`: the page
// then lets the dev server's reloads be until it has gone, since a page that replaced itself on the
// way out would cut off the way there, and the frame would keep it (preview-redraw.js).
export const LEAVING_MESSAGE = 'konzilo-preview-leaving';
// What the pane tells the page in its frame of the last draft answered, with each answer and when the
// page says it is there: `to`, the address the frame is sent to, and which files the preview showed
// as it answered, `version`, and when, `turn`, a number that is higher the later. A page at that
// address drawn from other files before then has itself drawn again (preview/page-behind.js).
export const LATEST_MESSAGE = 'konzilo-preview-latest';
// What an address names the moment of the site's timeline it is shown at by, null being now: the
// pane's frame's, at the moment the post being edited goes out, and a tab's opened at it.
export const MOMENT_PARAMETER = 'konzilo-moment';
// What an address names the one source file by that is asked for as its post (ADR 0098), by the
// file without `.md`: a coming version's, which is then its post on that page, whatever its own
// status and moment, as the pane beside its form shows it and a tab where it is chosen in the
// toolbar; or a post's own, which is then the post whatever coming version has gone out, as the
// pane beside the post's own form shows it. An address that names none shows each post as the
// coming version that went out last by its moment.
export const VERSION_PARAMETER = 'konzilo-version';
// The address of a page with the source file `file` asked for as its post, or as it is for none.
export function shownWith(address, file) {
  if (address === null || address === undefined || file === null || file === undefined) return address ?? null;
  const url = new URL(address, 'http://preview');
  url.searchParams.set(VERSION_PARAMETER, file.replace(/\.md$/, ''));
  return `${url.pathname}${url.search}${url.hash}`;
}
// Now, as a moment is named where it is a value or a key: in an address, a tab's cookie, the
// toolbar's choice, and what the preview keeps of each moment.
export const NOW = 'now';
// What a moment is known by, null being now.
export const momentKey = (moment) => moment ?? NOW;
// What the preview shows at once is known by: a moment, the source file asked for as its post,
// `coming`, where one is, and the refused draft whose last good page stays there, `staying`, its
// source file, which its own pane alone is shown.
export const sceneKey = (moment, coming = null, staying = null) => `${momentKey(moment)}${coming === null ? '' : ` ${coming}`}${staying === null ? '' : ` staying ${staying}`}`;
// How long a page is waited for before the pane, and a tab of the live preview, say more of the
// wait: a second, the limit of a wait that keeps someone's flow of thought (Nielsen), whether the
// dev server is starting or already answers.
export const WAITS_LONG = 1000;
