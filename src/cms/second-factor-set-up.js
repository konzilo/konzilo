// A person whose sign-in through Forgejo was interrupted to set up a second factor, as a colleague
// added on the *Users* page is at their first, goes on to the editor by one click beside their
// recovery key, without signing in again (ADR 0007). Forgejo stays on its security settings once
// the factor is set up, and shows the key there once; a template of the core's on that page, in
// the window the editor's sign-in opened, asks the editor's origin for the words of a link that
// goes on (compose/forgejo/templates/custom/footer.tmpl), and the editor answers here, in its
// interface language, with that language's tag, which the link carries, since Forgejo's page may
// be in another. The link leads to Forgejo's root, which the proxy sends on to the editor, where
// that same window goes on with the sign-in that waits (sign-in-window.js), and closes.
//
// The editor answers Forgejo's origin alone, and says nothing but the words and their language,
// so that any other page learns nothing from asking.

// What Forgejo's page asks, and what the editor answers it.
export const ASK_MESSAGE = 'konzilo-sign-in-ask';
export const WORDS_MESSAGE = 'konzilo-sign-in-words';

// `target`: the window that hears Forgejo's page. An editor with no Forgejo, on Sveltia's test
// repository, has no page to answer, and starts all the same.
export function giveGoOnWords({ forgejo, words, lang, target = window }) {
  if (typeof forgejo !== 'string' || !URL.canParse(forgejo)) return;
  const { origin } = new URL(forgejo);
  target.addEventListener('message', ({ data, origin: from, source }) => {
    if (from !== origin || !source || data === null || typeof data !== 'object' || data.type !== ASK_MESSAGE) return;
    source.postMessage({ type: WORDS_MESSAGE, words, lang }, origin);
  });
}
