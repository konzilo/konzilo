// What Forgejo itself keeps of the source repository's branches and tags, by rules of its own that
// hold for a push by Git and for its API alike, so that what stands in `main` is what was saved to it,
// save upon save, whoever may write (ADR 0008, ADR 0078):
//
// - `main` is never pushed to by force, nor deleted, by anybody, the instance's account among them.
//   Whoever may write pushes to it as before. A purge, which rewrites it, lifts the rule for that one
//   push (purge/lifted.js).
// - `konzilo-purges`, the record of purges, only the instance's account writes. The rule holds for
//   the name whether or not the branch is there yet, so that nobody else can make it first.
// - A tag only the instance's account makes, which makes none: Git and Forgejo alike read a tag before a
//   branch of the same name, so that a tag called `main` would be read in its place.
//
// `call(method, path, body)` asks Forgejo's API as the instance's account, giving { status, body },
// and `repository` is `owner/name`. Each changes nothing that is so already, and what else a rule says
// stays as it is.

import { INSTANCE_ACCOUNT, must } from './forgejo.js';
import { PURGES_BRANCH } from './purge/record.js';

export const MAIN = 'main';
const EVERY_TAG = '*';

const same = (a, b) => JSON.stringify(a ?? []) === JSON.stringify(b);
const holds = (found, wanted) => Object.entries(wanted).every(([key, value]) => (Array.isArray(value) ? same(found[key], value) : (found[key] ?? false) === value));

async function keepBranch(call, repository, branch, wanted) {
  const at = `/repos/${repository}/branch_protections`;
  const found = must('listing the rules of the source\'s branches', await call('GET', at), 200).find((one) => (one.rule_name || one.branch_name) === branch);
  if (found && holds(found, wanted)) return;
  if (found) must(`keeping the rule of the branch ${branch}`, await call('PATCH', `${at}/${encodeURIComponent(branch)}`, wanted), 200);
  else must(`making the rule of the branch ${branch}`, await call('POST', at, { rule_name: branch, ...wanted }), 201);
}

// Keeps `main` from a push by force and from being deleted, which any rule of Forgejo's for a
// branch does, and lets everybody who may write push to it.
export const keepMain = (call, repository) => keepBranch(call, repository, MAIN, { enable_push: true, enable_push_whitelist: false });

// Takes that rule away, for the one push that keepMain() then puts it back after.
export async function liftMain(call, repository) {
  must('lifting the rule of the branch main', await call('DELETE', `/repos/${repository}/branch_protections/${MAIN}`), 204, 404);
}

const keepPurges = (call, repository) => keepBranch(call, repository, PURGES_BRANCH, {
  enable_push: true,
  enable_push_whitelist: true,
  push_whitelist_usernames: [INSTANCE_ACCOUNT],
  push_whitelist_teams: [],
  push_whitelist_deploy_keys: false,
});

// A tag by the name of a branch Konzilo reads goes, once nobody can make it again.
async function keepTags(call, repository) {
  const at = `/repos/${repository}/tag_protections`;
  const wanted = { whitelist_usernames: [INSTANCE_ACCOUNT], whitelist_teams: [] };
  const found = must('listing the rules of the source\'s tags', await call('GET', at), 200).find((one) => one.name_pattern === EVERY_TAG);
  if (!found) must('making the rule of the source\'s tags', await call('POST', at, { name_pattern: EVERY_TAG, ...wanted }), 201);
  else if (!holds(found, wanted)) must('keeping the rule of the source\'s tags', await call('PATCH', `${at}/${found.id}`, wanted), 200);
  for (const branch of [MAIN, PURGES_BRANCH]) must(`taking away the tag ${branch}`, await call('DELETE', `/repos/${repository}/tags/${encodeURIComponent(branch)}`), 204, 404);
}

export async function keepSource(call, repository) {
  await keepMain(call, repository);
  await keepPurges(call, repository);
  await keepTags(call, repository);
}
