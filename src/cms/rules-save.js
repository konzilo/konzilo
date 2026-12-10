// The editor's one save of the site's redirect rules (ADR 0036), which the *Redirects* page and
// *Addresses not found* both make: a change to the rules of the source's redirects.json, made to
// the file as it stands, and saved by one commit through Forgejo's API with what Sveltia signed in
// with, so that Forgejo records the Admin's push, which the build goes by (ADR 0008). The rules are
// checked first as the intake checks them, since a file it refuses holds up every rule in it: a
// change that gives the file a problem it did not have is not saved, and the reason is given, by
// its name and values, while one the file had already is not blamed on it. A save turned away
// because another commit came first is made again from the file as it is then, the change made
// anew, at most three times more; one answered with a server error that went in all the same is
// done. A change may also change the file's `released`, the automatic old addresses an Admin
// removed, which is checked as the rules are, and left out where it is empty. It holds no React.

import { saveAgain } from '../forgejo-saves.js';
import { REDIRECTS_FILE } from '../format/redirects.js';
import { problemsGained, readRules } from '../intake/rules-file.js';
import { base64 } from './base64.js';
import { contentsPath, decodedContent } from './source.js';

const UNREADABLE = { name: 'redirects.unreadable', values: {} };

/**
 * The source's redirects.json, as `text`, read as the editor reads it: { given, rules, released },
 * `given` the file as parsed, a list of rules or an object that holds one as `rules`, `rules` that
 * list and `released` the file's entries of `released`, an empty list where it has none; the same,
 * with no rules, for no file, `text` null; or null for a file the site cannot read.
 */
export function rulesFileOf(text) {
  if (text === null) return { given: { rules: [] }, rules: [], released: [] };
  let given;
  try {
    given = JSON.parse(text);
  } catch {
    return null;
  }
  const rules = Array.isArray(given) ? given : Array.isArray(given?.rules) ? given.rules : null;
  if (rules === null) return null;
  return { given, rules, released: Array.isArray(given?.released) ? given.released : [] };
}

/**
 * Changes the site's rules. `api`, `repository` and `branch`: the source, as sourceOf() names it.
 * `credential()`: what Sveltia signed in with. `change(rules, released)`: the rules and the entries
 * of `released` as the file holds them now, lists, made into { rules, released }, the next lists,
 * either left out where it stays as it is, { unchanged: true }, or { refusal }, by its name and
 * values; it is called again for each try, with the file as it is then. `message`: the commit's.
 * Gives { saved: true }, also where nothing needed saving, or { refusal }; throws where Forgejo
 * cannot be asked or answers otherwise. `adminPaths`: the addresses of the site's admin path, at
 * which no rule may answer (ADR 0093).
 */
export async function saveRules({ api, repository, branch, credential, change, message, adminPaths = [], ask = (...args) => globalThis.fetch(...args), pause = (ms) => new Promise((go) => setTimeout(go, ms)) }) {
  const forgejo = async (path, init = {}) => {
    const signedIn = credential();
    if (!signedIn) throw new Error('nobody is signed in');
    return ask(`${api}/repos/${repository}${path}`, { ...init, headers: { ...init.headers, authorization: signedIn }, cache: 'no-store' });
  };
  for (let tried = 1; ; tried += 1) {
    const answer = await forgejo(contentsPath(REDIRECTS_FILE, branch));
    if (!answer.ok && answer.status !== 404) throw Object.assign(new Error(`Forgejo answered ${answer.status} for ${REDIRECTS_FILE}`), { status: answer.status });
    const file = answer.ok ? await answer.json() : null;
    const read = rulesFileOf(file === null ? null : decodedContent(file.content));
    if (read === null) return { refusal: UNREADABLE };
    const { given, rules } = read;
    const listed = Array.isArray(given) ? undefined : given.released;
    const changed = change(rules, read.released);
    if (changed.refusal) return { refusal: changed.refusal };
    if (changed.unchanged) return { saved: true };
    const next = changed.rules ?? rules;
    const released = changed.released ?? listed;
    const [refused] = problemsGained(readRules({ rules, released: listed }, { adminPaths }).problems, readRules({ rules: next, released }, { adminPaths }).problems);
    if (refused) return { refusal: refused.reason };
    const { released: _listed, ...rest } = Array.isArray(given) ? {} : given;
    const kept = released === undefined || (Array.isArray(released) && released.length === 0) ? {} : { released };
    const made = Array.isArray(given) && Object.keys(kept).length === 0 ? next : { ...rest, rules: next, ...kept };
    const text = `${JSON.stringify(made, null, 2)}\n`;
    const saved = await forgejo('/contents', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        branch,
        message,
        files: [{ operation: file === null ? 'create' : 'update', path: REDIRECTS_FILE, content: base64(new TextEncoder().encode(text)), ...(file === null ? {} : { sha: file.sha }) }],
      }),
    });
    if (saved.ok) return { saved: true };
    if (!await saveAgain(saved.status, tried, pause)) throw Object.assign(new Error(`Forgejo answered ${saved.status} to the save of ${REDIRECTS_FILE}`), { status: saved.status });
  }
}
