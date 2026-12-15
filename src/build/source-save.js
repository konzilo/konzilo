// A machine account's save into the source repository through Forgejo's contents API: one commit of
// every file, each against the version it was read at, so that a save another made since is never
// written over. The migrator's save of what a site's migration steps bring forward (ADR 0091) and
// the version writer's of a coming version that has gone out (ADR 0098) are both made so.

import { saveAgain } from '../forgejo-saves.js';

// `token`: the account's credential. `whose`: the save, as a failure names it. `pause(ms)`: a wait
// before a save Forgejo could not take just now is made again. Gives a function of { files, message },
// each file { path, text, sha }, `sha` the version it was read at, null for a file to make, and
// `text` null for a file to remove, which gives { saved: true }, or { conflict: true } where another
// save came first.
export function forgejoSourceSave({ forgejo, repository, token, whose, get = fetch, pause }) {
  const change = ({ path, text, sha }) => {
    if (text === null) return { operation: 'delete', path, sha };
    return { operation: sha === null ? 'create' : 'update', path, ...(sha === null ? {} : { sha }), content: Buffer.from(text).toString('base64') };
  };
  return async ({ files, message }) => {
    const body = JSON.stringify({ branch: 'main', message, files: files.map(change) });
    for (let tried = 1; ; tried += 1) {
      const answer = await get(`${forgejo}/api/v1/repos/${repository}/contents`, { method: 'POST', headers: { authorization: `token ${token}`, 'content-type': 'application/json' }, body });
      await answer.arrayBuffer().catch(() => {});
      if (answer.ok) return { saved: true };
      // A version out of date, a file made since, or one deleted since, is another save that came
      // first.
      if ([404, 409, 422].includes(answer.status)) return { conflict: true };
      if (!await saveAgain(answer.status, tried, pause)) throw new Error(`Forgejo answered ${answer.status} to ${whose} save of ${files.map(({ path }) => path).slice(0, 3).join(', ')}${files.length > 3 ? ', …' : ''}`);
    }
  };
}
