// Unpublishing a post (ADR 0098): its source file is saved at once with the status of a draft, and
// with nothing else changed, whatever its form holds unsaved, by one commit to the source
// repository made through Forgejo's API with what Sveltia signed in with, as Sveltia's own saves
// are, so that Forgejo records the Editor's push. The build that reads it takes the post off the
// site. On a site in several languages it is one language's file, since each translation has a
// status of its own.
//
// It goes through the same guards as a save from the form (ADR 0073): the form's lock, which this
// tab must still hold; and the check against the latest save, so that a form older than its
// entry's latest save unpublishes nothing, naming the account that pushed that save. Forgejo
// itself refuses a change to a file that is no longer the version read. A save turned away because
// another commit came first is tried again, at most three times more, each time on the file as it
// then stands; one answered with a server error that went in all the same is done.

import { saveAgain } from '../../forgejo-saves.js';
import { base64 } from '../base64.js';
import { asDraft, idOf } from '../deleted/restore.js';
import { momentValue } from '../refusals.js';
import { contentsPath, decodedContent } from '../source.js';

// The refusal after a later save, by the account that pushed it and its moment, as the history
// has them: `latest`, { account, moment }, or null.
const refusalOf = (latest) => {
  if (latest?.account?.name && latest.moment) return { name: 'postStatus.notUnpublishedLater', values: { account: latest.account.name, moment: momentValue(latest.moment) } };
  if (latest?.moment) return { name: 'postStatus.notUnpublishedLaterAt', values: { moment: momentValue(latest.moment) } };
  return { name: 'postStatus.notUnpublishedLaterUnnamed' };
};

/**
 * Unpublishes the post whose source file is at `path`.
 * @param {object} post
 * @param {string} post.path the file, a translation's own on a site in several languages
 * @param {string} post.collection the collection of the post's type
 * @param {string} post.api Forgejo's API, with `repository` and `branch` the source, as sourceOf()
 *   names it
 * @param {() => string | null} post.credential what Sveltia signed in with
 * @param {() => Promise<object | null>} post.beforeSave the lock's check before a save: the
 *   refusal where this tab does not hold the form's lock, by its name and values, else null
 * @param {() => Promise<boolean>} post.older whether the form is older than its entry's latest save
 * @param {(path: string) => Promise<object | null>} post.latestSave the account and moment of the
 *   file's latest save, as its history has them, or null
 * @returns {Promise<{ unpublished: true } | { refusal: { name: string, values?: object } }>} throws
 *   where Forgejo cannot be asked or answers otherwise
 */
export async function unpublishPost({ path, collection, api, repository, branch, credential, beforeSave, older, latestSave, ask = (...args) => globalThis.fetch(...args), pause = (ms) => new Promise((go) => setTimeout(go, ms)) }) {
  const held = await beforeSave();
  if (held) return { refusal: held };
  if (await older()) return { refusal: refusalOf(await latestSave(path)) };
  const forgejo = async (address, init = {}) => {
    const signedIn = credential();
    if (!signedIn) throw new Error('nobody is signed in');
    return ask(`${api}/repos/${repository}${address}`, { ...init, headers: { ...init.headers, authorization: signedIn }, cache: 'no-store' });
  };
  for (let tried = 1; ; tried += 1) {
    const read = await forgejo(contentsPath(path, branch));
    if (read.status === 404) return { refusal: { name: 'postStatus.notUnpublishedGone' } };
    if (!read.ok) throw new Error(`Forgejo answered ${read.status} for ${path}`);
    const file = await read.json();
    const text = decodedContent(file.content);
    const made = asDraft(text);
    // A draft already: by a try before this one that went in, or by a file that names no status.
    if (made === text) break;
    const answer = await forgejo('/contents', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ branch, message: `Unpublish ${collection} “${idOf(path)}”`, files: [{ operation: 'update', path, sha: file.sha, content: base64(new TextEncoder().encode(made)) }] }),
    });
    if (answer.ok) break;
    if (!await saveAgain(answer.status, tried, pause)) throw Object.assign(new Error(`Forgejo answered ${answer.status} to the unpublishing of ${path}`), { status: answer.status });
  }
  return { unpublished: true };
}
