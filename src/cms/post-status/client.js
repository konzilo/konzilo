// A post's coming versions, as the service answers them (ADR 0098), asked with what Sveltia signed
// in with. It holds no React.

const COMING_VERSIONS = '/_konzilo/coming-versions';

// The coming versions of the post `post` of the collection `collection`, as the service lists
// them, in the order of their moments, drafts last; or null where the service cannot be asked,
// answers otherwise, or nothing is signed in.
export async function readComingVersions({ collection, post, credential, get = globalThis.fetch.bind(globalThis) }) {
  const held = credential();
  if (!held) return null;
  try {
    const answer = await get(`${COMING_VERSIONS}?${new URLSearchParams({ collection, post })}`, { headers: { authorization: held }, cache: 'no-store' });
    if (!answer.ok) return null;
    const { versions } = await answer.json();
    return Array.isArray(versions) ? versions : null;
  } catch {
    return null;
  }
}

// Whether what the service answered of a post's coming versions is worth asking for again soon:
// one of them is on its way, or Forgejo has no record yet of who saved one, as of a save made
// seconds ago.
export const unsettled = (versions) => (versions ?? []).some(({ languages }) => languages.some(({ status, saved }) => status === 'being-published' || (saved && saved.account === null)));
