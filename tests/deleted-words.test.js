// What the *Deleted* page says of a row (ADR 0077), in the interface language: a coming version is
// named by its post's title, as a coming version, and says how its post stands (ADR 0098).

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { adminsAlone, byWords, lineWords, nameOf, postNote, purgedWords, purgeWords, restoreNotes } from '../src/cms/deleted/words.js';
import { useInterfaceLanguage } from '../src/cms/interface-language.js';

before(() => useInterfaceLanguage('en'));
after(() => useInterfaceLanguage('en'));

const POST = { path: 'articles/aaaaaaaaaaaa.md', kind: 'post', collection: 'articles', moment: '2026-12-04T08:00:05Z', account: { login: 'anna', name: 'Anna Admin' } };
const version = (more = {}) => ({ path: 'articles-coming/cccccccccccc.md', kind: 'version', collection: 'articles-coming', moment: '2026-12-04T08:01:05Z', account: { login: 'ebba', name: 'Ebba Editor' }, versionOf: { id: 'aaaaaaaaaaaa', title: 'The offer', post: 'there' }, ...more });
const withPost = version({ account: { login: 'version-writer', name: 'version-writer' }, versionOf: { id: 'aaaaaaaaaaaa', title: 'The offer', post: 'deleted' }, withPost: true });

test('names a coming version by its post\'s title, as a coming version, and by its own where its post\'s cannot be told', () => {
  assert.deepEqual(nameOf(POST, 'The offer'), { title: 'The offer', written: 'The offer' });
  assert.deepEqual(nameOf(version(), 'The offer in May'), { title: 'Coming version of ‘The offer’', written: 'The offer' });
  assert.deepEqual(nameOf(version({ versionOf: { id: 'aaaaaaaaaaaa', title: null, post: 'gone' } }), 'The offer in May'), { title: 'Coming version of ‘The offer in May’', written: 'The offer in May' });
  useInterfaceLanguage('sv');
  assert.equal(nameOf(version(), 'x').title, 'Kommande version av ”The offer”');
  useInterfaceLanguage('en');
});

test('says in a coming version\'s row where its post is deleted too, or no longer there', () => {
  assert.equal(postNote(POST), null);
  assert.equal(postNote(version()), null);
  assert.equal(postNote(withPost), 'Its post is deleted too.');
  assert.equal(postNote(version({ versionOf: { id: 'aaaaaaaaaaaa', title: null, post: 'gone' } })), 'Its post is no longer there.');
});

test('names who deleted an entry, and the deletion of its post for a coming version that went with it', () => {
  assert.equal(byWords(POST), 'Anna Admin');
  assert.equal(byWords({ ...POST, account: null }), 'An account Forgejo has no record of');
  assert.equal(byWords(withPost), 'The deletion of its post');
  assert.match(lineWords(POST, 'Articles'), /^Articles\. Deleted on 4 December 2026 at .* by Anna Admin\.$/);
  assert.match(lineWords({ ...POST, account: null }, 'Articles'), /^Articles\. Deleted on 4 December 2026 at .*, by an account Forgejo has no record of\.$/);
  assert.match(lineWords(withPost, 'Articles (coming versions)'), /^Articles \(coming versions\)\. Deleted with its post on 4 December 2026 at [^,]*\.$/);
});

test('says what a restore of a coming version does, and what it waits for', () => {
  assert.deepEqual(restoreNotes(POST), ['It is shown read-only, as it was last saved. Restoring saves it again under its own ID, a post as a draft, so that what refers to it finds it again, and opens its form.']);
  const [first, ...rest] = restoreNotes(version());
  assert.equal(first, 'It is shown read-only, as it was last saved. Restoring saves it again as a draft, under its own ID, naming its post, and opens its form. It goes out only once it is scheduled or published again, and waits while its post is not published.');
  assert.deepEqual(rest, []);
  assert.deepEqual(restoreNotes(withPost).slice(1), ['Its post is deleted too. Until the post is restored, a restored coming version has no post to replace, as its form and the Publishing page say.']);
  assert.deepEqual(restoreNotes(version({ versionOf: { id: null, title: null, post: 'gone' } })).slice(1), ['Its post is no longer there, so a restored coming version has no post to replace, as its form and the Publishing page say.']);
});

test('says of a coming version of a legal page, to whoever the service marks it for, that only an Admin restores it', () => {
  assert.equal(adminsAlone(version()), null);
  assert.equal(adminsAlone(POST), null);
  assert.equal(adminsAlone({ ...version(), adminOnly: true }), 'It is shown read-only, as it was last saved. It is a coming version of a legal page, so only an Admin can restore it.');
  useInterfaceLanguage('sv');
  assert.equal(adminsAlone({ ...version(), adminOnly: true }), 'Den visas skrivskyddad, som den senast sparades. Det är en kommande version av en juridisk sida, så bara en Admin kan återställa den.');
  useInterfaceLanguage('en');
});

test('words a purge by what goes: a post with its coming versions, and a coming version alone, confirmed by its post\'s title', () => {
  const post = purgeWords({ ...POST, title: 'The offer', written: 'The offer' });
  assert.equal(post.heading, 'Purge ‘The offer’ for good?');
  assert.match(post.what, /^Every revision of it goes from the history, with the files the site was built from it and the redirects that led to it or from or to an address it had, and so does every revision of each coming version of it that went out or was deleted\. /);
  assert.equal(post.write, 'To purge it for good, write its name, ‘The offer’:');
  assert.equal(post.one, 'Purge ‘The offer’ for good…');
  const coming = purgeWords({ ...version(), title: 'Coming version of ‘The offer’', written: 'The offer' });
  assert.equal(coming.heading, 'Purge a coming version of ‘The offer’ for good?');
  assert.equal(coming.during, 'Purging a coming version of ‘The offer’');
  assert.equal(coming.what, 'Every revision of it goes from the history. Its post stays as it is.');
  assert.equal(coming.write, 'To purge it for good, write the title of its post, ‘The offer’:');
  assert.equal(coming.one, 'Purge a coming version of ‘The offer’ for good…');
  assert.equal(coming.version, true);
  assert.equal(purgedWords({ title: 'The offer', version: true }), 'A coming version of ‘The offer’ was purged for good.');
  assert.equal(purgedWords({ title: 'Meadows', version: false }), '‘Meadows’ was purged for good.');
  assert.match(purgeWords({ path: 'topics/a.json', kind: 'term', collection: 'topics', title: 'Meadows', written: 'Meadows' }).what, /^Every revision of it goes from the history, with the files the site was built from it, /);
  assert.match(purgeWords({ path: 'image-library/a.json', kind: 'image', collection: 'image-library', title: 'A meadow', written: 'A meadow' }).what, /with its original/);
});
