// What a raise of a site has to keep (raise/lib/kept.js): each kind of thing the site held before,
// lost or changed, is told of by name, so that a raise that loses it is red.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { imagesOff, lostIn } from '../raise/lib/kept.js';

const held = () => ({
  people: [
    { login: 'adam', signsIn: true, reads: true, writes: true },
    { login: 'rut', signsIn: true, reads: true, writes: false },
  ],
  posts: [
    { path: 'articles/a1.md', text: '---\ntitle: One\n---\nWords.\n', address: '/one/', shown: true },
    { path: 'articles/b2.md', text: '---\ntitle: Two\n---\nWords.\n', address: '/two/', shown: true },
  ],
  submissions: [{ id: 1, sentAt: '2026-01-02T03:04:05.000Z', language: 'en-GB', fields: [{ name: 'message', label: 'Message', value: 'Hello' }] }],
  consentRecords: [{ id: '00000000-0000-4000-8000-000000000001', chosen: '2026-01-02T03:04:05.000Z', control: 'accept', services: { film: true } }],
  files: { 'package.json': 'aa', 'src/layouts/Site.astro': 'bb', '.env': 'cc' },
});
// What is lost where `change` was done to what the site held.
const after = (change, options) => {
  const now = held();
  change(now);
  return lostIn(held(), now, options);
};

describe('what a raise keeps', () => {
  test('is everything the site held, where nothing changed, or something came to it', () => {
    assert.deepEqual(after(() => {}), []);
    assert.deepEqual(after((now) => {
      now.posts.push({ path: 'articles/c3.md', text: 'New', address: '/three/', shown: true });
      now.submissions.push({ id: 2, sentAt: '2026-01-03T00:00:00.000Z', language: 'en-GB', fields: [] });
      now.consentRecords[0].shown = { banner: {} };
    }), []);
  });

  test('tells of a consent record that is gone, and of one that says something else', () => {
    assert.deepEqual(after((now) => now.consentRecords.pop()), ['the consent record 00000000-0000-4000-8000-000000000001 of 2026-01-02T03:04:05.000Z is gone']);
    assert.deepEqual(after((now) => { now.consentRecords[0].services.film = false; }), ['the consent record 00000000-0000-4000-8000-000000000001 of 2026-01-02T03:04:05.000Z has another services: {"film":false}, not {"film":true}']);
  });

  test('tells of a submission that is gone, and of one that says something else', () => {
    assert.deepEqual(after((now) => now.submissions.pop()), ['the submission 1 is gone']);
    assert.match(after((now) => { now.submissions[0].fields[0].value = 'Hi'; }).join(), /^the submission 1 has another fields: /);
  });

  test('tells of a post that is gone, whose source changed, or that visitors no longer meet', () => {
    assert.deepEqual(after((now) => now.posts.shift()), ['the post articles/a1.md is gone']);
    assert.match(after((now) => { now.posts[0].text += 'More.\n'; }).join(), /^the post articles\/a1\.md has another text: /);
    assert.deepEqual(after((now) => { now.posts[1].shown = false; }), ['the post articles/b2.md has another shown: false, not true']);
  });

  test('tells of a person who is gone, does not sign in with the same second factor, or may do less or more', () => {
    assert.deepEqual(after((now) => now.people.pop()), ['the person rut is gone']);
    assert.deepEqual(after((now) => { now.people[0].signsIn = false; }), ['the person adam has another signsIn: false, not true']);
    assert.deepEqual(after((now) => { now.people[1].writes = true; }), ['the person rut has another writes: true, not false']);
  });

  test('tells of a file of the site\'s own that changed, went or came, but one the path itself changes', () => {
    assert.deepEqual(after((now) => { now.files['src/layouts/Site.astro'] = 'dd'; }), ['the site\'s file src/layouts/Site.astro changed']);
    assert.deepEqual(after((now) => { delete now.files['.env']; }), ['the site\'s file .env is gone']);
    assert.deepEqual(after((now) => { now.files['compose.yaml'] = 'ee'; }), ['the site\'s file compose.yaml came with the raise']);
    const named = (now) => { now.files['package.json'] = 'ff'; };
    assert.deepEqual(after(named), ['the site\'s file package.json changed']);
    assert.deepEqual(after(named, { changes: ['package.json'] }), []);
    assert.deepEqual(after(() => {}, { changes: ['package.json'] }), ['the site\'s file package.json is as it was, though the path changes it']);
  });

  test('is told of only where the site held something of each kind, so that an empty site proves nothing', () => {
    for (const kind of ['people', 'posts', 'submissions', 'consentRecords']) assert.throws(() => lostIn({ ...held(), [kind]: [] }, held()), new RegExp(`held no ${kind}`));
    assert.throws(() => lostIn({ ...held(), files: {} }, held()), /held no files/);
  });
});

describe('the images a site runs', () => {
  const wanted = { web: 'r/konzilo-web:0.44.0@sha256:11', forgejo: 'forgejo:17@sha256:22', backup: 'r/konzilo-backup:0.44.0@sha256:33' };

  test('are the release\'s, service by service', () => {
    assert.deepEqual(imagesOff({ running: { web: wanted.web, forgejo: wanted.forgejo }, before: ['forgejo', 'web'], wanted }), []);
  });

  test('are told of where a service runs another, one the release has none for, or no longer runs', () => {
    assert.deepEqual(imagesOff({ running: { web: 'r/konzilo-web:0.43.1@sha256:44', extra: 'x@sha256:55' }, before: ['forgejo', 'web'], wanted }), [
      'extra runs x@sha256:55, and the release has no such service',
      'forgejo does not run, and ran before',
      'web runs r/konzilo-web:0.43.1@sha256:44, not r/konzilo-web:0.44.0@sha256:11',
    ]);
  });

  test('may lack a service the release has no more', () => {
    assert.deepEqual(imagesOff({ running: { web: wanted.web }, before: ['old', 'web'], wanted }), []);
  });
});
