// What an Admin's *Design* page asks of the service in its role for editors (ADR 0100): which design
// the site has and which it had before, with when and by whom, and how far the one it has is on its
// way to visitors; to import a design; to export the one there is; and to bring back the one before.
// To an Admin alone, an Editor told only that, and whoever may not write nothing. The service reads
// the source by its own credential, which can do nothing else, and each save is made by the Admin's,
// so that it is the Admin's own in the history and Forgejo itself holds them to what they may do.
//
//   GET  /_konzilo/design                   { now, before, build, most }
//   POST /_konzilo/design/import?file=…     a zip or a design's file, as it is: { saved }
//   GET  /_konzilo/design/export            the zip
//   POST /_konzilo/design/previous          { from }, the commit of the design that stood: { saved }
//
// A design that is refused, and a save that is, is answered 422 with its `refusals`, each by name and
// values, and nothing is saved. `now` and `before` are { standard: true } for Konzilo's default design
// as it stood before any import, else { file, at, by, commit }, with `standard` where the save brought
// the default design back; `before` is null where there was no other.
//
// A design is unpacked, checked and saved in memory, so one is saved at a time: another meanwhile is
// answered 409 `{ busy: true }`, once its file has been sent and thrown away, since a browser still
// sending reads no answer. An export waits for its turn.

import { DESIGN_FOLDER, designStore } from '../design/store.js';
import { isCoreAccount } from '../people.js';
import { answerJson, answerMethods, asAdmin, jsonOf } from './answers.js';
import { bodyOfLength, refuseTooLarge } from './request-body.js';

export const DESIGN_PAGE_PATH = '/_konzilo/design';

const METHODS = { '': ['GET'], '/import': ['POST'], '/export': ['GET'], '/previous': ['POST'] };
// The largest file a design may come in, 50 MB, in thousands, as every size the editor says is counted.
// A zip is unpacked to about as much at most (src/design/zip.js).
const LARGEST_FILE = 50_000_000;
// The most a request to bring a design back takes, as JSON.
const PREVIOUS_LIMIT = 1024;
// How long a save waits while a backup holds the saves, which is a few seconds, as the web server has
// a save to Forgejo wait, and how often it looks.
const HELD_AT_MOST = 90_000;
const HELD_STEP = 250;
// How many answers about who saved a design, and about which commits a build held, are remembered.
const REMEMBERED = 100;

const remember = (map, key, value) => {
  if (map.size >= REMEMBERED) map.clear();
  map.set(key, value);
};

// The page's answers. `site()`: the site description in use, as checked, or null. `record()`: the
// last build's record, as record.js reads it. `accountsOf(commits)`: who pushed each of the commits,
// { sha, date }, as revisions.js gives it. `adminOf(credential)`: as answers.js's asAdmin() takes it.
// `personOf(credential)`: who asks, { name }, or null. `purging()`: whether an Admin's purge waits or
// runs. `held()`: whether a backup or an update holds the saves. `most`: the most bytes a design's
// file may have.
//
// Gives { owns(pathname), answer(incoming, outgoing, pathname, searchParams) }.
export function designPage({ forgejo, repository, token, site = () => null, record = () => null, accountsOf, adminOf, personOf, purging = () => false, held = () => false, most = LARGEST_FILE, sleep = (ms) => new Promise((go) => setTimeout(go, ms)), get = fetch, warn = console.error }) {
  // Forgejo as a save reaches it: once nothing holds the saves.
  const unheld = async (address, init) => {
    for (let waited = 0; init?.method === 'POST' && held(); waited += HELD_STEP) {
      if (waited >= HELD_AT_MOST) throw Object.assign(new Error('the saves were held for too long'), { held: true });
      await sleep(HELD_STEP);
    }
    return get(address, init);
  };
  const designs = (credential) => designStore({ forgejo, repository, token: credential, images: site()?.images ?? null, paused: purging, get: unheld });
  const asService = () => designs(token);
  const asAsker = (incoming) => designs(incoming.headers.authorization.replace(/^\S+ /, ''));

  // One at a time, in the order they came.
  let last = Promise.resolve();
  const inTurn = (work) => {
    const done = last.then(work);
    last = done.catch(() => {});
    return done;
  };
  let saving = false;

  // Who saved a design by a commit made here, until Forgejo's feed has recorded the push.
  const savedHere = new Map();
  const whoSaved = async ({ commit, by, at }) => {
    const { account, moment } = (await accountsOf([{ sha: commit, date: at }]))[commit];
    if (account === null) return { at: moment, by: savedHere.get(commit) ?? null };
    // The command's saves are a machine account's, whose message says who asked for them. Of anyone
    // else's push a message is no more than what they wrote (ADR 0008).
    return { at: moment, by: isCoreAccount(account.login) ? by : account.name };
  };
  const named = async (design) => (design?.commit === undefined ? design : { ...design, ...await whoSaved(design) });

  // Whether the source as `head` left it holds the commit `commit`.
  const heldIn = new Map();
  const holds = async (head, commit) => {
    if (head === commit) return true;
    const key = `${head} ${commit}`;
    if (heldIn.has(key)) return true;
    const answer = await get(`${forgejo}/api/v1/repos/${repository}/commits?sha=${encodeURIComponent(commit)}&not=${encodeURIComponent(head)}&limit=1&stat=false&verification=false&files=false`, { headers: { authorization: `token ${token}` } });
    // A commit of a build's from before a purge is in no history.
    const missing = answer.ok ? await answer.json() : [null];
    if (!answer.ok) await answer.arrayBuffer().catch(() => {});
    if (missing.length === 0) remember(heldIn, key, true);
    return missing.length === 0;
  };

  // How far the design saved by `commit` is on its way to visitors, `{ state }`: `live`, `building`,
  // `unconfirmed` while Forgejo has not yet said that an Admin saved it, `refused` with the build's
  // `refusals`, or `failed` with the `reason` no release could be made for.
  const buildOf = async (commit) => {
    const { source = null, release = null, reason = null, refusals = [], unconfirmed = [] } = record() ?? {};
    if (source === null || !await holds(source, commit)) return { state: 'building' };
    const ofDesign = ({ file }) => typeof file === 'string' && file.startsWith(`${DESIGN_FOLDER}/`);
    if (refusals.some(ofDesign)) return { state: 'refused', refusals: refusals.filter(ofDesign) };
    if (unconfirmed.some(ofDesign)) return { state: 'unconfirmed' };
    if (release?.source && await holds(release.source, commit)) return { state: 'live' };
    return reason === null ? { state: 'building' } : { state: 'failed', reason };
  };

  const shown = async () => {
    const { now, before } = await asService().standingDesign();
    return { now: await named(now), before: await named(before), build: now.commit === undefined ? null : await buildOf(now.commit), most };
  };

  // Saves by `save(designs)`, one at a time, and answers with what came of it.
  const saves = async (incoming, outgoing, save) => {
    const person = await personOf(incoming.headers.authorization);
    const { refusals, saved } = await save(asAsker(incoming));
    if (refusals) return answerJson(outgoing, 422, { refusals });
    if (saved.commit !== null && person !== null) remember(savedHere, saved.commit, person.name);
    return answerJson(outgoing, 200, { saved });
  };

  const answers = {
    '': async (incoming, outgoing) => {
      incoming.resume();
      return answerJson(outgoing, 200, await shown());
    },
    '/import': async (incoming, outgoing, searchParams) => {
      if (saving) {
        incoming.resume();
        if (!incoming.readableEnded) await new Promise((go) => ['end', 'close'].forEach((event) => incoming.once(event, go)));
        return answerJson(outgoing, 409, { busy: true });
      }
      saving = true;
      try {
        const length = Number(incoming.headers['content-length']);
        if (!Number.isSafeInteger(length)) {
          incoming.resume();
          return answerJson(outgoing, 411, {});
        }
        if (length > most) return refuseTooLarge(incoming, outgoing);
        return await inTurn(() => saves(incoming, outgoing, async (store) => store.importDesign(await bodyOfLength(incoming, length), { file: searchParams.get('file') ?? undefined })));
      } finally {
        saving = false;
      }
    },
    '/export': async (incoming, outgoing) => {
      incoming.resume();
      const { refusals, file, bytes } = await inTurn(() => asService().exportDesign());
      if (refusals) return answerJson(outgoing, 422, { refusals });
      outgoing.writeHead(200, { 'content-type': 'application/zip', 'content-length': bytes.length, 'content-disposition': `attachment; filename="${file}"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      return outgoing.end(bytes);
    },
    '/previous': async (incoming, outgoing) => {
      const asked = await jsonOf(incoming, outgoing, PREVIOUS_LIMIT);
      if (asked === undefined) return undefined;
      if (saving) return answerJson(outgoing, 409, { busy: true });
      saving = true;
      try {
        return await inTurn(() => saves(incoming, outgoing, (store) => store.previousDesign({ from: typeof asked?.from === 'string' ? asked.from : undefined })));
      } finally {
        saving = false;
      }
    },
  };

  return {
    owns: (pathname) => pathname === DESIGN_PAGE_PATH || pathname.startsWith(`${DESIGN_PAGE_PATH}/`),

    async answer(incoming, outgoing, pathname, searchParams) {
      const path = pathname.slice(DESIGN_PAGE_PATH.length);
      if (!Object.hasOwn(METHODS, path)) {
        incoming.resume();
        return answerJson(outgoing, 404, {});
      }
      if (!METHODS[path].includes(incoming.method)) return answerMethods(incoming, outgoing, METHODS[path]);
      if (!await asAdmin(incoming, outgoing, adminOf)) return undefined;
      try {
        return await answers[path](incoming, outgoing, searchParams);
      } catch (error) {
        warn(`The Design page could not be answered: ${error.stack ?? error.message}`);
        if (outgoing.headersSent) return outgoing.destroy();
        return answerJson(outgoing, error.held ? 503 : 502, {});
      }
    },
  };
}
