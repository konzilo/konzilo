// The field of the type `post` in Sveltia (ADR 0088), in place of a relation, which names one
// collection and keeps no order an editor gives (field.js). It loads when an entry opens, and reads
// the list of titles with every post in it, with the credential of whoever is signed in; with no
// repository to ask, it shows the IDs it holds.
//
// The field's settings in the configuration: `types`, those it chooses among, each { name, label };
// `multiple`, false where it takes one post at most; and `max`, the most it takes, where it has one.

import { signedInCredential } from '../credential.js';
import { paneLocaleOf } from '../form-language.js';
import { useReadOnly } from '../lock/read-only.js';
import { plain } from '../plain.js';
import { sourceOf } from '../source.js';
import { titlesWithEveryPost } from '../body/titles.js';
import { ESCAPE_EVENT, POSTS_WIDGET } from './widget.js';

export { POSTS_WIDGET };

export function registerPostsField(CMS, config) {
  const { api } = sourceOf(config);
  // The page's one list with every post in it, which a body's post lists read too, asked for again
  // once it is old.
  const titles = api ? titlesWithEveryPost({ credential: signedInCredential }) : null;

  // Sveltia leaves the entry at an Escape, which it hears on the window before anything on the
  // page does. Heard here first, an Escape is the box's while it has a list to close or words to
  // clear (field.js), and Sveltia's otherwise.
  globalThis.addEventListener('keydown', (event) => {
    const box = event.target;
    if (event.key !== 'Escape' || !box?.matches?.('.konzilo-posts-input')) return;
    if (box.getAttribute('aria-expanded') !== 'true' && box.value === '') return;
    event.stopImmediatePropagation();
    event.preventDefault();
    box.dispatchEvent(new CustomEvent(ESCAPE_EVENT));
  }, { capture: true });

  CMS.registerFieldType(POSTS_WIDGET, function KonziloPosts({ value, onChange, field, forID, readonly = false }) {
    const React = window.__SVELTIA_CMS_REACT__;
    const host = React.useRef(null);
    const live = React.useRef(null);
    const latest = React.useRef({ onChange, value });
    latest.current = { onChange, value };
    const readOnly = useReadOnly(React) || readonly === true;
    React.useEffect(() => {
      let gone = false;
      void import('./field.js').then(({ mountPostsField }) => {
        if (gone) return;
        live.current = mountPostsField(host.current, {
          value: plain(latest.current.value),
          changed: (next) => latest.current.onChange(next),
          titles,
          label: plain(field.get('label')) ?? '',
          types: plain(field.get('types')) ?? [],
          single: plain(field.get('multiple')) === false,
          max: plain(field.get('max')) ?? undefined,
          language: paneLocaleOf(host.current),
          readOnly,
          forID,
        });
      });
      return () => {
        gone = true;
        live.current?.destroy();
      };
    }, [readOnly]);
    React.useEffect(() => {
      live.current?.setValue(plain(value));
    }, [value]);
    return React.createElement('div', { ref: host, className: 'konzilo-posts-host' });
  });
}
