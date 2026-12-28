// A purge's push to the source's `main`, which Forgejo's rule keeps from being pushed to by force
// whoever pushes (../source-branches.js), so that it is lifted for that one push. What nobody may do
// to `main` while it stands, whoever may write could do for as long as it is lifted, so:
//
// - what people save is held at the web server meanwhile (hold.js), from a few seconds before, so
//   that what was on its way to Forgejo has ended, until the rule is back;
// - the rule is lifted only where `main` stands as the purge read it, so that a save that came first
//   costs no lifting;
// - the same rule is put back whatever became of the push, asked for until Forgejo has it, and none
//   where none stood, as before an update has passed (forgejo.js);
// - and then `main` is looked at, which nobody can push to by force any more: where it neither stands
//   where it is to nor goes on from there, something was pushed over it by force, by a request Forgejo
//   had in hand all the same, and the purge pushes it back where it was.
//
// A purge notes which rule it lifts before it does, that its push is made as soon as it is, before
// Forgejo is asked anything else, and that all is as it should once it is. From the first to the last
// it is unfinished (control.js), whatever is not known of it: a program stopped in between, or one
// whose Forgejo does not answer, keeps what it needs to see to the rest.
//
// Forgejo may answer late, with an error or not at all, wherever it is asked. So each question and each
// push has a time it is given, and each is asked again for a while; and the saves are let go after some
// minutes, whatever is still waited for.

import { heldFrom, keepMain, liftMain, MAIN, mainRule, putBackMain } from '../source-branches.js';
import { heldWhile } from './hold.js';
import { PURGES_BRANCH } from './record.js';

// How long a save that the web server let through before the hold is given to end in Forgejo, as a
// backup gives it (backup/collect.js).
const SETTLE = 3000;
// How long the saves are held at most. One that waits is refused after a minute and a half.
const HOLD_AT_MOST = 3 * 60_000;
// How often `main` is brought back at most; how long the rule is asked for before the purge is left
// unfinished, and how long Forgejo is given between two asks of it at most.
const TRIES = 20;
const PUT_BACK_WITHIN = 10 * 60_000;
const ASK_AGAIN = 10_000;
// How often a question is asked, after a wait twice as long each time, a second first; and how long
// Forgejo is given to answer one, and to take a push of the source.
const ASKED = 6;
const ANSWERED_WITHIN = 60_000;
const PUSHED_WITHIN = 10 * 60_000;

const refOf = (branch) => `refs/heads/${branch}`;

// What `ask()` gives, asked again where it fails, for half a minute in all.
export async function patiently(ask, sleep) {
  for (let asked = 1; ; asked += 1) {
    try {
      return await ask();
    } catch (error) {
      if (asked >= ASKED) throw error;
      await sleep(1000 * 2 ** (asked - 1));
    }
  }
}

// A branch's head as `origin` holds it, or null where it holds no such branch. Git takes the name for
// the end of a longer one too, such as a branch called `refs/heads/main`, which is none of these.
export async function originHead(git, branch) {
  const listed = (await git(['ls-remote', 'origin', refOf(branch)], { within: ANSWERED_WITHIN })).toString('utf8').split('\n').map((line) => line.split('\t'));
  return listed.find(([, ref]) => ref === refOf(branch))?.[0] ?? null;
}

// Whether origin's `main` stands at `commit` or goes on from it.
async function goesOnFrom(git, commit) {
  if (await originHead(git, MAIN) === commit) return true;
  await git(['fetch', '--quiet', '--no-tags', 'origin', refOf(MAIN)], { within: PUSHED_WITHIN });
  try {
    await git(['merge-base', '--is-ancestor', commit, 'FETCH_HEAD']);
    return true;
  } catch (error) {
    if (error.code === 1) return false;
    throw error;
  }
}

// Forgejo did not take the rule of `main` back for as long as it was asked.
class RuleLeft extends Error {}

// Another rule than that of its own name keeps `main`, `rule`, as one of a pattern does, which whoever
// runs the server has made, and which is not the purge's to lift.
export class OtherRule extends Error {
  constructor(rule) {
    super(`Forgejo's rule ${JSON.stringify(rule)}, which whoever runs the server has made, holds for the branch main too, and lets nobody push to it by force`);
    this.rule = rule;
  }
}

// What lifts the rule in a purge's Forgejo. `call(method, path, body)` asks its API as the instance's
// account, giving { status, body }; `repository` is the source's, `owner/name`; `holds` is the folder
// the saves are held in, or null for a site that is not open. Gives { keep(), putBack(was, { once }),
// lifted(noted, work) }: `keep()` makes the rule where none stands; `putBack(was)` puts back the rule
// `was`, as mainRule() gave it, or null for none, asked for again for some minutes, or `once`, and throws
// where Forgejo has not taken it then; and `lifted(noted, work)` holds the saves while `work(open)`
// runs, `open(push)` running `push()` with the rule lifted, as often as `work` calls it, once
// `noted('lifting', { rule })` has noted which rule that is. `every`: whether another rule that holds for
// `main` is lifted too, and put back after, as where a site is restored and not open yet, so that nobody
// can take it away; or else the push is refused by an OtherRule.
export function ruleOfMain({ call, repository, holds = null, sleep, now = Date.now, warn = console.error, every = false }) {
  const putBack = async (was, { once = false } = {}) => {
    if (was === null) return;
    const from = now();
    let waited = 0;
    for (let tried = 1; ; tried += 1) {
      try {
        return await putBackMain(call, repository, was);
      } catch (error) {
        if (once || Math.max(waited, now() - from) >= PUT_BACK_WITHIN) throw new RuleLeft(`Forgejo's rule of the branch main could not be put back, and is asked for again: ${error.message}`, { cause: error });
        if (tried % 10 === 1) warn(`Forgejo's rule of the branch main could not be put back yet: ${error.message}`);
        const wait = Math.min(250 * tried, ASK_AGAIN);
        waited += wait;
        await sleep(wait);
      }
    }
  };
  // Lifts each other rule that holds for `main`, adding it to `lifted`, or throws an OtherRule.
  const liftOthers = async (lifted) => {
    for (;;) {
      const name = await patiently(() => heldFrom(call, repository), sleep);
      if (name === null) return;
      const other = every && lifted.length < TRIES ? await patiently(() => mainRule(call, repository, name), sleep) : null;
      if (other === null) throw new OtherRule(name);
      lifted.push(other);
      await patiently(() => liftMain(call, repository, name), sleep);
    }
  };
  const openBy = (noted) => async (push) => {
    const others = [];
    const was = await patiently(() => mainRule(call, repository), sleep);
    await noted('lifting', { rule: was });
    try {
      if (was !== null) {
        try {
          await liftMain(call, repository);
        } catch (error) {
          // Forgejo may be at it all the same, where only its answer was lost.
          await sleep(SETTLE);
          throw error;
        }
      }
      await liftOthers(others);
      return await push();
    } finally {
      for (const other of others) await putBack(other);
      await putBack(was);
    }
  };
  const lifted = (noted, work) => heldWhile(holds, async () => {
    if (holds !== null) await sleep(SETTLE);
    return work(openBy(noted));
  }, { atMost: HOLD_AT_MOST, warn });
  return { keep: () => keepMain(call, repository), putBack, lifted };
}

// The same for repositories with no such rule.
export const NO_RULE = Object.freeze({ keep: async () => {}, putBack: async () => {}, lifted: (noted, work) => work((push) => push()) });

// Pushes origin's `main` back to `commit` where it neither stands there nor goes on from it.
async function bringBack({ git, commit, open, sleep }) {
  for (let tried = 1; !await patiently(() => goesOnFrom(git, commit), sleep); tried += 1) {
    if (tried > TRIES) throw new Error(`main was pushed over by force again each time it was brought back to ${commit}`);
    const stands = await patiently(() => originHead(git, MAIN), sleep);
    try {
      await open(() => git(['push', '--quiet', 'origin', `--force-with-lease=${refOf(MAIN)}:${stands ?? ''}`, `${commit}:${refOf(MAIN)}`], { within: PUSHED_WITHIN }));
    } catch (error) {
      if (error instanceof RuleLeft || error instanceof OtherRule) throw error;
      // One that another push turns away is looked at again.
    }
  }
}

// Whether the source was pushed as `planned` said it would be: the record's branch stands where the
// purge was to put it, which only the instance's account writes, whatever has become of `main` since,
// and no purge but this one could have.
const wasPushed = async (git, after) => await originHead(git, PURGES_BRANCH) === after.record;

// Pushes the source's history as a purge rewrote it, and the record of purges with it, at once:
// `before` and `after`, { source, record }, are where each branch stood as the purge read it, and is
// to stand. `rule`: as ruleOfMain() gives it. `noted(step, more)`: called with `lifting` and { rule }
// before the rule is lifted, with `source` as soon as the push is made, and with `settled` once the rule
// is back and `main` as it should be. Gives { pushed, failure }: whether it was, and, where it could not
// be, why, or null, as where a save came first, by which the purge starts again from what is there now.
// Throws where that cannot be told, or the rest not be seen to.
export function pushSource({ git, before, after, rule, noted, sleep }) {
  return rule.lifted(noted, async (open) => {
    if (await patiently(() => originHead(git, MAIN), sleep) !== before.source) return { pushed: false, failure: null };
    let begun = false;
    let pushed = false;
    let failure = null;
    try {
      await open(async () => {
        begun = true;
        await git(['push', '--quiet', '--atomic', 'origin',
          `--force-with-lease=${refOf(MAIN)}:${before.source}`,
          `--force-with-lease=${refOf(PURGES_BRANCH)}:${before.record ?? ''}`,
          `${after.source}:${refOf(MAIN)}`,
          `${after.record}:${refOf(PURGES_BRANCH)}`], { within: PUSHED_WITHIN });
        pushed = true;
        await noted('source');
      });
    } catch (error) {
      if (error instanceof RuleLeft) throw error;
      failure = error;
    }
    // A push that failed may have been made all the same, its answer lost.
    if (begun && !pushed && await patiently(() => wasPushed(git, after), sleep)) {
      pushed = true;
      await noted('source');
    }
    await bringBack({ git, commit: pushed ? after.source : before.source, open, sleep });
    await noted('settled');
    return { pushed, failure };
  });
}

// Sees to what a purge left between lifting the rule and having all as it should, `progress` as
// control.js's progressOf() gives it, by its clone of the source, `git`, or null where that is gone: the
// rule put back, whether the source was pushed found out, and `main` brought back to where the purge
// had put it, or, where it had not pushed, to where it read it, if something was pushed over it by
// force meanwhile. `once`: whether the rule is asked for once alone. Throws where it cannot be done yet.
export async function settle({ git, progress, rule, noted, sleep, once = false }) {
  const { planned, lifting } = progress;
  const looked = once ? (ask) => ask() : (ask) => patiently(ask, sleep);
  await rule.putBack(lifting.rule, { once });
  if (git !== null && planned !== null) {
    if (!progress.has('source') && await looked(() => wasPushed(git, planned.after))) await noted('source');
    const commit = progress.has('source') ? planned.after.source : planned.before.source;
    if (!await looked(() => goesOnFrom(git, commit))) await rule.lifted(noted, (open) => bringBack({ git, commit, open, sleep }));
  }
  await noted('settled');
}
