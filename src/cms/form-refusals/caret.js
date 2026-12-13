// The caret put at a line of a body shown as Markdown in a textarea, as the count beside Save
// leads to the block a refusal stands on in that view (lead.js): at the start of the line the
// refusal is about, with the line in sight and the focus in the text.

// Where a line of a text starts, counted in the text as a textarea counts: `line` from 1, and the
// last line's start for a line past the end.
export function lineStart(text, line) {
  let at = 0;
  for (let passed = 1; passed < line; passed += 1) {
    const next = text.indexOf('\n', at);
    if (next === -1) break;
    at = next + 1;
  }
  return at;
}

// `textarea`: the field's. `line`: the line of the body, from 1.
export function caretAtLine(textarea, line) {
  const at = lineStart(textarea.value, line);
  textarea.focus({ preventScroll: true });
  textarea.setSelectionRange(at, at);
  // A browser brings the caret into sight only as it is typed at, so the text is scrolled to the
  // line, in the middle of what is in sight, by the height of a line.
  const height = Number.parseFloat(getComputedStyle(textarea).lineHeight);
  const lines = textarea.value.slice(0, at).split('\n').length - 1;
  if (Number.isFinite(height)) textarea.scrollTop = Math.max(0, lines * height - (textarea.clientHeight - height) / 2);
  textarea.scrollIntoView({ block: 'nearest' });
}
