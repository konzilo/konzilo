// The count of the open form's refusals as the editor draws it beside Save (ADR 0097): a button
// that says how many the page has, in words beside an icon, gone at none, and whose press leads to
// the next refused block. It stands in a place whose changes a screen reader is told of, which is
// there before the first refusal is, so that the first is told too.

// `count()`: how many refusals the page has now. `words`: { one, many(n), next }, the count of
// one, of more, and what a press does. `lead()`: leads to the next refused block. The element's
// `follow()` draws it anew, for the count as it is now.
export function refusalsCount(document, { count, words, lead }) {
  const element = document.createElement('span');
  element.className = 'konzilo-refusals';
  element.setAttribute('role', 'status');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'konzilo-refusals-button';
  button.title = words.next;
  const icon = document.createElement('span');
  icon.className = 'konzilo-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = 'warning';
  const said = document.createElement('span');
  button.append(icon, said);
  button.addEventListener('click', () => lead());
  element.append(button);

  const follow = () => {
    const n = count();
    const now = n === 0 ? '' : n === 1 ? words.one : words.many(n);
    if (said.textContent !== now) said.textContent = now;
    button.hidden = n === 0;
  };
  follow();
  element.follow = follow;
  return element;
}
