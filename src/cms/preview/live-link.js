// The link to the live preview as the editor draws it (ADR 0032): a link in words beside an icon,
// which the browser follows in the same window, or in a new tab by its own means, since it is a
// link; greyed where it leads nowhere, with the reason beside it in words, never on hover alone;
// and, where the form holds unsaved changes, a question first, the changes kept as a draft backup
// before it is followed, as Sveltia keeps them when a form is left.

let made = 0;

// `link()`: where it leads now, as liveLink() gives it. `words`: { name, post, start, unsaved,
// refused }, its name, where it leads, and why it leads nowhere. `modified()`: whether the form open
// holds unsaved changes; `ask()`: whether to leave them, answered; `keep()`: keeps them; `go(href)`:
// follows the link. The element's `follow()` draws it anew, for where it leads now.
export function liveLinkIn(document, { link, words, modified, ask, keep, go }) {
  made += 1;
  const element = document.createElement('span');
  element.className = 'konzilo-live-link';
  const anchor = document.createElement('a');
  anchor.className = 'konzilo-live-link-anchor';
  const icon = document.createElement('span');
  icon.className = 'material-symbols-outlined';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = 'visibility';
  const name = document.createElement('span');
  name.textContent = words.name;
  anchor.append(icon, name);
  const why = document.createElement('span');
  why.className = 'konzilo-live-link-why';
  why.id = `konzilo-live-link-why-${made}`;
  element.append(anchor, why);

  let shown = link();
  const follow = () => {
    shown = link();
    if (shown.href === null) {
      anchor.removeAttribute('href');
      anchor.setAttribute('role', 'link');
      anchor.setAttribute('aria-disabled', 'true');
      anchor.setAttribute('aria-describedby', why.id);
      anchor.removeAttribute('title');
      why.textContent = words[shown.why];
      why.hidden = false;
    } else {
      anchor.href = shown.href;
      anchor.removeAttribute('role');
      anchor.removeAttribute('aria-disabled');
      anchor.removeAttribute('aria-describedby');
      anchor.title = words[shown.to];
      why.textContent = '';
      why.hidden = true;
    }
  };

  // Sveltia's routes change the address without a word at times, as a new post saved takes its own.
  anchor.addEventListener('pointerenter', follow);
  anchor.addEventListener('focus', follow);
  anchor.addEventListener('click', (event) => {
    follow();
    // The editor marks a link to another origin, as it is pressed, to open in a new tab, which this
    // one leaves to the browser's own means.
    anchor.removeAttribute('target');
    anchor.removeAttribute('rel');
    if (shown.href === null) {
      event.preventDefault();
      return;
    }
    // A new tab or window, by the browser's own means, leaves the form where it is.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!modified()) return;
    event.preventDefault();
    const href = shown.href;
    (async () => {
      if (!await ask()) return;
      await keep();
      go(href);
    })();
  });

  follow();
  element.follow = follow;
  return element;
}
