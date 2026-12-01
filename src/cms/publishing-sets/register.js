// A post's publishing set in Sveltia (ADR 0084): two fields last in the status group, after the
// triggers. "Published with" lists the other posts this one is published with, each a link to its
// form with a button that takes it out, and picks others, of any type, by title, among posts that
// have never gone out; on a post that has gone out it says why it is offered nothing. "Publish the
// translations together", on a site in several languages alone, uncouples a post's translations,
// on by default, and is written to the post's source file only while it is off.
//
// The set itself is kept in the source's file of publishing sets, not in a post's file: what the
// field picks and takes out waits for the post's save, and is then written to that file by a commit
// of its own (save.js), so that no other post's source file is written. Save is stopped where a
// post picked has gone out meanwhile, naming it.

import { signedInCredential } from '../credential.js';
import { say } from '../interface-language.js';
import { useReadOnly } from '../lock/read-only.js';
import { plain } from '../plain.js';
import { readStatus } from '../publishing/status.js';
import { refuseAtSave } from '../refusals.js';
import { sourceOf } from '../source.js';
import { changedSets, othersOf } from '../../format/publishing-sets.js';
import { membersShown, postsKnown } from './model.js';
import { readSetsFile, saveSets } from './save.js';
import { PUBLISHED_WITH_WIDGET, TRANSLATIONS_TOGETHER_WIDGET } from './widget.js';

const TEXT = { margin: '4px 0', font: '14px/1.4 system-ui, sans-serif', overflowWrap: 'anywhere' };
const QUIET = { ...TEXT, color: 'var(--sui-secondary-foreground-color, #6e7781)' };
const LIST = { margin: '4px 0 8px', padding: 0, listStyle: 'none', font: '14px/1.4 system-ui, sans-serif' };
const ROW = { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', margin: '4px 0' };

// The form a post is edited in, by its collection and ID, a new post's with none yet.
const formOf = (entry) => `${entry?.get('collection') ?? ''}/${entry?.get('slug') ?? ''}`;

// What is picked and taken out in each form open in this tab, until its post's save writes it:
// { added, removed }, each a set of IDs, by the form.
const pending = new Map();
const changesOf = (form) => {
  if (!pending.has(form)) pending.set(form, { added: new Set(), removed: new Set() });
  return pending.get(form);
};

export function registerPublishingSets(CMS, config) {
  const React = globalThis.__SVELTIA_CMS_REACT__;
  const h = React.createElement;
  const source = { ...sourceOf(config), credential: signedInCredential };

  CMS.registerFieldType(PUBLISHED_WITH_WIDGET, function KonziloPublishedWith({ entry, field, forID }) {
    const types = Object.fromEntries((plain(field?.get('types')) ?? []).map(({ name, label }) => [name, label]));
    const readOnly = useReadOnly(React);
    const form = formOf(entry);
    const id = entry?.get('slug') ?? '';
    const [known, setKnown] = React.useState(undefined);
    const [, redraw] = React.useState(0);
    const [chosen, setChosen] = React.useState('');
    React.useEffect(() => {
      let gone = false;
      void Promise.all([readStatus({ credential: signedInCredential }), source.api && id ? readSetsFile(source).catch(() => null) : Promise.resolve([])]).then(([status, sets]) => {
        if (!gone) setKnown(status === null || sets === null ? null : { posts: postsKnown(status), others: othersOf(sets, id) });
      });
      return () => {
        gone = true;
      };
    }, [id]);
    if (known === undefined) return null;
    if (known === null) return h('p', { style: QUIET }, say('publishedWith.unknown'));
    const { posts, others } = known;
    if (posts.get(id)?.wentOut) return h('p', { style: QUIET, 'data-free': '' }, say('publishedWith.free'));
    const changes = changesOf(form);
    const members = membersShown({ others, added: [...changes.added], removed: [...changes.removed], posts });
    const offered = [...posts.values()].filter((one) => one.id !== id && !one.wentOut && !members.includes(one.id)).sort((a, b) => a.title.localeCompare(b.title));
    const titleOf = (one) => posts.get(one)?.title ?? one;
    const take = (one) => {
      changes.added.delete(one);
      if (others.includes(one)) changes.removed.add(one);
      redraw((n) => n + 1);
    };
    const add = () => {
      if (!chosen) return;
      changes.removed.delete(chosen);
      if (!others.includes(chosen)) changes.added.add(chosen);
      setChosen('');
    };
    return h('div', { className: 'konzilo-published-with' },
      members.length === 0
        ? h('p', { style: QUIET }, say('publishedWith.none'))
        : h('ul', { style: LIST, 'aria-labelledby': `${forID}-label` }, members.map((one) => h('li', { key: one, style: ROW },
          h('a', { href: `#/collections/${encodeURIComponent(posts.get(one)?.collection ?? '')}/entries/${encodeURIComponent(one)}` }, titleOf(one)),
          readOnly ? null : h('button', { type: 'button', className: 'konzilo-part-button', 'aria-label': say('publishedWith.takeOutOf', { post: titleOf(one) }), onClick: () => take(one) }, say('publishedWith.takeOut'))))),
      readOnly ? null : h('div', { style: ROW },
        h('label', { htmlFor: `${forID}-pick` }, say('publishedWith.pick')),
        h('select', { id: `${forID}-pick`, className: 'konzilo-part-input konzilo-part-select', value: chosen, onChange: (event) => setChosen(event.target.value) },
          h('option', { value: '' }, say('publishedWith.choose')),
          offered.map((one) => h('option', { key: one.id, value: one.id }, types[one.type] ? say('publishedWith.option', { title: one.title, type: types[one.type] }) : one.title))),
        h('button', { type: 'button', className: 'konzilo-part-add', disabled: !chosen, onClick: add }, say('publishedWith.add'))),
      h('p', { style: QUIET }, say('publishedWith.about')));
  });

  // On by default: absent, the translations go out together; off, the source file says `false`.
  CMS.registerFieldType(TRANSLATIONS_TOGETHER_WIDGET, function KonziloTranslationsTogether({ value, onChange, forID }) {
    const readOnly = useReadOnly(React);
    const on = plain(value) !== false;
    return h('div', { style: ROW },
      h('input', { id: forID, type: 'checkbox', checked: on, disabled: readOnly, onChange: (event) => onChange(event.target.checked ? '' : false) }),
      h('label', { htmlFor: forID }, say('form.translationsTogether')));
  });

  // At Save, a post picked that has gone out meanwhile stops it, naming the post.
  CMS.registerEventListener({
    name: 'preSave',
    handler: async ({ entry }) => {
      const changes = pending.get(formOf(entry));
      if (!changes || changes.added.size === 0) return;
      const posts = postsKnown(await readStatus({ credential: signedInCredential }));
      const out = [...changes.added].find((one) => posts.get(one)?.wentOut);
      if (out) refuseAtSave(say('publishedWith.wentOut', { post: posts.get(out).title }));
    },
  });

  // Once the post is saved, what its form picked and took out is written to the file of sets, the
  // posts that are no more taken out with it. One that cannot be written stays, for the next save.
  CMS.registerEventListener({
    name: 'postSave',
    handler: async ({ entry }) => {
      const id = entry.get('slug');
      const form = [formOf(entry), `${entry.get('collection')}/`].find((one) => pending.has(one));
      if (!id || !form || !source.api) return;
      const { added, removed } = pending.get(form);
      if (added.size === 0 && removed.size === 0) return;
      try {
        const status = await readStatus({ credential: signedInCredential });
        const posts = status ? postsKnown(status) : null;
        await saveSets({
          ...source,
          change: (sets) => changedSets(sets, id, { added: [...added], removed: [...removed], gone: posts ? sets.flat().filter((one) => one !== id && !posts.has(one) && !added.has(one)) : [] }),
          message: `Publishing set of ${entry.get('collection')} “${id}”`,
        });
        pending.delete(form);
      } catch (error) {
        console.warn(`The publishing set could not be saved: ${error.message}`);
        globalThis.alert?.(say('publishedWith.notSaved'));
      }
    },
  });
}
