// The mails the update timer sends a site's Admins (ADR 0013): what the reader has to do, if
// anything, first, then what happened and what happens next, in the site's interface language, for a reader who is no
// developer. Why a trial failed is said in the words the *Publishing* page has for it.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { updateMail } from '../src/update/timer-mail.js';

const ABOUT = { language: 'en', site: 'example.org', from: '1.4.2', version: '1.4.3', commands: { update: 'konzilo update', major: 'konzilo update --major 2', start: 'konzilo start', log: 'journalctl -u konzilo-auto-update' } };
const mail = (kind, given = {}) => updateMail(kind, { ...ABOUT, ...given });

test('says that nothing need be done, that an update was made, from which release to which, and where its news is', () => {
  assert.deepEqual(mail('kept'), {
    language: 'en',
    subject: 'example.org now runs Konzilo 1.4.3',
    text: `You do not need to do anything.

The server has updated example.org from Konzilo 1.4.2 to Konzilo 1.4.3. It tried the new version on a copy of the site first, and the site answers as it did before.

What is new: https://github.com/konzilo/konzilo/releases/tag/v1.4.3

This mail comes from the server that runs example.org. It goes to every Admin of the site.
`,
  });
  const swedish = mail('kept', { language: 'sv' });
  assert.equal(swedish.language, 'sv');
  assert.equal(swedish.subject, 'example.org kör nu Konzilo 1.4.3');
  assert.match(swedish.text, /^Du behöver inte göra något\.\n\nServern har uppdaterat example\.org från Konzilo 1\.4\.2 till Konzilo 1\.4\.3\./);
});

const REFUSED = { post: { file: 'news/12.md', title: 'Our new office', address: '/news/our-new-office/' }, refusals: [{ block: { path: '2', name: 'image' }, line: 9, name: 'refusal.image-alt', values: {}, reason: 'English of the build', message: 'post 12, line 9: English of the build' }] };

test('says of a trial that failed why, in the *Publishing* page\'s words, and that the site was never touched', () => {
  const { subject, text } = mail('failed', { worse: [REFUSED], said: 'news/12.md, which the live site shows, is refused: English of the build' });
  assert.equal(subject, 'example.org: Konzilo 1.4.3 was not installed');
  assert.match(text, /^You do not need to do anything\. example\.org runs as before, with Konzilo 1\.4\.2\.\n\n/);
  assert.match(text, /The site itself was never touched\./);
  assert.match(text, /\n\nWhy:\n- ‘Our new office’ could not be published: block 2 \(image\): \S.*\n\n/);
  assert.doesNotMatch(text, /English of the build|line 9|news\/12\.md/);
  assert.match(text, /The server does not try Konzilo 1\.4\.3 again by itself\. It waits for the next version, or for the site’s developer to change something in the site’s files\./);
  assert.match(text, /\n\n {2}konzilo update\n\n/);
  const swedish = mail('failed', { language: 'sv', worse: [REFUSED] }).text;
  assert.match(swedish, /\n\nSkälet:\n- ”Our new office” kunde inte publiceras: block 2 \(/);
  assert.doesNotMatch(swedish, /English of the build/);
});

test('says each way a trial may be worse than the site, and no more than ten of them', () => {
  const worse = [
    { post: { file: 'pages/4.md', title: 'Prices', address: '/prices/' }, missing: true, refusals: [] },
    { post: { file: 'pages/5.md', title: 'Hours', address: '/hours/' }, missing: true, refusals: REFUSED.refusals },
    { post: { file: 'pages/6.md', title: null, address: '/people/' }, missing: true, refusals: [] },
    { post: { file: 'pages/7.md', title: null, address: null }, missing: true, refusals: [] },
    { addresses: ['/archive/', '/old/'] },
    { reason: { name: 'failure.took-too-long', values: {}, reason: 'x' } },
    { source: 'prices', message: 'Cannot find module \'left-pad\'\n    at resolve (node:internal:1:1)' },
    { rules: 'adapting config: unrecognized directive' },
    { data: 'forgejo', message: 'migration 306 failed' },
    { data: 'service', message: 'no such column: kept' },
  ];
  const lines = mail('failed', { worse }).text.split('\n').filter((line) => line.startsWith('- '));
  assert.deepEqual(lines.toSpliced(1, 1), [
    '- ‘Prices’ would no longer be on the site.',
    '- ‘/people/’ would no longer be on the site.',
    '- ‘pages/7.md’ would no longer be on the site.',
    '- These addresses would no longer lead anywhere: /archive/, /old/',
    '- the build took too long and was stopped, so visitors still see the last version',
    '- The data source ‘prices’ could not be loaded, in the server’s own words: Cannot find module \'left-pad\'',
    '- The server could not show the site with the settings that the new version made, in its own words: adapting config: unrecognized directive',
    '- The site’s content and accounts could not be brought forward to the new version, in the server’s own words: migration 306 failed',
    '- The site’s settings and submissions could not be brought forward to the new version, in the server’s own words: no such column: kept',
  ]);
  assert.match(lines[1], /^- ‘Hours’ would no longer be on the site: block 2 \(image\): \S/);
  const swedish = mail('failed', { worse, language: 'sv' }).text;
  assert.equal(swedish.split('\n').filter((line) => line.startsWith('- ')).length, 10);
  assert.match(swedish, /\n- Datakällan ”prices” gick inte att läsa in, med serverns egna ord på engelska: Cannot find module 'left-pad'\n/);
  const many = mail('failed', { worse: Array.from({ length: 13 }, (_, at) => ({ post: { file: `news/${at}.md`, title: `Post ${at + 1}`, address: null }, missing: true, refusals: [] })) }).text;
  assert.match(many, /‘Post 10’.*\n- and 3 more\n\n/);
  assert.doesNotMatch(many, /Post 11/);
  const addresses = mail('failed', { worse: [{ addresses: Array.from({ length: 12 }, (_, at) => `/page-${at + 1}/`) }] }).text;
  assert.match(addresses, /\/page-10\/ and 2 more\n/);
});

test('gives the server\'s own words, as such, where a reason has none of its own, and never a stack trace', () => {
  const stack = 'web is unhealthy: listen EACCES\n    at Server.setupListenHandle (node:net:1855:21)\n    at node:internal/main/run_main_module:36:49';
  const { subject, text } = mail('broughtBack', { said: stack });
  assert.equal(subject, 'example.org: the update to Konzilo 1.4.3 was undone');
  assert.match(text, /^You do not need to do anything\. example\.org runs as before, with Konzilo 1\.4\.2\.\n\n/);
  assert.match(text, /\n\nFor whoever runs the server, why, in the server’s own words:\n- web is unhealthy: listen EACCES\n\n/);
  assert.doesNotMatch(text, /setupListenHandle/);
  assert.match(mail('broughtBack', { said: stack, language: 'sv' }).text, /\n\nTill den som driver servern, skälet med serverns egna ord på engelska:\n- web is unhealthy/);
  const long = mail('broughtBack', { said: 'x'.repeat(5000) }).text;
  assert.ok(long.length < 2000, 'a reason is cut where it is long');
  // A name of the core's the catalogues lack, as another release's, is said in the words it came in.
  assert.match(mail('failed', { worse: [{ reason: { name: 'failure.of-another-release', reason: 'its own words' } }] }).text, /\n- its own words\n/);
  assert.doesNotMatch(mail('failed', {}).text, /[Ww]hy/);
});

test('says first that a site may be down and what to do about it now, and that the server goes on trying', () => {
  const { subject, text } = mail('down', { said: 'web is unhealthy' });
  assert.equal(subject, 'example.org may be down: an update failed');
  assert.match(text, /^The site may be down\. Ask whoever runs the server to see to it now\. .*\n\n {2}journalctl -u konzilo-auto-update\n\n/);
  assert.match(text, /could not go back to Konzilo 1\.4\.2 either/);
  assert.doesNotMatch(text, /do not need to do anything/);
});

test('says in the mode tell that a release waits, and how to take it', () => {
  const { subject, text } = mail('waits');
  assert.equal(subject, 'example.org: Konzilo 1.4.3 is ready to install');
  assert.match(text, /^When it suits you, ask whoever runs the server to install Konzilo 1\.4\.3 with this command:\n\n {2}konzilo update\n\n/);
  assert.match(text, /releases\/tag\/v1\.4\.3/);
});

test('says of a new major who takes it: the owner on the built-in design, else the site\'s developer', () => {
  const builtIn = mail('major', { version: '2.0.1', builtIn: true });
  assert.equal(builtIn.subject, 'example.org: Konzilo 2 is out, a new major version');
  assert.match(builtIn.text, /^When it suits you, ask whoever runs the server to install Konzilo 2 with this command:\n\n {2}konzilo update --major 2\n\n/);
  const own = mail('major', { version: '2.0.1', builtIn: false });
  assert.equal(own.subject, builtIn.subject);
  assert.match(own.text, /^Tell the site’s developer that Konzilo 2 is out\.\n\n/);
  assert.match(own.text, /developer first checks that the site works with Konzilo 2, and then names it in the site’s files/);
  assert.doesNotMatch(own.text, /konzilo update/);
  assert.equal(mail('major', { version: '0.45.0', from: '0.44.1' }).subject, 'example.org: Konzilo 0.45 is out, a new major version');
});

test('says of an update that cannot be made yet what stops it, in the site\'s language, and who can put it right', () => {
  const room = mail('stuck', { what: 'room', said: 'the trial needs 2.1 GB on the disk, which has 0.8 GB left' });
  assert.equal(room.subject, 'example.org: Konzilo 1.4.3 cannot be installed yet');
  assert.match(room.text, /^Ask whoever runs the server to make room on it\. .*\n\n.*cannot install it yet.*\n\nFor whoever runs the server, why, in the server’s own words:\n- the trial needs 2\.1 GB on the disk, which has 0\.8 GB left\n\n/);
  assert.match(room.text, /goes on trying by itself, and you get a mail once the new version is installed/);
  const said = ['room', 'packages', 'backup', 'release', 'files', 'trial', null].map((what) => mail('stuck', { what, language: 'sv' }).text.split('\n\n')[0]);
  assert.equal(new Set(said).size, 7);
  assert.match(said[2], /säkerhetskopierar webbplatsen före varje uppdatering/);
  assert.match(mail('stuck', { what: 'trial' }).text, /^Ask whoever runs the server to see why the new version cannot be tried there\. .* three times running/);
  assert.equal(mail('stuck', { what: 'of-another-release' }).text.split('\n\n')[0], mail('stuck', {}).text.split('\n\n')[0]);
});

test('says of an update that was interrupted, and only a person can finish, the command that does', () => {
  const { subject, text } = mail('interrupted', { version: null, said: 'the backup would take the place of what was saved since' });
  assert.equal(subject, 'example.org: an update was interrupted');
  assert.match(text, /^Ask whoever runs the server to give this command, .*\n\n {2}konzilo start\n\n/);
});

test('writes every kind of mail in both languages, each placeholder filled', () => {
  for (const language of ['en', 'sv']) {
    for (const kind of ['kept', 'failed', 'broughtBack', 'down', 'waits', 'major', 'stuck', 'interrupted']) {
      const { subject, text } = mail(kind, { language, said: 'why' });
      assert.doesNotMatch(subject + text, /[{}]|undefined|null/, `${language} ${kind}`);
      assert.match(subject, /example\.org/);
      assert.ok(subject.length <= 78, `${language} ${kind}: a subject an inbox shows whole`);
      assert.match(text, /^(You do not need to do anything|The site may be down|Ask |Tell |When it suits you|Du behöver inte göra något|Webbplatsen kan ligga nere|Be |Berätta |När det passar dig)/, `${language} ${kind}: what to do comes first`);
      assert.doesNotMatch(subject + text.replace(/- why\n/, ''), /Forgejo|trial|container|repository|commit/i, `${language} ${kind}: no word of the server's own`);
    }
  }
});
