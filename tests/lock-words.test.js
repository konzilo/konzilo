// What the editor says of a form's lock and of a save older than the latest (ADR 0073), in both
// interface languages, a moment in the reader's own form and time zone.

import assert from 'node:assert/strict';
import { after, test } from 'node:test';

import { say, useInterfaceLanguage } from '../src/cms/interface-language.js';
import { conflictWords, lineWords, markWords, shutTitle } from '../src/cms/lock/words.js';
import { wordsShown } from '../src/cms/refusals.js';

const zone = process.env.TZ;
process.env.TZ = 'Europe/Stockholm';
after(() => {
  process.env.TZ = zone;
  useInterfaceLanguage('en');
});

const EBBA = { name: 'Ebba Editor', since: '2026-11-23T10:00:00.000Z', yours: false };

test('names who holds a form and since when, the Editor\'s own other tab as such', () => {
  useInterfaceLanguage('en');
  assert.equal(lineWords({ mode: 'asking', holder: EBBA }), 'Ebba Editor has had this form open since 23 November 2026 at 11:00 CET.');
  assert.equal(lineWords({ mode: 'reading', holder: { ...EBBA, yours: true } }), 'You have had this form open in another tab since 23 November 2026 at 11:00 CET. You can read it here, but not change it.');
  assert.equal(lineWords({ mode: 'takenOver', holder: { name: 'Anna Admin', since: '2026-11-23T10:05:00.000Z', yours: false } }), 'Anna Admin took over this form on 23 November 2026 at 11:05 CET. Your unsaved changes stay in the fields to read and copy, and can no longer be saved.');
  useInterfaceLanguage('sv');
  assert.equal(lineWords({ mode: 'asking', holder: EBBA }), 'Ebba Editor har haft formuläret öppet sedan 23 november 2026 kl. 11:00 CET.');
});

test('marks an entry another tab holds by its holder\'s name', () => {
  useInterfaceLanguage('en');
  assert.equal(markWords({ name: 'Ebba Editor', yours: false }), 'Ebba Editor is editing');
  assert.equal(markWords({ name: 'Anna Admin', yours: true }), 'Open in your other tab');
});

test('refuses a save older than the latest naming the account of the later save and its moment', () => {
  useInterfaceLanguage('en');
  assert.deepEqual(conflictWords({ type: 'modified', name: 'ebba', date: new Date('2026-11-23T10:00:00Z') }), {
    description: 'ebba saved this entry on 23 November 2026 at 11:00 CET, after you opened it.',
    warning: 'Your changes are not saved over it, and nothing is overwritten. Reload to see the latest save; your changes are kept to read and copy.',
  });
  assert.equal(conflictWords({ type: 'modified', date: '2026-11-23T10:00:00Z' }).description, 'This entry was saved on 23 November 2026 at 11:00 CET, after you opened it.', 'Forgejo has no record of the account');
  assert.equal(conflictWords({ type: 'modified' }).description, 'This entry has been saved since you opened it.');
  assert.equal(conflictWords({ type: 'deleted' }).description, 'This entry has been deleted since you opened it.');
});

test('says a form waits for its lock, and that changes set aside as it was taken back can only be read', () => {
  useInterfaceLanguage('en');
  assert.equal(lineWords({ mode: 'checking' }), 'Checking that no other tab has this form open.');
  assert.equal(lineWords({ mode: 'staleBackup', at: '2026-11-23T10:05:00.000Z', takenOver: true }), 'These are your unsaved changes from before this form was taken over on 23 November 2026 at 11:05 CET. They can be read and copied, but not saved.');
  useInterfaceLanguage('sv');
  assert.equal(lineWords({ mode: 'checking' }), 'Kontrollerar att ingen annan flik har formuläret öppet.');
  assert.equal(lineWords({ mode: 'staleBackup', at: '2026-11-23T10:05:00.000Z', takenOver: true }), 'Det här är dina osparade ändringar från innan formuläret togs över 23 november 2026 kl. 11:05 CET. De kan läsas och kopieras, men inte sparas.');
});

test('says why a post made from a feed is read-only (ADR 0079)', () => {
  useInterfaceLanguage('en');
  assert.equal(lineWords({ mode: 'fromFeed' }), 'This post is made from a feed, and only the feed changes it. You can read it here, but not change, unpublish or delete it.');
  useInterfaceLanguage('sv');
  assert.equal(lineWords({ mode: 'fromFeed' }), 'Inlägget är gjort från ett flöde, och bara flödet ändrar det. Du kan läsa det här, men inte ändra, avpublicera eller radera det.');
});

test('says why a post made from a data source is read-only, naming the source in the interface language (ADR 0079)', () => {
  const source = { en: 'Stock exchange', sv: 'Börsen' };
  useInterfaceLanguage('en');
  assert.equal(lineWords({ mode: 'fromSource', source }), 'This post comes from the data source Stock exchange, and only that source changes it. You can read it here, but not change, unpublish or delete it.');
  useInterfaceLanguage('sv');
  assert.equal(lineWords({ mode: 'fromSource', source }), 'Inlägget kommer från datakällan Börsen, och bara den datakällan ändrar det. Du kan läsa det här, men inte ändra, avpublicera eller radera det.');
});

test('says of a form a purge shuts what it waits for: an update, a backup, an export or a build (ADR 0078)', () => {
  const words = {
    update: ['once Konzilo has been updated', 'när Konzilo har uppdaterats'],
    backup: ['once a backup of the site has been taken', 'när webbplatsen har säkerhetskopierats'],
    export: ['once the site has been exported', 'när webbplatsen har exporterats'],
    build: ['once the site has been built', 'när webbplatsen har byggts'],
  };
  for (const [waitsFor, [english, swedish]] of Object.entries(words)) {
    const state = { mode: 'shut', purge: { state: 'waiting', waitsFor } };
    useInterfaceLanguage('en');
    assert.equal(shutTitle(state), 'A purge is waiting');
    assert.equal(lineWords(state), `An Admin is waiting to purge something from the history for good, ${english}. Forms open again once the purge is done.`);
    useInterfaceLanguage('sv');
    assert.equal(shutTitle(state), 'En rensning väntar');
    assert.equal(lineWords(state), `En Admin väntar på att rensa bort något ur historiken för gott, ${swedish}. Formulären går att öppna igen när rensningen är klar.`);
  }
});

test('says of a form a purge shuts that it waits, that it is under way, or that it is unfinished (ADR 0078)', () => {
  useInterfaceLanguage('en');
  assert.match(lineWords({ mode: 'shut', purge: { state: 'waiting', waitsFor: null } }), /waiting/);
  assert.match(lineWords({ mode: 'shut', purge: { state: 'running', waitsFor: null } }), /purging/);
  assert.equal(lineWords({ mode: 'shut', purge: null }), lineWords({ mode: 'shut', purge: { state: 'running', waitsFor: null } }));
  assert.match(lineWords({ mode: 'shut', purge: { state: 'unfinished', waitsFor: null } }), /not finished/);
  useInterfaceLanguage('sv');
  assert.match(lineWords({ mode: 'shut', purge: { state: 'waiting', waitsFor: null } }), /väntar/);
});

test('says of a coming version that has gone out that it is the post, in its line and where a change of it is refused', () => {
  useInterfaceLanguage('en');
  assert.equal(lineWords({ mode: 'wentOut', post: 'articles/aaaaaaaaaaaa' }), 'This coming version has gone out and is now the post. You can read it here, but not change or delete it.');
  assert.equal(wordsShown({ name: 'lock.refusedWentOut' }), 'This coming version has gone out and is now the post, so it can no longer be changed or deleted.');
  assert.equal(say('lock.openPost'), 'Open the post');
  useInterfaceLanguage('sv');
  assert.equal(lineWords({ mode: 'wentOut', post: 'articles/aaaaaaaaaaaa' }), 'Den här kommande versionen har gått ut och är nu inlägget. Du kan läsa den här, men inte ändra eller radera den.');
  assert.equal(wordsShown({ name: 'lock.refusedWentOut' }), 'Den här kommande versionen har gått ut och är nu inlägget, så den kan inte längre ändras eller raderas.');
  assert.equal(say('lock.openPost'), 'Öppna inlägget');
});
