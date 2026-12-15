// A coming version's form in Sveltia (ADR 0098): the fields only it has, and its own check at Save.
//
// What says that the form is a coming version's stands above its fields: a field whose value is
// the ID of its post, which names the post by its title, as a link to the post's form, and says
// that visitors read the post as it is published until the version goes out, or, where nothing of
// the post is published, that the version goes out only once the post is, or, once it has gone
// out, that it is now the post. It asks the service
// for the title, and stands meanwhile in the room it takes once it has read, saying that it reads
// (reading.js), so that nothing under it in the form moves.
//
// The post's date, in the status group, is Sveltia's own control of a date and time. While the
// choice under the triggers says that the post is dated by the moment the version goes out, it
// takes nothing, shows none and says so. Where the form holds no date and the choice is off, it is
// given the date the post has on the site, as the publish status says it, since a post that went
// out by its triggers or with a publishing set has its date from no source file, and a coming
// version with none would date it anew.
//
// At Save, a coming version is stopped where its date lies after the moment it goes out, as far as
// the form knows that moment, naming the two fields that disagree, since the build would refuse it
// then; and one scheduled for a moment alone is stopped where another coming version of the same
// post, in the same language, is scheduled for that moment, naming the other, as the source holds
// it: only one of them could replace the post then.
//
// The fields' settings in the configuration (config.js):
//   collection: <name>   the collection of the type's posts, in which the post's form is

import { DATE_BY_MOMENT, VERSION_MOMENT, VERSION_OF } from '../../format/coming-version.js';
import { SCHEDULED } from '../../format/post-status.js';
import { triggersGiven } from '../../format/triggers.js';
import { signedInCredential } from '../credential.js';
import { ownLanguage, usePaneLocale } from '../form-language.js';
import { postValues } from '../groups/values.js';
import { languageTag, say, sayParts } from '../interface-language.js';
import { useReadOnly, useReadOnlyWhy } from '../lock/read-only.js';
import { plain } from '../plain.js';
import { readStatus } from '../publishing/status.js';
import { busyWhile, keepRead, lastRead, readingLine } from '../reading.js';
import { aboutLanguage, refuseAtSave } from '../refusals.js';
import { sourceOf, sourceReader } from '../source.js';
import { momentInZone } from '../../trigger-words.js';
import { dateAfterOut, languageOfPane, otherAtMoment, postKnown, versionsIn } from './model.js';
import { DATE_BY_MOMENT_WIDGET, VERSION_DATE_WIDGET, VERSION_OF_WIDGET } from './widget.js';

const TEXT = { margin: '4px 0', font: '14px/1.4 system-ui, sans-serif', overflowWrap: 'anywhere' };
const ROW = { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', margin: '4px 0' };

// What the fields last read of a post, for a form drawn anew (reading.js), by the post's
// collection, its ID and the language of the form's pane.
const nameOf = ({ collection, id, language }) => `${VERSION_OF_WIDGET} ${collection}/${id}/${language ?? ''}`;

export function registerComingVersion(CMS, config) {
  const React = globalThis.__SVELTIA_CMS_REACT__;
  const h = React.createElement;
  const { api, repository, branch } = sourceOf(config);
  const source = api ? sourceReader({ api, repository, branch, credential: signedInCredential }) : null;

  // The post a form is a coming version of, as the service knows it in the language of the form's
  // pane: [host, post], `host` the ref of the field's outermost element, and `post` undefined
  // until it has read, null where the service cannot be read, { known: null } where the source
  // holds no such post, and else { known: { title, date } }. What the form last read of the post
  // is given at once.
  function usePost(collection, id) {
    const [host, pane] = usePaneLocale(React);
    const language = languageOfPane(pane);
    const [answer, setAnswer] = React.useState(undefined);
    const place = { collection, id, language: language ?? null };
    React.useEffect(() => {
      if (language === undefined || !id) return undefined;
      let gone = false;
      void readStatus({ credential: signedInCredential }).then((status) => {
        if (gone) return;
        const next = status === null ? null : { known: postKnown(status, place) };
        if (next) keepRead(signedInCredential, nameOf(place), next);
        setAnswer(next);
      });
      return () => {
        gone = true;
      };
    }, [collection, id, language]);
    if (!id) return [host, { known: null }];
    return [host, answer === undefined ? lastRead(signedInCredential, nameOf(place)) : answer];
  }

  CMS.registerFieldType(VERSION_OF_WIDGET, function KonziloVersionOf({ value, field }) {
    const id = String(plain(value) ?? '');
    const collection = plain(field.get('collection'));
    const [host, post] = usePost(collection, id);
    // One that has gone out is its post, as the form's lock says (lock/keeper.js): the field says
    // so, by the post's title where it is read, and nothing of what visitors read until then.
    const wentOut = useReadOnlyWhy(React) === 'wentOut';
    if (wentOut && !post?.known) return h('div', { ref: host, className: 'konzilo-version-of' }, h('p', { style: TEXT, 'data-went-out': '' }, say('comingVersion.wentOutUnread')));
    if (wentOut) {
      const link = h('a', { key: 'post', href: `#/collections/${encodeURIComponent(collection)}/entries/${encodeURIComponent(id)}` }, post.known.title);
      return h('div', { ref: host, className: 'konzilo-version-of' }, h('p', { style: TEXT, 'data-went-out': '' }, ...sayParts('comingVersion.wentOut', { post: link })));
    }
    const until = h('p', { style: TEXT }, say('comingVersion.until'));
    if (post === undefined) return h('div', { ref: host, className: 'konzilo-version-of', ...busyWhile(true) }, readingLine(say('comingVersion.reading'), { style: TEXT }), until);
    if (post === null) return h('div', { ref: host, className: 'konzilo-version-of' }, h('p', { style: TEXT }, say('comingVersion.ofUnread')), until);
    if (post.known === null) return h('div', { ref: host, className: 'konzilo-version-of' }, h('p', { style: TEXT, 'data-no-post': '' }, say('comingVersion.noPost')));
    const link = h('a', { key: 'post', href: `#/collections/${encodeURIComponent(collection)}/entries/${encodeURIComponent(id)}` }, post.known.title);
    const waits = post.known.unpublished ? h('p', { style: TEXT, 'data-waits-for-post': '' }, say('comingVersion.waitsForPost')) : until;
    return h('div', { ref: host, className: 'konzilo-version-of' }, h('p', { style: TEXT }, ...sayParts('comingVersion.of', { post: link })), waits);
  });

  CMS.registerFieldType(VERSION_DATE_WIDGET, function KonziloVersionDate(props) {
    const { value, onChange, field, forID, entry, group } = props;
    const readOnly = useReadOnly(React);
    const byMoment = group?.values?.[DATE_BY_MOMENT] === true;
    const held = plain(value) ?? '';
    const versionOf = String(postValues(entry?.get?.('data'))?.[VERSION_OF] ?? '');
    const [host, post] = usePost(plain(field.get('collection')), versionOf);
    // The date the post has on the site, where the form holds none and may be given one: given
    // at each drawing that finds the form without one, since Sveltia may draw a form anew from its
    // file after the field was first drawn, and what it was given then goes.
    const given = !byMoment && !readOnly && held === '' ? post?.known?.date ?? null : null;
    React.useEffect(() => {
      if (given !== null) onChange(given);
    });
    const Datetime = CMS.getFieldType('datetime')?.control;
    if (!Datetime) return null;
    // While it takes nothing, a group named by the field's label, which a screen reader meets with
    // the note that says so.
    const note = `${forID}-set`;
    return h('div', { ref: host, className: 'konzilo-version-date', ...(byMoment ? { role: 'group', 'aria-labelledby': `${forID}-label`, 'aria-describedby': note } : {}) },
      h(Datetime, byMoment ? { ...props, value: '', onChange: () => {}, readonly: true } : props),
      byMoment ? h('p', { id: note, className: 'konzilo-group-hint' }, say('comingVersion.dateSetWhenOut')) : null);
  });

  // Off by default: absent, the post keeps the version's date; on, the source file says `true`, and
  // holds no date.
  CMS.registerFieldType(DATE_BY_MOMENT_WIDGET, function KonziloDateByMoment({ value, onChange, field, forID, group }) {
    const readOnly = useReadOnly(React);
    const on = plain(value) === true;
    const change = (next) => {
      if (group) group.change(next ? { [DATE_BY_MOMENT]: true, date: '' } : { [DATE_BY_MOMENT]: '' });
      else onChange(next ? true : '');
    };
    return h('div', { style: ROW },
      h('input', { id: forID, type: 'checkbox', checked: on, disabled: readOnly, onChange: (event) => change(event.target.checked) }),
      h('label', { htmlFor: forID }, plain(field.get('label'))));
  });

  // At Save, each language by itself: its date against the moment it goes out (ADR 0098), in the
  // reader's own time zone, which the words name; and a coming version scheduled for a moment
  // alone against the other coming versions of its type the source holds in that language. A source
  // that cannot be read stops nothing: of two that go out at one moment the build takes one.
  const versions = new Map((config.collections ?? []).filter((one) => one.fields?.some((made) => made.widget === VERSION_OF_WIDGET)).map((one) => [one.name, one]));
  const fieldLabel = (name) => say(`form.${name}`);
  CMS.registerEventListener({
    name: 'preSave',
    handler: async ({ entry }) => {
      const collection = versions.get(entry.get('collection'));
      if (!collection) return;
      const forms = [
        { language: ownLanguage(entry, config.i18n ?? null), data: entry.get('data') },
        ...[...(entry.get('i18n')?.entries() ?? [])].map(([language, held]) => ({ language, data: held?.get?.('data') })),
      ];
      const shown = momentInZone(languageTag());
      for (const { language, data: held } of forms) {
        const after = dateAfterOut(postValues(held) ?? {}, new Date().toISOString());
        if (after === null) continue;
        const named = { date: fieldLabel('date'), dateValue: shown(after.date) };
        refuseAtSave(aboutLanguage(language, postValues(held).status === SCHEDULED
          ? say('comingVersion.dateAfterMoment', { ...named, moment: fieldLabel('moment'), momentValue: shown(after.moment) })
          : say('comingVersion.dateAhead', { ...named, status: fieldLabel('status'), published: fieldLabel('published') })));
      }
      if (!source) return;
      for (const { language, data: held } of forms) {
        const data = postValues(held);
        if (data?.status !== SCHEDULED || triggersGiven(data.triggers) || !data[VERSION_MOMENT]) continue;
        let others;
        try {
          others = await versionsIn(source, language ? `${collection.folder}/${language}` : collection.folder);
        } catch (error) {
          console.warn(`The other coming versions could not be read: ${error.message}`);
          continue;
        }
        const other = otherAtMoment(others, { id: entry.get('slug') ?? null, versionOf: String(data[VERSION_OF] ?? ''), moment: data[VERSION_MOMENT] });
        if (other) refuseAtSave(aboutLanguage(language, say('comingVersion.sameMoment', { other: other.title ?? other.id })));
      }
    },
  });
}
