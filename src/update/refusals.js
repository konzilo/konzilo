// What `konzilo start` and `konzilo update` end with where they do not do what was asked (ADR 0013),
// and the words of a command that failed, for them to say.

import { Refusal } from '../archive/refusal.js';

// What `start` or `update` will not do, said in plain words; nothing is changed where it is thrown.
// `what` names what stands in the way, for the update timer, which meets the same refusal each time it
// runs and tells of it once (ADR 0013), null where it is none of these:
//
//   trial        what an earlier trial left cannot be removed, or no trial could be made, as where
//                Docker started none, or the trial ended with no answer, or what people save could
//                not be held while the site's data moves: a fault of the server's, or one whose cause
//                is not clear, which says nothing of the new version, so that it is tried again
//   room         no room for the new version and its trial on the server's disk, which waits for a
//                person
//   memory       too little of the server's memory free for a trial, which passes by itself
//   packages     the site's own packages could not be fetched for the trial
//   copy         the live site could not be copied for the trial, as while a purge holds its builds
//   builds       a purge, a backup or an export held the site's builds, which the new version's first
//                build would wait for, for as long as the update waits for one
//   backup       no backup was taken
//   address      the release address does not answer
//   release      the release, its signatures or its images could not be taken
//   repository   the site's files could not be fetched from their repository
//   files        the site's files stand in the way, as where they were changed by hand
//   down         the site is not running
//   unfinished   an earlier update or restore has not finished, and needs a person
export class UpdateRefusal extends Refusal {
  constructor(message, { what = null } = {}) {
    super(message);
    this.what = what;
  }
}

// An update whose new version did not come up, or that was stopped before it had passed, after the
// previous one was brought back, `broughtBack`, or not. `why` is what stopped bringing it back, alone,
// by which one that fails again is known (timer-standing.js), or null. `what` is `unfinished`, as a
// refusal's, where the update was stopped past the switch by something of the server's own, such as a
// full disk, the site as its message says, which may be well; else null. Its `cause` is the fault, but
// for a full disk, for its stack.
export class UpdateFailure extends Refusal {
  constructor(message, { broughtBack, why = null, what = null }) {
    super(message);
    this.broughtBack = broughtBack;
    this.why = why;
    this.what = what;
  }
}

// An update that its trial beside the live site stopped (trial.js), before the live site was touched:
// a developer's change, or a release, under which the site would be worse than it is, or whose step
// of Forgejo's or the service's data failed on a copy. Its message says why in British English, and
// `worse` the same as data, an entry each, as src/trial/verdict.js gives them, for whoever tells of it
// in another language; none where nothing more is known.
export class TrialFailure extends Refusal {
  constructor(message, { worse = [] } = {}) {
    super(message);
    this.worse = worse;
  }
}

// The last line of what a failed command said, without the words that name the command, by its first
// word, as git's (site-git.js), or its first two, as Docker's (compose-project.js).
export const lastWords = (error) => error.message.trim().split('\n').at(-1).replace(/^(docker|git)( \S+){1,2} failed \((\d+|null)\): /, '');
