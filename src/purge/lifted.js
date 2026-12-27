// A purge's push to the source's `main`, which Forgejo's rule keeps from being pushed to by force
// whoever pushes (../source-branches.js), so that it is lifted for that one push. What nobody may do
// to `main` while it stands, whoever may write could do for as long as it is lifted, so:
//
// - what people save is held at the web server meanwhile (hold.js), from a few seconds before, so
//   that what was on its way to Forgejo has ended, until the rule is back;
// - the rule is lifted only where `main` stands as the purge read it, so that a save that came first
//   costs no lifting;
// - it is put back whatever became of the push, asked for until Forgejo has it;
// - and then `main` is looked at, which nobody can push to by force any more: where it neither stands
//   where it is to nor goes on from there, something was pushed over it by force, by a request Forgejo
//   had in hand all the same, and the purge pushes it back where it was.
//
// A purge says that it lifts the rule before it does, and that all is as it should once it is
// (control.js), so that a program stopped in between sees to both as it starts again (forgejo.js).

import { keepMain, liftMain, MAIN } from '../source-branches.js';
import { PURGES_BRANCH } from './record.js';
import { heldWhile } from './hold.js';

// How long what is held is given to take hold, as a backup gives it (backup/collect.js): the web
// server looks each second whether it is, and a save it has let through is Forgejo's to end.
const SETTLE = 3000;
// How often `main` is brought back at most, and how long Forgejo is given between two asks of the rule.
const TRIES = 20;
const ASK_AGAIN = 10_000;

const refOf = (branch) => `refs/heads/${branch}`;

// A branch's head as `origin` holds it, or null where it holds no such branch. Git takes the name for
// the end of a longer one too, such as a branch called `refs/heads/main`, which is none of these.
export async function originHead(git, branch) {
  const listed = (await git(['ls-remote', 'origin', refOf(branch)])).toString('utf8').split('\n').map((line) => line.split('\t'));
  return listed.find(([, ref]) => ref === refOf(branch))?.[0] ?? null;
}

// Whether origin's `main` stands at `commit` or goes on from it.
async function goesOnFrom(git, commit) {
  if (await originHead(git, MAIN) === commit) return true;
  await git(['fetch', '--quiet', '--no-tags', 'origin', refOf(MAIN)]);
  try {
    await git(['merge-base', '--is-ancestor', commit, 'FETCH_HEAD']);
    return true;
  } catch (error) {
    if (error.code === 1) return false;
    throw error;
  }
}

// What lifts the rule in a purge's Forgejo. `call(method, path, body)` asks its API as the instance's
// account, giving { status, body }; `repository` is the source's, `owner/name`; `holds` is the folder
// the saves are held in, or null for a site that is not open. Gives { keep(), lifted(work) }: `keep()`
// puts the rule back, asked for until Forgejo has it, and `lifted(work)` holds the saves while
// `work(open)` runs, `open(push)` running `push()` with the rule lifted, as often as `work` calls it.
export function ruleOfMain({ call, repository, holds = null, sleep, warn = console.error }) {
  const keep = async () => {
    for (let tried = 1; ; tried += 1) {
      try {
        return await keepMain(call, repository);
      } catch (error) {
        if (tried % 10 === 1) warn(`Forgejo's rule of the branch main could not be put back, and is asked for again: ${error.message}`);
        await sleep(Math.min(250 * tried, ASK_AGAIN));
      }
    }
  };
  const open = async (push) => {
    try {
      await liftMain(call, repository);
      return await push();
    } finally {
      await keep();
    }
  };
  const lifted = (work) => heldWhile(holds, async () => {
    if (holds !== null) await sleep(SETTLE);
    return work(open);
  });
  return { keep, lifted };
}

// The same for repositories with no such rule.
export const NO_RULE = Object.freeze({ keep: async () => {}, lifted: (work) => work((push) => push()) });

// Pushes origin's `main` back to `commit` where it neither stands there nor goes on from it.
export async function bringBack({ git, commit, open }) {
  for (let tried = 1; !await goesOnFrom(git, commit); tried += 1) {
    if (tried > TRIES) throw new Error(`main was pushed over by force again each time it was brought back to ${commit}`);
    const stands = await originHead(git, MAIN);
    // One that another push turns away is looked at again.
    await open(() => git(['push', '--quiet', 'origin', `--force-with-lease=${refOf(MAIN)}:${stands ?? ''}`, `${commit}:${refOf(MAIN)}`])).catch(() => {});
  }
}

// Pushes the source's history as a purge rewrote it, and the record of purges with it, at once:
// `before` and `after`, { source, record }, are where each branch stood as the purge read it, and is
// to stand. `rule`: as ruleOfMain() gives it. `noted(step)`: called with `lifting` before the rule is
// lifted, with `source` once the push is made, and with `settled` once `main` is as it should be.
// Gives { pushed, failure }: whether it was, and, where it could not be, why, or null, as where a save
// came first, by which the purge starts again from what is there now.
export function pushSource({ git, before, after, rule, noted }) {
  return rule.lifted(async (open) => {
    if (await originHead(git, MAIN) !== before.source) return { pushed: false, failure: null };
    await noted('lifting');
    const failure = await open(() => git(['push', '--quiet', '--atomic', 'origin',
      `--force-with-lease=${refOf(MAIN)}:${before.source}`,
      `--force-with-lease=${refOf(PURGES_BRANCH)}:${before.record ?? ''}`,
      `${after.source}:${refOf(MAIN)}`,
      `${after.record}:${refOf(PURGES_BRANCH)}`])).then(() => null, (error) => error);
    // Only the instance's account writes the record, so that where it stands tells whether the push
    // was made, whatever has become of `main` since.
    const pushed = await originHead(git, PURGES_BRANCH) === after.record;
    if (pushed) await noted('source');
    await bringBack({ git, commit: pushed ? after.source : before.source, open });
    await noted('settled');
    return { pushed, failure };
  });
}
