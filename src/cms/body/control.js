// The body field as Sveltia's custom field type: a small React control, which loads the field
// when an entry opens, so that Sveltia's first paint pays for neither Crepe nor Sätteri.
//
// Crossing Sveltia's responsive breakpoint remounts a control. The field is kept across that,
// by its entry and name, so that a remount changes nothing and the editor keeps its undo.

import { say } from '../interface-language.js';
import { plain } from '../plain.js';

const KEEP_FOR = 2000;
const kept = new Map();

const loadField = () => import('./field.js');

// A control's ID changes with each mount, and its props do not say which language it is in, so
// a field is found again by its entry, its name and the value it holds. Two languages with one
// value can only be told apart by their undo, which a person would not miss across a remount.
const keyOf = (field, entry, value) => [entry?.get?.('collection'), entry?.get?.('slug'), field.get('name'), value ?? ''].join('|');

// The language an entry is edited in, on a site in `languages`, more than one: the one its path
// names, `articles/sv/…`, or, for a new entry with no path yet, the one of them it does not hold
// beside this one, which Sveltia gives as `i18n`; else null.
export function entryLanguage(entry, languages) {
  if (languages.length < 2) return null;
  const folders = String(entry?.get?.('path') ?? '').split('/').slice(0, -1);
  const named = languages.find((tag) => folders.includes(tag));
  if (named) return named;
  const beside = Object.keys(plain(entry?.get?.('i18n')) ?? {});
  const left = languages.filter((tag) => !beside.includes(tag));
  return left.length === 1 ? left[0] : null;
}

// `terms(folder)`: the terms of a taxonomy's folder, which a post list names (register.js).
// `titles`: the list of titles internal links are chosen from (titles.js), or null; `posts`: the
// same with every post in it, which a post list's condition on a field of the type `post` chooses
// from, or null. `languages`: the tags of the site's languages.
export function bodyControl({ adminHost, library = null, terms = null, titles = null, posts = null, languages = [], load = loadField }) {
  return function KonziloBody(props) {
    const React = window.__SVELTIA_CMS_REACT__;
    const { value, onChange, field, entry, forID } = props;
    const host = React.useRef(null);
    const live = React.useRef(null);
    const latest = React.useRef(onChange);
    latest.current = onChange;
    // The field takes a while to load, and a backup restored meanwhile is what it must open on.
    const latestValue = React.useRef(value);
    latestValue.current = value;

    React.useEffect(() => {
      const held = kept.get(keyOf(field, entry, value));
      if (held) {
        clearTimeout(held.timer);
        kept.delete(held.key);
        host.current.append(held.field.frame);
        live.current = held.field;
        held.setChanged((next) => latest.current(next));
      } else {
        let changedTo = (next) => latest.current(next);
        void load().then(({ mountBodyField }) => {
          if (host.current === null) return;
          const made = mountBodyField(host.current, {
            value: latestValue.current,
            changed: (next) => changedTo(next),
            elements: plain(field.get('elements')) ?? [],
            site: {
              forms: plain(field.get('forms')) ?? [],
              editable: plain(field.get('editable')) ?? {},
              formLabels: plain(field.get('formLabels')) ?? {},
              countsWithoutStorage: plain(field.get('countsWithoutStorage')) === true,
              lists: plain(field.get('lists')) ?? null,
              within: plain(field.get('within')) ?? null,
              terms,
              titles,
              posts,
              links: plain(field.get('links')) ?? {},
              language: entryLanguage(entry, languages),
            },
            adminHost,
            library,
            smallestWidth: plain(field.get('smallestWidth')) ?? null,
            frames: plain(field.get('frames')) ?? [],
            textClass: plain(field.get('textClass')) ?? null,
          });
          made.setChanged = (to) => {
            changedTo = to;
          };
          live.current = made;
        }, (error) => {
          // A build replaced while the page was open, or a dropped connection.
          console.warn(`The body field did not load: ${error.message}`);
          if (host.current !== null) host.current.textContent = say('body.off');
        });
      }
      return () => {
        const leaving = live.current;
        live.current = null;
        if (!leaving) return;
        leaving.flush();
        leaving.frame.remove();
        const key = keyOf(field, entry, leaving.value);
        const timer = setTimeout(() => {
          if (kept.get(key)?.field === leaving) kept.delete(key);
          leaving.destroy();
        }, KEEP_FOR);
        kept.set(key, { key, field: leaving, timer, setChanged: leaving.setChanged });
      };
    }, []);

    React.useEffect(() => {
      live.current?.setValue(value);
    }, [value]);

    return React.createElement('div', { ref: host, id: forID, className: 'kz-body-host' });
  };
}
