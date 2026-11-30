// What the *Redirects* page asks of the service and of Forgejo (ADR 0036): what the service lists
// beside the site's rules, every post and term a rule may lead to with their other and old
// addresses; the site's rules, from the source's redirects.json, read with what Sveltia signed
// in with; and each change to them saved by the editor's one save of the rules (rules-save.js),
// which *Addresses not found* makes too: one commit, checked first as the intake checks it, the
// change made again to the file as it then is where another commit came first. It holds no React.

import { REDIRECTS_FILE } from '../../format/redirects.js';
import { saveRules } from '../rules-save.js';
import { askAsAdmin, fetching } from '../service.js';
import { sourceReader } from '../source.js';
import { importOf } from './csv.js';
import { withoutLapsed, withoutRule, withPatternOrder, withRelease, withRule } from './rules.js';

const REDIRECTS = '/_konzilo/redirects';

// What the service lists: { posts, terms }, { adminOnly } for one who may write and is no Admin,
// or null where it cannot be told.
export const readHolders = ({ credential, ask = fetching() }) => askAsAdmin(REDIRECTS, { method: 'GET' }, {
  credential,
  ask,
  read: async (answer) => {
    if (!answer.ok) return null;
    const { posts, terms } = await answer.json();
    return Array.isArray(posts) && Array.isArray(terms) ? { posts, terms } : null;
  },
});

// The site's rules as the source's redirects.json holds them now: { rules, released }, `released`
// the automatic old addresses an Admin removed, none of either where there is no file, or
// { unreadable: true } for a file the site cannot read. Throws where Forgejo cannot be asked or
// nobody is signed in.
export async function readSiteRules({ api, repository, branch, credential, get }) {
  const text = await sourceReader({ api, repository, branch, credential, get }).text(REDIRECTS_FILE);
  if (text === null) return { rules: [], released: [] };
  let given;
  try {
    given = JSON.parse(text);
  } catch {
    return { unreadable: true };
  }
  const rules = Array.isArray(given) ? given : Array.isArray(given?.rules) ? given.rules : null;
  if (rules === null) return { unreadable: true };
  return { rules, released: Array.isArray(given?.released) ? given.released : [] };
}

// A change's commit message.
const messageOf = (change) => {
  if (change.imported) {
    const count = (verdict) => change.imported.verdicts.filter((one) => one === verdict).length;
    return `Import redirect rules from CSV: ${count('added')} added, ${count('replaces')} replaced`;
  }
  if (change.order) return 'Reorder the redirect patterns';
  if (change.remove !== undefined) return `Remove the redirect rule from ${change.remove}`;
  if (change.release) return `Remove the automatic old address ${change.release.address}`;
  const source = change.rule.pattern ?? change.rule.from;
  return change.was ? `Change the redirect rule from ${change.was}` : `Add a redirect rule from ${source}`;
};

/**
 * Saves one change to the site's rules: { rule }, a rule added; { was, rule }, the rule whose
 * source was `was` changed; { remove }, the rule with that source removed; { order }, the
 * patterns in that order by their sources; { imported: { rows, replace, verdicts } }, a CSV's
 * rows, as readCsv() gives them, imported as importOf() makes them, which is refused where the file
 * has changed meanwhile so that a row would do other than `verdicts`, what the preview showed of
 * each; or { release }, { post, address }, an automatic old address removed. Each takes out of the
 * file's `released` the entries that lapsed. `api`, `repository`, `branch`, `credential`: as
 * saveRules() takes them. `held`: { posts, terms }, as the service lists them. Gives { saved:
 * true }, with `again` where an old address whose earlier removal lapsed was not removed yet
 * (withRelease()), or { refusal }; throws where Forgejo cannot be asked or answers otherwise.
 */
export function saveChange({ api, repository, branch, credential, change, held, ask, pause }) {
  const made = (rules, released) => {
    if (change.release) return withRelease(released, change.release, held);
    const changed = change.imported ? importMade(rules, change.imported, held)
      : change.order ? withPatternOrder(rules, change.order)
        : change.remove !== undefined ? withoutRule(rules, change.remove)
          : withRule(rules, { was: change.was ?? null, rule: change.rule }, held);
    if (changed.refusal) return changed;
    const kept = withoutLapsed(released, held.posts);
    if (kept.length === released.length) return changed;
    return { rules: changed.rules ?? rules, released: kept };
  };
  return saveRules({ api, repository, branch, credential, ask, pause, message: messageOf(change), change: made });
}

// The rules as a CSV's import makes them, as saveRules() takes a change: refused where a row would
// now do other than the preview showed, or nothing may be imported.
function importMade(rules, { rows, replace, verdicts }, held) {
  const plan = importOf(rows, { rules, ...held }, { replace });
  if (plan.rows.some(({ verdict }, index) => verdict !== verdicts[index])) return { refusal: { name: 'redirects.importChanged', values: {} } };
  if (plan.refusal) return { refusal: plan.refusal };
  return plan.rules === null ? { unchanged: true } : { rules: plan.rules };
}
