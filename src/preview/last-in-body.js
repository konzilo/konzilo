// The scripts the gate writes into a page it shows (ADR 0032): each a function run with what it is
// given, holding all it needs, last in the page's body.

// Its texts are ASCII, every other character escaped, so that they read alike in a page whatever
// the encoding it is read in, and nothing in it can end the element it stands in.
const escaped = (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`;
export const pageScript = (run, given) => `(${run})(${JSON.stringify(given).replace(/[<\u0080-\uffff]/g, escaped)});`;

// The page `html` with `script` last in its body.
export function lastInBody(html, script) {
  const element = `<script>${script}</script>`;
  const at = html.toLowerCase().lastIndexOf('</body');
  return at === -1 ? `${html}${element}` : `${html.slice(0, at)}${element}${html.slice(at)}`;
}
