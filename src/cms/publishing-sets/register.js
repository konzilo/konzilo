// A post's publishing set in Sveltia (ADR 0084): two fields last in the status group, after the
// triggers. "Published with" lists the other posts this one is published with, each a link to its
// form with a button that takes it out, and picks others, of any type, by title, among posts that
// have never gone out, a coming version among them, named as one by its post's title (ADR 0098),
// but a legal page's, which an Admin alone picks, as an Admin alone changes a set that holds one; on
// a post that has gone out it says why it is offered nothing. "Publish the
// translations together", on a site in several languages alone, uncouples a post's translations,
// on by default, and is written to the post's source file only while it is off.
//
// The set itself is kept in the source's file of publishing sets, not in a post's file: what the
// field picks and takes out is its value, { added, removed }, which changes the form, so that Save
// may be pressed, and which the post's file never holds (groups/source.js); once the post is saved,
// it is written to the file of sets by a commit of its own (save.js), so that no other post's
// source file is written. Save is stopped where a post picked has gone out meanwhile, or is no
// more known to the service, naming it. Revert Changes and Clear forget what was picked. Where the
// file of sets cannot be saved, the editor is told so, and the field is given back what it held
// once Sveltia has taken the post as saved, which changes the form again, so that Save may be
// pressed once more.
//
// "Published with" asks the service and the source before it can say what it holds, and stands
// meanwhile in the room it most often takes once it has read, saying that it reads, with its
// picker switched off (reading.js), so that nothing under it in the form moves when it has read.

import { signedInCredential } from '../credential.js';
import { say } from '../interface-language.js';
import { useLockAsked, useReadOnly } from '../lock/read-only.js';
import { plain } from '../plain.js';
import { readStatus } from '../publishing/status.js';
import { busyWhile, keepRead, lastRead, readingLine } from '../reading.js';
import { refuseAtSave } from '../refusals.js';
import { useShownStatus } from '../shown-status.js';
import { sourceOf } from '../source.js';
import { isComingFolder } from '../../format/coming-version.js';
import { othersOf, PUBLISHED_WITH } from '../../format/publishing-sets.js';
import { postValues } from '../groups/values.js';
import { memberNamed, membersShown, postsKnown } from './model.js';
import { readSetsFile, saveSetOf } from './save.js';
import { PUBLISHED_WITH_WIDGET, TRANSLATIONS_TOGETHER_WIDGET } from './widget.js';

const TEXT = { margin: '4px 0', font: '14px/1.4 system-ui, sans-serif', overflowWrap: 'anywhere' };
const QUIET = { ...TEXT, color: 'var(--sui-secondary-foreground-color, #6e7781)' };
const LIST = { margin: '4px 0 8px', padding: 0, listStyle: 'none', font: '14px/1.4 system-ui, sans-serif' };
const ROW = { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', margin: '4px 0' };

// The form a post is edited in, by its collection and ID, a new post's with none yet.
const formOf = (entry) => `${entry?.get('collection') ?? ''}/${entry?.get('slug') ?? ''}`;

// What a form's field holds: what is picked and taken out, { added, removed }, each a list of IDs.
const changesIn = (value) => {
  const given = plain(value);
  return { added: Array.isArray(given?.added) ? given.added : [], removed: Array.isArray(given?.removed) ? given.removed : [] };
};

// A member's name as the field shows it, `named` as memberNamed() gives it: a post's title, and a
// coming version as one of its post, by the post's title (ADR 0098); what its button to take it out
// says to a screen reader; and the refusal at Save of one that has gone out meanwhile, and of one
// the service no longer knows: a post deleted, and a coming version gone out into its post's own
// file or deleted, which cannot be told apart once its file is gone.
const shownAs = ({ title, version }) => (version ? say('publishedWith.version', { title }) : title);
const takeOutWords = ({ title, version }) => (version ? say('publishedWith.takeVersionOutOf', { title }) : say('publishedWith.takeOutOf', { post: title }));
const wentOutWords = ({ title, version }) => (version ? say('publishedWith.versionWentOut', { title }) : say('publishedWith.wentOut', { post: title }));
const goneWords = ({ title, version }) => (version ? say('publishedWith.versionGone', { title }) : say('publishedWith.gone', { post: title }));

// What each form's save is to write, from its field's value as Save is pressed, by the form, until
// the save is over.
const saving = new Map();

// What each saved post's form picked and took out where the file of sets could not be saved, by
// the post's collection and ID, until its field is given it back.
const unsaved = new Map();

// The fields shown, each read again once a save has written the file of sets, or could not.
const shown = new Set();

// What the field last read, for a form drawn anew (reading.js): the posts the service knows, kept
// once, and the other members of each form's post.
const POSTS = `${PUBLISHED_WITH_WIDGET} posts`;
const othersIn = (form) => `${PUBLISHED_WITH_WIDGET} ${form}`;
const lastKnown = (form) => {
  const posts = lastRead(signedInCredential, POSTS);
  const others = lastRead(signedInCredential, othersIn(form));
  return posts && others ? { posts, others } : undefined;
};
const keepKnown = (form, { posts, others }) => {
  keepRead(signedInCredential, POSTS, posts);
  keepRead(signedInCredential, othersIn(form), others);
};

export function registerPublishingSets(CMS, config) {
  const React = globalThis.__SVELTIA_CMS_REACT__;
  const h = React.createElement;
  const source = { ...sourceOf(config), credential: signedInCredential };

  CMS.registerFieldType(PUBLISHED_WITH_WIDGET, function KonziloPublishedWith({ value, onChange, entry, field, forID }) {
    const types = Object.fromEntries((plain(field?.get('types')) ?? []).map(({ name, label }) => [name, label]));
    const readOnly = useReadOnly(React);
    // A form read-only only until its lock is answered for can most often be changed then, so its
    // controls stand meanwhile, switched off (read-only.js).
    const lockAsked = useLockAsked(React);
    const id = entry?.get('slug') ?? '';
    // The status the form shows, which a post that went out at its moment is shown by too.
    const shownStatus = useShownStatus(React, entry);
    // What this drawing of the field has read, and until it has, what the post's form last read.
    const [answer, setAnswer] = React.useState(undefined);
    const [chosen, setChosen] = React.useState('');
    const [read, readAgain] = React.useState(0);
    React.useEffect(() => {
      const again = () => readAgain((n) => n + 1);
      shown.add(again);
      return () => shown.delete(again);
    }, []);
    // What could not be saved is given back with a count of the tries, which makes it another
    // value than the one Sveltia saved the post with, so that the form is changed again.
    React.useEffect(() => {
      const form = formOf(entry);
      if (!unsaved.has(form)) return;
      const again = unsaved.get(form);
      unsaved.delete(form);
      onChange({ ...again, tries: (plain(value)?.tries ?? 0) + 1 });
    }, [id, read]);
    React.useEffect(() => {
      let gone = false;
      const form = formOf(entry);
      void Promise.all([readStatus({ credential: signedInCredential }), source.api && id ? readSetsFile(source).catch(() => null) : Promise.resolve([])]).then(([status, sets]) => {
        if (gone) return;
        const next = status === null || sets === null ? null : { posts: postsKnown(status), others: othersOf(sets, id) };
        if (next) keepKnown(form, next);
        setAnswer(next);
      });
      return () => {
        gone = true;
      };
    }, [id, read]);
    const known = answer === undefined ? lastKnown(formOf(entry)) : answer;
    if (known === null) return h('p', { style: QUIET }, say('publishedWith.unknown'));
    // Until it has read, it stands as it most often does once it has (reading.js): as a post
    // published alone, with nothing to pick among.
    const reading = known === undefined;
    const { posts, others } = known ?? { posts: new Map(), others: [] };
    // A saved post whose form shows it published has most often gone out, and is then offered
    // nothing. A coming version's form that says published has not: once one has gone out, its
    // form is its post's, and locked.
    if (reading && id && !isComingFolder(entry?.get('collection')) && shownStatus.status === 'published') return h('div', { className: 'konzilo-published-with', ...busyWhile(true) }, readingLine(say('publishedWith.reading'), { style: QUIET, room: say('publishedWith.free') }));
    if (posts.get(id)?.wentOut) return h('p', { style: QUIET, 'data-free': '' }, say('publishedWith.free'));
    const changes = changesIn(value);
    const members = membersShown({ others, ...changes, posts });
    // A set that holds a legal page's coming version is an Admin's alone to change, as the coming
    // version is (ADR 0098): anyone else is shown it, with nothing to change it by, and why.
    const adminsSet = members.some((one) => posts.get(one)?.adminOnly);
    const offers = (!readOnly || lockAsked) && !adminsSet;
    // A member as it is named: a post by its title, and a coming version by its post's, as one
    // (ADR 0098).
    const titleOf = (one) => shownAs(memberNamed(posts, one));
    const offered = [...posts.values()].filter((one) => one.id !== id && !one.wentOut && !one.adminOnly && !members.includes(one.id)).map((one) => ({ ...one, title: titleOf(one.id) })).sort((a, b) => a.title.localeCompare(b.title));
    const change = (next) => onChange(next.added.length === 0 && next.removed.length === 0 ? '' : next);
    const take = (one) => change({ added: changes.added.filter((other) => other !== one), removed: others.includes(one) ? [...new Set([...changes.removed, one])] : changes.removed });
    const add = () => {
      if (!chosen) return;
      change({ added: others.includes(chosen) ? changes.added : [...new Set([...changes.added, chosen])], removed: changes.removed.filter((other) => other !== chosen) });
      setChosen('');
    };
    return h('div', { className: 'konzilo-published-with', ...busyWhile(reading) },
      reading ? readingLine(say('publishedWith.reading'), { style: QUIET, room: say('publishedWith.none') }) : members.length === 0
        ? h('p', { style: QUIET }, say('publishedWith.none'))
        : h('ul', { style: LIST, 'aria-labelledby': `${forID}-label` }, members.map((one) => h('li', { key: one, style: ROW },
          h('a', { href: `#/collections/${encodeURIComponent(posts.get(one)?.collection ?? '')}/entries/${encodeURIComponent(one)}` }, titleOf(one)),
          offers ? h('button', { type: 'button', className: 'konzilo-part-button', 'aria-label': takeOutWords(memberNamed(posts, one)), disabled: lockAsked, onClick: () => take(one) }, say('publishedWith.takeOut')) : null))),
      !offers ? null : h('div', { style: ROW },
        h('label', { htmlFor: `${forID}-pick` }, say('publishedWith.pick')),
        h('select', { id: `${forID}-pick`, className: 'konzilo-part-input konzilo-part-select', value: chosen, disabled: reading || lockAsked, onChange: (event) => setChosen(event.target.value) },
          h('option', { value: '' }, say('publishedWith.choose')),
          offered.map((one) => h('option', { key: one.id, value: one.id }, types[one.type] ? say('publishedWith.option', { title: one.title, type: types[one.type] }) : one.title))),
        h('button', { type: 'button', className: 'konzilo-part-add', disabled: !chosen || lockAsked, onClick: add }, say('publishedWith.add'))),
      adminsSet ? h('p', { style: QUIET, 'data-admin-only': '' }, say('publishedWith.adminOnly')) : null,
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

  // At Save, a post picked that has gone out meanwhile, or that the service no longer knows, stops
  // it, naming the post as the field showed it, and so does a change by anyone but an Admin to a
  // set with a legal page's coming version; else what the field holds is kept for the save to
  // write once it is over. Where the service does not answer, nothing is known to stop it by.
  CMS.registerEventListener({
    name: 'preSave',
    handler: async ({ entry }) => {
      const form = formOf(entry);
      saving.delete(form);
      const changes = changesIn(postValues(entry.get('data'))[PUBLISHED_WITH]);
      if (changes.added.length === 0 && changes.removed.length === 0) return;
      const status = await readStatus({ credential: signedInCredential });
      const posts = postsKnown(status);
      const named = (one) => memberNamed(new Map([...(lastRead(signedInCredential, POSTS) ?? []), ...posts]), one);
      const out = changes.added.find((one) => posts.get(one)?.wentOut);
      if (out) refuseAtSave(wentOutWords(named(out)));
      const gone = status === null ? undefined : changes.added.find((one) => !posts.has(one));
      if (gone) refuseAtSave(goneWords(named(gone)));
      // A legal page's coming version is picked by an Admin alone, and a set that holds one is
      // changed by an Admin alone (ADR 0098), as the source's file of sets stands at the save.
      const adminOnly = (one) => posts.get(one)?.adminOnly === true;
      const id = entry.get('slug');
      let held = false;
      if (!changes.added.some(adminOnly) && source.api && id && [...posts.values()].some((one) => one.adminOnly)) {
        const sets = await readSetsFile(source).catch(() => null);
        held = sets !== null && othersOf(sets, id).some(adminOnly);
      }
      if (held || changes.added.some(adminOnly)) refuseAtSave(say('publishedWith.adminOnly'));
      saving.set(form, changes);
    },
  });

  // Once the post is saved, what its form picked and took out is written to the file of sets, the
  // posts that are no more taken out with it (save.js). One that cannot be written is said, and is
  // given back to the field once Sveltia is done with the save, after this listener.
  CMS.registerEventListener({
    name: 'postSave',
    handler: async ({ entry }) => {
      const id = entry.get('slug');
      const form = [formOf(entry), `${entry.get('collection')}/`].find((one) => saving.has(one));
      if (!id || !form) return;
      const { added, removed } = saving.get(form);
      saving.delete(form);
      if (!source.api) return;
      try {
        const status = await readStatus({ credential: signedInCredential });
        await saveSetOf({ ...source, id, added, removed, known: status ? [...postsKnown(status).keys()] : null, message: `Publishing set of ${entry.get('collection')} “${id}”` });
        for (const again of shown) again();
      } catch (error) {
        console.warn(`The publishing set could not be saved: ${error.message}`);
        unsaved.set(`${entry.get('collection')}/${id}`, { added, removed });
        globalThis.alert?.(say('publishedWith.notSaved'));
        setTimeout(() => {
          for (const again of shown) again();
        });
      }
    },
  });
}
