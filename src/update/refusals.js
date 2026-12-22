// What `konzilo start` and `konzilo update` end with where they do not do what was asked (ADR 0013),
// and the words of a command that failed, for them to say.

import { Refusal } from '../archive/refusal.js';

// What `start` or `update` will not do, said in plain words; nothing is changed where it is thrown.
export class UpdateRefusal extends Refusal {}

// An update whose new version did not come up, or that was stopped before it had passed, after the
// previous one was brought back, `broughtBack`, or not.
export class UpdateFailure extends Refusal {
  constructor(message, { broughtBack }) {
    super(message);
    this.broughtBack = broughtBack;
  }
}

// The last line of what a failed command said, without the words that name the command, by its first
// word, as git's (site-git.js), or its first two, as Docker's (compose-project.js).
export const lastWords = (error) => error.message.trim().split('\n').at(-1).replace(/^(docker|git)( \S+){1,2} failed \((\d+|null)\): /, '');
