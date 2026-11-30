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
import { withoutRule, withPatternOrder, withRule } from './rules.js';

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

// The site's rules as the source's redirects.json holds them now: { rules }, none where there is
// no file, or { unreadable: true } for a file the site cannot read. Throws where Forgejo cannot be
// asked or nobody is signed in.
export async function readSiteRules({ api, repository, branch, credential, get }) {
  const text = await sourceReader({ api, repository, branch, credential, get }).text(REDIRECTS_FILE);
  if (text === null) return { rules: [] };
  let given;
  try {
    given = JSON.parse(text);
  } catch {
    return { unreadable: true };
  }
  const rules = Array.isArray(given) ? given : Array.isArray(given?.rules) ? given.rules : null;
  return rules === null ? { unreadable: true } : { rules };
}

// A change's commit message.
const messageOf = (change) => {
  if (change.imported) {
    const count = (verdict) => change.imported.verdicts.filter((one) => one === verdict).length;
    return `Import redirect rules from CSV: ${count('added')} added, ${count('replaces')} replaced`;
  }
  if (change.order) return 'Reorder the redirect patterns';
  if (change.remove !== undefined) return `Remove the redirect rule from ${change.remove}`;
  const source = change.rule.pattern ?? change.rule.from;
  return change.was ? `Change the redirect rule from ${change.was}` : `Add a redirect rule from ${source}`;
};

/**
 * Saves one change to the site's rules: { rule }, a rule added; { was, rule }, the rule whose
 * source was `was` changed; { remove }, the rule with that source removed; or { order }, the
 * patterns in that order by their sources; or { imported: { rows, replace, verdicts } }, a CSV's
 * rows, as readCsv() gives them, imported as importOf() makes them, which is refused where the file
 * has changed meanwhile so that a row would do other than `verdicts`, what the preview showed of
 * each. `api`, `repository`, `branch`, `credential`: as
 * saveRules() takes them. `held`: { posts, terms }, as the service lists them. Gives { saved:
 * true } or { refusal }; throws where Forgejo cannot be asked or answers otherwise.
 */
export function saveChange({ api, repository, branch, credential, change, held, ask, pause }) {
  const made = (rules) => {
    if (change.imported) return importMade(rules, change.imported, held);
    if (change.order) return withPatternOrder(rules, change.order);
    if (change.remove !== undefined) return withoutRule(rules, change.remove);
    return withRule(rules, { was: change.was ?? null, rule: change.rule }, held);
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
