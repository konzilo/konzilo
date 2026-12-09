// A person whose sign-in through Forgejo was interrupted to set up a second factor, as a colleague
// added on the *Users* page is at their first, goes on to the editor by one click beside their
// recovery key, without signing in again (ADR 0007). Forgejo stays on its security settings once
// the factor is set up, and shows the key there once; a template of the core's on that page, in
// the window the editor's sign-in opened, asks the editor for the words of a link that goes on
// (compose/forgejo/templates/custom/footer.tmpl), and the editor answers here, in its interface
// language. The link leads to Forgejo's root, which the proxy sends on to the editor, where Sveltia,
// in that same window, goes on with the sign-in that waits, and closes it.
//
// The editor answers Forgejo's origin alone, and says nothing but the words, so that any other page
// learns nothing from asking.

export const ASKED = 'konzilo-second-factor-set-up';
export const ANSWERED = 'konzilo-go-on-to-the-editor';

export function answerForgejo({ forgejo, words, on = window }) {
  const { origin } = new URL(forgejo);
  on.addEventListener('message', ({ data, origin: from, source }) => {
    if (from !== origin || !source || data === null || typeof data !== 'object' || data.type !== ASKED) return;
    source.postMessage({ type: ANSWERED, words }, origin);
  });
}
