// The live preview's gate (ADR 0032): the one thing the web server reaches on the preview's
// host, and it stands before anything else does. Only a browser that has shown access to the
// source through Forgejo gets past it, the pane's by the editor's credential, which may write,
// and a tab's by Forgejo's sign-in, whose person may read it, as a Reviewer does (ADR 0008),
// with a cookie for this host alone, and is asked again at intervals; nothing here holds the
// token it was shown. A session remembers whether its person may write, and only one that may
// sends a draft. Every page it shows in a tab of its own has the toolbar, which says what the
// page is built from and leads someone who may write to its form. What marks a draft's refused
// blocks (refused-marks.js) is written into every page in a frame, which its pane tells the
// blocks to mark as the draft changes, and into the page of a draft drawn with blocks of its body
// stood in for in a tab. Its answers frame for the admin host alone and are never indexed or
// shared by a cache, whatever the dev server behind it would have said.
//
// A page is shown at a moment of the site's timeline: in a tab, the one the tab has chosen, which
// its toolbar keeps in a cookie of this host's, or the one its address names, `konzilo-moment`,
// and else now; in a frame, the one its address names, the moment the post being edited goes
// out, or the one that post goes out at now, where it has left the one the address names.
// The dev server shows one moment at a time (stage.js): a page of another is answered as
// it was last drawn, where nothing it shows has changed since, and else drawn once the dev server
// shows it, a frame waiting for that and a tab told that its moment is being prepared.
//
// An address may name, beside its moment, the one source file that is asked for as its post,
// `konzilo-version` (ADR 0098): a coming version, which the page is then shown with, as the pane
// beside its form asks and a tab where it is chosen in the toolbar, or a post's own file. The dev
// server shows a moment with it apart from the moment without it, and is told neither.

import { createHash, randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { connect } from 'node:net';

import { policySource } from '../local-names.js';
import { atMoment } from '../cms/preview/client.js';
import { DRAFT_PATH, HEALTH_PATH, MOMENT_PARAMETER, momentKey, NOW, POST_PAGE_PATH, sceneKey, SESSION_PATH, SIGN_IN_PATH, VERSION_PARAMETER, WAITS_LONG, WHERE_PATH } from '../cms/preview/paths.js';
import { cookieIn } from '../cookies.js';
import { documentHeaders, documentOfAddress } from '../format/documents.js';
import { accessTo, CREDENTIAL } from '../forgejo.js';
import { withPageBehind } from './page-behind.js';
import { refusedMarksOf, withRefusedMarks } from './refused-marks.js';
import { forgejoSignIn, SIGN_IN_LASTS, STATE } from './sign-in.js';
import { previewStage } from './stage.js';
import { refusalIn, TAB_PAGES, tabPage } from './tab-page.js';
import { toolbarOf, toolbarScript, withToolbar } from './toolbar.js';

// Whether its person may still see the preview is asked again this often: in a tab by the next
// page they open, which goes through Forgejo's sign-in again, at once while they are signed in
// there, and in the pane by its next draft, which opens a session anew with the editor's
// credential.
const CHECK_EVERY = 10 * 60 * 1000;
// How long a session lasts after it was last asked, for what cannot be led to a sign-in: what a
// page asks for itself, and a frame.
const SESSION_LIFE = 60 * 60 * 1000;
// How often a page that says the preview is starting looks again, in seconds.
const LOOKS_AGAIN = 2;
// How long a start that failed is told of to the next page asked for: while someone waits for it.
const FAILURE_TOLD = 60 * 1000;
// How long a page in a tab that said the preview is starting is waited for in full at its next
// look, which its own reload makes within LOOKS_AGAIN: while someone waits for it.
const WAITED_FOR = 60 * 1000;
// A draft with its unsaved images, each at most what an original may be, in base64.
const MOST_BYTES = 64 * 1024 * 1024;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
// What the dev server answers the 404 page with, wherever nothing else answers or a rule says so.
const NOT_FOUND = new Set([404, 410]);
// As many steps of a redirect as are followed, about what a visitor's browser would take.
const MOST_STEPS = 10;
const DROPPED = new Set(['x-frame-options', 'x-content-type-options', 'content-security-policy', 'content-security-policy-report-only', 'reporting-endpoints', 'strict-transport-security', 'cache-control', 'x-robots-tag', 'set-cookie', 'connection', 'keep-alive', 'transfer-encoding']);
// What a page with the toolbar in it is asked for without, so that the dev server gives the whole
// page, unpacked, and what it says of the page it gave, which the toolbar makes another.
const ASKED_WHOLE = ['accept-encoding', 'if-none-match', 'if-modified-since'];
const OF_THE_PAGE = new Set(['content-length', 'etag', 'last-modified']);
// How many pages, each as it was last drawn at a moment, are kept for a browser that asks for
// one again while the dev server shows another.
const PAGES_KEPT = 200;

// Whether the dev server's answer at `path` is a document it serves (document-files.js): one at a
// document's address, of the type its address ends in.
function isDocument(path, status, headers) {
  const named = documentOfAddress(new URL(path, 'http://preview').pathname);
  if (named === null) return false;
  const type = new Map(documentHeaders(named.name)).get('Content-Type');
  return status === 304 || (status === 200 && (headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() === type);
}

const digest = (secret) => createHash('sha256').update(secret).digest('hex');

// What `work` gives within `ms`, or LONG once that has passed.
const LONG = Symbol('long');
const withinMoment = (work, ms) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => resolve(LONG), Math.max(0, ms));
  work.then((value) => {
    clearTimeout(timer);
    resolve(value);
  }, (error) => {
    clearTimeout(timer);
    reject(error);
  });
});

// A page asked for in a tab of its own, which may be led to a sign-in and back: not a frame's,
// and not what a page asks for itself. A browser too old to say so says it takes HTML.
const isPage = (incoming) => incoming.method === 'GET' && (incoming.headers['sec-fetch-dest'] !== undefined
  ? incoming.headers['sec-fetch-dest'] === 'document'
  : /(^|,)\s*text\/html/.test(incoming.headers.accept ?? ''));

// A path on this host to come back to, and never one a browser would read as another host's.
const pathOn = (url) => (/^\/(?![/\\])/.test(url.pathname) ? `${url.pathname}${url.search}` : '/');

// A moment as an address or the tab's cookie names it: `now`, or a moment as the intake writes
// one; anything else is taken for now.
const MOMENT_VALUE = /^(?:now|\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)$/;

// A frame's request, which the pane makes, and which no sign-in can lead anywhere.
const isFrame = (incoming) => incoming.method === 'GET' && incoming.headers['sec-fetch-dest'] === 'iframe';

// A source file as an address names the one asked for as its post: a post's or a coming version's,
// without `.md`, in its language's folder on a site in several.
const FILE_VALUE = /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+){1,2}$/;

// The path a request asks the dev server for, without the moment and the source file its address
// names, that moment, or null, and that file, as it is named, or null.
const sceneIn = (url) => {
  const asked = url.searchParams.get(MOMENT_PARAMETER);
  const file = url.searchParams.get(VERSION_PARAMETER);
  url.searchParams.delete(MOMENT_PARAMETER);
  url.searchParams.delete(VERSION_PARAMETER);
  return { path: `${url.pathname}${url.search}`, asked, file: FILE_VALUE.test(file ?? '') ? file : null };
};

async function bodyOf(incoming) {
  const parts = [];
  let size = 0;
  for await (const part of incoming) {
    size += part.length;
    if (size > MOST_BYTES) return null;
    parts.push(part);
  }
  return Buffer.concat(parts);
}

// `origin`, `adminOrigin`: this host's and the editor's. `forgejo`: where to ask what a
// credential may do with `repository`, and `forgejoOrigin` where a browser signs in to it, as
// the OAuth client `clientId`; without one, the preview is the pane's alone. `language`: the
// interface language its own pages are in. `runner`, `dev`: runner.js's and dev-server.js's.
// `waitsLong`: how long a page in a tab is waited for before it says that the preview is starting,
// as the pane says it after as long.
export function previewGate({ origin, adminOrigin, forgejo, forgejoOrigin = null, clientId = null, language = 'en', repository, runner, dev, cookieName, now = Date.now, waitsLong = WAITS_LONG, warn = console.error }) {
  const secure = new URL(origin).protocol === 'https:';
  const cookie = secure ? '__Host-konzilo-preview' : cookieName;
  // The moment a tab has chosen, which its toolbar writes, and a page's script may read.
  const momentCookie = secure ? '__Host-konzilo-preview-moment' : `${cookieName}_moment`;
  const stage = previewStage({ runner, dev });
  // Each page as it was last drawn at a moment, by the moment, the version it was drawn from and
  // its path: { status, headers, body }.
  const drawn = new Map();
  // What a page is of, or an answer to a draft (page-behind.js): the `version` of what the preview
  // shows then, null where that is not known, and when, in turn with every other, by a number that
  // is higher the later, also than any given before the preview last started.
  let lastTurn = 0;
  const ofNow = (version) => {
    lastTurn = Math.max(lastTurn + 1, now());
    return { version, turn: lastTurn };
  };
  // A browser's own sign-in, one cookie for each, so that tabs that sign in at once keep theirs; a
  // `__Host-` name would have to be for every path. `state` is one the gate gave (STATE).
  const signInCookie = (state) => `${secure ? '__Secure-konzilo-preview-sign-in' : `${cookieName}_sign_in`}_${state.slice(0, 12)}`;
  // A cookie for this host alone, which no page's script reads and no other site's page sends, at
  // `path`, for `lasts` milliseconds, and ended where that is none.
  const cookieOf = (name, value, { path = '/', lasts }) => [`${name}=${value}`, `Path=${path}`, 'HttpOnly', 'SameSite=Lax', `Max-Age=${lasts / 1000}`, ...(secure ? ['Secure'] : [])].join('; ');
  const signIn = clientId && forgejoOrigin ? forgejoSignIn({ forgejo, forgejoOrigin, clientId, redirectUri: `${origin}${SIGN_IN_PATH}`, now }) : null;
  const sessions = new Map();
  // The pages in a tab that said the preview is starting since they took more than `waitsLong`,
  // each by its session, moment and path, and when: each is waited for in full at its next look.
  const waitedOnce = new Map();
  // When the dev server last failed to start, while a page waiting for it may tell of it.
  let failedAt = null;
  // The editor, as this host's policy names what may frame it (local-names.js).
  const framedBy = policySource(adminOrigin);
  const own = {
    'X-Robots-Tag': 'noindex, nofollow',
    'Cache-Control': 'private, no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': `frame-ancestors ${framedBy}`,
  };
  // A document keeps what the dev server gives it, its type, its name and its ETag, as the public
  // site serves it (ADR 0051), under the gate's own headers, its policy a bare sandbox, so that
  // script in it never runs in this host's origin, framed for the editor alone.
  const ownFor = (path, status, headers) => (isDocument(path, status, headers) ? { ...own, 'Content-Security-Policy': `sandbox; frame-ancestors ${framedBy}` } : own);
  const forTheEditor = { 'Access-Control-Allow-Origin': adminOrigin, 'Access-Control-Allow-Credentials': 'true', Vary: 'Origin' };

  const answer = (outgoing, status, value, headers = {}) => {
    outgoing.writeHead(status, { ...own, 'Content-Type': 'application/json; charset=utf-8', ...headers });
    outgoing.end(`${JSON.stringify(value)}\n`);
  };

  // One of the preview's own pages, which loads nothing and runs nothing, but the toolbar where
  // it is given, allowed by its hash.
  const page = (outgoing, status, which, { again, refresh, values, items, toolbar = null, headers = {} } = {}) => {
    const script = toolbar === null ? null : toolbarScript(toolbar);
    const scripts = script === null ? '' : ` script-src 'sha256-${createHash('sha256').update(script).digest('base64')}';`;
    outgoing.writeHead(status, {
      ...own,
      'Content-Security-Policy': `default-src 'none';${scripts} style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors ${framedBy}`,
      'Content-Type': 'text/html; charset=utf-8',
      ...headers,
    });
    outgoing.end(tabPage(which, language, { again, refresh, values, items, script }));
  };
  // One of them that says the preview is starting, or preparing a moment, and loads itself again
  // a little later, as its Retry-After says too.
  const looksAgain = (outgoing, which, headers = {}) => page(outgoing, 503, which, { refresh: LOOKS_AGAIN, headers: { ...headers, 'Retry-After': String(LOOKS_AGAIN) } });

  // What the page at `path` is built from, as `read` asks the runner, or null where the runner
  // cannot say, which is told of: the page is shown either way, as one not edited in one place,
  // since a browser that asked for it would otherwise wait for an answer that never comes.
  const builtOf = (path, read) => {
    try {
      return read();
    } catch (error) {
      warn(`The preview could not tell what the page at ${path} is built from: ${error.message}`);
      return null;
    }
  };

  // A page asked for in a tab of its own shows what is saved: the preview reads it first, and
  // goes on with what it has where that breaks. Gives what the page at `path` is built from, as
  // the runner's at() gives it: a saved post it refuses is shown in place of a page. A frame keeps
  // the last good page, which its pane names the refusal above.
  const readSaved = async () => {
    try {
      await runner.refresh();
    } catch (error) {
      warn(`The preview could not read what is saved: ${error.message}`);
    }
  };

  // The moment asked for, as the timeline has it, and the source file asked for as its post, `file`,
  // as the runner holds it, with no draft's last good page, which its own pane alone is shown
  // (paneScene()).
  const sceneAsked = (asked, file) => ({ moment: runner.moment(asked), coming: file === null ? null : runner.coming(file), staying: null });
  // The same with their run brought up to what is read: its version, or null where that breaks,
  // which is told of.
  const sceneOf = async (asked, file = null) => preparedAt(sceneAsked(asked, file));
  const preparedAt = async ({ moment, coming, staying = null }) => {
    try {
      return { moment, coming, staying, version: await runner.prepare(moment, coming, staying) };
    } catch (error) {
      warn(`The preview could not prepare the site at ${sceneKey(moment, coming, staying)}: ${error.message}`);
      return { moment, coming, staying, version: null };
    }
  };

  // The dev server, started where it is not running, with nobody waiting for it here.
  const start = () => dev.ensure().catch((error) => {
    failedAt = now();
    warn(`The preview did not start: ${error.message}`);
  });

  // A page asked for while the dev server is not ready: it starts, and a page that says so looks
  // again until it is, or says that it did not start, once, with a link to try again.
  const starting = (incoming, outgoing) => {
    const failed = failedAt !== null && now() - failedAt < FAILURE_TOLD;
    failedAt = null;
    if (failed) return page(outgoing, 503, TAB_PAGES.notStarted, { again: pathOn(new URL(incoming.url, origin)) });
    start();
    return looksAgain(outgoing, TAB_PAGES.starting);
  };

  // To Forgejo's sign-in, to come back to the page asked for.
  const toSignIn = (incoming, outgoing) => {
    const { location, state } = signIn.start(pathOn(new URL(incoming.url, origin)));
    outgoing.writeHead(303, { ...own, Location: location, 'Set-Cookie': cookieOf(signInCookie(state), state, { path: SIGN_IN_PATH, lasts: SIGN_IN_LASTS }) });
    outgoing.end();
  };

  // The session a request holds, { key, fresh, writes }, where `fresh` says that it was asked
  // within the interval and `writes` that its person may write to the source, or null.
  const sessionIn = (incoming) => {
    const secret = cookieIn(incoming, cookie);
    if (!secret) return null;
    const key = digest(secret);
    const held = sessions.get(key);
    if (held === undefined || held.checked + SESSION_LIFE <= now()) return null;
    return { key, fresh: held.checked + CHECK_EVERY > now(), writes: held.writes };
  };
  const hasSession = (incoming) => sessionIn(incoming) !== null;

  // A new session, as the cookie that holds it, in place of any the request holds, for someone
  // who `writes` to the source or reads it alone. Someone has opened an entry or a page: the
  // first page is seconds away, not the time it takes to start.
  const opened = (incoming, writes) => {
    const held = sessionIn(incoming);
    if (held) sessions.delete(held.key);
    for (const [key, { checked }] of sessions) if (checked + SESSION_LIFE <= now()) sessions.delete(key);
    const secret = randomBytes(32).toString('base64url');
    sessions.set(digest(secret), { checked: now(), writes });
    start();
    return cookieOf(cookie, secret, { lasts: SESSION_LIFE });
  };

  // No session, for someone who may no longer see the preview.
  const ended = (incoming) => {
    const held = sessionIn(incoming);
    if (held) sessions.delete(held.key);
    return cookieOf(cookie, '', { lasts: 0 });
  };

  const openSession = async (incoming, outgoing) => {
    const credential = incoming.headers.authorization ?? '';
    if (!CREDENTIAL.test(credential)) return answer(outgoing, 401, { message: 'A session needs a credential from Forgejo.' }, forTheEditor);
    let access;
    try {
      access = await accessTo({ forgejo, repository, credential });
    } catch (error) {
      warn(`The preview could not ask Forgejo: ${error.message}`);
      return answer(outgoing, 502, { message: 'Forgejo does not answer.' }, forTheEditor);
    }
    // The pane is the editor's, which a Reviewer never opens.
    if (!access.writes) return answer(outgoing, 403, { message: 'Only someone who may write to this site has a preview beside the form.' }, forTheEditor);
    // `starting`: true while the dev server is not ready, so that the pane says at once that its
    // first page waits for a start, which takes a while.
    return answer(outgoing, 200, { lasts: SESSION_LIFE, starting: !dev.ready() }, { ...forTheEditor, 'Set-Cookie': opened(incoming, true) });
  };

  // A browser back from Forgejo's sign-in: to the page it set out for, with a session, where its
  // person may see the preview, which whoever may read the source may. Whatever Forgejo gave is
  // used for that question alone. A state of another shape than the gate gives is no sign-in it
  // began, and nothing is made of it, not even the name of a cookie to end.
  const backFromSignIn = async (incoming, outgoing) => {
    const query = new URL(incoming.url, origin).searchParams;
    const state = query.get('state') ?? '';
    if (!STATE.test(state)) return page(outgoing, 400, TAB_PAGES.signInFailed, { again: '/' });
    const name = signInCookie(state);
    const used = cookieOf(name, '', { path: SIGN_IN_PATH, lasts: 0 });
    const { path, credential, unanswered } = await signIn.finish({ state, code: query.get('code'), bound: cookieIn(incoming, name) === state });
    const again = path ?? '/';
    if (!credential) return page(outgoing, unanswered ? 502 : 400, unanswered ? TAB_PAGES.forgejoDown : TAB_PAGES.signInFailed, { again, headers: { 'Set-Cookie': used } });
    let access;
    try {
      access = await accessTo({ forgejo, repository, credential });
    } catch (error) {
      warn(`The preview could not ask Forgejo: ${error.message}`);
      return page(outgoing, 502, TAB_PAGES.forgejoDown, { again, headers: { 'Set-Cookie': used } });
    }
    if (!access.reads) return page(outgoing, 403, TAB_PAGES.refused, { headers: { 'Set-Cookie': [used, ended(incoming)] } });
    outgoing.writeHead(303, { ...own, Location: path, 'Set-Cookie': [used, opened(incoming, access.writes)] });
    return outgoing.end();
  };

  const takeDraft = async (incoming, outgoing) => {
    const bytes = await bodyOf(incoming);
    if (bytes === null) return answer(outgoing, 413, { message: 'This draft is too large to preview.' }, forTheEditor);
    let draft;
    try {
      draft = JSON.parse(bytes.toString('utf8'));
    } catch {
      return answer(outgoing, 400, { message: 'A draft is JSON.' }, forTheEditor);
    }
    const problem = runner.problem(draft);
    if (problem) return answer(outgoing, 400, { message: problem }, forTheEditor);
    try {
      const shown = await runner.take(draft);
      await dev.ensure();
      // Answered once the dev server shows the draft, at its moment, with the file its page's
      // address names asked for, or its last good page, where that stays, as `due` says.
      const { file } = shown.address === null ? { file: null } : sceneIn(new URL(shown.address, origin));
      const scene = [shown.moment, file === null ? null : runner.coming(file), shown.due === undefined ? null : draft.path];
      const of = await stage.at(scene[0], async () => ofNow(runner.version(...scene)), scene[1], scene[2]);
      return answer(outgoing, 200, { ...shown, of }, forTheEditor);
    } catch (error) {
      warn(`The preview broke: ${error.stack ?? error.message}`);
      return answer(outgoing, 500, { message: 'The preview broke, and shows the last good page.' }, forTheEditor);
    }
  };

  // What the dev server is told: nothing of the session, and nothing of where it was reached.
  // `whole`: that the page is wanted whole, for the toolbar.
  const forwarded = (incoming, whole = false) => {
    const { cookie: _cookie, origin: _origin, referer: _referer, ...headers } = incoming.headers;
    if (whole) for (const name of ASKED_WHOLE) delete headers[name];
    const others = (incoming.headers.cookie ?? '').split(';').map((pair) => pair.trim()).filter((pair) => pair !== '' && !pair.startsWith(`${cookie}=`) && !pair.startsWith(`${momentCookie}=`));
    return { ...headers, host: `127.0.0.1:${dev.port}`, ...(others.length > 0 ? { cookie: others.join('; ') } : {}) };
  };

  // Whether the dev server's answer is a page the toolbar goes into.
  const takesToolbar = (from) => from.statusCode >= 200 && ![204, 304].includes(from.statusCode) && !REDIRECTS.has(from.statusCode)
    && /^text\/html\b/i.test(from.headers['content-type'] ?? '') && from.headers['content-encoding'] === undefined;

  // A frame that follows a redirect has left the page its editor works on, and no script in a
  // page can stop that. With nothing to show, a browser leaves the frame as it is, and nothing
  // runs again that could try the same thing.
  const keptFromFollowing = (incoming, from) => incoming.headers['sec-fetch-dest'] === 'iframe' && REDIRECTS.has(from.statusCode);

  // The dev server's answer to what a page asks for itself, as it comes.
  const pass = (incoming, outgoing) => {
    const forward = request({ host: '127.0.0.1', port: dev.port, path: incoming.url, method: incoming.method, headers: forwarded(incoming) }, (from) => {
      const kept = Object.fromEntries(Object.entries(from.headers).filter(([name]) => !DROPPED.has(name)));
      if (kept.location?.startsWith(`http://127.0.0.1:${dev.port}`)) kept.location = kept.location.slice(`http://127.0.0.1:${dev.port}`.length) || '/';
      outgoing.writeHead(from.statusCode, { ...kept, ...ownFor(incoming.url, from.statusCode, from.headers) });
      return from.pipe(outgoing);
    });
    forward.on('error', () => {
      if (outgoing.headersSent) outgoing.destroy();
      else answer(outgoing, 502, { message: 'The preview is not answering.' });
    });
    incoming.pipe(forward);
  };

  // The dev server's answer to a page at `path`, whole and unpacked: { status, headers, body }; or,
  // for a document, which may be as large as the site takes, { status, headers, stream }, its body
  // as it comes, given once the answer begins. By then the dev server has opened the file and said
  // its length (devDocuments()), and the content folder's writer puts a new file in its place rather
  // than writing into it (writeContent()), so that a moment shown after it changes nothing of what
  // it gives.
  const drawnBy = (incoming, path) => new Promise((resolve, reject) => {
    const asked = request({ host: '127.0.0.1', port: dev.port, path, method: 'GET', headers: forwarded(incoming, true) }, async (from) => {
      const headers = Object.fromEntries(Object.entries(from.headers).filter(([name]) => !DROPPED.has(name)));
      if (headers.location?.startsWith(`http://127.0.0.1:${dev.port}`)) headers.location = headers.location.slice(`http://127.0.0.1:${dev.port}`.length) || '/';
      if (isDocument(path, from.statusCode, from.headers)) return resolve({ status: from.statusCode, headers, stream: from });
      const parts = [];
      try {
        for await (const part of from) parts.push(part);
      } catch (error) {
        return reject(error);
      }
      return resolve({ status: from.statusCode, headers, body: Buffer.concat(parts) });
    });
    asked.on('error', reject);
    asked.end();
  });

  // A page drawn, as the browser is answered with it: a frame kept from a redirect, and, where it
  // is HTML, a page in a tab with the toolbar `toolbarFor(status)` gives, under the headers `more`
  // too, and a page with what marks the blocks `marked`, as the runner gives them
  // (refused-marks.js): one that has any, the page of a draft drawn with blocks of its body stood
  // in for, and every page in a frame, `framed`, whose pane tells it which blocks to mark from
  // then on, and of the last draft answered, which the page holds against what it is `of` itself
  // (page-behind.js).
  const answerDrawn = (incoming, outgoing, { page: { status, headers, body, stream }, of }, { toolbarFor = null, more = {}, marked = [], framed = false } = {}) => {
    if (keptFromFollowing(incoming, { statusCode: status })) {
      stream?.destroy();
      outgoing.writeHead(204, own);
      return outgoing.end();
    }
    // A document goes on as it comes, with its own length.
    if (stream) {
      outgoing.writeHead(status, { ...headers, ...ownFor(incoming.url, status, headers), ...more });
      if (incoming.method === 'HEAD') {
        stream.destroy();
        return outgoing.end();
      }
      stream.on('error', () => outgoing.destroy());
      outgoing.on('close', () => stream.destroy());
      return stream.pipe(outgoing);
    }
    const rest = Object.fromEntries(Object.entries(headers).filter(([name]) => !OF_THE_PAGE.has(name)));
    let page = body;
    const marks = framed || marked.length > 0;
    if ((toolbarFor !== null || marks) && takesToolbar({ statusCode: status, headers })) {
      // What has it drawn again comes first, since the marks say that the page is there to be told.
      const written = framed ? withPageBehind(body.toString('utf8'), of) : body.toString('utf8');
      const withMarks = marks ? withRefusedMarks(written, refusedMarksOf({ marked, language })) : written;
      page = Buffer.from(toolbarFor === null ? withMarks : withToolbar(withMarks, toolbarFor(status)), 'utf8');
    }
    outgoing.writeHead(status, { ...rest, ...ownFor(incoming.url, status, headers), ...more, 'Content-Length': String(page.length) });
    return outgoing.end(incoming.method === 'HEAD' ? undefined : page);
  };

  const drawnKey = ({ moment, coming, staying }, version, path) => `${sceneKey(moment, coming, staying)}\n${version}\n${path}`;
  const keepDrawn = (key, page) => {
    drawn.delete(key);
    drawn.set(key, page);
    if (drawn.size > PAGES_KEPT) drawn.delete(drawn.keys().next().value);
  };

  // A page at `moment`, with `coming` asked for and the last good page of `staying`, as `version` of
  // it is drawn: as it was drawn before where the dev server shows another moment, or else drawn now
  // that it shows this one; with what it is of (ofNow()), `{ page, of }`.
  // `waits`: whether to wait for it to show this moment where it is not drawn yet; else null, for a
  // page that says it is being prepared.
  const pageAt = async (incoming, path, { moment, coming, staying = null, version, waits }) => {
    const scene = { moment, coming, staying };
    const key = version === null ? null : drawnKey(scene, version, path);
    if (key !== null && !stage.ready(moment, coming, staying) && drawn.has(key)) return { page: drawn.get(key), of: ofNow(version) };
    if (!waits && !stage.ready(moment, coming)) {
      stage.ask(moment, coming);
      return null;
    }
    return stage.at(moment, async () => {
      // Drawn from what the folder shows, which is this moment's latest version as it begins.
      const shown = runner.version(moment, coming, staying);
      const of = ofNow(shown);
      const page = await drawnBy(incoming, path);
      // A document, which may be large, is not kept: it is asked for again.
      if (shown !== null && !page.stream) keepDrawn(drawnKey(scene, shown, path), page);
      return { page, of };
    }, coming, staying);
  };

  const answerAt = (path) => new Promise((resolve, reject) => {
    const asked = request({ host: '127.0.0.1', port: dev.port, path, method: 'GET', headers: { host: `127.0.0.1:${dev.port}`, accept: 'text/html' } }, (from) => {
      from.resume();
      resolve({ status: from.statusCode, location: from.headers.location ?? null });
    });
    asked.on('error', reject);
    asked.end();
  });

  // What a visitor meets at a path of this site: { status, redirect, loop }, the status it ends
  // at, null if it does not end here, and { status, to } where it is led on: the first step's
  // status and the last step's target. A circle, or a chain as good as one, ends with `loop`.
  const leadsFrom = async (path) => {
    const inner = `http://127.0.0.1:${dev.port}`;
    const passed = new Set([path]);
    let at = path;
    let redirect = null;
    for (let step = 0; step < MOST_STEPS; step += 1) {
      const { status, location } = await answerAt(at);
      if (!REDIRECTS.has(status) || location === null) return { status, redirect, loop: false };
      const next = new URL(location, inner);
      const here = next.origin === inner || next.origin === origin;
      const to = here ? `${next.pathname}${next.search}` : next.href;
      redirect = { status: redirect?.status ?? status, to };
      if (!here) return { status: null, redirect, loop: false };
      if (passed.has(to)) break;
      passed.add(to);
      at = to;
    }
    return { status: null, redirect: null, loop: true };
  };

  const tellWhere = async (incoming, outgoing) => {
    const asked = new URL(incoming.url, origin).searchParams.get('to') ?? '';
    const path = /^\/(?![/\\])/.test(asked) ? new URL(asked, origin) : null;
    if (path === null) return answer(outgoing, 400, { message: 'This asks about a path on this site.' }, forTheEditor);
    try {
      await dev.ensure();
    } catch (error) {
      warn(`The preview did not start: ${error.message}`);
      return answer(outgoing, 503, { message: 'The preview did not start.' }, forTheEditor);
    }
    try {
      const { path: from, file } = sceneIn(path);
      const { moment, coming } = await sceneOf(new URL(incoming.url, origin).searchParams.get('moment'), file);
      return answer(outgoing, 200, await stage.at(moment, () => leadsFrom(from), coming), forTheEditor);
    } catch {
      return answer(outgoing, 502, { message: 'The preview is not answering.' }, forTheEditor);
    }
  };

  // A page asked for in a tab of its own, at the moment the tab has chosen, with what is saved
  // read first, and the toolbar. A page not drawn within a moment of being asked for says that the
  // preview is starting, as a page asked for while the dev server starts does, and loads itself
  // again, which waits for the page however long it takes, so that a page that always takes
  // longer than a moment is shown in the end.
  const inTab = async (incoming, outgoing, held) => {
    const began = performance.now();
    const url = new URL(incoming.url, origin);
    const { pathname } = url;
    const { path, asked: named, file } = sceneIn(url);
    const kept = cookieIn(incoming, momentCookie);
    const asked = MOMENT_VALUE.test(named ?? '') ? named : MOMENT_VALUE.test(kept ?? '') ? kept : NOW;
    // A moment an address names is the tab's from now on.
    const more = asked !== named ? {} : { 'Set-Cookie': [`${momentCookie}=${named}`, 'Path=/', 'SameSite=Lax', ...(secure ? ['Secure'] : [])].join('; ') };
    await readSaved();
    const { moment, coming, version } = await sceneOf(asked, file);
    const about = builtOf(pathname, () => runner.at(pathname, moment, coming));
    // The toolbar of the page the dev server answers with `status`: what it is built from, and
    // the 404 page's, the post an Admin chose for it, where nothing else answers, and the
    // timeline, with the moment shown.
    const toolbarFor = (status) => toolbarOf({
      about: about ?? (NOT_FOUND.has(status) ? builtOf(pathname, () => runner.notFoundAt(pathname, moment, coming)) : null),
      writes: held.writes,
      language,
      adminOrigin,
      timeline: runner.timeline(),
      waiting: runner.waiting(),
      moment,
      asked,
      cookie: { name: momentCookie, secure },
      coming,
      path,
    });
    // A refused coming version that is asked for is named as one, by its post's title (ADR 0098).
    const refused = about?.coming?.some((one) => one.shown) ? TAB_PAGES.versionRefused : TAB_PAGES.postRefused;
    if (about?.refusals.length > 0) return page(outgoing, 200, refused, { values: { title: about.title }, items: about.refusals.map((one) => refusalIn(language, one)), toolbar: toolbarFor(200), headers: more });
    try {
      await dev.ensure();
    } catch (error) {
      warn(`The preview did not start: ${error.message}`);
      return answer(outgoing, 503, { message: 'The preview did not start.' });
    }
    const drawing = pageAt(incoming, path, { moment, coming, version, waits: false });
    const looked = `${held.key} ${sceneKey(moment, coming)} ${path}`;
    for (const [one, at] of waitedOnce) if (at + WAITED_FOR <= now()) waitedOnce.delete(one);
    const waited = waitedOnce.delete(looked);
    const drawnPage = waited ? await drawing : await withinMoment(drawing, waitsLong - (performance.now() - began));
    if (drawnPage === LONG) {
      // Drawn all the same, and let go of.
      drawing.then((late) => late?.page.stream?.destroy(), () => {});
      waitedOnce.set(looked, now());
      return looksAgain(outgoing, TAB_PAGES.starting, more);
    }
    if (drawnPage === null) return looksAgain(outgoing, TAB_PAGES.preparing, more);
    return answerDrawn(incoming, outgoing, drawnPage, { toolbarFor, more, marked: about?.marked });
  };

  // A saved post's own address (POST_PAGE_PATH), in a tab: on to its page at the moment it goes
  // out, as what is saved stands, read first; its refusal, where the site cannot publish it and its
  // page has no address at all; or a page that says the preview holds no such post. A coming
  // version's own address leads to its post's page with that version, which the address the runner
  // gives names (ADR 0098).
  const toPostPage = async (incoming, outgoing) => {
    const below = new URL(incoming.url, origin).pathname.slice(POST_PAGE_PATH.length).replace(/\/$/, '').split('/');
    const missing = () => page(outgoing, 404, TAB_PAGES.postMissing);
    if (below.length < 2 || below.length > 3 || !below.every((part) => /^[A-Za-z0-9_-]+$/.test(part))) return missing();
    await readSaved();
    let found;
    try {
      found = await runner.postPage(`${below.join('/')}.md`);
    } catch (error) {
      warn(`The preview could not find the page of ${below.join('/')}: ${error.message}`);
      found = null;
    }
    if (found?.address) {
      outgoing.writeHead(303, { ...own, Location: atMoment(found.address, momentKey(found.moment)) });
      return outgoing.end();
    }
    if (found?.refusals.length > 0) return page(outgoing, 200, TAB_PAGES.postRefused, { values: { title: found.title }, items: found.refusals.map((one) => refusalIn(language, one)) });
    return missing();
  };

  // The moment, and the source file asked for as its post, that a frame's page at `pathname`, the
  // pane's, is shown at, whose address names the moment `asked` and the file `file`: those its post
  // goes out at as its draft now stands, or its last good page stays at, `staying` then being the
  // draft's own file, since the dev server has
  // the page drawn again at its old address before the pane hears that its draft has another moment,
  // at which the page may be nowhere; or, for a page no pane was given, those its address names.
  const paneScene = async (pathname, asked, file) => {
    const scene = sceneAsked(asked, file);
    try {
      return await runner.pane(pathname, asked, scene.coming) ?? scene;
    } catch (error) {
      warn(`The preview could not tell when the post of the page at ${pathname} goes out: ${error.message}`);
      return scene;
    }
  };

  // A frame's page, the pane's, in the scene its post is shown in (paneScene()), which it waits for,
  // with what marks its refused blocks: those the draft it is the page of has now, and those its
  // pane tells it later.
  const inFrame = async (incoming, outgoing) => {
    const url = new URL(incoming.url, origin);
    const { pathname } = url;
    const { path, asked, file } = sceneIn(url);
    for (;;) {
      const { moment, coming, staying, version } = await preparedAt(await paneScene(pathname, asked, file));
      const drawnPage = await pageAt(incoming, path, { moment, coming, staying, version, waits: true });
      // Not found, and its post was moved while the page waited to be drawn: drawn at the moment it
      // has now.
      if (NOT_FOUND.has(drawnPage.page.status)) {
        const moved = await paneScene(pathname, asked, file);
        if (sceneKey(moved.moment, moved.coming, moved.staying) !== sceneKey(moment, coming, staying)) continue;
      }
      return answerDrawn(incoming, outgoing, drawnPage, { marked: builtOf(pathname, () => runner.at(pathname, moment, coming, staying))?.marked, framed: true });
    }
  };

  return {
    async request(incoming, outgoing) {
      const { pathname } = new URL(incoming.url, origin);
      if (pathname === HEALTH_PATH) return answer(outgoing, 200, { message: 'The gate stands.' });
      if (pathname === SIGN_IN_PATH && signIn) {
        if (incoming.method !== 'GET') return answer(outgoing, 405, { message: 'This takes GET alone.' }, { Allow: 'GET' });
        return backFromSignIn(incoming, outgoing);
      }
      if (pathname === WHERE_PATH) {
        if (incoming.headers.origin !== adminOrigin) return answer(outgoing, 403, { message: 'Only the editor asks this.' });
        if (incoming.method !== 'GET') return answer(outgoing, 405, { message: 'This takes GET alone.' }, { ...forTheEditor, Allow: 'GET' });
        if (!hasSession(incoming)) return answer(outgoing, 401, { message: 'This preview\'s session has ended.' }, forTheEditor);
        return tellWhere(incoming, outgoing);
      }
      if (pathname === SESSION_PATH || pathname === DRAFT_PATH) {
        if (incoming.headers.origin !== adminOrigin) return answer(outgoing, 403, { message: 'Only the editor asks this.' });
        if (incoming.method === 'OPTIONS') {
          outgoing.writeHead(204, { ...own, ...forTheEditor, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '600' });
          return outgoing.end();
        }
        if (incoming.method !== 'POST') return answer(outgoing, 405, { message: 'This takes POST alone.' }, { ...forTheEditor, Allow: 'POST, OPTIONS' });
        if (pathname === SESSION_PATH) return openSession(incoming, outgoing);
        const held = sessionIn(incoming);
        if (!held?.fresh) return answer(outgoing, 401, { message: 'This preview\'s session has ended.' }, forTheEditor);
        if (!held.writes) return answer(outgoing, 403, { message: 'Only someone who may write to this site sends a draft.' }, forTheEditor);
        return takeDraft(incoming, outgoing);
      }
      const held = sessionIn(incoming);
      if (signIn && isPage(incoming) && !held?.fresh) return toSignIn(incoming, outgoing);
      if (!held) return answer(outgoing, 403, { message: 'This preview is for the site\'s Admins, Editors and Reviewers.' });
      const sends = incoming.method === 'POST' && pathname.startsWith('/_konzilo/');
      if (incoming.method !== 'GET' && incoming.method !== 'HEAD' && !sends) return answer(outgoing, 405, { message: 'A preview only shows pages.' }, { Allow: 'GET, HEAD' });
      if (isPage(incoming) && !dev.ready()) return starting(incoming, outgoing);
      if (isPage(incoming) && pathname.startsWith(POST_PAGE_PATH)) return toPostPage(incoming, outgoing);
      if (isPage(incoming)) return inTab(incoming, outgoing, held);
      try {
        await dev.ensure();
      } catch (error) {
        warn(`The preview did not start: ${error.message}`);
        return answer(outgoing, 503, { message: 'The preview did not start.' });
      }
      if (isFrame(incoming)) return inFrame(incoming, outgoing);
      return pass(incoming, outgoing);
    },

    // A dev server's reloads come through a WebSocket, behind the same session.
    upgrade(incoming, socket, head) {
      // A cookie goes along with a socket from anywhere, so it must be this host's own page.
      if (!hasSession(incoming) || incoming.headers.origin !== origin) {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
        return;
      }
      dev.ensure().then(() => {
        const upstream = connect(dev.port, '127.0.0.1', () => {
          const lines = Object.entries(forwarded(incoming)).flatMap(([name, value]) => (Array.isArray(value) ? value : [value]).map((one) => `${name}: ${one}`));
          upstream.write(`${incoming.method} ${incoming.url} HTTP/1.1\r\n${lines.join('\r\n')}\r\n\r\n`);
          if (head.length > 0) upstream.write(head);
          socket.pipe(upstream);
          upstream.pipe(socket);
        });
        const end = () => {
          upstream.destroy();
          socket.destroy();
        };
        upstream.on('error', end);
        socket.on('error', end);
      }, () => socket.destroy());
    },
  };
}
