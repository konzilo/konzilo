// What publishing looks like to an editor (ADR 0031): a field in a post's form, and a page that
// lists every post, and after them, in a part of their own, every coming version (ADR 0098). Both
// are React, since that is what Sveltia takes, with their styles on the
// elements, and both write nothing: the field never calls its owner's `onChange`, so it leaves
// nothing in a post's file. Until the field has read a saved post's status it stands in one line
// that says it reads (reading.js), so that nothing under it in the form moves.

import { comingOrder } from '../../format/coming-version.js';
import { newTabLink, UNSEEN } from '../admin-page.js';
import { languageName, say, sayParts } from '../interface-language.js';
import { signedInCredential } from '../credential.js';
import { busyWhile, keepRead, lastRead, readingLine } from '../reading.js';
import { fileRefusalShown, wordsShown } from '../refusals.js';
import { failureShown } from '../feeds/client.js';
import { labelShown, sourceFailureShown } from '../sources/client.js';
import { momentShown } from '../submissions/client.js';
import { zoneNote } from '../time-zone.js';
import { languageOf, usePaneLocale } from '../form-language.js';
import { backupReasonShown } from './backup.js';
import { everyFile, filesOf, inPane, readStatus, statusWords, waitingWords, watchedStatus } from './status.js';
import { PUBLISHING_WIDGET } from './widget.js';

// Each tone's colour, defined once in tones.css, in Sveltia's theme.
const TONES = { good: 'var(--kz-tone-good)', busy: 'var(--kz-tone-busy)', bad: 'var(--kz-tone-bad)', quiet: 'var(--kz-tone-quiet)' };
const LINE = { display: 'flex', gap: 8, alignItems: 'baseline', margin: '4px 0', font: '14px/1.4 system-ui, sans-serif', overflowWrap: 'anywhere' };
const DOT = (tone) => ({ flex: 'none', width: 10, height: 10, borderRadius: '50%', background: TONES[tone] });
const LIST = { margin: '4px 0 8px 18px', padding: 0, font: '14px/1.4 system-ui, sans-serif', overflowWrap: 'anywhere' };
const CELL = { padding: '8px 12px', verticalAlign: 'top', textAlign: 'start', font: '14px/1.4 system-ui, sans-serif', overflowWrap: 'anywhere' };
const ORDER = { failed: 0, 'being-published': 1, scheduled: 2, 'held-back': 2, live: 3, draft: 4 };
const HEADING = { margin: '12px 0 4px', font: '600 15px/1.3 system-ui, sans-serif' };
// The heading of the coming versions' part, which names its table.
const COMING_HEADING = 'konzilo-publishing-coming';
// Where a coming version stands among its post's (comingOrder()): one with no post stands as a
// draft does.
const inComingOrder = comingOrder(({ status, at, file }) => ({ key: file, draft: status === 'draft' || status === 'no-post', at: at ?? null }));
// A trigger's tick, which says it in words too, unseen.
const TICK = (happened) => ({ display: 'inline-block', width: '1.2em', color: happened ? TONES.good : TONES.quiet, fontWeight: 600 });

const react = () => globalThis.__SVELTIA_CMS_REACT__;

function useStatus(credential) {
  const { useEffect, useState } = react();
  const [status, setStatus] = useState(undefined);
  useEffect(() => {
    const watch = watchedStatus({ read: () => readStatus({ credential }), changed: setStatus });
    return () => watch.close();
  }, []);
  return status;
}

// A post's triggers, a row to an item, each trigger ticked where it has happened, the alternatives
// on a row joined by or and each row after the first begun by and, each as the catalogues place
// them (ADR 0076). Whether it has happened is said to a screen reader alone, the tick shown.
function TriggerRows({ rows }) {
  const { createElement: h, Fragment } = react();
  const placed = (name, values) => h(Fragment, null, ...sayParts(name, values));
  const trigger = ({ words, happened }) => h('span', { 'data-happened': happened },
    h('span', { 'aria-hidden': true, style: TICK(happened) }, happened ? '✓' : '○'),
    ...sayParts(happened ? 'publishing.happened' : 'publishing.notYet', { trigger: words }).map((part) => (typeof part === 'string' ? h('span', { style: UNSEEN }, part) : part)));
  return h('ul', { style: LIST, 'data-triggers': '' }, rows.map((row, at) => {
    const alternatives = row.map(trigger).reduce((one, other) => placed('trigger.either', { one, other }));
    return h('li', { key: at, style: { margin: '2px 0' } }, at > 0 ? placed('publishing.andRow', { row: alternatives }) : alternatives);
  }));
}

function PostStatus({ post, site, withLanguage }) {
  const { createElement: h } = react();
  const { tone, words, details, rows } = statusWords(post);
  const language = withLanguage ? languageOf(post) : null;
  return h('div', { role: 'status' },
    h('p', { style: LINE },
      h('span', { 'aria-hidden': true, style: DOT(tone) }),
      h('span', null, language ? `${languageName(language, { alone: true })}: ${words}` : words, post.status === 'live' && post.address ? ' ' : null,
        post.status === 'live' && post.address ? newTabLink(new URL(post.address, site).href, say('publishing.showPage'), say('publishing.newTab')) : null)),
    rows ? h(TriggerRows, { rows }) : null,
    details.length > 0 ? h('ul', { style: LIST }, details.map((detail) => h('li', { key: detail }, detail))) : null);
}

export function publishingField({ site, credential = signedInCredential }) {
  return function KonziloPublishing({ entry }) {
    const { createElement: h } = react();
    const status = useStatus(credential);
    // The language of the form's pane on a site in several, whose translation's status it shows,
    // since each is its own (ADR 0042).
    const [host, locale] = usePaneLocale(react());
    const id = entry?.get('slug');
    const collection = entry?.get('collection');
    const shown = (made, reading = false) => h('div', { ref: host, ...busyWhile(reading) }, made);
    if (!id) return shown(h('p', { style: LINE }, say('publishing.notSaved')));
    // The status of the post's files, or of a coming version's in its own form (ADR 0098), as
    // read, and until this drawing of the field has read, as the form last read it, which a form
    // drawn anew shows at once (reading.js).
    const kept = `${PUBLISHING_WIDGET} ${collection}/${id}`;
    const read = status ? filesOf(everyFile(status), collection, id) : status;
    if (read) keepRead(credential, kept, read);
    const files = read === undefined ? lastRead(credential, kept) : read;
    // Until it has read, it stands in the one line it most often takes once it has.
    if (files === undefined) return shown(readingLine(say('publishing.reading'), { style: LINE }), true);
    if (files === null) return shown(h('p', { style: LINE }, say('publishing.unknown')));
    const posts = inPane(files, locale);
    // A save the service has not seen yet, of a post, or a translation, it has never heard of.
    if (posts.length === 0) return shown(h(PostStatus, { post: { status: 'being-published', stillShown: false }, site }));
    return shown(posts.map((post) => h(PostStatus, { key: post.file, post, site, withLanguage: posts.length > 1 })));
  };
}

// `timeZone`: the site's, which the page names beside the browser's where they differ, under the
// moments it shows of the data sources (ADR 0083).
export function publishingPage({ site, collectionOf, timeZone = null, credential = signedInCredential }) {
  return function KonziloPublishingPage() {
    const { createElement: h } = react();
    const status = useStatus(credential);
    if (status === undefined) return null;
    if (status === null) return h('p', { style: { ...LINE, padding: 16 } }, say('publishing.unknown'));
    const ranked = (list) => [...list].sort((a, b) => ORDER[a.status] - ORDER[b.status] || String(a.title ?? a.file).localeCompare(String(b.title ?? b.file)));
    const posts = ranked(status.posts);
    // Each coming version (ADR 0098), which is no post: a post's together, by the post's title, in
    // the order of their moments, drafts last. One that failed stands among the posts too, with
    // the failures, named as a coming version of its post.
    const coming = [...(status.coming ?? [])].sort((a, b) => String(a.title ?? a.file).localeCompare(String(b.title ?? b.file)) || inComingOrder(a, b));
    const listed = ranked([...status.posts, ...coming.filter((one) => one.status === 'failed')]);
    // Who saved a coming version last, and when: the moment alone where Forgejo has no record of
    // the account, and a dash, said in words to a screen reader, where the save cannot be told.
    const savedShown = ({ saved }) => {
      if (!saved?.moment) return [h('span', { key: 'dash', 'aria-hidden': true }, '—'), h('span', { key: 'words', style: UNSEEN }, say('publishing.savedUnknown'))];
      return saved.account ? say('publishing.savedBy', { moment: momentShown(saved.moment), account: saved.account.name }) : momentShown(saved.moment);
    };
    // Each unconfirmed change (src/intake/unconfirmed.js) is on its way, which comes first; then what
    // was refused of the rest, and warned of. A post's deletion, whose post is in no list below, is
    // told in a part of its own, one that waits and one refused.
    const waiting = (status.others.unconfirmed ?? []).map(({ file, gone, dataset, from }) => ({ file, dataset, gone: Boolean(gone), ...(gone ? { post: gone } : {}), ...waitingWords(gone ? 'gone' : 'file', from) }));
    const told = [...waiting, ...status.others.refusals, ...status.others.warnings];
    const others = told.filter(({ gone }) => !gone);
    const deletions = told.filter(({ gone }) => gone);
    // Each incoming feed that could not be read, until a read succeeds, and each post made from one
    // that the build refused as the feed reader wrote it, by its item (ADR 0079).
    const failing = status.feeds ?? [];
    // Each data source that fails or is stale, until it succeeds, and each post or dataset the build
    // refused as the source wrote it, but none an Admin turned off (ADR 0079).
    const sources = status.sources ?? [];
    // Each save a migration step could not bring forward, with the step, the file and why, for a
    // developer to read (ADR 0091).
    const stepFailures = status.steps ?? [];
    // How the site's backup stands, to an Admin alone, which the service says to no one else: that
    // the site has no destination, each destination whose last backup failed, until one succeeds,
    // each that Konzilo has mended, for a week, and each setting the backup did not take (ADR 0099).
    const backup = status.backup ?? null;
    const backupTold = backup !== null && (backup.none || [backup.failing, backup.mended, backup.refused].some((one) => one?.length > 0));
    const entryOf = (post) => `#/collections/${collectionOf(post.file.split('/')[0])}/entries/${post.file.split('/').at(-1).replace(/\.md$/, '')}`;
    // Each waiting post the check after the last build found would be refused at its moment, or as
    // the site stands now, with each refusal, which its editor may still put right (ADR 0031).
    // A member its publishing set will hold back at the set's moment is among them (ADR 0084).
    const foreseen = posts.filter((post) => (post.status === 'scheduled' || post.status === 'held-back') && post.foreseen?.length > 0);
    return h('div', { style: { padding: 16, overflow: 'auto', height: '100%', boxSizing: 'border-box' } },
      status.reason ? h('p', { role: 'alert', style: { ...LINE, color: TONES.bad } }, wordsShown(status.reason)) : null,
      // That the source's main was moved back in Forgejo, for a week (ADR 0008).
      status.movedBack ? h('p', { 'data-moved-back': '', style: { ...LINE, color: TONES.bad } }, say('publishing.movedBack', { at: momentShown(status.movedBack.at) })) : null,
      backupTold ? h('section', { 'data-backup': '' },
        h('h3', { style: HEADING }, say('publishing.backup')),
        h('ul', { style: LIST }, [
          ...(backup.none ? [h('li', { key: 'none', style: { color: TONES.bad } }, say('publishing.backupNone'))] : []),
          ...backup.failing.map(({ setting, destination, at, reason }) => h('li', { key: setting, style: { color: TONES.bad } }, say('publishing.backupFailed', { destination, at: momentShown(at), reason: backupReasonShown(reason) }))),
          ...(backup.mended ?? []).map(({ setting, destination, at, lost }) => h('li', { key: `${setting}#mended` }, say(lost > 0 ? 'publishing.backupMendedLost' : 'publishing.backupMended', { destination, at: momentShown(at) }))),
          ...backup.refused.map(({ setting }) => h('li', { key: `${setting}#refused`, style: { color: TONES.bad } }, say('publishing.backupRefused', { setting }))),
        ])) : null,
      failing.length > 0 ? h('section', { 'data-feeds': '' },
        h('h3', { style: { margin: '12px 0 4px', font: '600 15px/1.3 system-ui, sans-serif' } }, say('publishing.feeds')),
        h('ul', { style: LIST }, failing.flatMap(({ address, failure, refused = [] }) => [
          ...(failure ? [h('li', { key: address, style: { color: TONES.bad } }, say('publishing.feedFailed', { address, at: momentShown(failure.at), reason: failureShown(failure) }))] : []),
          ...refused.map(({ title, unconfirmed }, at) => h('li', { key: `${address}#${at}`, style: { color: TONES.bad } }, say(unconfirmed ? 'publishing.feedUnconfirmed' : 'publishing.feedRefused', { address, title }))),
        ]))) : null,
      sources.length > 0 ? h('section', { 'data-sources': '' },
        h('h3', { style: { margin: '12px 0 4px', font: '600 15px/1.3 system-ui, sans-serif' } }, say('publishing.sources')),
        h('ul', { style: LIST }, sources.flatMap(({ name, label, failure, stale, successAt, refused = { posts: [], datasets: [] } }) => {
          const source = labelShown(label);
          return [
            ...(failure ? [h('li', { key: `${name}#failure`, style: { color: TONES.bad } }, say('publishing.sourceFailed', { source, at: momentShown(failure.at), reason: sourceFailureShown(failure) }))] : []),
            ...(stale ? [h('li', { key: `${name}#stale`, style: { color: TONES.bad } }, successAt ? say('publishing.sourceStale', { source, at: momentShown(successAt) }) : say('publishing.sourceStaleNever', { source }))] : []),
            ...refused.posts.map(({ path, title, unconfirmed }) => h('li', { key: `${name}#${path}`, style: { color: TONES.bad } }, say(unconfirmed ? 'publishing.sourceUnconfirmedPost' : 'publishing.sourceRefusedPost', { source, title }))),
            ...refused.datasets.map(({ name: dataset, label: datasetLabel, unconfirmed }) => h('li', { key: `${name}#${dataset}`, style: { color: TONES.bad } }, say(unconfirmed ? 'publishing.sourceUnconfirmedDataset' : 'publishing.sourceRefusedDataset', { source, dataset: labelShown(datasetLabel) }))),
          ];
        })),
        sources.some(({ failure, stale, successAt }) => failure || (stale && successAt)) ? h('p', { style: { ...LINE, display: 'block' } }, zoneNote(timeZone, undefined, { alike: 'publishing.sourcesZone', other: 'publishing.sourcesZoneNotSite' })) : null) : null,
      stepFailures.length > 0 ? h('section', { 'data-steps': '' },
        h('h3', { style: { margin: '12px 0 4px', font: '600 15px/1.3 system-ui, sans-serif' } }, say('publishing.steps')),
        h('ul', { style: LIST }, stepFailures.map(({ step, file, message, at }) => h('li', { key: file, style: { color: TONES.bad } }, say('publishing.stepFailed', { step, file, message, at: momentShown(at) }))))) : null,
      foreseen.length > 0 ? h('section', { 'data-foreseen': '' },
        h('h3', { style: { margin: '12px 0 4px', font: '600 15px/1.3 system-ui, sans-serif' } }, say('publishing.foreseen')),
        h('ul', { style: { ...LIST, listStyle: 'none', marginInlineStart: 0 } }, foreseen.map((post) => h('li', { key: post.file },
          h('a', { href: entryOf(post) }, post.title ?? post.file),
          h(PostStatus, { post, site, withLanguage: languageOf(post) !== null }))))) : null,
      others.length > 0 ? h('section', null,
        h('h3', { style: { margin: '12px 0 4px', font: '600 15px/1.3 system-ui, sans-serif' } }, say('publishing.others')),
        h('ul', { style: LIST }, others.map((refusal) => h('li', { key: refusal.message ?? `${refusal.file}:${refusal.reason}` }, fileRefusalShown(refusal))))) : null,
      deletions.length > 0 ? h('section', { 'data-deletions': '' },
        h('h3', { style: HEADING }, say('publishing.deletions')),
        h('ul', { style: LIST }, deletions.map((one) => h('li', { key: `${one.file}:${one.name}` }, fileRefusalShown(one))))) : null,
      h('table', { style: { borderCollapse: 'collapse', width: '100%' } },
        h('thead', null, h('tr', null, h('th', { style: CELL }, say('publishing.title')), h('th', { style: CELL }, say('publishing.status')))),
        h('tbody', null, listed.map((post) => {
          const title = post.title ?? post.file;
          return h('tr', { key: post.file, style: { borderTop: '1px solid rgba(128, 128, 128, 0.3)' } },
            h('td', { style: CELL }, h('a', { href: entryOf(post) }, post.versionOf !== undefined ? say('publishing.comingOf', { title }) : title)),
            h('td', { style: CELL }, h(PostStatus, { post, site, withLanguage: languageOf(post) !== null })));
        }))),
      coming.length > 0 ? h('section', { 'data-coming': '' },
        h('h3', { id: COMING_HEADING, style: { ...HEADING, margin: '24px 0 4px' } }, say('publishing.coming')),
        h('table', { 'aria-labelledby': COMING_HEADING, style: { borderCollapse: 'collapse', width: '100%' } },
          h('thead', null, h('tr', null, h('th', { style: CELL }, say('publishing.comingPost')), h('th', { style: CELL }, say('publishing.status')), h('th', { style: CELL }, say('publishing.lastSaved')))),
          h('tbody', null, coming.map((version) => h('tr', { key: version.file, style: { borderTop: '1px solid rgba(128, 128, 128, 0.3)' } },
            h('td', { style: CELL }, h('a', { href: entryOf(version) }, version.title ?? version.file)),
            h('td', { style: CELL }, h(PostStatus, { post: version, site, withLanguage: languageOf(version) !== null })),
            h('td', { style: CELL }, savedShown(version))))))) : null);
  };
}
