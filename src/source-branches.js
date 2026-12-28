// What Forgejo itself keeps of the source repository's branches and tags, by rules of its own that
// hold for a push by Git and for its API alike, so that what stands in `main` is what was saved to it,
// save upon save, whoever may write (ADR 0008, ADR 0078):
//
// - `main` is never pushed to by force, nor deleted, by anybody, the instance's account among them.
//   Whoever may write pushes to it as before. A purge, which rewrites it, lifts the rule for that one
//   push (purge/lifted.js). The seed makes the rule as it makes a site. A site an earlier version ran
//   has it from the purge's program, once the update has passed (purge/forgejo.js), since bringing back
//   a version that knows of no rule leaves Forgejo as it is, and that version could make no purge.
// - `konzilo-purges`, the record of purges, only the instance's account writes. The rule holds for
//   the name whether or not the branch is there yet, so that nobody else can make it first.
// - Any other branch only the instance's account makes, which makes none, and a pull request nobody:
//   what stands beside `main` at an older save keeps all that a purge takes (purge/others.js), and
//   nothing here uses either. One a site has already stays, and is in the way of a purge of what it holds,
//   as is one whose name differs from `main` in its capitals alone: Forgejo reads a rule without regard to
//   them, so that it goes by the rule of `main`, and none can tell the two apart.
// - A tag only the instance's account makes, which makes none: Git and Forgejo alike read a tag before a
//   branch of the same name, so that a tag called `main` would be read in its place.
//
// `call(method, path, body)` asks Forgejo's API as the instance's account, giving { status, body },
// and `repository` is `owner/name`. Each changes nothing that is so already, and what else a rule of the
// record's or of tags says stays as it is. A rule of `main` that whoever runs the server has made stays
// whole, since any rule of Forgejo's for a branch keeps it from both.

import { INSTANCE_ACCOUNT, must } from './forgejo.js';
import { PURGES_BRANCH } from './purge/record.js';

export const MAIN = 'main';
const EVERY_TAG = '*';
// Every name but `main`, as Forgejo reads a pattern, which has no way to say all but one: each name that
// parts from it at its first letter, its second, and so on, and each longer one, `**` going past a `/`.
// Forgejo goes by a rule of a branch's own name before one of a pattern.
const EVERY_OTHER = `{m,ma,mai,[!m]**,m[!a]**,ma[!i]**,mai[!n]**,${MAIN}?**}`;

const same = (a, b) => JSON.stringify(a ?? []) === JSON.stringify(b);
const holds = (found, wanted) => Object.entries(wanted).every(([key, value]) => (Array.isArray(value) ? same(found[key], value) : (found[key] ?? false) === value));

const rulesOf = (repository) => `/repos/${repository}/branch_protections`;
// The rule of the name `branch`, as Forgejo gives it, or null where there is none.
const ruleOf = async (call, repository, branch) => must('listing the rules of the source\'s branches', await call('GET', rulesOf(repository)), 200).find((one) => (one.rule_name || one.branch_name) === branch) ?? null;
const makeRule = async (call, repository, rule) => must(`making the rule of the branch ${rule.rule_name}`, await call('POST', rulesOf(repository), rule), 201);

// Lets everybody who may write push to `main`, and nobody push by force or delete it, which any rule
// of Forgejo's for a branch sees to.
const MAIN_RULE = Object.freeze({ rule_name: MAIN, enable_push: true, enable_push_whitelist: false });

// The rule of `main` that stands, or that of the name `name`, as Forgejo is to be given it to make the
// same again, or null.
export async function mainRule(call, repository, name = MAIN) {
  const found = await ruleOf(call, repository, name);
  if (found === null) return null;
  const { branch_name: _named, created_at: _made, updated_at: _changed, ...rule } = found;
  return { ...rule, rule_name: name };
}

// Makes the rule of `main` where none stands.
export async function keepMain(call, repository) {
  if (await ruleOf(call, repository, MAIN) === null) await makeRule(call, repository, MAIN_RULE);
}

// Takes that rule away, for the one push that putBackMain() then puts it back after.
export async function liftMain(call, repository, name = MAIN) {
  must(`lifting the rule of the branch ${name}`, await call('DELETE', `${rulesOf(repository)}/${encodeURIComponent(name)}`), 204, 404);
}

// Puts back the rule of `main` that stood, `rule`, as mainRule() gave it, or, where Forgejo does not take
// it as it was, as where it names somebody whose account has gone, the seed's, of the same name.
export async function putBackMain(call, repository, rule) {
  if (await ruleOf(call, repository, rule.rule_name) !== null) return;
  const { status } = await call('POST', rulesOf(repository), rule);
  if (status !== 201) await makeRule(call, repository, { ...MAIN_RULE, rule_name: rule.rule_name });
}

// The name of a rule that holds for `main` though none of its own name stands, as one of a pattern does,
// or null.
export async function heldFrom(call, repository) {
  const branch = must('reading the branch main', await call('GET', `/repos/${repository}/branches/${MAIN}`), 200);
  return branch?.protected === true ? branch.effective_branch_protection_name || 'of a pattern' : null;
}

// Lets the instance's account alone write the branches `name` names.
async function keepToKonzilo(call, repository, name) {
  const wanted = {
    enable_push: true,
    enable_push_whitelist: true,
    push_whitelist_usernames: [INSTANCE_ACCOUNT],
    push_whitelist_teams: [],
    push_whitelist_deploy_keys: false,
  };
  const found = await ruleOf(call, repository, name);
  if (found === null) await makeRule(call, repository, { rule_name: name, ...wanted });
  else if (!holds(found, wanted)) must(`keeping the rule of the branch ${name}`, await call('PATCH', `${rulesOf(repository)}/${encodeURIComponent(name)}`, wanted), 200);
}

async function keepFromPulls(call, repository) {
  const found = must('reading the source', await call('GET', `/repos/${repository}`), 200);
  if (found.has_pull_requests !== false) must('switching pull requests of the source off', await call('PATCH', `/repos/${repository}`, { has_pull_requests: false }), 200);
}

// A tag by the name of a branch Konzilo reads goes, once nobody can make it again.
async function keepTags(call, repository) {
  const at = `/repos/${repository}/tag_protections`;
  const wanted = { whitelist_usernames: [INSTANCE_ACCOUNT], whitelist_teams: [] };
  const found = must('listing the rules of the source\'s tags', await call('GET', at), 200).find((one) => one.name_pattern === EVERY_TAG);
  if (!found) must('making the rule of the source\'s tags', await call('POST', at, { name_pattern: EVERY_TAG, ...wanted }), 201);
  else if (!holds(found, wanted)) must('keeping the rule of the source\'s tags', await call('PATCH', `${at}/${found.id}`, wanted), 200);
  for (const branch of [MAIN, PURGES_BRANCH]) must(`taking away the tag ${branch}`, await call('DELETE', `/repos/${repository}/tags/${encodeURIComponent(branch)}`), 204, 404);
}

// What the seed makes sure of at every start. `isNew`: whether it makes the site, which no earlier
// version has run.
export async function keepSource(call, repository, { isNew = true } = {}) {
  if (isNew) await keepMain(call, repository);
  await keepToKonzilo(call, repository, PURGES_BRANCH);
  await keepToKonzilo(call, repository, EVERY_OTHER);
  await keepFromPulls(call, repository);
  await keepTags(call, repository);
}
